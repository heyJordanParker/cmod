import { parseArgs } from 'node:util'
import { parsePreferences, preferencesPath, storeFolder, type Preferences } from '@cmodjs/core/src/records.js'
import { readJson } from '../files.js'
import { savePreferences } from '../store.js'

export const summary = 'List what cmod itself does for all your mods, and turn one on or off, as Settings does.'

export const help = `Usage: cmod preferences [--json]
       cmod preferences set <name> <true|false>

${summary}

The list prints each preference on a line, with its name, on or off, and its
title. --json prints them as name, title, and value. set writes one to
preferences.json in the cmod store, and every session and cmod serve read it
again, such as cmod preferences set servesTailnet false.`

const titles = {
  showsInstalledModErrors: 'Show errors from installed mods',
  servesTailnet: 'Open web apps from your other devices, through Tailscale',
  servesApi: 'Let agents on your tailnet reach your sessions, with the token cmod serve status prints',
  roundsBarEnds: 'Round the ends of bars in every terminal, for a font with Nerd Font symbols.',
} satisfies Record<Exclude<keyof Preferences, 'profileServeUntil'>, string>

type Name = keyof typeof titles

const names = Object.keys(titles) as Name[]

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: 'boolean' } } })
  if (positionals.length === 0) {
    await list(values.json === true)
    return 0
  }
  const [action, given = '', value = ''] = positionals
  if (action !== 'set' || positionals.length !== 3 || values.json === true) throw new Error(`cmod preferences takes --json, or set, a preference, and true or false, not ${argv.join(' ')}.`)
  const name = names.find((each) => each === given)
  if (name === undefined) throw new Error(`No preference is named ${given}. The preferences are ${names.join(', ')}.`)
  if (value !== 'true' && value !== 'false') throw new Error(`cmod preferences set takes true or false, not ${value}.`)
  await savePreferences({ [name]: value === 'true' })
  return 0
}

async function list(isJson: boolean): Promise<void> {
  const path = preferencesPath(storeFolder(process.env))
  const saved = parsePreferences(await readJson(path), path)
  const rows = names.map((name) => ({ name, title: titles[name], value: saved[name] }))
  if (isJson) return void process.stdout.write(`${JSON.stringify(rows)}\n`)
  const width = Math.max(...names.map((name) => name.length))
  for (const { name, title, value } of rows) process.stdout.write(`${name.padEnd(width)}  ${(value ? 'on' : 'off').padEnd(3)}  ${title}\n`)
}
