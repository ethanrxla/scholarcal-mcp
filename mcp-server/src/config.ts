import { loadCredentials } from './credentials.js'

/**
 * MCP-003: the published stdio server talks to production unless told
 * otherwise. Developers point it at a local app with SCHOLARCAL_API_BASE_URL.
 * API-016: a downloaded key file (SCHOLARCAL_CREDENTIALS_FILE) or the exported
 * env values are read through loadCredentials.
 */
export const DEFAULT_API_BASE_URL = 'https://scholarcal.com'

export type StdioConfig = { apiBaseUrl: string; apiKey: string }

export function readStdioConfig(env: Record<string, string | undefined>): StdioConfig {
  const trimmed = { ...env, SCHOLARCAL_API_KEY: env.SCHOLARCAL_API_KEY?.trim() || undefined }
  const { baseUrl, apiKey } = loadCredentials(trimmed)
  return { apiBaseUrl: (baseUrl.trim() || DEFAULT_API_BASE_URL).replace(/\/+$/, ''), apiKey }
}
