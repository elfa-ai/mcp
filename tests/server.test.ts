import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "../src/server.js";
import type { Deps } from "../src/client.js";

const manifest = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../manifest.json"), "utf8"),
) as { tools: Array<{ name: string }> };

function deps(): Deps {
  return {
    v1: {
      get: async () => ({}),
      query: async () => ({}),
      send: async () => ({}),
    },
    maxResponseChars: 60000,
  };
}

async function connect() {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  const server = createServer(deps());

  await Promise.all([
    client.connect(clientTransport),
    server.connect(serverTransport),
  ]);

  return { client, server };
}

describe("server", () => {
  it("registers exactly the tools listed in the manifest, in its order", async () => {
    const { client, server } = await connect();
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(
      manifest.tools.map((tool) => tool.name),
    );

    await server.close();
  });

  it("gives every tool a description, object input schema, and full annotations", async () => {
    const { client, server } = await connect();
    const { tools } = await client.listTools();

    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.annotations, tool.name).toMatchObject({
        readOnlyHint: expect.any(Boolean),
        destructiveHint: expect.any(Boolean),
        idempotentHint: expect.any(Boolean),
        openWorldHint: expect.any(Boolean),
      });
    }

    await server.close();
  });

  it("titles every tool in its annotations and marks it either read-only or destructive", async () => {
    const { client, server } = await connect();
    const { tools } = await client.listTools();

    for (const tool of tools) {
      expect(tool.annotations?.title, tool.name).toBeTruthy();
      expect(tool.annotations?.title, tool.name).toBe(tool.title);
      const readOnly = tool.annotations?.readOnlyHint === true;
      const destructive = tool.annotations?.destructiveHint === true;
      expect(readOnly !== destructive, tool.name).toBe(true);
    }

    await server.close();
  });

  it("marks only manage_webhooks as not read-only", async () => {
    const { client, server } = await connect();
    const { tools } = await client.listTools();

    const writers = tools
      .filter((tool) => tool.annotations?.readOnlyHint === false)
      .map((tool) => tool.name);

    expect(writers).toEqual(["manage_webhooks"]);

    await server.close();
  });

  it("never accepts Elfa credentials as tool arguments", async () => {
    const { client, server } = await connect();
    const { tools } = await client.listTools();

    const banned = ["apikey", "apiKey", "elfaApiKey", "accessToken", "signingSecret"];

    for (const tool of tools) {
      const properties = Object.keys(
        (tool.inputSchema as { properties?: Record<string, unknown> })
          .properties ?? {},
      );
      for (const property of properties) {
        expect(
          banned.some((entry) => property.toLowerCase() === entry.toLowerCase()),
          `${tool.name}.${property}`,
        ).toBe(false);
      }
    }

    await server.close();
  });
});
