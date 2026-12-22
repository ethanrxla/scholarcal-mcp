# @scholarcal/mcp

MCP server for [ScholarCal](https://scholarcal.com): give your agent a calendar.
Agents read free time and deadlines, schedule and change events, choose
calendars, undo assistant workflows and, on Pro, search the owner's meetings
and notes. Every tool calls ScholarCal's public REST API
([OpenAPI](https://scholarcal.com/openapi.yaml)) with a scoped API key.

[![npm](https://img.shields.io/npm/v/@scholarcal/mcp)](https://www.npmjs.com/package/@scholarcal/mcp)

> Status: published on npm as `@scholarcal/mcp`. Run it with
> `npx -y @scholarcal/mcp`, or connect through the hosted endpoint below
> (nothing to install).

## Connecting an agent

Two ways to give an AI agent ScholarCal tools. Both use the same tool
registry (`packages/scholarcal-mcp-tools`) and the same public REST API.

1. **Remote (recommended).** Point the agent's MCP client at the Streamable HTTP
   endpoint `https://scholarcal.com/api/mcp` with the header
   `Authorization: Bearer <your sc- key>`. It is stateless; no install. Clients
   must send `Accept: application/json, text/event-stream`.
2. **Local stdio.** Run this package and register it as a stdio MCP server in
   the agent's config (see below).

Create the key in ScholarCal Settings → API Keys with only the scopes the agent
needs: `agent:read` for reading (planning context, events, usage, search) and
`agent:write` for changes (scheduling, events, email, YouTube). Keep it in the
agent's secret store, never in prompts or URLs.

## Plans and limits

Agent calls spend the owner's plan allowances, the same ones the app uses, and
reset every Monday 00:00 UTC. Plans shown to users: **Free**, **Plus**
($3.99/mo, $39/yr; internal key `pro`) and **Pro** ($7.99/mo, $79/yr; internal
key `max`).

| Weekly allowance | Free | Plus | Pro |
|---|---|---|---|
| AI scheduling requests (`schedule_with_assistant`) | 10 | 60 | 250 |
| Recorded meetings | 3 | 8 | 20 |
| Transcription minutes | 60 | 75 | 170 |
| YouTube summaries | — | 4 | 10 |
| Playlist ingestions | — | 1 | 2 |
| Knowledge search (`search_knowledge`, `find_related`, `ask_knowledge`) | — | — | ✓ |
| Booking page branding (shareable link on every plan) | — | ✓ | ✓ |
| Desktop calendar companion (Mac & Windows) | — | ✓ | ✓ |

- Call `get_usage` before batches; it returns the enforced limits, `used`,
  `remaining`, `reset_at` and the owner's plan name.
- A spent allowance is a tool error with `code: QUOTA_EXCEEDED` (HTTP 402),
  `reset_at` and `upgrade_url`; a feature the plan lacks is
  `code: UPGRADE_REQUIRED` (HTTP 403). Don't retry either; tell the owner.

## Tools

The registry also includes the planning, calendar, workflow and email tools
(`get_planning_context`, `schedule_with_assistant`, `get_workflow`,
`undo_workflow`, `list_calendars`, `create_calendar`, `list_events`,
`update_event`, `delete_event`, `schedule_email`, `cancel_scheduled_email`).

- `list_devices` calls `GET /api/public/v1/devices` (the owner's machines, which are online, and what each can run). `runtime_models` gives discovered model IDs and any known configured defaults.
- `send_device_message` / `get_device_message` call `POST` / `GET /api/public/v1/devices/messages`. Choose a runtime reported by `list_devices`. For Claude Code and Codex, omit `model` to use the configured default or supply it for this message only. For `openrouter`, supply the provider's model ID. For `ollama:<model>` and `local:<model>`, omit `model` to use the part after the first colon. If supplied, `model` must match. Local targets appear after a cached conformance check. Chat-only targets answer the current message even on a follow-up. A model ID has 1–128 ASCII characters, starting with a letter or digit, followed by letters, digits, dots, underscores, colons, slashes or hyphens. The receiving computer can configure OpenRouter and local API access in the companion’s **Settings → Models**.
- `request_approval` / `get_approval` call `POST` / `GET /api/public/v1/approvals` (ask the owner for a one-tap yes before a step that needs it, and read the answer with the exact text it covers).
- `get_usage` calls `GET /api/public/v1/usage` (plan, allowances, remaining, reset time).
- `request_companion_recording` calls `POST /api/public/v1/companion/recording-requests`: asks the owner's ScholarCal companion to record; the owner must click Start, and the agent never receives the recording or transcript. `get_companion_recording_request` reads its status.
- `create_note` and `update_note` save the key owner's private notes from Markdown or TipTap. Both require `agent:write`; updates require the current `expected_version`.
- `send_flashcards` creates or updates a private `flashcards` note by title and course. Each card takes `q`, `a`, and optional `source` and `topic`. Use `open_on_companion` for the robot bubble. Requires `agent:write`.
- `create_event` calls `POST /api/public/v1/events`.
- `list_availability` calls `GET /api/public/v1/calendar/availability`.
- `search_knowledge` calls `GET /api/public/v1/search` (meetings, notes, events, email). Pro plan only.
- `find_related` calls `GET /api/public/v1/related`. Pro plan only.
- `ask_knowledge` calls `POST /api/public/v1/ask` (a cited, conversational answer about the owner's meetings). Pro plan only.
- `request_meeting_with_contact` calls `POST /api/public/v1/meeting-requests` (meeting with another ScholarCal user; their agent gets the request).
- `propose_meeting` calls `POST /api/public/v1/agents/negotiate`.

For Claude Code and Codex messages, use `runtime_models` from `list_devices`
when it is present. If the runtime refuses an explicit model, the job fails
with its discovered alternatives. If it refuses the configured default, the
companion can retry once within the original deadline. A successful retry
names the model that answered and explains the first refusal.

Both transports expose the same tools:

- Read upcoming tasks and free time with `get_planning_context` and `list_availability`.
- Schedule with `create_event`, `schedule_with_assistant`, and `propose_meeting`; ask a contact for a meeting with `request_meeting_with_contact`.
- Inspect and reverse workflows with `get_workflow` and `undo_workflow`.
- Manage scheduled email with `schedule_email` and `cancel_scheduled_email`.
- Search meetings, notes, events and email with `search_knowledge` (`GET /api/public/v1/search`)
  and find related items with `find_related` (`GET /api/public/v1/related`).

## Local stdio configuration

During the one-time reveal in Settings → API Keys, choose **Download key file**.
Keep the file outside the repo, run `chmod 600` on it and give only the path to
the local client. Never paste the file or key into chat.

- JSON: set `SCHOLARCAL_CREDENTIALS_FILE` to the absolute path of
  `scholarcal-credentials.json`. This mode only connects to `https://scholarcal.com`.
- Env: load `scholarcal.env` with the client's env loader. It sets
  `SCHOLARCAL_API_KEY` and `SCHOLARCAL_BASE_URL`.

An explicit `SCHOLARCAL_API_KEY` takes precedence over the file. In that mode
`SCHOLARCAL_API_BASE_URL` still overrides `SCHOLARCAL_BASE_URL` and the default
when neither URL is set is `https://scholarcal.com`. Set
`SCHOLARCAL_API_BASE_URL=http://localhost:3001` to develop against a local app.

An MCP client config for the npm package looks like:

```json
{
  "mcpServers": {
    "scholarcal": {
      "command": "npx",
      "args": ["-y", "@scholarcal/mcp"],
      "env": { "SCHOLARCAL_API_KEY": "sc-..." }
    }
  }
}
```

From source (the ScholarCal repository):

```bash
npm ci
cd mcp-server
npm ci
npm run build
SCHOLARCAL_API_KEY=sc-... npm start
```

## MCP Registry

`server.json` describes the hosted endpoint for the official MCP Registry
(`io.github.ethanrxla/scholarcal`); `mcpName` in `package.json` carries the same
name. The listing is published by hand from the "Publish ScholarCal to the MCP
Registry" workflow, which signs in through GitHub.

## License

MIT. See `LICENSE`.

## Out Of Scope

The `app/api/agent-bookings/**` endpoints are session-cookie-only today. They are not
safe MCP tools until they adopt public API auth through `resolveAuth` or an equivalent
API-key path. This package only exposes public v1 HTTP shims.
