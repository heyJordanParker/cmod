import { parseArgs } from 'node:util'
import { modList } from '../harness-client.js'

export const summary = 'List every plugin Claude Code has, and what cmod set up.'

export const help = `Usage: cmod list [--json]

${summary}

Lists every plugin Claude Code has installed or linked, with its version, and
each plugin built into Claude Code, which updates with Claude Code itself. A
mod shows whether cmod set it up, and any other plugin shows whether Claude
Code enabled it. A plugin Claude Code turned off shows why. Also lists every
mod Claude Code removed whose uninstall step has not run yet.

A mod that runs a program as a service of this computer, for a program job with
isService, names it.

Options:
  --json  Print the list as JSON, with each plugin's folder, the one it runs
          from, each mod's dataFolder, the one mod.dataFolder names, the
          services of a mod that runs programs as services of this computer, the
          dependencies Claude Code turned each plugin off for, because they are
          older than the plugin needs, whether it is on, linked, or removed, its
          hotkeys and web apps, when a linked checkout last changed, why it does
          not build, why it is off until cmod update cmod, and why its uninstall
          step failed`

export async function run(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, allowPositionals: false, options: { json: { type: 'boolean', default: false } } })
  const rows = await modList(process.cwd())

  if (values.json) {
    process.stdout.write(`${JSON.stringify(rows)}\n`)
    return 0
  }
  if (rows.length === 0) {
    process.stdout.write('No plugins. cmod install <owner/repo> installs one, and cmod new <name> starts a mod.\n')
    return 0
  }
  const nameWidth = Math.max(4, ...rows.map((row) => row.name.length))
  const versionWidth = Math.max(7, ...rows.map((row) => row.version.length))
  process.stdout.write(`${'NAME'.padEnd(nameWidth)}  ${'VERSION'.padEnd(versionWidth)}  STATE\n`)
  for (const row of rows) process.stdout.write(`${row.name.padEnd(nameWidth)}  ${row.version.padEnd(versionWidth)}  ${row.state}\n`)
  return 0
}
