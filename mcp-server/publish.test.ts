import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_API_BASE_URL, readStdioConfig } from './src/config'

/**
 * MCP-003: @scholarcal/mcp is publish-ready (name, version, files, license,
 * README, mcpName) and mcp-server/server.json lists the hosted endpoint for the
 * official MCP Registry. Publishing runs from the manual publish-npm workflow.
 */

const dir = join(process.cwd(), 'mcp-server')
const read = (file: string) => readFileSync(join(dir, file), 'utf8')
const pkg = JSON.parse(read('package.json'))
const server = JSON.parse(read('server.json'))

describe('MCP-003 publish-ready MCP package and registry entry', () => {
  it('TC-MCP-003-01: package.json can be published as a public scoped package', () => {
    expect(pkg.name).toBe('@scholarcal/mcp')
    expect(pkg.private).toBeUndefined()
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(pkg.license).toBe('MIT')
    expect(pkg.publishConfig).toEqual({ access: 'public' })
    expect(pkg.bin['scholarcal-mcp']).toBe('dist/mcp-server/src/index.js')
    expect(pkg.files).toEqual(expect.arrayContaining([
      'dist/mcp-server/src/**/*.js',
      'dist/packages/scholarcal-mcp-tools/src/**/*.js',
      'README.md',
      'LICENSE',
    ]))
    expect(pkg.scripts.prepublishOnly).toBe('npm run build')
    // The build must not depend on the private monorepo's root node_modules.
    expect(pkg.devDependencies['@types/node']).toBeDefined()
    const tsconfig = JSON.parse(read('tsconfig.json'))
    expect(tsconfig.compilerOptions.paths.zod).toEqual(['node_modules/zod'])
    expect(tsconfig.compilerOptions.paths['@modelcontextprotocol/sdk/*']).toEqual(['node_modules/@modelcontextprotocol/sdk/dist/esm/*'])
    expect(existsSync(join(dir, 'LICENSE'))).toBe(true)
    expect(read('LICENSE')).toContain('MIT License')
  })

  it('TC-MCP-003-02: server.json lists the hosted endpoint under the same name as mcpName', () => {
    expect(server.$schema).toMatch(/^https:\/\/static\.modelcontextprotocol\.io\/schemas\/.+\/server\.schema\.json$/)
    expect(server.name).toMatch(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/)
    expect(server.name).toBe(pkg.mcpName)
    expect(server.version).toBe(pkg.version)
    expect(server.description.length).toBeLessThanOrEqual(100)
    expect(server.remotes).toEqual([
      expect.objectContaining({ type: 'streamable-http', url: 'https://scholarcal.com/api/mcp' }),
    ])
    const auth = server.remotes[0].headers.find((header: { name: string }) => header.name === 'Authorization')
    expect(auth).toMatchObject({ isRequired: true, isSecret: true, value: 'Bearer {api_key}' })
    // A packages entry would make the registry check npm before it is published.
    expect(server.packages).toBeUndefined()
  })

  it('TC-MCP-003-03: the README leads with the hosted endpoint and says the package is published on npm', () => {
    const readme = read('README.md').replace(/\s+/g, ' ')
    expect(readme).toContain('https://scholarcal.com/api/mcp')
    expect(readme).toContain('published on npm')
    expect(readme).not.toContain('not published yet')
    expect(readme).toContain('npx -y @scholarcal/mcp')
    expect(readme.indexOf('Remote (recommended)')).toBeLessThan(readme.indexOf('Local stdio'))
  })

  it('TC-MCP-003-04: the stdio server defaults to production and still requires an sc- key', () => {
    expect(DEFAULT_API_BASE_URL).toBe('https://scholarcal.com')
    expect(readStdioConfig({ SCHOLARCAL_API_KEY: 'sc-abc' })).toEqual({ apiBaseUrl: 'https://scholarcal.com', apiKey: 'sc-abc' })
    expect(readStdioConfig({ SCHOLARCAL_API_KEY: 'sc-abc', SCHOLARCAL_API_BASE_URL: 'http://localhost:3001/' }).apiBaseUrl).toBe('http://localhost:3001')
    expect(() => readStdioConfig({})).toThrow(/SCHOLARCAL_API_KEY/)
    expect(() => readStdioConfig({ SCHOLARCAL_API_KEY: 'not-a-key' })).toThrow(/sc-/)
  })
})
