import { parseArgs } from 'node:util'
import { isCombo } from '@cmodjs/core/src/hotkeys.js'
import { hotkeyCommand, readRecord, storeFolder, writeRecord } from '@cmodjs/core/src/records.js'
import { installedPlugins, modHotkeys, readHarness, withHarness } from '../harness-client.js'
import { readText, writeAtomically } from '../files.js'
import { readPlugin, type Plugin } from '../plugin.js'
import { modLock, takeLock } from '../store.js'

export const summary = "List a mod's hotkeys, bind one to another combo, or put one back on its default, as Settings does."

export const help = `Usage: cmod hotkeys list <mod | plugin-root>
       cmod hotkeys set <mod | plugin-root> <hotkey> <combo>
       cmod hotkeys reset <mod | plugin-root> <hotkey>

${summary}

list prints each hotkey of the mod, one per line, with the combo it has now,
or none, its title, and its default combo. reset binds a hotkey to its default
combo again, or takes its combo off when it has no default.

set binds the hotkey <hotkey> of an installed mod to <combo> in Claude Code's
keybindings.json, such as cmod hotkeys set my-mod toggle ctrl+e, and takes its
old combo off. A plugin root holds a "/", such as ./my-mod, so a mod Claude
Code loads with --plugin-dir, which has no install record, binds its hotkeys
too. A combo is one or two of ctrl, alt, shift, and meta in that order, then
a key. A combo that already runs something else stays as it is, and the
command fails. The new combo works at once, and an update of the mod keeps it.`

export async function run(argv: string[]): Promise<number> {
  const { positionals } = parseArgs({ args: argv, allowPositionals: true, options: {} })
  const [action, argument = '', hotkey = '', combo = ''] = positionals
  const counts: Readonly<Record<string, number>> = { list: 2, set: 4, reset: 3 }
  if (action === undefined || counts[action] !== positionals.length) throw new Error(`cmod hotkeys takes list and a mod, set, a mod, one of its hotkeys, and a combo, or reset, a mod, and one of its hotkeys.\n\n${help}`)
  if (action === 'set' && !isCombo(combo)) throw new Error(`${combo} is not a combo. Give one or two of ctrl, alt, shift, meta in that order, then a key, such as ctrl+q or ctrl+shift+k.`)
  const plugin = await readPlugin(argument.includes('/') ? argument : await installedRoot(argument))
  if (action === 'list') {
    const bound = new Map((await readHarness('cmod hotkeys', (harness) => harness.hotkeys())).map(({ combo, command }) => [command, combo]))
    for (const [name, { title, default: initial }] of Object.entries(plugin.steps.hotkeys ?? {})) process.stdout.write(`${name}  ${bound.get(hotkeyCommand(plugin.name, name)) ?? 'none'}  ${title}${initial === undefined ? '' : `  (default ${initial})`}\n`)
    return 0
  }
  const lock = await takeLock(modLock(plugin.name))
  try {
    if (action === 'set') await rebind(plugin, hotkey, combo)
    else await reset(plugin, hotkey)
  } finally {
    await lock[Symbol.asyncDispose]()
  }
  return 0
}

async function installedRoot(name: string): Promise<string> {
  const root = (await readRecord(readText, storeFolder(process.env), name))?.root ?? (await installedPlugins()).find((plugin) => plugin.name === name)?.installPath
  if (root === undefined) throw new Error(`No installed mod is named ${name}. cmod list shows the mods.`)
  return root
}

async function reset(plugin: Plugin, hotkey: string): Promise<void> {
  const declared = plugin.steps.hotkeys ?? {}
  const initial = declared[hotkey]
  if (initial === undefined) throw new Error(`${plugin.name} has no hotkey ${hotkey}. Its hotkeys are: ${Object.keys(declared).join(', ') || 'none'}.`)
  if (initial.default !== undefined) return rebind(plugin, hotkey, initial.default)
  const store = storeFolder(process.env)
  const command = hotkeyCommand(plugin.name, hotkey)
  await withHarness('cmod hotkeys', async (harness) => {
    const before = await modHotkeys(harness, plugin.name)
    await harness.bindKeys({ name: plugin.name }, before.filter((key) => key.command !== command))
  })
  const record = await readRecord(readText, store, plugin.name)
  if (record !== undefined) await writeRecord(writeAtomically, store, { ...record, keys: Object.fromEntries(Object.entries(record.keys).filter(([, each]) => each !== command)) })
  process.stdout.write(`Unbound ${initial.title} for ${plugin.name}.\n`)
}

async function rebind(plugin: Plugin, hotkey: string, combo: string): Promise<void> {
  const store = storeFolder(process.env)
  const record = await readRecord(readText, store, plugin.name)
  const declared = plugin.steps.hotkeys ?? {}
  const title = declared[hotkey]?.title
  if (title === undefined) throw new Error(`${plugin.name} has no hotkey ${hotkey}. Its hotkeys are: ${Object.keys(declared).join(', ') || 'none'}.`)
  const command = hotkeyCommand(plugin.name, hotkey)
  const bound = await withHarness('cmod hotkeys', async (harness) => {
    const before = await modHotkeys(harness, plugin.name)
    const result = await harness.bindKeys({ name: plugin.name }, [...before.filter((key) => key.command !== command), { combo, command }])
    if (result.kept.some((key) => key.command === command)) {
      await harness.bindKeys({ name: plugin.name }, before)
      throw new Error(`${combo} already runs something else. Pick another combo.`)
    }
    return result.bound
  })
  if (record !== undefined) {
    const others = Object.fromEntries(Object.entries(record.keys).filter(([, each]) => each !== command))
    await writeRecord(writeAtomically, store, { ...record, keys: { ...others, ...Object.fromEntries(bound.filter((key) => key.command === command).map((key) => [key.combo, key.command])) } })
  }
  process.stdout.write(`Bound ${combo} to ${title} for ${plugin.name}.\n`)
}
