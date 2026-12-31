import { McpServer } from '@modelcontextprotocol/server'
import type { LocalApiDeps } from '../local-api.js'
import { registerTicketTools } from './ticket-tools.js'
import { registerWaitingTools } from './waiting-tools.js'

const SERVER_INFO = { name: 'meerkat', version: '0.1.0' }

export function createMeerkatMcpServer(deps: LocalApiDeps): McpServer {
  const server = new McpServer(SERVER_INFO)
  registerTicketTools(server, deps)
  registerWaitingTools(server, deps)
  return server
}
