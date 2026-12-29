import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import {
  createV1Client,
  queryString,
  V1ApiError,
  V1RedirectError,
  V1ResponseError,
} from "../src/v1.js";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";

type MockCall = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
};

async function setupServer(
  responder: (call: MockCall) => { status?: number; body?: unknown; headers?: Record<string, string> },
  options: { apiKey?: string; accessToken?: string; baseUrl?: string; maxResponseChars?: number } = {},
) {
  const calls: MockCall[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const call: MockCall = {
      method: init?.method ?? "GET",
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const reply = responder(call);
    const status = reply.status ?? 200;
    if (status === 204) {
      return new Response(null, { status: 204, headers: reply.headers });
    }
    return new Response(JSON.stringify(reply.body ?? {}), {
      status,
      headers: { "content-type": "application/json", ...reply.headers },
    });
  });
  vi.stubGlobal("fetch", fetchMock);

  const v1 = createV1Client({
    ...(options.accessToken
      ? { accessToken: options.accessToken }
      : { apiKey: options.apiKey ?? "elfak_test" }),
    baseUrl: options.baseUrl ?? "https://api.elfa.ai",
    timeout: 5000,
    retries: 0,
  });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  const server = createServer({ v1, maxResponseChars: options.maxResponseChars ?? 60000 });
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);

  return { client, server, calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("v1 client", () => {
  it("serializes query params cleanly", () => {
    expect(queryString({ a: "1", b: undefined, c: ["x", "y"], d: true })).toBe(
      "?a=1&c=x%2Cy&d=true",
    );
    expect(queryString({ empty: [] })).toBe("");
  });

  it("sends x-elfa-api-key by default and Authorization: Bearer when accessToken is set", async () => {
    const { client, server, calls } = await setupServer(() => ({ body: { plan: "growth" } }), {
      accessToken: "oauth_tok",
    });
    const res = await client.callTool({ name: "account_usage", arguments: {} });
    expect(res.isError).toBeFalsy();
    expect(calls[0]?.headers.Authorization).toBe("Bearer oauth_tok");
    expect(calls[0]?.headers["x-elfa-api-key"]).toBeUndefined();
    await server.close();
  });

  it("refuses a real HTTP 302 redirect without forwarding the credential", async () => {
    const received: string[] = [];
    const srv = http.createServer((req, res) => {
      received.push(req.url ?? "");
      if (req.url === "/v1/account/usage") {
        res.writeHead(302, { location: "/redirected" });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const { port } = srv.address() as AddressInfo;
    try {
      const v1 = createV1Client({
        apiKey: "secret_key",
        baseUrl: `http://127.0.0.1:${port}`,
        timeout: 2000,
        retries: 1,
      });
      await expect(v1.get("/v1/account/usage")).rejects.toBeInstanceOf(V1RedirectError);
      expect(received).toEqual(["/v1/account/usage"]);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it("formats /v1 error envelopes for 400, 401 (incl. missing scope), 402, 404, 409, and 429", async () => {
    const cases = [
      {
        status: 400,
        body: { _tag: "BadRequestError", message: "The request is invalid", requestId: "r-400", issues: [{ path: ["query", "from"], message: "bad date" }] },
        expectText: /Request rejected as invalid.*bad date.*requestId r-400/,
      },
      {
        status: 401,
        body: { _tag: "UnauthorizedError", message: 'Missing scope "webhooks:write"', requestId: "r-401" },
        expectText: /Authentication or permission failed.*webhooks:write.*requestId r-401/,
      },
      {
        status: 402,
        body: { _tag: "InsufficientCreditsError", message: "Not enough credits", requestId: "r-402", creditsRequired: 1, creditsRemaining: 0 },
        expectText: /Out of credits.*required 1, remaining 0.*requestId r-402/,
      },
      {
        status: 404,
        body: { _tag: "NotFoundError", message: "Event not found", requestId: "r-404", resource: "event", id: UUID_1 },
        expectText: /Not found.*Event not found.*requestId r-404/,
      },
      {
        status: 409,
        body: { _tag: "ConflictError", message: "Webhook limit reached", requestId: "r-409" },
        expectText: /Limit or conflict reached.*Webhook limit reached.*requestId r-409/,
      },
      {
        status: 429,
        body: { _tag: "RateLimitedError", message: "Too many requests", requestId: "r-429", retryAfterSeconds: 12 },
        expectText: /Rate limited.*Retry after 12 seconds.*requestId r-429/,
      },
    ];

    for (const c of cases) {
      const { client, server } = await setupServer(() => ({ status: c.status, body: c.body }));
      const res = await client.callTool({ name: "get_event", arguments: { id: UUID_1 } });
      expect(res.isError).toBe(true);
      const text = (res.content as Array<{ text: string }>)[0]!.text;
      expect(text, `HTTP ${c.status}`).toMatch(c.expectText);
      await server.close();
    }
  });

  it("ignores non-numeric Retry-After and X-RateLimit-Reset unix timestamps on 429", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ message: "Slow down" }), {
          status: 429,
          headers: {
            "x-ratelimit-reset": "1798600000",
            "retry-after": "Wed, 21 Oct 2026 07:28:00 GMT",
          },
        }),
      ),
    );
    const v1 = createV1Client({ apiKey: "k", timeout: 1000, retries: 0 });
    await expect(v1.get("/v1/account/usage")).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof V1ApiError &&
        !err.message.includes("1798600000") &&
        !err.message.includes("GMT seconds"),
    );
  });

  it("does not retry a 200 response with non-JSON body", async () => {
    const fetchMock = vi.fn(async () => new Response("<html>gateway</html>", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const v1 = createV1Client({ apiKey: "k", timeout: 1000, retries: 2 });
    await expect(v1.get("/v1/account/usage")).rejects.toBeInstanceOf(V1ResponseError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries transient 5xx on read queries when retries > 0, but never retries send() writes", async () => {
    let readAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          return new Response(JSON.stringify({ message: "server error" }), { status: 503 });
        }
        readAttempts += 1;
        if (readAttempts === 1) {
          return new Response(JSON.stringify({ message: "temporary" }), { status: 503 });
        }
        return new Response(JSON.stringify({ plan: "free" }), { status: 200 });
      }),
    );

    const v1 = createV1Client({ apiKey: "k", timeout: 1000, retries: 1 });
    await expect(v1.get("/v1/account/usage")).resolves.toEqual({ plan: "free" });
    expect(readAttempts).toBe(2);

    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ message: "down" }), { status: 503 }));
    vi.stubGlobal("fetch", fetchSpy);
    await expect(v1.send("POST", "/v1/webhooks", { name: "x" })).rejects.toBeInstanceOf(V1ApiError);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("handles 204 No Content cleanly on DELETE", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const v1 = createV1Client({ apiKey: "k", timeout: 1000, retries: 0 });
    await expect(v1.send("DELETE", `/v1/webhooks/${UUID_1}`)).resolves.toEqual({ deleted: true });
  });
});

describe("v1 MCP tools", () => {
  it("search_events posts to /v1/events with filter and q", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: { data: [{ id: UUID_1, title: "ETF inflow" }], nextCursor: "c2", hasMore: true },
    }));
    const filter = {
      and: [
        { match: { topics: ["etf"], domains: ["markets"], minOrigins: 3 } },
        { not: { match: { implication: "unclear" } } },
      ],
    };
    const res = await client.callTool({
      name: "search_events",
      arguments: { q: "etf", filter, from: "2026-12-25T00:00:00Z", limit: 10 },
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0]).toMatchObject({
      method: "POST",
      url: "https://api.elfa.ai/v1/events",
      body: { q: "etf", filter, from: "2026-12-25T00:00:00Z", limit: 10 },
    });
    expect((res.structuredContent as Record<string, unknown>).notice).toBeTruthy();
    await server.close();
  });

  it("get_event fetches /v1/events/:id", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: { id: UUID_1, title: "Event 1" },
    }));
    const res = await client.callTool({ name: "get_event", arguments: { id: UUID_1 } });
    expect(res.isError).toBeFalsy();
    expect(calls[0]?.url).toBe(`https://api.elfa.ai/v1/events/${UUID_1}`);
    await server.close();
  });

  it("poll_events_feed sends JSON-stringified filter and sinceCursor to /v1/events/feed", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: { data: [], nextCursor: "feed_1", hasMore: false },
    }));
    const filter = { match: { alertActions: ["alert"] } };
    const res = await client.callTool({
      name: "poll_events_feed",
      arguments: { filter, sinceCursor: "feed_0", limit: 25 },
    });
    expect(res.isError).toBeFalsy();
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/v1/events/feed");
    expect(JSON.parse(url.searchParams.get("filter")!)).toEqual(filter);
    expect(url.searchParams.get("sinceCursor")).toBe("feed_0");
    expect(url.searchParams.get("limit")).toBe("25");
    await server.close();
  });

  it("search_items posts ItemFilter to /v1/items/search", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: { data: [{ id: "i1", excerpt: "10-K filing" }], nextCursor: null, hasMore: false },
    }));
    const filter = { or: [{ match: { sources: ["sec_filer"] } }, { match: { query: "spot etf" } }] };
    const res = await client.callTool({
      name: "search_items",
      arguments: { filter, limit: 5 },
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0]).toMatchObject({
      method: "POST",
      url: "https://api.elfa.ai/v1/items/search",
      body: { filter, limit: 5 },
    });
    await server.close();
  });

  it("list_storylines and list_arcs handle list and by-id modes and reject mixed args", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: { data: [], nextCursor: null, hasMore: false },
    }));

    await client.callTool({
      name: "list_storylines",
      arguments: { status: "open", arcId: UUID_2, limit: 15 },
    });
    expect(calls[0]?.url).toBe(
      `https://api.elfa.ai/v1/storylines?status=open&arcId=${UUID_2}&limit=15`,
    );

    await client.callTool({ name: "list_storylines", arguments: { id: UUID_1 } });
    expect(calls[1]?.url).toBe(`https://api.elfa.ai/v1/storylines/${UUID_1}`);

    const mixed = await client.callTool({
      name: "list_storylines",
      arguments: { id: UUID_1, status: "open" },
    });
    expect(mixed.isError).toBe(true);

    await client.callTool({ name: "list_arcs", arguments: { status: "active" } });
    expect(calls[2]?.url).toBe("https://api.elfa.ai/v1/arcs?status=active");

    await client.callTool({ name: "list_arcs", arguments: { id: UUID_2 } });
    expect(calls[3]?.url).toBe(`https://api.elfa.ai/v1/arcs/${UUID_2}`);

    await server.close();
  });

  it("get_calendar forwards includeUndated and supports by-id lookup", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: { data: [], nextCursor: null, hasMore: false },
    }));

    await client.callTool({
      name: "get_calendar",
      arguments: { from: "2026-12-30T00:00:00Z", includeUndated: true, limit: 20 },
    });
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/v1/calendar");
    expect(url.searchParams.get("includeUndated")).toBe("true");
    expect(url.searchParams.get("from")).toBe("2026-12-30T00:00:00Z");

    await client.callTool({ name: "get_calendar", arguments: { id: UUID_1 } });
    expect(calls[1]?.url).toBe(`https://api.elfa.ai/v1/calendar/${UUID_1}`);
    await server.close();
  });

  it("resolve_entities handles q, exact ids array, and rejects q + ids together", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: { data: [], nextCursor: null, hasMore: false },
    }));

    await client.callTool({
      name: "resolve_entities",
      arguments: { q: "ETH", kind: "asset", limit: 5 },
    });
    expect(calls[0]?.url).toBe("https://api.elfa.ai/v1/entities?q=ETH&kind=asset&limit=5");

    await client.callTool({
      name: "resolve_entities",
      arguments: { ids: [UUID_1, "Q7747"] },
    });
    expect(calls[1]?.url).toBe(
      `https://api.elfa.ai/v1/entities?ids=${encodeURIComponent(`${UUID_1},Q7747`)}`,
    );

    const bad = await client.callTool({
      name: "resolve_entities",
      arguments: { q: "ETH", ids: [UUID_1] },
    });
    expect(bad.isError).toBe(true);
    await server.close();
  });

  it("trending_entities calls /v1/entities/trending", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: { data: [], nextCursor: null, hasMore: false },
    }));
    await client.callTool({
      name: "trending_entities",
      arguments: { window: "24h", assetClass: "crypto", limit: 10 },
    });
    expect(calls[0]?.url).toBe(
      "https://api.elfa.ai/v1/entities/trending?window=24h&assetClass=crypto&limit=10",
    );
    await server.close();
  });

  it("manage_webhooks covers all 8 actions, includes untrusted notice on deliveries, and validates arguments", async () => {
    const { client, server, calls } = await setupServer((call) => {
      if (call.method === "DELETE") return { status: 204 };
      return { body: { id: UUID_1, ok: true } };
    });

    const filter = { match: { topics: ["etf"] } };

    await client.callTool({ name: "manage_webhooks", arguments: { action: "list", limit: 10 } });
    expect(calls[0]).toMatchObject({ method: "GET", url: "https://api.elfa.ai/v1/webhooks?limit=10" });

    await client.callTool({
      name: "manage_webhooks",
      arguments: { action: "create", name: "ETF", url: "https://example.com/hook", filter },
    });
    expect(calls[1]).toMatchObject({
      method: "POST",
      url: "https://api.elfa.ai/v1/webhooks",
      body: { name: "ETF", url: "https://example.com/hook", filter },
    });

    await client.callTool({ name: "manage_webhooks", arguments: { action: "get", id: UUID_1 } });
    expect(calls[2]).toMatchObject({ method: "GET", url: `https://api.elfa.ai/v1/webhooks/${UUID_1}` });

    const deliv = await client.callTool({
      name: "manage_webhooks",
      arguments: { action: "deliveries", id: UUID_1, deliveryStatus: "delivered", limit: 5 },
    });
    expect(calls[3]).toMatchObject({
      method: "GET",
      url: `https://api.elfa.ai/v1/webhooks/${UUID_1}/deliveries?status=delivered&limit=5`,
    });
    expect((deliv.structuredContent as Record<string, unknown>).notice).toBeTruthy();

    await client.callTool({
      name: "manage_webhooks",
      arguments: { action: "update", id: UUID_1, status: "paused" },
    });
    expect(calls[4]).toMatchObject({
      method: "PATCH",
      url: `https://api.elfa.ai/v1/webhooks/${UUID_1}`,
      body: { status: "paused" },
    });

    await client.callTool({ name: "manage_webhooks", arguments: { action: "test", id: UUID_1 } });
    expect(calls[5]).toMatchObject({
      method: "POST",
      url: `https://api.elfa.ai/v1/webhooks/${UUID_1}/test`,
    });

    await client.callTool({
      name: "manage_webhooks",
      arguments: { action: "rotate_secret", id: UUID_1 },
    });
    expect(calls[6]).toMatchObject({
      method: "POST",
      url: `https://api.elfa.ai/v1/webhooks/${UUID_1}/rotate-secret`,
    });

    const del = await client.callTool({
      name: "manage_webhooks",
      arguments: { action: "delete", id: UUID_1 },
    });
    expect(del.isError).toBeFalsy();
    expect(del.structuredContent).toEqual({ deleted: true });
    expect(calls[7]).toMatchObject({
      method: "DELETE",
      url: `https://api.elfa.ai/v1/webhooks/${UUID_1}`,
    });

    const badUrl = await client.callTool({
      name: "manage_webhooks",
      arguments: { action: "create", name: "Bad", url: "http://example.com/hook", filter },
    });
    expect(badUrl.isError).toBe(true);
    expect(calls).toHaveLength(8);

    const extraArg = await client.callTool({
      name: "manage_webhooks",
      arguments: { action: "get", id: UUID_1, status: "paused" },
    });
    expect(extraArg.isError).toBe(true);
    expect(calls).toHaveLength(8);

    await server.close();
  });

  it("manage_webhooks preserves one-time signingSecret even under a small response cap and warns on 5xx writes", async () => {
    const filter = { match: { topics: ["etf"] } };
    const { client, server } = await setupServer(
      () => ({
        body: {
          id: UUID_1,
          name: "A".repeat(120),
          url: "https://example.com/very/long/webhook/endpoint/path",
          filter,
          status: "active",
          createdAt: "2026-12-30T00:00:00Z",
          signingSecret: "whsec_keep_me_intact_1234567890",
        },
      }),
      { maxResponseChars: 150 },
    );

    const created = await client.callTool({
      name: "manage_webhooks",
      arguments: { action: "create", name: "ETF", url: "https://example.com/hook", filter },
    });
    expect(created.isError).toBeFalsy();
    const text = (created.content as Array<{ text: string }>)[0]!.text;
    expect(text).toContain("whsec_keep_me_intact_1234567890");
    await server.close();

    const { client: c2, server: s2 } = await setupServer(() => ({
      status: 503,
      body: { message: "upstream unavailable" },
    }));
    const failed = await c2.callTool({
      name: "manage_webhooks",
      arguments: { action: "create", name: "ETF", url: "https://example.com/hook", filter },
    });
    expect(failed.isError).toBe(true);
    expect((failed.content as Array<{ text: string }>)[0]!.text).toContain(
      "check current webhooks with action=list before retrying",
    );
    const rotFailed = await c2.callTool({
      name: "manage_webhooks",
      arguments: { action: "rotate_secret", id: UUID_1 },
    });
    expect(rotFailed.isError).toBe(true);
    expect((rotFailed.content as Array<{ text: string }>)[0]!.text).toContain(
      "retains only one previous secret",
    );
    await s2.close();
  });

  it("account_usage calls /v1/account/usage", async () => {
    const { client, server, calls } = await setupServer(() => ({
      body: {
        plan: "growth",
        periodStart: "2026-12-01T00:00:00Z",
        periodEnd: "2027-01-01T00:00:00Z",
        creditsUsed: 42,
        monthlyCreditsRemaining: 99958,
        prepaidCreditsRemaining: 0,
        autoTopup: { enabled: false, thresholdCredits: 0, amountCredits: 0 },
        byEndpoint: [],
      },
    }));
    const res = await client.callTool({ name: "account_usage", arguments: {} });
    expect(res.isError).toBeFalsy();
    expect(calls[0]?.url).toBe("https://api.elfa.ai/v1/account/usage");
    expect((res.structuredContent as Record<string, unknown>).plan).toBe("growth");
    await server.close();
  });
});
