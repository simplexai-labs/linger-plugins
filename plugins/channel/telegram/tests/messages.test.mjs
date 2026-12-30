import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import {
  closedPort,
  connect,
  enter,
  newHome,
  open,
  OWNER,
  paired,
  setup,
  STRANGER,
} from "./fake-telegram.mjs";

test("answers only the owner in the private chat", async (t) => {
  const { fake, receive } = await paired(t);
  fake.push(STRANGER, { text: "Let me in" });
  fake.push(OWNER, { text: "In a group" }, { id: -5, type: "group" });
  fake.push(OWNER, { pinned_message: {} });
  fake.push(OWNER, { text: "Hello" });
  const message = await receive();
  assert.deepEqual(message, {
    state: "message",
    peer: "@ada (7001)",
    external_id: "100200:105",
    cursor: "506",
    text: "Hello",
  });
  assert.equal(fake.sent("sendMessage").length, 0);
});

test("gets a message again until Linger confirms it", async (t) => {
  const { fake, channel, cursor } = await paired(t);
  fake.push(OWNER, { text: "One" });
  fake.push(OWNER, { text: "Two" });
  const first = await channel.receive({ cursor });
  // Linger stopped before it saved the message.
  const again = await open(fake).receive({ cursor });
  assert.deepEqual(again, first);
  const second = await open(fake).receive({ cursor: first.cursor });
  assert.equal(second.text, "Two");
  assert.equal(fake.queue.length, 1);
});

test("waits for messages after a quick first answer", async (t) => {
  const { fake, receive } = await paired(t);
  assert.equal((await receive()).state, "idle");
  const waiting = receive();
  await delay(50);
  fake.push(OWNER, { text: "Later" });
  assert.equal((await waiting).text, "Later");
  assert.deepEqual(
    fake.sent("getUpdates").map(({ timeout }) => timeout),
    [0, 9],
  );
});

test("gives a slow network time, but answers before Linger stops waiting", async (t) => {
  const fake = await setup(t);
  const channel = open(fake);
  const timeout = t.mock.method(AbortSignal, "timeout");
  const limits = () => timeout.mock.calls.map((call) => call.arguments[0]);
  const pairing = enter(channel);
  // Both start at once, so together they take no longer than one.
  assert.deepEqual(limits(), [15_000, 15_000]);
  await pairing;
  const { peer, cursor } = await connect(fake, channel);
  await delay(20);
  timeout.mock.resetCalls();
  await channel.receive({ peer, cursor });
  const waiting = channel.receive({ peer, cursor });
  assert.equal(limits().length, 2);
  for (const ms of limits()) assert.ok(ms > 14_000 && ms <= 15_000, `${ms} ms`);
  fake.push(OWNER, { text: "Done" });
  await waiting;
});

test("says hello again when the owner taps Start again", async (t) => {
  const { fake, receive } = await paired(t);
  fake.push(OWNER, { text: "/start" });
  fake.push(OWNER, { text: "/starting is a normal word" });
  assert.equal((await receive()).text, "/starting is a normal word");
  await delay(20);
  assert.equal(fake.sent("sendMessage").length, 1);
});

test("reports an outage and a lost bot", async (t) => {
  const { fake, channel, cursor } = await paired(t);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  fake.answers.getUpdates = ["drop"];
  // Before the first answer, Linger must not show the channel as connected.
  assert.equal((await channel.receive({ cursor })).state, "failed");
  t.mock.timers.tick(5_000);
  // Ends each wait for messages at once.
  fake.push(STRANGER, { text: "Hi" });
  assert.equal((await channel.receive({ cursor })).state, "idle");
  fake.answers.getUpdates = ["drop", { error_code: 502 }];
  assert.deepEqual(await channel.receive({ cursor }), {
    state: "idle",
    cursor,
  });
  t.mock.timers.tick(61_000);
  assert.equal((await channel.receive({ cursor })).state, "failed");
  t.mock.timers.tick(5_000);
  assert.equal((await channel.receive({ cursor })).state, "idle");
  fake.answers.getUpdates = [{ error_code: 401 }];
  assert.equal((await channel.receive({ cursor })).state, "failed");

  // A login of version 1.0.0 has no token, and a new session no owner.
  const old = newHome(t);
  writeFileSync(join(old, "owner.json"), '{"bot":"100200","id":7001}');
  const other = open(fake, { home: old });
  assert.equal((await other.receive({ cursor })).state, "failed");
  assert.equal((await other.send({ text: "Hi" })).state, "rejected");
  const nobody = open(fake, { home: newHome(t) });
  assert.equal((await nobody.receive({ cursor })).state, "failed");
  assert.equal((await nobody.typing({ active: true })).state, "rejected");
});

test("receives files up to 1 MB", async (t) => {
  const { fake, receive } = await paired(t);
  fake.files = {
    small: Buffer.from("small"),
    voice: Buffer.from("voice"),
    pdf: Buffer.from("pdf"),
    liar: Buffer.alloc(1024 * 1024 + 1),
  };
  const size = (file_id, file_size) => ({ file_id, file_size });
  const big = 3_000_000;
  fake.push(OWNER, {
    photo: [size("tiny", 10), size("small", 1_000_000), size("large", big)],
    caption: "Look",
  });
  fake.push(OWNER, { voice: { ...size("voice", 5), mime_type: "audio/ogg" } });
  fake.push(OWNER, {
    document: {
      ...size("pdf", 3),
      file_name: "a.pdf",
      mime_type: "application/pdf",
    },
  });
  fake.push(OWNER, { video: size("movie", big), caption: "Holiday" });
  fake.push(OWNER, { document: { ...size("liar"), file_name: "b.zip" } });
  const file = ({ text, filename, media_type, data_base64 }) => [
    text,
    filename,
    media_type,
    Buffer.from(data_base64, "base64").toString(),
  ];
  assert.deepEqual(file(await receive()), [
    "Look",
    "photo.jpg",
    "image/jpeg",
    "small",
  ]);
  assert.deepEqual(file(await receive()), [
    "",
    "voice.ogg",
    "audio/ogg",
    "voice",
  ]);
  assert.deepEqual(file(await receive()), [
    "",
    "a.pdf",
    "application/pdf",
    "pdf",
  ]);
  assert.equal(
    (await receive()).text,
    "[Telegram video not received. It is larger than 1 MB.]\nHoliday",
  );
  assert.equal(
    (await receive()).text,
    '[Telegram file "b.zip" not received. It is larger than 1 MB.]',
  );
  fake.push(OWNER, { voice: size("voice", 5) });
  assert.equal(
    (await receive({})).text,
    "[Telegram voice message not received. Update Linger to receive it.]",
  );
});

test("tries a failed download again and then moves on", async (t) => {
  const { fake, receive } = await paired(t);
  fake.push(OWNER, {
    photo: [{ file_id: "gone", file_size: 1 }],
    caption: "Hi",
  });
  fake.push(OWNER, { text: "Next" });
  assert.equal((await receive()).state, "idle");
  assert.equal((await receive()).state, "idle");
  assert.equal(
    (await receive()).text,
    "[Telegram image not received. The download failed. Ask for it again.]\nHi",
  );
  assert.equal((await receive()).text, "Next");
});

test("describes messages without text or a file", async (t) => {
  const { fake, receive } = await paired(t);
  const location = { latitude: 1.5, longitude: 103.8 };
  const cases = [
    [
      {
        text: "\u{1f600} see docs or site",
        entities: [
          { type: "bold", offset: 3, length: 3 },
          { type: "text_link", offset: 7, length: 4, url: "https://a.test/" },
          { type: "text_link", offset: 15, length: 4, url: "https://b.test/" },
        ],
      },
      "\u{1f600} see docs (https://a.test/) or site (https://b.test/)",
    ],
    [{ sticker: { emoji: "\u{1f44d}" } }, "[Telegram sticker \u{1f44d}]"],
    [{ location }, "[Telegram location: 1.5, 103.8]"],
    [
      { location, venue: { title: "Cafe", address: "1 Road" } },
      "[Telegram location: Cafe, 1 Road, 1.5, 103.8]",
    ],
    [
      { contact: { first_name: "Bo", phone_number: "+100" } },
      "[Telegram contact: Bo, +100]",
    ],
    [
      { rich_message: { blocks: [] } },
      "[Telegram formatted message not received. This channel does not support it.]",
    ],
  ];
  for (const [content] of cases) fake.push(OWNER, content);
  for (const [, text] of cases) assert.equal((await receive()).text, text);
});

test("sends text once and says what happened", async (t) => {
  const { fake, channel } = await paired(t);
  const send = async (...answers) => {
    fake.answers.sendMessage = answers;
    fake.calls.length = 0;
    const { state } = await channel.send({ text: "<b>&" });
    return [state, fake.sent("sendMessage").length];
  };
  assert.deepEqual(await send(), ["sent", 1]);
  const { method, ...message } = fake.calls[0];
  assert.deepEqual(message, {
    chat_id: OWNER.id,
    text: "<b>&",
    link_preview_options: { is_disabled: true },
  });
  assert.deepEqual(await send({ error_code: 403 }), ["rejected", 1]);
  const slow = (seconds) => ({
    error_code: 429,
    parameters: { retry_after: seconds },
  });
  assert.deepEqual(await send(slow(1)), ["sent", 2]);
  assert.deepEqual(await send(slow(60)), ["rejected", 1]);
  // Telegram may have taken these, so do not send them again.
  assert.deepEqual(await send("drop"), ["unknown", 1]);
  assert.deepEqual(await send({ error_code: 500 }), ["unknown", 1]);
});

test("sends a text again if it never left this Computer", async (t) => {
  const { fake } = await paired(t);
  const closed = await closedPort();
  const channel = open(fake, { api: closed });
  const real = globalThis.fetch;
  let tries = 0;
  t.mock.method(globalThis, "fetch", (url, options) => {
    tries += 1;
    return real(tries < 2 ? url : url.replace(closed, fake.api), options);
  });
  assert.equal((await channel.send({ text: "Hi" })).state, "sent");
  assert.equal(tries, 2);
});

test("sends images as photos and everything else as files", async (t) => {
  const { fake, channel } = await paired(t);
  const send = async (filename, media_type, answers = {}) => {
    fake.answers = answers;
    fake.calls.length = 0;
    const data_base64 = Buffer.from("data").toString("base64");
    const { state } = await channel.send_media({
      filename,
      media_type,
      data_base64,
    });
    return [state, ...fake.calls.map(({ method }) => method)];
  };
  assert.deepEqual(await send("a.png", "image/png"), ["sent", "sendPhoto"]);
  assert.deepEqual(await send("a.pdf", "application/pdf"), [
    "sent",
    "sendDocument",
  ]);
  const { chat_id, document } = fake.calls[0];
  assert.equal(chat_id, String(OWNER.id));
  assert.equal(document.name, "a.pdf");
  assert.equal(document.type, "application/pdf");
  assert.equal(await document.text(), "data");
  const refused = { sendPhoto: [{ error_code: 400 }] };
  assert.deepEqual(await send("long.png", "image/png", refused), [
    "sent",
    "sendPhoto",
    "sendDocument",
  ]);
  const lost = { sendPhoto: ["drop"] };
  assert.deepEqual(await send("a.png", "image/png", lost), [
    "unknown",
    "sendPhoto",
  ]);
  const large = { sendDocument: ["page"] };
  assert.deepEqual(await send("a.zip", "", large), [
    "rejected",
    "sendDocument",
  ]);
});

test("gives only large files more time than an older Linger waits", async (t) => {
  const { channel } = await paired(t);
  const timeout = t.mock.method(AbortSignal, "timeout");
  const limitFor = async (bytes) => {
    const data_base64 = Buffer.alloc(bytes).toString("base64");
    await channel.send_media({ filename: "a.bin", data_base64 });
    return timeout.mock.calls.at(-1).arguments[0];
  };
  const small = await limitFor(512 * 1024);
  assert.ok(small > 10_000 && small < 18_000, `${small} ms`);
  const large = await limitFor(512 * 1024 + 1);
  assert.ok(large > 150_000 && large < 170_000, `${large} ms`);
});

test("shows typing until it is told to stop or Telegram refuses", async (t) => {
  const { fake, channel } = await paired(t);
  const ticks = [];
  t.mock.method(globalThis, "setInterval", (run) => {
    ticks.push(run);
    return { unref: () => ticks.length };
  });
  const cleared = [];
  t.mock.method(globalThis, "clearInterval", (id) => cleared.push(id));
  assert.equal((await channel.typing({ active: true })).state, "sent");
  await ticks[0]();
  assert.deepEqual(
    fake.sent("sendChatAction").map(({ action }) => action),
    ["typing", "typing"],
  );
  await channel.typing({ active: false });
  assert.deepEqual(cleared, [undefined, 1]);
  fake.answers.sendChatAction = [{ error_code: 429 }];
  await channel.typing({ active: true });
  assert.equal(cleared.at(-1), 2);
});
