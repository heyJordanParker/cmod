import { parseArgs } from 'node:util'
import type { JsonValue } from '@cmodjs/core/src/harness.js'
import { isObject, readRecord, storeFolder } from '@cmodjs/core/src/records.js'
import { readText, tilde } from '../files.js'
import { withHarness } from '../harness-client.js'

export const summary = "Change Claude Code settings for a mod, as its settings.user.update, settings.project.update, or settings.local.update does."

export const help = `Usage: cmod settings update <mod> <user|project|local> <json> [--project <folder>]

${summary}

update merges the JSON object into the user, project, or local Claude Code
settings as a JSON Merge Patch: an object merges into the object already there,
a null removes that key, and an array or any other value replaces it. The
project and local settings are the ones of --project, the current folder when
it is left out, and mcpServers in the project settings is written to .mcp.json.
cmod keeps every other key and the file's formatting, and removing the mod
takes out each value it set that is still the same, then each object that
leaves empty.`

const sources: readonly string[] = ['user', 'project', 'local']

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { project: { type: 'string' } } })
  const [action, ...rest] = positionals
  const given = action === 'update' ? rest : positionals
  if (given.length !== 3) throw new Error(`cmod settings takes update, a mod, user, project, or local, and a JSON object.\n\n${help}`)
  const [name, source, json] = given as [string, string, string]
  if (!sources.includes(source)) throw new Error(`"${source}" is not a settings source. Use user, project, or local.`)
  const changed = parsedObject(json)
  const record = await readRecord(readText, storeFolder(process.env), name)
  if (record === undefined) throw new Error(`${name} is not set up. Run cmod install ${name} first.`)
  const project = values.project ?? process.cwd()
  const changes = Object.entries(changed).map(([key, value]) => ({ key, value: value as JsonValue, in: source as 'user' | 'project' | 'local', project: { path: project } }))
  const files = await withHarness('cmod settings', (harness) => harness.changeSettings({ name }, changes))
  for (const [index, { path }] of files.entries()) process.stdout.write(`Changed ${(changes[index] as { key: string }).key} in ${tilde(path)} for ${name}.\n`)
  return 0
}

function parsedObject(json: string): Record<string, unknown> {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch (error) {
    throw new Error(`${json} is not JSON. Pass the settings as a JSON object, such as '{"cleanupPeriodDays":365}'.`, { cause: error })
  }
  if (!isObject(value) || Object.keys(value).length === 0) throw new Error(`${json} is not a JSON object with at least one setting, such as '{"cleanupPeriodDays":365}'.`)
  return value
}
