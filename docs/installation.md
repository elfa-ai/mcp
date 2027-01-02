# Installation

## Hosted server

Add `https://mcp.elfa.ai/mcp` as a remote MCP server in your client and approve it in your browser with your [dev.elfa.ai](https://dev.elfa.ai) account. No key to copy, nothing to install. Each app you connect gets its own OAuth grant, billed to your account and managed under **Connected apps**.

If your client cannot sign in, run the server locally as described below.

## Requirements

- Node.js 22 or newer
- An Elfa API key from [dev.elfa.ai](https://dev.elfa.ai)

There is nothing to install ahead of time. `npx` fetches the server the first time a client starts it.

## Claude Code

```bash
claude mcp add elfa --env ELFA_API_KEY=your-key -- npx -y @elfa-ai/mcp
```

## Claude Desktop

Edit the config file:

- macOS `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows `%APPDATA%\Claude\claude_desktop_config.json`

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

Restart Claude Desktop afterwards.

## Cursor

`~/.cursor/mcp.json` for every project, or `.cursor/mcp.json` for one. Same JSON as Claude Desktop.

## VS Code

`.vscode/mcp.json` in the workspace, or the user config via `MCP: Open User Configuration`. VS Code uses `servers` rather than `mcpServers`:

```json
{
  "servers": {
    "elfa": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@elfa-ai/mcp"],
      "env": {
        "ELFA_API_KEY": "your-key"
      }
    }
  }
}
```

## Codex

```bash
codex mcp add elfa -- npx -y @elfa-ai/mcp
```

Set `ELFA_API_KEY` in the environment Codex runs in.

## Remote server

For a hosted deployment, run the same package over Streamable HTTP:

```bash
ELFA_MCP_TRANSPORT=http \
ELFA_MCP_PORT=3000 \
ELFA_MCP_ALLOWED_HOSTS=mcp.your-domain.example \
ELFA_MCP_ALLOWED_ORIGINS=https://your-client.example \
npx -y @elfa-ai/mcp
```

The endpoint is `POST /mcp`. It is stateless, so it scales horizontally without sticky sessions. Clients send `x-elfa-api-key` or `Authorization: Bearer <token>` (an API key or OAuth access token). `GET /healthz` is a liveness probe.

Put it behind TLS before exposing it.

`ELFA_MCP_ALLOWED_HOSTS` is required here. DNS rebinding protection is on by
default and the host allowlist defaults to the loopback names the server binds,
so a hosted deployment that answers on its own domain rejects every request with
403 until that domain is listed. Set `ELFA_MCP_ALLOWED_ORIGINS` too when
browsers call the endpoint directly.

## Verifying

Ask the client *"Use Elfa's account_usage tool and tell me my plan and remaining credits."* It should call `account_usage`, which is free.

If a call fails, `account_usage` reports your plan and how many monthly and prepaid credits remain.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Server does not appear | Node is older than 22, or the client was not restarted |
| Authentication or permission failed (401) | `ELFA_API_KEY` or bearer token is missing, invalid, or revoked; credential lacks a required scope (webhook mutations require `webhooks:write`); or the date window exceeds your plan's history depth |
| Out of credits (402) | Monthly and prepaid credits are used up. Retrying does not help until topped up |
| Limit reached (409) | Organization webhook limit reached (default 20, paused included). Delete unused webhooks first |
| Rate limited (429) | Request rate exceeded; wait for `retryAfterSeconds` before retrying |

Claude Desktop logs are in `~/Library/Logs/Claude/mcp*.log` on macOS and `%APPDATA%\Claude\logs\mcp*.log` on Windows.
