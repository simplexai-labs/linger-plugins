import { randomBytes } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Linger waits 18 seconds for an answer.
const CALL_MS = 15_000;
// Only a Linger that waits 170 seconds for a file sends one over 512 KB.
const SMALL_FILE_BYTES = 512 * 1024;
const UPLOAD_MS = 160_000;
const DOWNLOAD_MS = 10_000;
// How long Telegram waits for a message before it answers with none.
const RECEIVE_SECONDS = 9;
const PAIR_SECONDS = 4;
const RETRY_MS = 2_000;
const PAUSE_MS = 10_000;
// Linger shows an error after a longer outage.
const OUTAGE_MS = 60_000;
// Telegram hides "typing" after 5 seconds. Linger does not say when Another Me
// ends without a reply.
const TYPING_MS = 4_000;
const TYPING_LIMIT_MS = 5 * 60_000;
// Linger accepts no larger attachment.
const MAX_MEDIA_BYTES = 1024 * 1024;
// Telegram takes larger images only as files.
const MAX_PHOTO_BYTES = 10_000_000;
const DOWNLOAD_ATTEMPTS = 3;
// An older pairing of the same bot interrupts a new one only now and then.
const CONFLICTS_TO_REPORT = 3;

const PAIRING_LINK = /^\/start linger_[\w-]{22}$/;

const CREATE_BOT = notice(
  "info",
  "Step 1 of 2: in Telegram, open @BotFather, send /newbot and follow its steps. Then paste the token of your new bot here.",
  "第 1 步，共 2 步：在 Telegram 中打开 @BotFather，发送 /newbot 并按提示操作，然后把新机器人的令牌粘贴到这里。",
);
const ASK_TOKEN = {
  type: "input",
  secret: true,
  label: "Bot token, such as 123456789:AAE…",
  translations: { zh: "机器人令牌，例如 123456789:AAE…" },
};
const SCAN = notice(
  "info",
  "Step 2 of 2: scan this code with your phone, or open the link on this computer. Then tap Start in Telegram. Linger will answer only the account that taps Start. Your bot:",
  "第 2 步，共 2 步：用手机扫描此二维码，或在这台电脑上打开链接，然后在 Telegram 中点按“开始”。Linger 只会回复点按“开始”的那个账号。你的机器人：",
);
const BAD_TOKEN = notice(
  "error",
  "Telegram does not accept this bot token. Copy it again from @BotFather.",
  "Telegram 不接受这个机器人令牌。请从 @BotFather 重新复制。",
);
const IN_USE = notice(
  "error",
  "Another program or service already uses this bot. Create a new bot for Linger with @BotFather, or stop the other one.",
  "另一个程序或服务正在使用这个机器人。请通过 @BotFather 为 Linger 新建一个机器人，或停用另一个程序。",
);
const OFFLINE = notice(
  "error",
  "This Computer cannot reach Telegram. Check its network or proxy. Linger keeps trying.",
  "这台电脑无法连接 Telegram。请检查网络或代理，Linger 会继续重试。",
);
const GREETING = {
  en: "Connected. You can chat with Linger here.",
  zh: "已连接，你可以在这里和 Linger 聊天。",
};

// The kinds of message with a file: what Another Me is told when the file is
// missing, and the name and type of a file that Telegram does not name.
const MEDIA = {
  document: ["file", "file", "application/octet-stream"],
  voice: ["voice message", "voice.ogg", "audio/ogg"],
  audio: ["audio file", "audio.mp3", "audio/mpeg"],
  video: ["video", "video.mp4", "video/mp4"],
  video_note: ["video message", "video.mp4", "video/mp4"],
  photo: ["image", "photo.jpg", "image/jpeg"],
};
const UNSUPPORTED = {
  checklist: "checklist",
  dice: "animated emoji",
  game: "game",
  paid_media: "paid media",
  poll: "poll",
  rich_message: "formatted message",
  story: "story",
};

function notice(tone, label, zh) {
  return { type: "notice", tone, label, translations: { zh } };
}

function missing(what, reason) {
  return `[Telegram ${what} not received. ${reason}]`;
}

// A link behind other words is not part of the text.
function withLinks(text = "", entities = []) {
  return entities
    .filter(({ type }) => type === "text_link")
    .reduceRight((result, { offset, length, url }) => {
      const end = offset + length;
      return `${result.slice(0, end)} (${url})${result.slice(end)}`;
    }, text);
}

// Returns the text and file of a message, or nothing for a message that
// Telegram writes itself, such as "pinned a message".
function read(message) {
  const text = message.text
    ? withLinks(message.text, message.entities)
    : withLinks(message.caption, message.caption_entities);
  const kind = Object.keys(MEDIA).find((key) => message[key]);
  if (kind) {
    const [what, filename, mediaType] = MEDIA[kind];
    // An image comes in several sizes, the largest last.
    const file =
      kind === "photo"
        ? (message.photo.findLast(fits) ?? message.photo[0])
        : message[kind];
    return {
      text,
      media: {
        what: file.file_name
          ? `${what} ${JSON.stringify(file.file_name)}`
          : what,
        filename: file.file_name ?? filename,
        mediaType: file.mime_type ?? mediaType,
        file,
      },
    };
  }
  if (text) return { text };
  const { sticker, contact, location, venue } = message;
  if (sticker) return { text: `[Telegram sticker ${sticker.emoji ?? ""}]` };
  if (contact) {
    const { first_name, last_name, phone_number } = contact;
    const name = [first_name, last_name].filter(Boolean).join(" ");
    return { text: `[Telegram contact: ${name}, ${phone_number}]` };
  }
  if (location) {
    const place = venue ? `${venue.title}, ${venue.address}, ` : "";
    const { latitude, longitude } = location;
    return { text: `[Telegram location: ${place}${latitude}, ${longitude}]` };
  }
  const other = Object.keys(UNSUPPORTED).find((key) => message[key]);
  if (other) {
    const reason = "This channel does not support it.";
    return { text: missing(UNSUPPORTED[other], reason) };
  }
}

function fits({ file_size }) {
  return (file_size ?? 0) <= MAX_MEDIA_BYTES;
}

// Settings shows this. A username alone could pass to another person.
function peerOf({ id, username, first_name, last_name }) {
  const name = [first_name, last_name].join(" ").replace(/\p{C}/gu, "").trim();
  return `${username ? `@${username}` : [...name].slice(0, 40).join("")} (${id})`;
}

// A request that never left this Computer can be sent again.
function neverSent({ cause }) {
  const { code, syscall } = cause?.errors?.[0] ?? cause ?? {};
  return (
    code === "UND_ERR_CONNECT_TIMEOUT" ||
    syscall === "connect" ||
    syscall === "getaddrinfo"
  );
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

export function createChannel(home, { api = "https://api.telegram.org" } = {}) {
  const ownerFile = join(home, "owner.json");
  const code = `linger_${randomBytes(16).toString("base64url")}`;

  let owner = load(ownerFile);
  let token = owner?.token;
  let bot;
  let paired;
  let conflicts = 0;
  let conflictAt = 0;
  let answeredAt = 0;
  let pausedUntil = 0;
  let failedDownloads = 0;
  let typing;

  // An error has Telegram's code, unless there was no answer at all.
  async function call(method, params, ms = CALL_MS) {
    const form = params instanceof FormData;
    const response = await fetch(`${api}/bot${token}/${method}`, {
      method: "POST",
      headers: form ? {} : { "content-type": "application/json" },
      body: form ? params : JSON.stringify(params),
      signal: AbortSignal.timeout(ms),
    });
    // A server in between can answer with a web page.
    const answer = await response.json().catch(() => ({}));
    const { ok, result, error_code, parameters } = answer;
    if (ok) return result;
    throw Object.assign(new Error(`Telegram refused ${method}`), {
      code: error_code ?? response.status,
      retryMs: (parameters?.retry_after ?? 0) * 1_000,
    });
  }

  function getUpdates(offset, timeout, ms) {
    const params = { offset, timeout, allowed_updates: ["message"] };
    return call("getUpdates", params, ms);
  }

  function linkView() {
    const url = `https://t.me/${bot.username}?start=${code}`;
    return [
      { type: "qr", value: url },
      { ...SCAN, value: `@${bot.username}` },
      { type: "link", value: url },
    ];
  }

  function askToken(reason) {
    token = undefined;
    bot = undefined;
    return [reason, ASK_TOKEN];
  }

  async function pairingView(language) {
    if (!token) return askToken(CREATE_BOT);
    if (!/^\d+:[\w-]+$/.test(token)) return askToken(BAD_TOKEN);
    try {
      if (!bot) {
        // Together, because one after the other can take too long for a call.
        const [me, webhook] = await Promise.all([
          call("getMe", {}),
          call("getWebhookInfo", {}),
        ]);
        // Reading messages would need the webhook of the other service removed.
        if (webhook.url) return askToken(IN_USE);
        bot = me;
        return linkView();
      }
      // Reads the last 100 messages without marking them as received, because
      // an older pairing of this bot can still need them.
      const updates = await getUpdates(-100, PAIR_SECONDS);
      conflicts = 0;
      const start = updates.find(
        ({ message }) =>
          message?.chat.type === "private" && message.text === `/start ${code}`,
      );
      if (start) accept(start, language);
    } catch (error) {
      if (error.code === 401 || error.code === 404) return askToken(BAD_TOKEN);
      if (error.code !== 409) return [OFFLINE];
      conflicts += 1;
      if (conflicts >= CONFLICTS_TO_REPORT) return [IN_USE, ...linkView()];
    }
    return linkView();
  }

  function accept({ update_id, message: { from } }, language) {
    owner = { token, id: from.id, peer: peerOf(from), language };
    save(ownerFile, owner);
    paired = {
      state: "paired",
      peer: owner.peer,
      account: `@${bot.username}`,
      cursor: String(update_id + 1),
    };
    void greet();
  }

  async function pair({ verify_code, language }) {
    if (verify_code) token = verify_code.trim();
    const components = paired ? [] : await pairingView(language);
    if (paired) return paired;
    return { state: "waiting", challenge: { type: "view", components } };
  }

  // Up to version 1.0.0, Linger kept the token in the plugin's settings.
  const connected = () => owner?.token !== undefined;

  const quiet = (cursor) => ({
    state: Date.now() - answeredAt > OUTAGE_MS ? "failed" : "idle",
    cursor,
  });

  // Telegram keeps messages for 24 hours, until a request with a later offset
  // confirms them. The cursor is this offset. Linger returns it only after it
  // has saved the message, so this program does not store messages.
  async function receive({ cursor, accepts_media }) {
    if (!connected()) return { state: "failed" };
    const begin = Date.now();
    const pause = pausedUntil - begin;
    if (pause > 0) await delay(Math.min(pause, PAUSE_MS));
    if (pause > PAUSE_MS) return quiet(cursor);
    let updates;
    try {
      // The first answer must be quick, because it tells Linger that the
      // channel works.
      const seconds = answeredAt && pause <= 0 ? RECEIVE_SECONDS : 0;
      const left = begin + CALL_MS - Date.now();
      updates = await getUpdates(Number(cursor), seconds, left);
    } catch (error) {
      if (error.code === 401 || error.code === 404) return { state: "failed" };
      if (error.code === 409) conflictAt = Date.now();
      // Telegram serves one reader. Leave it to the other one for a moment,
      // which can be a new pairing of this bot.
      pausedUntil =
        Date.now() +
        (error.retryMs || (error.code === 409 ? PAUSE_MS : RETRY_MS));
      return quiet(cursor);
    }
    answeredAt = Date.now();
    let next = cursor;
    for (const { update_id, message } of updates) {
      if (message?.chat.type === "private") {
        const text = message.text ?? "";
        if (PAIRING_LINK.test(text) && answeredAt - conflictAt < 3 * PAUSE_MS) {
          // The new pairing has to see this message, so do not confirm it.
          pausedUntil = Date.now() + PAUSE_MS;
          return { state: "idle", cursor: next };
        }
        if (message.from.id === owner.id) {
          const content = read(message);
          if (/^\/start(\s|$)/.test(text)) void greet();
          else if (content) {
            const left = begin + CALL_MS - Date.now();
            const complete = await withFile(content, accepts_media, left);
            // Without a confirmation, the next call gets this message again.
            if (!complete) return { state: "idle", cursor: next };
            return {
              state: "message",
              peer: owner.peer,
              external_id: `${token.split(":")[0]}:${message.message_id}`,
              cursor: String(update_id + 1),
              ...complete,
            };
          }
        }
      }
      next = String(update_id + 1);
    }
    return { state: "idle", cursor: next };
  }

  // Returns nothing when the download is worth another attempt.
  async function withFile({ text, media }, accepted, left) {
    if (!media) return { text };
    let reason = "Update Linger to receive it.";
    if (accepted) {
      reason = "It is larger than 1 MB.";
      if (fits(media.file)) {
        // A download gets most of a call, not the rest of this one.
        if (left < DOWNLOAD_MS) return undefined;
        try {
          const data = await download(media.file, AbortSignal.timeout(left));
          failedDownloads = 0;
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
            pausedUntil = Date.now() + RETRY_MS;
            return undefined;
          }
          failedDownloads = 0;
          reason = "The download failed. Ask for it again.";
        }
      }
    }
    return { text: `${missing(media.what, reason)}\n${text}`.trim() };
  }

  // Returns nothing for a file that is larger than Telegram said.
  async function download({ file_id }, signal) {
    const { file_path } = await call("getFile", { file_id });
    const response = await fetch(`${api}/file/bot${token}/${file_path}`, {
      signal,
    });
    if (!response.ok) throw new Error("Telegram did not send the file");
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > MAX_MEDIA_BYTES) return undefined;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  // Sends again only if Telegram certainly did not take the message, because
  // the owner would get it twice.
  async function deliver(method, params, ms = CALL_MS) {
    if (!connected()) return "rejected";
    const end = Date.now() + ms;
    for (;;) {
      try {
        await call(method, params, end - Date.now());
        return "sent";
      } catch (error) {
        const wait = error.retryMs || (neverSent(error) ? RETRY_MS : 0);
        if (wait && Date.now() + wait + RETRY_MS < end) await delay(wait);
        else if (wait || (error.code >= 400 && error.code < 500))
          return "rejected";
        else return "unknown";
      }
    }
  }

  // Telegram opens the first link of a message to preview it. Another Me can
  // write links that contain private data, so nothing may open them unasked.
  const sendText = (text) =>
    deliver("sendMessage", {
      chat_id: owner?.id,
      text,
      link_preview_options: { is_disabled: true },
    });

  // An older Linger does not say which language the owner reads.
  function greet() {
    const [language] = owner.language?.split("-") ?? [];
    return sendText(
      language
        ? (GREETING[language] ?? GREETING.en)
        : Object.values(GREETING).join("\n"),
    );
  }

  async function sendMedia({ filename, media_type, data_base64 }) {
    const type = media_type || "application/octet-stream";
    const file = new Blob([Buffer.from(data_base64, "base64")], { type });
    const end =
      Date.now() + (file.size > SMALL_FILE_BYTES ? UPLOAD_MS : CALL_MS);
    const upload = (method, field) => {
      const form = new FormData();
      form.set("chat_id", String(owner?.id));
      form.set(field, file, filename);
      return deliver(method, form, end - Date.now());
    };
    if (/^image\/(jpeg|png)$/.test(type) && file.size <= MAX_PHOTO_BYTES) {
      const state = await upload("sendPhoto", "photo");
      // Telegram refuses some images as photos, such as very long ones.
      if (state !== "rejected") return state;
    }
    return upload("sendDocument", "document");
  }

  async function setTyping({ active }) {
    clearInterval(typing);
    if (!connected()) return { state: "rejected" };
    if (active) {
      const end = Date.now() + TYPING_LIMIT_MS;
      const params = { chat_id: owner.id, action: "typing" };
      const show = async () => {
        if (Date.now() > end) clearInterval(timer);
        else
          await call("sendChatAction", params).catch(() =>
            clearInterval(timer),
          );
      };
      const timer = setInterval(show, TYPING_MS).unref();
      typing = timer;
      await show();
    }
    return { state: "sent" };
  }

  return {
    "channel/pair": pair,
    "channel/receive": receive,
    "channel/typing": setTyping,
    "channel/send": async ({ text }) => ({ state: await sendText(text) }),
    "channel/send_media": async (media) => ({ state: await sendMedia(media) }),
  };
}
