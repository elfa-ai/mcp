import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import pkg from "../package.json" with { type: "json" };
import { buildDeps, identifyClientOnInitialize, type Deps } from "../src/client.js";
import { loadConfig } from "../src/config.js";
import { createHttpApp } from "../src/http.js";
import { createServer } from "../src/server.js";
import { sanitizeClient, userAgent } from "../src/userAgent.js";

const VERSION = pkg.version;

async function captureHeaders(deps: Deps): Promise<Record<string, string>> {
  const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  try {
    await deps.v1.get("/v1/account/usage");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    return init.headers as Record<string, string>;
  } finally {
    vi.unstubAllGlobals();
  }
}

async function agentOf(deps: Deps): Promise<string | undefined> {
  const headers = await captureHeaders(deps);
  const names = Object.keys(headers).filter((name) => name.toLowerCase() === "user-agent");
  expect(names).toHaveLength(1);
  return headers[names[0]!];
}

describe("userAgent", () => {
  it("names the product, version and transport", () => {
    expect(userAgent("stdio")).toBe(`elfa-mcp/${VERSION} (stdio)`);
    expect(userAgent("http")).toBe(`elfa-mcp/${VERSION} (http)`);
  });

  it("adds the connecting client", () => {
    expect(userAgent("http", "claude-code/2.0.1")).toBe(
      `elfa-mcp/${VERSION} (http; client=claude-code/2.0.1)`,
    );
  });

  it("drops an empty client", () => {
    expect(userAgent("http", " \t ")).toBe(`elfa-mcp/${VERSION} (http)`);
  });
});

describe("sanitizeClient", () => {
  it("strips control and non-ASCII characters and collapses whitespace", () => {
    expect(sanitizeClient("Cursor\r\n x-injected:\t1 ✨")).toBe("Cursor x-injected: 1");
  });

  it("turns comment delimiters into spaces so the outer comment stays parseable", () => {
    expect(sanitizeClient("Mozilla/5.0 (Macintosh; Intel) x\\y")).toBe(
      "Mozilla/5.0 Macintosh Intel x y",
    );
  });

  it("caps the value at 100 characters", () => {
    expect(sanitizeClient("a".repeat(150))).toHaveLength(100);
  });

  it("returns undefined for nothing usable", () => {
    expect(sanitizeClient(undefined)).toBeUndefined();
    expect(sanitizeClient("\u0000\u0007")).toBeUndefined();
  });
});

describe("buildDeps", () => {
  it("sends the MCP User-Agent next to ELFA_EXTRA_HEADERS", async () => {
    const config = loadConfig({
      ELFA_API_KEY: "k",
      ELFA_EXTRA_HEADERS: JSON.stringify({ "x-custom-trace": "s" }),
    });
    const headers = await captureHeaders(buildDeps(config));

    expect(headers["User-Agent"]).toBe(`elfa-mcp/${VERSION} (stdio)`);
    expect(headers["x-custom-trace"]).toBe("s");
  });

  it("tags the client when one is given", async () => {
    const config = loadConfig({ ELFA_API_KEY: "k", ELFA_MCP_TRANSPORT: "http" });

    expect(await agentOf(buildDeps(config, { client: "ChatGPT/1.0" }))).toBe(
      `elfa-mcp/${VERSION} (http; client=ChatGPT/1.0)`,
    );
  });

  it("leaves the User-Agent to an operator-set header in any casing", async () => {
    const config = loadConfig({
      ELFA_API_KEY: "k",
      ELFA_EXTRA_HEADERS: JSON.stringify({ "user-agent": "ops/1" }),
    });

    expect(await agentOf(buildDeps(config, { client: "x/1" }))).toBe("ops/1");
  });
});

describe("stdio client identity", () => {
  it("rebuilds the /v1 client with the client's name and version after initialize", async () => {
    const config = loadConfig({ ELFA_API_KEY: "k" });
    const deps = buildDeps(config);
    const before = deps.v1;
    const server = createServer(deps);
    identifyClientOnInitialize(server, deps, config);

    const initialized = new Promise<void>((resolve) => {
      const original = server.server.oninitialized;
      server.server.oninitialized = () => {
        original?.();
        resolve();
      };
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "e2e-client", version: "1.2.3" });
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
    await initialized;

    expect(deps.v1).not.toBe(before);
    expect(await agentOf(deps)).toBe(`elfa-mcp/${VERSION} (stdio; client=e2e-client/1.2.3)`);
    await client.close();
  });
});

describe("http client identity", () => {
  let server: http.Server | undefined;

  afterEach(async () => {
    vi.unstubAllGlobals();
    await new Promise<void>((resolve) => {
      if (!server) return resolve();
      server.close(() => resolve());
    });
    server = undefined;
  });

  async function start(): Promise<{ port: number; logs: string[] }> {
    const probe = http.createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));

    const logs: string[] = [];
    const config = loadConfig({ ELFA_MCP_TRANSPORT: "http", ELFA_MCP_PORT: String(port) });
    const app = createHttpApp(config, {
      log: (line) => logs.push(line),
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(port, "127.0.0.1", resolve));
    return { port, logs };
  }

  function post(
    port: number,
    body: unknown,
    ua: string,
    extra: Record<string, string> = {},
  ): Promise<number> {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify(body);
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path: "/mcp",
          method: "POST",
          headers: {
            host: `127.0.0.1:${port}`,
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "content-length": Buffer.byteLength(data),
            "x-elfa-api-key": "k",
            "user-agent": ua,
            ...extra,
          },
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        },
      );
      req.on("error", reject);
      req.end(data);
    });
  }

  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "claude-ai", version: "0.1.0\n" },
    },
  };

  it("logs the handshake and forwards caller User-Agent on tool calls", async () => {
    const { port, logs } = await start();
    const fetchMock = vi.fn(async () => new Response('{"plan":"free"}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await post(port, initialize, "claude-code/2.0.1")).toBe(200);
    expect(logs.map((line) => JSON.parse(line))).toEqual([
      { event: "initialize", client: { name: "claude-ai", version: "0.1.0" } },
    ]);

    expect(
      await post(
        port,
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "account_usage", arguments: {} },
        },
        "claude-code/2.0.1",
      ),
    ).toBe(200);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe(
      `elfa-mcp/${VERSION} (http; client=claude-code/2.0.1)`,
    );
  });

  it("logs nothing for a batched initialize the transport rejects", async () => {
    const { port, logs } = await start();
    const notification = { jsonrpc: "2.0", method: "notifications/cancelled", params: {} };

    expect(await post(port, [notification, initialize], "claude-code/2.0.1")).toBe(400);
    expect(logs).toEqual([]);
  });

  it("logs nothing for an initialize refused on the Host check", async () => {
    const { port, logs } = await start();

    expect(await post(port, initialize, "claude-code/2.0.1", { host: "evil.example" })).toBe(403);
    expect(logs).toEqual([]);
  });

  it("logs nothing for messages other than initialize", async () => {
    const { port, logs } = await start();

    await post(port, { jsonrpc: "2.0", id: 2, method: "tools/list" }, "claude-code/2.0.1");
    expect(logs).toEqual([]);
  });
});
