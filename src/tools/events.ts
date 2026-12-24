import { z } from "zod";
import type { McpServer, RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { UNTRUSTED_NOTICE } from "../shape.js";
import {
  aboutArg,
  cursorArg,
  fail,
  idsArg,
  limitArg,
  page,
  pageOutput,
  resolveAbout,
  run,
  sinceArg,
  v3ToArg,
  windowStart,
  type Resolved,
  unwrapCursor,
  wrapCursor,
} from "./util.js";

const LEVELS = {
  events: { path: "/v3/events", key: "events", ids: "eventIds" },
  storylines: { path: "/v3/events/storylines", key: "storylines", ids: "storylineIds" },
  arcs: { path: "/v3/events/arcs", key: "arcs", ids: "arcIds" },
} as const;

type Level = keyof typeof LEVELS;

export function registerEvents(server: McpServer, deps: Deps): RegisteredTool {
  return server.registerTool(
    "events",
    {
      title: "Events",
      description:
        "The feed of what is happening in crypto and equity markets, built from posts and pages across many sources. level=events (default): each thing that happened, what it names and how prices reacted where measured. level=storylines: one development threaded over days. level=arcs: storylines grouped into a larger movement. Filter by asset with about, or by topic with q. With no time range it reads the last 24 hours. For history, pass since or from, back as far as the plan allows (historyFrom in api_status). To check whether a claim is true, use search. Not returned: post text, a sentiment score or a price.",
      inputSchema: {
        level: z
          .enum(["events", "storylines", "arcs"])
          .default("events")
          .describe("Which feed to read."),
        about: aboutArg,
        q: z
          .string()
          .min(1)
          .max(500)
          .optional()
          .describe(
            'Find events by topic, best match first, such as "stablecoin regulation". Not with assetClass.',
          ),
        since: sinceArg,
        from: z
          .number()
          .int()
          .optional()
          .describe("Start of an exact range, unix seconds, not milliseconds. Overrides since."),
        to: v3ToArg,
        ids: idsArg,
        eventType: z
          .enum(["security", "listing", "regulatory", "macro", "protocol", "company", "marketFlow", "price", "social", "other"])
          .optional()
          .describe("level=events. What kind of development it is."),
        implication: z
          .enum(["bullish", "bearish", "mixed", "unclear"])
          .optional()
          .describe("level=events. Which way it cuts for the assets it names."),
        assetClass: z
          .enum(["crypto", "equity"])
          .optional()
          .describe("level=events or arcs. Keep this market. Not with q."),
        sort: z
          .enum(["latest", "relevant"])
          .optional()
          .describe("level=events. latest (default), or relevant, which ranks the last 24 hours and ignores since."),
        limit: limitArg(30),
        cursor: cursorArg,
      },
      outputSchema: {
        level: z.string(),
        about: z.record(z.unknown()).nullable(),
        notice: z.string(),
        ...pageOutput,
      },
      annotations: {
        title: "Events",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      const level: Level = args.level;

      if (args.q && args.assetClass) {
        return fail("q ranks by relevance and cannot be combined with assetClass. Drop one and retry.");
      }
      if (args.sort === "relevant" && args.from !== undefined) {
        return fail("sort=relevant ranks the last 24 hours and takes no from. Drop one and retry.");
      }

      return run(deps, async () => {
        const about: Resolved | null = args.about ? await resolveAbout(deps, args.about) : null;

        const target = LEVELS[level];
        const carried = unwrapCursor(args.cursor);
        const windowed = level !== "arcs" && args.sort !== "relevant";
        const defaultWindow = windowed && !args.ids && !args.q;
        const picked =
          args.from === undefined && ((windowed && args.since) || defaultWindow)
            ? (carried.from ?? windowStart(args.since ?? "24h"))
            : undefined;
        const from = args.from ?? picked;
        const response = await deps.v3.get(target.path, {
          q: args.q,
          from: level === "arcs" ? undefined : from,
          to: args.to,
          [target.ids]: args.ids,
          entityIds: about ? [about.id] : undefined,
          eventType: args.eventType,
          implication: args.implication,
          assetClass: args.assetClass,
          sort: args.sort,
          limit: args.ids ? undefined : args.limit,
          cursor: carried.cursor,
        });
        const result = page(response, target.key);
        return {
          level,
          about,
          notice: UNTRUSTED_NOTICE,
          ...result,
          nextCursor: wrapCursor(result.nextCursor, picked),
        };
      });
    },
  );
}
