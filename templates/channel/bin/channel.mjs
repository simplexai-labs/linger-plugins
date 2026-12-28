#!/usr/bin/env node
import { createInterface } from "node:readline";

// Replace the safe defaults with your provider's pairing and delivery logic.
// Read the token from SAMPLE_BOT_TOKEN. Use LINGER_CHANNEL_HOME for session state.
// Keep stdout for JSON-RPC only.
const handlers = new Map([
  ["channel/pair", async () => ({ state: "failed" })],
  ["channel/receive", async () => ({ state: "idle" })],
  ["channel/send", async () => ({ state: "rejected" })],
]);

createInterface({ input: process.stdin }).on("line", async (line) => {
  let id = null;
  try {
    const request = JSON.parse(line);
    id = request.id;
    const handler = handlers.get(request.method);
    const response = handler
      ? { result: await handler(request.params) }
      : { error: { code: -32601, message: "Unknown method" } };
    console.log(JSON.stringify({ jsonrpc: "2.0", id, ...response }));
  } catch {
    const error = { code: -32603, message: "Channel request failed" };
    console.log(JSON.stringify({ jsonrpc: "2.0", id, error }));
  }
});
