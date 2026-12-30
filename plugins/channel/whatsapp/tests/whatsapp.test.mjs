import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import timers, { setTimeout as delay } from "node:timers/promises";

import { createChannel } from "../bin/whatsapp.mjs";

const ME = { id: "15551234567:7@s.whatsapp.net", lid: "99887766:7@lid" };
const PEER = "+15557654321";
const OWNER = {
  remoteJid: "55443322@lid",
  remoteJidAlt: "15557654321@s.whatsapp.net",
};
const STRANGER = "15550001111@s.whatsapp.net";

// Stands in for the Baileys socket. The test plays the part of WhatsApp.
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), "whatsapp-test-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const accounts = {
    "15551234567@s.whatsapp.net": ME.lid,
    [OWNER.remoteJidAlt]: OWNER.remoteJid,
  };
  const fake = {
    home,
    accounts,
    sockets: [],
    sent: [],
    read: [],
    shown: [],
    logouts: 0,
    answer: {},
  };
  function connect(config) {
    const socket = {
      config,
      ev: new EventEmitter(),
      ws: new EventEmitter(),
      connect: async () => {},
      async sendMessage(jid, content, { messageId: id }) {
        if (fake.answer instanceof Error) throw fake.answer;
        fake.sent.push({ jid, ...content });
        if (fake.answer)
          setImmediate(() =>
            socket.ws.emit("CB:ack,class:message", {
              attrs: { id, ...fake.answer },
            }),
          );
      },
      async onWhatsApp(number) {
        const jid = `${number.slice(1)}@s.whatsapp.net`;
        return [{ jid, exists: fake.accounts[jid] !== undefined }];
      },
      signalRepository: {
        lidMapping: { getLIDForPN: async (jid) => fake.accounts[jid] },
      },
      async readMessages(keys) {
        fake.read.push(...keys);
      },
      async sendPresenceUpdate(...presence) {
        fake.shown.push(presence);
      },
      async logout() {
        fake.logouts += 1;
      },
    };
    fake.sockets.push(socket);
    return socket;
  }
  fake.start = () =>
    createChannel(home, {
      connect,
      download: (...file) => fake.download(...file),
      webVersion: async () => ({ version: [2, 3000, 1] }),
    });
  fake.update = (update) =>
    fake.sockets.at(-1).ev.emit("connection.update", update);
  fake.close = (statusCode) =>
    fake.update({
      connection: "close",
      lastDisconnect: { error: { output: { statusCode } } },
    });
  fake.link = () => {
    const { config, ev } = fake.sockets.at(-1);
    config.auth.creds.me = ME;
    ev.emit("creds.update", {});
    fake.update({ connection: "open" });
  };
  fake.message = (id, message, key = {}) =>
    fake.sockets.at(-1).ev.emit("messages.upsert", {
      type: "notify",
      messages: [{ key: { id, fromMe: false, ...OWNER, ...key }, message }],
    });
  fake.say = (id, text, key) => fake.message(id, { conversation: text }, key);
  return fake;
}

const pair = (channel, verify_code) => channel["channel/pair"]({ verify_code });
const view = async (channel, answer) =>
  (await pair(channel, answer)).challenge.components;
const receive = (channel, cursor) =>
  channel["channel/receive"]({ peer: PEER, cursor, accepts_media: true });
const send = (channel, text = "Hi") =>
  channel["channel/send"]({ peer: PEER, text });

async function paired(t) {
  const fake = setup(t);
  const channel = fake.start();
  await pair(channel);
  fake.link();
  assert.equal((await pair(channel, PEER)).state, "paired");
  fake.sent.length = 0;
  return { fake, channel };
}

test("needs one scan, then asks for the owner's number", async (t) => {
  const fake = setup(t);
  const channel = fake.start();

  assert.match((await view(channel))[0].label, /^Connecting/);
  fake.update({ qr: "code-1" });
  const [scan, qr] = await view(channel);
  assert.deepEqual(qr, { type: "qr", value: "code-1" });
  assert.match(scan.label, /Linked devices/);
  fake.update({ qr: "code-2" });
  assert.equal((await view(channel))[1].value, "code-2");

  // WhatsApp names the account, then asks for a new connection.
  fake.sockets[0].config.auth.creds.me = ME;
  fake.close(515);
  const [linked, intro, input] = await view(channel);
  assert.equal(linked.value, "+15551234567");
  assert.match(intro.label, /number you use yourself/);
  assert.equal(input.type, "input");
  for (const wrong of ["13800138000", "+0 123", "+1 555", "hello"]) {
    const [same, problem, again] = await view(channel, wrong);
    assert.deepEqual(same, linked);
    assert.match(problem.label, /country code/);
    assert.deepEqual(again, input);
  }
  assert.match((await view(channel, "+1 (555) 765-4321"))[0].label, /^Conn/);
  assert.equal(fake.sent.length, 0);

  fake.link();
  const paired = {
    state: "paired",
    peer: PEER,
    account: "+15551234567",
    cursor: "0",
  };
  assert.deepEqual(await pair(channel), paired);
  assert.deepEqual(await pair(channel), paired);
  assert.equal(fake.sent.length, 1);
  assert.equal(fake.sent[0].jid, OWNER.remoteJidAlt);
  assert.match(fake.sent[0].text, /^Connected/);
  assert.ok(existsSync(join(fake.home, "session", "creds.json")));
  assert.equal(fake.sockets.length, 1);
  for (const part of [scan, linked, intro, input]) {
    assert.ok(part.translations.zh);
    assert.ok([...part.label].length <= 256, part.label);
  }
});

test("greets in the owner's language, or in both when Linger is older", async (t) => {
  for (const [language, expected] of [
    ["en", /^Connected[^\n]*$/],
    ["zh-CN", /^已连接[^\n]*$/],
    ["fr", /^Connected[^\n]*$/],
    [undefined, /^Connected.*\n已连接/],
  ]) {
    const fake = setup(t);
    const channel = fake.start();
    await channel["channel/pair"]({ language });
    fake.link();
    await channel["channel/pair"]({ verify_code: PEER, language });
    assert.equal(fake.sent.length, 1);
    assert.match(fake.sent[0].text, expected);
  }
});

test("asks again for a number that cannot be the owner's", async (t) => {
  const fake = setup(t);
  let channel = fake.start();
  await pair(channel);
  fake.link();
  const [linked, same, choice] = await view(channel, "+1 555 123 4567");
  assert.equal(linked.value, "+15551234567");
  assert.match(same.label, /number you just linked/);
  assert.equal(choice.type, "confirm");
  const [, intro, input] = await view(channel, choice.options[1].value);
  assert.match(intro.label, /number you use yourself/);
  assert.equal(input.type, "input");
  const [, unknown] = await view(channel, "0044 20 7946 0000");
  assert.match(unknown.label, /not on WhatsApp/);
  assert.equal(fake.sent.length, 0);

  // Linger can stop the program while it waits for an answer.
  channel = fake.start();
  assert.equal((await view(channel))[2].type, "input");
  await pair(channel, "\uff0b15557654321");
  fake.update({ connection: "open" });
  assert.equal((await pair(channel)).peer, PEER);
  for (const part of [same, ...choice.options, input, unknown]) {
    assert.ok(part.translations.zh);
    assert.ok([...part.label].length <= 256, part.label);
  }
});

test("signs out an account linked by mistake and shows a new code", async (t) => {
  const fake = setup(t);
  const channel = fake.start();
  const scanAgain = async () =>
    (await view(channel, "+15551234567"))[2].options[0].value;
  await pair(channel);
  fake.link();
  fake.sockets[0].logout = async () => {
    throw new Error("Connection Closed");
  };
  const answer = await scanAgain();
  await assert.rejects(pair(channel, answer));
  assert.equal(fake.sockets.length, 1);

  fake.sockets[0].logout = async () => setImmediate(() => fake.close(401));
  assert.match((await view(channel, answer))[0].label, /^Connecting/);
  assert.equal(fake.sockets.length, 2);
  assert.equal(fake.sockets[1].config.auth.creds.me, undefined);
  fake.update({ qr: "code-2" });
  assert.equal((await view(channel))[1].value, "code-2");
  fake.link();
  assert.equal((await pair(channel, PEER)).state, "paired");
  assert.ok(existsSync(join(fake.home, "session", "creds.json")));
});

test("tries again when the connection drops while pairing", async (t) => {
  const fake = setup(t);
  const channel = fake.start();
  await pair(channel);
  fake.sockets[0].onWhatsApp = async () => {
    throw new Error("Connection Closed");
  };
  fake.link();
  assert.match((await view(channel, PEER))[0].label, /^Connecting/);
  fake.sockets[0].onWhatsApp = async () => [
    { jid: OWNER.remoteJidAlt, exists: true },
  ];
  assert.equal((await pair(channel)).state, "paired");
});

test("explains why pairing does not work", async (t) => {
  const label = async (act) => {
    const fake = setup(t);
    const channel = fake.start();
    await pair(channel);
    act(fake);
    const [part, ...rest] = (await pair(channel)).challenge.components;
    assert.deepEqual(rest, []);
    assert.equal(part.tone, "error");
    return part.label;
  };
  assert.match(await label((fake) => fake.close(408)), /cannot reach/);
  assert.match(await label((fake) => fake.close(401)), /refused/);
  assert.match(
    await label((fake) => {
      fake.update({ qr: "code" });
      fake.sockets[0].ws.emit("CB:notification", {
        attrs: { type: "passkey_prologue_request" },
      });
    }),
    /passkey/,
  );
});

test("listens only to the owner", async (t) => {
  const { fake, channel } = await paired(t);
  const { shouldIgnoreJid, shouldSyncHistoryMessage } = fake.sockets[0].config;
  assert.equal(shouldIgnoreJid(OWNER.remoteJid), false);
  for (const other of [
    "120363000000000000@g.us",
    "status@broadcast",
    "120363000000000000@newsletter",
  ])
    assert.equal(shouldIgnoreJid(other), true);
  assert.equal(shouldSyncHistoryMessage({}), false);

  fake.say("1", "From a stranger", {
    remoteJid: STRANGER,
    remoteJidAlt: undefined,
  });
  fake.say("2", "Typed on the linked phone", { fromMe: true });
  // WhatsApp can name the same account by its number only.
  const number = { remoteJid: OWNER.remoteJidAlt, remoteJidAlt: undefined };
  fake.say("3", "From the owner", number);
  assert.deepEqual(await receive(channel, "0"), {
    state: "message",
    peer: PEER,
    external_id: "3",
    text: "From the owner",
    cursor: "1",
  });
  assert.equal(fake.read.length, 0);
  receive(channel, "1");
  await delay(5);
  assert.deepEqual(fake.read.at(-1), { remoteJid: number.remoteJid, id: "3" });
});

test("receives images, voice messages and files", async (t) => {
  const { fake, channel } = await paired(t);
  const requests = [];
  fake.download = async ({ mediaKey, directPath }, kind) => {
    requests.push([mediaKey, directPath, kind]);
    return [Buffer.from("da"), Buffer.from("ta")];
  };
  const file = {
    mediaKey: Buffer.from("key"),
    directPath: "/v/file",
    fileLength: { toString: () => "4", valueOf: () => 4 },
  };
  fake.message("1", {
    imageMessage: { ...file, mimetype: "image/jpeg", caption: "Look" },
  });
  fake.message("2", {
    audioMessage: { ...file, mimetype: "audio/ogg; codecs=opus", ptt: true },
  });
  fake.message("3", {
    documentWithCaptionMessage: {
      message: {
        documentMessage: {
          ...file,
          mimetype: "application/pdf",
          fileName: "a.pdf",
        },
      },
    },
  });
  const data_base64 = Buffer.from("data").toString("base64");
  const expected = [
    { text: "Look", filename: "image.jpeg", media_type: "image/jpeg" },
    { text: "", filename: "audio.ogg", media_type: "audio/ogg" },
    { text: "", filename: "a.pdf", media_type: "application/pdf" },
  ];
  for (const [index, content] of expected.entries())
    assert.deepEqual(await receive(channel, String(index)), {
      state: "message",
      peer: PEER,
      external_id: String(index + 1),
      cursor: String(index + 1),
      ...content,
      data_base64,
    });
  const key = Buffer.from("key").toString("base64");
  assert.deepEqual(
    requests,
    ["image", "audio", "document"].map((kind) => [key, "/v/file", kind]),
  );
});

test("says what it could not receive", async (t) => {
  const { fake, channel } = await paired(t);
  const image = { mimetype: "image/jpeg", fileLength: 4 };
  fake.message("1", { reactionMessage: { text: "x" } });
  fake.message("2", { protocolMessage: { type: 0 } });
  fake.message("3", { extendedTextMessage: { text: "With a link" } });
  fake.message("4", { locationMessage: {} });
  fake.message("5", {
    documentMessage: { fileName: "a.pdf", caption: "Read", fileLength: 2e6 },
  });
  fake.message("6", { imageMessage: image });
  fake.message("7", { imageMessage: image });

  const tooMuch = [Buffer.alloc(1024 * 1024), Buffer.alloc(1)];
  let downloads = 0;
  fake.download = async () => {
    downloads += 1;
    if (downloads === 1) return tooMuch;
    throw new Error("404");
  };
  const texts = [];
  for (let cursor = "0"; texts.length < 5;) {
    const message = await receive(channel, cursor);
    if (message.state === "idle") continue;
    assert.equal(message.data_base64, undefined);
    texts.push(message.text);
    cursor = message.cursor;
  }
  assert.deepEqual(texts, [
    "With a link",
    "[WhatsApp location not received. This channel does not support it.]",
    '[WhatsApp file "a.pdf" not received. It is larger than 1 MB.]\nRead',
    "[WhatsApp image not received. It is larger than 1 MB.]",
    "[WhatsApp image not received. The download failed. Ask for it again.]",
  ]);
  assert.equal(downloads, 4);

  // An older Linger does not ask for attachments.
  fake.message("8", { imageMessage: { ...image, caption: "Look" } });
  const { text } = await channel["channel/receive"]({
    peer: PEER,
    cursor: "5",
  });
  assert.equal(
    text,
    "[WhatsApp image not received. Update Linger to receive it.]\nLook",
  );
});

test("downloads a file only while it is connected", async (t) => {
  const { fake, channel } = await paired(t);
  fake.download = async () => [Buffer.from("data")];
  fake.close(428);
  fake.message("1", { imageMessage: { mimetype: "image/png", fileLength: 4 } });
  const waiting = receive(channel, "0");
  await delay(20);
  fake.update({ connection: "open" });
  assert.equal((await waiting).filename, "image.png");

  // After a long wait, the download starts in the next call.
  const late = receive(channel, "1");
  await delay(1_100);
  fake.message("2", { imageMessage: { mimetype: "image/png", fileLength: 4 } });
  assert.equal((await late).state, "idle");
  assert.equal((await receive(channel, "1")).external_id, "2");
});

test("shows that Another Me is typing until it answers", async (t) => {
  const { fake, channel } = await paired(t);
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  const type = (active) => channel["channel/typing"]({ peer: PEER, active });
  const composing = () =>
    fake.shown.filter(([presence]) => presence === "composing").length;
  // It shows in the chat that the last message came from.
  fake.say("1", "Hello");
  assert.deepEqual(await type(true), { state: "sent" });
  assert.deepEqual(fake.shown, [["composing", OWNER.remoteJid]]);
  t.mock.timers.tick(20_000);
  assert.equal(composing(), 3);
  await type(false);
  assert.equal(fake.shown.at(-1)[0], "paused");
  t.mock.timers.tick(20_000);
  assert.equal(composing(), 3);

  // Linger sends nothing when Another Me ends without an answer.
  await type(true);
  for (let i = 0; i < 120; i += 1) t.mock.timers.tick(10_000);
  assert.equal(composing(), 34);
  fake.close(428);
  assert.deepEqual(await type(true), { state: "rejected" });
});

test("keeps messages until Linger confirms them", async (t) => {
  const { fake, channel } = await paired(t);
  fake.say("1", "One");
  fake.say("2", "Two");
  fake.say("2", "Two");
  assert.equal((await receive(channel, "0")).text, "One");

  // Linger stops the program without a warning and starts it again.
  const restarted = fake.start();
  assert.equal((await receive(restarted, "0")).text, "One");
  const second = await receive(restarted, "1");
  assert.equal(second.text, "Two");

  const waiting = receive(restarted, second.cursor);
  await delay(20);
  fake.say("3", "Three");
  assert.equal((await waiting).cursor, "3");
});

test("reports a removed device and does not sign in again", async (t) => {
  const { fake, channel } = await paired(t);
  const waiting = receive(channel, "0");
  await delay(20);
  fake.close(401);
  assert.deepEqual(await waiting, { state: "failed" });
  while (existsSync(join(fake.home, "session"))) await delay(5);

  assert.deepEqual(await receive(fake.start(), "0"), { state: "failed" });
  assert.equal(fake.sockets.length, 1);
});

test("signs out of WhatsApp when the owner disconnects", async (t) => {
  const { fake } = await paired(t);
  const disconnect = (channel) => channel["channel/disconnect"]({});

  // Linger stops the program before it asks to sign out.
  const signingOut = disconnect(fake.start());
  while (fake.sockets.length < 2) await delay(5);
  assert.equal(fake.logouts, 0);
  fake.update({ connection: "open" });
  assert.deepEqual(await signingOut, { state: "stopped" });
  assert.equal(fake.logouts, 1);

  // The phone may have removed the device already, or be out of reach.
  const removed = disconnect(fake.start());
  while (fake.sockets.length < 3) await delay(5);
  fake.close(401);
  assert.deepEqual(await removed, { state: "stopped" });
  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  assert.deepEqual(await disconnect(fake.start()), { state: "stopped" });
  assert.equal(fake.logouts, 1);
});

test("signs out when the owner stops after the scan", async (t) => {
  const fake = setup(t);
  const channel = fake.start();
  await pair(channel);
  // Nothing is linked before the scan.
  await channel["channel/disconnect"]({});
  assert.equal(fake.logouts, 0);
  fake.link();
  assert.equal((await view(channel))[2].type, "input");
  await channel["channel/disconnect"]({});
  assert.equal(fake.logouts, 1);
  while (!existsSync(join(fake.home, "session", "creds.json"))) await delay(5);
});

test("rides out a short outage and reports a long one", async (t) => {
  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  const { fake, channel } = await paired(t);
  assert.deepEqual(await receive(channel, "0"), { state: "idle" });
  fake.close(428);
  assert.deepEqual(await receive(channel, "0"), { state: "idle" });
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 61_000 });
  fake.close(408);
  assert.deepEqual(await receive(channel, "0"), { state: "failed" });
  fake.update({ connection: "open" });
  assert.deepEqual(await receive(channel, "0"), { state: "idle" });

  // A new process has to connect first.
  assert.deepEqual(await receive(fake.start(), "0"), { state: "failed" });
});

test("reconnects with growing pauses", async (t) => {
  const { fake } = await paired(t);
  const { reconnect } = fake.sockets[0].config;
  assert.equal(reconnect({ statusCode: 515, attempt: 1 }), 0);
  assert.deepEqual(
    [1, 2, 3, 6, 50].map((attempt) => reconnect({ statusCode: 408, attempt })),
    [1_000, 2_000, 4_000, 30_000, 30_000],
  );
  assert.equal(reconnect({ statusCode: 401, attempt: 1 }), false);
});

test("reports what happened to a reply", async (t) => {
  const { fake, channel } = await paired(t);
  assert.deepEqual(await send(channel), { state: "sent" });
  assert.deepEqual(fake.sent, [
    { jid: OWNER.remoteJidAlt, text: "Hi", linkPreview: null },
  ]);
  fake.answer = { error: "479" };
  assert.deepEqual(await send(channel), { state: "rejected" });
  fake.answer = new Error("Connection Closed");
  assert.deepEqual(await send(channel), { state: "unknown" });

  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  fake.answer = {};
  fake.close(428);
  const before = fake.sent.length;
  assert.deepEqual(await send(channel), { state: "rejected" });
  assert.equal(fake.sent.length, before);
});

test("sends images and files", async (t) => {
  const { fake, channel } = await paired(t);
  const media = (media_type, filename) =>
    channel["channel/send_media"]({
      peer: PEER,
      filename,
      media_type,
      data_base64: Buffer.from("data").toString("base64"),
    });
  assert.deepEqual(await media("image/png", "a.png"), { state: "sent" });
  assert.deepEqual(await media("image/svg+xml", "b.svg"), { state: "sent" });
  assert.deepEqual(await media("", "c.bin"), { state: "sent" });
  const data = Buffer.from("data");
  assert.deepEqual(fake.sent, [
    { jid: OWNER.remoteJidAlt, image: data, mimetype: "image/png" },
    {
      jid: OWNER.remoteJidAlt,
      document: data,
      mimetype: "image/svg+xml",
      fileName: "b.svg",
    },
    {
      jid: OWNER.remoteJidAlt,
      document: data,
      mimetype: "application/octet-stream",
      fileName: "c.bin",
    },
  ]);
});

test("waits longer for a large file than for a small one", async (t) => {
  const { fake, channel } = await paired(t);
  fake.answer = undefined;
  const limits = [];
  t.mock.method(timers, "setTimeout", async (limit, value) => {
    limits.push(limit);
    return value;
  });
  syncBuiltinESMExports();
  t.after(() => (t.mock.restoreAll(), syncBuiltinESMExports()));
  for (const size of [512 * 1024, 512 * 1024 + 1]) {
    const result = await channel["channel/send_media"]({
      filename: "slides.pptx",
      data_base64: Buffer.alloc(size).toString("base64"),
    });
    assert.deepEqual(result, { state: "unknown" });
  }
  assert.deepEqual(limits, [15_000, 160_000]);
});

test("the program speaks JSON-RPC and stops with Linger", async (t) => {
  const { home } = setup(t);
  const child = spawn(new URL("../bin/channel.mjs", import.meta.url).pathname, {
    // Node.js does not support this proxy type.
    env: {
      PATH: process.env.PATH,
      LINGER_CHANNEL_HOME: home,
      HTTPS_PROXY: "socks5h://127.0.0.1:9",
    },
    stdio: ["pipe", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  let output = "";
  child.stdout.on("data", (data) => (output += data));
  // Nothing was paired in this folder, so the program must not connect.
  child.stdin.write(
    '{"jsonrpc":"2.0","id":1,"method":"channel/receive","params":{"cursor":"0"}}\n' +
      '{"jsonrpc":"2.0","id":2,"method":"channel/other"}\nnot json\n',
  );
  while (output.split("\n").length < 4) await delay(20);
  const answers = output.trim().split("\n").map(JSON.parse);
  assert.deepEqual(answers.find(({ id }) => id === 1).result, {
    state: "failed",
  });
  assert.equal(answers.find(({ id }) => id === 2).error.code, -32601);
  assert.equal(answers.find(({ id }) => id === null).error.code, -32603);
  child.stdin.end();
  assert.equal(await new Promise((r) => child.on("exit", r)), 0);
});
