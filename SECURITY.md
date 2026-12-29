# Security

## Reporting

Open an [issue](https://github.com/elfa-ai/mcp/issues), or email [support@elfa.ai](mailto:support@elfa.ai) if you would rather not discuss it in public.

## Credentials

`ELFA_API_KEY` is issued by the developer portal. On stdio it is read from the environment; over HTTP credentials can arrive per request via `x-elfa-api-key` or `Authorization: Bearer` (with `x-elfa-api-key` taking precedence). Credentials are never accepted as tool arguments, so they do not end up in model context or client transcripts, and are never logged.

Client config files that hold an API key are plain text. Keep them out of version control.

## Untrusted content

Events, storylines, arcs, calendar entries, entities, and raw source items carry third-party news, social posts, and filings. Anyone can publish them, including text designed to steer a model.

The server marks that content as untrusted in tool responses and instructs the model to treat it as data. That is a mitigation, not a guarantee. When an agent can reach both this content and a tool that takes external actions or spends credits, review the chain.

## Actions that mutate state or spend credits

`manage_webhooks` is annotated as a write and destructive tool so clients prompt before running it. An active webhook delivers matching events unattended to its HTTPS endpoint (1 credit per matched delivery). Write actions (`create`, `update`, `delete`, `test`, `rotate_secret`) require the `webhooks:write` scope on the API key or OAuth grant.

`create` and `rotate_secret` return `signingSecret` once; store it securely and never print it in logs.

## Remote deployments

The HTTP transport is stateless and holds no credentials between requests. When exposing it:

- terminate TLS in front of it
- set `ELFA_MCP_ALLOWED_HOSTS` to the domains it answers on
- set `ELFA_MCP_ALLOWED_ORIGINS`
- do not set `ELFA_API_KEY` on a multi-tenant deployment; require per-request `x-elfa-api-key` / `Authorization: Bearer` or OAuth instead

### DNS rebinding

The transport enables the SDK's DNS rebinding protection and defaults its host
allowlist to the loopback names it binds, so a local run is closed without
configuration. This matters most for a local run, not a hosted one: an
attacker's page can re-point its own hostname at `127.0.0.1` and the browser
then treats the server as same origin, reaching every tool at the privilege of
whatever key the process holds.

Binding to `127.0.0.1` is not a mitigation, because the victim's browser is
already on loopback. An origin allowlist is not one either, because the rebound
request is same origin and carries no `Origin` header. The `Host` header is the
control that works, which is why `ELFA_MCP_ALLOWED_HOSTS` must be set for any
deployment that answers on something other than the loopback names it binds.
