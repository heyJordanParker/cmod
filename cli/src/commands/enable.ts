import { parseArgs } from 'node:util'
import { withHarness } from '../harness-client.js'
import { startProgress } from '../progress.js'

export const summary = 'Turn a plugin on in Claude Code.'

export const help = `Usage: cmod enable <name>

${summary}

Turns the plugin on through Claude Code, as /plugin does, and every running
session loads it. A mod keeps its setup while it is off, so turning it on runs
nothing.`

export function run(argv: string[]): Promise<number> {
  return switchPlugin('enable', argv, help)
}

export async function switchPlugin(action: 'enable' | 'disable', argv: string[], usage: string): Promise<number> {
  const { positionals } = parseArgs({ args: argv, allowPositionals: true, options: {} })
  if (positionals.length !== 1) throw new Error(`cmod ${action} takes one name.\n\n${usage}`)
  const name = positionals[0] as string
  return withHarness(`cmod ${action}`, async (harness) => {
    const named = (await harness.plugins()).filter((plugin) => plugin.name === name || plugin.id === name)
    const matching = named.filter((plugin) => plugin.origin !== 'builtIn')
    const linked = matching.find((plugin) => plugin.origin === 'linked')
    if (linked !== undefined) throw new Error(`${linked.id} is linked from ${linked.folder?.path}, so Claude Code loads it in the sessions that work in its folder. cmod unlink stops loading it.`)
    const installed = matching[0] ?? named[0]
    if (installed === undefined) throw new Error(`No installed plugin is named ${name}. cmod list shows the installed plugins.`)

    const progress = startProgress()
    const word = action === 'enable' ? 'on' : 'off'
    progress.step(`Turning ${installed.id} ${word}`)
    await harness.changePlugin({ type: action, plugin: installed })
    progress.succeed(`Turned ${installed.id} ${word} in Claude Code and every running session.`)
    return 0
  })
}
