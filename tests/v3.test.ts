import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import type { Deps } from "../src/client.js";
import { describeError } from "../src/errors.js";
import { toResult } from "../src/shape.js";
import { createV3Client, queryString, V3ApiError, V3RedirectError, type V3Params } from "../src/v3.js";

type Get = (path: string, params?: V3Params) => Promise<Record<string, unknown>>;
type Send = Deps["v3"]["send"];

async function call(
  get: Get,
  name: string,
  args: Record<string, unknown>,
  scopes?: string[],
  send: Send = async () => ({}),
  sdk: unknown = {},
) {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "probe", version: "1.0.0" });
  const server = createServer(
    { sdk: sdk as Deps["sdk"], v3: { get, send }, maxResponseChars: 60000 },
    scopes ? { scopes } : undefined,
  );
  await Promise.all([client.connect(ct), server.connect(st)]);
  const result = await client.callTool({ name, arguments: args });
  await server.close();
  return result as { isError?: boolean; content: unknown; structuredContent?: Record<string, unknown> };
}

const list = (key: string) => async (_path: string, _params?: V3Params) => ({
  [key]: [{ id: "a" }],
  nextCursor: "next",
  hasMore: true,
  servedFrom: 1790672305,
});

describe("queryString", () => {
  it("joins lists with commas and drops undefined", () => {
    expect(queryString({ entityIds: ["a", "b"], from: 1, hasStoryline: true, q: undefined })).toBe(
      "?entityIds=a%2Cb&from=1&hasStoryline=true",
    );
    expect(queryString({ entityIds: [] })).toBe("");
  });
});

describe("v3 client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the key and the extra headers, and returns the body", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createV3Client({
      apiKey: "k",
      baseUrl: "https://api.example/",
      timeout: 1000,
      retries: 0,
      headers: { "User-Agent": "elfa-mcp/test" },
    });

    await expect(client.get("/v3/entities", { q: "btc" })).resolves.toEqual({ ok: 1 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example/v3/entities?q=btc");
    expect(init.headers).toMatchObject({ "x-elfa-api-key": "k", "User-Agent": "elfa-mcp/test" });
    expect(init.redirect).toBe("error");
  });

  it("sends an access token as a bearer and no key header", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createV3Client({ accessToken: "elfa_api_x", timeout: 1000, retries: 0 });
    await client.get("/v3/entities");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ Authorization: "Bearer elfa_api_x" });
    expect(init.headers).not.toHaveProperty("x-elfa-api-key");
  });

  it("raises the API message and details with the status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            code: "ERR_BAD_REQUEST",
            message: "from is required",
            details: [{ field: "from" }],
            requestId: "req-42",
          }),
          { status: 400 },
        ),
      ),
    );
    const client = createV3Client({ apiKey: "k", timeout: 1000, retries: 0 });

    const error = await client.get("/v3/calls").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(V3ApiError);
    expect((error as V3ApiError).statusCode).toBe(400);
    expect(describeError(error)).toContain("from is required");
    expect(describeError(error)).toContain("Request rejected as invalid");
    expect(describeError(error)).toContain("(requestId req-42)");
  });

  it("names the rate-limit reset on a 429 and explains a timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ message: "Too many requests" }), {
          status: 429,
          headers: { "RateLimit-Reset": "42" },
        }),
      ),
    );
    const client = createV3Client({ apiKey: "k", timeout: 1000, retries: 0 });
    const limited = await client.get("/v3/events").catch((e: unknown) => e);
    expect(describeError(limited)).toContain("Resets in 42 seconds");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ code: "ERR_RATE_LIMITED", message: "Out of credits" }), {
          status: 429,
          headers: { "RateLimit-Reset": "42" },
        }),
      ),
    );
    const spent = await client.get("/v3/events").catch((e: unknown) => e);
    expect(describeError(spent)).toContain("retrying will not help");
    expect(describeError(spent)).not.toContain("Resets in");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      }),
    );
    const slow = await client.get("/v3/events").catch((e: unknown) => e);
    expect(describeError(slow)).toContain("did not answer within 1000 ms");
    const capped = await client.get("/v3/events", {}, { timeout: 250 }).catch((e: unknown) => e);
    expect(describeError(capped)).toContain("did not answer within 250 ms");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const response = new Response("{}", { status: 200 });
        vi.spyOn(response, "json").mockRejectedValue(
          new DOMException("The operation was aborted due to timeout", "TimeoutError"),
        );
        return response;
      }),
    );
    const stalled = await client.get("/v3/events").catch((e: unknown) => e);
    expect(describeError(stalled)).toContain("did not answer within 1000 ms");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed", { cause: new Error("unexpected redirect") });
      }),
    );
    const redirected = await client.get("/v3/events").catch((e: unknown) => e);
    expect(describeError(redirected)).toContain("Check that ELFA_BASE_URL, if set, is the https API origin");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed", {
          cause: Object.assign(new AggregateError([new Error("connect ECONNREFUSED ::1:443")], ""), {
            code: "ECONNREFUSED",
          }),
        });
      }),
    );
    const refused = await client.get("/v3/events").catch((e: unknown) => e);
    expect(describeError(refused)).toBe("Could not reach the Elfa API: ECONNREFUSED.");
  });

  it("never retries a refused redirect", async () => {
    const redirect = vi.fn(async () => {
      throw new TypeError("fetch failed", { cause: new Error("unexpected redirect") });
    });
    vi.stubGlobal("fetch", redirect);
    const client = createV3Client({ apiKey: "k", timeout: 1000, retries: 2 });
    await expect(client.get("/v3/events")).rejects.toBeInstanceOf(V3RedirectError);
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it("retries a 5xx but never a 4xx", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createV3Client({ apiKey: "k", timeout: 1000, retries: 1 });

    const pending = client.get("/v3/events");
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const once = vi.fn(async () => new Response("{}", { status: 400 }));
    vi.stubGlobal("fetch", once);
    await expect(client.get("/v3/events")).rejects.toBeInstanceOf(V3ApiError);
    expect(once).toHaveBeenCalledTimes(1);

    const down = vi.fn(async () => new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", down);
    await expect(client.get("/v3/events", {}, { retries: 0 })).rejects.toBeInstanceOf(V3ApiError);
    expect(down).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("sends a write once with a JSON body, whatever the retry setting", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "m1" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createV3Client({ apiKey: "k", baseUrl: "https://api.example", timeout: 1000, retries: 2 });

    await expect(client.send("POST", "/v3/monitors", { query: "q" })).resolves.toEqual({ id: "m1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example/v3/monitors");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ query: "q" }));
    expect(init.headers).toMatchObject({ "x-elfa-api-key": "k", "Content-Type": "application/json" });
    expect(init.redirect).toBe("error");

    const down = vi.fn(async () => new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", down);
    await expect(client.send("PATCH", "/v3/monitors/m1", { query: "q" })).rejects.toBeInstanceOf(V3ApiError);
    expect(down).toHaveBeenCalledTimes(1);

    const removed = vi.fn(async () => new Response(JSON.stringify({ id: "m1", deleted: true }), { status: 200 }));
    vi.stubGlobal("fetch", removed);
    await client.send("DELETE", "/v3/monitors/m1");
    const [, deleteInit] = removed.mock.calls[0] as unknown as [string, RequestInit];
    expect(deleteInit.method).toBe("DELETE");
    expect(deleteInit.body).toBeUndefined();
    expect(deleteInit.headers).not.toHaveProperty("Content-Type");
  });
});

const ETH = { id: "eth-id", entityType: "token", name: "Ethereum", symbol: "ETH", matchedOn: "symbol" };

/** Answers /v3/entities with ETH and every other path with one list page. */
const withEntities = (key: string) =>
  vi.fn(async (path: string, _params?: V3Params): Promise<Record<string, unknown>> =>
    path === "/v3/entities" ? { entities: [ETH] } : await list(key)(path),
  );

const paramsOf = (get: ReturnType<typeof vi.fn>, path: string) =>
  (get.mock.calls as unknown as Array<[string, V3Params]>).find(([p]) => p === path)?.[1];

const now = () => Math.floor(Date.now() / 1000);
const MONITOR_ID = "5b0c6f8e-2f7a-4f43-9a8e-3c1d2a9b7e10";

describe("events", () => {
  it("leaves out the impacts field, which the API always returns empty", async () => {
    const get = vi.fn(async () => ({ events: [{ id: "a", impacts: [], originCount: 2 }] }));
    const r = await call(get, "events", {});
    expect(r.structuredContent?.items).toEqual([{ id: "a", originCount: 2 }]);
  });

  it("maps each level to its path, list key and ids parameter", async () => {
    for (const [level, path, key, ids] of [
      ["events", "/v3/events", "events", "eventIds"],
      ["storylines", "/v3/events/storylines", "storylines", "storylineIds"],
      ["arcs", "/v3/events/arcs", "arcs", "arcIds"],
    ] as const) {
      const get = vi.fn(list(key));
      const r = await call(get, "events", { level, ids: ["x"] });
      expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
      const [calledPath, params] = get.mock.calls[0] as unknown as [string, V3Params];
      expect(calledPath).toBe(path);
      expect(params[ids]).toEqual(["x"]);
      expect(params.limit).toBeUndefined();
      expect(params.from).toBeUndefined();
      expect(r.structuredContent).toMatchObject({ level, about: null, items: [{ id: "a" }], servedFrom: 1790672305 });
      expect(r.structuredContent?.notice).toMatch(/third-party/i);
    }
  });

  it("resolves about to an entity id and returns what it matched", async () => {
    const get = withEntities("events");
    const r = await call(get, "events", { about: "ETH" });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    expect(get).toHaveBeenCalledWith("/v3/entities", { q: "ETH", entityType: undefined, limit: 1 });
    expect(paramsOf(get, "/v3/events")?.entityIds).toEqual(["eth-id"]);
    expect(r.structuredContent?.about).toEqual({ id: "eth-id", name: "Ethereum", symbol: "ETH", entityType: "token" });
  });

  it("says so when about matches nothing, without reading the feed", async () => {
    const get = vi.fn(async (path: string): Promise<Record<string, unknown>> =>
      path === "/v3/entities" ? { entities: [] } : await list("events")(path),
    );
    const r = await call(get, "events", { about: "NOTATOKEN" });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain("Nothing matches");
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("offers no trading-call levels", async () => {
    const get = vi.fn(list("calls"));
    for (const level of ["calls", "positions", "positioning"]) {
      expect((await call(get, "events", { level, about: "ETH" })).isError, level).toBe(true);
    }
    expect(get).not.toHaveBeenCalled();
  });

  it("reads the last 24 hours by default, and since sets another window", async () => {
    const get = vi.fn(list("events"));
    await call(get, "events", {});
    const from = (get.mock.calls[0] as unknown as [string, V3Params])[1].from as number;
    expect(Math.abs(from - (now() - 86_400))).toBeLessThanOrEqual(5);

    const week = vi.fn(list("storylines"));
    await call(week, "events", { level: "storylines", since: "7d" });
    const weekFrom = (week.mock.calls[0] as unknown as [string, V3Params])[1].from as number;
    expect(Math.abs(weekFrom - (now() - 604_800))).toBeLessThanOrEqual(5);

    const exact = vi.fn(list("events"));
    await call(exact, "events", { from: 1790000000, since: "7d" });
    expect((exact.mock.calls[0] as unknown as [string, V3Params])[1].from).toBe(1790000000);
  });

  it("sends no from where the API takes none", async () => {
    for (const args of [
      { level: "arcs" },
      { sort: "relevant" },
      { sort: "relevant", since: "7d", about: "SOL" },
      { q: "stablecoin regulation" },
    ]) {
      const get = vi.fn(async (path: string) =>
        path === "/v3/entities" ? { entities: [{ id: "sol" }] } : list(args.level === "arcs" ? "arcs" : "events")(path),
      );
      const r = await call(get, "events", args);
      expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
      const feed = get.mock.calls.find(([path]) => path !== "/v3/entities") as unknown as [string, V3Params];
      expect(feed[1].from, JSON.stringify(args)).toBeUndefined();
      expect(feed[1].to, JSON.stringify(args)).toBeUndefined();
    }
  });

  it("refuses a time range on arcs, without a call", async () => {
    const get = vi.fn(list("arcs"));
    for (const args of [
      { level: "arcs", since: "7d" },
      { level: "arcs", from: 1790000000 },
      { level: "arcs", to: 1790000000 },
    ]) {
      const r = await call(get, "events", args);
      expect(r.isError, JSON.stringify(args)).toBe(true);
      expect(JSON.stringify(r.content)).toContain("level=arcs takes no time range");
    }
    expect(get).not.toHaveBeenCalled();
  });

  it("resolves about once, and carries it to later pages", async () => {
    const first = withEntities("events");
    const r = await call(first, "events", { about: "ETH" });
    const cursor = r.structuredContent?.nextCursor as string;

    const second = withEntities("events");
    const next = await call(second, "events", { about: "ETH", cursor });
    expect(second).not.toHaveBeenCalledWith("/v3/entities", expect.anything());
    expect(paramsOf(second, "/v3/events")).toMatchObject({ entityIds: ["eth-id"], cursor: "next" });
    expect(next.structuredContent?.about).toMatchObject({ id: "eth-id" });

    const changed = withEntities("events");
    await call(changed, "events", { about: "SOL", cursor });
    expect(changed).toHaveBeenCalledWith("/v3/entities", { q: "SOL", entityType: undefined, limit: 1 });
  });

  it("refuses an exact from with sort=relevant, without a call", async () => {
    const get = vi.fn(list("events"));
    expect((await call(get, "events", { sort: "relevant", from: 1790000000 })).isError).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  it("keeps the default window across pages", async () => {
    const first = vi.fn(list("events"));
    const r = await call(first, "events", {});
    const firstFrom = (first.mock.calls[0] as unknown as [string, V3Params])[1].from;
    const cursor = r.structuredContent?.nextCursor as string;
    expect(cursor).not.toBe("next");

    const second = vi.fn(list("events"));
    await call(second, "events", { cursor });
    const params = (second.mock.calls[0] as unknown as [string, V3Params])[1];
    expect(params.cursor).toBe("next");
    expect(params.from).toBe(firstFrom);
  });

  it("passes a cursor through unchanged when the caller chose the range", async () => {
    const get = vi.fn(list("events"));
    const r = await call(get, "events", { from: 1790000000 });
    expect(r.structuredContent?.nextCursor).toBe("next");
    const raw = vi.fn(list("events"));
    await call(raw, "events", { from: 1790000000, cursor: "next" });
    expect((raw.mock.calls[0] as unknown as [string, V3Params])[1]).toMatchObject({ cursor: "next", from: 1790000000 });
  });

  it("refuses what the API would refuse, without a call", async () => {
    const get = vi.fn(list("events"));
    for (const args of [
      { q: "stablecoins", assetClass: "crypto" },
      { level: "calls", q: "stablecoins" },
      { level: "positioning" },
      { ids: [] },
      { since: "2d" },
      { limit: 31 },
    ]) {
      expect((await call(get, "events", args)).isError, JSON.stringify(args)).toBe(true);
    }
    expect(get).not.toHaveBeenCalled();
  });
});

describe("mindshare", () => {
  it("ranks assets by attention over a period", async () => {
    const get = vi.fn(list("assets"));
    const r = await call(get, "mindshare", { market: "equity", period: "24h" });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    expect(get).toHaveBeenCalledWith("/v3/market/equity/mindshare", {
      period: "24h",
      from: undefined,
      minMentions: undefined,
      limit: 10,
      cursor: undefined,
    });
    expect(r.structuredContent).toMatchObject({ view: "mindshare", market: "equity", items: [{ id: "a" }], nextCursor: "next" });
  });

  it("reads trending contracts over the last 24 hours by default", async () => {
    const get = vi.fn(list("contracts"));
    const r = await call(get, "mindshare", { view: "trending_contracts" });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    const [path, params] = get.mock.calls[0] as unknown as [string, V3Params];
    expect(path).toBe("/v3/market/crypto/trending-contracts");
    expect(Math.abs((params.from as number) - (now() - 86_400))).toBeLessThanOrEqual(5);
    expect(params.period).toBeUndefined();

    const week = vi.fn(list("contracts"));
    await call(week, "mindshare", { view: "trending_contracts", period: "7d" });
    const weekFrom = (week.mock.calls[0] as unknown as [string, V3Params])[1].from as number;
    expect(Math.abs(weekFrom - (now() - 604_800))).toBeLessThanOrEqual(5);
  });

  it("refuses trending contracts outside crypto, without a call", async () => {
    const get = vi.fn(list("contracts"));
    expect((await call(get, "mindshare", { view: "trending_contracts", market: "equity" })).isError).toBe(true);
    expect((await call(get, "mindshare", { view: "call_book" })).isError).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });
});

describe("calendar", () => {
  it("reads /v3/events/calendar with its filters", async () => {
    const get = vi.fn(list("entries"));
    const r = await call(get, "calendar", { category: ["unlock", "macro"], minImportance: 80 });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    expect(get).toHaveBeenCalledWith("/v3/events/calendar", {
      from: undefined,
      to: undefined,
      entityIds: undefined,
      assetClass: undefined,
      category: ["unlock", "macro"],
      status: undefined,
      minImportance: 80,
      limit: 10,
      cursor: undefined,
    });
    expect(r.structuredContent).toMatchObject({ about: null, items: [{ id: "a" }], nextCursor: "next", hasMore: true });
    expect(r.structuredContent?.notice).toMatch(/third-party/i);

    const bogus = vi.fn(list("entries"));
    expect((await call(bogus, "calendar", { minImportance: 101 })).isError).toBe(true);
    expect((await call(bogus, "calendar", { category: ["birthday"] })).isError).toBe(true);
    expect((await call(bogus, "calendar", { status: ["delayed"] })).isError).toBe(true);
    expect(bogus).not.toHaveBeenCalled();
  });

  it("drops postponed and cancelled entries with status", async () => {
    const get = vi.fn(list("entries"));
    await call(get, "calendar", { minImportance: 80, status: ["scheduled", "rescheduled"] });
    expect(paramsOf(get, "/v3/events/calendar")).toMatchObject({ minImportance: 80, status: ["scheduled", "rescheduled"] });
  });

  it("resolves about to an entity id once across pages", async () => {
    const get = withEntities("entries");
    const r = await call(get, "calendar", { about: "ETH" });
    expect(get).toHaveBeenCalledWith("/v3/entities", { q: "ETH", entityType: undefined, limit: 1 });
    expect(paramsOf(get, "/v3/events/calendar")?.entityIds).toEqual(["eth-id"]);
    expect(r.structuredContent?.about).toMatchObject({ id: "eth-id", name: "Ethereum" });

    const next = withEntities("entries");
    await call(next, "calendar", { about: "ETH", cursor: r.structuredContent?.nextCursor });
    expect(next).not.toHaveBeenCalledWith("/v3/entities", expect.anything());
    expect(paramsOf(next, "/v3/events/calendar")).toMatchObject({ entityIds: ["eth-id"], cursor: "next" });
  });
});

describe("monitors", () => {
  const monitor = { id: MONITOR_ID, query: "q", webhookUrl: "https://example.com/hook", webhookSecret: "whsec_test", status: "active" };

  it("lists the key's monitors from /v3/monitors", async () => {
    const get = vi.fn(async () => ({ data: [monitor], total: 1 }));
    const r = await call(get, "monitors", { method: "list" });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    expect(get).toHaveBeenCalledWith("/v3/monitors");
    expect(r.structuredContent).toMatchObject({ method: "list", data: [{ id: MONITOR_ID }], nextCursor: null });
  });

  it("reads one monitor with its webhook secret", async () => {
    const one = vi.fn(async () => monitor);
    const g = await call(one, "monitors", { method: "get", id: MONITOR_ID });
    expect(one).toHaveBeenCalledWith(`/v3/monitors/${MONITOR_ID}`);
    expect(g.structuredContent).toMatchObject({ data: { webhookSecret: "whsec_test", status: "active" } });
  });

  it("reads what a monitor found, 20 a page by default", async () => {
    const matches = vi.fn(async () => ({ data: [{ id: "msg_1", monitorId: MONITOR_ID, items: [] }], nextCursor: "older" }));
    const m = await call(matches, "monitors", { method: "matches", id: MONITOR_ID });
    expect(matches).toHaveBeenCalledWith(`/v3/monitors/${MONITOR_ID}/events`, { limit: 20, cursor: undefined });
    expect(m.structuredContent).toMatchObject({ method: "matches", data: [{ id: "msg_1" }], nextCursor: "older" });
    expect(m.structuredContent?.notice).toMatch(/third-party/i);

    const page = vi.fn(async () => ({ data: [], nextCursor: null }));
    await call(page, "monitors", { method: "matches", id: MONITOR_ID, limit: 100, cursor: "c1" });
    expect(page).toHaveBeenCalledWith(`/v3/monitors/${MONITOR_ID}/events`, { limit: 100, cursor: "c1" });
  });

  it("refuses incomplete reads and rule methods, without a call", async () => {
    const get = vi.fn();
    for (const args of [
      { method: "get" },
      { method: "matches" },
      { method: "matches", id: MONITOR_ID, limit: 101 },
      { method: "draft_rule", message: "BTC above 100k" },
      { method: "check_rule", rule: {} },
    ]) {
      expect((await call(get, "monitors", args)).isError, JSON.stringify(args)).toBe(true);
    }
    expect(get).not.toHaveBeenCalled();
  });
});

describe("monitors_write", () => {
  it("creates, updates and deletes a monitor, and returns the webhook secret on create", async () => {
    const created = { id: MONITOR_ID, query: "q q", webhookUrl: "https://example.com/hook", webhookSecret: "whsec_test", status: "active" };
    const send = vi.fn(async () => created);
    const c = await call(vi.fn(), "monitors_write", { method: "create", query: "q q", webhookUrl: "https://example.com/hook" }, undefined, send);
    expect(c.isError, JSON.stringify(c.content)).toBeFalsy();
    expect(send).toHaveBeenCalledWith("POST", "/v3/monitors", { query: "q q", webhookUrl: "https://example.com/hook" });
    expect(c.structuredContent).toMatchObject({ method: "create", data: { webhookSecret: "whsec_test" } });

    const update = vi.fn(async () => created);
    await call(vi.fn(), "monitors_write", { method: "update", id: MONITOR_ID, query: "new query" }, undefined, update);
    expect(update).toHaveBeenCalledWith("PATCH", `/v3/monitors/${MONITOR_ID}`, { query: "new query" });

    const remove = vi.fn(async () => ({ id: MONITOR_ID, deleted: true }));
    const d = await call(vi.fn(), "monitors_write", { method: "delete", id: MONITOR_ID }, undefined, remove);
    expect(remove).toHaveBeenCalledWith("DELETE", `/v3/monitors/${MONITOR_ID}`);
    expect(d.structuredContent).toMatchObject({ data: { deleted: true } });
  });

  it("says to wait and read the monitor before retrying an unsure create or update", async () => {
    for (const args of [
      { method: "create", query: "q q", webhookUrl: "https://example.com/hook" },
      { method: "update", id: MONITOR_ID, query: "new query" },
    ]) {
      for (const failure of [new V3ApiError("Service unavailable", 503), new Error("The Elfa API did not answer within 1000 ms, so the request may still have been applied.")]) {
        const send = vi.fn(async () => Promise.reject(failure));
        const r = await call(vi.fn(), "monitors_write", args, undefined, send);
        expect(r.isError).toBe(true);
        expect(JSON.stringify(r.content)).toContain("wait a minute and read the monitor with monitors method=get before retrying");
      }
    }

    const rejected = vi.fn(async () => Promise.reject(new V3ApiError("Invalid body", 400)));
    const r = await call(vi.fn(), "monitors_write", { method: "create", query: "q q", webhookUrl: "https://example.com/hook" }, undefined, rejected);
    expect(JSON.stringify(r.content)).toContain("Request rejected as invalid");
    expect(JSON.stringify(r.content)).not.toContain("read the monitor");
  });

  it("explains both 409s", async () => {
    const conflict = vi.fn(async () => Promise.reject(new V3ApiError("Monitor has ended", 409, { code: "ERR_CONFLICT" })));
    const c = await call(vi.fn(), "monitors_write", { method: "update", id: MONITOR_ID, query: "new query" }, undefined, conflict);
    expect(JSON.stringify(c.content)).toMatch(/wait a minute and send it again.*create a new one/);

    const limit = vi.fn(async () => Promise.reject(new V3ApiError("Limit reached", 409, { code: "ERR_PLAN_LIMIT_EXCEEDED" })));
    const l = await call(vi.fn(), "monitors_write", { method: "create", query: "q q", webhookUrl: "https://example.com/hook" }, undefined, limit);
    expect(JSON.stringify(l.content)).toContain("20 live monitors");
  });

  it("refuses what the API would refuse, without a call", async () => {
    const send = vi.fn(async () => ({}));
    for (const args of [
      { method: "create", query: "q q" },
      { method: "create", webhookUrl: "https://example.com/hook" },
      { method: "create", query: "q q", webhookUrl: "http://example.com/hook" },
      { method: "create", query: "qq", webhookUrl: "https://example.com/hook" },
      { method: "update", query: "new query" },
      { method: "update", id: MONITOR_ID },
      { method: "delete" },
      { method: "cancel", id: MONITOR_ID },
    ]) {
      expect((await call(vi.fn(), "monitors_write", args, undefined, send)).isError, JSON.stringify(args)).toBe(true);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("stays unlocked on a key without the Monitors scope, and the API decides", async () => {
    const get = vi.fn(async () => ({ data: [], total: 0 }));
    const r = await call(get, "monitors", { method: "list" }, ["key-status"]);
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    expect(get).toHaveBeenCalledTimes(1);

    const send = vi.fn(async () => ({ id: "m1", deleted: true }));
    const w = await call(vi.fn(), "monitors_write", { method: "delete", id: MONITOR_ID }, ["key-status"], send);
    expect(w.isError, JSON.stringify(w.content)).toBeFalsy();
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("plan gates", () => {
  it("locks every data tool for a key without its scopes, and never calls the API", async () => {
    const get = vi.fn(list("items"));
    const send = vi.fn(async () => ({}));
    for (const [name, args] of [
      ["events", { about: "ETH" }],
      ["calendar", {}],
      ["mindshare", {}],
    ] as const) {
      const r = await call(get, name, args, ["key-status"], send);
      expect(r.isError, name).toBe(true);
      expect(JSON.stringify(r.content)).toContain("requires a higher-tier plan");
    }
    expect(get).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("unlocks a data tool for an exact scope or a family grant the API accepts", async () => {
    const get = vi.fn(list("items"));
    const send = vi.fn(async () => ({}));
    for (const [name, args, scopes] of [
      ["events", { from: 1 }, ["events/*"]],
      ["events", { level: "storylines", from: 1 }, ["events/storylines"]],
      ["calendar", {}, ["events/calendar"]],
      ["calendar", {}, ["events/*"]],
      ["mindshare", {}, ["market/equity/mindshare"]],
      ["mindshare", { view: "trending_contracts" }, ["market/crypto/trending-contracts"]],
    ] as const) {
      const r = await call(get, name, args, ["key-status", ...scopes], send);
      expect(r.isError, `${name} ${scopes.join(",")} ${JSON.stringify(r.content)}`).toBeFalsy();
    }
  });
});

describe("api_status historyFrom", () => {
  it("is null when /v3/key-status fails, and the v2 status still reports", async () => {
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "probe", version: "1.0.0" });
    const server = createServer({
      sdk: {
        ping: async () => ({ success: true }),
        getApiKeyStatus: async () => ({ success: true, data: { tier: "grow" } }),
      } as unknown as Deps["sdk"],
      v3: { get: async () => Promise.reject(new V3ApiError("down", 503)), send: async () => ({}) },
      maxResponseChars: 60000,
    });
    await Promise.all([client.connect(ct), server.connect(st)]);
    const result = await client.callTool({ name: "api_status", arguments: {} });
    await server.close();
    expect(result.structuredContent).toMatchObject({ historyFrom: null, key: { tier: "grow" } });
    expect((result.structuredContent as { problem: string }).problem).toMatch(/^historyFrom unavailable/);
  });

  it("does not wait more than 3 seconds for /v3/key-status", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const get = vi.fn(() => new Promise<Record<string, unknown>>(() => {}));
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "probe", version: "1.0.0" });
    const server = createServer({
      sdk: {
        ping: async () => ({ success: true }),
        getApiKeyStatus: async () => ({ success: true, data: { tier: "grow" } }),
      } as unknown as Deps["sdk"],
      v3: { get, send: async () => ({}) },
      maxResponseChars: 60000,
    });
    await Promise.all([client.connect(ct), server.connect(st)]);
    const pending = client.callTool({ name: "api_status", arguments: {} });
    await vi.advanceTimersByTimeAsync(3_000);
    const result = await pending;
    await server.close();
    vi.useRealTimers();
    expect(result.structuredContent).toMatchObject({ historyFrom: null, key: { tier: "grow" } });
    expect(get).toHaveBeenCalledWith("/v3/key-status", {}, { timeout: 3_000, retries: 0 });
  });
});

describe("trimmed pages", () => {
  const big = "x".repeat(400);

  it("tells the agent to re-read the page only when page items were dropped", () => {
    const page = { items: Array.from({ length: 30 }, () => ({ big })), nextCursor: "c" };
    expect(JSON.stringify(toResult(page, 2_000).content)).toContain("nextCursor continues after the omitted items");
  });

  it("leaves the cursor advice out when only nested lists were trimmed", () => {
    const page = { items: [{ sources: Array.from({ length: 30 }, () => big) }], nextCursor: "c" };
    const text = JSON.stringify(toResult(page, 2_000).content);
    expect(text).toContain("omitted");
    expect(text).not.toContain("nextCursor continues");
  });
});
