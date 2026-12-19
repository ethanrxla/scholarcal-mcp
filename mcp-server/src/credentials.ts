import { readFileSync } from 'node:fs'

export function loadCredentials(env: Record<string, string | undefined>) {
  const apiKey = env.SCHOLARCAL_API_KEY
  const path = env.SCHOLARCAL_CREDENTIALS_FILE
  if (!apiKey && path) {
    // A file must never direct its bearer token to an arbitrary server.
    const baseUrl = 'https://scholarcal.com'
    try {
      const file = JSON.parse(readFileSync(path, 'utf8'))
      if (file?.base_url === baseUrl && typeof file.api_key === 'string' && /^sc-[a-f0-9]{48}$/.test(file.api_key)) {
        return { baseUrl, apiKey: file.api_key }
      }
    } catch {
      // JSON parse errors may include the plaintext input.
    }
    throw new Error('Invalid or unreadable SCHOLARCAL_CREDENTIALS_FILE')
  }

  if (!apiKey?.startsWith('sc-')) {
    throw new Error('Set SCHOLARCAL_API_KEY to an sc- API key or set SCHOLARCAL_CREDENTIALS_FILE')
  }
  return {
    apiKey,
    baseUrl: env.SCHOLARCAL_API_BASE_URL ?? env.SCHOLARCAL_BASE_URL ?? 'https://scholarcal.com',
  }
}
