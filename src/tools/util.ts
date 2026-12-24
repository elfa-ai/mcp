import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Deps } from "../client.js";
import { describeError } from "../errors.js";
import { asArray, errorResult, toResult } from "../shape.js";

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

export function limitArg(max: number, fallback = 10) {
  return z
    .number()
    .int()
    .min(1)
    .max(max)
    .default(fallback)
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

/** The entity an `about` value resolved to, kept with the text it came from. */
export interface CarriedAbout {
  q: string;
  r: Resolved;
}

export interface Carried {
  cursor?: string;
  from?: number;
  about?: CarriedAbout;
}

/**
 * A page cursor works only with the arguments it was issued for. When the
 * server picked `from` itself (a since window or the default one), the cursor
 * carries that `from`, so the next page asks for exactly the same range. It
 * also carries what `about` resolved to, so later pages skip the paid lookup.
 */
export function wrapCursor(cursor: string | null, from: number | undefined, about?: CarriedAbout): string | null {
  if (cursor === null || (from === undefined && about === undefined)) return cursor;
  return CURSOR_PREFIX + Buffer.from(JSON.stringify({ c: cursor, f: from, a: about })).toString("base64url");
}

const isResolved = (value: unknown): value is Resolved =>
  typeof value === "object" && value !== null && typeof (value as Resolved).id === "string";

export function unwrapCursor(cursor: string | undefined): Carried {
  if (!cursor?.startsWith(CURSOR_PREFIX)) return { cursor };
  try {
    const parsed = JSON.parse(Buffer.from(cursor.slice(CURSOR_PREFIX.length), "base64url").toString()) as {
      c?: unknown;
      f?: unknown;
      a?: { q?: unknown; r?: unknown };
    };
    if (typeof parsed.c === "string") {
      const carried: Carried = { cursor: parsed.c };
      if (typeof parsed.f === "number") carried.from = parsed.f;
      if (typeof parsed.a?.q === "string" && isResolved(parsed.a.r)) carried.about = { q: parsed.a.q, r: parsed.a.r };
      if (carried.from !== undefined || carried.about) return carried;
    }
  } catch {
    // not one of ours: pass it through as is
  }
  return { cursor };
}

/** Resolves `about`, reusing what the cursor carried when it was issued for the same text. */
export async function aboutFor(deps: Deps, about: string | undefined, carried: Carried): Promise<CarriedAbout | null> {
  if (!about) return null;
  if (carried.about?.q === about) return carried.about;
  return { q: about, r: await resolveAbout(deps, about) };
}
