import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import {
  closedPort,
  connect,
  enter,
  linkOf,
  newHome,
  open,
  OWNER,
  paired,
  setup,
  STRANGER,
  TOKEN,
} from "./fake-telegram.mjs";

const HELLO = "Connected. You can chat with Linger here.";
const HELLO_ZH = "已连接，你可以在这里和 Linger 聊天。";

test("pairs with the account that opens the link", async (t) => {
  const fake = await setup(t);
  const channel = open(fake);
  fake.push(STRANGER, { text: "/start" });
  const [step, input] = (await channel.pair()).challenge.components;
  assert.match(step.label, /@BotFather/);
  assert.equal(input.type, "input");
  assert.equal(input.secret, true);
  assert.equal(fake.calls.length, 0);
  const view = await enter(channel, ` ${TOKEN}\n`);
  assert.equal(view.state, "waiting");
  const link = linkOf(view);
  assert.match(
    link,
    /^https:\/\/t\.me\/ada_linger_bot\?start=linger_[\w-]{22}$/,
  );
  assert.equal(view.challenge.components[0].value, link);
  assert.equal(view.challenge.components[1].value, "@ada_linger_bot");

  const code = new URL(link).searchParams.get("start");
  const group = { id: -5, type: "supergroup" };
  fake.push(STRANGER, { text: "/start linger_0123456789012345678901" });
  fake.push(STRANGER, { text: `/start ${code}` }, group);
  assert.equal((await channel.pair()).state, "waiting");

  fake.push(OWNER, { text: `/start ${code}` });
  fake.push(OWNER, { text: "First question" });
  const result = await channel.pair();
  assert.deepEqual(result, {
    state: "paired",
    peer: "@ada (7001)",
    account: "@ada_linger_bot",
    cursor: "505",
  });
  assert.deepEqual(await channel.pair(), result);
  assert.equal(statSync(join(fake.home, "owner.json")).mode & 0o777, 0o600);

  const message = await channel.receive({ cursor: result.cursor });
  assert.equal(message.text, "First question");
  await delay(20);
  const [hello, ...more] = fake.sent("sendMessage");
  assert.equal(hello.chat_id, OWNER.id);
  assert.equal(hello.text, `${HELLO}\n${HELLO_ZH}`);
  assert.equal(more.length, 0);
});

test("greets in the language of Linger", async (t) => {
  for (const [language, hello] of [
    ["zh-CN", HELLO_ZH],
    ["en", HELLO],
    ["de", HELLO],
  ]) {
    const fake = await setup(t);
    const { cursor } = await connect(fake, open(fake), { language });
    // A restarted program still knows the language.
    fake.push(OWNER, { text: "/start" });
    await open(fake).receive({ cursor });
    await delay(20);
    const texts = fake.sent("sendMessage").map(({ text }) => text);
    assert.deepEqual(texts, [hello, hello]);
  }
});

test("names an account without a username", async (t) => {
  const fake = await setup(t);
  const channel = open(fake);
  const start = new URL(linkOf(await enter(channel))).searchParams.get("start");
  const from = {
    id: 9,
    first_name: "\u{1f600}".repeat(64),
    last_name: "\u202e",
  };
  fake.push(from, { text: `/start ${start}` });
  const { peer } = await channel.pair();
  assert.equal(peer, `${"\u{1f600}".repeat(40)} (9)`);
  assert.ok(Buffer.byteLength(peer) <= 192);
});

test("explains what stops a pairing", async (t) => {
  const fake = await setup(t);
  const labelOf = (view) => view.challenge.components[0].label;
  const firstLabel = async (channel) => labelOf(await channel.pair());
  // The owner can correct each of these in the same window.
  const refused = async (channel, token, reason) => {
    const view = await enter(channel, token);
    assert.match(labelOf(view), reason);
    assert.equal(view.challenge.components[1].type, "input");
  };
  const channel = open(fake);
  await refused(channel, "copied text", /does not accept/);
  assert.equal(fake.calls.length, 0);
  await refused(channel, "1:wrong", /does not accept/);
  const offline = open(fake, { api: await closedPort() });
  assert.match(labelOf(await enter(offline)), /cannot reach/);
  // It keeps the token and tries again by itself.
  assert.match(await firstLabel(offline), /cannot reach/);

  fake.webhook = "https://example.org/hook";
  await refused(channel, TOKEN, /already uses this bot/);
  assert.equal(fake.sent("deleteWebhook").length, 0);
  fake.webhook = "";
  assert.equal(labelOf(await enter(channel)), undefined);
  fake.answers.getUpdates = Array(3).fill({ error_code: 409 });
  assert.equal(await firstLabel(channel), undefined);
  assert.equal(await firstLabel(channel), undefined);
  assert.match(await firstLabel(channel), /already uses this bot/);
  assert.equal((await connect(fake, channel)).state, "paired");
});

test("leaves the bot to a new pairing", async (t) => {
  const { fake, receive } = await paired(t);
  await receive();
  const waiting = receive();
  await delay(50);
  const home = newHome(t);
  const next = open(fake, { home });
  const start = new URL(linkOf(await enter(next))).searchParams.get("start");
  const looking = next.pair();
  // The new pairing ends the request of the old one.
  assert.equal((await waiting).state, "idle");
  fake.push(OWNER, { text: "Still for the old one" });
  await looking;
  fake.push(STRANGER, { text: `/start ${start}` });

  assert.equal((await receive()).text, "Still for the old one");
  const kept = await receive();
  assert.equal(kept.state, "idle");
  assert.equal(fake.queue.length, 1);
  const result = await next.pair();
  assert.equal(result.state, "paired");
  assert.equal(result.peer, "Eve (7002)");
});

test("does not wait for a pairing that nobody started", async (t) => {
  const { fake, receive } = await paired(t);
  fake.push(STRANGER, { text: "/start linger_0123456789012345678901" });
  fake.push(OWNER, { text: "Hello" });
  assert.equal((await receive()).text, "Hello");
});

test("speaks JSON-RPC and never shows the token", async (t) => {
  const fake = await setup(t);
  const home = newHome(t);
  const program = new URL("../bin/channel.mjs", import.meta.url).pathname;
  // Sends the program's requests to the fake instead of Telegram.
  const redirect = `const real = fetch;
    globalThis.fetch = (url, options) =>
      real(url.replace("https://api.telegram.org", ${JSON.stringify(fake.api)}), options);`;
  const child = spawn(program, [], {
    env: {
      PATH: process.env.PATH,
      LINGER_CHANNEL_HOME: home,
      NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(redirect)}`,
    },
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (data) => (output += data));
  const waiting = new Map();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const { id, ...answer } = JSON.parse(line);
    waiting.get(id)?.(answer);
  });
  let last = 0;
  const call = (method, params = {}) => {
    last += 1;
    const id = last;
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
    );
    return new Promise((resolve) => waiting.set(id, resolve));
  };
  const { result } = await call("channel/pair", { verify_code: TOKEN });
  const start = new URL(linkOf(result)).searchParams.get("start");
  fake.push(OWNER, { text: `/start ${start}` });
  const { cursor } = (await call("channel/pair")).result;
  assert.equal(
    (await call("channel/receive", { cursor })).result.state,
    "idle",
  );
  // A reply goes out while the program waits for messages.
  const next = call("channel/receive", { cursor });
  assert.equal(
    (await call("channel/send", { text: "Hi" })).result.state,
    "sent",
  );
  fake.push(OWNER, { text: "Hello" });
  assert.equal((await next).result.text, "Hello");
  assert.equal((await call("constructor")).error.code, -32601);
  assert.equal((await call("channel/send", null)).error.code, -32603);
  void call("channel/receive", { cursor: String(fake.lastId + 1) });
  await delay(50);
  child.stdin.end();
  const [exit] = await new Promise((resolve) =>
    child.on("close", (...status) => resolve(status)),
  );
  assert.equal(exit, 0);
  assert.ok(!output.includes("fake-token"));
});
