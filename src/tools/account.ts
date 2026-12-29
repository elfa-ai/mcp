import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { run } from "./util.js";

export function registerAccount(server: McpServer, deps: Deps): void {
  server.registerTool(
    "account_usage",
    {
      title: "Account usage",
      description:
        "Check plan, billing period, credits used, monthly and prepaid credit balances, auto top-up settings, and spend by endpoint. Free. Also confirms credentials and API reachability.",
      inputSchema: {},
      annotations: {
        title: "Account usage",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => run(deps, () => deps.v1.get("/v1/account/usage")),
  );
}
