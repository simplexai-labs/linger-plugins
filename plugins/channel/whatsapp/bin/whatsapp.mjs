// Client for the WhatsApp Agent Platform, developer manual version 1:
// https://www.whatsapp.com/developer/WhatsApp-Agent-Platform-Developer-Manual.pdf
import { setTimeout as delay } from "node:timers/promises";

const API = "https://api.whatsapp.com/agent/v1";

// Linger gives up on a call after 18 seconds.
const CALL_MS = 16_500;
// Part of a call kept for the network. Polls and retries end before it.
const NETWORK_MS = 4_000;

const MAX_POLL_FAILURES = 5;
const MAX_BACKOFF_MS = 60_000;

// WhatsApp hides the typing indicator after 25 seconds.
const TYPING_REFRESH_MS = 20_000;
const TYPING_REFRESHES = 6;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png"]);
const DOCUMENT_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

function notice(label, zh, tone = "info") {
  return {
    state: "waiting",
    challenge: {
      type: "view",
      components: [{ type: "notice", label, translations: { zh }, tone }],
    },
  };
}

const CHECKING = notice(
  "Checking your WhatsApp agent. This can take a minute if it has many earlier messages.",
  "正在检查你的 WhatsApp agent。如果之前的消息较多，可能需要一分钟。",
);
const SEND_A_MESSAGE = notice(
  "In WhatsApp, open the chat with your agent and send it a message. Another Me will answer there.",
  "在 WhatsApp 中打开与这个 agent 的聊天，发送一条消息。Another Me 会在那里回复你。",
);
const OFFLINE = notice(
  "This Computer cannot reach WhatsApp. Check its network or proxy. Linger keeps trying.",
  "这台电脑无法连接 WhatsApp。请检查网络或代理，Linger 会继续重试。",
  "error",
);
const KEY_REJECTED = notice(
  "WhatsApp did not accept the API key. Copy it again from your agent in WhatsApp, save it in this plugin's settings, then reconnect.",
  "WhatsApp 不接受这个 API 密钥。请在 WhatsApp 中重新复制 agent 的密钥，保存到此插件的设置中，然后重新连接。",
  "error",
);

// Returns how long to wait before the next request, so that no 60 seconds hold
// more than `limit` requests. The first `burst` requests do not wait.
function pacer(limit, burst) {
  const gap = 60_000 / (limit - burst);
  let due = 0;
  return () => {
    const now = Date.now();
    due = Math.max(due, now) + gap;
    return Math.max(0, due - burst * gap - now);
  };
}

function textOf(message) {
  const { type } = message;
  if (type === "text") return message.text?.body;
  if (type === "reaction") return undefined;
  // Linger accepts only text from a plugin. Name what is missing, so that
  // Another Me can ask for it instead of the message disappearing.
  const { caption, filename, voice } = message[type] ?? {};
  const kind = voice ? "voice message" : type;
  const name = filename ? ` ${JSON.stringify(filename)}` : "";
  const missing = `[WhatsApp ${kind}${name} not received. This channel receives text only.]`;
  return caption ? `${missing}\n${caption}` : missing;
}

export function createChannel(
  key,
  { fetch = globalThis.fetch, sleep = delay } = {},
) {
  const apiKey = key?.trim() ?? "";
  // Any other character would make fetch fail like a broken network.
  const usableKey = /^[\x21-\x7e]+$/.test(apiKey);
  // WhatsApp allows 15 polls and 12 messages a minute.
  const pollDelay = pacer(15, 5);
  const sendDelay = pacer(12, 4);

  let online = false;
  let failures = 0;
  let retryAt = 0;
  let pairing = { offset: "0", caughtUp: false, view: CHECKING };
  let batch;
  let lastReceivedId;
  let typingTimer;
  let sending = Promise.resolve();

  async function request(path, init, deadline) {
    const response = await fetch(API + path, {
      ...init,
      headers: { ...init?.headers, authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
    });
    const text = await response.text();
    let body;
    try {
      // Offsets are 64-bit. Keep their digits, because a number would round them.
      body = JSON.parse(text, (name, value, context) =>
        name === "next_offset" ? context.source : value,
      );
    } catch {
      // Not from WhatsApp, for example a Wi-Fi sign-in page.
    }
    return { status: response.status, body };
  }

  function post(path, payload, deadline) {
    return request(
      path,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
      },
      deadline,
    );
  }

  async function poll(offset, hold, deadline) {
    if (!usableKey) return { state: "rejected" };
    const wait = Math.max(retryAt - Date.now(), pollDelay());
    const longest = deadline - Date.now() - NETWORK_MS;
    await sleep(Math.min(wait, longest));
    if (wait > longest) return { state: "busy" };

    const seconds = hold
      ? Math.max(1, Math.floor((deadline - Date.now() - NETWORK_MS) / 1000))
      : 0;
    let status;
    let body;
    try {
      ({ status, body } = await request(
        `/updates?offset=${offset}&limit=100&timeout=${seconds}`,
        undefined,
        deadline,
      ));
    } catch {
      // No answer. Polling does not consume messages, so ask again later.
    }
    const next = status === 200 ? body?.next_offset : undefined;
    if (status === 204 || next) {
      online = true;
      failures = 0;
      if (!next) return { state: "empty" };
      const messages = (body.entry ?? [])
        .flatMap((entry) => entry.changes ?? [])
        .flatMap((change) => change.value?.messages ?? []);
      return { state: "updates", next, messages };
    }
    if ([400, 401, 403].includes(status)) return { state: "rejected" };
    failures += 1;
    retryAt = Date.now() + Math.min(2_000 * 2 ** failures, MAX_BACKOFF_MS);
    // 409: another poll for this agent replaced this one.
    return { state: status === 409 || status === 429 ? "busy" : "offline" };
  }

  async function pair(_params, deadline) {
    const { offset, caughtUp } = pairing;
    const result = await poll(offset, caughtUp, deadline);
    if (result.state === "rejected") return KEY_REJECTED;
    if (result.state === "offline") return OFFLINE;
    if (result.state === "empty") {
      // Every message from here on was sent after pairing started.
      pairing = { offset, caughtUp: true, view: SEND_A_MESSAGE };
    }
    if (result.state === "updates") {
      // WhatsApp delivers only messages from the account that owns the key.
      const first = caughtUp && result.messages.find((m) => textOf(m)?.trim());
      // Keep the offset, so that Another Me answers this first message.
      if (first) return { state: "paired", peer: first.from, cursor: offset };
      pairing = { ...pairing, offset: result.next };
    }
    return pairing.view;
  }

  // A cursor is the offset of a batch, followed by the last delivered message
  // when the batch has more. A restarted process can continue from it.
  async function receive({ peer, cursor }, deadline) {
    const [, offset, delivered] = /^(\d+)(?: (\S+))?$/.exec(cursor ?? "") ?? [];
    if (!offset) return { state: "failed" };
    if (batch?.offset !== offset) {
      const result = await poll(offset, true, deadline);
      if (result.state === "empty") return { state: "idle" };
      if (result.state !== "updates") {
        // After "failed", Linger shows an error and waits a minute. Report a
        // rejected key and a long outage that way, but ride out a short one.
        const brief = online && failures <= MAX_POLL_FAILURES;
        const retry = brief && result.state !== "rejected";
        return { state: retry ? "idle" : "failed" };
      }
      batch = {
        offset,
        next: result.next,
        messages: result.messages.filter(
          (m) => m.from === peer && textOf(m)?.trim(),
        ),
      };
    }
    // WhatsApp can delete a message that was marked as read. Then the batch
    // starts over, and Linger ignores the messages it already has.
    const index = batch.messages.findIndex((m) => m.id === delivered) + 1;
    const message = batch.messages[index];
    if (!message) return { state: "idle", cursor: batch.next };
    lastReceivedId = message.id;
    const last = index === batch.messages.length - 1;
    return {
      state: "message",
      peer,
      external_id: message.id,
      text: textOf(message),
      cursor: last ? batch.next : `${offset} ${message.id}`,
    };
  }

  async function deliver(message, deadline) {
    let wait = sendDelay();
    for (let backoff = 1_000; ; backoff *= 2) {
      if (Date.now() + wait > deadline - NETWORK_MS) return "rejected";
      await sleep(wait);
      let status;
      let body;
      try {
        ({ status, body } = await post("/messages", message, deadline));
      } catch {
        return "unknown";
      }
      if (body?.messages?.[0]?.id) return "sent";
      // WhatsApp did not take the message, so sending it again is safe.
      const refused =
        status === 429 || (status === 503 && body?.error?.code === 131016);
      if (!refused)
        return status >= 400 && status < 500 ? "rejected" : "unknown";
      wait = backoff;
    }
  }

  // WhatsApp does not keep the order of messages that are sent at once.
  function inOrder(task) {
    const result = sending.then(task);
    sending = result.catch(() => undefined);
    return result;
  }

  function send({ peer, text }, deadline) {
    return inOrder(async () => ({
      state: await deliver(
        { to: peer, type: "text", text: { body: text } },
        deadline,
      ),
    }));
  }

  function sendMedia(params, deadline) {
    const { peer, filename, media_type, data_base64 } = params;
    const mime = (media_type ?? "").split(";")[0].trim().toLowerCase();
    const type = IMAGE_TYPES.has(mime) ? "image" : "document";
    const known = type === "image" || DOCUMENT_TYPES.has(mime);
    const uploadType = known ? mime : "application/octet-stream";
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("type", uploadType);
    form.set(
      "file",
      new Blob([Buffer.from(data_base64, "base64")], { type: uploadType }),
      filename,
    );
    return inOrder(async () => {
      let id;
      try {
        const upload = { method: "POST", body: form };
        id = (await request("/media", upload, deadline)).body?.id;
      } catch {
        // Nothing reached the chat yet.
      }
      if (!id) return { state: "rejected" };
      const media = type === "document" ? { id, filename } : { id };
      return {
        state: await deliver({ to: peer, type, [type]: media }, deadline),
      };
    });
  }

  async function showTyping(messageId, deadline) {
    const { status } = await post(
      "/statuses",
      {
        status: "read",
        message_id: messageId,
        typing_indicator: { type: "text" },
      },
      deadline,
    );
    return status === 200;
  }

  async function typing({ active }, deadline) {
    clearInterval(typingTimer);
    // WhatsApp has no call to hide the indicator. A reply does that.
    if (!active) return { state: "sent" };
    if (!lastReceivedId) return { state: "rejected" };
    const messageId = lastReceivedId;
    let left = TYPING_REFRESHES;
    typingTimer = setInterval(() => {
      left -= 1;
      if (left === 0) clearInterval(typingTimer);
      showTyping(messageId, Date.now() + CALL_MS).catch(() => undefined);
    }, TYPING_REFRESH_MS).unref();
    const shown = await showTyping(messageId, deadline).catch(() => false);
    return { state: shown ? "sent" : "rejected" };
  }

  const call = (handler) => (params) => handler(params, Date.now() + CALL_MS);
  return {
    "channel/pair": call(pair),
    "channel/receive": call(receive),
    "channel/send": call(send),
    "channel/send_media": call(sendMedia),
    "channel/typing": call(typing),
  };
}
