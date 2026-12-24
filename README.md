# Elfa MCP

Model Context Protocol server for [Elfa](https://docs.elfa.ai). Get events, answers, verdicts and alerts from social and web data.

Elfa indexes social media and web pages, and turns them into high-intent events and entities. Your agent can query them, ask about them, or get an alert when they happen.

Seven tools: `search` checks whether something is true, `events` is the feed of what happened, `monitors` and `monitors_write` watch for something and report each match, and `mindshare`, `calendar` and `api_status` cover attention, scheduled dates and your plan. They are built on [Data](https://docs.elfa.ai/enrich/overview), [Verify](https://docs.elfa.ai/verify/overview), [Monitors](https://docs.elfa.ai/monitors/overview) and [Auto](https://docs.elfa.ai/auto/overview). Works with any MCP client, either signed in to the hosted server or running locally with an API key.

## Install

**Hosted, sign in with Elfa**

Add `https://mcp.elfa.ai/mcp` as a remote MCP server in your client and approve it in your browser with your [dev.elfa.ai](https://dev.elfa.ai) account. No key to copy, nothing to install. If your client cannot sign in, run the server locally instead. Setup steps are in the [MCP guide](https://docs.elfa.ai/integrations/mcp).

**Local, API key**

Get an API key at [dev.elfa.ai](https://dev.elfa.ai). No install step — `npx` fetches the server on demand.

**One click**

[![Add to Cursor](https://img.shields.io/badge/Add%20to-Cursor-000000?style=flat-square)](cursor://anysphere.cursor-deeplink/mcp/install?name=elfa&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBlbGZhLWFpL21jcCJdLCJlbnYiOnsiRUxGQV9BUElfS0VZIjoiJHtpbnB1dDplbGZhQXBpS2V5fSJ9fQ==)
[![Add to VS Code](https://img.shields.io/badge/Add%20to-VS%20Code-0098FF?style=flat-square)](https://vscode.dev/redirect/mcp/install?name=elfa&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40elfa-ai%2Fmcp%22%5D%2C%22env%22%3A%7B%22ELFA_API_KEY%22%3A%22%24%7Binput%3AelfaApiKey%7D%22%7D%7D)

**Claude Desktop**

Download `elfa-mcp-<version>.mcpb` from the [latest release](https://github.com/elfa-ai/mcp/releases/latest) and open it. Claude Desktop installs it, prompts for your API key, and keeps it updated. Nothing else to configure.

**Claude Code**

```bash
claude mcp add elfa --env ELFA_API_KEY=your-key -- npx -y @elfa-ai/mcp
```

**Cursor, VS Code, Claude Desktop, and other clients**

```json
{
  "mcpServers": {
    "elfa": {
      "command": "npx",
      "args": ["-y", "@elfa-ai/mcp"],
      "env": {
        "ELFA_API_KEY": "your-key"
      }
    }
  }
}
```

VS Code uses `"servers"` instead of `"mcpServers"`. Everything else is the same.

Ask *"Use Elfa's api_status tool and tell me my plan, my remaining requests and historyFrom."* to confirm it works. The tool is free.

## Configuration

| Variable | Required | Purpose |
| --- | --- | --- |
| `ELFA_API_KEY` | yes | Authenticates every request |
| `ELFA_TIMEOUT` | no | Request timeout in ms, default `120000` |
| `ELFA_RETRIES` | no | Retries on failure, default `0` |
| `ELFA_MCP_MAX_RESPONSE_CHARS` | no | Response size ceiling, default `60000` |
| `ELFA_EXTRA_HEADERS` | no | JSON object of extra headers to send upstream, for proxies and non-production environments |

Upstream requests identify themselves as `User-Agent: elfa-mcp/<version> (<transport>; client=<app>)`. On stdio, `<app>` is the MCP client's name and version from the handshake; over HTTP, it is the connecting client's own `User-Agent` header. Set `User-Agent` in `ELFA_EXTRA_HEADERS` to send your own instead.

Retries are off on purpose. Most calls cost credits per attempt, and `monitors` `method=draft_rule` is AI-backed, so a silent retry would bill you again for a call you never saw. `ELFA_RETRIES` applies to the whole server, and each retry is charged. `search` and `monitors_write` are never retried, whatever `ELFA_RETRIES` says.

## Tools

<!-- tools:start -->

7 tools, plus 1 listed only for some plans. Every documented `/v2` and `/v3` operation maps to a tool or is listed below.

| Tool | Mode | Cost | What it does |
| --- | --- | --- | --- |
| `search` | read | 1 per call, whatever the verdict | Search recent X posts, public Telegram channels and web pages to check whether something is true. Returns a verdict, its probabilities and links to the evidence. |
| `events` | read | 1, plus 1 per event or 2 per storyline or arc. Resolving about adds 1 | The feed of what is happening in crypto and equity markets: events, storylines and arcs. Filter by asset with about ("ETH") or by topic with q. Reads the last 24 hours, or history back as far as the plan allows. |
| `monitors` | read | Free, except 1 for listing rules or reading a rule's matches, and 1 plus AI usage for draft_rule | List the user's monitors, both described monitors and rule alerts, read one and what it has found, and draft and price a new rule. Changes nothing. |
| `monitors_write` | write | Described: 2 per started hour while live. Rule: 5 plus AI usage to create. Changing and stopping are free | Start, change or stop a monitor: a described monitor that matches a plain-words query and posts to a webhook, or a rule alert on exact conditions. |
| `mindshare` | read | 5 (trending contracts plus 5 over a 24 hour range), doubled for limit over 50 | What the market is paying attention to: assets ranked by share of attention, or contract addresses ranked by how many posts pasted them. |
| `calendar` | read | 1, plus 1 per entry. Resolving about adds 1 | What is scheduled across crypto, equities and macro: launches, unlocks, votes, listings, earnings, data releases and rate decisions, soonest first. |
| `api_status` | read | Free | Check the plan, credit usage and remaining requests, and historyFrom, how far back events read. Also confirms the API is reachable. |
| `enterprise_docs` | read | Free | Listed only for an enterprise key. Docs for the enterprise endpoints this key can call, which the public docs do not list. |

Not exposed as tools:

- `chat-stream-v2` — A tool call returns one result, so streaming adds nothing.
- `auto-stream-queries-v2` — Long lived streams have no tool equivalent. Poll with monitors method=get.
- `auto-stream-query-v2` — Long lived streams have no tool equivalent. Poll with monitors method=get.
- `getAccountSmartStats-v2` — Deprecated and not maintained, so no tool wraps it.
- `chat-v2` — Explain is outside the core menu. Call it through the API or an SDK.
- `prediction-markets-list-v3` — Outside the core menu. Call it through the API or an SDK.
- `call-book-crypto-v3` — Outside the core menu. Call it through the API or an SDK.
- `call-book-equity-v3` — Outside the core menu. Call it through the API or an SDK.
- `top-accounts-v3` — Outside the core menu. Call it through the API or an SDK.
- `calls-list-v3` — Trading calls are outside the core menu. Call them through the API or an SDK.
- `call-episodes-list-v3` — Trading calls are outside the core menu. Call them through the API or an SDK.
- `positioning-v3` — Trading calls are outside the core menu. Call them through the API or an SDK.
- `auto-list-query-drafts-v2` — Saved drafts are outside the core menu. monitors method=draft_rule drafts a rule without saving it.
- `auto-get-query-draft-v2` — Saved drafts are outside the core menu. monitors method=draft_rule drafts a rule without saving it.
- `auto-upsert-query-draft-v2` — Saved drafts are outside the core menu. monitors method=draft_rule drafts a rule without saving it.
- `auto-delete-query-draft-v2` — Saved drafts are outside the core menu. monitors method=draft_rule drafts a rule without saving it.
- `auto-convert-query-draft-v2` — Saved drafts are outside the core menu. monitors method=draft_rule drafts a rule without saving it.
- `auto-validate-query-draft-v2` — Saved drafts are outside the core menu. monitors method=draft_rule drafts a rule without saving it.
- `auto-validate-symbol-v2` — monitors method=check_rule reports a symbol without market data.
- `auto-get-execution-v2` — monitors method=matches lists a rule's runs.
- `auto-list-sessions-v2` — monitors method=matches lists a rule's runs.
- `auto-get-session-v2` — monitors method=matches lists a rule's runs.
- `getTopMentions-v2` — Social data (v2) is legacy. events covers what happened.
- `getKeywordMentions-v2` — Social data (v2) is legacy. events covers what happened.
- `getTokenNews-v2` — Social data (v2) is legacy. events covers what happened.
- `getTrendingTokens-v2` — Social data (v2) is legacy. mindshare ranks assets and contract addresses by attention.
- `getTrendingCAsTwitter-v2` — Social data (v2) is legacy. mindshare ranks assets and contract addresses by attention.
- `getTrendingCAsTelegram-v2` — Social data (v2) is legacy. mindshare ranks assets and contract addresses by attention.
- `getTrendingNarratives-v2` — Social data (v2) is legacy. events level=storylines and arcs thread developments together.
- `getEventSummary-v2` — Social data (v2) is legacy. events level=storylines and arcs thread developments together.

<!-- tools:end -->

Some tools depend on the plan: `search`, `events`, `mindshare` and `calendar` on a key whose scopes leave them out. At startup (stdio) or per request (HTTP, cached for a minute per key), the server reads the key's scopes from `/v2/key-status`. A tool the plan doesn't include stays listed, but its description says it needs a higher-tier plan, and calling it returns the upgrade link without calling the API or spending credits. If the scopes can't be read within 3 seconds, every tool is listed as usual and the API decides.

`monitors` and `monitors_write` are never locked by the server. On a key without Monitors, the API refuses a described monitor with `403`, and rule alerts still work. `enterprise_docs` is listed only when the key is on the enterprise plan.

Streaming endpoints stay available through the [SDKs](https://docs.elfa.ai/integrations/overview#sdks) for applications that can consume SSE.

### Events, search and monitors

- Pass an asset as `about`, as you hold it: `"ETH"`, `"$SOL"`, `"Solana"` or a contract address. The server resolves it to an id, which costs 1 credit, and returns what it matched as `about` so the agent can check it.
- With no time range, `events` reads the last 24 hours. For history, `since` takes `1h`, `24h`, `7d` or `30d`; `from` and `to` take an exact range in unix seconds. A page cursor keeps the range it was issued for.
- How far back a key reads depends on its plan. `api_status` returns it as `historyFrom`.
- [`search`](https://docs.elfa.ai/verify/overview) checks one claim against X posts and public Telegram channels from the last 7 days, and web pages, and returns `supported`, `contradicted` or `notEnoughEvidence` with links to the evidence. It costs 1 credit whatever the verdict; errors cost nothing.

### Monitors

A monitor runs unattended and keeps spending credits until it is stopped, so the server instructions tell the agent to show the user what it watches, where matches go and the cost, and get a yes, before creating one. There are two kinds:

- **Described** ([Monitors](https://docs.elfa.ai/monitors/overview)): a query in plain words, matched by meaning against each new Elfa event and an hourly web search. Each match is POSTed to your https webhook, signed with [Standard Webhooks](https://www.standardwebhooks.com/), and kept for 30 days. 2 credits for each started hour it is live. A key holds 20. Creating one returns `webhookSecret`, which verifies the signatures.
- **Rule** ([Auto](https://docs.elfa.ai/auto/overview)): exact conditions on prices, indicators, posts, filings and more, for up to 30 days. `monitors` `method=draft_rule` turns plain words into conditions, `method=check_rule` checks them and returns the cost, and `monitors_write` `kind=rule` activates them for 5 credits plus any AI checks.

There is no push channel over MCP. Read matches with `monitors` `method=matches`, and poll a running rule with `method=get`, waiting for the returned `pollAfterSeconds` between calls.

### Where this differs from the raw API

The tools deliberately do not inherit every API default, because an agent pays for verbosity in context.

| | API | Here | Why |
| --- | --- | --- | --- |
| `limit` | 10, 20 or 50 depending on endpoint, max 30, 100 or 200 | 10 | Page with `cursor` rather than pull everything |
| Asset filters | entity ids | a ticker, name or address in `about` | One call instead of two |
| Time range on `events` | `from` required | last 24 hours by default | Fewer failed calls |
| Large responses | returned whole | trimmed to fit, with a note | Keeps one call from filling the context window |

Every value is still settable per call: `limit` up to the endpoint's maximum.

## Remote server

The same server runs over Streamable HTTP for hosted deployments:

```bash
ELFA_MCP_TRANSPORT=http ELFA_MCP_PORT=3000 npx -y @elfa-ai/mcp
```

It is stateless — no sessions, one server instance per request, safe behind a load balancer. Credentials come from the `x-elfa-api-key` request header, falling back to the environment, or from an OAuth sign-in (see below).

DNS rebinding protection is on by default. The server accepts only the loopback names it binds — `localhost:PORT` and `127.0.0.1:PORT` — which covers the local run above and nothing else. Any deployment that answers on a different `Host` must list the values it serves:

```bash
ELFA_MCP_ALLOWED_HOSTS=mcp.example.com
```

That includes a public domain, a reverse proxy, and a container that maps the port to a different one than the server binds. A `Host` the list does not cover is rejected with 403.

| Variable | Required | Purpose |
| --- | --- | --- |
| `ELFA_MCP_TRANSPORT` | no | `http` to serve over Streamable HTTP, default `stdio` |
| `ELFA_MCP_HOST` | no | Bind address, default `127.0.0.1` |
| `ELFA_MCP_PORT` | no | Bind port, default `3000` |
| `ELFA_MCP_ALLOWED_HOSTS` | no | Comma separated `Host` allowlist, defaults to the loopback names bound |
| `ELFA_MCP_ALLOWED_ORIGINS` | no | Comma separated `Origin` allowlist |
| `ELFA_MCP_OPENAI_APPS_CHALLENGE` | no | Domain-verification token from OpenAI's plugin portal, served as plain text at `/.well-known/openai-apps-challenge` |

Set `ELFA_MCP_ALLOWED_ORIGINS` as well when browsers call the server directly. It complements the host allowlist rather than replacing it: a rebound request is same origin, so it carries no `Origin` header for that list to check, and the `Host` header is the only one still naming the attacker's domain.

### OAuth sign-in

A hosted server can let clients sign in through a browser instead of sending an API key. Set `ELFA_MCP_AUTH=oauth` and the server becomes an OAuth resource server under the MCP authorization spec:

1. A request with no credential gets `401` and a `WWW-Authenticate` challenge.
2. The challenge points the client to the protected-resource metadata at `/.well-known/oauth-protected-resource/mcp`.
3. That metadata names the authorization server, where the user signs in.
4. The client then sends `Authorization: Bearer <token>`.
5. The server checks the token against the authorization server's introspection endpoint, at most a minute apart.
6. It swaps the token for a short-lived token addressed to the Elfa API (RFC 8693 token exchange, at the `token-exchange` endpoint next to introspection) and calls the API with that, so the client's token never reaches the Elfa API. If the exchange is unavailable and introspection returned an API key, it calls with the key instead.

```bash
ELFA_MCP_TRANSPORT=http \
ELFA_MCP_AUTH=oauth \
ELFA_MCP_RESOURCE_URL=https://mcp.example.com/mcp \
ELFA_OAUTH_ISSUER=https://auth.example.com \
ELFA_OAUTH_INTROSPECTION_URL=https://auth.example.com/introspect \
ELFA_OAUTH_INTROSPECTION_TOKEN=... \
ELFA_MCP_ALLOWED_HOSTS=mcp.example.com \
npx -y @elfa-ai/mcp
```

| Variable | Required in OAuth mode | Purpose |
| --- | --- | --- |
| `ELFA_MCP_AUTH` | yes | `oauth` to enable, default `apikey` |
| `ELFA_MCP_RESOURCE_URL` | yes | Canonical URL of this endpoint. Tokens must be issued for exactly this value |
| `ELFA_OAUTH_ISSUER` | yes | Authorization server listed in the metadata |
| `ELFA_OAUTH_INTROSPECTION_URL` | yes | Where tokens are checked. The token exchange is the same URL with `/introspect` replaced by `/token-exchange` |
| `ELFA_OAUTH_INTROSPECTION_TOKEN` | yes | Bearer sent to the introspection and token exchange endpoints |
| `ELFA_OAUTH_SCOPES` | no | Comma separated scopes to advertise, default `elfa` |

Notes:

- An `x-elfa-api-key` header still works in OAuth mode.
- `ELFA_API_KEY` is ignored in OAuth mode, so a caller with no credential never runs as the server's own key.
- Valid tokens are cached for up to a minute, which bounds how long a revoked token keeps working.

## Safety

`api_status` is the fastest way to tell an auth problem from a credit problem.


Events and monitor matches are written up from third-party posts that anyone can write, and every tool carries third-party asset, account and channel names. The server marks it as untrusted in every response, and the server instructions tell the model to treat it as data. Keep that in mind before letting an agent chain from that content into `monitors_write`.

## Development

```bash
npm install
npm run build
npm run verify
```

`npm run verify` runs typecheck, tests, the spec drift check, and the docs check.

`manifest.json` maps every documented API operation to the tool that covers it. `npm run check:drift` fails if the API grows an operation the server does not handle. The tool table above is generated from the same file with `npm run docs:tools`.

## Links

- [Documentation](https://docs.elfa.ai)
- [API keys](https://dev.elfa.ai)
- [TypeScript SDK](https://www.npmjs.com/package/@elfa-ai/sdk)

## License

MIT
