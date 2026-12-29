import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, mock, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createChannel } from "../bin/whatsapp.mjs";

const OWNER = "user:50972923564215";
// Larger than JavaScript can hold exactly.
const START = 9007199254740993n;

// Waiting moves a virtual clock, so minutes of backoff pass at once.
beforeEach(() => mock.timers.enable({ apis: ["Date", "setInterval"] }));
afterEach(() => mock.timers.reset());
const sleep = async (ms) => mock.timers.tick(ms);

// Answers like the developer manual describes. `faults` replace the next answers.
class FakeWhatsApp {
  entries = [];
  requests = [];
  faults = [];
  head = START;

  constructor(key = "secret-key") {
    this.channel = createChannel(key, {
      fetch: (url, init) => this.#answer(new URL(url), init),
      sleep,
    });
  }

  call(method, params) {
    return this.channel[`channel/${method}`](params);
  }

  message(id, text, from = OWNER) {
    this.add({ from, id, type: "text", text: { body: text } });
  }

  add(message) {
    this.entries.push({ offset: this.head++, messages: [message] });
  }

  receipt(id) {
    const status = { id, status: "read", recipient_id: OWNER };
    this.entries.push({ offset: this.head++, statuses: [status] });
  }

  sent(path) {
    return this.requests.filter((r) => r.path === path).map((r) => r.body);
  }

  async #answer(url, init) {
    const { pathname: path, searchParams } = url;
    assert.equal(url.origin, "https://api.whatsapp.com");
    assert.equal(init.headers.authorization, "Bearer secret-key");
    const body =
      init.body instanceof FormData ? init.body : JSON.parse(init.body ?? "{}");
    this.requests.push({
      path: path.replace("/agent/v1", ""),
      body,
      at: Date.now(),
    });
    const fault = this.faults.shift();
    if (fault instanceof Error) throw fault;
    if (fault) return Response.json(fault.body ?? {}, fault);
    switch (path) {
      case "/agent/v1/updates":
        return this.#updates(BigInt(searchParams.get("offset")));
      case "/agent/v1/media":
        return Response.json({ id: "media-1" });
      case "/agent/v1/statuses":
        return Response.json({ success: true });
      default:
        return Response.json({ messages: [{ id: "wamid.sent" }] });
    }
  }

  #updates(offset) {
    const batch = this.entries.filter((e) => e.offset >= offset).slice(0, 100);
    if (batch.length === 0) return new Response(null, { status: 204 });
    const value = {
      messages: batch.flatMap((e) => e.messages ?? []),
      statuses: batch.flatMap((e) => e.statuses ?? []),
    };
    const page = { entry: [{ changes: [{ value }] }], next_offset: 0 };
    const next = batch.at(-1).offset + 1n;
    return new Response(
      JSON.stringify(page).replace('"next_offset":0', `"next_offset":${next}`),
    );
  }
}

// Follows the cursor like Linger does.
async function receiveAll(whatsapp, cursor) {
  const texts = [];
  for (;;) {
    const result = await whatsapp.call("receive", { peer: OWNER, cursor });
    if (result.state === "message") texts.push(result.text);
    else if (!result.cursor) return { texts, cursor, state: result.state };
    cursor = result.cursor ?? cursor;
  }
}

function notice(result) {
  assert.equal(result.state, "waiting");
  const [component] = result.challenge.components;
  assert.ok([...component.label].length <= 256);
  assert.ok(component.translations.zh);
  return component;
}

async function pairedAt(whatsapp) {
  await whatsapp.call("pair", {});
  whatsapp.message("wamid.first", "Hello");
  const { cursor } = await whatsapp.call("pair", {});
  return cursor;
}

test("pairs with the first new message and delivers it", async () => {
  const whatsapp = new FakeWhatsApp();
  assert.match(notice(await whatsapp.call("pair", {})).label, /send it a mess/);
  whatsapp.message("wamid.1", "Hello");
  const paired = await whatsapp.call("pair", {});
  assert.equal(paired.state, "paired");
  assert.equal(paired.peer, OWNER);
  const { texts } = await receiveAll(whatsapp, paired.cursor);
  assert.deepEqual(texts, ["Hello"]);
});

test("earlier messages neither pair nor reach Another Me", async () => {
  const whatsapp = new FakeWhatsApp();
  for (let i = 0; i < 150; i += 1) whatsapp.message(`wamid.old${i}`, "Old");
  assert.match(notice(await whatsapp.call("pair", {})).label, /Checking/);
  assert.match(notice(await whatsapp.call("pair", {})).label, /Checking/);
  assert.match(notice(await whatsapp.call("pair", {})).label, /send it a mess/);
  whatsapp.message("wamid.new", "New");
  const { cursor } = await whatsapp.call("pair", {});
  assert.deepEqual((await receiveAll(whatsapp, cursor)).texts, ["New"]);
});

test("pairing explains a rejected key and a missing connection", async () => {
  for (const status of [400, 401]) {
    const whatsapp = new FakeWhatsApp();
    whatsapp.faults.push({ status });
    const { label, tone } = notice(await whatsapp.call("pair", {}));
    assert.match(label, /did not accept the API key/);
    assert.equal(tone, "error");
  }
  const unusable = new FakeWhatsApp("two words");
  assert.match(notice(await unusable.call("pair", {})).label, /API key/);
  assert.equal(unusable.requests.length, 0);

  const whatsapp = new FakeWhatsApp();
  whatsapp.faults.push(new TypeError("fetch failed"));
  assert.match(notice(await whatsapp.call("pair", {})).label, /cannot reach/);
  assert.match(notice(await whatsapp.call("pair", {})).label, /send it a mess/);
});

test("a restarted process continues inside a batch", async () => {
  const whatsapp = new FakeWhatsApp();
  for (const n of [1, 2, 3]) whatsapp.message(`wamid.${n}`, `Message ${n}`);
  const peer = OWNER;
  const first = await whatsapp.call("receive", { peer, cursor: `${START}` });
  assert.equal(first.external_id, "wamid.1");
  // Linger repeats a call when it could not store the message.
  const again = await whatsapp.call("receive", { peer, cursor: `${START}` });
  assert.deepEqual(again, first);

  const restarted = new FakeWhatsApp();
  restarted.entries = whatsapp.entries;
  const { texts, cursor } = await receiveAll(restarted, first.cursor);
  assert.deepEqual(texts, ["Message 2", "Message 3"]);
  assert.equal(cursor, `${START + 3n}`);

  // WhatsApp can delete a message after it was marked as read.
  const deleted = new FakeWhatsApp();
  deleted.entries = whatsapp.entries.slice(1);
  assert.deepEqual((await receiveAll(deleted, first.cursor)).texts, texts);
});

test("skips receipts, reactions and other senders", async () => {
  const whatsapp = new FakeWhatsApp();
  whatsapp.receipt("wamid.sent");
  whatsapp.message("wamid.1", "From someone else", "user:1");
  const reaction = { message_id: "wamid.sent", emoji: "\u{1f44d}" };
  whatsapp.add({ from: OWNER, id: "wamid.2", type: "reaction", reaction });
  const { texts, cursor } = await receiveAll(whatsapp, `${START}`);
  assert.deepEqual(texts, []);
  assert.equal(cursor, `${START + 3n}`);
});

test("names an attachment that it cannot deliver", async () => {
  const whatsapp = new FakeWhatsApp();
  const add = (type, media) =>
    whatsapp.add({ from: OWNER, id: `wamid.${type}`, type, [type]: media });
  add("image", { id: "1", caption: "Look at this" });
  add("audio", { id: "2", voice: true });
  add("document", { id: "3", filename: "report.pdf" });
  const { texts } = await receiveAll(whatsapp, `${START}`);
  const rest = "not received. This channel receives text only.]";
  assert.deepEqual(texts, [
    `[WhatsApp image ${rest}\nLook at this`,
    `[WhatsApp voice message ${rest}`,
    `[WhatsApp document "report.pdf" ${rest}`,
  ]);
});

test("rides out a short outage and reports a long one", async () => {
  const whatsapp = new FakeWhatsApp();
  const receive = async () =>
    (await whatsapp.call("receive", { peer: OWNER, cursor: `${START}` })).state;
  // Nothing worked yet, so do not let Linger show a connection.
  whatsapp.faults = [new TypeError("fetch failed")];
  assert.equal(await receive(), "failed");
  assert.equal(await receive(), "idle");

  const outage = [409, 429, 500, 502].map((status) => ({ status }));
  whatsapp.faults = outage;
  while (whatsapp.faults.length) assert.equal(await receive(), "idle");
  whatsapp.message("wamid.1", "Back");
  while ((await receive()) === "idle");
  assert.equal(whatsapp.faults.length, 0);

  whatsapp.entries = [];
  whatsapp.faults = Array(10).fill(new TypeError("fetch failed"));
  const started = Date.now();
  const cursor = `${START + 1n}`;
  let state = "idle";
  while (state === "idle")
    ({ state } = await whatsapp.call("receive", { peer: OWNER, cursor }));
  assert.equal(state, "failed");
  const seconds = (Date.now() - started) / 1000;
  assert.ok(seconds > 60 && seconds < 180, `${seconds} seconds`);
});

test("reports a key that stops working", async () => {
  const whatsapp = new FakeWhatsApp();
  const cursor = await pairedAt(whatsapp);
  whatsapp.faults = [{ status: 400 }];
  const result = await whatsapp.call("receive", { peer: OWNER, cursor });
  assert.deepEqual(result, { state: "failed" });
});

test("stays within the request limits", async () => {
  const whatsapp = new FakeWhatsApp();
  const params = { peer: OWNER, cursor: `${START}`, text: "Hi" };
  const repeat = async (method, state) => {
    for (let i = 0; i < 40; i += 1) {
      const started = Date.now();
      assert.deepEqual(await whatsapp.call(method, params), { state });
      // Linger stops the program after 18 seconds.
      assert.ok(Date.now() - started < 12_500);
    }
  };
  await repeat("receive", "idle");
  await repeat("send", "sent");
  const busiestMinute = (path) => {
    const times = whatsapp.requests.filter((r) => r.path === path);
    const during = ({ at }) =>
      times.filter((r) => r.at >= at && r.at < at + 60_000).length;
    return Math.max(...times.map(during));
  };
  assert.ok(busiestMinute("/updates") <= 15);
  assert.ok(busiestMinute("/messages") <= 12);
});

test("sends text and reports what happened to it", async () => {
  const send = async (...faults) => {
    const whatsapp = new FakeWhatsApp();
    whatsapp.faults = faults;
    const { state } = await whatsapp.call("send", { peer: OWNER, text: "Hi" });
    return { state, bodies: whatsapp.sent("/messages") };
  };
  const { state, bodies } = await send();
  assert.equal(state, "sent");
  assert.deepEqual(bodies, [
    {
      messaging_product: "whatsapp",
      to: OWNER,
      type: "text",
      text: { body: "Hi" },
    },
  ]);
  const notAccepted = { status: 503, body: { error: { code: 131016 } } };
  const retried = await send({ status: 429 }, notAccepted);
  assert.deepEqual([retried.state, retried.bodies.length], ["sent", 3]);
  const limited = await send(...Array(20).fill({ status: 429 }));
  assert.equal(limited.state, "rejected");
  // Sending again could deliver these twice.
  for (const fault of [
    { status: 500 },
    { status: 503 },
    new TypeError("reset"),
  ]) {
    const result = await send(fault);
    assert.deepEqual([result.state, result.bodies.length], ["unknown", 1]);
  }
  assert.equal((await send({ status: 403 })).state, "rejected");
  // A Wi-Fi sign-in page also answers 200.
  assert.equal((await send({ status: 200 })).state, "unknown");
});

test("sends images as images and everything else as documents", async () => {
  const whatsapp = new FakeWhatsApp();
  const media = async (filename, media_type) => {
    const data_base64 = Buffer.from("bytes").toString("base64");
    const params = { peer: OWNER, filename, media_type, data_base64 };
    assert.deepEqual(await whatsapp.call("send_media", params), {
      state: "sent",
    });
    const form = whatsapp.sent("/media").at(-1);
    assert.equal(form.get("messaging_product"), "whatsapp");
    assert.equal(await form.get("file").text(), "bytes");
    assert.equal(form.get("file").name, filename);
    const { type, [type]: payload } = whatsapp.sent("/messages").at(-1);
    return [form.get("type"), type, payload];
  };
  const id = "media-1";
  assert.deepEqual(await media("a.png", "image/png"), [
    "image/png",
    "image",
    { id },
  ]);
  assert.deepEqual(await media("a.txt", "Text/Plain; charset=utf-8"), [
    "text/plain",
    "document",
    { id, filename: "a.txt" },
  ]);
  for (const [name, mime] of [
    ["a.webp", "image/webp"],
    ["a.md", "text/markdown"],
  ])
    assert.deepEqual(await media(name, mime), [
      "application/octet-stream",
      "document",
      { id, filename: name },
    ]);

  whatsapp.faults = [{ status: 400 }];
  const params = { peer: OWNER, filename: "a.png", data_base64: "" };
  const before = whatsapp.sent("/messages").length;
  assert.deepEqual(await whatsapp.call("send_media", params), {
    state: "rejected",
  });
  assert.equal(whatsapp.sent("/messages").length, before);
});

test("keeps the typing indicator until the reply", async () => {
  const whatsapp = new FakeWhatsApp();
  const typing = (active) => whatsapp.call("typing", { peer: OWNER, active });
  assert.deepEqual(await typing(true), { state: "rejected" });
  await receiveAll(whatsapp, await pairedAt(whatsapp));

  assert.deepEqual(await typing(true), { state: "sent" });
  assert.deepEqual(whatsapp.sent("/statuses"), [
    {
      messaging_product: "whatsapp",
      status: "read",
      message_id: "wamid.first",
      typing_indicator: { type: "text" },
    },
  ]);
  mock.timers.tick(20_000);
  assert.equal(whatsapp.sent("/statuses").length, 2);
  assert.deepEqual(await typing(false), { state: "sent" });
  mock.timers.tick(60_000);
  assert.equal(whatsapp.sent("/statuses").length, 2);

  // An unanswered message must not show typing forever.
  await typing(true);
  mock.timers.tick(600_000);
  assert.equal(whatsapp.sent("/statuses").length, 3 + 6);
});

test("the program speaks JSON-RPC over stdio", () => {
  const program = fileURLToPath(new URL("../bin/channel.mjs", import.meta.url));
  const lines = [
    "{",
    '{"id":1,"method":"toString"}',
    // No key, so this does not contact WhatsApp.
    '{"id":2,"method":"channel/pair","params":{}}',
  ];
  const { stdout, stderr, status } = spawnSync(program, {
    encoding: "utf8",
    // Node.js does not support this proxy type.
    env: { PATH: process.env.PATH, HTTPS_PROXY: "socks5h://127.0.0.1:9" },
    input: `${lines.join("\n")}\n`,
  });
  assert.equal(status, 0);
  assert.equal(stderr, "");
  const [invalid, unknown, pair] = stdout.trim().split("\n").map(JSON.parse);
  assert.equal(invalid.error.code, -32603);
  assert.deepEqual([unknown.id, unknown.error.code], [1, -32601]);
  assert.equal(pair.id, 2);
  assert.match(notice(pair.result).label, /API key/);
});
