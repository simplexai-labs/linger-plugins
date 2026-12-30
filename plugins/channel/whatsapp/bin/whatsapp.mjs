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
// Only a Linger that waits 170 seconds for a file sends one over 512 KB.
const SMALL_FILE_BYTES = 512 * 1024;
const UPLOAD_MS = 160_000;
const VERSION_MS = 10_000;
const RECONNECT_MS = 6_000;
// Leaves time to start the connection in the same call.
const PAIR_MS = 8_000;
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
  "Step 1 of 2: in WhatsApp on Linger's separate number, open Linked devices, tap Link a device and scan this code. Do not scan it with your own number.",
  "第 1 步，共 2 步：在 Linger 专用号码的 WhatsApp 中，打开“已关联的设备”，点按“关联设备”，然后扫描此二维码。不要用你自己的号码扫码。",
);
const LINKED = notice(
  "info",
  "Linked. This is Linger's number:",
  "关联成功。这是 Linger 的号码：",
);
const OWN_NUMBER = notice(
  "info",
  "Step 2 of 2: enter the WhatsApp number you use yourself. Linger will answer only that number.",
  "第 2 步，共 2 步：填写你自己平时用的 WhatsApp 号码。Linger 只会回复你填写的号码。",
);
const ASK_NUMBER = {
  type: "input",
  label: "Your own number, such as +1 555 123 4567",
  translations: { zh: "你自己的号码，例如 +86 138 0013 8000" },
};
const INVALID_NUMBER = notice(
  "error",
  "Enter the full number, starting with + and the country code.",
  "请输入完整号码，以 + 和国家区号开头。",
);
const UNKNOWN_NUMBER = notice(
  "error",
  "This number is not on WhatsApp. Check it and enter it again.",
  "这个号码没有注册 WhatsApp。请检查后重新输入。",
);
const LINKED_NUMBER = notice(
  "error",
  "You entered the number you just linked for Linger. If you scanned the code with your own WhatsApp, sign out and scan again with the separate number. Otherwise, enter your own number.",
  "你填写的是刚刚为 Linger 关联的号码。如果你是用自己的 WhatsApp 扫的码，请退出后用专用号码重新扫码；否则请填写你自己的号码。",
);
const SCAN_AGAIN = {
  value: "scan-again",
  label: "Sign out and scan again",
  translations: { zh: "退出并重新扫码" },
};
const ENTER_AGAIN = {
  value: "enter-again",
  label: "Enter another number",
  translations: { zh: "重新填写号码" },
};
const GREETING = {
  en: "Connected. You can chat with Linger here.",
  zh: "已连接，你可以在这里和 Linger 聊天。",
};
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

// Returns nothing without a country code, because it would be another number.
function parseNumber(input) {
  const digits = input.normalize("NFKC").replace(/[^+\d]/g, "");
  const number = digits.replace(/^00/, "+");
  return /^\+[1-9]\d{6,14}$/.test(number) ? number : undefined;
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
  let number;
  let problem;
  let greeting;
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
        saving = saving?.then(() =>
          rm(session, { recursive: true, force: true }),
        );
      }
    }
    changes.emit("change");
  }

  function onMessages({ messages }) {
    for (const { key, message } of messages) {
      if (key.fromMe || !isOwner(key)) continue;
      const content = read(message);
      if (content) inbox.add(key, content);
    }
    changes.emit("change");
  }

  // WhatsApp names an account by its number, by a hidden ID or by both. Learn
  // both, and answer where the last message came from.
  function isOwner({ remoteJid, remoteJidAlt }) {
    const jids = [remoteJid, remoteJidAlt].filter(Boolean);
    const from = jids.map((jid) => jidNormalizedUser(jid));
    if (!from.some((jid) => owner?.jids.includes(jid))) return false;
    const known = [...new Set([...from, ...owner.jids])];
    if (known.join() !== owner.jids.join()) {
      owner = { ...owner, jids: known };
      save(ownerFile, owner);
    }
    return true;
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
    if (creds.me && !number)
      return [
        { ...LINKED, value: account() },
        problem ?? OWN_NUMBER,
        problem === LINKED_NUMBER
          ? { type: "confirm", options: [SCAN_AGAIN, ENTER_AGAIN] }
          : ASK_NUMBER,
      ];
    if (qr) return [SCAN, { type: "qr", value: qr }];
    return [unreachable ? OFFLINE : CONNECTING];
  }

  const account = () => `+${jidNormalizedUser(creds.me.id).split("@")[0]}`;

  // Finds the owner and says hello, so that the chat appears on their phone.
  async function greet(language) {
    const [account] = await socket.onWhatsApp(number);
    if (!account?.exists) return askAgain(UNKNOWN_NUMBER);
    const { lidMapping } = socket.signalRepository;
    const jids = [account.jid, await lidMapping.getLIDForPN(account.jid)]
      .filter(Boolean)
      .map((jid) => jidNormalizedUser(jid));
    if (jids.includes(jidNormalizedUser(creds.me.id)))
      return askAgain(LINKED_NUMBER);
    // An older Linger does not say which language the owner reads.
    const text = language
      ? (GREETING[language.split("-")[0]] ?? GREETING.en)
      : Object.values(GREETING).join("\n");
    await deliver(jids[0], { text, linkPreview: null });
    owner = { peer: number, jids };
    save(ownerFile, owner);
  }

  function askAgain(reason) {
    problem = reason;
    number = undefined;
  }

  // Signs out the account that was linked by mistake and starts over.
  async function scanAgain() {
    await disconnect();
    // Baileys reports the sign-out as a refused login, and onConnection deletes
    // that login. Without the report, Linger ends this pairing and offers a new
    // one, so no unknown login stays behind.
    if (!(await until(() => failure, AbortSignal.timeout(RECONNECT_MS))))
      throw new Error("WhatsApp did not confirm the sign-out");
    await saving;
    failure = undefined;
    problem = undefined;
    unreachable = false;
    await (started = start(true));
  }

  async function pair({ verify_code, language }) {
    await (started ??= start(true));
    if (verify_code === SCAN_AGAIN.value) await scanAgain();
    else if (verify_code === ENTER_AGAIN.value) problem = undefined;
    else if (verify_code) {
      number = parseNumber(verify_code);
      problem = number ? undefined : INVALID_NUMBER;
    }
    if (number && online && !owner) {
      // After a failure, the next call tries again.
      greeting ??= greet(language)
        .catch(() => undefined)
        .finally(() => (greeting = undefined));
      await Promise.race([greeting, delay(PAIR_MS, undefined, { ref: false })]);
    }
    if (online && owner) {
      await saving;
      const { peer } = owner;
      return { state: "paired", peer, account: account(), cursor: "0" };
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

  async function deliver(jid, content, limit = CALL_MS) {
    const late = delay(limit, "unknown", { ref: false });
    await (started ??= start(false));
    const reconnected = AbortSignal.timeout(RECONNECT_MS);
    if (!(await until(() => online, reconnected))) return { state: "rejected" };
    const messageId = generateMessageIDV2(creds.me.id);
    const answer = new Promise((resolve) => answers.set(messageId, resolve));
    try {
      const sent = socket
        .sendMessage(jid, content, { messageId })
        .then(() => answer);
      return { state: await Promise.race([sent, late]) };
    } catch {
      return { state: "unknown" };
    } finally {
      answers.delete(messageId);
    }
  }

  // Removes Linger from the linked devices of the account.
  async function disconnect() {
    const signal = AbortSignal.timeout(CALL_MS);
    await (started ??= start(false));
    await until(() => failure || online || !creds.me, signal);
    if (online) await socket.logout();
    return { state: "stopped" };
  }

  const reply = (content, limit) => deliver(owner.jids[0], content, limit);

  return {
    "channel/pair": pair,
    "channel/receive": receive,
    "channel/typing": setTyping,
    "channel/disconnect": disconnect,
    "channel/send": ({ text }) => reply({ text, linkPreview: null }),
    "channel/send_media": ({ filename, media_type, data_base64 }) => {
      const data = Buffer.from(data_base64, "base64");
      const mimetype = media_type || "application/octet-stream";
      return reply(
        /^image\/(jpeg|png)$/.test(mimetype)
          ? { image: data, mimetype }
          : { document: data, mimetype, fileName: filename },
        data.length > SMALL_FILE_BYTES ? UPLOAD_MS : CALL_MS,
      );
    },
  };
}
