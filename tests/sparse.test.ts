import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import type { Deps } from "../src/client.js";

function makeDeps(sdk: unknown): Deps {
  return { sdk: sdk as Deps["sdk"], v3: { get: async () => ({}), send: async () => ({}) }, maxResponseChars: 60000 };
}

async function call(sdk: unknown, name: string, args: Record<string, unknown>) {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "probe", version: "1.0.0" });
  const server = createServer(makeDeps(sdk));
  await Promise.all([client.connect(ct), server.connect(st)]);
  const result = await client.callTool({ name, arguments: args });
  await server.close();
  return result;
}

describe("sparse API payloads", () => {
  it("status when the key call fails", async () => {
    const sdk = { ping: async () => ({}), getApiKeyStatus: async () => { throw new Error("401"); } };
    const r = await call(sdk, "api_status", {});
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
  });
});
