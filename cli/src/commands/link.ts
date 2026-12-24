import { parseArgs } from 'node:util'
import { withHarness } from '../harness-client.js'
import { tilde } from '../files.js'
import { installPackages, readPlugin } from '../plugin.js'
import { installProgram, readProgram } from '../program.js'
import { startProgress } from '../progress.js'
import { installCmodPlugin, setOptions } from './install.js'
import { setupInTerminal } from './setup.js'

export const summary = 'Load a checkout in the Claude Code sessions that work in it.'

export const help = `Usage: cmod link [path]

${summary}

Loads the checkout at path (default: the current folder) in the Claude Code
sessions that work in it, the running ones at their next /reload-plugins, in
place of the installed mod. Every other session keeps the installed release. Installs the
cmod plugin when Claude Code lacks it, unless the checkout is cmod itself. Then
installs the checkout's packages, builds the program cli/ declares and links it
into cmod's programs folder and ~/.local/bin, and lists the checkout in the
marketplace cmod keeps in the checkout's parent folder, at
.claude-plugin/marketplace.json beside the cmod plugin, and declares that
marketplace in the parent folder's .claude/settings.local.json, so the
settings.json you share between computers holds no path of this one. It
installs the checkout from that marketplace through Claude Code, and turns off
the installed copy of the mod, both with --scope local in the checkout's folder,
so only that project loads the checkout, and runs the checkout's install step.
When Claude Code holds no copy of the mod, it installs the release the mod's
repository publishes for every other session, and when the mod publishes none
it keeps the checkout on for every session and says so.
A mod in the same folder that lists the checkout in its plugin.json
dependencies moves with it: its installed release loads for every other session,
and the checkout loads only in its own folder, where cmod also installs the
checkout it depends on. cmod link refuses, naming that mod, when it publishes no
release. cmod unlink of the checkout unlinks that mod too.
Once a change builds, every session running the old build of that mod offers
Reload, 35 seconds after the last change and between turns. cmod reloads no
session by itself. To test a build in one session
alone, with nothing installed, run cmod sessions start --plugin-dir <path>
instead.

Options:
  --option key=value    Set one of the mod's options, as /config does. Repeat it for each option`

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { option: { type: 'string', multiple: true } } })
  if (positionals.length > 1) throw new Error(`cmod link takes at most one path.\n\n${help}`)
  const plugin = await readPlugin(positionals[0] ?? '.')
  const progress = startProgress()
  if (plugin.name !== 'cmod') await installCmodPlugin(progress)

  progress.step(`Installing packages for ${plugin.name}`)
  if (await installPackages(plugin)) progress.succeed(`Installed packages for ${plugin.name}`)
  else progress.succeed(`${plugin.name} has no package.json, so it has no packages to install`)

  const program = await readProgram(plugin)
  if (program !== undefined) await installProgram(program, plugin.version, progress)

  progress.step(`Linking ${tilde(plugin.root)}`)
  const linked = await withHarness('cmod link', (harness) => harness.link({ path: plugin.root }))
  const { id } = linked
  const isEverywhere = linked.project === null
  progress.succeed(`Linked ${tilde(plugin.root)} as ${id}`)
  if (values.option !== undefined) await setOptions({ id, installPath: plugin.root }, values.option, progress)

  const code = await setupInTerminal(plugin, progress)
  if (code === 0) progress.note(isEverywhere ? `${plugin.name} publishes no release for other sessions to run, so every Claude Code session loads it from ${tilde(plugin.root)}. Once a change you save builds, every session running the old build offers Reload, and none reloads by itself. Run cmod link again once ${plugin.name} publishes one, and it installs that release for them.` : `Claude Code sessions that work in ${tilde(plugin.root)} load ${plugin.name} from it, and every other session keeps the installed release. Once a change you save builds, every session running the old build of ${plugin.name} offers Reload, and none reloads by itself. To test a build in one session with nothing installed, run cmod sessions start --plugin-dir ${tilde(plugin.root)}.`)
  return code
}
