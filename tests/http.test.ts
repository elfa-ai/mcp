import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { createHttpApp } from "../src/http.js";

const INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "0" },
  },
};

let server: http.Server | undefined;

afterEach(async () => {
  vi.unstubAllGlobals();
  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
  });
  server = undefined;
});

async function freePort(): Promise<number> {
  const probe = http.createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

// The server must bind the port it was configured with, because the default
// host allowlist is derived from that port.
async function listen(env: NodeJS.ProcessEnv): Promise<number> {
  const port = await freePort();
  const config = loadConfig({
    ELFA_MCP_TRANSPORT: "http",
    ELFA_API_KEY: "test-key",
    ELFA_MCP_PORT: String(port),
    ...env,
  });
  const app = createHttpApp(config, { log: () => {} });
  server = http.createServer(app);
  await new Promise<void>((resolve) => server!.listen(port, "127.0.0.1", resolve));
  return port;
}

function post(port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(INITIALIZE);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/mcp",
        method: "POST",
        headers: {
          host,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "content-length": Buffer.byteLength(data),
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

describe("dns rebinding protection", () => {
  it("rejects a rebound Host on the documented local run", async () => {
    const port = await listen({});
    expect(await post(port, `attacker.example:${port}`)).toBe(403);
  });

  it("accepts the loopback hosts it binds", async () => {
    const port = await listen({});
    expect(await post(port, `127.0.0.1:${port}`)).not.toBe(403);
    expect(await post(port, `localhost:${port}`)).not.toBe(403);
  });

  it("accepts a public domain only when ELFA_MCP_ALLOWED_HOSTS lists it", async () => {
    const port = await listen({ ELFA_MCP_ALLOWED_HOSTS: "mcp.elfa.ai" });
    expect(await post(port, "mcp.elfa.ai")).not.toBe(403);
    expect(await post(port, `attacker.example:${port}`)).toBe(403);
  });
});

function get(port: number, path: string): Promise<{ status: number; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ hostname: "127.0.0.1", port, path }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            type: String(res.headers["content-type"] ?? ""),
            body,
          }),
        );
      })
      .on("error", reject);
  });
}

describe("openai apps domain challenge", () => {
  it("serves the configured token as bare text", async () => {
    const port = await listen({ ELFA_MCP_OPENAI_APPS_CHALLENGE: " token-123 \n" });
    const res = await get(port, "/.well-known/openai-apps-challenge");
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/^text\/plain/);
    expect(res.body).toBe("token-123");
  });

  it("is absent when no token is configured", async () => {
    const port = await listen({});
    const res = await get(port, "/.well-known/openai-apps-challenge");
    expect(res.status).toBe(404);
  });
});

describe("http auth in apikey mode", () => {
  it("accepts Authorization: Bearer when ELFA_API_KEY is not set", async () => {
    const port = await listen({ ELFA_API_KEY: "" });
    const status = await new Promise<number>((resolve, reject) => {
      const data = JSON.stringify(INITIALIZE);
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
            authorization: "Bearer elfak_bearer_token",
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
    expect(status).toBe(200);
  });

  it("returns 401 when neither env key nor request header is set", async () => {
    const port = await listen({ ELFA_API_KEY: "" });
    expect(await post(port, `127.0.0.1:${port}`)).toBe(401);
  });
  it("forwards Authorization: Bearer upstream and lets x-elfa-api-key win when both are sent", async () => {
    const port = await listen({ ELFA_API_KEY: "" });
    const seen: Record<string, string>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        seen.push((init?.headers ?? {}) as Record<string, string>);
        return new Response(JSON.stringify({ plan: "free" }), { status: 200 });
      }),
    );

    const callTool = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const data = JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "account_usage", arguments: {} },
        });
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
              ...headers,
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

    expect(await callTool({ authorization: "Bearer tok_1" })).toBe(200);
    expect(seen[0]?.Authorization).toBe("Bearer tok_1");
    expect(seen[0]?.["x-elfa-api-key"]).toBeUndefined();

    expect(await callTool({ authorization: "Bearer tok_1", "x-elfa-api-key": "key_wins" })).toBe(200);
    expect(seen[1]?.["x-elfa-api-key"]).toBe("key_wins");
    expect(seen[1]?.Authorization).toBeUndefined();
  });

  it("rejects malformed Authorization headers with 401 instead of falling back to ELFA_API_KEY", async () => {
    const port = await listen({ ELFA_API_KEY: "env-key" });
    const emptyKeyStatus = await new Promise<number>((resolve, reject) => {
      const data = JSON.stringify(INITIALIZE);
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
            "x-elfa-api-key": "   ",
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
    expect(emptyKeyStatus).toBe(401);

    for (const auth of ["Basic dXNlcjpwYXNz", "Bearer two tokens", "Bearer"]) {
      const status = await new Promise<number>((resolve, reject) => {
        const data = JSON.stringify(INITIALIZE);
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
              authorization: auth,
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
      expect(status, auth).toBe(401);
    }
  });
});
