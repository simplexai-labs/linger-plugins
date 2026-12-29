#!/usr/bin/env node
import http from "node:http";
import { createInterface } from "node:readline";

import { createChannel } from "./whatsapp.mjs";

// fetch ignores HTTPS_PROXY unless this is called.
try {
  http.setGlobalProxyFromEnv?.();
} catch {
  // Node.js rejects some proxy types, such as socks5h. Connect directly then.
}

const channel = createChannel(process.env.WHATSAPP_AGENT_API_KEY);

// Calls overlap: Linger sends a reply while channel/receive waits for messages.
createInterface({ input: process.stdin }).on("line", async (line) => {
  let id = null;
  let response;
  try {
    const request = JSON.parse(line);
    id = request.id ?? null;
    response = Object.hasOwn(channel, request.method)
      ? { result: await channel[request.method](request.params) }
      : { error: { code: -32601, message: "Unknown method" } };
  } catch {
    // The cause can contain a message or a key, so keep it out of the answer.
    response = { error: { code: -32603, message: "Channel request failed" } };
  }
  console.log(JSON.stringify({ jsonrpc: "2.0", id, ...response }));
});
