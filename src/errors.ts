const PORTAL = "https://dev.elfa.ai";
const DOCS = "https://docs.elfa.ai";

interface StatusCarrier {
  statusCode?: number;
  status?: number;
  message?: string;
}

function statusOf(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const candidate = error as StatusCarrier;
  return candidate.statusCode ?? candidate.status;
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string") return error;
  return "Unknown error";
}

export function missingCredential(): string {
  return `No Elfa API key configured. Set ELFA_API_KEY in the MCP server environment, or send x-elfa-api-key or Authorization: Bearer when using the HTTP transport. Get a key at ${PORTAL}.`;
}

export function describeError(error: unknown): string {
  const status = statusOf(error);
  const detail = messageOf(error);

  switch (status) {
    case 400:
      return `Request rejected as invalid: ${detail}. Check the argument values and retry.`;
    case 401:
      return `Authentication or permission failed: ${detail}. Verify ELFA_API_KEY or bearer token, confirm any requested date range is within your plan's history window, and ensure the credential has the webhooks:write scope for webhook mutations.`;
    case 402:
      return `Out of credits: ${detail}. This organization has too few credits for the request, so retrying will not help until it has more. Check account_usage for current balances.`;
    case 403:
      return `Request forbidden: ${detail}. See ${DOCS}.`;
    case 404:
      return `Not found: ${detail}. Confirm the id exists and is visible to this API key before retrying.`;
    case 409:
      return `Limit or conflict reached: ${detail}. Inspect the current state before retrying.`;
    case 429:
      return `Rate limited: ${detail}. Wait for the retry delay before sending more requests.`;
    default:
      break;
  }

  if (status !== undefined && status >= 500) {
    return `Elfa API error (${status}): ${detail}. This is server side, retry shortly.`;
  }

  return detail;
}
