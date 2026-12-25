import { DeviceId, SessionId } from '../ids.js'
import { heldFor } from './holds.js'
import type { RenderElement, UiPressArgument } from '../ui/types.js'
import type { Caught, ClassicHookInputs, PluginOptions, Timer, EventInput, EventAnswer } from '../harness.js'
import type { Step } from '../installer.js'

import type { Imports, InterfaceProvider, Mod, ModAsk, ModDefinition, Reservation, SettingsFile, SettingsFileChange, Subscription, Timer as ModTimer } from '../mod.js'
import type { Options, OptionValues } from '../options.js'
import { cacheFolder, claudeCodeHarness, dataFolder, finishStepsMethod, hookTimesMethod, isAtLeast, isNerdFontTerminal, parsePreferences, preferencesPath, programPath, isProgramNewer, oldestCmodVersion, pendingStepsMethod, parseEvent, programModifiedMs, readRecord, readSteps, recordPath, isObject, scriptsSha256, serviceFolder, type ReadFile, type RunnerEvent, type Steps } from '../records.js'
import { homePrefix, ifMissing, relativePath } from '../utils/paths.js'
import { firstLine, formatExit, messageOf } from '../utils/text.js'
import type { ModSession } from '../harness.js'
import { beforeDeadline, callDeadline, hookMs, settledAfterAbort } from './deadline.js'
import { announcementMs, announcementOf } from './announce.js'
import { bind } from './bound.js'
import type { Conversations, Replies } from './conversations.js'
import { hookTimes } from './hook-times.js'
import { answerCall, answeringOwnCalls, cmodPluginName, dependencyCalls, isNoMethod, isStillInstalling, loadedMethod, closeStepMethod, drawStepMethod, modFinishStepsMethod, needsReloadMethod, modPendingStepsMethod, openStepsMethod, pressStepMethod, noMethod, overranHook, stillInstalling, timingCalls, whileCmodInstalls, withBareRefusals } from './dependencies.js'
import type { Device } from '../session/context/turn/device.js'
import { engineOf, keepEngine } from './engine.js'
import { classicFailure, classicHook, userSkillHook, type Hook, type HookFields, type HookListener, type RoutedEvent } from './hooks.js'
import type { PermissionRoutes } from './permission-check.js'
import { cmodError, cmodStore, heldCmodVersion, locatingPrograms, newestCmodVersion, readLines, runCmod, spawnCmod, type Programs } from './programs.js'
import { createListing } from './listing.js'
import { createModArtifacts } from './artifacts.js'
import { sessionAccount } from './account.js'
import { createModBoard } from './board.js'
import { createModFiles, resolvedPath, type Places } from './metadata.js'
import { fitsOption } from '../options.js'
import { createInstaller, installView, type Installer } from './installer.js'
import { createOptions, MissingOptions } from './options.js'
import { createRouter, unaborted, type Router, type RouterNext } from './router.js'
import { commandsOf, conversationMethods, createSessionsClient, type SessionColor, type SessionsClient, type ToldMetadata } from './sessions.js'
import type { SessionChange, SessionData, TurnData } from '../session/conversation.js'
import type { BeforeEvent } from '../session/session.js'
import { matches } from '../utils/matcher.js'
import { createState } from './state.js'
import { createToaster, type Failure, type ShownToast, type Toaster } from './toaster.js'
import { createRedraw, restMs, type Pace, type Redraw } from './redraw.js'
import { toolCalls } from './tool-calls.js'
import { createHotkeys } from './hotkeys.js'
import { agentsInterface, boardInterface, createProviders, devicesInterface, filesInterface, interfaceMethods, modsInterface, sessionsInterface, telemetryInterface, type Providers, type Registering, type SequencedChange } from './interfaces.js'
import { drawnParts, type DrawnParts, type Parts } from './parts.js'
import { createWatches, type FilesWatcher } from './watches.js'
import { createUi, openLink, partMethods, stalePress, styledAt, type BorrowedMarkdown, type DrawnPart, type PartDraw, type PartPress, type PartsUpdate, type ShownParts, type UiArea } from './ui.js'
import type { PartsRedrawn, Widgets } from './widgets.js'
import { Progress } from '../ui/components.js'
import { Box, elementOf, forClaudeCode, Text, type DrawnIn } from '../ui/elements.js'

export type Plugin = {
  readonly name: string
  readonly root: string
  readonly version: string | undefined
  readonly store: string
  readonly isInstalled: boolean
  readonly shouldRecord: boolean
  readonly steps: Steps
}

export type Phase = 'starting' | 'installing' | 'waiting' | 'failed' | 'ready' | 'active'

const listenMethods: readonly string[] = [conversationMethods.subscribe, conversationMethods.watchBefore]

const answeredAtOnce: readonly string[] = [...listenMethods, partMethods.draw]

export type Lifecycle<State extends object> = {
  readonly phase: Phase
  readonly mod: Mod<State> | undefined
  readonly failure: unknown
  readonly toasts: readonly ShownToast[]
  start(claude: ModSession, read: (claude: ModSession) => Promise<Plugin>): Promise<void>
  route<N extends RoutedEvent>(event: N, e: EventInput<N>, next: RouterNext<N>, signal?: AbortSignal): Promise<EventAnswer<N>>
  caught<N extends RoutedEvent>(event: N, e: EventInput<N>, next: RouterNext<N>, failure: Caught): Promise<EventAnswer<N>>
  raise(method: string, payload: Readonly<Record<string, unknown>>): Promise<unknown>
  settingsLoaded(): Promise<void>
  told(): Promise<void>
  /** A person pressed something in this session, so the mod counts the session as in use for 30 seconds. */
  touch(): void
}

export type CmodPlugin = { readonly conversations: Conversations; readonly widgets: Widgets; readonly parts: Parts }

export type ServeCmodPlugin = (served: {
  readonly claude: ModSession
  readonly router: Router
  readonly store: string
  readonly project: () => string
  readonly report: (id: string, message: string, error: unknown) => void
  readonly clear: (id: string) => void
  readonly tellRefusedPress: (mod: string, error: unknown) => void
  readonly parts: DrawnParts
  readonly markdownIn: UiArea<object>['markdownIn']
  readonly markdownDrawing?: UiArea<object>['markdownDrawing']
  readonly rowDrawing?: UiArea<object>['rowDrawing']
  readonly tellStylers: UiArea<object>['restyled']
  readonly redraw: Redraw
  readonly replies?: Replies
  readonly redrawParts?: (redrawn: PartsRedrawn) => Promise<void>
}) => CmodPlugin

type ModRuntime = {
  readonly claude: ModSession
  readonly router: Router
  readonly toaster: Toaster
  readonly redraw: Redraw
  readonly dataFolder: string
  readonly store: string
  readonly permissionRoutes: () => PermissionRoutes | undefined
  readonly options: PluginOptions
  readonly nextDraw: () => number
  readonly drawnIn: () => DrawnIn
  readonly installer: Pick<Installer, 'changed'>
  readonly serveCmodPlugin: ServeCmodPlugin | undefined
  readonly isInstalledCopy: () => Promise<boolean>
  readonly providing: (providers: Providers) => void
}

type ActiveMod<State extends object, Declared extends Options> = {
  readonly mod: Mod<State, Declared>
  readonly added: readonly string[]
  readonly imports: Imports
  readonly raise: SessionsClient['raise']
  readonly settingsLoaded: () => Promise<void>
  readonly area: UiArea<State>
}

type SettingsListener = (change: SettingsFileChange) => unknown


const announcedKey = 'cmod:announced'

const cmodUpdatedKey = 'cmod:cmod-updated-for'

const installId = 'cmod:install'
const askingId = 'cmod:asking'

const recordId = 'cmod:record'

const downloadId = 'cmod:download'

const installRetrySeconds = [2, 4, 8, 16, 32, 64, 128] as const

const cmodCheckMs = 1000

const recordCheckMs = 1000

const drawsPerMs = 1000

const cmodWaitMs = 60_000

const cmodSlowCheckMs = 10_000

const startHoldMs = hookMs / 2

const parentAskMs = 60_000

const parentRetryMs = 1000

const stallTicks = 3

const stallMs = 60_000

const settingsLoadMs = 500


const shellTools: readonly string[] = ['Bash', 'PowerShell']

const factsMs = 2000

const paceOf = (shown: ShownParts): Pace => ({ isActive: shown.isActive !== false, isVisible: shown.isVisible !== false, isOpen: (shown.inApps?.length ?? 0) > 0 })

async function roundsBarEnds(claude: ModSession): Promise<boolean> {
  const path = preferencesPath(await cmodStore(claude))
  const text = await claude.fs.read(path).catch(ifMissing(undefined))
  return parsePreferences(text === undefined ? undefined : (JSON.parse(text) as unknown), path).roundsBarEnds
}

function followDrawnIn(claude: ModSession, name: string): { readonly facts: () => DrawnIn; read(): Promise<void>; drawn(): void } {
  let facts: DrawnIn = { hasNerdFont: false, theme: 'dark' }
  let isNerdFont: Promise<boolean> | undefined
  let readAt = Number.NEGATIVE_INFINITY
  let isReading = false
  const read = async (now: number) => {
    readAt = now
    isNerdFont ??= claude.env.terminal().then(isNerdFontTerminal)
    const [rounds, rows, isKnown] = await Promise.all([
      roundsBarEnds(claude).catch((error: unknown) => (claude.ui.warn('preferences:read', `${name} rounds its bars only in a terminal it knows: ${messageOf(error)}`), false)),
      claude.config.list().catch((error: unknown) => (claude.ui.warn('config:read', `${name} draws for a theme with full color: ${messageOf(error)}`), [])),
      isNerdFont,
    ])
    const theme = rows.find((row) => row.key === 'theme')?.value
    const next: DrawnIn = { hasNerdFont: rounds || isKnown, theme: typeof theme === 'string' ? theme : 'dark' }
    const isChanged = next.hasNerdFont !== facts.hasNerdFont || next.theme !== facts.theme
    facts = next
    return isChanged
  }
  return {
    facts: () => facts,
    read: async () => void (await read(await claude.clock.now())),
    drawn: () => {
      if (isReading) return
      isReading = true
      void claude.clock
        .now()
        .then((now) => now - readAt >= factsMs && read(now))
        .then((isChanged) => isChanged && claude.ui.invalidate('ui.render'))
        .finally(() => void (isReading = false))
    },
  }
}

export async function readPlugin(claude: ModSession): Promise<Plugin> {
  const { name, root } = claude.plugin
  const read: ReadFile = (path) => claude.fs.read(path).catch(ifMissing(undefined))
  const [manifest, packageJson, store] = await Promise.all([readJson(read, `${root}/.claude-plugin/plugin.json`), readJson(read, `${root}/package.json`), cmodStore(claude)])
  const own = isObject(packageJson) && typeof packageJson['version'] === 'string' ? packageJson['version'] : undefined
  const version = own ?? (isObject(manifest) && typeof manifest['version'] === 'string' ? manifest['version'] : undefined)
  const steps = readSteps(packageJson) ?? {}
  if (name === cmodPluginName) {
    const installed = await newestCmodVersion(claude)
    const isDownloaded = async (own: string) => installed !== undefined && (isAtLeast(installed, own) || (await claude.fs.stat(programPath(store, cmodPluginName, own)).catch(ifMissing(undefined))) !== undefined)
    return { name, root, version, store, steps, isInstalled: version !== undefined && (await isDownloaded(version)), shouldRecord: false }
  }
  const plugin = { name, root, version, store, steps }
  const record = await readRecord(read, store, name)
  if (Object.keys(steps).length === 0) return { ...plugin, isInstalled: true, shouldRecord: record?.version !== version }
  const readStepFile: ReadFile = async (path) => ((await claude.fs.stat(path).catch(ifMissing(undefined)))?.kind === 'file' ? claude.fs.read(path) : undefined)
  const scripts = await scriptsSha256(steps, {
    read: (path) => readStepFile(`${root}/${path}`),
    list: (folder) => filesBelow(claude, `${root}/${folder}`),
  })
  if (version === undefined || record?.scriptsSha256 !== scripts) return { ...plugin, isInstalled: false, shouldRecord: false }
  const isInstalled = record.root === root || isAtLeast(record.version, version)
  const modifiedMs = await programModifiedMs(async (path) => (await claude.fs.stat(path).catch(ifMissing(undefined)))?.mtimeMs, store, record)
  return { ...plugin, isInstalled, shouldRecord: isInstalled && (record.version !== version || isProgramNewer(record, modifiedMs)) }
}

async function filesBelow(claude: ModSession, folder: string): Promise<string[]> {
  const entries = await claude.fs.list(folder)
  const paths = await Promise.all(
    entries.map(async ({ name, kind, isLink }) => {
      if (kind === 'file' || isLink) return [name]
      if (kind === 'dir') return (await filesBelow(claude, `${folder}/${name}`)).map((path) => `${name}/${path}`)
      return []
    }),
  )
  return paths.flat()
}

async function readJson(read: ReadFile, path: string): Promise<unknown> {
  const text = await read(path)
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${path} is not JSON (${messageOf(error)}). Fix it, then press Retry.`)
  }
}

export function createLifecycle<State extends object, Declared extends Options = Options>(
  definition: ModDefinition<State, string, Declared>,
  permissionRoutes: () => PermissionRoutes | undefined = () => undefined,
  options: PluginOptions = {},
  asksPerson = true,
  serveCmodPlugin?: ServeCmodPlugin,
): Lifecycle<State> {
  let router: Router = createRouter()
  let startingRouter: Router | undefined
  let phase: Phase = 'starting'
  let runtime: Pick<ModRuntime, 'claude' | 'toaster' | 'redraw' | 'drawnIn'> | undefined
  let programs: Programs | undefined
  let plugin: Plugin | undefined
  let activation: Promise<void> | undefined
  let mod: Mod<State> | undefined
  let providing: Providers | undefined
  const openSettings = async () => {
    await claude().cmod.call({ to: cmodPluginName, method: partMethods.changed, input: { requests: [{ settings: true }], isAsked: true } })
  }
  let imports: Imports | undefined
  let raise: SessionsClient['raise'] | undefined
  let settingsLoaded: (() => Promise<void>) | undefined
  let told: (() => Promise<void>) | undefined
  let markdownIn: UiArea<object>['markdownIn'] | undefined
  let failure: unknown
  let pluginOptions = options
  let drawCount = 0
  const nextDraw = () => (drawCount += 1)
  const installer = createInstaller(
    definition.name,
    () => claude(),
    {
      show: (open, next) => {
        if (phase !== 'active') runtime?.toaster.toast.dismiss(installId)
        runtime?.toaster.toast.info('Finish setting up', { id: askingId, description: next, duration: Infinity, action: { label: 'Continue', onClick: open } })
      },
      hide: () => runtime?.toaster.toast.dismiss(askingId),
    },
    nextDraw,
  )
  let shouldRecord = false
  let recording: Promise<void> | undefined
  let missedSessionStart: EventInput<'classic.SessionStart'> | undefined
  let hasHeardSessionStart = false
  const heldListens = new Map<string, EventInput<'cmod.call'> & { readonly caller?: string }>()
  let settleStart: () => void = () => undefined
  const startSettled = new Promise<void>((resolve) => (settleStart = resolve))
  let installSettled: Promise<void> | undefined
  let settleInstall: () => void = () => undefined
  const whenInstalled = () =>
    phase === 'installing' || phase === 'waiting'
      ? (installSettled ??= new Promise<void>((resolve) => {
          settleInstall = () => {
            installSettled = undefined
            resolve()
          }
        }))
      : undefined

  const claude = () => {
    if (runtime === undefined) throw new Error(`${definition.name}: the lifecycle has not started. registerMod(addHook, mod, options) starts it at session.start.`)
    return runtime.claude
  }

  const installing = (description?: string | RenderElement) => runtime?.toaster.toast.loading('Installing', { id: installId, ...(description === undefined ? {} : { description }) })

  const toastFailure = (shown: Failure) => runtime?.toaster.fail(shown)

  const fail = (reason: string, fix: string | undefined, retry?: () => Promise<void>, error?: unknown) => {
    phase = 'failed'
    settleInstall()
    failure ??= new Error(`${definition.name}: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}${fix === undefined ? '' : ` ${fix}`}`, { cause: error })
    const again = retry === undefined ? {} : { retry: () => ((failure = undefined), stopRetrying(), retry().catch(report)) }
    toastFailure({ id: installId, message: reason, ...(fix === undefined ? {} : { description: fix }), ...(error === undefined ? {} : { error }), ...again, isCritical: true })
    watchRecord()
  }

  const notSetUp = () => {
    const why = failure === undefined ? '' : messageOf(failure)
    const own = `${definition.name}: `
    return why === '' ? `${definition.name} is not set up.` : `${definition.name} is not set up: ${why.startsWith(own) ? why.slice(own.length) : why}`
  }

  const installAgain = () => install()
  const updateAgain = () => claude().store.delete(cmodUpdatedKey).then(installAgain)

  type Retrying = { readonly when: 'changed' | 'later'; readonly tries: number; readonly reason: string; readonly timer: Timer }
  let retrying: Retrying | undefined

  const retryLater = (next: Omit<Retrying, 'timer'>) => {
    const seconds = installRetrySeconds[Math.min(next.tries, installRetrySeconds.length - 1)] as number
    retrying?.timer.cancel()
    retrying = { ...next, tries: next.tries + 1, timer: claude().clock.after(seconds * 1000, () => void retryInBackground().catch(report)) }
    fail(next.reason, `Trying again in ${seconds} s.`, installAgain)
  }

  const stopRetrying = () => {
    retrying?.timer.cancel()
    retrying = undefined
  }

  const failInstall = (reason: string, when: 'changed' | 'later' | undefined) => {
    if (when === undefined) {
      stopRetrying()
      return fail(reason, undefined, installAgain)
    }
    retryLater({ when, tries: retrying?.when === when ? retrying.tries : 0, reason })
  }

  const retryInBackground = async () => {
    if (phase !== 'failed' || retrying === undefined) return
    if (await recover()) {
      stopRetrying()
      return whenActive()
    }
    await install(true)
    await whenActive()
  }

  const finish = async () => {
    await programs?.refresh()
    phase = 'ready'
    activation ??= new Promise<void>((resolve) => claude().clock.after(0, () => resolve(activate().catch(report))))
    settleInstall()
    claude().ui.invalidate('ui.render')
  }

  const recordThroughCmod = async () => {
    if (plugin === undefined || (await newestCmodVersion(claude())) === undefined) return
    let failed: string | undefined
    const { code, lastError } = await readLines(claude().process.spawn({ argv: ['cmod', 'setup', plugin.root, '--events'], env: { CLAUDE_CODE_SESSION_ID: await claude().session.id() } }), (text) => {
      const event = parseEvent(text)
      if (event.type === 'done') shouldRecord = false
      if (event.type === 'failed') failed = event.message
    })
    if (!shouldRecord) {
      runtime?.toaster.toast.dismiss(recordId)
      return programs?.refresh()
    }
    if (failed !== undefined) return void toastFailure({ id: recordId, message: failed, retry: record, isCritical: true })
    throw new Error(`cmod setup ${formatExit(code, lastError)}`)
  }

  const isInstalledCopy = async () => {
    await recording
    if (plugin === undefined || plugin.name === cmodPluginName) return true
    const recorded = await readRecord((path) => claude().fs.read(path).catch(ifMissing(undefined)), plugin.store, plugin.name)
    return recorded === undefined || recorded.root === plugin.root
  }

  const record = () => {
    recording ??= recordThroughCmod()
      .catch((error: unknown) => claude().ui.warn('record', `${definition.name} has no cmod record yet: ${messageOf(error)}`))
      .finally(() => {
        recording = undefined
      })
  }

  const saveOption = async (key: string, text: string): Promise<string | undefined> => {
    const option = (definition.options as Options | undefined)?.[key]
    if (option === undefined || plugin === undefined) return `${definition.name} has no option ${key}.`
    const value = option.type === 'number' ? Number(text) : option.type === 'toggle' ? text.trim() === 'true' : option.type === 'list' ? text.split(',').map((item) => item.trim()).filter((item) => item !== '') : text
    const misfit = option.type === 'toggle' && !['true', 'false'].includes(text.trim()) ? 'takes true or false' : fitsOption(option, value)
    if (misfit !== undefined) return `${option.title} ${misfit}.`
    const saved = await claude().process.run(['cmod', 'options', 'set', plugin.name, key, Array.isArray(value) ? value.join(',') : String(value)])
    return saved.exitCode === 0 ? undefined : cmodError(saved.stderr, 'options') || `cmod options set ${formatExit(saved.exitCode, '')}.`
  }

  const askOptions = async (missing: MissingOptions): Promise<boolean> => {
    if (!asksPerson || plugin === undefined || (await claude().session.surfaces()).length === 0) return false
    const declared: Options = definition.options ?? {}
    const asked = missing.keys.flatMap((key) => {
      const option = declared[key]
      return option === undefined ? [] : [[key, option] as const]
    })
    if (!(await installer.options(asked, saveOption))) return false
    const prefix = `${plugin.name}.`
    const rows = await claude().config.list()
    pluginOptions = { ...pluginOptions, ...Object.fromEntries(rows.filter((row) => row.key.startsWith(prefix)).map((row) => [row.key.slice(prefix.length), row.value])) }
    return true
  }

  const isStepDone = async (active: Mod<State>, step: Step<State>): Promise<boolean | undefined> => {
    try {
      return await step.isDone(active)
    } catch (error) {
      toastFailure({ id: `step:${step.title}`, message: `The ${step.title} step's isDone failed`, error })
      return undefined
    }
  }

  const pendingSteps = async (active: Mod<State>) => {
    const pending: string[] = []
    for (const step of definition.installer ?? []) if ((await isStepDone(active, step)) !== true) pending.push(step.title)
    return pending
  }

  const runSteps = async (active: Mod<State>) => {
    const steps = asksPerson ? (definition.installer ?? []) : []
    try {
      for (const [index, step] of steps.entries()) {
        const isDone = await isStepDone(active, step)
        if (isDone === undefined) break
        if (isDone) continue
        const isAnswered = (await claude().session.surfaces()).length > 0 && (await installer.step(active, step, index + 1, steps.length))
        if (!isAnswered) {
          runtime?.toaster.toast.warning(steps.length - index === 1 ? 'Needs one more step' : `Needs ${steps.length - index} more steps`, {
            id: 'cmod:steps',
            description: `Starting with ${step.title}.`,
            duration: Infinity,
            action: { label: 'Finish', onClick: () => runSteps(active) },
          })
          break
        }
      }
    } finally {
      await installer.close()
    }
  }

  const activate = async (): Promise<void> => {
    if (runtime === undefined || plugin === undefined) return
    const activeRouter = createRouter()
    startingRouter = activeRouter
    const active = await createMod(definition, { ...runtime, providing: (made) => (providing = made), router: activeRouter, dataFolder: dataFolder(plugin.store, plugin.name), store: plugin.store, permissionRoutes, options: pluginOptions, nextDraw, installer, serveCmodPlugin, isInstalledCopy })
      .catch(async (error: unknown) => {
        if (error instanceof MissingOptions && (await askOptions(error))) return undefined
        await installer.close()
        fail(messageOf(error), error instanceof MissingOptions ? `Retry asks for ${error.keys.length === 1 ? 'it' : 'them'}.` : undefined, begin, error)
        throw error
      })
      .finally(() => {
        startingRouter = undefined
      })
    if (active === undefined) return activate()
    const { added } = active
    mod = active.mod
    imports = active.imports
    raise = active.raise
    settingsLoaded = active.settingsLoaded
    told = active.area.told
    markdownIn = active.area.markdownIn
    router = activeRouter
    phase = 'active'
    stopWatchingRecord()
    const held = [...heldListens.values()]
    heldListens.clear()
    for (const call of held) {
      const failed = (error: unknown) => void toastFailure({ id: `listens:${String(call.caller)}`, message: `${String(call.caller)} hears nothing from this session`, error })
      void activeRouter.dispatch('cmod.call', call, async () => ({ deny: noMethod(definition.name, call.method) })).then((answer) => ('deny' in answer ? failed(new Error(answer.deny)) : undefined), failed)
    }
    const { claude: engine } = runtime
    void active.area.drawsOnScreen().then((isDrawing) => void (isDrawing && engine.ui.invalidate('ui.render')), report)
    void runSteps(active.mod).catch((error: unknown) => toastFailure({ id: 'cmod:steps', message: 'Its installer stopped', error, isCritical: true }))
    const missed = missedSessionStart
    missedSessionStart = undefined
    if (missed !== undefined) void replaySessionStart(missed)
    void announce(runtime, plugin, added).catch((error: unknown) => toastFailure({ id: installId, message: 'Could not say what it installed', error }))
  }

  const announce = async ({ claude: engine, toaster }: Pick<ModRuntime, 'claude' | 'toaster'>, installed: Plugin, added: readonly string[]) => {
    if ((await engine.store.get(announcedKey)) !== undefined) return toaster.toast.dismiss(installId)
    await engine.store.set(announcedKey, { version: installed.version ?? '' })
    const { message, ...options } = await announcementOf(engine, installed, added, openSettings)
    toaster.toast.success(message, { id: installId, duration: announcementMs, ...options })
  }

  const replaySessionStart = async (e: EventInput<'classic.SessionStart'>) => {
    hasHeardSessionStart = true
    const answer = await router.dispatch('classic.SessionStart', e, async () => ({})).catch((error: unknown) => {
      toastFailure({ id: 'classic.SessionStart', message: 'The SessionStart hook failed', error })
      return {}
    })
    const { additionalContext, ...unread } = answer as { readonly additionalContext?: readonly string[] } & Record<string, unknown>
    for (const text of additionalContext ?? []) {
      const added = await claude().session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
      if (added.deny !== undefined) claude().ui.warn('session-start:note', `${definition.name}: Claude Code refused its SessionStart note: ${added.deny}`)
    }
    if (Object.keys(unread).length > 0) {
      claude().ui.warn('session-start:late', `${definition.name} started after Claude Code's SessionStart, so Claude Code did not read ${Object.keys(unread).join(', ')} from its SessionStart hooks.`)
    }
  }

  const install = async (isQuiet = false): Promise<void> => {
    if (plugin === undefined) return
    phase = 'installing'
    if (plugin.name === cmodPluginName) {
      download(plugin.root)
      return finish()
    }
    const found = await newestCmodVersion(claude())
    if (!fits(found)) return waitForcmod(found)
    if (!isQuiet) installing()
    let outcome: RunnerEvent | undefined
    let retries: 'changed' | 'later' | undefined
    const { code, lastError } = await readLines(claude().process.spawn({ argv: ['cmod', 'setup', plugin.root, '--events'], env: { CLAUDE_CODE_SESSION_ID: await claude().session.id() } }), (text) => {
      const event = parseEvent(text)
      if (event.type === 'progress' && !isQuiet) installing(progressOf(event))
      if (event.type === 'retries') retries = event.when
      if (event.type === 'done' || event.type === 'failed') outcome = event
    })
    if (outcome?.type === 'done') {
      stopRetrying()
      return finish()
    }
    return failInstall(outcome?.type === 'failed' ? outcome.message : `cmod setup ${formatExit(code, lastError)}`, retries)
  }

  const fits = (found: string | undefined): found is string => found !== undefined && isAtLeast(found, oldestCmodVersion)

  const waitForcmod = (found: string | undefined) => {
    phase = 'waiting'
    installing('Waiting for cmod')
    let latest = found
    let check: Promise<void> | undefined
    const stop = () => {
      timer.cancel()
      longWait.cancel()
    }
    const poll = (ms: number) =>
      claude().clock.every(ms, () => {
        check ??= newestCmodVersion(claude())
          .then((version) => {
            check = undefined
            latest = version
            if (!fits(version)) return
            stop()
            return install()
          })
          .catch((error: unknown) => {
            stop()
            report(error)
          })
      })
    let timer = poll(cmodCheckMs)
    const longWait = claude().clock.after(cmodWaitMs, () => {
      timer.cancel()
      timer = poll(cmodSlowCheckMs)
      if (latest === undefined) return installing("Still waiting for cmod to download cmod. See cmod's own line.")
      const found = latest
      const tried = `${found} to ${oldestCmodVersion}`
      return claude()
        .store.get(cmodUpdatedKey)
        .then(async (updated) => {
          const held = await heldCmodVersion(claude())
          if (held !== undefined) {
            stop()
            return fail(`${definition.name} needs cmod ${oldestCmodVersion} or later, and this computer holds cmod ${held} until cmod update cmod.`, undefined, installAgain)
          }
          if (updated === tried) {
            stop()
            return fail(`${definition.name} needs cmod ${oldestCmodVersion} or later, and the newest cmod is ${found}.`, undefined, updateAgain)
          }
          await claude().store.set(cmodUpdatedKey, tried)
          installing(`${definition.name} needs cmod ${oldestCmodVersion} or later, and this computer has cmod ${found}, so cmod is updating itself.`)
          const { code, lastError } = await readLines(claude().process.spawn({ argv: ['cmod', 'update', 'cmod'] }), () => undefined)
          if (code === 0) return
          stop()
          fail(`${definition.name} needs cmod ${oldestCmodVersion} or later, and updating cmod ${found} ${formatExit(code, lastError)}`, undefined, updateAgain)
        })
        .catch(report)
    })
  }

  const download = (root: string) => {
    const downloading = (description?: RenderElement) => runtime?.toaster.toast.loading('Downloading the cmod program', { id: downloadId, ...(description === undefined ? {} : { description }) })
    downloading()
    const downloaded = readLines(claude().process.spawn({ argv: ['sh', '-c', './setup/bootstrap.sh'], cwd: root }), (text) => {
      const event = parseEvent(text)
      if (event.type === 'progress') downloading(progressOf(event))
    }).then(({ code, lastError }) => {
      if (code !== 0) throw new Error(`bootstrap ${formatExit(code, lastError)}`)
    })
    programs?.waitFor(downloaded)
    void downloaded.then(
      () => runtime?.toaster.toast.dismiss(downloadId),
      (error: unknown) => toastFailure({ id: downloadId, message: messageOf(error), retry: async () => download(root), isCritical: true }),
    )
  }

  const begin = async (): Promise<void> => {
    if (readStarted === undefined) return
    const started = await readStarted(claude())
    plugin = started
    recordMs = await stampOf(recordPath(started.store, started.name))
    if (started.isInstalled) {
      shouldRecord = started.shouldRecord
      if (shouldRecord) record()
      activation = undefined
      return activate()
    }
    if (started.version === undefined) return fail('no version to install', 'Its author adds "version" to .claude-plugin/plugin.json.')
    void install().catch(report)
  }

  const report = (error: unknown) => {
    failure = error
    if (phase !== 'failed') fail(messageOf(error), undefined, begin, error)
  }

  const stampOf = async (path: string) => {
    const stat = await claude().fs.stat(path).catch(ifMissing(undefined))
    return stat?.kind === 'file' ? stat.mtimeMs : 0
  }
  let recordMs = 0
  let readStarted: ((claude: ModSession) => Promise<Plugin>) | undefined
  const isNewlyInstalled = async (): Promise<boolean> => {
    if (plugin === undefined || readStarted === undefined) return false
    const modifiedMs = await stampOf(recordPath(plugin.store, plugin.name))
    if (modifiedMs === recordMs) return false
    recordMs = modifiedMs
    const current = await readStarted(claude())
    if (!current.isInstalled) return false
    plugin = current
    return true
  }
  const recover = async (): Promise<boolean> => {
    if (phase !== 'failed' || !(await isNewlyInstalled())) return false
    failure = undefined
    activation = undefined
    await finish()
    return true
  }
  let recordCheck: Timer | undefined
  let checking: Promise<void> | undefined
  let startingSession: string | undefined
  const watchRecord = () => {
    recordCheck ??= claude().clock.every(recordCheckMs, () => {
      checking ??= recover()
        .then(() => undefined)
        .catch((error: unknown) => claude().ui.warn('record:watch', `${definition.name} could not read whether another cmod installed it: ${messageOf(error)}`))
        .finally(() => {
          checking = undefined
        })
    })
  }
  const stopWatchingRecord = () => {
    recordCheck?.cancel()
    recordCheck = undefined
  }

  const whenActive = async () => {
    if (phase === 'ready') activation ??= activate().catch(report)
    if (activation !== undefined && phase !== 'active') await activation
  }

  const held = (work: Promise<void>, signal: AbortSignal | undefined): Promise<boolean> =>
    runtime === undefined
      ? work.then(() => false)
      : new Promise<boolean>((resolve) => {
          const limit = claude().clock.after(startHoldMs, () => resolve(true))
          if (signal?.aborted === true) resolve(false)
          signal?.addEventListener('abort', () => resolve(false), { once: true })
          void work.then(() => {
            limit.cancel()
            resolve(false)
          })
        })

  const hasRuntime = () => runtime !== undefined

  const startWith = async (claudeCalls: ModSession, read: (claude: ModSession) => Promise<Plugin>) => {
    const open = (href: string, press: UiPressArgument) =>
      void openLink(claudeCalls, href, press.surface).then(
        (done) => done === 'copied' && runtime?.toaster.toast.success('Copied the link', { description: 'Paste it in your browser.' }),
        (error: unknown) => toastFailure({ id: 'open-link', message: 'Could not open the link', error, isCritical: true }),
      )
    const drawnFacts = followDrawnIn(claudeCalls, definition.name)
    const redraw = createRedraw(claudeCalls, (error) => claudeCalls.ui.warn('redraw', `${definition.name} could not redraw: ${messageOf(error)}`))
    const naming: ModSession = {
      ...claudeCalls,
      ui: {
        ...claudeCalls.ui,
        invalidate: (event, loop) => (event === 'ui.render' ? redraw() : claudeCalls.ui.invalidate(event, loop)),
        warn: (id, text) => (runtime === undefined ? claudeCalls.ui.warn(id, text) : runtime.toaster.warn(id, text)),
        resolve: (e) => {
          drawnFacts.drawn()
          return forClaudeCode(claudeCalls.ui.resolve(e), e.surface, open, drawnFacts.facts())
        },
      },
      session: { ...claudeCalls.session, id: async () => startingSession ?? claudeCalls.session.id() },
    }
    programs = locatingPrograms(naming)
    const callingCmod: ModSession = {
      ...naming,
      cmod: {
        async call(input) {
          if (input.to === definition.name) await holdUntilStarted()
          return answeringOwnCalls(claudeCalls, router).cmod.call(input)
        },
      },
    }
    runtime = { claude: programs.claude, toaster: createToaster({ ...callingCmod, ui: { ...callingCmod.ui, invalidate: redraw.now } }, definition.name, () => plugin?.version), redraw, drawnIn: drawnFacts.facts }
    readStarted = read
    drawCount = (await claudeCalls.clock.now()) * drawsPerMs
    await Promise.all([drawnFacts.read(), programs.refresh().then(() => begin().catch(report))])
  }

  const holdUntilStarted = (signal?: AbortSignal): Promise<boolean> => held(startSettled.then(whenActive), signal)

  const holdUntilInstalled = (signal?: AbortSignal): Promise<boolean> => held(startSettled.then(whenInstalled).then(whenActive), signal)

  const holdUntilActive = (signal: AbortSignal | undefined): Promise<boolean> => {
    const activating = whenActive()
    return activation !== undefined && phase !== 'active' ? held(activating, signal) : activating.then(() => false)
  }

  const routed = async <N extends RoutedEvent>(event: N, e: EventInput<N>, next: RouterNext<N>, signal?: AbortSignal): Promise<EventAnswer<N>> => {
    if (imports !== undefined) bind(imports)
    const asked = e as EventInput<'cmod.call'> & { readonly caller?: string }
    if (event === 'cmod.call' && asked.to === definition.name && asked.caller === cmodPluginName) {
      if (asked.method === partMethods.shown) {
        installer.hear(asked.input as ShownParts)
        runtime?.redraw.tell(paceOf(asked.input as ShownParts))
      }
      if (asked.method === interfaceMethods.listened) return { value: (await providing?.answer(asked.method, asked.input, cmodPluginName, unaborted)) ?? null } as EventAnswer<N>
      const answered = installer.answer(asked.method, asked.input)
      if (answered !== undefined) return (await answered.catch((error: unknown) => ({ deny: `${definition.name}: ${messageOf(error)}` }))) as EventAnswer<N>
      if (asked.method === partMethods.shown && phase !== 'active') return { value: null } as EventAnswer<N>
    }
    if (event === 'classic.SessionStart') {
      missedSessionStart = undefined
      hasHeardSessionStart = true
    }
    if (event === 'classic.SessionStart' && runtime === undefined) {
      missedSessionStart = e as EventInput<'classic.SessionStart'>
      return next(e)
    }
    if (shouldRecord && event === 'classic.UserPromptSubmit') record()
    if (event === 'classic.UserPromptSubmit' || event === 'classic.SessionStart') await recover().catch((error: unknown) => claude().ui.warn('recover', `${definition.name} stays stopped: ${messageOf(error)}`))
    const tool = (e as { readonly tool?: unknown }).tool
    const isCallToThisMod = (event === 'cmod.call' && (e as EventInput<'cmod.call'>).to === definition.name) || (event === 'tool.call' && typeof tool === 'string' && tool.startsWith(`mcp__${definition.name}__`))
    if (event === 'ui.press' || (isCallToThisMod && asked.method === partMethods.press)) runtime?.redraw.touch()
    if (event === 'cmod.call' && !isCallToThisMod) return next(e)
    const isListen = isCallToThisMod && event === 'cmod.call' && listenMethods.includes(asked.method)
    if (isListen && phase !== 'active') {
      heldListens.set(`${asked.caller}\n${asked.method}\n${String((asked.input as { readonly session?: unknown }).session)}`, asked)
      void startSettled.then(whenInstalled).then(whenActive)
      return { value: null } as EventAnswer<N>
    }
    const waitsForInstall = isCallToThisMod && !(event === 'cmod.call' && answeredAtOnce.includes(asked.method))
    const isLate = await (waitsForInstall ? holdUntilInstalled(signal) : event === 'classic.SessionStart' || event === 'session.append' || isCallToThisMod ? holdUntilStarted(signal) : holdUntilActive(signal))
    if (event === 'classic.SessionStart' && phase !== 'active') {
      missedSessionStart = e as EventInput<'classic.SessionStart'>
      return next(e)
    }
    if (isCallToThisMod && phase !== 'active') return { deny: phase === 'failed' ? notSetUp() : stillInstalling(definition.name) } as EventAnswer<N>
    if (isLate && phase !== 'active') return (startingRouter ?? router).dispatchFailure(event, e, new Error(`it was still starting after ${startHoldMs / 1000} s`), next, false)
    const call = e as EventInput<'cmod.call'>
    if (event === 'cmod.call' && call.to === definition.name && mod !== undefined) {
      if (call.method === pendingStepsMethod) return { value: await pendingSteps(mod) } as EventAnswer<N>
      if (call.method === hookTimesMethod) return { value: hookTimes() } as EventAnswer<N>
      if (call.method === finishStepsMethod) {
        const active = mod
        const opened = await installer.collect(() => Promise.race([runSteps(active).catch((error: unknown) => void toastFailure({ id: 'cmod:steps', message: 'Could not finish the setup', error, isCritical: true })), installer.shown()]))
        return { value: opened } as EventAnswer<N>
      }
    }
    if (event === 'classic.UserPromptSubmit' && phase === 'active' && !hasHeardSessionStart) {
      const { session_id, transcript_path, cwd } = e as EventInput<'classic.UserPromptSubmit'>
      if (session_id === (await claude().session.id())) await replaySessionStart({ session_id, transcript_path, cwd, hook_event_name: 'SessionStart', source: 'resume' })
    }
    const dispatched = () => router.dispatch(event, e, next, signal)
    const render = e as EventInput<'ui.render'>
    const hook = event === 'cmod.call' ? `cmod.call ${call.method}` : event === 'ui.render' ? `ui.render ${render.component}` : event
    const answer = runtime === undefined ? dispatched() : heldFor(runtime.claude.ui, definition.name, hook, dispatched)
    if (event !== 'ui.render' || render.component !== 'AbovePrompt' || runtime === undefined) return answer
    const table = runtime.claude.ui.resolve(render)
    return runtime.toaster.draw((await answer) as EventAnswer<'ui.render'>, table, render.props, render.requestId, markdownIn?.(table, styledAt(render, render.props.bodyColumns))) as EventAnswer<N>
  }

  return {
    get phase() {
      return phase
    },
    get mod() {
      return mod
    },
    get failure() {
      return failure
    },
    get toasts() {
      return runtime?.toaster.shown ?? []
    },
    async raise(method, payload) {
      if (raise === undefined || imports === undefined) throw new Error(`${definition.name} has not started, so ${method} has no listener yet.`)
      bind(imports)
      return raise(method, payload, unaborted)
    },
    async settingsLoaded() {
      await settingsLoaded?.()
    },
    async told() {
      await told?.()
    },
    touch() {
      runtime?.redraw.touch()
      if (mod !== undefined) engineOf(mod).parts?.touch()
    },
    async start(claudeCalls, read) {
      if (runtime !== undefined) return
      try {
        await startWith(claudeCalls, read)
      } catch (error) {
        if (!hasRuntime()) {
          phase = 'failed'
          failure ??= new Error(`${definition.name}: did not start: ${messageOf(error)}`, { cause: error })
        }
        throw error
      } finally {
        settleStart()
      }
    },
    async route<N extends RoutedEvent>(event: N, e: EventInput<N>, next: RouterNext<N>, signal?: AbortSignal): Promise<EventAnswer<N>> {
      if (event !== 'classic.SessionStart') return settledAfterAbort(routed(event, e, next, signal), signal)
      const started = (e as EventInput<'classic.SessionStart'>).session_id
      startingSession = started
      try {
        return await settledAfterAbort(routed(event, e, next, signal), signal)
      } finally {
        if (startingSession === started) startingSession = undefined
      }
    },
    async caught<N extends RoutedEvent>(event: N, e: EventInput<N>, next: RouterNext<N>, { error: { kind, message }, called }: Caught): Promise<EventAnswer<N>> {
      const call = e as EventInput<'cmod.call'>
      const isAsk = event === 'cmod.call' && call.to === definition.name && beforeAskOf(call) !== undefined
      const reasons: Readonly<Record<string, string>> = { timeout: overranHook, throw: message ?? 'it threw' }
      const reason = reasons[kind]
      if (reason === undefined) return isAsk ? ({ value: null } as EventAnswer<N>) : next(e)
      const error = new Error(reason)
      const failedBeneath = called && kind === 'throw' ? await next(e).then(() => undefined, messageOf) : undefined
      if (failedBeneath === undefined || failedBeneath !== message) toastFailure({ id: `stopped:${event}`, message: `Claude Code stopped its ${event.replace(/^classic\./, '')} hook`, error })
      return (startingRouter ?? router).dispatchFailure(event, e, error, next, called)
    },
  }
}

function afterPress(claude: ModSession, leavePress: () => Promise<void>): ModSession {
  if (claude.plugin.name === cmodPluginName) return claude
  const call: ModSession['cmod']['call'] = async (input) => {
    if (input.to === cmodPluginName) await leavePress()
    return claude.cmod.call(input)
  }
  return { ...claude, cmod: { call } }
}

async function createMod<State extends object, Declared extends Options>(definition: ModDefinition<State, string, Declared>, runtime: ModRuntime): Promise<ActiveMod<State, Declared>> {
  const { router, toaster } = runtime
  const report = (failure: Failure) => void toaster.fail(failure)
  let leavePress = async () => {}
  const claude = afterPress(timingCalls(answeringOwnCalls(withBareRefusals(runtime.claude), router)), () => leavePress())
  const added: string[] = []
  const announce = (feature: string) => {
    added.push(feature)
  }
  const [session, root, startCwd, home, configHome, cacheHome] = await Promise.all([claude.session.id().then(SessionId.parse), claude.session.root(), claude.session.cwd(), claude.env.home(), claude.env.configHome(), claude.env.cacheHome()])
  const configRoot = configHome ?? (home === undefined ? undefined : `${home}/.claude`)
  const places: Places = { home, configRoot, projectRoot: () => modState.root }
  let cwd = startCwd
  let loadedCwd = startCwd
  let staleCwd: string | undefined
  let forkedFrom: SessionId | undefined
  let parentAsked: Promise<SessionId | undefined> | undefined
  let hasEarlierPrompts = true
  let agentType: string | undefined
  let parts: DrawnParts | undefined
  const borrowed: BorrowedMarkdown = (styler, cached, input, scope) => {
    const name = `The markdown style of ${styler}`
    void parts?.fill(styler, cached, input, name)?.then(() => claude.ui.invalidate('ui.render'))
    const drawn = parts?.element(styler, cached, `${styler}/markdown:${scope}:`, name, `markdown:${styler}`)
    if (drawn !== undefined) return drawn ?? undefined
    return parts?.emptyReason(styler, cached).kind === 'waiting' ? Box({}) : undefined
  }
  const linker = async () => {
    const [found] = await provided.providers(devicesInterface)
    if (found === undefined) throw new Error(`No mod provides ${devicesInterface}, so cmod reaches no other device. anyhost links your devices.`)
    return found as InterfaceProvider<typeof devicesInterface>
  }
  const provided = createProviders({
    name: definition.name,
    call: (to, method, input) => new Promise((resolve) => claude.clock.after(0, () => resolve(claude.cmod.call({ to, method, input })))),
    changed: () => area.relisted(),
    after: (ms, run) => claude.clock.after(ms, run),
    report: (error) => report({ id: 'interfaces', message: 'A provider listener failed', error }),
    held: (label, run) => heldFor(claude.ui, definition.name, label, run),
    sessionOf: (id) => client.sessions.get(id),
  })
  runtime.providing(provided)
  const area = createUi<State>({ name: definition.name, claude, router, report, announce, mod: () => mod, borrowed, nextDraw: runtime.nextDraw, provided: () => provided.provided(), drawnIn: runtime.drawnIn, rest: runtime.redraw })
  leavePress = area.leavePress
  const files = createModFiles({ name: definition.name, served: () => provided.serveProvider(filesInterface) as InterfaceProvider<typeof filesInterface>, places, report })
  const askParent = async (): Promise<SessionId | undefined> => {
    if (definition.name === cmodPluginName) return undefined
    const givesUpAt = (await claude.clock.now()) + parentAskMs
    for (;;) {
      try {
        const parent = await claude.cmod.call({ to: cmodPluginName, method: 'forkParent', input: null })
        return SessionId.is(parent) ? parent : undefined
      } catch (error) {
        if (isStillInstalling(cmodPluginName, error) && (await claude.clock.now()) < givesUpAt) {
          await new Promise<void>((resolve) => claude.clock.after(parentRetryMs, resolve))
          continue
        }
        claude.ui.warn('fork:values', `${definition.name} starts without the session values of the conversation it was forked from: ${messageOf(error)}`)
        return undefined
      }
    }
  }
  const forkParent = () =>
    (parentAsked ??= askParent().then((parent) => {
      forkedFrom = parent
      return parent
    }))
  const stateChanged = (key?: string) => {
    area.changed(key)
    runtime.installer.changed()
  }
  const modState = createState<State>({ name: definition.name, initial: definition.state ?? {}, session, root, claude, report, changed: stateChanged, forkParent, data: runtime.dataFolder, runningSessions: async () => (await client.sessions.list({ running: true })).map(({ id }) => String(id)) })
  const modOptions = createOptions({ name: definition.name, declared: definition.options ?? {}, fromClaude: runtime.options, claude, report, changed: modState.changed })
  const hookOn = <H extends Hook>(hook: H, listener: HookListener<H>, failed?: (input: ClassicHookInputs[H], error: Error) => HookFields | undefined): Subscription =>
    router.add(`classic.${hook}`, classicHook(hook, listener, report), failed === undefined ? undefined : classicFailure(failed))
  const expand = (path: string) => (homePrefix.test(path) ? resolvedPath(path, places) : path)
  const settingsFile = (source: 'user' | 'project' | 'local'): SettingsFile => ({
    read: () => claude.settings.read({ source }),
    async update(values) {
      await claude.cmod.call({ to: cmodPluginName, method: 'updateSettings', input: { mod: definition.name, source, project: modState.root, values } })
    },
  })
  const client = createSessionsClient({
    name: definition.name,
    claude,
    report: (id, message, error) => report({ id, message, error }),
    hearChanges: (session, provider, heard) => (provided.serveProvider(sessionsInterface, provider) as { onChange(matcher: unknown, listener: (change: SequencedChange) => void): Registering }).onChange({ session }, heard),
    hookOn: (hook, listener, failed) => hookOn(hook as Hook, listener as HookListener<Hook>, failed),
    routeOn: (event: RoutedEvent, hook: unknown, failed?: unknown) => router.add(event, hook as never, failed as never),
    permissionRoutes: runtime.permissionRoutes,
    pace: runtime.redraw,
    account: () => {
      const acting = area.acting()
      return acting === undefined ? claude.session.id().then(sessionAccount) : Promise.resolve(acting)
    },
  })
  let followed: Parameters<typeof client.follow>[0] | undefined
  const watches = createWatches(() => provided.serveProvider(filesInterface) as unknown as FilesWatcher, report)
  const listing = createListing({
    claude,
    agents: () => provided.serveProvider(agentsInterface) as InterfaceProvider<typeof agentsInterface>,
    files,
    places,
    watches,
    run: (listener) => {
      bind(imports)
      return listener()
    },
    report,
  })
  router.add('tool.list', (e, next) => {
    listing.changed()
    return next(e)
  })
  const followFolders = (project: string, folder: string) => {
    if (followed === undefined) return
    followed = { ...followed, project, cwd: folder }
    client.follow(followed)
  }
  let device: Promise<Device> | undefined
  const settingsChangeOf = ({ source, file_path }: ClassicHookInputs['ConfigChange']): SettingsFileChange => ({ source: source.replace('_settings', '') as SettingsFileChange['source'], ...(file_path === undefined ? {} : { path: file_path }) })
  const matchedListener =
    (matcherOrListener: unknown, maybeListener: unknown): SettingsListener =>
    (change) =>
      (maybeListener === undefined || matches(change, matcherOrListener)) && ((maybeListener ?? matcherOrListener) as SettingsListener)(change)
  const settingsListeners = new Set<SettingsListener>()
  const loadingSettings: SettingsFileChange[] = []
  const settingsLoaded = async () => {
    if (loadingSettings.length === 0) return
    bind(imports)
    await Promise.all(
      loadingSettings.splice(0).flatMap((change) =>
        [...settingsListeners].map(async (listener) => {
          try {
            await listener(change)
          } catch (error) {
            report({ id: 'settings:onChange', message: 'The settings.onChange listener failed', error })
          }
        }),
      ),
    )
  }
  router.add('classic.ConfigChange', async (e, next) => {
    const below = await next(e)
    if (below.block === undefined && settingsListeners.size > 0) {
      loadingSettings.push(settingsChangeOf(e))
      claude.clock.after(settingsLoadMs, () => void settingsLoaded())
    }
    return below
  })
  const servedTelemetry = () => provided.serveProvider(telemetryInterface) as InterfaceProvider<typeof telemetryInterface>
  const servedMods = () => provided.serveProvider(modsInterface) as InterfaceProvider<typeof modsInterface>
  const imports: Imports = {
    sessions: client.sessions,
    commands: {
      list: () => commandsOf(claude),
      run: async (command, args) => {
        const { text, context } = await claude.command.run({ command, ...(args === undefined ? {} : { args }) })
        return { ...(text === undefined ? {} : { text }), ...(context === undefined || context.length === 0 ? {} : { note: context.join('\n') }) }
      },
      beforeRun: (...args: unknown[]) => client.listen('beforeRun', args),
      onRun: (...args: unknown[]) => client.listen('onRun', args),
    },
    tools: listing.tools,
    agents: listing.agents,
    roles: listing.roles,
    skills: listing.skills,
    hooks: listing.hooks,
    instructions: listing.instructions,
    config: {
      list: async () =>
        (await claude.config.list()).map(({ key, label, description, kind, value, options, provider, isLocked }) => ({
          key,
          label,
          kind,
          value,
          isLocked,
          ...(description === undefined ? {} : { description }),
          ...(options === undefined ? {} : { options }),
          ...(provider.plugin === 'engine' ? {} : { plugin: provider.plugin }),
        })),
    },
    settings: {
      user: settingsFile('user'),
      project: settingsFile('project'),
      local: settingsFile('local'),
      beforeChange: (matcherOrListener: unknown, maybeListener?: unknown) => {
        const listener = matchedListener(matcherOrListener, maybeListener)
        return hookOn('ConfigChange', async (input) => {
          const refuse = ((await listener(settingsChangeOf(input))) as { readonly refuse?: unknown } | undefined)?.refuse
          return typeof refuse === 'string' ? { block: refuse } : undefined
        })
      },
      onChange: (matcherOrListener: unknown, maybeListener?: unknown) => {
        const listener = matchedListener(matcherOrListener, maybeListener)
        settingsListeners.add(listener)
        return { remove: () => void settingsListeners.delete(listener) }
      },
    },
    model: { complete: (completion, options) => claude.model.complete(completion, options) },
    fs: {
      read: (path) => claude.fs.read(expand(path)),
      write: (path, text) => claude.fs.write(expand(path), text),
      exists: (path) => claude.fs.exists(expand(path)),
      find: (glob) => files.find(glob),
      list: async (path) => (await claude.fs.list(path === undefined ? undefined : expand(path))).map(({ name, kind, size, mtimeMs, isLink }) => ({ name, isFile: kind === 'file', isFolder: kind === 'dir', isLink, size, modifiedAt: mtimeMs })),
      async stat(path, options) {
        const { kind, size, mtimeMs, isLink, realPath } = await claude.fs.stat(expand(path), options)
        return { isFile: kind === 'file', isFolder: kind === 'dir', isLink, size, modifiedAt: mtimeMs, ...(realPath === undefined ? {} : { realPath }) }
      },
      onChange: ({ path }, listener) => watches.add([path].flat().map((each) => resolvedPath(each, places)), (change) => {
        bind(imports)
        return listener(change)
      }),
    },
    metadata: {
      read: (path) => files.read(path),
      update: (path, change) => files.update(path, change),
    },
    process: {
      run: (argv, init) => claude.process.run(argv, init),
      spawn: (argv, init) => claude.process.spawn({ ...init, argv }),
    },
    http: { fetch: (url, init) => claude.http.fetch(url, init) },
    device: {
      read: () =>
        (device ??= claude.device.read().catch((error: unknown) => {
          device = undefined
          throw error
        })),
      list: async () => (await (await linker()).devices()).map(({ isReachable, address: _address, ...each }) => ({ device: { ...each, id: DeviceId.parse(each.id) }, isReachable })),
      add: async (target) => {
        const added = await (await linker()).add({ ...target })
        return { ...added, id: DeviceId.parse(added.id) }
      },
      remove: async (each) => {
        await (await linker()).remove({ id: each.id, name: each.name })
      },
    },
    clipboard: {
      async write(text) {
        await toaster.copy(text)
      },
    },
    telemetry: {
      query: async (filter, options) => {
        const page = await servedTelemetry().query({ ...(filter.since === undefined ? {} : { since: filter.since }), ...(filter.name === undefined ? {} : { name: filter.name }), ...(filter.limit === undefined ? {} : { limit: filter.limit }), ...(filter.sessions === undefined ? {} : { sessions: [...filter.sessions] }), ...(filter.roles === undefined ? {} : { roles: [...filter.roles] }), ...(filter.attributes === undefined ? {} : { attributes: { ...filter.attributes } }) }, options)
        return { spans: page.spans.map((span) => ({ ...span, session: span.session === null ? null : SessionId.parse(span.session), device: { id: DeviceId.parse(span.device.id), name: span.device.name } })), unreached: page.unreached.map((device) => ({ id: DeviceId.parse(device.id), name: device.name })) }
      },
      sum: async ({ sessions, roles, ...filter }, { by, on }) => {
        const page = await servedTelemetry().sum({ ...filter, ...(sessions === undefined ? {} : { sessions: [...sessions] }), ...(roles === undefined ? {} : { roles: [...roles] }) }, { by: [...by], ...(on === undefined ? {} : { on }) })
        return { rows: page.rows, unreached: page.unreached.map((device) => ({ id: DeviceId.parse(device.id), name: device.name })) }
      },
      onChange: (listener) => servedTelemetry().onChange(({ session }) => {
        bind(imports)
        return listener({ session: SessionId.parse(session) })
      }),
    },
    artifacts: createModArtifacts({ served: () => provided.serveProvider(boardInterface) as InterfaceProvider<typeof boardInterface>, session: () => claude.session.id(), acting: () => area.acting() }),
    board: createModBoard({ served: () => provided.serveProvider(boardInterface) as InterfaceProvider<typeof boardInterface>, session: () => claude.session.id(), acting: () => area.acting() }),
    mods: {
      isLoaded: async (name) => (await claude.cmod.call({ to: cmodPluginName, method: loadedMethod, input: { name } })) === true,
      pendingSteps: async (name) => (await claude.cmod.call({ to: cmodPluginName, method: modPendingStepsMethod, input: { name } })) as readonly string[],
      finishSteps: async (name) => area.heard((await claude.cmod.call({ to: cmodPluginName, method: modFinishStepsMethod, input: { name } })) as readonly ModAsk[]),
      openSteps: async () => (await claude.cmod.call({ to: cmodPluginName, method: openStepsMethod, input: { hearsAsks: area.hearsAsks() } })) as readonly string[],
      needsReload: async () => (await claude.cmod.call({ to: cmodPluginName, method: needsReloadMethod, input: { hearsAsks: area.hearsAsks() } })) as readonly string[],
      onAsk: (listener) => area.onAsk((asked) => {
        bind(imports)
        return listener(asked)
      }),
      drawStep: async (name, props) => {
        const drawn = (await claude.cmod.call({ to: cmodPluginName, method: drawStepMethod, input: { name, props } })) as Extract<DrawnPart, { readonly tree: unknown }>
        const press = (handler: number, args: readonly unknown[]) =>
          void claude.cmod.call({ to: cmodPluginName, method: pressStepMethod, input: { name, press: { draw: drawn.draw, handler, args } } }).then(
            (asks) => area.heard(asks as readonly ModAsk[]),
            (error: unknown) => report({ id: `press:${name}`, message: `${name} did not take the press`, error, isCritical: true }),
          )
        return elementOf(drawn.tree, `${name}/${installView}:`, press) as JSX.Element
      },
      closeStep: async (name) => area.heard((await claude.cmod.call({ to: cmodPluginName, method: closeStepMethod, input: { name } })) as readonly ModAsk[]),
      list: async (options) => servedMods().list(options?.folder ?? (await claude.session.root())),
      onChange: (listener) => servedMods().onChange(() => {
        bind(imports)
        return listener()
      }),
    },
    provide: (name, methods) => provided.provide(name, methods),
    providers: (name) => provided.providers(name) as never,
  }
  const timer =(ms: number, subject: string, repeats: boolean, listener: () => unknown): ModTimer => {
    let isFiring = false
    let isRunning = true
    let firedAt = 0
    let isStallTold = false
    const tellStall = async () => {
      const ranMs = (await claude.clock.now()) - firedAt
      if (isStallTold || ranMs < Math.max(checked * stallTicks, stallMs)) return
      isStallTold = true
      claude.ui.warn(`${subject}:${ms}:stalled`, `${definition.name}: one run of its ${subject} ${ms} ms timer has gone on for ${Math.round(ranMs / 1000)} s, so the timer skipped every tick since. Give what the listener awaits a deadline.`)
    }
    const fire = () => {
      if (!repeats) isRunning = false
      if (isFiring) {
        void tellStall()
        return undefined
      }
      isFiring = true
      isStallTold = false
      return Promise.resolve()
        .then(async () => {
          firedAt = await claude.clock.now()
          bind(imports)
          return listener()
        })
        .catch((error: unknown) => report({ id: `${subject}:${ms}`, message: `The ${subject} ${ms} ms timer failed`, error }))
        .finally(() => {
          isFiring = false
        })
    }
    const checked = checkedMs(definition.name, `mod.${subject}`, ms)
    const started = !repeats ? claude.clock.after(checked, fire) : checked >= restMs ? runtime.redraw.every(checked, fire) : claude.clock.every(checked, fire)
    return {
      get isRunning() {
        return isRunning
      },
      stop() {
        isRunning = false
        started.cancel()
      },
    }
  }
  const hotkeys = await createHotkeys({ name: definition.name, declared: definition.hotkeys ?? {}, configRoot, claude, router, answerInput: area.answerInput, report })
  const secret = async (action: 'store' | 'get' | 'delete', key: string, value?: string): Promise<string> => {
    const { exitCode, stdout, stderr } = await claude.process.run(['cmod', 'secrets', action, definition.name, key], value === undefined ? undefined : { stdin: value })
    if (exitCode !== 0) throw new Error(`${definition.name}: mod.secrets.${action}: ${cmodError(stderr, 'secrets') || `cmod secrets ${formatExit(exitCode, '')}.`}`)
    return stdout
  }
  const mod: Mod<State, Declared> = {
    name: definition.name,
    folder: claude.plugin.root,
    dataFolder: runtime.dataFolder,
    cacheFolder: cacheFolder({ HOME: home, XDG_CACHE_HOME: cacheHome }, claude.plugin.name),
    secrets: {
      get: async (key) => (await secret('get', key)) || undefined,
      store: async (key, value) => void (await secret('store', key, value)),
      delete: async (key) => void (await secret('delete', key)),
    },
    state: modState.state,
    get options() {
      return modOptions.values as OptionValues<Declared>
    },
    hotkeys,
    every: (ms, listener) => timer(ms, 'every', true, listener),
    after: (ms, listener) => timer(ms, 'after', false, listener),
    use: (job) => job({ mod, announce, reserveName }),
    log: (text, options) => {
      if (options?.level === 'error') report({ id: `log:${text}`, message: text })
      else if (options?.level === 'warning') claude.ui.warn(`log:${text}`, `${definition.name}: ${text}`)
      else claude.ui.log(`${definition.name}: ${text}`, { to: options?.to ?? 'debug' })
    },
    panes: area.panes,
    views: area.views,
    pages: area.pages,
    resources: area.resources,
    settings: area.settings,
    widgets: area.widgets,
    styles: area.styles,
    toast: toaster.toast,
    ask: (question, options) => claude.ui.ask(question, options),
    dependencies: dependencyCalls(claude, (call, task) => beforeDeadline(claude.clock, callDeadline, call, () => task)),
  }
  bind(imports)
  const followSession = async (isAfterCd = false) => {
    try {
      const [nextRoot, reportedCwd] = await Promise.all([claude.session.root(), claude.session.cwd()])
      const oldCwd = cwd
      const hasMovedRoot = nextRoot !== modState.root
      if (isAfterCd && hasMovedRoot && relativePath(nextRoot, reportedCwd) === undefined) staleCwd = reportedCwd
      if (reportedCwd !== staleCwd) staleCwd = undefined
      const nextCwd = staleCwd === undefined ? reportedCwd : nextRoot
      if (!hasMovedRoot && nextCwd === oldCwd) return
      cwd = nextCwd
      followFolders(nextRoot, nextCwd)
      await modState.moveTo(nextRoot).catch((error: unknown) => {
        if (cwd === nextCwd) cwd = loadedCwd
        followFolders(modState.root, cwd)
        throw error
      })
      if (hasMovedRoot) await modOptions.load(nextRoot)
      loadedCwd = nextCwd
      if (!hasMovedRoot) area.changed()
      if (nextCwd === oldCwd) return
      const moved = { session_id: await claude.session.id(), cwd: nextCwd, hook_event_name: 'CwdChanged', old_cwd: oldCwd, new_cwd: nextCwd }
      await router.dispatch('classic.CwdChanged', moved as unknown as EventInput<'classic.CwdChanged'>, async () => ({}))
    } catch (error) {
      report({ id: 'cmod:follow', message: `Keeps the state of ${modState.root} until the next prompt or folder move`, error })
    }
  }
  const isHeadlessIn = async (id: SessionId) => (followed?.id === id ? followed.isHeadless : !(await claude.session.isInteractive()))
  const followCurrent = async (id: SessionId, title: string | undefined) => {
    const [model, usage, isHeadless] = await Promise.all([claude.session.model(), claude.session.usage(), isHeadlessIn(id)])
    followed = { id, title: title ?? '', project: modState.root, cwd, model, harness: claudeCodeHarness, isHeadless, metadata: {}, startedAt: new Date(usage.startedAt).toISOString(), ...(forkedFrom === undefined ? {} : { forkedFrom }), ...(agentType === undefined ? {} : { agentType }) }
    client.follow(followed)
  }
  const followPrompted = async (id: SessionId, title: string | undefined) => {
    if (followed?.id !== id) return followCurrent(id, title)
    followed = { ...followed, title: title ?? '', project: modState.root, cwd }
    client.follow(followed)
    void followCurrent(id, title).catch((error: unknown) => report({ id: 'cmod:current', message: 'Kept the details of the session from before', error }))
  }
  router.add('classic.SessionStart', async (e, next) => {
    agentType = e.agent_id === undefined ? (e.agent_type ?? agentType) : agentType
    const previous = followed?.id
    if (e.source === 'fork' && previous !== undefined && previous !== e.session_id) forkedFrom = SessionId.parse(previous)
    else if (e.session_id !== previous) {
      forkedFrom = undefined
      parentAsked = undefined
    }
    hasEarlierPrompts = e.source !== 'startup' && e.source !== 'clear'
    await followCurrent(SessionId.parse(e.session_id), e.session_title).catch((error: unknown) => report({ id: 'cmod:current', message: 'Kept the details of the session from before', error }))
    await modState.switchSession(e.session_id, e.source, e.transcript_path).catch((error: unknown) => {
      report({ id: 'cmod:session', message: `Kept its session values from before the ${e.source}`, error })
    })
    return next(e)
  })
  router.add('classic.SessionEnd', async (e, next) => {
    await modState.end()
    return next(e)
  })
  router.add('classic.UserPromptSubmit', async (e, next) => {
    staleCwd = undefined
    const [, own] = await Promise.all([followSession(), claude.session.id()])
    if (e.session_id !== own) return next(e)
    const isPerson = e.source === undefined || e.source === 'user' || e.source === 'sdk'
    await followPrompted(SessionId.parse(e.session_id), e.session_title || (isPerson && !hasEarlierPrompts && client.sessions.current.title === '' ? firstLine(e.prompt) : undefined)).catch((error: unknown) => report({ id: 'cmod:current', message: 'Kept the details of the session from before', error }))
    return next(e)
  })
  for (const event of ['classic.PostToolUse', 'classic.PostToolUseFailure'] as const) {
    router.add(event, async (e, next) => {
      if (shellTools.includes(e.tool_name)) await followSession()
      return next(e)
    })
  }
  router.add('command.run', async (e, next) => {
    const answer = await next(e)
    if (e.command === 'cd') {
      await followSession(true)
      conversations?.moved()
    }
    return answer
  })
  router.add('skill.prompt', userSkillHook(claude))
  router.add('ui.press', (e, next) => area.asked(() => next(e)))
  let api: Readonly<Record<string, (input: never) => unknown>> = {}
  let servedParts: Parts | undefined
  const reportPart = (id: string, message: string, error: unknown) => report({ id, message, error })
  const tellRefusedPress = (to: string, error: unknown) => {
    if (messageOf(error).includes(stalePress)) toaster.toast.warning(`The ${to} button was from an older drawing, so nothing ran`, { id: `press:${to}`, description: 'Press the button it shows now.' })
    else report({ id: `press:${to}`, message: `${to} did not take the press`, error, isCritical: true })
  }
  const pressElsewhere = (to: string, input: PartPress) =>
    void claude.cmod.call({ to, method: partMethods.press, input }).catch((error: unknown) => {
      parts?.forget(to)
      claude.ui.invalidate('ui.render')
      tellRefusedPress(to, error)
    })
  parts = drawnParts({ claude, report: reportPart, press: (to, input) => (servedParts === undefined ? pressElsewhere(to, input) : servedParts.press(to, input)) })
  const served = runtime.serveCmodPlugin?.({ claude, router, store: runtime.store, project: () => modState.root, report: reportPart, clear: (id) => toaster.toast.dismiss(id), tellRefusedPress, parts, markdownIn: area.markdownIn, markdownDrawing: area.markdownDrawing, rowDrawing: area.rowDrawing, tellStylers: area.restyled, redraw: runtime.redraw })
  const conversations = served?.conversations
  const widgets = served?.widgets
  servedParts = served?.parts
  const tellColor = (to: string, told: SessionColor) => {
    if (told.session === '' || to === cmodPluginName) return
    claude.clock.after(0, () =>
      void claude.cmod.call({ to, method: conversationMethods.sessionColor, input: told }).catch((error: unknown) => {
        if (!isStillInstalling(to, error) && !isNoMethod(to, conversationMethods.sessionColor, error)) claude.ui.warn('color:tell', `cmod: ${to} did not hear the session's color: ${messageOf(error)}`)
      }),
    )
  }
  conversations?.onColor((told) => {
    client.recolor(told)
    for (const { mod: to } of servedParts?.declared() ?? []) tellColor(to, told)
  })
  const tellMetadata = (to: string, told: ToldMetadata | undefined) => {
    if (told === undefined || to === cmodPluginName) return
    claude.clock.after(0, () =>
      void claude.cmod.call({ to, method: conversationMethods.sessionMetadata, input: told }).catch((error: unknown) => {
        if (!isStillInstalling(to, error) && !isNoMethod(to, conversationMethods.sessionMetadata, error)) claude.ui.warn('metadata:tell', `cmod: ${to} did not hear the session's metadata: ${messageOf(error)}`)
      }),
    )
  }
  conversations?.onMetadata((told) => {
    client.redescribe(told)
    for (const { mod: to } of servedParts?.declared() ?? []) tellMetadata(to, told)
  })
  const asking = new Map<string, AbortController>()
  const replyToAsk = async (ask: BeforeAsk, replyTo: string) => {
    const cancel = new AbortController()
    asking.set(replyTo, cancel)
    await new Promise<void>((resolve) => claude.clock.after(0, resolve))
    const reply = await client.answerBefore(ask.session, ask.event, ask.change, cancel.signal, ask.process).then(
      (value) => ({ replyTo, value: value ?? null }),
      (error: unknown) => {
        const refusal = client.failedBefore(ask.session, ask.event, ask.change, error instanceof Error ? error : new Error(messageOf(error)))
        return refusal === undefined ? { replyTo, error: messageOf(error) } : { replyTo, value: refusal }
      },
    )
    asking.delete(replyTo)
    if (!cancel.signal.aborted) await claude.cmod.call({ to: cmodPluginName, method: conversationMethods.reply, input: reply }).catch((error: unknown) => report({ id: 'cmod:reply', message: 'Could not send the cmod plugin the answer of a listener', error }))
  }
  router.add('cmod.call', async (e, next) => {
    if (e.to !== definition.name) return next(e)
    const call = e as typeof e & { readonly caller?: string }
    if (e.method === conversationMethods.changed && call.caller === cmodPluginName) {
      const { session: changedSession, change } = e.input as { readonly session: SessionId; readonly change: SessionChange }
      client.changed(changedSession, change, next.signal)
      return { value: null }
    }
    if (e.method === conversationMethods.sessionColor && call.caller === cmodPluginName) {
      client.recolor(e.input as SessionColor)
      return { value: null }
    }
    if (e.method === conversationMethods.currentSession && definition.name === cmodPluginName && conversations !== undefined) return { value: { color: conversations.color(), metadata: (await conversations.describedMetadata()) ?? null } }
    if (e.method === conversationMethods.sessionMetadata && call.caller === cmodPluginName) {
      client.redescribe(e.input as ToldMetadata)
      return { value: null }
    }
    if (e.method === conversationMethods.cancel && call.caller === cmodPluginName) {
      const { replyTo } = e.input as { readonly replyTo: string }
      asking.get(replyTo)?.abort(new Error(`${definition.name}: the cmod plugin cancelled this listener.`))
      provided.cancel(replyTo)
      return { value: null }
    }
    const forProvider = call.caller === undefined ? undefined : provided.answer(e.method, e.input ?? {}, call.caller, next.signal)
    if (forProvider !== undefined) return forProvider.then((value) => ({ value }), (error: unknown) => ({ deny: messageOf(error) }))
    const ask = beforeAskOf(call)
    if (ask?.replyTo !== undefined) {
      void replyToAsk(ask, ask.replyTo)
      return { value: { isReplying: true } }
    }
    if (ask !== undefined) return { value: (await client.answerBefore(ask.session, ask.event, ask.change, next.signal, ask.process)) ?? null }
    if (e.method === partMethods.changed && call.caller !== undefined && servedParts !== undefined) {
      const update = e.input as PartsUpdate
      if (update.parts !== undefined && conversations !== undefined) {
        tellColor(call.caller, conversations.color())
        tellMetadata(call.caller, conversations.metadata())
      }
      return { value: { isHeld: servedParts.update(call.caller, update), stylers: servedParts.stylers() } }
    }
    const stepped = call.caller === undefined ? undefined : servedParts?.steps(e.method, e.input, call.caller)
    if (stepped !== undefined) return stepped.then((value) => ({ value }), (error: unknown) => ({ deny: `${definition.name}: ${messageOf(error)}` }))
    if (call.caller !== undefined) {
      const turn = e.method === partMethods.draw ? (e.input as { readonly turn?: TurnData }).turn : undefined
      const answered = area.answer(e.method, turn === undefined ? e.input : { ...(e.input as PartDraw), turn: client.turn(turn) }, call.caller)
      if (answered !== undefined) return answered.catch((error: unknown) => ({ deny: `${definition.name}: ${messageOf(error)}` }))
    }
    const served = await conversations?.answer(call)
    return served ?? answerCall(definition.name, api, e)
  }, (e, error) => {
    if (e.to !== definition.name) return undefined
    const ask = beforeAskOf(e)
    return ask === undefined ? { deny: `${definition.name}: ${error.message}` } : { value: client.failedBefore(ask.session, ask.event, ask.change, error) ?? null }
  })
  const agents = toolCalls(claude, router)
  keepEngine(mod, {
    claude,
    router,
    toolCalls: agents,
    report,
    hasPermissionCheck: () => runtime.permissionRoutes() !== undefined,
    answerInput: area.answerInput,
    markdownIn: area.markdownIn,
    keepReplies: area.keepReplies,
    spawnCmod: (args, env) => spawnCmod(claude, args, session, env),
    isInstalledCopy: runtime.isInstalledCopy,
    watches,
    interfaces: provided,
    ...(widgets === undefined ? {} : { widgets }),
    onServeUnreached: (listener) => conversations?.onUnreached(listener),
    onStoreChange: (listener) => conversations?.onStoreChange(listener),
    storeChanged: (part) => conversations?.tellStore(part),
    reloadSession: async () => conversations?.reloadSession(),
    onReload: (reload) => conversations?.onReload(reload),
    holdMailUntil: (started) => conversations?.holdMailUntil(started),
    ...(servedParts === undefined ? {} : { parts: servedParts }),
  })
  const heardSession = async () => {
    const held = await whileCmodInstalls(() => claude.cmod.call({ to: cmodPluginName, method: conversationMethods.currentSession, input: null }), claude.clock.after, callDeadline.ms).catch((error: unknown) => {
      if (!isNoMethod(cmodPluginName, conversationMethods.currentSession, error)) claude.ui.warn('session:held', `${definition.name} starts before it heard its session's metadata: ${messageOf(error)}`)
      return null
    })
    if (!isObject(held)) return
    if (isObject(held['color'])) client.recolor(held['color'] as SessionColor)
    if (isObject(held['metadata'])) client.redescribe(held['metadata'] as ToldMetadata)
  }
  const names = new Set<string>()
  const reserveName = (type: string, name: string, taken: string): Reservation => {
    const key = `${type}:${name}`
    if (names.has(key)) throw new Error(taken)
    names.add(key)
    return { remove: () => void names.delete(key) }
  }
  const removeUndeclaredServices = async () => {
    if (!(await runtime.isInstalledCopy())) return
    for (const { name } of await claude.fs.list(serviceFolder(runtime.store, definition.name)).catch(ifMissing([]))) {
      const program = name.endsWith('.json') ? name.slice(0, -'.json'.length) : undefined
      if (program !== undefined && !names.has(`service:${program}`)) await runCmod(claude, ['program', definition.name, '--remove-service', '--', program], session)
    }
  }
  try {
    await failsAs('its state did not load', () => modState.load())
    await failsAs('its options did not load', () => modOptions.load(root))
    const missing = modOptions.missing
    if (missing.length > 0) throw new MissingOptions(missing, missing.map((key) => definition.options?.[key]?.title ?? key))
    agentType = await failsAs('its session info did not load', async () => (await claude.session.info()).agentType)
    await failsAs('the details of its session did not load', () => followCurrent(session, undefined))
    if (definition.name !== cmodPluginName) await heardSession()
    bind(imports)
    const returned = await failsAs('its setup function threw', () => definition.setup(mod))
    conversations?.ready()
    api = apiOf(definition.name, returned)
    await failsAs('its open panes did not load', () => area.restorePanes())
    await client.subscribed()
    if (definition.name !== cmodPluginName) void provided.started()
  } catch (error) {
    if (definition.name !== cmodPluginName) void provided.started(messageOf(error))
    throw error
  }
  area.started()
  void removeUndeclaredServices().catch((error: unknown) => report({ id: 'program:services', message: 'Could not stop a service it no longer runs', error }))
  return { mod, added, imports, raise: client.raise, settingsLoaded, area }
}

function apiOf(name: string, returned: unknown): Readonly<Record<string, (input: never) => unknown>> {
  if (returned === undefined || returned === null) return {}
  if (typeof returned !== 'object' || !Object.values(returned).every((method) => typeof method === 'function')) throw new Error(`${name}: setup returns its API, an object of methods other mods call, or nothing. It returned ${typeof returned === 'object' ? 'an object with values that are not methods' : typeof returned}.`)
  return returned as Readonly<Record<string, (input: never) => unknown>>
}

const longestTimerMs = 2_147_483_647

function checkedMs(name: string, subject: string, ms: number): number {
  if (!Number.isInteger(ms) || ms <= 0 || ms > longestTimerMs) throw new Error(`${name}: ${subject} is ${ms}. Give a whole number of milliseconds above 0 and at most ${longestTimerMs}.`)
  return ms
}

type BeforeAsk = { readonly session: SessionId; readonly event: BeforeEvent; readonly change: SessionChange; readonly process?: SessionData['process']; readonly replyTo?: string }

function beforeAskOf(call: EventInput<'cmod.call'> & { readonly caller?: string }): BeforeAsk | undefined {
  return call.method === conversationMethods.before && call.caller === cmodPluginName ? (call.input as BeforeAsk) : undefined
}

async function failsAs<Value>(subject: string, step: () => Value | Promise<Value>): Promise<Value> {
  try {
    return await step()
  } catch (error) {
    throw new Error(`${subject}: ${messageOf(error)}`, { cause: error })
  }
}

function progressOf({ done, total, label }: Extract<RunnerEvent, { type: 'progress' }>): RenderElement {
  return Box({ gap: 2, children: [Progress({ value: total > 0 ? (done / total) * 100 : 0 }), Text({ dimColor: true, wrap: 'truncate-end', children: label })] })
}
