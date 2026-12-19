import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { buildApiKeyFile } from '../lib/auth/apiKeyFile'
import { loadCredentials } from './src/credentials'

const dir = mkdtempSync(join(tmpdir(), 'scholarcal-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const reveal = { key: 'sc-' + 'a'.repeat(48), id: 'id', scopes: ['agent:read'], created_at: '2026-12-15' }
const expected = { apiKey: reveal.key, baseUrl: 'https://scholarcal.com' }

it('API-016 accepts either download in the local MCP server', () => {
  const file = buildApiKeyFile(reveal, 'json')
  const path = join(dir, file.name)
  writeFileSync(path, file.contents, { mode: 0o600 })
  expect(loadCredentials({ SCHOLARCAL_CREDENTIALS_FILE: path })).toEqual(expected)
  const env = buildApiKeyFile(reveal, 'env').contents.trim().split('\n')
  expect(loadCredentials(Object.fromEntries(env.map(line => line.split('='))))).toEqual(expected)
})

it('keeps existing explicit credentials independent of file settings', () => {
  const env = { SCHOLARCAL_API_KEY: 'sc-local', SCHOLARCAL_CREDENTIALS_FILE: 'missing' }
  expect(loadCredentials(env)).toEqual({ apiKey: 'sc-local', baseUrl: 'https://scholarcal.com' })
  expect(loadCredentials({ ...env, SCHOLARCAL_API_BASE_URL: 'http://localhost:4000' }).baseUrl)
    .toBe('http://localhost:4000')
})

it('rejects unreadable, malformed and redirected credentials without echoing file contents', () => {
  const path = join(dir, 'bad.json')
  const read = () => loadCredentials({ SCHOLARCAL_CREDENTIALS_FILE: path })
  expect(read).toThrow(/^Invalid or unreadable SCHOLARCAL_CREDENTIALS_FILE$/)
  for (const text of [reveal.key, '{}', JSON.stringify({ api_key: reveal.key, base_url: 'https://example.org' })]) {
    writeFileSync(path, text, { mode: 0o600 })
    expect(read).toThrow(/^Invalid or unreadable SCHOLARCAL_CREDENTIALS_FILE$/)
  }
})
