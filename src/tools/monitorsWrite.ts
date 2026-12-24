import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { V3ApiError, V3RedirectError } from "../v3.js";
import { fail, pickDefined, run } from "./util.js";

const READ_FIRST =
  "The change may still have been applied, so wait a minute and read the monitor with monitors method=get before retrying.";

async function unsure(write: () => Promise<Record<string, unknown>>): Promise<Record<string, unknown>> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof V3RedirectError) throw error;
    if (error instanceof V3ApiError) {
      if (error.statusCode < 500) throw error;
      throw new Error(`Elfa API error (${error.statusCode}): ${error.message}. ${READ_FIRST}`);
    }
    throw new Error(`${error instanceof Error ? error.message : String(error)} ${READ_FIRST}`);
  }
}

export function registerMonitorsWrite(server: McpServer, deps: Deps): void {
  server.registerTool(
    "monitors_write",
    {
      title: "Write monitors",
      description:
        "Start, change or stop a monitor. A monitor checks each new Elfa event against a plain-words query, and searches the web for it every hour, then POSTs each match to webhookUrl, signed with Standard Webhooks. Only items that appear after create match: the first web search, about an hour after create, only records a baseline. method=create needs query and an https webhookUrl. It costs 2 credits for each started hour the monitor is live (48 a day, 1,440 for 30 days) and runs until deleted, so before create always show the user the query, the webhook and the cost, and get a yes. Everything else is free. Create returns webhookSecret, which verifies the signatures: give it to the user. A key holds 20 live monitors. method=update changes query, webhookUrl or both, one change at a time; an ended monitor cannot be changed, so create a new one. method=delete stops a live monitor, or clears an ended one from the list.",
      inputSchema: {
        method: z
          .enum(["create", "update", "delete"])
          .describe("create starts one. update changes its query or webhook. delete stops it."),
        id: z.string().optional().describe("Required for update and delete. From monitors method=list."),
        query: z
          .string()
          .min(3)
          .max(500)
          .optional()
          .describe(
            'What should match, in plain words, such as "Binance announces it will delist a token". Matched by meaning, so search syntax and time ranges add nothing.',
          ),
        webhookUrl: z
          .string()
          .url()
          .max(2048)
          .optional()
          .describe("An https URL on a public host that receives each match."),
      },
      outputSchema: {
        method: z.string(),
        data: z.unknown(),
      },
      annotations: {
        title: "Write monitors",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      const { method, id } = args;
      if (method !== "create" && !id) {
        return fail(`method=${method} needs id. Find it with monitors method=list.`);
      }
      if (args.webhookUrl && !args.webhookUrl.toLowerCase().startsWith("https://")) {
        return fail("webhookUrl must be an https URL on a public host.");
      }
      if (method === "create" && (!args.query || !args.webhookUrl)) {
        return fail("method=create needs query and webhookUrl. Ask the user for an https URL that should receive the matches.");
      }
      if (method === "update" && !args.query && !args.webhookUrl) {
        return fail("method=update needs query, webhookUrl or both.");
      }

      return run(deps, async () => {
        if (method === "delete") {
          return { method, data: await deps.v3.send("DELETE", `/v3/monitors/${id}`) };
        }
        const body = pickDefined({ query: args.query, webhookUrl: args.webhookUrl });
        const data = await unsure(() =>
          method === "create"
            ? deps.v3.send("POST", "/v3/monitors", body)
            : deps.v3.send("PATCH", `/v3/monitors/${id}`, body),
        );
        return { method, data };
      });
    },
  );
}
