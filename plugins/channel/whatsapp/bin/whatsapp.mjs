import { randomInt } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import https from "node:https";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  DisconnectReason,
  downloadContentFromMessage,
  fetchLatestWaWebVersion,
  generateMessageIDV2,
  getContentType,
  isLidUser,
  isPnUser,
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
// WhatsApp hides "typing" after about 20 seconds. Linger does not say when
// Another Me ends without a reply.
const TYPING_MS = 10_000;
const TYPING_LIMIT_MS = 5 * 60_000;
// Linger accepts no larger attachment.
const MAX_MEDIA_BYTES = 1024 * 1024;
const DOWNLOAD_ATTEMPTS = 3;

const SCAN = notice(
  "info",
  "Use the phone with the separate number for Another Me, not your own. In WhatsApp there, open Linked devices, tap Link a device and scan this code.",
  "请使用为 Another Me 单独准备的号码，不要用你自己的号码。在那部手机的 WhatsApp 中打开“已关联的设备”，点按“关联设备”，然后扫描此二维码。",
);
const CONFIRM = notice(
  "info",
  "Linked. Now show Another Me who you are: scan this code with the camera of your own phone and send the message it opens. Another Me answers only this account.",
  "关联成功。现在让 Another Me 认识你：用你自己手机的相机扫描此二维码，然后发送打开的消息。Another Me 只会回复这个账号。",
);
const WRONG_SENDER = notice(
  "error",
  "The linked number sent this code itself. Send it from your own WhatsApp. If you linked your own number, close this window, log out Linger under Linked devices and start again with a separate number.",
  "这个验证码是由已关联的号码自己发出的。请用你自己的 WhatsApp 发送。如果你关联了自己的号码，请关闭此窗口，在“已关联的设备”中退出 Linger，然后用单独的号码重新开始。",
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

// The kinds of message with a file, by the name that Baileys uses to decrypt
// it, and what Another Me is told when the file is missing.
const MEDIA = {
  audioMessage: ["audio", "voice message"],
  documentMessage: ["document", "file"],
  imageMessage: ["image", "image"],
  stickerMessage: ["sticker", "sticker"],
  videoMessage: ["video", "video"],
};
const UNSUPPORTED = {
  contactMessage: "contact",
  contactsArrayMessage: "contacts",
  liveLocationMessage: "live location",
  locationMessage: "location",
  pollCreationMessageV3: "poll",
  ptvMessage: "video note",
};
const EXTENSIONS = { "audio/mp4": "m4a", "audio/mpeg": "mp3" };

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

function textOf(content) {
  return content?.conversation || content?.extendedTextMessage?.text;
}

function missing(what, reason) {
  return `[WhatsApp ${what} not received. ${reason}]`;
}

// Returns what to keep of a message, or nothing for reactions, edits and
// deletions, which are not messages to answer.
function read(message) {
  const content = normalizeMessageContent(message);
  const type = getContentType(content);
  if (Object.hasOwn(MEDIA, type ?? "")) {
    const { caption, fileName, fileLength, mimetype, ...file } = content[type];
    const [kind, name] = MEDIA[type];
    const mediaType = (mimetype || "application/octet-stream").split(";")[0];
    return {
      text: caption ?? "",
      media: {
        kind,
        name: fileName ? `${name} ${JSON.stringify(fileName)}` : name,
        filename:
          fileName ||
          `${kind}.${EXTENSIONS[mediaType] ?? mediaType.split("/")[1]}`,
        mediaType,
        bytes: Number(fileLength ?? 0),
        mediaKey: Buffer.from(file.mediaKey ?? "").toString("base64"),
        directPath: file.directPath,
        url: file.url,
      },
    };
  }
  if (Object.hasOwn(UNSUPPORTED, type ?? "")) {
    const reason = "This channel does not support it.";
    return { text: missing(UNSUPPORTED[type], reason) };
  }
  const text = textOf(content);
  return text?.trim() ? { text } : undefined;
}

function load(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function save(file, data) {
  writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

// WhatsApp delivers a message once, and Linger can stop this program at any
// time. Keep each message on disk until Linger confirms it with its cursor.
function openInbox(file) {
  const inbox = load(file) ?? { last: 0, messages: [] };
  return {
    add(key, content) {
      if (inbox.messages.some(({ id }) => id === key.id)) return;
      inbox.last += 1;
      const { id, remoteJid } = key;
      inbox.messages.push({ position: inbox.last, id, remoteJid, ...content });
      save(file, inbox);
    },
    // Forgets the messages up to the cursor and returns them.
    confirm(cursor) {
      const { messages } = inbox;
      inbox.messages = messages.filter((m) => m.position > Number(cursor));
      if (inbox.messages.length < messages.length) save(file, inbox);
      return messages.slice(0, messages.length - inbox.messages.length);
    },
    next: () => inbox.messages[0],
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
  {
    connect = makeWASocket,
    download = downloadContentFromMessage,
    webVersion = fetchLatestWaWebVersion,
  } = {},
) {
  const session = join(home, "session");
  const ownerFile = join(home, "owner.json");
  // Whoever sends this code during pairing is the owner.
  const code = String(randomInt(1e8)).padStart(8, "0");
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
  let owner = load(ownerFile);
  let wrongSender = false;
  let failedDownloads = 0;
  let typing;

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
      if (!owner) {
        claim(key, message);
        continue;
      }
      if (key.fromMe || !addresses(key).some((a) => owner.jids.includes(a)))
        continue;
      const content = read(message);
      if (content) inbox.add(key, content);
    }
    changes.emit("change");
  }

  // WhatsApp names an account by its number, by a hidden ID or by both.
  function addresses({ remoteJid, remoteJidAlt }) {
    return [remoteJid, remoteJidAlt].filter(Boolean).map(jidNormalizedUser);
  }

  function claim(key, message) {
    const text = textOf(normalizeMessageContent(message));
    if (text?.replace(/\D/g, "") !== code) return;
    wrongSender = key.fromMe;
    if (wrongSender) return;
    const jids = addresses(key);
    const number = jids.find((jid) => isPnUser(jid));
    const peer = number ? `+${number.split("@")[0]}` : jids[0];
    owner = { peer, jids };
    save(ownerFile, owner);
    void markRead([key]);
  }

  async function markRead(messages) {
    const keys = messages.map(({ remoteJid, id }) => ({ remoteJid, id }));
    if (keys.length && online)
      await socket.readMessages(keys).catch(() => undefined);
  }

  async function start(pairing) {
    const { state, saveCreds } = await useMultiFileAuthState(session);
    creds = state.creds;
    if (!pairing && !(creds.me && owner)) {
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
      // Skip groups, channels and status updates before decrypting them, and
      // skip the history.
      shouldIgnoreJid: (jid) => !isPnUser(jid) && !isLidUser(jid),
      shouldSyncHistoryMessage: () => false,
      syncFullHistory: false,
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

  function pairingView() {
    if (failure) return [failure];
    if (qr) return [{ type: "qr", value: qr }, SCAN];
    if (!online) return [unreachable ? OFFLINE : CONNECTING];
    const number = jidNormalizedUser(creds.me.id).split("@")[0];
    const link = `https://wa.me/${number}?text=${code}`;
    return [
      ...(wrongSender ? [WRONG_SENDER] : []),
      { type: "qr", value: link },
      { ...CONFIRM, value: code },
      { type: "link", value: link },
    ];
  }

  async function pair() {
    await (started ??= start(true));
    if (online && owner) {
      await saving;
      return { state: "paired", peer: owner.peer, cursor: "0" };
    }
    const challenge = { type: "view", components: pairingView() };
    return { state: "waiting", challenge };
  }

  // A file can only be downloaded while the network works.
  function nextMessage() {
    const message = inbox.next();
    return message?.media && !online ? undefined : message;
  }

  async function receive({ peer, cursor, accepts_media }) {
    const signal = AbortSignal.timeout(CALL_MS);
    const begin = Date.now();
    await (started ??= start(false));
    void markRead(inbox.confirm(cursor));
    const message = await until(() => failure || nextMessage(), signal);
    if (failure) return { state: "failed" };
    // A download gets a whole call, not the rest of this one.
    if (message?.media && Date.now() - begin > 1_000) return { state: "idle" };
    const content =
      message && (await contentOf(message, accepts_media, signal));
    if (content) {
      failedDownloads = 0;
      return {
        state: "message",
        peer,
        external_id: message.id,
        cursor: String(message.position),
        ...content,
      };
    }
    const outage = !online && Date.now() - offlineSince > OUTAGE_MS;
    return { state: outage ? "failed" : "idle" };
  }

  // Returns nothing when the download is worth another attempt.
  async function contentOf({ text, media }, accepted, signal) {
    if (!media) return { text };
    let reason = "Update Linger to receive it.";
    if (accepted) {
      reason = "It is larger than 1 MB.";
      if (media.bytes <= MAX_MEDIA_BYTES) {
        try {
          const data = await fetchMedia(media, signal);
          if (data)
            return {
              text,
              filename: media.filename,
              media_type: media.mediaType,
              data_base64: data.toString("base64"),
            };
        } catch {
          failedDownloads += 1;
          if (failedDownloads < DOWNLOAD_ATTEMPTS) {
            await delay(failedDownloads * 500);
            return undefined;
          }
          reason = "The download failed. Ask for it again.";
        }
      }
    }
    return { text: `${missing(media.name, reason)}\n${text}`.trim() };
  }

  // Returns nothing for a file that is larger than the sender said.
  async function fetchMedia({ kind, mediaKey, directPath, url }, signal) {
    const chunks = [];
    let bytes = 0;
    const file = { mediaKey, directPath, url };
    for await (const chunk of await download(file, kind, {
      options: { signal },
    })) {
      bytes += chunk.length;
      if (bytes > MAX_MEDIA_BYTES) return undefined;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function setTyping({ active }) {
    clearInterval(typing);
    await (started ??= start(false));
    if (!online) return { state: "rejected" };
    const show = (presence) =>
      socket.sendPresenceUpdate(presence, owner.jids[0]).catch(() => undefined);
    await show(active ? "composing" : "paused");
    if (active) {
      const end = Date.now() + TYPING_LIMIT_MS;
      typing = setInterval(() => {
        if (Date.now() > end) clearInterval(typing);
        else if (online) void show("composing");
      }, TYPING_MS).unref();
    }
    return { state: "sent" };
  }

  async function deliver(content) {
    const late = delay(CALL_MS, "unknown", { ref: false });
    await (started ??= start(false));
    const reconnected = AbortSignal.timeout(RECONNECT_MS);
    if (!(await until(() => online, reconnected))) return { state: "rejected" };
    const messageId = generateMessageIDV2(creds.me.id);
    const answer = new Promise((resolve) => answers.set(messageId, resolve));
    try {
      const sent = socket
        .sendMessage(owner.jids[0], content, { messageId })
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
    "channel/typing": setTyping,
    "channel/send": ({ text }) => deliver({ text, linkPreview: null }),
    "channel/send_media": ({ filename, media_type, data_base64 }) => {
      const data = Buffer.from(data_base64, "base64");
      const mimetype = media_type || "application/octet-stream";
      return deliver(
        /^image\/(jpeg|png)$/.test(mimetype)
          ? { image: data, mimetype }
          : { document: data, mimetype, fileName: filename },
      );
    },
  };
}
