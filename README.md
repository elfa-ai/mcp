# Elfa MCP

Model Context Protocol server for the [Elfa `/v1` API](https://api.elfa.ai/llms.txt). Market intelligence from news, social posts, and filings.

Elfa turns news, social posts, and SEC filings into deduplicated market events, storylines, arcs, calendar entries, and resolved entities across crypto, equities, commodities, and FX. Works with any MCP client, either signed in to the hosted server or running locally with an API key.

## Install

**Hosted, sign in with Elfa**

Add `https://mcp.elfa.ai/mcp` as a remote MCP server in your client and approve it in your browser with your [dev.elfa.ai](https://dev.elfa.ai) account. No key to copy, nothing to install. If your client cannot sign in, run the server locally instead.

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

Ask *"Use Elfa's account_usage tool and tell me my plan and remaining credits."* to confirm it works. The tool is free.

## Configuration

| Variable | Required | Purpose |
| --- | --- | --- |
| `ELFA_API_KEY` | yes (stdio) | Authenticates every request via `x-elfa-api-key` |
| `ELFA_BASE_URL` | no | API base URL, default `https://api.elfa.ai` |
| `ELFA_TIMEOUT` | no | Request timeout in ms, default `30000` |
| `ELFA_RETRIES` | no | Retries on transient 5xx/network failure for read queries, default `0` |
| `ELFA_MCP_MAX_RESPONSE_CHARS` | no | Response size ceiling, default `60000` |
| `ELFA_EXTRA_HEADERS` | no | JSON object of extra headers to send upstream, for proxies and non-production environments |

Upstream requests identify themselves as `User-Agent: elfa-mcp/<version> (<transport>; client=<app>)`. On stdio, `<app>` is the MCP client's name and version from the handshake; over HTTP, it is the connecting client's own `User-Agent` header. Set `User-Agent` in `ELFA_EXTRA_HEADERS` to send your own instead.

Retries are off by default so read queries never spend extra credits silently. Webhook mutations (`manage_webhooks` write actions) are never retried automatically, whatever `ELFA_RETRIES` says.

## Tools

<!-- tools:start -->

11 tools, mapped to every documented `/v1` operation.

| Tool | Mode | Cost | What it does |
| --- | --- | --- | --- |
| `account_usage` | read | Free | Check plan, billing period, credit balances, auto top-up settings, and spend by endpoint. Also confirms credentials and API reachability. |
| `resolve_entities` | read | Costs credits | Look up tradable assets and Wikidata concepts by symbol, name, alias, or contract address (q), or fetch exact records by ids. |
| `trending_entities` | read | Costs credits | List tradable assets ranked by share of weighted mentions over a 1h, 4h, or 24h window, optionally filtered by assetClass. |
| `search_events` | read | Costs credits | Search deduplicated market events with cited sources, newest first, by query text, composable boolean filter, and UTC time window. |
| `get_event` | read | Costs credits | Fetch one deduplicated market event by UUID. |
| `poll_events_feed` | read | 1 per non-empty page (empty page free) | Poll for new matching market events oldest first after sinceCursor. Pass nextCursor back as sinceCursor on the next poll. |
| `search_items` | read | Costs credits | Search raw posts, news articles, and SEC filings behind Elfa events with a composable boolean filter. |
| `list_storylines` | read | Costs credits | List storylines (chains of related market events) by status, arcId, and time window, or fetch one storyline by UUID. |
| `list_arcs` | read | Costs credits | List arcs (long-running themes grouping storylines) by status, or fetch one arc by UUID. |
| `get_calendar` | read | Costs credits | List scheduled market events (unlocks, earnings, rate decisions) with optional includeUndated flag, or fetch one entry by UUID. |
| `manage_webhooks` | write | 1 per delivery and per test; management calls free | List, inspect, inspect deliveries for, create, update, delete, test, or rotate the signing secret of webhooks. Write actions require the webhooks:write scope. |

Not exposed as tools:

- `events.stream` — Long-lived SSE streams have no request-response MCP tool equivalent. Poll incrementally with poll_events_feed, subscribe with manage_webhooks, or connect directly to GET /v1/events/stream.

<!-- tools:end -->

Every read tool calls `/v1` with `x-elfa-api-key` (or `Authorization: Bearer` over HTTP). For exact schemas, parameters, and plan details, see [api.elfa.ai/llms.txt](https://api.elfa.ai/llms.txt) and [api.elfa.ai/v1/openapi.json](https://api.elfa.ai/v1/openapi.json), or call `account_usage`.

## More

- [Installation and HTTP transport](docs/installation.md)
- [Security](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [MIT License](LICENSE)
