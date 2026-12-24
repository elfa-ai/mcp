# Changelog

## Unreleased

### Changed

- **Six tools instead of 21**: `events`, `monitors`, `monitors_write`, `mindshare`, `calendar` and `api_status`, plus `enterprise_docs`, now listed only for an enterprise key. The tool list is a fraction of its old size, and the server instructions are a third as long.
- **`market` is now `mindshare`**, with `view=mindshare` or `view=trending_contracts`. `call_book` is gone.
- **`events` takes `about`** ("ETH", "$SOL") instead of `entityIds`, resolved for you, so no id lookup is needed. With no time range, events and storylines read the last 24 hours, and a `q` search reads every date the plan allows; `since` takes `1h`, `24h`, `7d` or `30d`, and `from`/`to` an exact range. `level=arcs` takes no time range, and one is refused before any credits are spent. A page cursor keeps the range, and what `about` resolved to, so later pages don't pay for the lookup again. `sort=relevant` with an explicit `from` is refused before any credits are spent. The filters `eventClass`, `eventCategory`, `novelty`, `alertAction`, `hasStoryline`, `notable`, `arcId`, `relation`, `status` and `order` are gone, and so is each event's `impacts`, which the API always returns empty.
- **`calendar` takes `about`** instead of `entityIds`, resolved once across pages. `confidence` and `order` are gone; `status` stays, so postponed and cancelled entries can be dropped.
- **`monitors` and `monitors_write` cover Monitors on `/v3/monitors`**: list, get and matches; create, update and delete. Matches come 20 a page by default and 100 at most. The tool text states the cost (2 credits per started hour while live, everything else free), that only new items match, what `status: ended` means, and what to do on a `409` or a `503`.

### Removed

- `verify`, `entities`, `prediction_markets`, `calls`, `top_accounts`, `mentions`, `trending`, `narratives`, `market_chat` and the six `auto_*` tools. Rule alerts are no longer in the MCP. `manifest.json` lists the operations as unexposed.
- **Rules you already created keep running** until they finish triggering or expire, 30 days after creation at most (their `expiresIn`). To stop one earlier, call `POST /v2/auto/queries/{queryId}/cancel` with the same API key that created it. A rule created through a browser sign-in has no API key you can use for that call, so it runs until it finishes or expires.

## 5.2.0

### Added

- **`enterprise_docs`**: the docs for the enterprise endpoints this key can call, which the public docs do not list. Without an `id` it lists them (id, title, method, path); with one it returns that endpoint's full docs as markdown with its endpoint entry. Free. A key with no enterprise endpoints gets an empty list. Reads `GET /v2/docs/enterprise`.

## 5.1.0

### Added

- **`events` takes `eventCategory`** at `level=events`: what happened, such as `earnings`, `analystRating`, `exchangeListing`, `securityIncident` or `forecast`, any of the 27 categories. It combines with `eventType`, which stays the domain (`eventType=macro` with `economy`, `commentary` and `forecast`), works with `sort=relevant`, and is refused with `q` and `ids`. An event with no category never matches. Each event also returns its `eventCategory`, which can be `null`.

### Changed

- **`verify`, `monitors` and `monitors_write` work on every plan**, Free included. The README, the installation guide, the server instructions and the plugin's get-started skill no longer say they need a PAYG, Grow or Enterprise plan, or send a Free key to Auto instead of Monitors. `verify` is still listed as locked on a key whose scopes leave it out.
- **`prediction_markets` costs 1 credit a call**, however many ids it sends. It was free.
- `swagger.json` is the published 3.16.1 spec.
- **The server describes Elfa the way docs.elfa.ai does**: "Get events, answers, verdicts and alerts from social and web data." That covers the MCP Registry entry (`server.json`), the npm description, the `.mcpb` bundle, the plugin and its get-started skill, and the README. The README names the docs products: Data, Explain, Verify, Monitors and Auto, plus the older Social data (v2) endpoints.
- **The MCP Registry entry lists the hosted server**, `https://mcp.elfa.ai/mcp` over Streamable HTTP, next to the npm package.
- **The README says `ELFA_RETRIES` applies to the whole server**, so raising it also retries `narratives`, which is charged again on each retry. `market_chat`, `verify` and `monitors_write` are never retried. The behaviour is unchanged.
- **The README and the installation guide check setup with the free `api_status` tool.**
- **`narratives` costs 5 credits, or 1 when nothing comes back**, as published. The tool description and the README said 5 a call.

## 5.0.0

### Changed

- **OAuth mode calls the Elfa API with a token of its own.** After checking a client's token by introspection, the server swaps it for a short-lived token addressed to the Elfa API (RFC 8693 token exchange) and sends that as `Authorization: Bearer`. It swaps again shortly before that token expires, and re-checks the client's token at least once a minute as before. If the exchange is unavailable and introspection returned an API key, it calls with the key, as earlier versions did.
- Uses `@elfa-ai/sdk` 7.6, which adds the `accessToken` option.
- **Requires Node.js 22 or later** (was 20), as the SDK does since 6.0. Node.js 20 reached end of life in April 2026.

## 4.12.0

### Added

- **`verify` checks one claim** against X posts and public Telegram channels from the 7 days before `asOf`, and web pages published by then. It returns a verdict (`supported`, `contradicted` or `notEnoughEvidence`, which means unknown, not false), the probability of each, up to 10 evidence links with their `decisiveness` and the `basis` the verdict rests on, and `coverage`. `decision` asks one more question of the same evidence: `yesNo`, `choice` between 2 to 20 options, or `score` on 2 to 10 levels. `context` adds background, such as how a market resolves, that is never treated as evidence. 1 credit per call whatever the verdict; errors cost nothing. Needs a PAYG, Grow or Enterprise plan.
- **`monitors` and `monitors_write` cover Monitors**: a monitor watches new Elfa events and the open web for a query written in plain words, and POSTs each match to an https webhook signed with Standard Webhooks, until deleted. `monitors_write` creates (`query` and `webhookUrl`), updates and deletes; creating returns the monitor with its `webhookSecret`. `monitors` lists the key's monitors, reads one, and pages a monitor's matches from the last 30 days with `cursor`. A live monitor costs 2 credits for each started hour; every other Monitors call is free. A key holds 20 live monitors. Needs a PAYG, Grow or Enterprise plan.

### Changed

- `verify` is plan-gated like the other API v3 tools: on a key without the `verify` scope it is listed as needing a higher-tier plan, and calling it costs nothing. `monitors` and `monitors_write` are not gated by the server; the API answers `403` on a key without Monitors.
- `verify` and `monitors_write` send each request once, whatever `ELFA_RETRIES` says, so a retry never charges a claim check twice or creates a second monitor.
- The server instructions, the README, the installation guide and the plugin's get-started skill describe `verify` and Monitors, and ask agents to show the query, the webhook URL and the hourly cost before creating a monitor.
- `swagger.json` is the published 3.13.0 spec.

## 4.11.0

### Added

- **`calendar` reads what is scheduled** across crypto, equities and macro: launches, unlocks, votes, listings, earnings, data releases, rate decisions, hearings, conferences and deadlines, soonest first with a cursor. With no range it reads ahead from 00:00 UTC today for 30 days. Filter by `entityIds`, `assetClass`, `category`, `status`, `confidence` and `minImportance`; `80` keeps the key dates. Each entry has its `startsAt`, `precision` (`exact`, or `day` with a `date`), `status`, `importance`, `confidence`, the entities it is about and the `eventIds` and `storylineIds` that reported the date, and once it is over, an `outcome`. It costs 1 credit plus 1 per entry not already billed that UTC day.
- **`prediction_markets` returns the open Polymarket and Kalshi markets** that up to 30 events, storylines or arcs bear on, with each market's `provider`, `marketId`, title, link, close time, the `eventIds` behind it, and `move`: one outcome's odds an hour before and after a story's first post, and whether the move was unusual. Free for now.
- **`auto_query` `method=executions` takes `after`** to read every execution once, oldest first: pass `start`, then each page's `pagination.nextCursor`. `hasMore: false` means none are ready yet, so poll again later. `offset` is not sent with `after`, which the API refuses alongside `offset` or `status`.

### Changed

- `calendar` and `prediction_markets` are plan-gated like the other API v3 tools: on a key whose scopes leave one out, it is listed as needing a higher-tier plan. The server instructions, the README and the installation guide list them with the other API v3 tools, and the plugin's get-started skill adds them to the research steps.
- **Auto read and draft calls state their cost.** `auto_query` `method=list`, `executions` and `execution`, every `auto_draft` call, and `auto_draft_write` `upsert` and `delete` cost 1 credit each, as the published Auto pricing lists them; they were described as free. `method=get`, `sessions` and `session`, `auto_validate`, and cancelling or deleting a query stay free. `auto_query_write` names what creating a query costs beyond the 5 credits: each `llm` condition check and `llm` action run as it happens, and each post a `text` condition checks.
- `swagger.json` is the published 3.10.1 spec.

## 4.10.0

### Added

- **`market_chat` takes `useMemory`.** `true` lets the request read and add to the saved memory of the Elfa account that owns the API key. Omitted, the request neither reads nor writes memory, which is now the API's default for every chat request. Leave it off when one key serves many people.
- **`auto_validate` returns `followAccounts`**: the X account behind each `x_follow_made` or `x_follow_overlap` condition and how it is billed. `billing=per_day` accounts cost `creditsPerDay` for each UTC day their follows are read, on top of `estimatedCredits`. The server instructions ask agents to show these charges before activating, as they already do for per-post X account charges, and the `auto_query_write` description names them.

### Changed

- **API v3 is open to every plan and billed in credits.** The v3 tools' cost column in the README and `manifest.json` gives each endpoint's price from the published pricing page, and the README and installation guide no longer say v3 needs a paid plan.
- **`getAccountSmartStats-v2` is listed as deprecated and not maintained**, with `top_accounts` as the way to rank accounts.
- **A `429` that means the key is out of credits says so.** `ERR_RATE_LIMITED` (plan credits, maximum overage or spend cap used up) now reads as out of credits, retrying will not help, and leaves out the reset time; `ERR_RATE_LIMIT_EXCEEDED` (the per-minute limit) still says to wait for the reset.
- `swagger.json` is the published 3.4.2 spec.

## 4.9.3

### Changed

- **Tool descriptions describe only their own tool.** Guidance on what to call next or what to tell the user moved from tool descriptions into the server instructions, so each description says what its tool does, what it costs and what it returns. Moved: run `auto_validate` before activating and show the cost, per-post X account charges and the action first; write tweet conditions by hand for accounts outside the real-time set; pass a `top_accounts` handle to `calls`; quote `scoredEpisodes` with a track metric. Dropped as already covered by the instructions: prefer `trending` or `mentions` over `narratives`, and call `api_status` on an auth or credit error. No tool, argument or behaviour changes.

## 4.9.2

### Changed

- **`auto_draft` is split into `auto_draft` (read) and `auto_draft_write` (create, update, delete, convert)** so read and write operations are separate tools, as with `auto_query` and `auto_query_write`. `auto_draft` now takes `method=list` or `method=get` and is annotated read-only and closed world, since it only reads the caller's own drafts. `auto_draft_write` takes `method=upsert`, `delete` or `convert`, is annotated destructive, and still refuses a query that carries a credential on upsert.
- Every tool carries its title in `annotations.title` as well as the top-level `title`, for clients that read the title from the annotations.

### Removed

- **`account_stats` is removed**; its API endpoint is retired on 28 October 2026. Until then the endpoint stays callable through the API and the SDKs, and 4.9.1 still has the tool. No tool replaces its account-level figures (follower and smart follower counts, average engagement and reach). `mentions` with `mode=search` returns per-post engagement metrics with the posting account, which covers judging an account from its recent posts. The server instructions no longer mention it.

## 4.9.1

### Changed

- **API v3 comes first, then Auto, then API v2.** The server instructions point agents at the v3 tools before the v2 ones, and fall back to v2 when the plan does not include v3. Tools are listed in the same order: `api_status`, the v3 tools, the Auto tools, then the v2 tools. The README table and `manifest.json` follow it.

## 4.9.0

### Changed

- **Auto queries can't carry credentials.** `auto_query_write` (create), `auto_draft` (upsert) and `auto_validate` refuse a query that contains a `botToken` or `signingSecret` field anywhere in it, before calling the API. The repository rule is that tools never accept credentials as arguments, and a `telegram_bot` action or a signed webhook could pass one through the free-form query object. Use `notify`, or a webhook without `signingSecret`; set up Telegram delivery and signed webhooks through the Elfa API directly.
- **`openWorldHint` is `true` on tools that read public data or reach open-ended destinations**: `mentions`, `trending`, `narratives`, `account_stats`, `market_chat`, `auto_build`, `auto_query_write`, `auto_draft`, `entities`, `events`, `market`, `calls` and `top_accounts`. `api_status`, `auto_query` and `auto_validate` stay `false`, since they only touch the caller's own account.
- Plan and credit messages explain what is unavailable instead of telling the user to upgrade or top up. Plan-gated tools now say plans are described at the pricing page.
- The server instructions and the `entities`, `events`, `market`, `calls` and `top_accounts` descriptions no longer say the v3 tools are free on Pay-as-you-go and Grow. Plan details belong on the pricing page, not in text the model reads.

### Added

- `ELFA_MCP_OPENAI_APPS_CHALLENGE` serves OpenAI's plugin domain-verification token as plain text at `/.well-known/openai-apps-challenge`. The route exists only when the variable is set.
- `plugins/elfa/` holds a draft plugin package for OpenAI's plugin directory: the manifest, the MCP connection to `https://mcp.elfa.ai/mcp` and a starter skill. It isn't submitted yet.

## 4.8.0

### Added

- **`auto_validate` returns `tweetAccounts`** (API 2.12.0): the X account behind each `tweet` condition and how it is billed. `included` accounts cost nothing extra; `per_post` accounts cost `creditsPerPost` for every post from the account (not replies or reposts), matched or not, while the query runs, on top of `estimatedCredits`. The `auto_validate` and `auto_query_write` descriptions tell agents to state that cost before activating.

### Changed

- **API v3 is free until 31 October 2026** on Pay-as-you-go and Grow (API 2.11.2). The v3 tool descriptions, server instructions and the bundle's tool list say so.
- `auto_query`: `method=get` mentions the `failure` a query carries when it failed with a recorded reason (API 2.12.0).
- `auto_build` says Builder Chat drafts `tweet` conditions only for accounts in Elfa's real-time set; for any other X account, write the condition yourself.
- Links point at the current docs.elfa.ai pages (`/tools/mcp`, `/tools/sdks`, `/api/v3/overview`) instead of their redirects.
- `swagger.json` is the published 3.0.0 spec.

### Removed

- `auto_validate` no longer returns `estimatedCost`. The API returns it only on x402, never to an API key, so it was always `null` here; `estimatedCredits` is the estimate.

## 4.7.0

### Added

- **`top_accounts` ranks by track record.** A new `metric` argument (API 2.11.0) takes `standing` (the default), `alphaScore`, `hitRate` or `avgReturn`. The track metrics rank only accounts with at least 20 scored positions, over every position since late June 2026. The description steers agents to `alphaScore` for "best callers", because `avgReturn` is not adjusted for the market.

### Changed

- `events`: the `assetClass` description now says it keeps events tied to that market by what they name, plus events tied to neither, and that a repeated query can return fewer as names get linked to assets (API 2.10.1). For `level=arcs` it keeps arcs where at least 15% of events name an asset in that market, then macro arcs.
- `cursor` descriptions state the published paging rule: change any argument but `limit` and the cursor fails.
- Server instructions drop the unix-seconds line, which every `from` argument already carries.
- `swagger.json` is the published 2.11.0 spec.

### Fixed

- `api_status` aborts its API v3 key-status lookup after 3 seconds, without retrying, instead of leaving the request open in the background.

## 4.6.0

### Added

- **API v3 tools.** Five tools read API v3 across crypto and equities, free on Pay-as-you-go and Grow plans and open to Enterprise keys:
  - `entities` resolves a ticker, $cashtag, name, @handle, contract address, CoinGecko id, FIGI or CIK to the entity id that `events` and `calls` filter on (`/v3/entities`).
  - `events` reads events, storylines and arcs, searchable by topic with `q` (`/v3/events`, `/v3/events/storylines`, `/v3/events/arcs`).
  - `market` reads mindshare, call books and trending contracts (`/v3/market/{crypto,equity}/mindshare`, `/v3/market/{crypto,equity}/call-book`, `/v3/market/crypto/trending-contracts`).
  - `calls` reads calls, call episodes and positioning (`/v3/calls`, `/v3/calls/episodes`, `/v3/calls/positioning`).
  - `top_accounts` ranks X accounts by standing (`/v3/people/accounts`).
- **`api_status` returns `historyFrom`** from `/v3/key-status`: the earliest time, in unix seconds, the events, market and calls tools read on the key's plan.
- A key without v3 access sees the v3 tools listed with the upgrade path, the same way as `market_chat`, and calling one spends nothing. Every v3 tool's reply carries the same untrusted-content notice as mentions and narratives: events are written up from posts, and the rest carry third-party asset, account and channel names.
- The README and installation guide cover the hosted server at `https://mcp.elfa.ai/mcp`.

### Changed

- `swagger.json` is the published 2.10.0 spec. `check:drift` covers `/v2` and `/v3`.
- `api_status` reports a failed `/v3/key-status` lookup in `problem` as `historyFrom unavailable: …`, and waits for it at most 3 seconds.
- When a reply is trimmed to fit and page items were dropped, the note says `nextCursor` continues after them, so re-read the page with a lower `limit` before paging on.

### Removed

- **`gmx` is no longer an `auto_validate` exchange.** The published spec dropped it from `/v2/auto/validate-symbol/{exchange}/{symbol}`, so `method=symbol` takes `hyperliquid` or `binance`.

## 4.5.0

### Added

- **`market_chat` returns its sources.** The reply now includes `sources`: the links the research behind the answer read (X posts, news, DEX and explorer pages, prediction markets), in the order it read them, each with a `url`, a `kind` and an optional `title` such as "Searched X". Links only, never the page or post text. A source was read, not necessarily cited in `message`, and the list is empty when the answer used no linkable source. The tool asks for them with `includeSources: true` on `POST /v2/chat` (API 2.8.1); it costs nothing extra. `kind` is a plain string, so treat a value you don't recognise as `web`.

## 4.4.0

### Added

- **Upstream requests carry an `elfa-mcp` User-Agent.** Every upstream call now carries `User-Agent: elfa-mcp/<version> (<transport>)`, where the transport is `stdio` or `http`, instead of the SDK's generic `@elfa-ai/sdk/<version>`. When the server knows which app is connected, it adds that too: on HTTP, the client's own `User-Agent`; on stdio, the `clientInfo` name and version from the MCP handshake, e.g. `elfa-mcp/4.4.0 (stdio; client=claude-ai/0.1.0)`. The client part is cut to printable ASCII and 100 characters, with `(`, `)`, `;` and `\` turned into spaces so the comment stays parseable. A `User-Agent` set in `ELFA_EXTRA_HEADERS`, in any casing, still wins.
- **The HTTP server logs each handshake.** One JSON line per successful `initialize` goes to stderr, `{"event":"initialize","client":{"name":…,"version":…}}`, so you can see which apps connect even when they never call a tool. Nothing else from the request is logged.

## 4.3.0

### Changed

- **Plan-gated tools say so up front.** The server reads the key's scopes from `/v2/key-status`: once at startup on stdio, and per request on HTTP, cached for a minute per key. When the plan doesn't include a tool (today only `market_chat`), the tool stays listed, but its description says it needs a higher-tier plan and links to pricing. Calling it returns the upgrade link at once, with no API call and no credits spent. Before, the agent found out only by spending a call on a permission error.
- If the scopes can't be read within 3 seconds, nothing is locked and the API still enforces access.

## 4.2.0

### Added

- **OAuth sign-in for hosted deployments** (`ELFA_MCP_AUTH=oauth`, HTTP transport only). Clients such as ChatGPT, Claude and Codex can connect with a browser sign-in instead of an API key. The server acts as an OAuth resource server under the MCP authorization spec:
  - It serves RFC 9728 protected-resource metadata at `/.well-known/oauth-protected-resource/mcp` (and at the root path).
  - A request with no credential gets `401` with a `WWW-Authenticate: Bearer resource_metadata=…` challenge.
  - Each bearer token is checked against the authorization server's introspection endpoint, which returns the Elfa API key the request runs as. The token itself is never forwarded to the Elfa API.
  - The token must be issued for this server: its audience has to match `ELFA_MCP_RESOURCE_URL`.
  - Valid answers are cached for up to 60 seconds.
  - An unreachable authorization server returns `503`, not `401`, so clients don't restart sign-in because of an outage.
- An `x-elfa-api-key` header still works in OAuth mode, so API-key users of the same deployment are unaffected.

### Changed

- `getMarketEvents-v2` is no longer listed as unexposed. The Elfa API dropped it from the published spec, so there is nothing left to account for.
- In OAuth mode `ELFA_API_KEY` is ignored. Every request brings its own credential, and an environment key would otherwise be handed to any caller that sends none. API-key mode keeps its environment fallback.

## 4.1.0

### Security

- **DNS rebinding protection is now armed by default on the HTTP transport.** `enableDnsRebindingProtection` was only passed when `ELFA_MCP_ALLOWED_ORIGINS` was set, and that variable is unset in the documented local run (`ELFA_MCP_TRANSPORT=http npx -y @elfa-ai/mcp`), so the control shipped present but disarmed. The transport accepted any `Host` and any `Origin` while holding `ELFA_API_KEY`, which let a page the user visits re-point its own hostname at `127.0.0.1` and reach `tools/list` and `tools/call` at that process's own privilege — including the `auto_*` tools that spend credits. Binding to `127.0.0.1` was never a mitigation, because the victim's browser is already on loopback.

  Setting the origin allowlist did not close it either. `allowedOrigins` was passed but `allowedHosts` never was, and the SDK guards each check with its own `length > 0` test, so `Host` validation never ran. An origin allowlist cannot carry this alone: a rebound request is same-origin and sends no `Origin` header, which leaves `Host` as the only header still naming the attacker's domain.

  Refs GHSA-w48q-cv73-mx4w / CVE-2025-66414. Reported by mcpdone.

### Added

- **`ELFA_MCP_ALLOWED_HOSTS`**, a comma separated `Host` allowlist. It defaults to the loopback names the server binds — `ELFA_MCP_HOST:PORT`, `localhost:PORT` and `127.0.0.1:PORT` — so the documented local run is closed with no configuration.

### Changed

- **Action required for hosted deployments.** The host allowlist fails closed, so a deployment answering on any `Host` other than the loopback names the server binds now returns `403` until it sets `ELFA_MCP_ALLOWED_HOSTS`. That covers a public domain, a reverse proxy, and a container that maps the port to a different one than the server binds, since the default is derived from `ELFA_MCP_PORT`.

  A minor rather than a major, because nothing about the interaction with this server changes: the eleven tools, their arguments, the stdio transport and every client-facing contract are untouched. A self-hosted HTTP deployment needs one environment variable.

  **Migration:** set `ELFA_MCP_ALLOWED_HOSTS` to the host values the deployment serves, for example `ELFA_MCP_ALLOWED_HOSTS=mcp.example.com`. The stdio transport is unaffected and needs no change.

## 4.0.0

### Removed

- **`ELFA_HMAC_SECRET` and request signing are gone.** Elfa no longer documents HMAC signing for `/v2/auto/*` — the API key alone authenticates every route, including mutations. Removed here: the `ELFA_HMAC_SECRET` environment variable, the `x-elfa-hmac-secret` request header on the HTTP transport, the `elfa_hmac_secret` field in the Claude Desktop bundle, and the registry entry in `server.json`.

  **Migration:** unset `ELFA_HMAC_SECRET` and stop sending `x-elfa-hmac-secret`. Neither is read any more. Nothing replaces them.

- **The client-side signing gate is gone.** `auto_query_write` and `auto_draft` no longer inspect a query's action shape and pre-reject it before sending. Every action type Elfa documents for API-key Auto — `notify`, `telegram_bot`, `webhook`, `llm` — is accepted with the API key alone, so the gate could only produce false rejections.

- **`hmacEnabled` is no longer reported by `api_status`.** The field was removed from the key-status response, so surfacing it would report something the API no longer sends.

- **`pacifica` is no longer a valid `auto_validate` exchange.** The documented enum for `method=symbol` is now `hyperliquid`, `gmx`, `binance`.

### Changed

- **Spec refreshed to `2.6.3`** from `2.5.0`. A credit is now $0.0145, so the x402 reference prices move to $0.0145 (1 credit), $0.0725 (5 credits) and $0.261 (18 credits). Accounts already on PAYG keep $0.009 per credit until 28 September 2026, 16:00 UTC.
- **`getMarketEvents-v2` is recorded as deliberately unexposed.** It is limited to select Enterprise customers and the published operation takes no parameters, so there is no usable tool surface. Eleven tools, unchanged.
- Install troubleshooting no longer claims a `403` on an Auto call means Auto is not enabled in the portal. There is no separate Auto enablement step; a new API key can call `/v2/auto/*` immediately.
- `SECURITY.md` now states that the API key is read from the environment on stdio and can arrive per request as `x-elfa-api-key` over HTTP, and refers to the tools by their current names.

## 3.0.0

### Removed

- **The `auto_exchanges` tool is gone.** Exchange connections are no longer part of the documented Auto surface, so listing, connecting and disconnecting venues is no longer exposed here. The three operations are recorded in `manifest.json` under `unexposed`, so the drift check still accounts for every documented `/v2` operation. The endpoints remain reachable over the API for anyone who needs them.

### Changed

- **`validate_symbol` moved to `auto_validate`.** It is now `auto_validate` with `method=symbol`, taking `exchange` and `symbol`, and returns `valid: true/false` with the unsupported case reported as a validation error. The default `method=query` behaviour is unchanged.
- **Eleven tools**, down from twelve.
- Signing guidance everywhere — server instructions, `auto_query_write`, README, install docs, the desktop bundle and the registry entry — now describes `ELFA_HMAC_SECRET` as signing Auto mutations that are not plain notifications, rather than exchange linking and order placement.

## 2.0.0

### Changed

- **Tool names no longer carry an `elfa_` prefix.** Every major client already namespaces tools by server, so the prefix was duplicated: opencode showed `elfa_elfa_status`, Claude Code `mcp__elfa__elfa_status`. This matches what most first-party MCP servers do — Playwright registers `browser_*`, not `playwright_*`.

  | Before | After |
  | --- | --- |
  | `elfa_status` | `api_status` |
  | `elfa_mentions` | `mentions` |
  | `elfa_trending` | `trending` |
  | `elfa_narratives` | `narratives` |
  | `elfa_account_stats` | `account_stats` |
  | `elfa_chat` | `market_chat` |
  | `elfa_auto_build` | `auto_build` |
  | `elfa_auto_validate` | `auto_validate` |
  | `elfa_auto_query` | `auto_query` |
  | `elfa_auto_query_write` | `auto_query_write` |
  | `elfa_auto_draft` | `auto_draft` |
  | `elfa_auto_exchanges` | `auto_exchanges` |

  `status` and `chat` are qualified rather than left bare, because those are exactly the generic names that collide in clients which do not namespace.

  The old names are gone rather than aliased. Clients discover tools at startup, so nothing needs changing in normal use, but anything that pins a tool name — permission rules, hook matchers, allow-lists — needs updating.

- Tool descriptions that referred to sibling tools now use the new names.

## 1.0.2

Fixes found by running every tool against a live API.

- `elfa_status` returned the raw key-status payload, which includes the API key itself, the account email and internal identifiers. It now reports only tier, limits, usage, scopes and expiry, and surfaces the reason when the key lookup fails
- Default timeout raised to 120s. The LLM-backed endpoints regularly take longer than 30s, so they timed out before returning
- Retries now default to 0. A timed-out request to a credit-charging endpoint was retried three times and billed each time, so a failed call could cost four times its price
- `elfa_narratives` reports how many mentions matched, and says so when the summariser returns nothing, instead of an unexplained empty list

## 1.0.1

First release of the TypeScript server, published as `@elfa-ai/mcp`.

- 12 tools covering the documented `/v2` surface: mentions, trending tokens and contract addresses, narratives, account stats, market chat, and the Auto condition engine including drafts, executions, LLM sessions and exchange connections
- Runs over stdio or Streamable HTTP from one codebase, stateless so it scales horizontally
- Structured output with schemas, and tool annotations so clients know which tools write
- Response shaping: verbosity control, small page defaults, size ceilings, and field pruning
- Errors written for the model to recover from rather than raw status codes
- HMAC request signing for Auto trading actions and exchange linking
- `manifest.json` maps every documented API operation to its tool, enforced in CI

Streaming endpoints are not exposed as tools, since a tool call returns a single result. Poll `elfa_auto_query` instead, or use an SDK for SSE.
