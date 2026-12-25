import { existsSync, realpathSync } from 'node:fs'
import { userInfo } from 'node:os'
import { copyFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { formatEvent, hotkeyBindings, hotkeyCommand, isAtLeast, isProgramNewer, marketplaceOf, programModifiedMs, readRecord, recordPath, scriptPaths, scriptsSha256, storeFolder, writeRecord, type RunnerEvent } from '@cmodjs/core/src/records.js'
import type { Hotkeys } from '@cmodjs/core/src/hotkeys.js'
import { formatExit, messageOf } from '@cmodjs/core/src/utils/text.js'
import { isAdapterInstalled } from '../adapters.js'
import { configRoot, installedPlugins, isLinked, modHotkeys, turnOnUpdates, withHarness, type InstalledPlugin } from '../harness-client.js'
import { readPlugin, type Plugin } from '../plugin.js'
import { runStep } from '../process.js'
import { DownloadFailed, fetchProgram, folderEnvironment, moveDownloads, programOf, programsFolder, programSteps, refuseThisMachine, removeData, removeProgram, restoreProgram } from '../program.js'
import { home, ifMissing, listFiles, readLink, readText, writeAtomically } from '../files.js'
import { startProgress, type Progress } from '../progress.js'
import { approvals, approve, modLock, revokeApprovals, storePath, takeLock } from '../store.js'
import { SessionId } from '@cmodjs/core/src/ids.js'

export const summary = "Run a mod's install step and record it."

export const help = `Usage: cmod setup <plugin-root> [--events]

${summary}

Refuses a machine its package.json "os" and "cpu" leave out. Downloads
the program its package.json "cmod.program" names, which Claude Code
then runs by its name, or builds it from the checkout's cli/ when cmod link
loaded the mod, and links it into ~/.local/bin for a terminal,
runs the mod's install step from its package.json "cmod" key,
saves its uninstall step, binds the default combos its "cmod.hotkeys" declares in
Claude Code's keybindings.json, and records the mod as set up. Linking a new
version of the program stops its running copy, as cmod program describes, so the
copy's next holder, or its service, starts the new program. A hotkey you
rebound keeps your combo, and a combo you already bound to something else
stays yours, and the setup prints the line to add. An unchanged mod runs
nothing. The copy it sets up is the one Claude Code installed, the cmod link
checkout or the enabled copy claude plugin list names, whatever folder it is
given, so a session still running an older copy never sets the computer back
to it. The folder given is set up only when Claude Code lists no copy of the
mod, as for a --plugin-dir mod. The record names the session and the process
that asked. While a setup or teardown of the mod runs, another setup waits for it,
then checks the mod again. A setup whose process is gone is taken over at once.
Ctrl+C, a closed terminal, or SIGTERM while it waits or before the install step
starts stops the setup and removes what it set up. When the install step of a
mod that is not set up fails or is stopped, the setup runs the mod's uninstall
step, then removes what it set up. When the install step of an upgrade fails or
is stopped, the setup keeps the version the record names. Once the install step
has finished, the setup records the mod, then exits. Before all of that, it
links each folder still in CLAUDE_CODE_PLUGIN_DIRS, which a cmod before 4.1.0
linked, as cmod link does now, and takes it out of that list.

Options:
  --events            Print one event per line for a program to read:
                        progress <done> <total> <label>
                        log <text>
                        done <name> <version>                          exit 0
                        failed <exit code>\\t<what failed>               exit 1
  --consent <sha256>  Ignored. A mod built on @cmodjs/core 4 passes it after a
                      needs-consent line, which this cmod never prints`

type SetupState = { readonly sha256: string; readonly isCurrent: boolean; readonly approving: readonly string[]; readonly updates: string | undefined }

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { events: { type: 'boolean', default: false }, consent: { type: 'string' } },
  })
  if (positionals.length !== 1) throw new Error(`cmod setup takes one plugin root.\n\n${help}`)
  const folder = positionals[0] as string
  if (values.events) return setupWithEvents(folder)
  const plugin = await copyToSetUp(folder)
  const progress = startProgress()
  const code = await setupInTerminal(plugin, progress)
  if (code === 0) noteNextStep(plugin, progress)
  return code
}

async function copyToSetUp(folder: string): Promise<Plugin> {
  const given = await readPlugin(folder)
  const copies = await installedPlugins(home())
  const root = installedOf(copies, given.name)
  if (root !== undefined) return readPlugin(root)
  const bindsForSession = copies.some((copy) => copy.name === given.name && copy.origin === 'session') && !(await isAccountsOwn(join(await configRoot(), 'keybindings.json')))
  return given.steps.hotkeys === undefined || bindsForSession ? given : { ...given, steps: { ...given.steps, hotkeys: {} } }
}

export async function installedCopyOf(name: string): Promise<string | undefined> {
  return installedOf(await installedPlugins(home()), name)
}

const newestThenLinked = (one: InstalledPlugin, other: InstalledPlugin) => (one.version === other.version ? Number(other.isLinked) - Number(one.isLinked) : isAtLeast(one.version, other.version) ? -1 : 1)

function installedOf(copies: readonly InstalledPlugin[], name: string): string | undefined {
  const installed = copies.filter((copy) => copy.name === name && copy.origin !== 'session')
  const used = installed.filter((copy) => copy.enabled || copy.projectPath !== undefined)
  return (used.length === 0 ? installed : used).toSorted(newestThenLinked)[0]?.installPath
}

async function setupWithEvents(folder: string): Promise<number> {
  let failure: unknown
  let root = folder
  try {
    const plugin = await copyToSetUp(folder)
    root = plugin.root
    const code = await runSetup(plugin, printEvent)
    if (code === 0) printEvent({ type: 'done', name: plugin.name, version: plugin.version })
    if (code !== 1) return code
  } catch (error) {
    failure = error
    printFailure(error)
  }
  if (await isLinked(root)) printEvent({ type: 'retries', when: 'changed' })
  else if (failure instanceof DownloadFailed) printEvent({ type: 'retries', when: 'later' })
  return 1
}

export function printEvent(event: RunnerEvent): void {
  process.stdout.write(`${formatEvent(event)}\n`)
}

export function printFailure(error: unknown): number {
  printEvent({ type: 'failed', code: 1, message: messageOf(error) })
  return 1
}

export async function setupInTerminal(plugin: Plugin, progress: Progress): Promise<number> {
  using hold = holdSignals()
  const heading = `Installing ${plugin.name}`
  const failure = { code: 0, message: '' }
  if ((await checkSetup(plugin)).isCurrent) {
    progress.succeed(`${plugin.name} ${plugin.version} is already set up`)
    return 0
  }
  progress.step(heading)
  const code = await runSetup(plugin, (event) => {
    if (event.type === 'progress') progress.update(heading, event.done, event.total, event.label)
    if (event.type === 'log') progress.log(event.text)
    if (event.type === 'failed') Object.assign(failure, event)
  })
  if (code === 0) progress.succeed(`${plugin.name} ${plugin.version} is ready`)
  else if (hold.signal === undefined) progress.fail(`${failure.message} Fix the install step, then run the command again.`)
  else if (failure.code === 0) progress.fail(`Cancelled setting up ${plugin.name} on ${hold.signal}, before its install step started.`)
  else progress.fail(`Cancelled on ${hold.signal}. ${failure.message}`)
  return code
}

const heldSignals: readonly NodeJS.Signals[] = ['SIGINT', 'SIGHUP', 'SIGTERM']

export type SignalHold = { signal: NodeJS.Signals | undefined; readonly abortSignal: AbortSignal; [Symbol.dispose](): void }

const holds = new Map<SignalHold, AbortController>()

export function holdSignals(): SignalHold {
  if (holds.size === 0) for (const signal of heldSignals) process.on(signal, holdSignal)
  const held = [...holds.keys()].find((hold) => hold.signal !== undefined)?.signal
  const controller = new AbortController()
  if (held !== undefined) controller.abort()
  const hold: SignalHold = {
    signal: held,
    abortSignal: controller.signal,
    [Symbol.dispose]() {
      holds.delete(hold)
      if (holds.size > 0) return
      for (const signal of heldSignals) process.off(signal, holdSignal)
      const { signal } = hold
      if (signal !== undefined) process.once('beforeExit', () => process.kill(process.pid, signal))
    },
  }
  holds.set(hold, controller)
  return hold
}

function holdSignal(signal: NodeJS.Signals): void {
  for (const [hold, controller] of holds) {
    hold.signal ??= signal
    controller.abort()
  }
}

export function uninterruptible(argv: string[]): string[] {
  return ['sh', '-c', `trap '' ${heldSignals.map((signal) => signal.replace(/^SIG/, '')).join(' ')}; exec "$@"`, 'sh', ...argv]
}

function hotkeyApproval(name: string, combo: string): string {
  return `hotkey:${name}=${combo}`
}

async function checkSetup(plugin: Plugin): Promise<SetupState> {
  refuseThisMachine(plugin)
  const files = { read: (path: string) => readText(join(plugin.root, path)), list: (folder: string) => listFiles(join(plugin.root, folder)) }
  const { hotkeys = {}, permissions = [], ...commands } = plugin.steps
  const sha256 = await scriptsSha256(plugin.steps, files)
  const hasCommands = commands.install !== undefined || commands.uninstall !== undefined || commands.program !== undefined
  const items = [sha256, ...(hasCommands ? [await scriptsSha256(commands, files)] : []), ...Object.entries(hotkeys).flatMap(([name, { default: combo }]) => (combo === undefined ? [] : [hotkeyApproval(name, combo)])), ...permissions]
  const store = storeFolder(process.env)
  const record = await readRecord(readText, store, plugin.name)
  const modifiedMs = record === undefined ? undefined : await programModifiedMs(async (path) => (await stat(path).catch(ifMissing(undefined)))?.mtimeMs, store, record)
  const isProgramLinked = record?.program == null || (await readLink(join(programsFolder(), record.program))) === programOf(plugin, record.program, await isLinked(plugin.root))
  const isCurrent = record !== undefined && record.root === plugin.root && record.version === plugin.version && record.scriptsSha256 === sha256 && record.harness === (plugin.steps.harness ?? null) && !isProgramNewer(record, modifiedMs) && isProgramLinked
  const approved = await approvals(plugin.name)
  return { sha256, isCurrent, approving: items.filter((item) => !approved.includes(item)), updates: marketplaceOf(plugin.root, plugin.name) }
}

async function runSetup(plugin: Plugin, emit: (event: RunnerEvent) => void): Promise<number> {
  using hold = holdSignals()
  await using lock = await takeLock(modLock(plugin.name), hold.abortSignal)
  if (lock === undefined) return 1
  const state = await checkSetup(plugin)
  if (state.isCurrent) return 0
  if (hold.signal !== undefined) return 1
  const store = storeFolder(process.env)
  const { approving } = state
  let code = 1
  try {
    if (approving.length > 0) await approve(plugin.name, approving)
    code = await setUpMod(plugin, state, hold, emit)
    return code
  } finally {
    if (code !== 0 && approving.length > 0) await revokeApprovals(plugin.name, approving)
    if (code !== 0 && !existsSync(recordPath(store, plugin.name))) await removeData(plugin.name)
  }
}

async function setUpMod(plugin: Plugin, state: SetupState, hold: SignalHold, emit: (event: RunnerEvent) => void): Promise<number> {
  const { install, uninstall, program, harness } = plugin.steps
  const store = storeFolder(process.env)
  const previous = await readRecord(readText, store, plugin.name)
  const previousProgram = program === undefined ? undefined : await readLink(join(programsFolder(), program))
  await moveDownloads(plugin.name)
  if (program !== undefined) await fetchProgram(plugin, program, emit, await isLinked(plugin.root))
  const counted = program === undefined ? 0 : programSteps
  const folder = storePath('uninstall', plugin.name)
  const staged = `${folder}.tmp`
  const replaced = `${folder}.old`
  let hasUninstall = false
  let isRecorded = false
  let bound: Record<string, string> = {}
  let before: Record<string, string> = {}
  let isKeysRead = false
  try {
    if (hold.signal !== undefined) return 1
    if (install !== undefined) {
      const environment = await stepEnvironment(plugin.root, plugin.name, plugin.version)
      const result = await runStep(['sh', '-c', install], plugin.root, environment, (event) =>
        emit(event.type === 'progress' ? { ...event, done: event.done + counted, total: event.total + counted } : event),
      )
      if (result.exitCode !== 0) {
        const sentences = [`The install step of ${plugin.name} ${formatExit(result.exitCode, result.lastError)}.`]
        if (uninstall !== undefined && previous === undefined) {
          const undone = await runStep(uninterruptible(['sh', '-c', uninstall]), plugin.root, environment, (event) => {
            if (event.type === 'log') emit(event)
          })
          if (undone.exitCode === 0) emit({ type: 'log', text: `The uninstall step of ${plugin.name} undid the install.` })
          else sentences.push(`The uninstall step then ${formatExit(undone.exitCode, undone.lastError)}, so parts of the install may remain.`)
        }
        emit({ type: 'failed', code: result.exitCode, message: sentences.join(' ') })
        return 1
      }
    }
    hasUninstall = await saveUninstall(plugin, staged)
    if (hasUninstall) {
      await rm(replaced, { recursive: true, force: true })
      if (existsSync(folder)) await rename(folder, replaced)
      await rename(staged, folder)
    }
    // The first adapter of a home registers itself here, so no harness answers for its hotkeys yet.
    const isFirstAdapter = harness !== undefined && !isAdapterInstalled()
    const keys = isFirstAdapter
      ? { bound: [], kept: [] }
      : await withHarness('cmod setup', async (client) => {
          before = Object.fromEntries((await modHotkeys(client, plugin.name)).map(({ combo, command }) => [combo, command]))
          isKeysRead = true
          const wanted = keptBindings(plugin.name, plugin.steps.hotkeys ?? {}, before)
          return client.bindKeys({ name: plugin.name }, Object.entries(wanted).map(([combo, command]) => ({ combo, command })))
        })
    bound = Object.fromEntries(keys.bound.map(({ combo, command }) => [combo, command]))
    for (const { combo, command } of keys.kept) emit({ type: 'log', text: `${combo} already runs something else, so it stays, and the ${command.replace('--', ' hotkey ')} has no combo. Pick one for it in Settings.` })
    await writeRecord(writeAtomically, store, {
      name: plugin.name,
      version: plugin.version,
      root: plugin.root,
      installedAt: new Date().toISOString(),
      scriptsSha256: state.sha256,
      uninstall: hasUninstall ? join(folder, 'uninstall.sh') : null,
      program: program ?? null,
      harness: harness ?? null,
      keys: bound,
      permissions: plugin.steps.permissions ?? [],
      grantedOnUpdate: [],
      installedBy: { session: SessionId.is(process.env['CLAUDE_CODE_SESSION_ID']) ? process.env['CLAUDE_CODE_SESSION_ID'] : null, pid: process.ppid },
    })
    isRecorded = true
    if (state.updates !== undefined && (await turnOnUpdates(plugin.name, state.updates))) {
      emit({ type: 'log', text: `${plugin.name} now updates automatically from the ${state.updates} marketplace. Turn it off in /plugin, Marketplaces.` })
    }
  } finally {
    if (!isRecorded) {
      if (isKeysRead) await withHarness('cmod setup', (client) => client.bindKeys({ name: plugin.name }, Object.entries(before).map(([combo, command]) => ({ combo, command }))))
      if (program !== undefined) await restoreProgram(program, previousProgram)
      if (previous === undefined) await rm(folder, { recursive: true, force: true })
    }
    await rm(staged, { recursive: true, force: true })
    await rm(replaced, { recursive: true, force: true })
  }
  if (!hasUninstall) await rm(folder, { recursive: true, force: true })
  if (previous?.program && previous.program !== program) await removeProgram(previous.program)
  return 0
}

function keptBindings(mod: string, hotkeys: Hotkeys, previous: Readonly<Record<string, string>>): Record<string, string> {
  const commands = new Set(Object.keys(hotkeys).map((name) => hotkeyCommand(mod, name)))
  const defaults = hotkeyBindings(mod, hotkeys)
  const rebound = Object.entries(previous).filter(([, command]) => commands.has(command))
  const reboundCommands = new Set(rebound.map(([, command]) => command))
  const reboundCombos = new Set(rebound.map(([combo]) => combo))
  return Object.fromEntries([...rebound, ...Object.entries(defaults).filter(([combo, command]) => !reboundCommands.has(command) && !reboundCombos.has(combo))])
}

export async function stepEnvironment(root: string, name: string, version: string): Promise<Record<string, string | undefined>> {
  const folders = folderEnvironment(name)
  await mkdir(folders.CMOD_DATA, { recursive: true })
  await mkdir(folders.CMOD_CACHE, { recursive: true })
  const path = [dirname(process.execPath), programsFolder(), process.env['PATH']].filter(Boolean).join(':')
  return { ...process.env, PATH: path, CMOD_PLUGIN_ROOT: root, ...folders, CMOD_VERSION: version }
}

async function saveUninstall(plugin: Plugin, folder: string): Promise<boolean> {
  await rm(folder, { recursive: true, force: true })
  const { uninstall } = plugin.steps
  if (uninstall === undefined) return false
  const scriptFolders = new Set<string>()
  for (const path of scriptPaths(uninstall)) {
    if ((await stat(join(plugin.root, path)).catch(ifMissing(undefined)))?.isFile()) scriptFolders.add(dirname(path))
  }
  await mkdir(join(folder, 'root'), { recursive: true })
  for (const scriptFolder of scriptFolders) {
    for (const path of await listFiles(join(plugin.root, scriptFolder))) {
      const target = join(folder, 'root', scriptFolder, path)
      await mkdir(dirname(target), { recursive: true })
      await copyFile(join(plugin.root, scriptFolder, path), target)
    }
  }
  await Bun.write(join(folder, 'uninstall.sh'), `cd "$(dirname "$0")/root" || exit 1\n${uninstall}\n`)
  return true
}

export function noteNextStep(plugin: Plugin, progress: Progress, isCmodNew = false): void {
  if (isCmodNew) progress.note(`Start Claude Code to use ${plugin.name}. In a session that is already open, run /reload-plugins once, so it loads the cmod plugin and ${plugin.name}.`)
  else progress.note(`Start Claude Code to use ${plugin.name}. A session that is already running loads it once you press Reload in its Plugins changed toast.`)
}

// Whether a file is the account's own in Claude Code's folder, by real path, since it is often a link into a dotfiles folder.
async function isAccountsOwn(path: string): Promise<boolean> {
  const real = (file: string): string => (existsSync(file) ? realpathSync(file) : join(real(dirname(file)), basename(file)))
  return real(resolve(path)) === real(join(userInfo().homedir, '.claude', basename(path)))
}
