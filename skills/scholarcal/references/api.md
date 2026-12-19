# ScholarCal agent API reference

All endpoints use `Authorization: Bearer sc-<api-key>` and JSON unless noted.
The production base URL is `https://scholarcal.com`.

## Read planning context

`GET /api/public/v1/context?start=<ISO>&end=<ISO>&query=<text>`

- Scope: `agent:read`
- Defaults: now through eight days from now
- Maximum range: 31 days
- Returns the owner's timezone, free windows, urgent/upcoming tasks, accessible
  shared calendars, and semantically relevant scheduling preferences.
- Event details are reduced to free windows; shared calendars expose only id,
  name, and the authenticated user's role.
- Free windows are clipped to `working_hours` (owner's saved working hours, else
  9–21 local). Override per request with `day_start` (0–23) and `day_end`
  (1–30, over 24 runs past midnight), passed together.

## Schedule through the assistant

`POST /api/public/v1/assistant/schedule`

```json
{
  "message": "Schedule signing my policy, CEN homework, and packing before Tuesday wherever they fit.",
  "idempotency_key": "6cd9d70d-78e8-4e40-9df6-71157a988baa"
}
```

- Scope: `agent:write`
- The idempotency key is a UUID. Reuse it only when retrying the same command.
- The response may be a completed write, proposal, conflict, clarification, or
  running workflow. Inspect `stage`, `status`, `steps`, and receipts.

## Inspect and undo a workflow

- `GET /api/assistant/workflow/<workflow_id>` — scope `agent:read`
- `POST /api/public/v1/assistant/workflows/<workflow_id>/undo` — scope
  `agent:write`, available for seven days after workflow creation

Undo returns `canceled_event_ids`, per-event `receipts`, and `warnings`. HTTP
207 means only part of the undo succeeded.

## Calendars

- `GET /api/public/v1/calendars` — `agent:read`. Returns `personal` (default)
  plus each shared calendar the owner owns or joined:
  `{ id, name, kind, role, writable, is_default, color, description }`.
- `POST /api/public/v1/calendars` — `agent:write`.
  `{ "name": "Business", "color": "#0ea5e9" }` → 201 `{ success, created: true, data }`,
  or 200 with `created: false` when a calendar with that name already exists.

## Exact event and availability operations

`GET /api/public/v1/calendar/availability?start=<ISO>&end=<ISO>` requires
`agent:read`.

`GET /api/public/v1/events?start=<ISO>&end=<ISO>[&calendar_id=<id>]` requires
`agent:read`; max 92 days. Returns `{ success, data: [event], truncated }` where
each event has `id, calendar_id, title, description, location, start_time,
end_time, all_day, status, recurrence_rule, recurring_parent_id, source, color,
version, conference_link`.

`POST /api/public/v1/events` requires `agent:write`:

```json
{
  "title": "Client outreach",
  "start_time": "2026-07-23T23:00:00.000Z",
  "end_time": "2026-07-24T01:00:00.000Z",
  "calendar_id": "<id from GET /calendars, default personal>",
  "recurrence_rule": "FREQ=WEEKLY;BYDAY=TH;COUNT=8",
  "idempotency_key": "0b6f8f8e-8d0c-4a43-9a8e-0d8f1f8c6a10",
  "description": "Optional",
  "location": "Optional",
  "force": false
}
```

- 201 `{ success, data: { id, title, start_time, end_time, status, calendar_id,
  recurrence_rule, occurrence_count, conferencing } }`; `id` is the series root.
- Recurrence: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY, optional INTERVAL/BYDAY, COUNT or
  UNTIL required, at most 366 occurrences. YEARLY alone may omit COUNT and
  UNTIL: it then repeats every year with no end until the series is deleted. Occurrences keep the local
  wall-clock start (owner's timezone unless `timezone` is passed) and duration.
- 404 `CALENDAR_NOT_FOUND` / 403 `CALENDAR_WRITE_FORBIDDEN` for a bad target.
- A 409 includes conflicts. Do not retry with `force: true` unless the user
  explicitly approves double-booking. Shared-calendar events are not
  conflict-checked (same as the app).

`PATCH /api/public/v1/events/<id>` requires `agent:write`. Body: any of `title,
description, location, start_time, end_time, all_day, color, calendar_id,
force, idempotency_key`. Returns `{ success, data: event, receipt, message }`.
409 codes: `SCHEDULE_CONFLICT`, `EVENT_VERSION_CONFLICT`, `COMMAND_IN_PROGRESS`.

`DELETE /api/public/v1/events/<id>[?idempotency_key=<uuid>]` requires
`agent:write`; soft-cancels (status `canceled`) and returns the event and
receipt. A series root cancels all occurrences.

`GET /api/public/v1/events/<id>` requires `agent:read`.

Someone else's event is always 404.

## Read notes

`GET /api/public/v1/notes` — scope `agent:read`. Lists the owner's notes
(newest first; meetings write their summary into the note they own, so this is
also the index of recordings). Query params: `limit` (1–100, default 50),
`page`, `course_id`, `pinned=true|false`, `has_recording=true|false`,
`include_archived=true|false`. Returns `{ notes, count, page, limit }`; each note
carries `id`, `title`, `excerpt`, `course_name`, `tags`, `meeting_id`,
`occurred_at`, and `archived`.

`GET /api/public/v1/notes/<note_id>` — scope `agent:read`. Returns the full note
including its body (`content_markdown`). A note that isn't the key owner's is
`404`, never leaked.

## Read meetings

`GET /api/public/v1/meetings` — scope `agent:read`. Lists the owner's meetings
newest first. Query params: `status` (comma-separated), `page`, `limit`
(1–100, default 20). Returns `{ data, count, page, limit }`; each meeting carries
`id`, `title`, `status`, `started_at`, `stopped_at`, and the
`summary_status` / `recommendations_status` / `transcript_status` flags.

`GET /api/public/v1/meetings/<meeting_id>` — scope `agent:read`. Returns the
meeting plus `summary_markdown`, `decisions`, `risks`, `recommendations`,
`action_items`, and `note_id` (the editable note that owns the summary, if any).
A meeting that isn't the key owner's is `404`.

## Search and relate meetings, notes, events and mail

`GET /api/public/v1/search?q=<text>` — scope `agent:read`. Optional
`types=meeting_summary,meeting_transcript,note,calendar_event,email`,
`since`/`until` (ISO date-times on when the item occurred), `limit` (1-50,
default 10). Returns `{ query, mode: "hybrid"|"keyword", count, results, index }`.
Each result: `source_type`, `source_id`, `chunk_index`, `title`, `snippet`,
`occurred_at`, `similarity`, `keyword_rank`, `score`, `metadata`
(`meeting_id`, `note_id`, `event_id`, `start_ms`/`end_ms`, `mailbox`, ...) and
`links: { api, app }`. At most two chunks per source. `source_id` is the
meeting id for meeting sources, and `sent:<id>` / `inbox:<id>` for email.

`GET /api/public/v1/related?source_type=<type>&source_id=<id>` — scope
`agent:read`. Optional `types`, `limit`. Returns `{ anchor, count, related,
index }`; each related item is a result as above plus `reasons`
(`semantic`, `same_meeting`, `same_time`). 404 `NOT_INDEXED` when the source is
not in the owner's index. MCP: `search_knowledge`, `find_related`.

Both are **Pro-only** (internal tier `max`, plus `team_max` and developer
accounts). Other plans get `403` with
`{ code: "UPGRADE_REQUIRED", feature: "knowledge_search", tier, tier_name,
required_plan: "max", required_plan_name: "Pro", upgrade_url }`.

`POST /api/public/v1/ask` — scope `agent:read`, **Pro-only** like search. Body
`{ question, since?, until? }` (question ≤ 1,000 chars; ISO date-times).
Returns `{ reply, meetings, clarify?, index_pending }`: `reply` cites meetings
as `[M1]`..`[M5]` (newest first); each `meetings[]` entry has `ref`,
`meeting_id`, `title`, `started_at`, `participants`, `app_link`, `cited`.
`clarify` (`question`, `options[{ref, meeting_id, label}]`) appears when the
question could mean different meetings. If no answer can be composed, `reply`
lists the candidate meetings. Free and Plus get the same 403 `UPGRADE_REQUIRED`
body as search, 429
`USAGE_LIMIT_REACHED` when weekly AI calls are used up (one per request,
refunded when no answer is produced). MCP: `ask_knowledge`.

## Plan and usage

`GET /api/public/v1/usage` — scope `agent:read`. Returns
`{ tier: { key, name, plan }, week: { start, reset_at, resets }, allowances,
capabilities: { knowledge_search, booking_branding }, upgrade, plans }`.
`tier.name` is the plan the owner sees (Free, Plus, Pro, Team Plus, Team Pro,
Developer); `tier.key` is the internal key (`pro` = Plus, `max` = Pro). Each
allowance: `feature` (`recorded_meetings`, `meeting_transcription_minutes`,
`ai_scheduling`, `notes_created`, `youtube_summaries`, `playlist_ingestions`),
`label`, `period` (`week`, `month`, `trial`, `unlimited`), `limit`, `used`,
`remaining`, `unlimited`, `reset_at` (weekly allowances reset Monday 00:00 UTC;
YouTube allowances are enforced monthly with a daily burst cap, shown as
`daily_limit`/`daily_used`). `upgrade` is `null` on the top plan, otherwise
`{ recommended_plan, recommended_plan_name, upgrade_url }`. MCP: `get_usage`.

Quota-consuming routes (`assistant/schedule`, `youtube/summary`) return:

- `402 QUOTA_EXCEEDED` — allowance for the period is used up. Body: `feature`,
  `period`, `tier`, `tier_name`, `limit`, `used`, `remaining`, `reset_at`,
  `recommended_plan`, `recommended_plan_name`, `upgrade_url`. Wait for
  `reset_at` or ask the owner to upgrade; do not retry sooner.
- `403 UPGRADE_REQUIRED` — the plan does not include the feature (same body).

## Common response rules

- 400: malformed or incomplete input
- 401: invalid, expired, or revoked key
- 402: plan allowance used up (`QUOTA_EXCEEDED`, see Plan and usage)
- 403: missing scope, or plan does not include the feature (`UPGRADE_REQUIRED`)
- 409: conflict or idempotency collision
- 410: undo window expired
- 429: bounded request limit reached
- 500/503: no write should be assumed; report failure and retry only with the
  same idempotency key

The full machine-readable contract is at `/openapi.yaml`.
