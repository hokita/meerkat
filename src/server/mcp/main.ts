import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { localClientDeps } from '../tickets/client.js'
import { createMeerkatMcpServer } from './tools.js'

await createMeerkatMcpServer(localClientDeps(process.env)).connect(new StdioServerTransport())
