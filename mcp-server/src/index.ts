#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  createScholarCalHttpClient,
  createScholarCalMcpServer,
} from '../../packages/scholarcal-mcp-tools/src/index.js'
import { readStdioConfig } from './config.js'

const { apiBaseUrl, apiKey } = readStdioConfig(process.env)

const server = createScholarCalMcpServer(createScholarCalHttpClient({
  baseUrl: apiBaseUrl,
  apiKey,
}))

await server.connect(new StdioServerTransport())
