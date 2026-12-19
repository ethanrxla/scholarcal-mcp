import { afterEach, describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import {
  createScholarCalHttpClient,
  createScholarCalMcpServer,
  type ScholarCalToolClient,
} from './index'

const closeCallbacks: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(closeCallbacks.splice(0).map((close) => close()))
})

async function connectedClient(toolClient: ScholarCalToolClient) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createScholarCalMcpServer(toolClient)
  const client = new Client({ name: 'scholarcal-test', version: '1.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  closeCallbacks.push(async () => {
    await client.close()
    await server.close()
  })
  return client
}

describe('ScholarCal MCP tool registry', () => {
  it('exposes the same personal-planning, execution, status, and undo contract', async () => {
    const client = await connectedClient(vi.fn().mockResolvedValue({
      content: [{ type: 'text', text: '{}' }],
    }))
    const result = await client.listTools()
    expect(result.tools.map((tool) => tool.name)).toEqual(expect.arrayContaining([
      'get_planning_context',
      'schedule_with_assistant',
      'get_workflow',
      'undo_workflow',
      'create_event',
      'list_availability',
    ]))
  })

  it('maps planning context inputs to the stable public API', async () => {
    const toolClient = vi.fn().mockResolvedValue({
      content: [{ type: 'text', text: '{"success":true}' }],
    })
    const client = await connectedClient(toolClient)
    await client.callTool({
      name: 'get_planning_context',
      arguments: {
        start: '2026-07-22T00:00:00.000Z',
        end: '2026-07-25T00:00:00.000Z',
        query: 'pack before Tuesday',
      },
    })
    expect(toolClient).toHaveBeenCalledWith(
      '/api/public/v1/context?start=2026-07-22T00%3A00%3A00.000Z&end=2026-07-25T00%3A00%3A00.000Z&query=pack+before+Tuesday',
      { method: 'GET' },
    )
  })

  it('requires a UUID idempotency key for assistant scheduling', async () => {
    const toolClient = vi.fn()
    const client = await connectedClient(toolClient)
    const result = await client.callTool({
      name: 'schedule_with_assistant',
      arguments: { message: 'Schedule homework', idempotency_key: 'retry-me' },
    })
    expect(result.isError).toBe(true)
    expect(toolClient).not.toHaveBeenCalled()
  })
})

describe('ScholarCal MCP calendar + event management tools', () => {
  const ok = () => vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{"success":true}' }] })
  const EVENT_ID = '11111111-1111-1111-1111-111111111111'

  it('lists the calendar and event management tools', async () => {
    const client = await connectedClient(ok())
    const names = (await client.listTools()).tools.map((tool) => tool.name)
    expect(names).toEqual(expect.arrayContaining([
      'list_calendars', 'create_calendar', 'list_events', 'update_event', 'delete_event',
    ]))
  })

  it('maps each tool to its public REST route', async () => {
    const toolClient = ok()
    const client = await connectedClient(toolClient)
    await client.callTool({ name: 'list_calendars', arguments: {} })
    await client.callTool({ name: 'create_calendar', arguments: { name: 'Business' } })
    await client.callTool({
      name: 'list_events',
      arguments: { start: '2026-07-22T00:00:00.000Z', end: '2026-07-29T00:00:00.000Z', calendar_id: 'personal' },
    })
    await client.callTool({ name: 'update_event', arguments: { event_id: EVENT_ID, title: 'Renamed', calendar_id: 'personal' } })
    await client.callTool({ name: 'delete_event', arguments: { event_id: EVENT_ID } })
    expect(toolClient.mock.calls).toEqual([
      ['/api/public/v1/calendars', { method: 'GET' }],
      ['/api/public/v1/calendars', { method: 'POST', body: JSON.stringify({ name: 'Business' }) }],
      ['/api/public/v1/events?start=2026-07-22T00%3A00%3A00.000Z&end=2026-07-29T00%3A00%3A00.000Z&calendar_id=personal', { method: 'GET' }],
      [`/api/public/v1/events/${EVENT_ID}`, { method: 'PATCH', body: JSON.stringify({ title: 'Renamed', calendar_id: 'personal' }) }],
      [`/api/public/v1/events/${EVENT_ID}`, { method: 'DELETE' }],
    ])
  })

  it('create_event forwards calendar_id and recurrence_rule', async () => {
    const toolClient = ok()
    const client = await connectedClient(toolClient)
    await client.callTool({
      name: 'create_event',
      arguments: {
        title: 'Outreach',
        start_time: '2026-07-22T23:00:00.000Z',
        end_time: '2026-07-23T01:00:00.000Z',
        calendar_id: '33333333-3333-3333-3333-333333333333',
        recurrence_rule: 'FREQ=WEEKLY;COUNT=8',
      },
    })
    const [path, init] = toolClient.mock.calls[0]
    expect(path).toBe('/api/public/v1/events')
    expect(JSON.parse(init.body)).toMatchObject({
      calendar_id: '33333333-3333-3333-3333-333333333333',
      recurrence_rule: 'FREQ=WEEKLY;COUNT=8',
    })
  })

  it('get_planning_context forwards a day_start/day_end window', async () => {
    const toolClient = ok()
    const client = await connectedClient(toolClient)
    await client.callTool({ name: 'get_planning_context', arguments: { day_start: 8, day_end: 25 } })
    expect(toolClient).toHaveBeenCalledWith('/api/public/v1/context?day_start=8&day_end=25', { method: 'GET' })
  })

  it('rejects a non-UUID event id before calling the API', async () => {
    const toolClient = ok()
    const client = await connectedClient(toolClient)
    const result = await client.callTool({ name: 'delete_event', arguments: { event_id: 'evt-1' } })
    expect(result.isError).toBe(true)
    expect(toolClient).not.toHaveBeenCalled()
  })
})

describe('createScholarCalHttpClient', () => {
  it('never puts the API key in the URL and marks upstream failures as tool errors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: 'Conflict', conflicts: [{ id: 'busy' }] }),
      { status: 409, headers: { 'Content-Type': 'application/json' } },
    ))
    const client = createScholarCalHttpClient({
      baseUrl: 'https://scholarcal.com',
      apiKey: 'sc-super-secret',
      fetchImpl,
    })
    const result = await client('/api/public/v1/events', {
      method: 'POST',
      body: JSON.stringify({ title: 'Test' }),
    })

    const [url, init] = fetchImpl.mock.calls[0]
    expect(String(url)).toBe('https://scholarcal.com/api/public/v1/events')
    expect(String(url)).not.toContain('sc-super-secret')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sc-super-secret')
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toMatchObject({ status: 409, error: 'Conflict' })
  })
})

describe('ScholarCal MCP knowledge tools (API-012, API-013)', () => {
  const ok = () => vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{"success":true}' }] })
  const MEETING_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

  it('TC-KNW-MCP-01: lists search_knowledge and find_related as read-only tools', async () => {
    const client = await connectedClient(ok())
    const tools = (await client.listTools()).tools
    for (const name of ['search_knowledge', 'find_related']) {
      const tool = tools.find((candidate) => candidate.name === name)
      expect(tool, name).toBeDefined()
      expect(tool!.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    }
  })

  it('TC-KNW-MCP-02: maps search_knowledge and find_related to the public REST routes', async () => {
    const toolClient = ok()
    const client = await connectedClient(toolClient)
    await client.callTool({
      name: 'search_knowledge',
      arguments: { query: 'what did Golden say about the grant', types: ['meeting_transcript', 'email'], since: '2026-11-01T00:00:00Z', limit: 5 },
    })
    await client.callTool({ name: 'search_knowledge', arguments: { query: 'budget' } })
    await client.callTool({
      name: 'find_related',
      arguments: { source_type: 'meeting_summary', source_id: MEETING_ID, types: ['calendar_event'], limit: 3 },
    })
    expect(toolClient.mock.calls).toEqual([
      ['/api/public/v1/search?q=what+did+Golden+say+about+the+grant&types=meeting_transcript%2Cemail&since=2026-11-01T00%3A00%3A00Z&limit=5', { method: 'GET' }],
      ['/api/public/v1/search?q=budget', { method: 'GET' }],
      [`/api/public/v1/related?source_type=meeting_summary&source_id=${MEETING_ID}&types=calendar_event&limit=3`, { method: 'GET' }],
    ])
  })

  it('TC-KNW-MCP-03: rejects an unknown source type before calling the API', async () => {
    const toolClient = ok()
    const client = await connectedClient(toolClient)
    const bad = await client.callTool({ name: 'find_related', arguments: { source_type: 'tweet', source_id: 'x' } })
    const empty = await client.callTool({ name: 'search_knowledge', arguments: { query: '' } })
    expect(bad.isError).toBe(true)
    expect(empty.isError).toBe(true)
    expect(toolClient).not.toHaveBeenCalled()
  })
})

describe('ScholarCal MCP ask_knowledge (API-014)', () => {
  const ok = () => vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{"success":true}' }] })

  it('TC-ASK-MCP-01: lists ask_knowledge as a read-only, non-idempotent tool', async () => {
    const client = await connectedClient(ok())
    const tool = (await client.listTools()).tools.find((candidate) => candidate.name === 'ask_knowledge')
    expect(tool).toBeDefined()
    expect(tool!.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: false })
  })

  it('TC-ASK-MCP-03: ask_knowledge says it needs Pro, and a Plus owner gets an UPGRADE_REQUIRED tool error naming Pro', async () => {
    const client = await connectedClient(ok())
    const tool = (await client.listTools()).tools.find((candidate) => candidate.name === 'ask_knowledge')
    expect(tool!.description).toContain('Requires the ScholarCal Pro plan')
    expect(tool!.description).not.toContain('Paid plans')
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: 'Searchable meeting, notes and calendar history is included with ScholarCal Pro. Upgrade to use it.',
      code: 'UPGRADE_REQUIRED',
      feature: 'knowledge_search',
      tier: 'pro',
      tier_name: 'Plus',
      required_plan: 'max',
      required_plan_name: 'Pro',
      upgrade_url: 'https://scholarcal.com/pricing?checkout=max_monthly&source=api',
    }), { status: 403, headers: { 'Content-Type': 'application/json' } }))
    const http = createScholarCalHttpClient({ baseUrl: 'https://scholarcal.com', apiKey: 'sc-test', fetchImpl })
    const result = await http('/api/public/v1/ask', { method: 'POST', body: JSON.stringify({ question: 'What did Golden say?' }) })
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toMatchObject({ status: 403, code: 'UPGRADE_REQUIRED', error: expect.stringContaining('ScholarCal Pro'), upgrade_url: expect.stringContaining('checkout=max_monthly') })
  })

  it('TC-ASK-MCP-02: posts the question to /api/public/v1/ask and validates input first', async () => {
    const toolClient = ok()
    const client = await connectedClient(toolClient)
    await client.callTool({ name: 'ask_knowledge', arguments: { question: 'What did Golden say I should do?', since: '2026-10-01T00:00:00Z' } })
    expect(toolClient.mock.calls).toEqual([
      ['/api/public/v1/ask', { method: 'POST', body: JSON.stringify({ question: 'What did Golden say I should do?', since: '2026-10-01T00:00:00Z' }) }],
    ])
    const empty = await client.callTool({ name: 'ask_knowledge', arguments: { question: '   ' } })
    expect(empty.isError).toBe(true)
    expect(toolClient).toHaveBeenCalledTimes(1)
  })
})

describe('ScholarCal MCP plan awareness (PRC-006, PRC-007)', () => {
  it('TC-PRC-MCP-01: get_usage is a read-only tool mapped to GET /api/public/v1/usage', async () => {
    const toolClient = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{"success":true}' }] })
    const client = await connectedClient(toolClient)
    const tools = (await client.listTools()).tools
    expect(tools.find(tool => tool.name === 'get_credits')?.annotations?.readOnlyHint).toBe(true)
    await client.callTool({ name: 'get_credits', arguments: {} })
    expect(toolClient).toHaveBeenCalledWith('/api/public/v1/credits', { method: 'GET' })
    const usage = tools.find((tool) => tool.name === 'get_usage')
    expect(usage?.annotations?.readOnlyHint).toBe(true)
    expect(tools.find((tool) => tool.name === 'search_knowledge')?.description).toContain('Pro plan')
    await client.callTool({ name: 'get_usage', arguments: {} })
    expect(toolClient).toHaveBeenCalledWith('/api/public/v1/usage', { method: 'GET' })
  })

  it('TC-PRC-MCP-02: an UPGRADE_REQUIRED response is a clear tool error with the upgrade link', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: 'Searchable meeting, notes and calendar history is included with ScholarCal Pro. Upgrade to use it.',
      code: 'UPGRADE_REQUIRED',
      feature: 'knowledge_search',
      tier: 'pro',
      tier_name: 'Plus',
      required_plan: 'max',
      required_plan_name: 'Pro',
      upgrade_url: 'https://scholarcal.com/pricing?checkout=max_monthly&source=api',
    }), { status: 403, headers: { 'Content-Type': 'application/json' } }))
    const http = createScholarCalHttpClient({ baseUrl: 'https://scholarcal.com', apiKey: 'sc-test', fetchImpl })
    const result = await http('/api/public/v1/search?q=x', { method: 'GET' })
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toMatchObject({
      status: 403,
      code: 'UPGRADE_REQUIRED',
      error: expect.stringContaining('ScholarCal Pro'),
      upgrade_url: 'https://scholarcal.com/pricing?checkout=max_monthly&source=api',
      tier_name: 'Plus',
    })
    expect(String(result.structuredContent?.hint)).toContain('do not retry')
  })

  it('TC-PRC-MCP-03: a QUOTA_EXCEEDED response carries remaining and reset_at', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: 'Weekly AI scheduling calls allowance used',
      code: 'QUOTA_EXCEEDED',
      remaining: 0,
      reset_at: '2026-11-23T00:00:00.000Z',
      upgrade_url: 'https://scholarcal.com/pricing?checkout=pro_monthly&source=api',
    }), { status: 402, headers: { 'Content-Type': 'application/json' } }))
    const http = createScholarCalHttpClient({ baseUrl: 'https://scholarcal.com', apiKey: 'sc-test', fetchImpl })
    const result = await http('/api/public/v1/assistant/schedule', { method: 'POST', body: '{}' })
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toMatchObject({ status: 402, code: 'QUOTA_EXCEEDED', remaining: 0, reset_at: '2026-11-23T00:00:00.000Z' })
  })
})

describe('ScholarCal MCP companion recording requests (CMP-REC-005)', () => {
  it('TC-CMP-REC-MCP-01: request_companion_recording posts to the companion request route; status is a read-only tool', async () => {
    const toolClient = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{"status":"pending"}' }] })
    const client = await connectedClient(toolClient)
    const tools = (await client.listTools()).tools
    const request = tools.find((tool) => tool.name === 'request_companion_recording')
    expect(request?.description).toContain('You never record anything yourself')
    expect(request?.description).toContain('NO_COMPANION')
    expect(tools.find((tool) => tool.name === 'get_companion_recording_request')?.annotations?.readOnlyHint).toBe(true)
    await client.callTool({ name: 'request_companion_recording', arguments: { title: 'Design review', requester: 'Warden' } })
    expect(toolClient).toHaveBeenCalledWith('/api/public/v1/companion/recording-requests', {
      method: 'POST', body: JSON.stringify({ title: 'Design review', requester: 'Warden' }),
    })
    await client.callTool({ name: 'get_companion_recording_request', arguments: { id: '00000000-0000-4000-8000-000000000001' } })
    expect(toolClient).toHaveBeenLastCalledWith('/api/public/v1/companion/recording-requests/00000000-0000-4000-8000-000000000001', { method: 'GET' })
  })
})

describe('ScholarCal MCP verified machines (DEV-022, DEV-024)', () => {
  it('TC-DEV-024-MCP-01: list_devices is a read-only tool mapped to GET /api/public/v1/devices', async () => {
    const toolClient = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{"devices":[]}' }] })
    const client = await connectedClient(toolClient)
    const tool = (await client.listTools()).tools.find((candidate) => candidate.name === 'list_devices')
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(tool?.description).toMatch(/online/)
    await client.callTool({ name: 'list_devices', arguments: {} })
    expect(toolClient).toHaveBeenCalledWith('/api/public/v1/devices', { method: 'GET' })
  })

  it('TC-DEV-022-MCP-01: the conversation label rides along as a header, never in place of the key', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    const http = createScholarCalHttpClient({ baseUrl: 'https://scholarcal.com', apiKey: 'sc-device', fetchImpl, conversationLabel: 'claude-code-4f2a1c' })
    await http('/api/public/v1/devices', { method: 'GET' })
    const headers = fetchImpl.mock.calls[0][1].headers
    expect(headers).toMatchObject({ Authorization: 'Bearer sc-device', 'X-ScholarCal-Conversation': 'claude-code-4f2a1c' })
    const plain = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    await createScholarCalHttpClient({ baseUrl: 'https://scholarcal.com', apiKey: 'sc-x', fetchImpl: plain })('/x', { method: 'GET' })
    expect(plain.mock.calls[0][1].headers).not.toHaveProperty('X-ScholarCal-Conversation')
  })
})

describe('ScholarCal MCP machine messages (DEV-030)', () => {
  it('TC-DEV-030-MCP-01: send_device_message and get_device_message map to /api/public/v1/devices/messages', async () => {
    const toolClient = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{}' }] })
    const client = await connectedClient(toolClient)
    const tools = (await client.listTools()).tools
    const send = tools.find((tool) => tool.name === 'send_device_message')
    expect(send?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    expect(send?.description).toMatch(/no confirmation/)
    expect(tools.find((tool) => tool.name === 'get_device_message')?.annotations?.readOnlyHint).toBe(true)
    await client.callTool({ name: 'send_device_message', arguments: { to: 'legion', message: 'Run the tests', runtime: 'codex' } })
    await client.callTool({ name: 'get_device_message', arguments: { id: '11111111-1111-4111-8111-000000000001' } })
    expect(toolClient.mock.calls).toEqual([
      ['/api/public/v1/devices/messages', { method: 'POST', body: JSON.stringify({ to: 'legion', message: 'Run the tests', runtime: 'codex' }) }],
      ['/api/public/v1/devices/messages?id=11111111-1111-4111-8111-000000000001', { method: 'GET' }],
    ])
  })

  it('TC-DEV-032-MCP-01: request_approval and get_approval map to /api/public/v1/approvals', async () => {
    const toolClient = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{}' }] })
    const client = await connectedClient(toolClient)
    const tools = (await client.listTools()).tools
    const ask = tools.find((tool) => tool.name === 'request_approval')
    expect(ask?.description).toMatch(/one tap/)
    expect(ask?.description).toMatch(/cannot approve anything yourself/)
    const read = tools.find((tool) => tool.name === 'get_approval')
    expect(read?.annotations?.readOnlyHint).toBe(true)
    expect(read?.description).toMatch(/does not cover it/)
    await client.callTool({ name: 'request_approval', arguments: { action: 'Deploy ramwarden.com to production', detail: 'vercel deploy --prod' } })
    await client.callTool({ name: 'get_approval', arguments: { id: '11111111-1111-4111-8111-000000000001' } })
    expect(toolClient.mock.calls).toEqual([
      ['/api/public/v1/approvals', { method: 'POST', body: JSON.stringify({ action: 'Deploy ramwarden.com to production', detail: 'vercel deploy --prod' }) }],
      ['/api/public/v1/approvals?id=11111111-1111-4111-8111-000000000001', { method: 'GET' }],
    ])
  })
})

describe('HWD-009 board tools', () => {
  it('publishes the documented tools and forwards each operation through the scoped API', async () => {
    const { readFileSync } = await import('node:fs')
    const skill = readFileSync('skills/scholarcal/SKILL.md', 'utf8')
    const api = readFileSync('docs/api/scholarcal-openapi.yaml', 'utf8')
    const http = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{}' }] })
    const client = await connectedClient(http)
    const names = (await client.listTools()).tools.map(t => t.name)
    const id = '11111111-1111-4111-8111-111111111111'
    const action = { action: 'speaker.chime', params: { pattern: 'reminder' } }
    const command = { ...action, idempotency_key: 'key' }
    const binding = { ...action, device_id: id, event_id: id, offset_minutes: -5 }
    for (const [name, args] of [
      ['list_hardware_devices', {}], ['send_hardware_command', { ...command, device_id: id }],
      ['get_hardware_command', { id }], ['attach_hardware_action_to_event', binding],
    ] as const) {
      expect(names).toContain(name)
      expect(skill).toContain(name)
      expect(api).toContain(name)
      await client.callTool({ name, arguments: args })
    }
    expect(http.mock.calls.map(([path, init]) => [path, init.method, init.body && JSON.parse(init.body)])).toEqual([
      ['/api/public/v1/hardware/devices', 'GET', undefined],
      [`/api/public/v1/hardware/devices/${id}/commands`, 'POST', command],
      [`/api/public/v1/hardware/commands/${id}`, 'GET', undefined],
      ['/api/public/v1/hardware/event-actions', 'POST', binding],
    ])
  })
})

it('TC-API-NOTE-WRITE-MCP-01: creates and updates notes through the scoped public routes', async () => {
  const toolClient = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{}' }] })
  const client = await connectedClient(toolClient)
  const noteId = '00000000-0000-4000-8000-000000000001'
  const fields = { title: 'Algorithms', markdown: '# Exam prep', course_name: 'CS', tags: ['exam'] }
  await client.callTool({ name: 'create_note', arguments: { ...fields, pinned: true } })
  expect(toolClient).toHaveBeenLastCalledWith('/api/public/v1/notes', {
    method: 'POST', body: JSON.stringify({ ...fields, is_pinned: true }),
  })

  const content = { type: 'doc', content: [{ type: 'paragraph' }] }
  await client.callTool({ name: 'update_note', arguments: {
    note_id: noteId, expected_version: 1, content_json: content, pinned: false,
  } })
  expect(toolClient).toHaveBeenLastCalledWith('/api/public/v1/notes/' + noteId, {
    method: 'PATCH', body: JSON.stringify({ expected_version: 1, content_json: content, is_pinned: false }),
  })
})

it('TC-STD-010-MCP-01: send_flashcards passes cards and the bubble request to the public route', async () => {
  const toolClient = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: '{}' }] })
  const client = await connectedClient(toolClient)
  const input = { title: 'Midterm', course: 'CS', cards: [{ q: 'Runtime?', a: 'O(n)', source: 'Lecture 2', topic: 'Lists' }], open_on_companion: true }
  await client.callTool({ name: 'send_flashcards', arguments: input })
  expect(toolClient).toHaveBeenCalledWith('/api/public/v1/companion/flashcard-decks', {
    method: 'POST', body: JSON.stringify(input),
  })
})
