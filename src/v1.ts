const DEFAULT_BASE_URL = "https://api.elfa.ai";
const RETRY_DELAY_MS = 1000;

export interface V1ClientOptions {
  /** Sent as `x-elfa-api-key`. Set this or `accessToken`. */
  apiKey?: string;
  /** Sent as `Authorization: Bearer`. Set this or `apiKey`. */
  accessToken?: string;
  baseUrl?: string | undefined;
  timeout: number;
  retries: number;
  headers?: Record<string, string> | undefined;
}

export type V1Params = Record<string, string | number | boolean | string[] | undefined>;

export type V1WriteMethod = "POST" | "PATCH" | "DELETE";

export interface V1ErrorBody {
  _tag?: unknown;
  message?: unknown;
  requestId?: unknown;
  issues?: unknown;
  retryAfterSeconds?: unknown;
  creditsRequired?: unknown;
  creditsRemaining?: unknown;
  resource?: unknown;
  id?: unknown;
}

export interface V1Client {
  get(
    path: string,
    params?: V1Params,
    limits?: { timeout?: number; retries?: number },
  ): Promise<Record<string, unknown>>;
  /** Read-only POST (such as `/v1/events` or `/v1/items/search`). */
  query(
    path: string,
    body?: Record<string, unknown>,
    limits?: { timeout?: number; retries?: number },
  ): Promise<Record<string, unknown>>;
  /** State-changing request; never retried automatically. */
  send(
    method: V1WriteMethod,
    path: string,
    body?: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
}

export class V1RedirectError extends Error {}

export class V1ResponseError extends Error {}

export class V1ApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly details?: V1ErrorBody | null,
  ) {
    super(message);
  }
}

export function queryString(params: V1Params): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      if (value.length > 0) search.set(key, value.join(","));
      continue;
    }
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

async function errorFrom(response: Response): Promise<V1ApiError> {
  let message = response.statusText || `HTTP ${response.status}`;
  const body = (await response.json().catch(() => null)) as V1ErrorBody | null;

  if (typeof body?.message === "string" && body.message) {
    message = body.message;
  }
  if (Array.isArray(body?.issues) && body.issues.length > 0) {
    message += ` ${JSON.stringify(body.issues)}`;
  }
  if (
    response.status === 402 &&
    typeof body?.creditsRequired === "number" &&
    typeof body?.creditsRemaining === "number"
  ) {
    message += ` (required ${body.creditsRequired}, remaining ${body.creditsRemaining})`;
  }
  if (response.status === 429) {
    const headerRetryAfter = response.headers.get("retry-after")?.trim();
    const retryAfter =
      typeof body?.retryAfterSeconds === "number"
        ? String(body.retryAfterSeconds)
        : headerRetryAfter && /^\d+$/.test(headerRetryAfter)
          ? headerRetryAfter
          : undefined;
    if (retryAfter) {
      message += `. Retry after ${retryAfter} seconds`;
    }
  }
  const requestId =
    typeof body?.requestId === "string"
      ? body.requestId
      : response.headers.get("x-request-id");
  if (requestId) message += ` (requestId ${requestId})`;

  return new V1ApiError(message, response.status, body);
}

function retryable(error: unknown): boolean {
  if (error instanceof V1RedirectError || error instanceof V1ResponseError) return false;
  return !(error instanceof V1ApiError) || error.statusCode >= 500;
}

function causeOf(error: TypeError): string {
  const cause = error.cause as
    | { message?: unknown; code?: unknown; errors?: Array<{ message?: unknown }> }
    | undefined;
  const candidates = [cause?.message, cause?.code, cause?.errors?.[0]?.message];
  const found = candidates.find((value) => typeof value === "string" && value.length > 0);
  return typeof found === "string" ? found : "network error";
}

export function createV1Client(options: V1ClientOptions): V1Client {
  const base = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");

  async function request(
    url: string,
    timeout: number,
    method: "GET" | V1WriteMethod,
    body: Record<string, unknown> | undefined,
  ): Promise<Record<string, unknown>> {
    const response = await fetch(url, {
      method,
      headers: {
        ...options.headers,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(options.accessToken
          ? { Authorization: `Bearer ${options.accessToken}` }
          : { "x-elfa-api-key": options.apiKey ?? "" }),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) throw await errorFrom(response);
    if (response.status === 204) return { deleted: true };
    const text = await response.text();
    if (!text) return {};
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new V1ResponseError("The Elfa API returned an unexpected non-object JSON payload.");
      }
      return parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof V1ResponseError) throw error;
      throw new V1ResponseError("The Elfa API returned a non-JSON response.");
    }
  }

  function once(
    url: string,
    timeout: number,
    method: "GET" | V1WriteMethod,
    body: Record<string, unknown> | undefined,
    isMutation: boolean,
  ): Promise<Record<string, unknown>> {
    return request(url, timeout, method, body).catch((error: unknown) => {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new Error(
          isMutation
            ? `The Elfa API did not answer within ${timeout} ms, so the request may still have been applied.`
            : `The Elfa API did not answer within ${timeout} ms. Retry, or narrow the request.`,
        );
      }
      if (error instanceof TypeError && error.cause !== undefined) {
        const cause = causeOf(error);
        if (cause === "unexpected redirect") {
          throw new V1RedirectError(
            "The Elfa API answered with a redirect, which is refused so the credential is never forwarded. Check that ELFA_BASE_URL, if set, is the https API origin (default https://api.elfa.ai).",
          );
        }
        throw new Error(`Could not reach the Elfa API: ${cause}.`);
      }
      throw error;
    });
  }

  async function withRetries(
    fn: () => Promise<Record<string, unknown>>,
    retries: number,
  ): Promise<Record<string, unknown>> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await fn();
      } catch (error) {
        if (attempt >= retries || !retryable(error)) throw error;
        await new Promise((done) => setTimeout(done, RETRY_DELAY_MS * 2 ** attempt));
      }
    }
  }

  return {
    get(path, params = {}, limits = {}) {
      const timeout = limits.timeout ?? options.timeout;
      const retries = limits.retries ?? options.retries;
      const url = `${base}${path}${queryString(params)}`;
      return withRetries(() => once(url, timeout, "GET", undefined, false), retries);
    },
    query(path, body = {}, limits = {}) {
      const timeout = limits.timeout ?? options.timeout;
      const retries = limits.retries ?? options.retries;
      const url = `${base}${path}`;
      return withRetries(() => once(url, timeout, "POST", body, false), retries);
    },
    send(method, path, body) {
      return once(`${base}${path}`, options.timeout, method, body, true);
    },
  };
}
