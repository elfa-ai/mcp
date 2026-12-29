import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { UNTRUSTED_NOTICE } from "../shape.js";
import {
  cursorArg,
  isoTimestampArg,
  itemFilterSchema,
  limitArg,
  pickDefined,
  run,
} from "./util.js";

export function registerItems(server: McpServer, deps: Deps): void {
  server.registerTool(
    "search_items",
    {
      title: "Search source items",
      description:
        "Search raw posts, news articles, and SEC filings behind Elfa events, sorted by publishedAt descending. Pass nextCursor back as cursor for the next page. Costs credits.",
      inputSchema: {
        filter: itemFilterSchema.describe(
          "Required composable boolean filter (and, or, not, match over entityIds, conceptIds, sources, query).",
        ),
        from: isoTimestampArg("Keep items with publishedAt at or after this UTC ISO 8601 time."),
        to: isoTimestampArg("Keep items with publishedAt before this UTC ISO 8601 time."),
        limit: limitArg,
        cursor: cursorArg,
      },
      annotations: {
        title: "Search source items",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) =>
      run(deps, async () => {
        const response = await deps.v1.query(
          "/v1/items/search",
          pickDefined({
            filter: args.filter,
            from: args.from,
            to: args.to,
            limit: args.limit,
            cursor: args.cursor,
          }),
        );
        return { notice: UNTRUSTED_NOTICE, ...response };
      }),
  );
}
