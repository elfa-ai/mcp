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

export function registerNarratives(server: McpServer, deps: Deps): void {
  server.registerTool(
    "list_storylines",
    {
      title: "List storylines",
      description:
        "List storylines (chains of related market events) sorted by lastEventAt descending, or fetch one storyline by id. Pass nextCursor back as cursor for the next page. Costs credits.",
      inputSchema: {
        id: uuidArg
          .optional()
          .describe("Fetch one storyline by UUID. Do not combine with list filters."),
        status: z.enum(["open", "dormant"]).optional(),
        arcId: uuidArg.optional().describe("Filter to storylines belonging to this arc UUID."),
        from: isoTimestampArg("Keep storylines with lastEventAt at or after this UTC ISO 8601 time."),
        to: isoTimestampArg("Keep storylines with lastEventAt before this UTC ISO 8601 time."),
        limit: limitArg,
        cursor: cursorArg,
      },
      annotations: {
        title: "List storylines",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      if (args.id !== undefined) {
        const extra = pickDefined({
          status: args.status,
          arcId: args.arcId,
          from: args.from,
          to: args.to,
          limit: args.limit,
          cursor: args.cursor,
        });
        if (Object.keys(extra).length > 0) {
          return fail(
            `id cannot be combined with list arguments (${Object.keys(extra).join(", ")}).`,
          );
        }
        return run(deps, async () => {
          const response = await deps.v1.get(`/v1/storylines/${args.id}`);
          return { notice: UNTRUSTED_NOTICE, ...response };
        });
      }
      return run(deps, async () => {
        const response = await deps.v1.get(
          "/v1/storylines",
          pickDefined({
            status: args.status,
            arcId: args.arcId,
            from: args.from,
            to: args.to,
            limit: args.limit,
            cursor: args.cursor,
          }),
        );
        return { notice: UNTRUSTED_NOTICE, ...response };
      });
    },
  );

  server.registerTool(
    "list_arcs",
    {
      title: "List arcs",
      description:
        "List arcs (long-running themes grouping storylines) sorted by updatedAt descending, or fetch one arc by id. Pass nextCursor back as cursor for the next page. Costs credits.",
      inputSchema: {
        id: uuidArg
          .optional()
          .describe("Fetch one arc by UUID. Do not combine with list filters."),
        status: z.enum(["active", "retired"]).optional(),
        limit: limitArg,
        cursor: cursorArg,
      },
      annotations: {
        title: "List arcs",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      if (args.id !== undefined) {
        const extra = pickDefined({
          status: args.status,
          limit: args.limit,
          cursor: args.cursor,
        });
        if (Object.keys(extra).length > 0) {
          return fail(
            `id cannot be combined with list arguments (${Object.keys(extra).join(", ")}).`,
          );
        }
        return run(deps, async () => {
          const response = await deps.v1.get(`/v1/arcs/${args.id}`);
          return { notice: UNTRUSTED_NOTICE, ...response };
        });
      }
      return run(deps, async () => {
        const response = await deps.v1.get(
          "/v1/arcs",
          pickDefined({
            status: args.status,
            limit: args.limit,
            cursor: args.cursor,
          }),
        );
        return { notice: UNTRUSTED_NOTICE, ...response };
      });
    },
  );
}
