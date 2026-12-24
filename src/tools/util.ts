import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Deps } from "../client.js";
import { describeError } from "../errors.js";
import { asArray, errorResult, toResult } from "../shape.js";

export const eqlQueryArg = z
  .record(z.unknown())
  .describe(
    "EQL query as a JSON object, not a string, with conditions, actions and expiresIn. monitors method=draft_rule drafts one inside its response text. Actions are notify or webhook: a query carrying a credential, such as a telegram_bot botToken or a webhook signingSecret, is refused.",
  );

export const v3ToArg = z
  .number()
  .int()
  .optional()
  .describe("End of the range, unix seconds. Defaults to now.");

export const idsArg = z
  .array(z.string())
  .min(1)
  .max(30)
  .optional()
  .describe("Fetch up to 30 you already hold, by id. No from needed.");

export const cursorArg = z
  .string()
  .optional()
  .describe("nextCursor from the previous reply. Change any argument but limit and it fails; start again without it.");

export function limitArg(max: number) {
  return z
    .number()
    .int()
    .min(1)
    .max(max)
    .default(10)
    .describe(
      `Items per page, up to ${max}. Keep it small and page with cursor rather than asking for everything at once.`,
    );
}

export const pageOutput = {
  items: z.array(z.record(z.unknown())),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  servedFrom: z.number().nullable(),
};

export function page(
  response: Record<string, unknown>,
  key: string,
): z.infer<z.ZodObject<typeof pageOutput>> {
  return {
    items: asArray<Record<string, unknown>>(response[key]),
    nextCursor: typeof response.nextCursor === "string" ? response.nextCursor : null,
    hasMore: response.hasMore === true,
    servedFrom: typeof response.servedFrom === "number" ? response.servedFrom : null,
  };
}

const CREDENTIAL_FIELDS = new Set(["bottoken", "signingsecret"]);

function credentialField(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = credentialField(item);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  for (const [key, entry] of Object.entries(value)) {
    if (CREDENTIAL_FIELDS.has(key.toLowerCase())) return key;
    const found = credentialField(entry);
    if (found) return found;
  }
  return undefined;
}

export function rejectCredentials(query: unknown): CallToolResult | undefined {
  const field = credentialField(query);
  if (!field) return undefined;
  return errorResult(
    `The query carries a credential in ${field}. This server never accepts credentials as tool arguments, so telegram_bot actions and webhook signing secrets cannot be set here. Use a notify action, or a webhook without signingSecret, and set those up through the Elfa API directly.`,
  );
}

export function run(
  deps: Deps,
  fn: () => Promise<Record<string, unknown>>,
): Promise<CallToolResult> {
  return fn()
    .then((structured) => toResult(structured, deps.maxResponseChars))
    .catch((error: unknown) => errorResult(describeError(error)));
}

export function fail(message: string): CallToolResult {
  return errorResult(message);
}

export function pickDefined<T extends Record<string, unknown>>(
  input: T,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export const aboutArg = z
  .string()
  .min(1)
  .max(128)
  .optional()
  .describe(
    'The asset, project or person to filter on, as you hold it: a ticker, $cashtag, name, @handle or contract address, such as "ETH", "$SOL" or "Solana". The server resolves it to an id, which costs 1 credit, and returns what it matched as about.',
  );

const WINDOW_SECONDS = { "1h": 3_600, "4h": 14_400, "24h": 86_400, "7d": 604_800, "30d": 2_592_000 } as const;

type Window = keyof typeof WINDOW_SECONDS;

export const sinceArg = z
  .enum(["1h", "24h", "7d", "30d"])
  .optional()
  .describe("How far back to read, ending now. Use this, or from and to for an exact range.");

/** Unix seconds `window` before `nowSeconds`. */
export function windowStart(window: Window, nowSeconds: number = Math.floor(Date.now() / 1000)): number {
  return nowSeconds - WINDOW_SECONDS[window];
}

export interface Resolved {
  id: string;
  name: string | null;
  symbol: string | null;
  entityType: string | null;
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/**
 * The first entity matching `about`, for tools that filter by entity id. The
 * match is exact and a ticker is not unique, so the caller returns what was
 * matched for the agent to check.
 */
export async function resolveAbout(
  deps: Deps,
  about: string,
  entityType?: string[],
): Promise<Resolved> {
  const response = await deps.v3.get("/v3/entities", { q: about, entityType, limit: 1 });
  const [first] = asArray<Record<string, unknown>>(response.entities);
  const id = text(first?.id);
  if (!id) {
    throw new Error(
      `Nothing matches "${about}". The match is exact: try the ticker, the full name or a contract address.`,
    );
  }
  return { id, name: text(first?.name), symbol: text(first?.symbol), entityType: text(first?.entityType) };
}

const CURSOR_PREFIX = "w.";

/**
 * A page cursor works only with the arguments it was issued for. When the
 * server picked `from` itself (a since window or the default one), the cursor
 * carries that `from`, so the next page asks for exactly the same range.
 */
export function wrapCursor(cursor: string | null, from: number | undefined): string | null {
  if (cursor === null || from === undefined) return cursor;
  return CURSOR_PREFIX + Buffer.from(JSON.stringify({ c: cursor, f: from })).toString("base64url");
}

export function unwrapCursor(cursor: string | undefined): { cursor?: string; from?: number } {
  if (!cursor?.startsWith(CURSOR_PREFIX)) return { cursor };
  try {
    const parsed = JSON.parse(Buffer.from(cursor.slice(CURSOR_PREFIX.length), "base64url").toString()) as {
      c?: unknown;
      f?: unknown;
    };
    if (typeof parsed.c === "string" && typeof parsed.f === "number") return { cursor: parsed.c, from: parsed.f };
  } catch {
    // not one of ours: pass it through as is
  }
  return { cursor };
}
