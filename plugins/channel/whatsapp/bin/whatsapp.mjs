import { EventEmitter, once } from "node:events";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import https from "node:https";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  DisconnectReason,
  fetchLatestWaWebVersion,
  generateMessageIDV2,
  getContentType,
  jidNormalizedUser,
  makeWASocket,
  normalizeMessageContent,
  UNAUTHORIZED_CODES,
  useMultiFileAuthState,
} from "./baileys.mjs";

// Linger waits 18 seconds for an answer.
const CALL_MS = 15_000;
const VERSION_MS = 5_000;
const RECONNECT_MS = 6_000;
// Linger shows an error after a longer outage.
const OUTAGE_MS = 60_000;

const SCAN = notice(
  "info",
  "In WhatsApp on your phone, open Linked devices, tap Link a device and scan this code. Then write to Another Me in the chat with yourself.",
  "在手机 WhatsApp 中打开“已关联的设备”，点按“关联设备”，然后扫描此二维码。之后在与自己的聊天中给 Another Me 发消息。",
);
const CONNECTING = notice(
  "info",
  "Connecting to WhatsApp…",
  "正在连接 WhatsApp…",
);
const OFFLINE = notice(
  "error",
  "This Computer cannot reach WhatsApp. Check its network or proxy. Linger keeps trying.",
  "这台电脑无法连接 WhatsApp。请检查网络或代理，Linger 会继续重试。",
);
const REFUSED = notice(
  "error",
  "WhatsApp refused to link this Computer. Close this window and try again.",
  "WhatsApp 拒绝关联这台电脑。请关闭此窗口后重试。",
);
const PASSKEY = notice(
  "error",
  "WhatsApp asked for a passkey to link this Computer. This plugin does not support passkeys yet.",
  "WhatsApp 要求使用通行密钥来关联这台电脑，但此插件暂不支持通行密钥。",
);

// What Another Me is told about a message that is not text.
const ATTACHMENTS = {
  audioMessage: "voice message",
  contactMessage: "contact",
  documentMessage: "file",
  imageMessage: "image",
  locationMessage: "location",
  stickerMessage: "sticker",
  videoMessage: "video",
};

const silent = {
  level: "silent",
  child: () => silent,
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
};

function notice(tone, label, zh) {
  return { type: "notice", tone, label, translations: { zh } };
}

function textOf(message) {
  const content = normalizeMessageContent(message);
  const type = getContentType(content);
  if (type === "conversation") return content.conversation;
  if (type === "extendedTextMessage") return content.extendedTextMessage.text;
  // Reactions, edits and deletions are not messages to answer.
  if (!Object.hasOwn(ATTACHMENTS, type ?? "")) return undefined;
  const { caption, fileName } = content[type];
  const name = fileName ? ` ${JSON.stringify(fileName)}` : "";
  const missing = `[WhatsApp ${ATTACHMENTS[type]}${name} not received. This channel receives text only.]`;
  return caption ? `${missing}\n${caption}` : missing;
}

// WhatsApp delivers a message once, and Linger can stop this program at any
// time. Keep each message on disk until Linger confirms it with its cursor.
function openInbox(file) {
  let inbox = { last: 0, messages: [] };
  try {
    inbox = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  function save() {
    writeFileSync(`${file}.tmp`, JSON.stringify(inbox), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }
  return {
    add(id, text) {
      if (inbox.messages.some((message) => message.id === id)) return;
      inbox.last += 1;
      inbox.messages.push({ position: inbox.last, id, text });
      save();
    },
    next(cursor) {
      const waiting = inbox.messages.filter((m) => m.position > Number(cursor));
      if (waiting.length < inbox.messages.length) {
        inbox.messages = waiting;
        save();
      }
      return waiting[0];
    },
  };
}

function reconnectDelay({ statusCode, attempt }) {
  // WhatsApp asks for a new connection right after the scan.
  if (statusCode === DisconnectReason.restartRequired) return 0;
  if (UNAUTHORIZED_CODES.includes(statusCode)) return false;
  return Math.min(30_000, 1_000 * 2 ** (attempt - 1));
}

export function createChannel(
  home,
  { connect = makeWASocket, webVersion = fetchLatestWaWebVersion } = {},
) {
  const session = join(home, "session");
  const inbox = openInbox(join(home, "inbox.json"));
  const changes = new EventEmitter();
  const answers = new Map();

  let started;
  let socket;
  let creds;
  let saving;
  let qr;
  let unreachable = false;
  let failure;
  let online = false;
  let offlineSince = 0;

  function isSelf(jid) {
    return [creds.me?.id, creds.me?.lid].some(
      (own) => own && jidNormalizedUser(own) === jidNormalizedUser(jid),
    );
  }

  // Waits until `ready` returns something, or until the time is up.
  async function until(ready, signal) {
    for (;;) {
      const result = ready();
      if (result || signal.aborted) return result;
      await once(changes, "change", { signal }).catch(() => undefined);
    }
  }

  function onConnection({ connection, lastDisconnect, qr: code }) {
    if (code) qr = code;
    if (code || connection === "open") unreachable = false;
    if (connection === "open") {
      online = true;
      qr = undefined;
    }
    if (connection === "close") {
      if (online) offlineSince = Date.now();
      online = false;
      // After a code was shown, the connection ends when the code is scanned
      // or expires.
      unreachable = !qr;
      qr = undefined;
      const status = lastDisconnect?.error?.output?.statusCode;
      if (UNAUTHORIZED_CODES.includes(status)) {
        failure = REFUSED;
        // These keys are useless now. Without them, the next start does not
        // try to sign in again.
        void saving?.then(() => rm(session, { recursive: true, force: true }));
      }
    }
    changes.emit("change");
  }

  function onMessages({ messages }) {
    for (const { key, message } of messages) {
      if (!key.fromMe || !isSelf(key.remoteJid)) continue;
      const text = textOf(message);
      if (text?.trim()) inbox.add(key.id, text);
    }
    changes.emit("change");
  }

  async function start(pairing) {
    const { state, saveCreds } = await useMultiFileAuthState(session);
    creds = state.creds;
    if (!pairing && !creds.me) {
      failure = REFUSED;
      return;
    }
    // WhatsApp refuses versions that are too old. This falls back to the one
    // that the library knows.
    const { version } = await webVersion({
      signal: AbortSignal.timeout(VERSION_MS),
    });
    socket = connect({
      auth: state,
      version,
      logger: silent,
      browser: ["Linger", "Chrome", "1.0"],
      agent: https.globalAgent,
      fetchAgent: https.globalAgent,
      autoConnect: false,
      reconnect: (context) => (failure ? false : reconnectDelay(context)),
      // The phone keeps showing notifications.
      markOnlineOnConnect: false,
      // Leave every other chat unread and undecrypted, and skip the history.
      shouldIgnoreJid: (jid) => !isSelf(jid),
      shouldSyncHistoryMessage: () => false,
      syncFullHistory: false,
      // Replies are the owner's own messages too. Another Me must not answer
      // them.
      emitOwnEvents: false,
    });
    socket.ev.on("creds.update", () => {
      saving = saveCreds();
    });
    socket.ev.on("connection.update", onConnection);
    socket.ev.on("messages.upsert", onMessages);
    socket.ws.on("CB:ack,class:message", ({ attrs }) =>
      answers.get(attrs.id)?.(attrs.error ? "rejected" : "sent"),
    );
    socket.ws.on("CB:notification", ({ attrs }) => {
      if (attrs.type !== "passkey_prologue_request" || creds.me) return;
      failure = PASSKEY;
      changes.emit("change");
    });
    // It reports every failure through connection.update as well.
    socket.connect().catch(() => undefined);
  }

  async function pair() {
    await (started ??= start(true));
    if (online) {
      await saving;
      const peer = jidNormalizedUser(creds.me.id);
      return { state: "paired", peer, cursor: "0" };
    }
    let components = [unreachable ? OFFLINE : CONNECTING];
    if (qr) components = [{ type: "qr", value: qr }, SCAN];
    if (failure) components = [failure];
    return { state: "waiting", challenge: { type: "view", components } };
  }

  async function receive({ peer, cursor }) {
    const signal = AbortSignal.timeout(CALL_MS);
    await (started ??= start(false));
    const message = await until(() => failure || inbox.next(cursor), signal);
    if (failure) return { state: "failed" };
    if (message) {
      return {
        state: "message",
        peer,
        external_id: message.id,
        text: message.text,
        cursor: String(message.position),
      };
    }
    const outage = !online && Date.now() - offlineSince > OUTAGE_MS;
    return { state: outage ? "failed" : "idle" };
  }

  async function deliver(peer, content) {
    const late = delay(CALL_MS, "unknown", { ref: false });
    await (started ??= start(false));
    const reconnected = AbortSignal.timeout(RECONNECT_MS);
    if (!(await until(() => online, reconnected))) return { state: "rejected" };
    const messageId = generateMessageIDV2(creds.me.id);
    const answer = new Promise((resolve) => answers.set(messageId, resolve));
    try {
      const sent = socket
        .sendMessage(peer, content, { messageId })
        .then(() => answer);
      return { state: await Promise.race([sent, late]) };
    } catch {
      return { state: "unknown" };
    } finally {
      answers.delete(messageId);
    }
  }

  return {
    "channel/pair": pair,
    "channel/receive": receive,
    // Both sides of this chat look alike, so name the sender.
    "channel/send": ({ peer, text }) =>
      deliver(peer, { text: `*Another Me*\n${text}`, linkPreview: null }),
    "channel/send_media": ({ peer, filename, media_type, data_base64 }) => {
      const data = Buffer.from(data_base64, "base64");
      const mimetype = media_type || "application/octet-stream";
      return deliver(
        peer,
        /^image\/(jpeg|png)$/.test(mimetype)
          ? { image: data, mimetype }
          : { document: data, mimetype, fileName: filename },
      );
    },
  };
}
