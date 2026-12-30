import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { createChannel } from "../bin/telegram.mjs";

export const TOKEN = "100200:fake-token_for-tests";
export const OWNER = { id: 7001, first_name: "Ada", username: "ada" };
export const STRANGER = { id: 7002, first_name: "Eve" };

export function newHome(t) {
  const home = mkdtempSync(join(tmpdir(), "telegram-test-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

// Returns an address where nothing answers.
export async function closedPort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return `http://127.0.0.1:${port}`;
}

// Stands in for Telegram. Like the real one, it keeps messages until a later
// offset confirms them and serves only the newest getUpdates request.
export async function setup(t) {
  const home = newHome(t);
  const fake = {
    home,
    queue: [],
    calls: [],
    files: {},
    answers: {},
    webhook: "",
    lastId: 500,
  };
  let reader;
  fake.push = (from, content, chat = { id: from.id, type: "private" }) => {
    fake.lastId += 1;
    fake.queue.push({
      update_id: fake.lastId,
      message: { message_id: fake.lastId - 400, from, chat, ...content },
    });
    reader?.("message");
  };
  const methods = {
    getMe: () => ({ id: 100200, is_bot: true, username: "ada_linger_bot" }),
    getWebhookInfo: () => ({ url: fake.webhook }),
    getFile: ({ file_id }) => ({ file_path: `files/${file_id}` }),
    async getUpdates({ offset, timeout }) {
      reader?.("conflict");
      if (offset > 0)
        fake.queue = fake.queue.filter((u) => u.update_id >= offset);
      if (!fake.queue.length && timeout) {
        const { promise, resolve } = Promise.withResolvers();
        reader = resolve;
        const timer = setTimeout(resolve, timeout * 1_000);
        const reason = await promise;
        clearTimeout(timer);
        if (reason === "conflict") return { error_code: 409 };
        reader = undefined;
      }
      return fake.queue.slice(-100);
    },
  };
  const server = createServer(async (request, response) => {
    const body = await new Response(request).arrayBuffer().catch(() => null);
    const path = request.url.split("/");
    if (path[1] === "file") {
      const file = fake.files[path.at(-1)];
      response.statusCode = file ? 200 : 404;
      return response.end(file);
    }
    const method = path[2];
    const type = request.headers["content-type"];
    const params = type.startsWith("application/json")
      ? JSON.parse(Buffer.from(body))
      : Object.fromEntries(
          await new Response(body, {
            headers: { "content-type": type },
          }).formData(),
        );
    fake.calls.push({ method, ...params });
    let answer = fake.answers[method]?.shift();
    if (path[1] !== `bot${TOKEN}`) answer = { error_code: 401 };
    if (answer === "drop") return response.destroy();
    if (answer === "page") {
      response.statusCode = 413;
      return response.end("<html>Too large</html>");
    }
    answer ??= (await methods[method]?.(params)) ?? true;
    response.statusCode = answer.error_code ?? 200;
    response.end(
      JSON.stringify(
        answer.error_code
          ? { ok: false, description: "refused", ...answer }
          : { ok: true, result: answer },
      ),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  fake.api = `http://127.0.0.1:${server.address().port}`;
  fake.sent = (method) => fake.calls.filter((c) => c.method === method);
  t.after(() => {
    reader?.();
    server.closeAllConnections();
    server.close();
  });
  return fake;
}

export function open(fake, { home = fake.home, api = fake.api } = {}) {
  const channel = createChannel(home, { api });
  return Object.fromEntries(
    Object.entries(channel).map(([name, run]) => [
      name.slice("channel/".length),
      (params = {}) => run(params),
    ]),
  );
}

export function linkOf({ challenge }) {
  return challenge.components.find(({ type }) => type === "link").value;
}

// Enters the token and returns what the owner sees next.
export function enter(channel, token = TOKEN, params = {}) {
  return channel.pair({ ...params, verify_code: token });
}

export async function connect(fake, channel, params) {
  const link = linkOf(await enter(channel, TOKEN, params));
  fake.push(OWNER, {
    text: `/start ${new URL(link).searchParams.get("start")}`,
  });
  return channel.pair(params);
}

export async function paired(t) {
  const fake = await setup(t);
  const channel = open(fake);
  const { cursor, peer } = await connect(fake, channel);
  await delay(20);
  fake.calls.length = 0;
  let at = cursor;
  // Does what Linger does: it saves the message and then the cursor.
  const receive = async (options = { accepts_media: true }) => {
    const result = await channel.receive({ peer, cursor: at, ...options });
    at = result.cursor ?? at;
    return result;
  };
  return { fake, channel, receive, cursor };
}
