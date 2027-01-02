import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Deps } from "../client.js";
import { describeError } from "../errors.js";
import { errorResult, toResult } from "../shape.js";

const ISO_TIMESTAMP_RE = /^[12]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const MAX_FILTER_DEPTH = 8;
const MAX_FILTER_NODES = 64;
const nonBlankString = (maxLength: number) =>
  z.string().regex(/\S/, "Must contain a non-whitespace character").max(maxLength);

export const sourceKindEnum = z.enum([
  "x_account",
  "telegram_chat",
  "news_feed",
  "sec_filer",
]);

export const implicationEnum = z.enum([
  "bullish",
  "bearish",
  "mixed",
  "unclear",
]);

export const alertActionEnum = z.enum([
  "alert",
  "monitor",
  "suppress_noise",
  "suppress_duplicate",
]);

export const assetClassEnum = z.enum([
  "crypto",
  "equity",
  "commodity",
  "fx",
]);

export const uuidArg = z.string().uuid();

export function isoTimestampArg(description: string) {
  return z
    .string()
    .regex(
      ISO_TIMESTAMP_RE,
      "Expected a UTC ISO 8601 timestamp such as 2026-12-26T09:30:00Z",
    )
    .optional()
    .describe(description);
}

export const limitArg = z
  .number()
  .int()
  .min(1)
  .max(100)
  .optional()
  .describe("Records per page, 1 to 100 (default 20).");

export const cursorArg = z
  .string()
  .min(1)
  .optional()
  .describe("Opaque nextCursor from a previous response. Do not parse or build it.");

function checkFilterBounds(node: { and?: unknown[]; or?: unknown[]; not?: unknown }): boolean {
  let count = 0;
  function walk(current: { and?: unknown[]; or?: unknown[]; not?: unknown }, depth: number): boolean {
    if (depth > MAX_FILTER_DEPTH) return false;
    count += 1;
    if (count > MAX_FILTER_NODES) return false;
    const list = current.and ?? current.or;
    if (Array.isArray(list)) {
      for (const child of list) {
        if (!walk(child as { and?: unknown[]; or?: unknown[]; not?: unknown }, depth + 1)) {
          return false;
        }
      }
    }
    if (current.not !== undefined) {
      if (!walk(current.not as { and?: unknown[]; or?: unknown[]; not?: unknown }, depth + 1)) {
        return false;
      }
    }
    return true;
  }
  return walk(node, 1);
}

export const eventFilterMatchSchema = z
  .object({
    entityIds: z
      .array(z.string().uuid())
      .min(1)
      .max(100)
      .optional()
      .describe("Asset UUIDs from resolve_entities. Matches any."),
    conceptIds: z
      .array(z.string().regex(/^Q[1-9]\d{0,15}$/))
      .min(1)
      .max(100)
      .optional()
      .describe("Wikidata QIDs from resolve_entities. Matches any."),
    sources: z
      .array(sourceKindEnum)
      .min(1)
      .max(100)
      .optional()
      .describe("Source kinds. Matches any."),
    query: nonBlankString(500)
      .optional()
      .describe('Full-text and semantic query ("exact phrase", or, -exclude).'),
    topics: z.array(nonBlankString(128)).min(1).max(100).optional(),
    categories: z.array(nonBlankString(128)).min(1).max(100).optional(),
    domains: z
      .array(nonBlankString(128))
      .min(1)
      .max(100)
      .optional()
      .describe('Domain prefixes before the dot, such as "security".'),
    storylineIds: z.array(z.string().uuid()).min(1).max(100).optional(),
    alertActions: z.array(alertActionEnum).min(1).max(100).optional(),
    implication: implicationEnum.optional(),
    minOrigins: z.number().int().min(1).max(1000).optional(),
  })
  .strict()
  .refine(
    (match) => Object.keys(match).length >= 1,
    "match must include at least one condition.",
  );

export type EventFilterNode = {
  and?: EventFilterNode[];
  or?: EventFilterNode[];
  not?: EventFilterNode;
  match?: z.infer<typeof eventFilterMatchSchema>;
};

const eventFilterNodeSchema: z.ZodType<EventFilterNode> = z.lazy(() =>
  z
    .object({
      and: z.array(eventFilterNodeSchema).min(1).max(64).optional(),
      or: z.array(eventFilterNodeSchema).min(1).max(64).optional(),
      not: eventFilterNodeSchema.optional(),
      match: eventFilterMatchSchema.optional(),
    })
    .strict()
    .refine(
      (node) => Object.keys(node).length === 1,
      "Each filter object must contain exactly one of and, or, not, or match.",
    ),
);

export const eventFilterSchema: z.ZodType<EventFilterNode> = eventFilterNodeSchema.refine(
  checkFilterBounds,
  `Filter exceeds limits (max depth ${MAX_FILTER_DEPTH}, max ${MAX_FILTER_NODES} operators).`,
);

export const itemFilterMatchSchema = z
  .object({
    entityIds: z
      .array(z.string().uuid())
      .min(1)
      .max(100)
      .optional()
      .describe("Asset UUIDs from resolve_entities. Matches any."),
    conceptIds: z
      .array(z.string().regex(/^Q[1-9]\d{0,15}$/))
      .min(1)
      .max(100)
      .optional()
      .describe("Wikidata QIDs from resolve_entities. Matches any."),
    sources: z.array(sourceKindEnum).min(1).max(100).optional(),
    query: nonBlankString(500).optional(),
  })
  .strict()
  .refine(
    (match) => Object.keys(match).length >= 1,
    "match must include at least one condition.",
  );

export type ItemFilterNode = {
  and?: ItemFilterNode[];
  or?: ItemFilterNode[];
  not?: ItemFilterNode;
  match?: z.infer<typeof itemFilterMatchSchema>;
};

const itemFilterNodeSchema: z.ZodType<ItemFilterNode> = z.lazy(() =>
  z
    .object({
      and: z.array(itemFilterNodeSchema).min(1).max(64).optional(),
      or: z.array(itemFilterNodeSchema).min(1).max(64).optional(),
      not: itemFilterNodeSchema.optional(),
      match: itemFilterMatchSchema.optional(),
    })
    .strict()
    .refine(
      (node) => Object.keys(node).length === 1,
      "Each filter object must contain exactly one of and, or, not, or match.",
    ),
);

export const itemFilterSchema: z.ZodType<ItemFilterNode> = itemFilterNodeSchema.refine(
  checkFilterBounds,
  `Filter exceeds limits (max depth ${MAX_FILTER_DEPTH}, max ${MAX_FILTER_NODES} operators).`,
);

export function run(
  deps: Deps,
  fn: () => Promise<Record<string, unknown>>,
  options: { preserveSecret?: boolean } = {},
): Promise<CallToolResult> {
  return fn()
    .then((structured) =>
      toResult(
        structured,
        options.preserveSecret ? Number.POSITIVE_INFINITY : deps.maxResponseChars,
      ),
    )
    .catch((error: unknown) => errorResult(describeError(error)));
}

export function fail(message: string): CallToolResult {
  return errorResult(message);
}

export function pickDefined<V>(
  input: Record<string, V>,
): Record<string, Exclude<V, undefined>> {
  const out: Record<string, Exclude<V, undefined>> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) out[key] = value as Exclude<V, undefined>;
  }
  return out;
}
