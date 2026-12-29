import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { describeError, missingCredential } from "../src/errors.js";
import { toResult } from "../src/shape.js";
import { eventFilterSchema, pickDefined } from "../src/tools/util.js";

describe("config", () => {
  it("uses sensible defaults", () => {
    const config = loadConfig({});
    expect(config.transport).toBe("stdio");
    expect(config.port).toBe(3000);
    expect(config.host).toBe("127.0.0.1");
    expect(config.timeout).toBe(30000);
    expect(config.retries).toBe(0);
    expect(config.maxResponseChars).toBe(60000);
  });

  it("parses numeric overrides and ignores invalid ones", () => {
    expect(loadConfig({ ELFA_MCP_PORT: "bad" }).port).toBe(3000);
    expect(loadConfig({ ELFA_MCP_PORT: "8080" }).port).toBe(8080);
    expect(loadConfig({ ELFA_RETRIES: "2" }).retries).toBe(2);
    expect(loadConfig({ ELFA_RETRIES: "-1" }).retries).toBe(0);
  });

  it("splits the origin and host allowlists", () => {
    expect(
      loadConfig({ ELFA_MCP_ALLOWED_ORIGINS: "https://a.example, https://b.example" })
        .allowedOrigins,
    ).toEqual(["https://a.example", "https://b.example"]);
    expect(loadConfig({}).allowedHosts).toEqual([]);
    expect(
      loadConfig({ ELFA_MCP_ALLOWED_HOSTS: "mcp.elfa.ai, mcp.internal:8080" })
        .allowedHosts,
    ).toEqual(["mcp.elfa.ai", "mcp.internal:8080"]);
  });

  it("parses extra headers and strips auth headers", () => {
    expect(loadConfig({ ELFA_EXTRA_HEADERS: '{"X-Trace":"abc"}' }).extraHeaders).toEqual({
      "X-Trace": "abc",
    });
    expect(
      loadConfig({
        ELFA_EXTRA_HEADERS:
          '{"x-elfa-api-key":"stolen","Authorization":"Bearer bad","X-Elfa-Signature":"forged","X-Ok":"1"}',
      }).extraHeaders,
    ).toEqual({ "X-Ok": "1" });
    for (const value of ["not json", "[1,2]", '"a string"', "{}", '{"a":1}']) {
      expect(loadConfig({ ELFA_EXTRA_HEADERS: value }).extraHeaders, value).toBeUndefined();
    }
  });
});

describe("errors", () => {
  it("maps /v1 status codes into actionable instructions", () => {
    expect(describeError({ statusCode: 400, message: "bad filter" })).toContain(
      "Request rejected as invalid",
    );
    const err401 = describeError({ statusCode: 401, message: "missing webhooks:write" });
    expect(err401).toContain("Authentication or permission failed");
    expect(err401).toContain("webhooks:write");
    expect(describeError({ statusCode: 402, message: "no credits" })).toContain(
      "account_usage",
    );
    expect(describeError({ statusCode: 403, message: "blocked" })).toContain(
      "Request forbidden",
    );
    expect(describeError({ statusCode: 404, message: "not found" })).toContain(
      "Not found",
    );
    expect(describeError({ statusCode: 409, message: "webhook limit" })).toContain(
      "Limit or conflict reached",
    );
    expect(describeError({ statusCode: 429, message: "slow down" })).toContain(
      "Rate limited",
    );
    expect(describeError({ statusCode: 503, message: "down" })).toContain(
      "server side",
    );
  });

  it("falls back to the raw message", () => {
    expect(describeError(new Error("boom"))).toBe("boom");
  });

  it("names the env var and headers when credentials are missing", () => {
    const message = missingCredential();
    expect(message).toContain("ELFA_API_KEY");
    expect(message).toContain("Authorization: Bearer");
  });
});

describe("shape", () => {
  it("trims oversized /v1 data pages strictly within maxChars including the omission note", () => {
    const data = Array.from({ length: 500 }, (_, index) => ({
      index,
      filler: "x".repeat(100),
    }));

    const cap = 2000;
    const result = toResult({ data, nextCursor: "cur_1", hasMore: true }, cap);
    const text = (result.content[0] as { text: string }).text;
    const structured = result.structuredContent as { data: unknown[] };

    expect(text.length).toBeLessThanOrEqual(cap);
    expect(text).toContain("omitted");
    expect(text).toContain("nextCursor continues after the omitted items");
    expect(structured.data.length).toBeLessThan(data.length);

    const serialised = text.slice(0, text.lastIndexOf("}") + 1);
    expect(JSON.parse(serialised)).toEqual(structured);
  });

  it("hard-cuts a single oversized record at maxChars without splitting surrogate pairs and omits structuredContent", () => {
    const huge = { id: "e1", summary: "🚀".repeat(500) };
    const result = toResult(huge, 400);
    const text = (result.content[0] as { text: string }).text;

    expect(text.length).toBeLessThanOrEqual(400);
    expect(text).toContain("[Cut by Elfa:");
    expect(result.structuredContent).toBeUndefined();
    expect(/\p{Cs}/u.test(text)).toBe(false);
  });

  it("leaves payloads under the ceiling untouched", () => {
    const payload = { data: [{ a: 1 }, { a: 2 }], nextCursor: null, hasMore: false };
    const result = toResult(payload, 60000);

    expect(result.structuredContent).toEqual(payload);
    expect((result.content[0] as { text: string }).text).not.toContain("omitted");
  });
});

describe("filter validation", () => {
  it("rejects an empty match object and filters deeper than 8 levels", () => {
    expect(eventFilterSchema.safeParse({ match: {} }).success).toBe(false);
    expect(eventFilterSchema.safeParse({ match: { topics: ["   "] } }).success).toBe(false);
    expect(eventFilterSchema.safeParse({ match: { query: "  " } }).success).toBe(false);

    let deep: Record<string, unknown> = { match: { topics: ["etf"] } };
    for (let i = 0; i < 8; i += 1) deep = { not: deep };
    // depth is 9 -> rejected
    expect(eventFilterSchema.safeParse(deep).success).toBe(false);

    let ok: Record<string, unknown> = { match: { topics: ["etf"] } };
    for (let i = 0; i < 7; i += 1) ok = { not: ok };
    // depth is 8 -> accepted
    expect(eventFilterSchema.safeParse(ok).success).toBe(true);
  });
});

describe("util", () => {
  it("drops undefined values", () => {
    expect(pickDefined({ a: 1, b: undefined, c: null })).toEqual({ a: 1, c: null });
  });
});
