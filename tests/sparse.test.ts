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

const rule = { conditions: {}, actions: [], expiresIn: "24h" };

describe("sparse API payloads", () => {
  it("draft_rule without planIds", async () => {
    const sdk = { auto: { chat: async () => ({ sessionId: "s", response: "r", title: null, reasoning: null }) } };
    const r = await call(sdk, "monitors", { method: "draft_rule", message: "watch btc" });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ data: { sessionId: "s", draft: "r", title: null } });
  });

  it("check_rule without cost estimate", async () => {
    const sdk = { auto: { validateQuery: async () => ({ valid: true }) } };
    const r = await call(sdk, "monitors", { method: "check_rule", rule });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    expect(r.structuredContent).toMatchObject({
      data: { valid: true, errors: [], warnings: [], estimatedCredits: null, tweetAccounts: [], followAccounts: [] },
    });
  });

  it("check_rule returns the X accounts and their billing", async () => {
    const tweetAccounts = [
      { path: "conditions.OR[0]", username: "cz_binance", accountSourceRefId: "902926941413453824", billing: "included" },
      { path: "conditions.OR[1]", username: "nasa", accountSourceRefId: "11348282", billing: "per_post", creditsPerPost: 1 },
    ];
    const sdk = { auto: { validateQuery: async () => ({ valid: true, errors: [], warnings: [], estimatedCredits: 0, tweetAccounts }) } };
    const r = await call(sdk, "monitors", { method: "check_rule", rule });
    expect(r.structuredContent).toMatchObject({
      data: { valid: true, errors: [], warnings: [], estimatedCredits: 0, tweetAccounts, followAccounts: [] },
    });
  });

  it("check_rule returns the follow accounts and their billing", async () => {
    const followAccounts = [
      { path: "conditions[0]", username: "nasa", accountSourceRefId: "11348282", billing: "per_day", creditsPerDay: 1 },
    ];
    const sdk = { auto: { validateQuery: async () => ({ valid: true, errors: [], warnings: [], estimatedCredits: 0, followAccounts }) } };
    const r = await call(sdk, "monitors", { method: "check_rule", rule });
    expect(r.structuredContent).toMatchObject({
      data: { valid: true, errors: [], warnings: [], estimatedCredits: 0, tweetAccounts: [], followAccounts },
    });
  });

  it("status when the key call fails", async () => {
    const sdk = { ping: async () => ({}), getApiKeyStatus: async () => { throw new Error("401"); } };
    const r = await call(sdk, "api_status", {});
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
  });
});
