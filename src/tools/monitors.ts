import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { UNTRUSTED_NOTICE, asArray } from "../shape.js";
import { fail, limitArg, run } from "./util.js";

export function registerMonitors(server: McpServer, deps: Deps): void {
  server.registerTool(
    "monitors",
    {
      title: "Read monitors",
      description:
        "Read the user's monitors and what they found. Changes nothing, and costs nothing. A monitor checks each new Elfa event, and searches the web every hour, against a plain-words query, and POSTs each match to a webhook. method=list returns the newest 100, newest first, with no paging: live monitors plus those Elfa ended in the last 30 days. method=get returns one, with webhookSecret. method=matches returns what one has found, newest first, kept for 30 days. status is active or ended. Elfa ends a monitor when the key cannot pay for an hour and sends no webhook when it does, so check status. An ended monitor cannot be changed: create a new one. To start, change or stop one, use monitors_write.",
      inputSchema: {
        method: z.enum(["list", "get", "matches"]).describe("Which read to perform."),
        id: z.string().optional().describe("method=get and matches. The monitor id from method=list."),
        limit: limitArg(100, 20).describe("method=matches. Matches per page, 20 by default, 100 at most."),
        cursor: z
          .string()
          .min(1)
          .optional()
          .describe("method=matches. nextCursor from the previous page. Works only with the monitor that returned it."),
      },
      outputSchema: {
        method: z.string(),
        notice: z.string().optional(),
        data: z.unknown(),
        nextCursor: z.string().nullable(),
      },
      annotations: {
        title: "Read monitors",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      const { method, id } = args;
      if (method !== "list" && !id) {
        return fail(`method=${method} needs id. Find it with method=list.`);
      }

      return run(deps, async () => {
        switch (method) {
          case "get":
            return { method, data: await deps.v3.get(`/v3/monitors/${id}`), nextCursor: null };
          case "matches": {
            const response = await deps.v3.get(`/v3/monitors/${id}/events`, { limit: args.limit, cursor: args.cursor });
            return {
              method,
              notice: UNTRUSTED_NOTICE,
              data: asArray(response.data),
              nextCursor: typeof response.nextCursor === "string" ? response.nextCursor : null,
            };
          }
          default:
            return { method, data: asArray((await deps.v3.get("/v3/monitors")).data), nextCursor: null };
        }
      });
    },
  );
}
