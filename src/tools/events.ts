import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { UNTRUSTED_NOTICE } from "../shape.js";
import {
  cursorArg,
  eventFilterSchema,
  isoTimestampArg,
  limitArg,
  pickDefined,
  run,
  uuidArg,
} from "./util.js";

export function registerEvents(server: McpServer, deps: Deps): void {
  server.registerTool(
    "search_events",
    {
      title: "Search events",
      description:
        "Search deduplicated market events with cited sources, newest first (sorted by firstSeenAt descending). q matches words and meaning; filter narrows by entityIds, conceptIds, sources, topics, categories, domains, storylineIds, alertActions, implication, and minOrigins. Pass nextCursor back as cursor for the next page. Costs credits.",
      inputSchema: {
        q: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .optional()
          .describe("Short for a filter on match.query. Combined with filter when both are given."),
        filter: eventFilterSchema
          .optional()
          .describe("Composable boolean filter (and, or, not, match; max depth 8, max 64 operators)."),
        from: isoTimestampArg("Keep events with firstSeenAt at or after this UTC ISO 8601 time."),
        to: isoTimestampArg("Keep events with firstSeenAt before this UTC ISO 8601 time."),
        limit: limitArg,
        cursor: cursorArg,
      },
      annotations: {
        title: "Search events",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) =>
      run(deps, async () => {
        const body = pickDefined({
          q: args.q,
          filter: args.filter,
          from: args.from,
          to: args.to,
          limit: args.limit,
          cursor: args.cursor,
        });
        const response = await deps.v1.query("/v1/events", body);
        return { notice: UNTRUSTED_NOTICE, ...response };
      }),
  );

  server.registerTool(
    "get_event",
    {
      title: "Get event",
      description: "Fetch one deduplicated market event by UUID. Costs credits.",
      inputSchema: {
        id: uuidArg.describe("Event UUID."),
      },
      annotations: {
        title: "Get event",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) =>
      run(deps, async () => {
        const response = await deps.v1.get(`/v1/events/${id}`);
        return { notice: UNTRUSTED_NOTICE, ...response };
      }),
  );

  server.registerTool(
    "poll_events_feed",
    {
      title: "Poll events feed",
      description:
        "Poll for new matching market events oldest first after sinceCursor. Without sinceCursor, returns an empty page and a starting nextCursor. Always pass nextCursor back as sinceCursor on the next poll. Costs 1 credit when events are returned; an empty page is free.",
      inputSchema: {
        filter: eventFilterSchema
          .optional()
          .describe("Composable boolean EventFilter. Omit for every event."),
        limit: limitArg,
        sinceCursor: z
          .string()
          .min(1)
          .optional()
          .describe("Opaque feed position from a previous nextCursor or SSE event id."),
      },
      annotations: {
        title: "Poll events feed",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) =>
      run(deps, async () => {
        const response = await deps.v1.get(
          "/v1/events/feed",
          pickDefined({
            filter: args.filter ? JSON.stringify(args.filter) : undefined,
            limit: args.limit,
            sinceCursor: args.sinceCursor,
          }),
        );
        return { notice: UNTRUSTED_NOTICE, ...response };
      }),
  );
}
