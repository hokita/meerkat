import { localClientDeps } from '../tickets/client.js'
import { runCli } from './ticket.js'

process.exitCode = await runCli(process.argv.slice(2), {
  ...localClientDeps(process.env),
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
})
