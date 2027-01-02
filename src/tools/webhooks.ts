import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { UNTRUSTED_NOTICE } from "../shape.js";
import { V1ApiError, V1RedirectError } from "../v1.js";
import {
  cursorArg,
  eventFilterSchema,
  fail,
  limitArg,
  pickDefined,
  run,
  uuidArg,
} from "./util.js";

const READ_FIRST =
  "The change may still have been applied, so check current webhooks with action=list before retrying.";
const ROTATE_UNSURE =
  "The rotation may still have been applied, and action=list cannot show whether it succeeded. The API retains only one previous secret: rotating again immediately invalidates the original secret, so be ready to update your webhook receiver before retrying.";
const TEST_UNSURE =
  "The test delivery may still have been sent and billed; check action=deliveries before retrying.";

const HTTPS_URL_RE = /^https:\/\/[^\s/?#@]+(?:[/?#]\S*)?$/u;

async function unsure(
  write: () => Promise<Record<string, unknown>>,
  guidance: string = READ_FIRST,
): Promise<Record<string, unknown>> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof V1RedirectError) throw error;
    if (error instanceof V1ApiError) {
      if (error.statusCode < 500) throw error;
      throw new Error(`Elfa API error (${error.statusCode}): ${error.message}. ${guidance}`);
    }
    throw new Error(`${error instanceof Error ? error.message : String(error)} ${guidance}`);
  }
}

function rejectExtra(
  action: string,
  extra: Record<string, unknown>,
): string | undefined {
  const keys = Object.keys(extra);
  if (keys.length === 0) return undefined;
  return `Unexpected argument(s) for action=${action}: ${keys.join(", ")}.`;
}

export function registerWebhooks(server: McpServer, deps: Deps): void {
  server.registerTool(
    "manage_webhooks",
    {
      title: "Manage webhooks",
      description:
        "List, read, inspect deliveries for, create, update, delete, test, or rotate the signing secret of Elfa webhooks. Webhooks push matching events to an HTTPS URL and cost 1 credit per matched delivery and 1 credit per test; management calls (list, get, deliveries, create, update, delete, rotate_secret) are free. create and rotate_secret return signingSecret once. All actions except list, get, and deliveries require the webhooks:write scope.",
      inputSchema: {
        action: z
          .enum([
            "list",
            "get",
            "deliveries",
            "create",
            "update",
            "delete",
            "test",
            "rotate_secret",
          ])
          .describe(
            "list (limit, cursor); get/delete/test/rotate_secret (id); deliveries (id, deliveryStatus?, limit?, cursor?); create (name, url, filter); update (id and at least one of name, url, filter, status).",
          ),
        id: uuidArg.optional().describe("Webhook UUID. Required for all actions except list and create."),
        name: z.string().trim().min(1).max(128).optional().describe("Webhook display name."),
        url: z
          .string()
          .max(2048)
          .optional()
          .describe("Public HTTPS URL that receives signed event deliveries."),
        filter: eventFilterSchema
          .optional()
          .describe("Composable boolean EventFilter selecting which events are delivered."),
        status: z
          .enum(["active", "paused"])
          .optional()
          .describe("Webhook status (for action=update)."),
        deliveryStatus: z
          .enum(["pending", "delivered", "failed", "dead_letter", "insufficient_credits"])
          .optional()
          .describe("Filter deliveries by status (for action=deliveries)."),
        limit: limitArg,
        cursor: cursorArg,
      },
      annotations: {
        title: "Manage webhooks",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      if (args.url !== undefined && !HTTPS_URL_RE.test(args.url)) {
        return fail("url must be a valid https:// URL without credentials or spaces.");
      }

      switch (args.action) {
        case "list": {
          const problem = rejectExtra(
            "list",
            pickDefined({
              id: args.id,
              name: args.name,
              url: args.url,
              filter: args.filter,
              status: args.status,
              deliveryStatus: args.deliveryStatus,
            }),
          );
          if (problem) return fail(problem);
          return run(deps, () =>
            deps.v1.get("/v1/webhooks", pickDefined({ limit: args.limit, cursor: args.cursor })),
          );
        }

        case "create": {
          const problem = rejectExtra(
            "create",
            pickDefined({
              id: args.id,
              status: args.status,
              deliveryStatus: args.deliveryStatus,
              limit: args.limit,
              cursor: args.cursor,
            }),
          );
          if (problem) return fail(problem);
          if (!args.name || !args.url || !args.filter) {
            return fail("action=create requires name, url, and filter.");
          }
          return run(
            deps,
            async () => {
              const created = await unsure(() =>
                deps.v1.send("POST", "/v1/webhooks", {
                  name: args.name,
                  url: args.url,
                  filter: args.filter,
                }),
              );
              return created.signingSecret !== undefined
                ? { signingSecret: created.signingSecret, ...created }
                : created;
            },
            { preserveSecret: true },
          );
        }

        case "get": {
          if (!args.id) return fail("action=get requires id.");
          const problem = rejectExtra(
            "get",
            pickDefined({
              name: args.name,
              url: args.url,
              filter: args.filter,
              status: args.status,
              deliveryStatus: args.deliveryStatus,
              limit: args.limit,
              cursor: args.cursor,
            }),
          );
          if (problem) return fail(problem);
          return run(deps, () => deps.v1.get(`/v1/webhooks/${args.id}`));
        }

        case "deliveries": {
          if (!args.id) return fail("action=deliveries requires id.");
          const problem = rejectExtra(
            "deliveries",
            pickDefined({
              name: args.name,
              url: args.url,
              filter: args.filter,
              status: args.status,
            }),
          );
          if (problem) return fail(problem);
          return run(deps, async () => {
            const response = await deps.v1.get(
              `/v1/webhooks/${args.id}/deliveries`,
              pickDefined({
                status: args.deliveryStatus,
                limit: args.limit,
                cursor: args.cursor,
              }),
            );
            return { notice: UNTRUSTED_NOTICE, ...response };
          });
        }

        case "update": {
          if (!args.id) return fail("action=update requires id.");
          const problem = rejectExtra(
            "update",
            pickDefined({
              deliveryStatus: args.deliveryStatus,
              limit: args.limit,
              cursor: args.cursor,
            }),
          );
          if (problem) return fail(problem);
          const body = pickDefined({
            name: args.name,
            url: args.url,
            filter: args.filter,
            status: args.status,
          });
          if (Object.keys(body).length === 0) {
            return fail("action=update requires at least one of name, url, filter, or status.");
          }
          return run(deps, () =>
            unsure(() => deps.v1.send("PATCH", `/v1/webhooks/${args.id}`, body)),
          );
        }

        case "delete": {
          if (!args.id) return fail("action=delete requires id.");
          const problem = rejectExtra(
            "delete",
            pickDefined({
              name: args.name,
              url: args.url,
              filter: args.filter,
              status: args.status,
              deliveryStatus: args.deliveryStatus,
              limit: args.limit,
              cursor: args.cursor,
            }),
          );
          if (problem) return fail(problem);
          return run(deps, () => unsure(() => deps.v1.send("DELETE", `/v1/webhooks/${args.id}`), READ_FIRST));
        }

        case "test": {
          if (!args.id) return fail("action=test requires id.");
          const problem = rejectExtra(
            "test",
            pickDefined({
              name: args.name,
              url: args.url,
              filter: args.filter,
              status: args.status,
              deliveryStatus: args.deliveryStatus,
              limit: args.limit,
              cursor: args.cursor,
            }),
          );
          if (problem) return fail(problem);
          return run(deps, () => unsure(() => deps.v1.send("POST", `/v1/webhooks/${args.id}/test`), TEST_UNSURE));
        }

        case "rotate_secret": {
          if (!args.id) return fail("action=rotate_secret requires id.");
          const problem = rejectExtra(
            "rotate_secret",
            pickDefined({
              name: args.name,
              url: args.url,
              filter: args.filter,
              status: args.status,
              deliveryStatus: args.deliveryStatus,
              limit: args.limit,
              cursor: args.cursor,
            }),
          );
          if (problem) return fail(problem);
          return run(
            deps,
            async () => {
              const rotated = await unsure(
                () => deps.v1.send("POST", `/v1/webhooks/${args.id}/rotate-secret`),
                ROTATE_UNSURE,
              );
              return rotated.signingSecret !== undefined
                ? { signingSecret: rotated.signingSecret, ...rotated }
                : rotated;
            },
            { preserveSecret: true },
          );
        }
      }
    },
  );
}
