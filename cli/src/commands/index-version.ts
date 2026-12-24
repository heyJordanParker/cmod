import { indexVersion } from '../history.js'
import { shardVersion } from '../shards.js'

export const summary = 'Print the versions of the conversation index this cmod reads.'

export const help = `Usage: cmod index-version

${summary} cmod install cmod@<version> asks the older cmod this before it holds it.`

export async function run(): Promise<number> {
  process.stdout.write(`${JSON.stringify({ history: indexVersion, shards: shardVersion })}\n`)
  return 0
}
