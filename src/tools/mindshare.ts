import { z } from "zod";
import type { McpServer, RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { UNTRUSTED_NOTICE } from "../shape.js";
import {
  cursorArg,
  fail,
  limitArg,
  page,
  pageOutput,
  run,
  unwrapCursor,
  windowStart,
  wrapCursor,
} from "./util.js";

const VIEWS = {
  mindshare: { segment: "mindshare", key: "assets" },
  trending_contracts: { segment: "trending-contracts", key: "contracts" },
} as const;

export function registerMindshare(server: McpServer, deps: Deps): RegisteredTool {
  return server.registerTool(
    "mindshare",
    {
      title: "Mindshare",
      description:
        "What the market is paying attention to. view=mindshare (default) ranks assets by share of attention over a period, with hot on those heating up. view=trending_contracts ranks contract addresses by how many posts pasted them, crypto only; the unnamed ones are often the ones worth watching.",
      inputSchema: {
        view: z
          .enum(["mindshare", "trending_contracts"])
          .default("mindshare")
          .describe("Which ranking to read."),
        market: z
          .enum(["crypto", "equity"])
          .default("crypto")
          .describe("crypto or equity. trending_contracts is crypto only."),
        period: z
          .enum(["1h", "4h", "24h", "7d"])
          .optional()
          .describe(
            "How far back to rank, ending now. view=mindshare defaults to 4h, view=trending_contracts to 24h.",
          ),
        minMentions: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("view=trending_contracts. Leave out addresses pasted fewer times. Default 5."),
        limit: limitArg(200),
        cursor: cursorArg,
      },
      outputSchema: {
        view: z.string(),
        market: z.string(),
        notice: z.string(),
        ...pageOutput,
      },
      annotations: {
        title: "Mindshare",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      if (args.view === "trending_contracts" && args.market !== "crypto") {
        return fail("view=trending_contracts covers crypto only. Retry with market=crypto.");
      }

      const view = VIEWS[args.view];
      const carried = unwrapCursor(args.cursor);
      // Trending contracts read a range, not a period: the server turns the period into one.
      const from =
        args.view === "trending_contracts"
          ? (carried.from ?? windowStart(args.period ?? "24h"))
          : undefined;

      return run(deps, async () => {
        const response = await deps.v3.get(`/v3/market/${args.market}/${view.segment}`, {
          period: args.view === "mindshare" ? args.period : undefined,
          from,
          minMentions: args.minMentions,
          limit: args.limit,
          cursor: carried.cursor,
        });
        const result = page(response, view.key);
        return {
          view: args.view,
          market: args.market,
          notice: UNTRUSTED_NOTICE,
          ...result,
          nextCursor: wrapCursor(result.nextCursor, from),
        };
      });
    },
  );
}
