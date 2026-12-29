import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { UNTRUSTED_NOTICE } from "../shape.js";
import { assetClassEnum, cursorArg, fail, limitArg, pickDefined, run } from "./util.js";

export function registerEntities(server: McpServer, deps: Deps): void {
  server.registerTool(
    "resolve_entities",
    {
      title: "Resolve entities",
      description:
        "Look up tradable assets and Wikidata concepts by symbol, name, alias, or contract address (q), or fetch exact records by id (ids). With q, exact matches come first, then prefix matches, then near spellings, so check the returned name before using an id. Asset ids go in filter.match.entityIds and concept QIDs go in filter.match.conceptIds. Pass nextCursor back as cursor for the next page. Costs credits.",
      inputSchema: {
        q: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .optional()
          .describe("Symbol, name, alias, or contract address. Cannot be combined with ids."),
        ids: z
          .union([
            z.string().trim().min(1),
            z.array(z.string().trim().min(1)).min(1).max(100),
          ])
          .optional()
          .describe("1 to 100 asset UUIDs or Wikidata QIDs (array or comma-separated string). Cannot be combined with q."),
        kind: z
          .enum(["asset", "concept"])
          .optional()
          .describe("Restrict results to assets or concepts."),
        limit: limitArg,
        cursor: cursorArg,
      },
      annotations: {
        title: "Resolve entities",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      if (args.q !== undefined && args.ids !== undefined) {
        return fail("q and ids cannot be combined; pass one or the other.");
      }
      let idsParam: string | undefined;
      if (args.ids !== undefined) {
        const list = Array.isArray(args.ids)
          ? args.ids
          : args.ids
              .split(",")
              .map((entry) => entry.trim())
              .filter(Boolean);
        if (list.length === 0 || list.length > 100) {
          return fail("ids must contain between 1 and 100 entity ids.");
        }
        idsParam = list.join(",");
      }
      return run(deps, async () => {
        const response = await deps.v1.get(
          "/v1/entities",
          pickDefined({
            q: args.q,
            ids: idsParam,
            kind: args.kind,
            limit: args.limit,
            cursor: args.cursor,
          }),
        );
        return { notice: UNTRUSTED_NOTICE, ...response };
      });
    },
  );

  server.registerTool(
    "trending_entities",
    {
      title: "Trending entities",
      description:
        "List tradable assets ranked by share of weighted mentions in a window (1h, 4h, or 24h), optionally filtered by assetClass. Pass nextCursor back as cursor for the next page. Costs credits.",
      inputSchema: {
        window: z
          .enum(["1h", "4h", "24h"])
          .describe("Mention window to rank over."),
        assetClass: assetClassEnum
          .optional()
          .describe("Restrict to crypto, equity, commodity, or fx."),
        limit: limitArg,
        cursor: cursorArg,
      },
      annotations: {
        title: "Trending entities",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) =>
      run(deps, async () => {
        const response = await deps.v1.get(
          "/v1/entities/trending",
          pickDefined({
            window: args.window,
            assetClass: args.assetClass,
            limit: args.limit,
            cursor: args.cursor,
          }),
        );
        return { notice: UNTRUSTED_NOTICE, ...response };
      }),
  );
}
