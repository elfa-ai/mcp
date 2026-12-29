import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { UNTRUSTED_NOTICE } from "../shape.js";
import {
  cursorArg,
  fail,
  isoTimestampArg,
  limitArg,
  pickDefined,
  run,
  uuidArg,
} from "./util.js";

export function registerCalendar(server: McpServer, deps: Deps): void {
  server.registerTool(
    "get_calendar",
    {
      title: "Get calendar",
      description:
        "List scheduled market events (unlocks, earnings, rate decisions) sorted by startsAt ascending with null startsAt last, or fetch one calendar entry by id. Setting from or to excludes entries with null startsAt unless includeUndated is true. Pass nextCursor back as cursor for the next page. Costs credits.",
      inputSchema: {
        id: uuidArg
          .optional()
          .describe("Fetch one calendar entry by UUID. Do not combine with list filters."),
        category: z.string().trim().min(1).max(128).optional(),
        from: isoTimestampArg(
          "Keep entries with startsAt at or after this UTC ISO 8601 time (excludes undated unless includeUndated=true).",
        ),
        to: isoTimestampArg(
          "Keep entries with startsAt before this UTC ISO 8601 time (excludes undated unless includeUndated=true).",
        ),
        includeUndated: z
          .boolean()
          .optional()
          .describe(
            "When from or to is set, also keep entries whose startsAt is null (default false).",
          ),
        limit: limitArg,
        cursor: cursorArg,
      },
      annotations: {
        title: "Get calendar",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      if (args.id !== undefined) {
        const extra = pickDefined({
          category: args.category,
          from: args.from,
          to: args.to,
          includeUndated: args.includeUndated,
          limit: args.limit,
          cursor: args.cursor,
        });
        if (Object.keys(extra).length > 0) {
          return fail(
            `id cannot be combined with list arguments (${Object.keys(extra).join(", ")}).`,
          );
        }
        return run(deps, async () => {
          const response = await deps.v1.get(`/v1/calendar/${args.id}`);
          return { notice: UNTRUSTED_NOTICE, ...response };
        });
      }
      return run(deps, async () => {
        const response = await deps.v1.get(
          "/v1/calendar",
          pickDefined({
            category: args.category,
            from: args.from,
            to: args.to,
            includeUndated: args.includeUndated,
            limit: args.limit,
            cursor: args.cursor,
          }),
        );
        return { notice: UNTRUSTED_NOTICE, ...response };
      });
    },
  );
}
