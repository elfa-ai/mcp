import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ServerConfig } from "./config.js";
import { missingCredential } from "./errors.js";
import { userAgent, withUserAgent } from "./userAgent.js";
import { createV1Client, type V1Client } from "./v1.js";

export interface Credentials {
  apiKey: string | undefined;
  /** Bearer token (OAuth access token or API key); wins over apiKey when set. */
  accessToken?: string | undefined;
}

export interface DepsOverrides extends Partial<Credentials> {
  client?: string | undefined;
}

export interface Deps {
  v1: V1Client;
  maxResponseChars: number;
}

export class CredentialError extends Error {}

export function buildDeps(
  config: ServerConfig,
  overrides: DepsOverrides = {},
): Deps {
  const accessToken = overrides.accessToken;
  const apiKey = accessToken ? undefined : (overrides.apiKey ?? config.apiKey);

  if (!accessToken && !apiKey) {
    throw new CredentialError(missingCredential());
  }

  const headers = withUserAgent(
    config.extraHeaders,
    userAgent(config.transport, overrides.client),
  );

  const v1 = createV1Client({
    ...(accessToken ? { accessToken } : { apiKey: apiKey! }),
    baseUrl: config.baseUrl,
    timeout: config.timeout,
    retries: config.retries,
    headers,
  });

  return {
    v1,
    maxResponseChars: config.maxResponseChars,
  };
}

export function identifyClientOnInitialize(
  server: McpServer,
  deps: Deps,
  config: ServerConfig,
): void {
  server.server.oninitialized = () => {
    const info = server.server.getClientVersion();
    if (!info) return;
    const next = buildDeps(config, {
      client: `${info.name}/${info.version}`,
    });
    deps.v1 = next.v1;
  };
}
