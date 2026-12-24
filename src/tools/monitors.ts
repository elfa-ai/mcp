import { z } from "zod";
import type { EqlQuery } from "@elfa-ai/sdk";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Deps } from "../client.js";
import { describeError } from "../errors.js";
import { UNTRUSTED_NOTICE, asArray } from "../shape.js";
import { eqlQueryArg, fail, limitArg, pickDefined, rejectCredentials, run } from "./util.js";

const ACTIVE = new Set(["active", "pending", "running", "armed"]);

export const kindArg = z
  .enum(["described", "rule"])
  .describe(
    "described: a monitor that watches for something said in plain words and posts each match to a webhook, until deleted. rule: an alert on exact conditions, such as a price, an indicator or a named account, for up to 30 days.",
  );

export function registerMonitors(server: McpServer, deps: Deps): void {
  server.registerTool(
    "monitors",
    {
      title: "Read monitors",
      description:
        "Read the user's monitors and plan new ones. Changes nothing. method=list returns both kinds, described monitors and rule alerts, unless kind narrows it. method=get returns one, with webhookSecret on a described monitor and pollAfterSeconds on a running rule. method=matches returns what one has found, newest first: a described monitor keeps 30 days of matched events, a rule lists the times it fired. method=draft_rule turns a plain-words request into rule conditions (1 credit plus AI usage). method=check_rule checks rule conditions and returns what they would cost to run (free). To start, change or stop one, use monitors_write.",
      inputSchema: {
        method: z
          .enum(["list", "get", "matches", "draft_rule", "check_rule"])
          .describe("Which read to perform."),
        kind: kindArg.optional().describe("method=get and matches, required. method=list, optional."),
        id: z.string().optional().describe("method=get and matches. The monitor or rule id from method=list."),
        message: z
          .string()
          .min(1)
          .optional()
          .describe(
            'method=draft_rule. What to watch and what should happen, such as "tell me when BTC funding on Binance goes negative".',
          ),
        sessionId: z.string().optional().describe("method=draft_rule. Refine the draft from an earlier reply."),
        rule: eqlQueryArg.optional().describe("method=check_rule. The conditions from draft_rule, as a JSON object."),
        limit: limitArg(50),
        cursor: z
          .string()
          .min(1)
          .optional()
          .describe("method=matches on a described monitor. nextCursor from the previous page."),
      },
      outputSchema: {
        method: z.string(),
        notice: z.string().optional(),
        data: z.unknown(),
        nextCursor: z.string().nullable(),
        pollAfterSeconds: z.number().nullable(),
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
      const { method, kind, id } = args;
      if ((method === "get" || method === "matches") && (!kind || !id)) {
        return fail(`method=${method} needs kind and id. Find both with method=list.`);
      }
      if (method === "draft_rule" && !args.message) {
        return fail("method=draft_rule needs message, what to watch in plain words.");
      }
      if (method === "check_rule") {
        if (!args.rule) return fail("method=check_rule needs rule. Draft one with method=draft_rule.");
        const credential = rejectCredentials(args.rule);
        if (credential) return credential;
      }

      const done = (data: unknown, extra: { notice?: string; nextCursor?: string | null; pollAfterSeconds?: number | null } = {}) => ({
        method,
        ...(extra.notice ? { notice: extra.notice } : {}),
        data,
        nextCursor: extra.nextCursor ?? null,
        pollAfterSeconds: extra.pollAfterSeconds ?? null,
      });

      return run(deps, async () => {
        switch (method) {
          case "get": {
            if (kind === "described") return done(await deps.v3.get(`/v3/monitors/${id}`));
            const rule = await deps.sdk.auto.getQuery(id as string);
            return done(rule, { pollAfterSeconds: ACTIVE.has(String(rule.status)) ? 30 : null });
          }
          case "matches": {
            if (kind === "described") {
              const response = await deps.v3.get(`/v3/monitors/${id}/events`, {
                limit: args.limit,
                cursor: args.cursor,
              });
              return done(asArray(response.data), {
                notice: UNTRUSTED_NOTICE,
                nextCursor: typeof response.nextCursor === "string" ? response.nextCursor : null,
              });
            }
            return done(await deps.sdk.auto.listExecutions({ queryId: id, limit: args.limit }), {
              notice: UNTRUSTED_NOTICE,
            });
          }
          case "draft_rule": {
            const response = await deps.sdk.auto.chat(
              pickDefined({ message: args.message, speed: "fast", sessionId: args.sessionId }) as { message: string },
            );
            return done({
              sessionId: response.sessionId ?? null,
              draft: response.response ?? null,
              title: response.title ?? null,
            });
          }
          case "check_rule": {
            const response = await deps.sdk.auto.validateQuery({ query: args.rule as unknown as EqlQuery });
            return done({
              valid: response.valid === true,
              errors: asArray(response.errors),
              warnings: asArray(response.warnings),
              estimatedCredits: response.estimatedCredits ?? null,
              tweetAccounts: asArray((response as { tweetAccounts?: unknown }).tweetAccounts),
              followAccounts: asArray((response as { followAccounts?: unknown }).followAccounts),
            });
          }
          default: {
            const [described, rules] = await Promise.allSettled([
              kind === "rule" ? undefined : deps.v3.get("/v3/monitors").then((r) => asArray(r.data)),
              kind === "described" ? undefined : deps.sdk.auto.listQueries({ limit: args.limit }),
            ]);
            if (described.status === "rejected" && rules.status === "rejected") throw described.reason;
            const read = (result: PromiseSettledResult<unknown>) =>
              result.status === "fulfilled" ? result.value : { unavailable: describeError(result.reason) };
            return done(pickDefined({ described: read(described), rules: read(rules) }));
          }
        }
      });
    },
  );
}
