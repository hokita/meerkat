import { localApiDeps } from '../local-api.js'
import { runCli } from './run.js'

process.exitCode = await runCli(process.argv.slice(2), {
  ...localApiDeps(process.env),
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
})
