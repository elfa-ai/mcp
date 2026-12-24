import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { describeError, missingCredential } from "../src/errors.js";
import { toResult } from "../src/shape.js";
import { pickDefined, unwrapCursor, windowStart, wrapCursor } from "../src/tools/util.js";

describe("config", () => {
  it("defaults to stdio", () => {
    expect(loadConfig({}).transport).toBe("stdio");
  });

  it("switches to http only on an exact match", () => {
    expect(loadConfig({ ELFA_MCP_TRANSPORT: "http" }).transport).toBe("http");
    expect(loadConfig({ ELFA_MCP_TRANSPORT: "HTTP" }).transport).toBe("stdio");
  });

  it("ignores non-positive numeric overrides", () => {
    expect(loadConfig({ ELFA_MCP_PORT: "0" }).port).toBe(3000);
    expect(loadConfig({ ELFA_MCP_PORT: "8080" }).port).toBe(8080);
  });

  it("splits the origin allowlist", () => {
    expect(
      loadConfig({ ELFA_MCP_ALLOWED_ORIGINS: "https://a.example, https://b.example" })
        .allowedOrigins,
    ).toEqual(["https://a.example", "https://b.example"]);
  });

  it("splits the host allowlist and defaults it empty", () => {
    expect(loadConfig({}).allowedHosts).toEqual([]);
    expect(
      loadConfig({ ELFA_MCP_ALLOWED_HOSTS: "mcp.elfa.ai, mcp.internal:8080" })
        .allowedHosts,
    ).toEqual(["mcp.elfa.ai", "mcp.internal:8080"]);
  });
});

describe("errors", () => {
  it("turns status codes into instructions", () => {
    expect(describeError({ statusCode: 429, message: "slow down" })).toContain(
      "retry with fewer",
    );
    expect(
      describeError({ statusCode: 429, message: "out", details: { code: "ERR_RATE_LIMITED" } }),
    ).toContain("retrying will not help");
    expect(describeError({ statusCode: 410, message: "stream closed" })).toContain(
      "No longer available",
    );
    expect(describeError({ statusCode: 402, message: "no credits" })).toContain(
      "no credits left",
    );
    expect(describeError({ statusCode: 503, message: "down" })).toContain(
      "server side",
    );
  });

  it("falls back to the raw message", () => {
    expect(describeError(new Error("boom"))).toBe("boom");
  });

  it("names the variable that is missing", () => {
    expect(missingCredential()).toContain("ELFA_API_KEY");
  });
});

describe("shape", () => {

  it("trims oversized payloads, says so, and keeps both views in step", () => {
    const items = Array.from({ length: 500 }, (_, index) => ({
      index,
      filler: "x".repeat(100),
    }));

    const result = toResult({ items }, 2000);
    const text = result.content[0] as { text: string };
    const structured = result.structuredContent as { items: unknown[] };

    expect(text.text).toContain("omitted");
    expect(structured.items.length).toBeLessThan(items.length);

    const serialised = text.text.slice(0, text.text.lastIndexOf("}") + 1);
    expect(JSON.parse(serialised)).toEqual(structured);
  });

  it("leaves payloads under the ceiling untouched", () => {
    const payload = { items: [{ a: 1 }, { a: 2 }] };
    const result = toResult(payload, 60000);

    expect(result.structuredContent).toEqual(payload);
    expect((result.content[0] as { text: string }).text).not.toContain("omitted");
  });
});

describe("util", () => {
  it("drops undefined values", () => {
    expect(pickDefined({ a: 1, b: undefined, c: null })).toEqual({ a: 1, c: null });
  });

  it("counts a window back from now", () => {
    expect(windowStart("24h", 1_000_000)).toBe(1_000_000 - 86_400);
    expect(windowStart("7d", 1_000_000)).toBe(1_000_000 - 604_800);
  });

  it("carries a server-picked from inside the cursor and back out", () => {
    const wrapped = wrapCursor("api-cursor", 1234);
    expect(wrapped).not.toBe("api-cursor");
    expect(unwrapCursor(wrapped ?? undefined)).toEqual({ cursor: "api-cursor", from: 1234 });
  });

  it("carries what about resolved to, with or without a from", () => {
    const about = { q: "ETH", r: { id: "eth-id", name: "Ethereum", symbol: "ETH", entityType: "token" } };
    expect(unwrapCursor(wrapCursor("api-cursor", undefined, about) ?? undefined)).toEqual({ cursor: "api-cursor", about });
    expect(unwrapCursor(wrapCursor("api-cursor", 1234, about) ?? undefined)).toEqual({ cursor: "api-cursor", from: 1234, about });
  });

  it("leaves a cursor alone when the caller chose the range, or there is none", () => {
    expect(wrapCursor("api-cursor", undefined)).toBe("api-cursor");
    expect(wrapCursor(null, 1234)).toBeNull();
    expect(unwrapCursor("raw-cursor")).toEqual({ cursor: "raw-cursor" });
    expect(unwrapCursor("w.not-base64-json")).toEqual({ cursor: "w.not-base64-json" });
    expect(unwrapCursor(undefined)).toEqual({ cursor: undefined });
  });
});

describe("extra headers", () => {
  it("parses a JSON object of headers", () => {
    expect(loadConfig({ ELFA_EXTRA_HEADERS: '{"X-Trace":"abc"}' }).extraHeaders).toEqual({
      "X-Trace": "abc",
    });
  });

  it("refuses to let a caller override authentication headers", () => {
    expect(
      loadConfig({
        ELFA_EXTRA_HEADERS: '{"x-elfa-api-key":"stolen","X-Elfa-Signature":"forged","X-Ok":"1"}',
      }).extraHeaders,
    ).toEqual({ "X-Ok": "1" });
  });

  it("ignores malformed or non-object values", () => {
    for (const value of ["not json", "[1,2]", '"a string"', "{}", '{"a":1}']) {
      expect(loadConfig({ ELFA_EXTRA_HEADERS: value }).extraHeaders, value).toBeUndefined();
    }
  });
});
