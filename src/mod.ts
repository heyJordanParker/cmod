import { program } from '../node_modules/@cmodjs/core/jobs/program.js'
import { slashCommand } from '../node_modules/@cmodjs/core/jobs/slash-command.js'
import { agents, defineMod, device, fs, longestMs, messageOf, mods, process, Prompt, provide, providers, roles, Session, SessionId, sessions, settings, type Mod, type Timer } from '../node_modules/@cmodjs/core/mod.js'
import { buildFailuresPath, cmodPluginName, hasLinkedMods, isObject, linkedCheckoutsOf, linksPath, parseEvent, parseLinks, parsePluginsChanged, parsePluginsOff, pendingStepsMethod, pluginsChangedPath, pluginsOffPath } from '../node_modules/@cmodjs/core/records.js'
import { heldInput } from '../node_modules/@cmodjs/core/runtime/held.js'
import { option } from '../node_modules/@cmodjs/core/options.js'
import { isNotInstalled, isStillInstalling, isUnanswered, loadedMethod, modPendingStepsMethod } from '../node_modules/@cmodjs/core/runtime/dependencies.js'
import { engineOf } from '../node_modules/@cmodjs/core/runtime/engine.js'
import type { Parts } from '../node_modules/@cmodjs/core/runtime/parts.js'
import { partMethods, type PartList } from '../node_modules/@cmodjs/core/runtime/ui.js'
import { MissingMachineId } from '../node_modules/@cmodjs/core/runtime/device.js'
import { deviceNote } from '../node_modules/@cmodjs/core/session/context/turn/device.js'
import { startedMetadata, type SessionData } from '../node_modules/@cmodjs/core/session/conversation.js'
import { failedMethod, type LoggedFailure } from '../node_modules/@cmodjs/core/runtime/toaster.js'
import { cmodError, isHeld, runCmod } from '../node_modules/@cmodjs/core/runtime/programs.js'
import { ifMissing } from '../node_modules/@cmodjs/core/utils/paths.js'
import { formatExit } from '../node_modules/@cmodjs/core/utils/text.js'
import { sessionFiles } from '../node_modules/@cmodjs/core/runtime/session-files.js'
import { sessionKeyOf } from '../node_modules/@cmodjs/core/runtime/state.js'
import { conversationMethods } from '../node_modules/@cmodjs/core/runtime/sessions.js'
import { configRootOf, failureLog, readJson, settings as settingsView, settingsMemory, settingsSession, storeOf, type SettingsState } from './settings.js'
import { history, historyMemory, historySession, type HistoryState } from './history.js'
import { sidebar, sidebarSession, type SidebarState } from './sidebar.js'

export type CmodPluginState = {
  readonly global: { installedPlugins: readonly string[] | null; boundHotkeys: readonly string[] }
  readonly session: { tip: string | null; rules: Readonly<Record<string, Readonly<Record<string, string>>>> | null; ruleFolders: Readonly<Record<string, string>> | null; roles: Readonly<Record<string, string>> | null; launchedRoles: Readonly<Record<string, string>> | null } & SidebarState['session'] & SettingsState['session'] & HistoryState['session']
  readonly memory: SettingsState['memory'] & HistoryState['memory']
}

const cmodGlobal: CmodPluginState['global'] = { installedPlugins: null, boundHotkeys: [] }


const cmodSession: CmodPluginState['session'] = { tip: null, rules: null, ruleFolders: null, roles: null, launchedRoles: null, ...sidebarSession, ...settingsSession, ...historySession }

type InstalledCopy = { readonly version: string; readonly installPath: string; readonly projectPath?: string }

type Versions = Readonly<Record<string, string>>

const nameOf = (id: string) => id.replace(/@[^@]*$/, '')

function versionsByName(versions: Versions): ReadonlyMap<string, string> {
  const named = new Map<string, string>()
  for (const [id, version] of Object.entries(versions)) if (!named.has(nameOf(id))) named.set(nameOf(id), version)
  return named
}

let loaded: Versions = {}

let loadedMods: ReadonlySet<string> = new Set()


const isMod = (dependencies: unknown) => Array.isArray(dependencies) && dependencies.some((dependency) => (typeof dependency === 'string' ? nameOf(dependency) : isObject(dependency) ? dependency['name'] : undefined) === cmodPluginName)

const unloaded = new Set<string>()

let toldParts: Pick<Parts, 'declared'> | undefined

let loading: Promise<unknown> = Promise.resolve()

function namedIn({ name }: { readonly name?: unknown }, method: string): string {
  if (typeof name !== 'string') throw new Error(`${method} takes the name of a mod, as { name: 'my-mod' }.`)
  return name
}

export const isLoaded = async (name: string): Promise<boolean> => {
  await loading
  return Object.keys(loaded).some((id) => nameOf(id) === name) || (!unloaded.has(name) && toldParts?.declared().some((told) => told.mod === name) === true)
}

const newestMessages = 8

const reloadDelayMs = 500

const linkedWaitMs = 35_000

const linkedAfterTurnMs = 5000

const watchCheckMs = 10_000

const watchStaleMs = 15_000

const reloadEcho = '<command-name>/reload-plugins</command-name>'

const skillsEcho = '<command-name>/reload-skills</command-name>'

const reloadOutputs = 2

const reloadNote = '<local-command-caveat>cmod reloaded the plugins and skills.</local-command-caveat>'

const reloadToast = 'reload'

const oldReloadKey = /^cmod:(hiding-reload|versions-before-reload):/

const shownChanges = 3

const modsStartMs = 90_000

const modProbeMs = 2000

type SyncedRules = {
  readonly linked: readonly { readonly mod: string; readonly folder: string; readonly source: string; readonly rules: readonly { readonly name: string; readonly isGlobal: boolean; readonly text: string }[] }[]
  readonly placed: readonly string[]
  readonly removed: readonly string[]
}

function tipKeyOf(name: string, tip: string, session: string): string {
  return sessionKeyOf(name, `tips.${tip}`, session)
}

async function tipOf(mod: Mod<CmodPluginState>): Promise<string | null> {
  const messages = await engineOf(mod).claude.session.messages({ last: newestMessages })
  if (messages.length === 0) return null
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(messages)))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

type SendMessageResult = { readonly success: boolean; readonly message: string; readonly msg_id?: string }

export const cmodPlugin = defineMod({
  name: 'cmod',
  state: { global: cmodGlobal, session: cmodSession, memory: { ...settingsMemory, ...historyMemory } },
  options: {
    releaseIdleAfter: option.text({
      title: 'Release idle sessions after',
      description: 'How long a session cmod started waits with no turn before cmod ends its Claude Code process, such as 30s, 2m, or 1h. It starts again the moment someone opens or messages the session. never keeps every process running.',
      default: '24h',
    }),
    releaseHoldWhileShown: option.text({
      title: 'Keep a shown session running for',
      description: 'How long after an app last shows a session cmod keeps its process running, such as 90s. off keeps nothing for a shown session.',
      default: '90s',
    }),
    releaseMaxBackgroundHold: option.text({
      title: 'Keep background work running for',
      description: "The longest cmod keeps an idle session's process running for a background task it still runs, such as 4h or 24h.",
      default: '4h',
    }),
    releaseRestingAfter: option.text({
      title: 'Release a resting session after',
      description: 'How long after a resting session, one the person snoozed, settled, or archived, leaves every screen cmod ends its Claude Code process, such as 5m or 1h.',
      default: '5m',
    }),
  },
  hotkeys: {
    sidebar: { title: 'Show or hide the Sidebar', default: 'meta+0' },
    settings: { title: 'Show or hide Settings', default: 'meta+m' },
    history: { title: 'Show or hide History', default: 'meta+h' },
  },

  async setup(mod) {
    const triedRemovals = new Set<string>()
    const { claude, router, report, widgets, parts } = engineOf(mod)
    if (widgets === undefined) throw new Error('cmod draws no widgets, because the cmod plugin started without them.')
    toldParts = parts
    // Registered first, so a typed command counts as activity before its own handler runs.
    for (const event of ['turn.start', 'turn.step', 'turn.complete', 'prompt.submit', 'session.receive', 'command.run', 'ui.press', 'ui.scroll'] as const) {
      router.add(event, async (e, next) => {
        parts?.touch()
        return next(e)
      })
    }
    provide('cmod/Opener', {
      kinds: () => ['agent'],
      open: async (reference) => {
        if (reference.kind !== 'agent') return null
        for (const terminal of await providers('cmod/Terminal')) {
          const isShown = await terminal.show(reference.id, 'focus').then(() => true, (error: unknown) => (error instanceof Error ? false : Promise.reject(error)))
          if (isShown) return { isOpened: true }
        }
        return null
      },
    })
    let finishRead = () => {}
    loading = new Promise<void>((resolve) => (finishRead = resolve))
    loaded = {}
    loadedMods = new Set()
    unloaded.clear()
    const settledMods = new Set<string>()
    const settleWaiters = new Set<() => void>()
    const probing = new Set<string>()
    const settled = (name: string) => {
      settledMods.add(name)
      for (const check of settleWaiters) check()
    }
    engineOf(mod).holdMailUntil(async (deciders) => {
      await loading
      const unsettled = () => [...loadedMods].filter((name) => deciders.has(name) && !settledMods.has(name))
      const probe = (name: string) => {
        if (probing.has(name)) return
        probing.add(name)
        void claude.cmod.call({ to: name, method: partMethods.list, input: null }).then(
          () => settled(name),
          (error: unknown) => {
            if (!isStillInstalling(name, error) && !isUnanswered(error)) return settled(name)
            mod.after(modProbeMs, () => {
              probing.delete(name)
              if (settleWaiters.size > 0 && !settledMods.has(name)) probe(name)
            })
          },
        )
      }
      for (const name of unsettled()) probe(name)
      if (unsettled().length === 0) return
      await new Promise<void>((resolve) => {
        const done = () => {
          settleWaiters.delete(check)
          timer.stop()
          resolve()
        }
        const check = () => {
          if (unsettled().length === 0) done()
        }
        const timer = mod.after(modsStartMs, () => {
          claude.ui.warn('mail:mods', `cmod: gave its session mail ${modsStartMs / 1000} s after it came, though ${unsettled().join(', ')} had not started`)
          done()
        })
        settleWaiters.add(check)
        check()
      })
    })

    const server = mod.use(program({ command: ['cmod', 'serve'], isService: true, processType: 'Interactive' }))
    engineOf(mod).onServeUnreached(() => void server.ready().catch((error: unknown) => report({ id: 'serve', message: 'cmod serve did not start, so this session reaches no other session', error })))
    const shown = sidebar(mod, settingsView(mod), (isShown) => history(mod, isShown))
    mod.hotkeys.sidebar.onPress(() => shown.toggle())
    mod.hotkeys.settings.onPress(() => shown.toggleSettings())
    mod.hotkeys.history.onPress(() => shown.toggleHistory())

    mod.use(
      slashCommand({
        name: 'mods',
        description: 'Open Settings, where you turn your mods off or remove them, and change their options, hotkeys, pages, and widgets',
        argumentHint: '[mod]',
        immediate: true,
        reply: ({ positionals }) => shown.openSettings(positionals[0]),
      }),
    )
    mod.use(
      slashCommand({
        name: 'history',
        description: 'Show this session as a map: each prompt with what Claude did for it, and press a row to scroll the conversation there',
        immediate: true,
        reply: () => shown.openHistory(),
      }),
    )

    const bindHotkeys = async (unbound: readonly (readonly [string, { readonly title: string; readonly default: string }])[]) => {
      for (const [name, hotkey] of unbound) {
        if (mod.hotkeys[name as keyof typeof mod.hotkeys].combo === undefined) {
          const { exitCode, stderr } = await process.run(['cmod', 'hotkeys', 'set', claude.plugin.root, name, hotkey.default])
          if (exitCode !== 0) {
            report({ id: `hotkey:${name}`, message: `Could not bind ${hotkey.default} to ${hotkey.title}`, description: `cmod hotkeys set ${formatExit(exitCode, cmodError(stderr, 'hotkeys'))}` })
            continue
          }
        }
        mod.state.global.boundHotkeys = [...mod.state.global.boundHotkeys, name]
      }
    }
    const unbound = Object.entries(cmodPlugin.hotkeys ?? {}).filter(([name]) => !mod.state.global.boundHotkeys.includes(name))
    if (unbound.length > 0) void bindHotkeys(unbound).catch((error: unknown) => report({ id: 'hotkeys', message: 'Could not bind the hotkeys', error }))

    const store = await storeOf(mod)
    const changed = pluginsChangedPath(store)
    const configRoot = await configRootOf(mod)
    const pluginsFile = configRoot === undefined ? undefined : `${configRoot}/plugins/installed_plugins.json`
    const pluginsState = async () => {
      const marked = parsePluginsChanged(await fs.read(changed).catch(ifMissing('')))
      const plugins = JSON.stringify([marked.command, pluginsFile === undefined ? '' : await fs.read(pluginsFile).catch(ifMissing('')), (await settings.user.read())['enabledPlugins'] ?? null])
      return { plugins, linked: marked.linked }
    }
    const sessionValues = sessionFiles(claude, mod.dataFolder)
    const forgetOldReloadKeys = async () => {
      for (const key of await claude.store.keys()) if (oldReloadKey.test(key)) await claude.store.delete(key)
    }
    void forgetOldReloadKeys().catch((error: unknown) => claude.ui.warn('reload:old-keys', `cmod: kept the reload keys of ended sessions: ${messageOf(error)}`))
    const loadedPlugins = async (): Promise<{ readonly versions: Versions; readonly mods: ReadonlySet<string> }> => {
      if (pluginsFile === undefined) return { versions: {}, mods: new Set() }
      const installed = JSON.parse(await fs.read(pluginsFile).catch(ifMissing('{}'))) as { readonly plugins?: Readonly<Record<string, readonly InstalledCopy[]>> }
      const enabled = (await claude.settings.read())['enabledPlugins'] as Readonly<Record<string, unknown>> | undefined
      const root = await claude.session.root()
      const plugins = await Promise.all(
        Object.entries(installed.plugins ?? {}).map(async ([id, copies]) => {
          const loaded = copies.find((copy) => copy.projectPath === root) ?? copies.find((copy) => copy.projectPath === undefined)
          if (enabled?.[id] !== true || loaded === undefined) return []
          const manifest = JSON.parse(await fs.read(`${loaded.installPath}/.claude-plugin/plugin.json`).catch(ifMissing('{}'))) as { readonly version?: unknown; readonly dependencies?: unknown }
          const startsHooks = isMod(manifest.dependencies) && (await fs.exists(`${loaded.installPath}/hooks/hooks.json`))
          return [{ id, version: typeof manifest.version === 'string' ? manifest.version : loaded.version, isMod: startsHooks }]
        }),
      )
      return { versions: Object.fromEntries(plugins.flat().map(({ id, version }) => [id, version])), mods: new Set(plugins.flat().flatMap(({ id, isMod }) => (isMod ? [nameOf(id)] : []))) }
    }
    const loadedVersions = async () => (await loadedPlugins()).versions
    const readLoaded = async () => {
      const previous = loaded
      const read = await loadedPlugins()
      loaded = read.versions
      loadedMods = read.mods
      for (const check of settleWaiters) check()
      for (const id of Object.keys(previous)) if (!Object.hasOwn(loaded, id)) unloaded.add(nameOf(id))
      for (const id of Object.keys(loaded)) unloaded.delete(nameOf(id))
    }
    const keepLoaded = () => readLoaded().catch((error: unknown) => report({ id: 'loaded', message: 'Could not read which plugins this session loaded', error }))
    void keepLoaded().finally(finishRead)
    const askParts = async () => {
      await loading
      const recorded = (await claude.fs.list(`${store}/records`).catch(ifMissing([]))).flatMap((entry) => (entry.name.endsWith('.json') ? [entry.name.slice(0, -'.json'.length)] : []))
      const placed = Object.values(widgets.layout().areas).flatMap((rows) => rows.flatMap((row) => [...row.left, ...row.right])).map((key) => key.slice(0, key.indexOf('/')))
      const told = new Set((parts?.declared() ?? []).map((each) => each.mod))
      const asked = [...new Set([...loadedMods, ...recorded, ...placed])].filter((name) => name !== cmodPluginName && name !== 'claude' && !told.has(name))
      await Promise.all(
        asked.map((name) =>
          claude.cmod.call({ to: name, method: partMethods.list, input: null }).then(
            (listing) => void parts?.update(name, { parts: listing as PartList }),
            (error: unknown) => {
              if (!isStillInstalling(name, error) && !isNotInstalled(name, error)) claude.ui.warn(`parts:list:${name}`, `cmod: ${name} did not list its parts, so its views and widgets show once it starts again: ${messageOf(error)}`)
            },
          ),
        ),
      )
    }
    void askParts().catch((error: unknown) => report({ id: 'parts:ask', message: "Could not ask the session's mods for their parts", error }))

    let loadedState = await pluginsState()
    const startedAt = new Map<string, number>()
    const changedLinked = ({ linked }: typeof loadedState) => [...linked].filter(([name, at]) => loadedState.linked.get(name) !== at && at > (startedAt.get(name) ?? -Infinity))
    let isLinkedCheckDue = false
    let linkedWait: Timer | undefined
    let needingReload: readonly string[] = []
    const needReload = (names: readonly string[]) => {
      needingReload = names
      parts?.needsReload(names)
    }
    let isReloadDue = false
    let reloadWait: Timer | undefined
    const reloadAfter = (ms: number, readsRecord = false) => {
      reloadWait?.stop()
      reloadWait = mod.after(ms, () => reloadWhenIdle(readsRecord))
    }
    let reloading = Promise.resolve()
    let isWorking = false
    let isBuildCheckDue = false
    const isBusyByRecord = async () => {
      const session = (await claude.cmod.call({ to: mod.name, method: conversationMethods.session, input: { session: await claude.session.id() } })) as SessionData
      return session.process?.status === 'running' || session.process?.status === 'waiting'
    }
    const isPromptHeld = async () => parts?.isShown() === true || (await claude.prompt.read()).text.trim() !== ''
    const reloadWhenIdle = (readsRecord: boolean) => {
      reloading = reloading
        .then(async () => {
          if (!isReloadDue || isWorking) return
          const isBusy = readsRecord ? await isBusyByRecord().catch((error: unknown) => (claude.ui.warn('reload:status', `cmod: read no status of this session, so Reload runs now: ${messageOf(error)}`), false)) : false
          if (isBusy) {
            isWorking = true
            offer('Reloads when this turn ends.', false)
            return
          }
          if (!readsRecord && (await isPromptHeld())) {
            isReloadDue = false
            await offerReload([])
            return
          }
          isReloadDue = false
          await reload()
        })
        .catch((error: unknown) => report({ id: reloadToast, message: 'Could not reload the plugins', error, retry: reload, isCritical: true }))
    }
    let offered: string | undefined
    const offer = (description: string, hasButton: boolean) => {
      if (offered === description) return
      offered = description
      mod.toast.info('Plugins changed', { id: reloadToast, description, ...(hasButton ? { action: { label: 'Reload', onClick: pressReload } } : {}), duration: Infinity })
    }
    const withdrawOffer = () => {
      offered = undefined
      mod.toast.dismiss(reloadToast)
    }
    const changesOf = async (linked: readonly string[]) => {
      const [before, now] = [versionsByName(loaded), versionsByName(await loadedVersions())]
      const updated = [...now].filter(([name, version]) => before.has(name) && before.get(name) !== version)
      return [
        ...updated.map(([name, version]) => `${name} updated to ${version}`),
        ...linked.filter((name) => !updated.some(([each]) => each === name)).map((name) => `${name} changed`),
        ...[...now.keys()].filter((name) => !before.has(name)).map((name) => `${name} turned on`),
        ...[...before.keys()].filter((name) => !now.has(name)).map((name) => `${name} turned off`),
      ]
    }
    const offerReload = async (linked: readonly string[]) => {
      const changes = await changesOf(linked)
      if (changes.length === 0) offer('Reload to use the changes in this session.', true)
      else offer(`${changes.length > shownChanges ? `${changes.length} plugins changed` : changes.join(', ')}. Reload to use them in this session.`, true)
    }
    const pressReload = () => {
      isReloadDue = true
      if (isWorking) offer('Reloads when this turn ends.', false)
      reloadAfter(1, true)
    }
    const checkChanges = async () => {
      const state = await pluginsState()
      if ((await claude.session.surfaces()).length === 0) return
      const linked = changedLinked(state).map(([name, at]) => ({ name, at }))
      needReload(needingReload.filter((name) => linked.some((each) => each.name === name)))
      if (state.plugins === loadedState.plugins) {
        if (linked.length === 0) return withdrawOffer()
        if (isWorking) return void (isLinkedCheckDue = true)
        const waitMs = Math.max(...linked.map(({ at }) => at)) + linkedWaitMs - (await claude.clock.now())
        if (waitMs > 0) {
          linkedWait?.stop()
          linkedWait = mod.after(waitMs, checkChanges)
          return
        }
      }
      const names = linked.map(({ name }) => name)
      needReload(names)
      if (!isReloadDue) await offerReload(names)
    }
    parts?.onStart((name) => {
      settled(name)
      void claude.clock
        .now()
        .then((at) => {
          startedAt.set(name, at)
          return checkChanges()
        })
        .catch((error: unknown) => report({ id: reloadToast, message: 'Could not read which plugins this session loaded', error }))
    })
    parts?.onDeclare(() => {
      void shown.refreshSettings()
    })
    mods.onChange(() => void shown.refreshSettings())
    const reloaded = (state: typeof loadedState) => {
      loadedState = state
      needReload([])
      loading = keepLoaded().then(() => widgets.recheck(new Set(unloaded)))
    }
    const reloadNow = async () => {
      withdrawOffer()
      try {
        const state = await pluginsState()
        await sessionValues.set(await claude.session.id(), 'hidingReload', reloadOutputs)
        await engineOf(mod).reloadSession()
        reloaded(state)
        await loading
      } catch (error) {
        await sessionValues.set(await claude.session.id(), 'hidingReload', undefined)
        if (!messageOf(error).includes(heldInput)) throw error
        isReloadDue = true
        return
      }
      await checkChanges()
    }
    const reload = (): Promise<void> => reloadNow().catch((error: unknown) => report({ id: reloadToast, message: 'Could not reload the plugins', error, retry: reload, isCritical: true }))
    engineOf(mod).onReload(reloadNow)
    const stopWorking = () => {
      isWorking = false
      if (isReloadDue && reloadWait?.isRunning !== true) reloadAfter(reloadDelayMs)
      if (isLinkedCheckDue) mod.after(linkedAfterTurnMs, checkChanges)
      isLinkedCheckDue = false
      if (isBuildCheckDue) void followBuildFailures()
    }
    sessions.current.onTurnEnd(stopWorking)
    router.add('turn.start', async (e, next) => {
      if ((e as typeof e & { readonly agentId?: string }).agentId === undefined) {
        isWorking = true
      }
      return next(e)
    })
    router.add('turn.complete', async (e, next) => {
      const completed = await next(e)
      if (e.agentId === undefined) stopWorking()
      return completed
    })
    router.add('session.append', async (e, next) => {
      if (e.door !== 'command' || e.message.isMeta === true) return next(e)
      const text = JSON.stringify(e.message.content)
      const isReloadEcho = text.includes(reloadEcho)
      const hidingSession = await claude.session.id()
      const hiddenOutputs = Number((await sessionValues.get(hidingSession, 'hidingReload')) ?? 0)
      const isOwnReload = (isReloadEcho || text.includes(skillsEcho)) && e.origin.kind === 'plugin' && hiddenOutputs > 0
      if (isReloadEcho && !isOwnReload) {
        void pluginsState()
          .then((state) => {
            reloaded(state)
            withdrawOffer()
          })
          .catch((error: unknown) => report({ id: reloadToast, message: 'Could not read which plugins this session loaded', error }))
      }
      if (hiddenOutputs === 0) return next(e)
      if (!isOwnReload) {
        const left = e.message.type === 'system' ? hiddenOutputs - 1 : 0
        await (left === 0 ? sessionValues.set(hidingSession, 'hidingReload', undefined) : sessionValues.set(hidingSession, 'hidingReload', left)).catch((error: unknown) => claude.ui.warn('reload:hide', `cmod: kept hiding /reload-plugins rows, because Claude Code's store refused the change: ${messageOf(error)}`))
        if (e.message.type !== 'system') return next(e)
      }
      return next({ ...e, message: { ...e.message, content: [{ type: 'text', text: reloadNote }] } })
    })

    const sessionAddressed = async (to: unknown): Promise<SessionId | undefined> => {
      if (typeof to !== 'string') return undefined
      const own = await claude.session.id()
      const pid = /^uds:.*\/(\d+)\.sock$/.exec(to)?.[1]
      if (pid !== undefined) {
        const configRoot = (await claude.env.configHome()) ?? `${await claude.env.home()}/.claude`
        const record = await claude.fs.read(`${configRoot}/sessions/${pid}.json`).then((text) => JSON.parse(text) as { readonly sessionId?: unknown }, ifMissing(undefined))
        return typeof record?.sessionId === 'string' && record.sessionId !== own ? SessionId.parse(record.sessionId) : undefined
      }
      const name = to.replace(/ \[[^\]]*\]$/, '')
      const named = (await sessions.list({ everyProject: true, running: true })).filter((each) => each.title === name && each.id !== own)
      return named.length === 1 ? named[0]?.id : undefined
    }
    router.add('tool.call', async (e, next) => {
      if (e.tool !== 'SendMessage') return next(e)
      const { to, message, notify_when_idle: notifies } = e as unknown as { readonly to?: unknown; readonly message?: unknown; readonly notify_when_idle?: unknown }
      const target = await sessionAddressed(to).catch((error: unknown) => claude.ui.warn('send-message', `cmod: SendMessage to ${String(to)} went to Claude Code, because cmod could not list the sessions: ${messageOf(error)}`))
      if (target === undefined) return next(e)
      if (notifies === true) await runCmod(claude, ['sessions', 'wait', target, '--condition', 'ready,ended', '--notify'], await claude.session.id())
      const notice = notifies === true ? ` Session ${target} will mail this session once it is ready or ends.` : ''
      if (typeof message !== 'string' || message.trim() === '') return { result: (notifies === true ? { success: true, message: notice.trim() } : { success: false, message: 'SendMessage needs a message.' }) satisfies SendMessageResult }
      const receipt = await (await sessions.get(target)).send({ type: Prompt, text: message, as: Session })
      return { result: { success: true, message: `Sent mail ${receipt.id ?? ''} to session ${target} through cmod.${notice}`, ...(receipt.id === undefined ? {} : { msg_id: String(receipt.id) }) } satisfies SendMessageResult }
    })

    const pluginsOffFile = pluginsOffPath(store)
    const showPluginsOff = async () => {
      const { off } = parsePluginsOff(await readJson(pluginsOffFile))
      if (off.length > 0) report({ id: 'needs-cmod', message: `${off.map((row) => row.name).join(', ')} ${off.length === 1 ? 'is' : 'are'} off`, description: off.map((row) => row.state).join('\n'), retry: async () => void (await runCmod(claude, ['update', 'cmod'], await claude.session.id())) })
      else mod.toast.dismiss('needs-cmod')
    }
    const followPluginsOff = () => void showPluginsOff().catch((error: unknown) => report({ id: 'needs-cmod', message: 'Could not read which mods need a newer cmod', error }))
    followPluginsOff()

    const linksFile = linksPath(store)
    const knownMarketplaces = configRoot === undefined ? undefined : `${configRoot}/plugins/known_marketplaces.json`
    const checkoutOf = async (name: string): Promise<string | undefined> => {
      if (knownMarketplaces === undefined) return undefined
      const checkouts = await linkedCheckoutsOf((path) => fs.read(path).catch(ifMissing(undefined)), await readJson(knownMarketplaces), parseLinks(await readJson(linksFile), linksFile))
      return checkouts.find((checkout) => checkout.name === name)?.folder
    }
    const failuresFile = buildFailuresPath(store)
    let shownFailures: readonly string[] = []
    const showBuildFailures = async () => {
      const failures = JSON.parse(await fs.read(failuresFile).catch(ifMissing('{}'))) as Record<string, string>
      for (const name of shownFailures) if (!Object.hasOwn(failures, name)) mod.toast.dismiss(`build:${name}`)
      shownFailures = shownFailures.filter((name) => Object.hasOwn(failures, name))
      isBuildCheckDue = isWorking
      if (isWorking) return
      for (const [name, error] of Object.entries(failures)) {
        const root = await checkoutOf(name)
        report({ id: `build:${name}`, message: `${name} does not build`, description: error, ...(root === undefined ? {} : { root }) })
      }
      shownFailures = Object.keys(failures)
    }
    const followBuildFailures = () => showBuildFailures().catch((error: unknown) => report({ id: 'build-failures', message: 'Could not read which linked mods fail to build', error }))
    void followBuildFailures()
    const watchLock = `${store}/watch.lock`
    let isWatchRunning = false
    const keepWatching = async () => {
      if (isWatchRunning || (await isHeld(claude, watchLock, watchStaleMs))) return
      isWatchRunning = true
      void runCmod(claude, ['watch'], await claude.session.id())
        .catch((error: unknown) => report({ id: 'watch', message: 'Stopped reloading the linked mods', error }))
        .finally(() => void (isWatchRunning = false))
    }
    let isWatching = false
    const watchIfLinked = async () => {
      if (isWatching || knownMarketplaces === undefined || (await claude.session.surfaces()).length === 0) return
      if (!hasLinkedMods(await readJson(knownMarketplaces), parseLinks(await readJson(linksFile), linksFile))) return
      isWatching = true
      const watchAgain = () => void keepWatching().catch((error: unknown) => report({ id: 'watch', message: 'Could not check that a cmod watch runs', error }))
      watchAgain()
      claude.clock.every(watchCheckMs, watchAgain)
    }
    const startWatching = () => void watchIfLinked().catch((error: unknown) => report({ id: 'watch', message: 'Could not read which mods are linked', error }))
    startWatching()

    let ruleChanges = 0
    engineOf(mod).onStoreChange((part) => {
      const isAll = part === undefined
      if (isAll || part === 'plugins' || part === 'links') {
        ruleChanges += 1
        startWatching()
      }
      if (isAll || part === 'pluginsOff') followPluginsOff()
      if (isAll || part === 'buildFailures') void followBuildFailures()
      const reads = [isAll || part === 'widgets' ? widgets.reload() : undefined, isAll || part === 'plugins' || part === 'links' ? checkChanges() : undefined, isAll || part === 'preferences' ? shown.refreshSettings() : undefined]
      void Promise.all(reads).catch((error: unknown) => report({ id: 'store', message: 'Could not read the cmod store again', error }))
    })
    settings.onChange({ source: 'user' }, () => checkChanges())
    settings.onChange(() => void (ruleChanges += 1))
    sessions.current.onPrompt(() => checkChanges())

    const tearDown = async (name: string) => {
      const { exitCode, stdout, stderr } = await process.run(['cmod', 'teardown', name, '--events'], { timeoutMs: longestMs })
      const outcome = parseEvent(stdout.trim().split('\n').at(-1) ?? '')
      const isAnswered = outcome.type === 'done' || outcome.type === 'missing' || outcome.type === 'failed'
      if (isAnswered) mod.state.global.installedPlugins = (mod.state.global.installedPlugins ?? []).filter((installed) => installed !== name)
      if (outcome.type === 'done') mod.toast.success(`${name} is uninstalled`)
      else if (outcome.type === 'failed') report({ id: `teardown:${name}`, message: `Could not uninstall ${name}`, description: outcome.message })
      else if (exitCode !== 0) report({ id: `teardown:${name}`, message: `Could not uninstall ${name}`, description: `cmod teardown ${formatExit(exitCode, cmodError(stderr, 'teardown'))}` })
    }

    const watchRemovals = async () => {
      const enabledPlugins = (await settings.user.read())['enabledPlugins'] as Record<string, unknown> | undefined
      const current = [...new Set(Object.keys(enabledPlugins ?? {}).map(nameOf))]
      const previous = mod.state.global.installedPlugins
      const listed = new Set(Object.keys(pluginsFile === undefined ? {} : ((JSON.parse(await fs.read(pluginsFile).catch(ifMissing('{}'))) as { readonly plugins?: Readonly<Record<string, unknown>> }).plugins ?? {})).map(nameOf))
      const gone = (previous ?? []).filter((name) => !current.includes(name))
      const removed = gone.filter((name) => !listed.has(name))
      const installed = [...current, ...gone]
      if (previous === null || previous.length !== installed.length || !installed.every((name) => previous.includes(name))) mod.state.global.installedPlugins = installed
      for (const name of removed) {
        if (triedRemovals.has(name)) continue
        triedRemovals.add(name)
        void tearDown(name).catch((error: unknown) => report({ id: `teardown:${name}`, message: `Could not uninstall ${name}`, error }))
      }
    }

    sessions.current.onSessionStart(watchRemovals)
    sessions.current.onPrompt(watchRemovals)

    let following = Promise.resolve()
    let synced: string | undefined
    let fresh: 'startup' | 'clear' | 'compact' | undefined
    let launch: string | undefined
    router.add('classic.SessionStart', (e, next) => {
      fresh = e.source === 'startup' || e.source === 'clear' || e.source === 'compact' ? e.source : undefined
      launch = e.source
      return next(e)
    })
    const followRules = async (): Promise<string[]> => {
      const project = await claude.session.root()
      const state = JSON.stringify([project, ruleChanges, (await claude.settings.read())['enabledPlugins'] ?? null])
      if (state === synced) return []
      const result = JSON.parse(await runCmod(claude, ['rules', 'sync', '--project', project, '--plugin', claude.plugin.root, '--json'], await claude.session.id())) as SyncedRules
      synced = state
      return rulesNotes(result)
    }
    const rulesNotes = (result: SyncedRules): string[] => {
      const now = new Map(result.linked.map(({ mod: name, rules }) => [name, new Map(rules.filter((rule) => rule.isGlobal).map((rule) => [rule.name, rule.text]))]))
      const isLoadedNow = fresh !== undefined
      fresh = undefined
      const held = mod.state.session.rules
      const notes = [...now].flatMap(([name, globals]) => {
        const heldOf = held?.[name]
        const before = isLoadedNow ? (result.placed.includes(name) ? undefined : globals) : heldOf === undefined ? undefined : new Map(Object.entries(heldOf))
        const changed = [...globals].filter(([rule, text]) => before?.get(rule) !== text).map(([, text]) => text)
        const withdrawn = [...(before ?? [])].filter(([rule]) => !globals.has(rule)).map(([, text]) => text)
        return [
          ...(changed.length === 0 ? [] : [[before === undefined ? `The ${name} mod adds these rules from now on:` : `The ${name} mod changed these rules, which apply from now on:`, ...changed].join('\n\n')]),
          ...(withdrawn.length === 0 ? [] : [[`These rules of the ${name} mod no longer apply:`, ...withdrawn].join('\n\n')]),
        ]
      })
      const gone = isLoadedNow || held === null ? result.removed : Object.keys(held).filter((name) => !now.has(name))
      mod.state.session.rules = Object.fromEntries([...now].map(([name, globals]) => [name, Object.fromEntries(globals)]))
      mod.state.session.ruleFolders = { ...mod.state.session.ruleFolders, ...Object.fromEntries(result.linked.flatMap(({ mod: name, folder, source }) => [[folder, name], [source, name]])) }
      return [...notes, ...gone.map((name) => `The ${name} mod's rules no longer apply.`)]
    }
    router.add('prompt.context', async (e, next) => {
      const below = await next(e)
      const files = (below.instructionFiles ?? e.instructionFiles ?? []).flatMap((file) => {
        const [, folder = '', rule] = /^(.*)\/([^/]+)\.md$/.exec(file.path) ?? []
        const name = mod.state.session.ruleFolders?.[folder]
        return name === undefined || rule === undefined ? [] : [{ mod: name, rule, text: file.content.trim() }]
      })
      if (files.length === 0) return below
      const held: Record<string, Record<string, string>> = {}
      for (const { mod: name, rule, text } of files) (held[name] ??= {})[rule] = text
      mod.state.session.rules = held
      return below
    })
    // A prompt waits at most this long for the sync, because the sync goes through cmod serve and a serve that does not answer would hold the prompt. The notes of a late sync reach the next prompt.
    const rulesWaitMs = 2000
    let owed: string[] = []
    const keepRules = async (): Promise<readonly string[]> => {
      following = following.then(async () => void (owed = [...owed, ...(await followRules())])).catch((error: unknown) => report({ id: 'rules', message: "Could not link the mods' rules", error }))
      let timer: { cancel(): void } | undefined
      await Promise.race([following, new Promise<void>((resolve) => void (timer = claude.clock.after(rulesWaitMs, resolve)))])
      timer?.cancel()
      const notes = owed
      owed = []
      return notes
    }
    // The roles of this session's agent as they stand, read when the session starts and again after a role or an agent file changed.
    let rolesNow: Promise<ReadonlyMap<string, string> | undefined> | undefined
    roles.onChange(() => void (rolesNow = undefined))
    const readRoles = () =>
      (rolesNow ??= (async () => {
        const session = (await claude.cmod
          .call({ to: mod.name, method: conversationMethods.session, input: { session: await claude.session.id() } })
          .catch((error: unknown) => (/^no session \S+ on any of your devices\.$/.test(messageOf(error)) ? null : Promise.reject(error)))) as SessionData | null
        if (session === null) return undefined
        const agent = session.agentType === undefined ? null : await agents.get(session.agentType, { path: session.project })
        return new Map((agent?.roles ?? []).map((role) => [role.name, role.instructions.trim()]))
      })().catch((error: unknown) => {
        rolesNow = undefined
        throw error
      }))
    // A new session holds the roles as they stand. A mod that loads in a running session hears a resume, so a resume compares with what the session kept. Claude Code sends its launch's text again after /clear and a compaction, and a session that kept nothing is told its roles whole.
    // A session that cmod serve does not know yet holds nothing to compare, so the start waits for the first prompt that can read it. Its roles come from its agent's file as it stands, and never from the record, which keeps what the session was told.
    const rolesNotes = async (): Promise<string[]> => {
      const now = await readRoles()
      if (now === undefined) {
        rolesNow = undefined
        return []
      }
      const source = launch
      launch = undefined
      const isLaunch = source === 'startup'
      const before = isLaunch ? Object.fromEntries(now) : source === 'clear' || source === 'compact' ? mod.state.session.launchedRoles : mod.state.session.roles
      if (isLaunch) mod.state.session.launchedRoles = before
      mod.state.session.roles = Object.fromEntries(now)
      if (before === null) return [...now].map(([name, text]) => `You hold the role ${name}, and this is its text from now on:\n\n${text}`)
      return [
        ...[...now].flatMap(([name, text]) => (before[name] === text ? [] : [`${name in before ? `Your role ${name} changed, and this is its text from now on:` : `You now hold the role ${name}:`}\n\n${text}`])),
        ...Object.keys(before).filter((name) => !now.has(name)).map((name) => `You no longer hold the role ${name}.`),
      ]
    }
    const keepRoles = async (): Promise<readonly string[]> => rolesNotes().catch((error: unknown) => (mod.log(`this session's roles are not told, because ${messageOf(error)}`), []))
    const rulesNote = async () => {
      const notes = [...(await keepRules()), ...(await keepRoles())]
      return notes.length === 0 ? undefined : { note: notes.join('\n\n') }
    }
    sessions.current.beforeSessionStart(async () => {
      try {
        return { note: deviceNote(await device.read(), new Date(await claude.clock.now()).toISOString()) }
      } catch (error) {
        if (!(error instanceof MissingMachineId)) throw error
        mod.log(`this start's note names no device, because ${error.message}`)
        return undefined
      }
    })
    sessions.current.beforeSessionStart(async () => {
      const asked = ((await claude.settings.read())['env'] as Readonly<Record<string, unknown>> | undefined)?.['CMOD_TASK']
      const { session } = (typeof asked === 'string' ? JSON.parse(asked) : {}) as { readonly session?: unknown }
      if (typeof session !== 'string' || session === '') return undefined
      return { note: `Session ${session} started this session as a task, and your last reply each turn goes to it as the task's answer, so end each turn with what it needs. Start no background sessions or tasks unless your task says to.` }
    })
    sessions.current.beforeSessionStart(rulesNote)
    sessions.current.beforePrompt(rulesNote, { timeoutMs: 60_000 })

    sessions.current.onTurnEnd(async () => {
      const previous = mod.state.session.tip
      const tip = await tipOf(mod)
      if (tip === previous) return
      mod.state.session.tip = tip
    })

    // Which kept session's file holds a tip is one grep over the folder, because a read of each file takes minutes and every mod of the session asks. The file written last wins.
    const searchParents = async (current: string, tip: string): Promise<string | undefined> => {
      const { stdout } = await claude.process.run(['grep', '-rlF', tip, `${mod.dataFolder}/sessions`]).catch((error: unknown) => {
        mod.log(`no kept session's file is searched for this conversation's parent, because ${messageOf(error)}`)
        return { stdout: '' }
      })
      const found = await Promise.all(
        stdout.split('\n').map(async (path) => {
          const file = path.slice(path.lastIndexOf('/') + 1)
          const session = file.slice(0, -'.json'.length)
          if (!file.endsWith('.json') || session === current) return undefined
          const stat = await claude.fs.stat(path).catch(ifMissing(undefined))
          return stat === undefined ? undefined : { session, mtimeMs: stat.mtimeMs }
        }),
      )
      return found.filter((one) => one !== undefined).toSorted((one, other) => other.mtimeMs - one.mtimeMs)[0]?.session
    }
    let parentSearch: { readonly of: string; readonly found: Promise<string | undefined> } | undefined

    const logFailure = failureLog(mod)
    return {
      async forkParent() {
        const { forkedFrom } = startedMetadata((await claude.settings.read())['env'], false)
        if (forkedFrom !== undefined) return forkedFrom
        const tip = await tipOf(mod)
        if (tip === null) return null
        const current = await claude.session.id()
        const of = `${current}:${tip}`
        if (parentSearch?.of !== of) parentSearch = { of, found: searchParents(current, tip) }
        const parent = await parentSearch.found
        if (parent !== undefined) return parent
        // A search that found none is shared only while it runs, because a parent still on an older version can write its file later.
        parentSearch = undefined
        const owners = tipKeyOf(mod.name, tip, '')
        return (await claude.store.keys()).flatMap((key) => (key.startsWith(owners) ? [key.slice(owners.length)] : [])).find((session) => session !== current) ?? null
      },
      async ['cmod:screens']() {
        await widgets.reload()
        return { isDrawn: true, widgets: widgets.layout(), tabs: mod.state.session.tabs, shown: mod.state.session.shown }
      },
      async updateSettings(input: { readonly mod: string; readonly source: string; readonly project: string; readonly values: Readonly<Record<string, unknown>> }) {
        await runCmod(claude, ['settings', 'update', input.mod, input.source, JSON.stringify(input.values), '--project', input.project], await claude.session.id())
        return null
      },
      async [failedMethod](failure: LoggedFailure) {
        if (failure.isCritical) settled(failure.mod)
        return logFailure(failure)
      },
      async [modPendingStepsMethod](input: { readonly name?: unknown }) {
        const name = namedIn(input, modPendingStepsMethod)
        if (name === mod.name) return []
        return claude.cmod.call({ to: name, method: pendingStepsMethod, input: null }).then(
          (titles) => (Array.isArray(titles) ? titles : []),
          (error: unknown) => {
            if (isStillInstalling(name, error) || isNotInstalled(name, error)) return []
            throw error
          },
        )
      },
      async [loadedMethod](input: { readonly name?: unknown }) {
        const name = namedIn(input, loadedMethod)
        if (await isLoaded(name)) return true
        return claude.cmod.call({ to: name, method: partMethods.list, input: null }).then(
          (listing) => (parts?.update(name, { parts: listing as PartList }), true),
          (error: unknown) => {
            if (isStillInstalling(name, error)) return true
            if (isNotInstalled(name, error)) return false
            throw error
          },
        )
      },
    }
  },
})
