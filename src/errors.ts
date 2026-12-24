const DOCS = "https://docs.elfa.ai";

interface StatusCarrier {
  statusCode?: number;
  status?: number;
  message?: string;
  details?: { code?: unknown } | null;
}

function statusOf(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const candidate = error as StatusCarrier;
  return candidate.statusCode ?? candidate.status;
}

function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as StatusCarrier).details?.code;
  return typeof code === "string" ? code : undefined;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string") return error;
  return "Unknown error";
}

export function missingCredential(): string {
  return `No Elfa API key configured. Set ELFA_API_KEY in the MCP server environment, or send it as an x-elfa-api-key header when using the HTTP transport. Get a key at ${DOCS}.`;
}

export function describeError(error: unknown): string {
  const status = statusOf(error);
  const detail = messageOf(error);

  switch (status) {
    case 400:
      return `Request rejected as invalid: ${detail}. Check the argument values and retry.`;
    case 401:
      return `Authentication failed: ${detail}. Verify ELFA_API_KEY.`;
    case 402:
      return `Out of credits: ${detail}. This key has no credits left for the request, so retrying will not help until it has more.`;
    case 403:
      return `Not permitted on this key: ${detail}. The feature may need to be enabled for the key. See ${DOCS}.`;
    case 404:
      return `Not found: ${detail}. Confirm the id or username exists before retrying.`;
    case 409:
      if (codeOf(error) === "ERR_PLAN_LIMIT_EXCEEDED") {
        return `Plan limit reached: ${detail}. The key already has 20 live monitors or its limit of live alerts. Delete a monitor first; retrying will not help.`;
      }
      if (codeOf(error) === "ERR_CONFLICT") {
        return `Conflict: ${detail}. Either an earlier change to this monitor is still being applied, so wait a minute and send it again, or the monitor has ended and cannot be changed, so create a new one. monitors method=get shows its status.`;
      }
      return `Conflicting state: ${detail}. Re-read the current state and retry with values that match it.`;
    case 422:
      return `Validation failed: ${detail}. Fix the reported fields and retry.`;
    case 410:
      return `No longer available: ${detail}. The resource has finished its lifecycle, re-read the current state instead of retrying.`;
    case 429:
      if (codeOf(error) === "ERR_RATE_LIMITED") {
        return `Out of credits: ${detail}. This key's plan credits, maximum overage or spend cap are used up, so retrying will not help until it has more.`;
      }
      return `Rate limited: ${detail}. Wait for any reset time named above, then retry with fewer, wider requests.`;
    default:
      break;
  }

  if (status !== undefined && status >= 500) {
    return `Elfa API error (${status}): ${detail}. This is server side, retry shortly.`;
  }

  return detail;
}
