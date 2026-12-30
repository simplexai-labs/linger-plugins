#!/usr/bin/env node
import { Console } from "node:console";
import http from "node:http";
import net from "node:net";
import { createInterface } from "node:readline";

import { createChannel } from "./telegram.mjs";

// Only answers may go to stdout.
globalThis.console = new Console(process.stderr);

// Connections ignore HTTPS_PROXY unless this is called.
try {
  http.setGlobalProxyFromEnv?.();
} catch {
  // Node.js rejects some proxy types, such as socks5h. Connect directly then.
}

// Telegram has an IPv4 and an IPv6 address. Node.js gives up on the first one
// after 250 ms, which is too short far away from Telegram's servers.
net.setDefaultAutoSelectFamilyAttemptTimeout(10_000);

const channel = createChannel(
  process.env.LINGER_CHANNEL_HOME,
  process.env.TELEGRAM_BOT_TOKEN,
);

// Calls overlap: Linger sends a reply while channel/receive waits for messages.
createInterface({ input: process.stdin })
  .on("line", async (line) => {
    let id = null;
    let response;
    try {
      const request = JSON.parse(line);
      id = request.id ?? null;
      response = Object.hasOwn(channel, request.method)
        ? { result: await channel[request.method](request.params) }
        : { error: { code: -32601, message: "Unknown method" } };
    } catch {
      // The cause can contain the bot token, so keep it out of the answer.
      response = { error: { code: -32603, message: "Channel request failed" } };
    }
    process.stdout.write(
      `${JSON.stringify({ jsonrpc: "2.0", id, ...response })}\n`,
    );
  })
  // An open request would keep this program running without Linger.
  .on("close", () => process.exit());
