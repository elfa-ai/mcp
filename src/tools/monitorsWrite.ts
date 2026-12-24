import { z } from "zod";
import type { EqlQuery } from "@elfa-ai/sdk";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { V3ApiError, V3RedirectError } from "../v3.js";
import { kindArg } from "./monitors.js";
import { eqlQueryArg, fail, pickDefined, rejectCredentials, run } from "./util.js";

const READ_FIRST = "The change may still have been applied, so read the monitors with the monitors tool before retrying.";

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
        "Start, change or stop a monitor. Both kinds run unattended and spend credits until stopped, so before method=create always show the user what it watches, where matches go and the cost, and get a yes. kind=described: checks each new Elfa event, and searches the web every hour, against a plain-words query, and POSTs each match to webhookUrl, signed with Standard Webhooks. It costs 2 credits for each started hour it is live (1,440 for a 30-day month); update and delete are free. A key holds 20, and create returns webhookSecret, which verifies the signatures: give it to the user. kind=rule: activates conditions from monitors method=draft_rule, checked with method=check_rule. It costs 5 credits to create, plus the AI checks and per-post or per-day accounts that check_rule listed, and fires its action without asking again. cancel stops a running rule; delete removes a finished one. If create or update times out, it may still have applied: read the monitors before retrying.",
      inputSchema: {
        method: z
          .enum(["create", "update", "delete", "cancel"])
          .describe("create starts one. update changes a described monitor. cancel stops a running rule. delete removes either kind."),
        kind: kindArg,
        id: z.string().optional().describe("Required for update, delete and cancel. From monitors method=list."),
        query: z
          .string()
          .min(3)
          .max(500)
          .optional()
          .describe(
            'kind=described. What should match, in plain words, such as "Binance announces it will delist a token". Matched by meaning, so search syntax and time ranges add nothing.',
          ),
        webhookUrl: z
          .string()
          .url()
          .max(2048)
          .optional()
          .describe("kind=described. An https URL on a public host that receives each match."),
        rule: eqlQueryArg.optional().describe("kind=rule, create. The conditions from monitors method=draft_rule, as a JSON object."),
        title: z.string().max(120).optional().describe("kind=rule. Short title shown when it fires."),
      },
      outputSchema: {
        method: z.string(),
        kind: z.string(),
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
      const { method, kind, id } = args;
      if (method !== "create" && !id) {
        return fail(`method=${method} needs id. Find it with monitors method=list.`);
      }

      if (kind === "rule") {
        if (method === "update") {
          return fail("A rule cannot be changed. Cancel it and create a new one.");
        }
        if (method === "create") {
          if (!args.rule) return fail("kind=rule needs rule. Draft one with monitors method=draft_rule.");
          const credential = rejectCredentials(args.rule);
          if (credential) return credential;
        }
        return run(deps, async () => {
          const data =
            method === "create"
              ? await deps.sdk.auto.createQuery(
                  pickDefined({ query: args.rule as unknown as EqlQuery, title: args.title }) as { query: EqlQuery },
                )
              : method === "cancel"
                ? await deps.sdk.auto.cancelQuery(id as string)
                : await deps.sdk.auto.deleteQuery(id as string);
          return { method, kind, data };
        });
      }

      if (method === "cancel") {
        return fail("A described monitor has no cancel. Use method=delete to stop it.");
      }
      if (args.webhookUrl && !args.webhookUrl.toLowerCase().startsWith("https://")) {
        return fail("webhookUrl must be an https URL on a public host.");
      }
      if (method === "create" && (!args.query || !args.webhookUrl)) {
        return fail("kind=described needs query and webhookUrl. Ask the user for an https URL that should receive the matches.");
      }
      if (method === "update" && !args.query && !args.webhookUrl) {
        return fail("method=update needs query, webhookUrl or both.");
      }

      return run(deps, async () => {
        if (method === "delete") {
          return { method, kind, data: await deps.v3.send("DELETE", `/v3/monitors/${id}`) };
        }
        const body = pickDefined({ query: args.query, webhookUrl: args.webhookUrl });
        const data = await unsure(() =>
          method === "create"
            ? deps.v3.send("POST", "/v3/monitors", body)
            : deps.v3.send("PATCH", `/v3/monitors/${id}`, body),
        );
        return { method, kind, data };
      });
    },
  );
}
