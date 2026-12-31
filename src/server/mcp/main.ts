import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { localApiDeps } from '../local-api.js'
import { createMeerkatMcpServer } from './tools.js'

await createMeerkatMcpServer(localApiDeps(process.env)).connect(new StdioServerTransport())
