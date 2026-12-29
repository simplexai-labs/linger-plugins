import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { createChannel } from "../bin/whatsapp.mjs";

const ME = { id: "15551234567:7@s.whatsapp.net", lid: "99887766:7@lid" };
const PEER = "15551234567@s.whatsapp.net";

// Stands in for the Baileys socket. The test plays the part of WhatsApp.
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), "whatsapp-test-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const fake = { home, sockets: [], sent: [], answer: {} };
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
    };
    fake.sockets.push(socket);
    return socket;
  }
  fake.start = () =>
    createChannel(home, {
      connect,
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
      messages: [
        { key: { id, fromMe: true, remoteJid: PEER, ...key }, message },
      ],
    });
  fake.say = (id, text, key) => fake.message(id, { conversation: text }, key);
  return fake;
}

const pair = (channel) => channel["channel/pair"]({});
const receive = (channel, cursor) =>
  channel["channel/receive"]({ peer: PEER, cursor });
const send = (channel, text = "Hi") =>
  channel["channel/send"]({ peer: PEER, text });

async function paired(t) {
  const fake = setup(t);
  const channel = fake.start();
  await pair(channel);
  fake.link();
  assert.equal((await pair(channel)).state, "paired");
  return { fake, channel };
}

test("shows a code, renews it and pairs after the scan", async (t) => {
  const fake = setup(t);
  const channel = fake.start();
  const view = async () => (await pair(channel)).challenge.components;

  assert.match((await view())[0].label, /^Connecting/);
  fake.update({ qr: "code-1" });
  const [qr, help] = await view();
  assert.deepEqual(qr, { type: "qr", value: "code-1" });
  assert.match(help.label, /Linked devices/);
  assert.ok(help.translations.zh);
  assert.ok([...help.label].length <= 256);
  fake.update({ qr: "code-2" });
  assert.equal((await view())[0].value, "code-2");

  fake.close(515);
  assert.match((await view())[0].label, /^Connecting/);
  fake.link();
  assert.deepEqual(await pair(channel), {
    state: "paired",
    peer: PEER,
    cursor: "0",
  });
  assert.ok(existsSync(join(fake.home, "session", "creds.json")));
  assert.equal(fake.sockets.length, 1);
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

test("reads only the chat with yourself", async (t) => {
  const { fake, channel } = await paired(t);
  const { shouldIgnoreJid, shouldSyncHistoryMessage, emitOwnEvents } =
    fake.sockets[0].config;
  for (const own of [PEER, ME.id, "99887766@lid"])
    assert.equal(shouldIgnoreJid(own), false);
  for (const other of [
    "15557654321@s.whatsapp.net",
    "120363000000000000@g.us",
    "status@broadcast",
  ])
    assert.equal(shouldIgnoreJid(other), true);
  assert.equal(shouldSyncHistoryMessage({}), false);
  assert.equal(emitOwnEvents, false);

  fake.say("1", "To a friend", { remoteJid: "15557654321@s.whatsapp.net" });
  fake.say("2", "From a friend", { fromMe: false });
  fake.say("3", "To myself", { remoteJid: "99887766@lid" });
  assert.deepEqual(await receive(channel, "0"), {
    state: "message",
    peer: PEER,
    external_id: "3",
    text: "To myself",
    cursor: "1",
  });
});

test("names what it cannot receive and skips reactions", async (t) => {
  const { fake, channel } = await paired(t);
  fake.message("1", { reactionMessage: { text: "x" } });
  fake.message("2", { protocolMessage: { type: 0 } });
  fake.message("3", { extendedTextMessage: { text: "With a link" } });
  fake.message("4", { audioMessage: { ptt: true } });
  fake.message("5", {
    documentWithCaptionMessage: {
      message: { documentMessage: { fileName: "a.pdf", caption: "Read this" } },
    },
  });
  const texts = [];
  for (let cursor = "0"; texts.length < 3; ) {
    const message = await receive(channel, cursor);
    texts.push(message.text);
    cursor = message.cursor;
  }
  assert.deepEqual(texts, [
    "With a link",
    "[WhatsApp voice message not received. This channel receives text only.]",
    '[WhatsApp file "a.pdf" not received. This channel receives text only.]\nRead this',
  ]);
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
    { jid: PEER, text: "*Another Me*\nHi", linkPreview: null },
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
    { jid: PEER, image: data, mimetype: "image/png" },
    { jid: PEER, document: data, mimetype: "image/svg+xml", fileName: "b.svg" },
    {
      jid: PEER,
      document: data,
      mimetype: "application/octet-stream",
      fileName: "c.bin",
    },
  ]);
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
