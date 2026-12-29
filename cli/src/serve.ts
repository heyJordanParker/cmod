import { Database } from 'bun:sqlite'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { uptime } from 'node:os'
import { basename, dirname, isAbsolute, join, sep } from 'node:path'
import { claudeCodeHarness, dataFolder, parseDuration, devicePath, recordsFolder, eventsPath, holdsMetadata, isObject, runningSettings, updateOf, withMetadataEntry, type ChosenSettings, type Metadata, type SessionMetadata, storeFolder, type LogLevel, type ServeApps } from '@cmodjs/core/src/records.js'
import { cmodAccount } from '@cmodjs/core/src/runtime/account.js'
import { bunClock, bunFetch, bunYaml } from '@cmodjs/core/src/runtime/bun.js'
import { serveFiles } from '@cmodjs/core/src/runtime/files.js'
import { changesByRoot, filesUnder, isUnder, isWatchedUnder, tooManyFiles, watchedRoots, type FilesChange } from '@cmodjs/core/src/runtime/watched-files.js'
import { agentIdOfName, agentIdPattern, DeviceId, HarnessId, MailId, MessageId, mintAgentId, NativeId, noDevice, ProcessId, SessionId, sessionOfNative, SubagentId } from '@cmodjs/core/src/ids.js'
import { measureDevice, MissingMachineId } from '@cmodjs/core/src/runtime/device.js'
import { definitionOf, serveAgents } from '@cmodjs/core/src/runtime/serve-agents.js'
import type { AgentDefinition } from '@cmodjs/core/src/agent.js'
import { agentsInterface, boardInterface, archiveInterface, databaseInterface, workspaceInterface, telemetryInterface, filesInterface, harnessInterface, listeningOf, NotTaken, routeSessions, sessionEnd, sessionsInterface, storeInterface, type KeptSession, type ProviderIdentity, type SettledTurn, type RegisteredSessionOf, type Mail, type MailState, type SessionComputer, type SessionContext, type SessionRouting, type StoreChange, modsInterface, settledTasks, type KeptTask, type MovedTask, type TaskState, type ToldAt, type VisitedAt } from '@cmodjs/core/src/runtime/interfaces.js'
import { cmodPluginName } from '@cmodjs/core/src/runtime/dependencies.js'
import { deviceKeyOf } from './board/ids.js'
import { isConnectionGone, RpcError, rpcCodes, rpcPath, type RpcConnection, type RpcRoutes } from '@cmodjs/core/src/runtime/rpc.js'
import { metadataOf, type SessionData, type TaskData } from '@cmodjs/core/src/session/conversation.js'
import { contextOf } from '@cmodjs/core/src/runtime/mail-context.js'
import type { EndReason, HarnessChange, MailContext, ReleasePolicy, SessionEnd, SessionProcess, SessionStartWire } from '@cmodjs/core/src/session/session.js'
import { Prompt } from '@cmodjs/core/src/session/context/turn/message/prompt.js'
import { processOf } from '@cmodjs/core/src/runtime/claude-code-process.js'
import { isNotHeld } from '@cmodjs/core/src/runtime/interfaces.js'
import { defaultReleasePolicy, mayRelease, releasePolicyOf } from '@cmodjs/core/src/runtime/release-policy.js'
import type { Subscription } from '@cmodjs/core/src/utils/subscription.js'
import type { BoardClaim } from '@cmodjs/core/src/mod.js'
import { boardModsOf, boardPeerOf } from './board/peers.js'
import { commitsIn } from './commits.js'
import { dropClaim, keepClaim } from './board/claims.js'
import { openBoard, type BoardPeer } from './board/route.js'
import { noHarness, type InstalledPlugin } from './harness-client.js'
import { serveModList } from './mods.js'
import { ifMissing, nodeFiles, readJson, writeAtomically } from './files.js'
import { registeredAdapters } from './adapters.js'
import { herdrTerminals, killTerminal, outputOfTerminal, watchTerminals, exitOfTerminal, removeTerminal, type TerminalWord, labelsOfPid, labelTerminal, terminalOfPid, parentTerminalPids, pidOfTerminal, stopTerminal, terminalIsLive, terminalsOfPids, coreTerminalsOfPids, sessionLabel } from './herdr.js'
import { sharedPass, waitAtMost } from './passes.js'
import { forgetEndedSessionFiles } from './session-files.js'
import { harnessNamed, harnessOfExport, harnessThrough, resumeSession, startSession, type Harness, type StartedAs } from './launch.js'
import { lockWaitMs, switchToWal } from './shards.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { keptWhenListFailed, runningOf, type Running } from './running.js'
import { openQuestions } from './questions.js'
import { installedPlugin, personOptions } from './commands/options.js'
import { slowCall, stepNotes, timedStep, workLine } from './worklog.js'
import { sessionShells } from './board/schedules.js'
import { capture, cmodArgv, environmentOf, isAlive, isTypedInto, parentPids, spawn, terminalOf, writeToTerminal } from './process.js'
import { tearDownEndedDevelopmentMods } from './development-mods.js'
import { hasExited, programsFolder, stopCopy } from './program.js'
import { heldCmodVersion, startTime } from './store.js'
import { harnessSource } from './harness-source.js'
import type { HeldSource } from './source.js'
import { count, sessionRootOf, taskOf, text, type HistoryIndex, type IndexedSession, type RecordScope } from './history.js'
import { cachedRepository, checkoutRootOf, isGuarded, lookupRepository, repositoryOf, type Repository } from './repository.js'
import { serveWorkspace } from './workspace/serve.js'
import { openWorkspace, workspaceDatabase, type Answered } from './workspace/workspace.js'
import { observe, type ObserverWork } from './observer.js'
import { keepPluginsCurrent } from './plugins-current.js'
import type { CostSources } from './costs.js'
import { telemetryInWorker, serveOtlp, serveTelemetry, telemetryPort, type CostPage, type TelemetryPage } from './telemetry.js'
import { agentCatalogs, profileFolder, projectRootOf, type WithAgent } from './agents.js'
import { openStore, serveDatabase } from './database.js'
import { serveLogAdd } from './log.js'
import { boardDatabase } from './board/stream.js'
import { crashWindowMs, created, maxCrashStarts } from '@cmodjs/core/src/session/record.js'
import { sessionRecords, sessionsDatabase, type Launch, type ProgramExit, type SessionRecord, type SessionRecords, type SessionStarted } from './session-records.js'
import { resolve as resolveAgent, type Registered } from '@cmodjs/core/src/runtime/agents.js'

export type SessionServer = SessionRouting & { filesWork(): ObserverWork; visits(): Promise<VisitedAt>; readonly harnessesStarted: Promise<void>; startAdapters(): void; stopPrograms(): void; running(): readonly Running[]; onRunning(listener: () => void): () => void; pluginsChanged(): void; modsChanged(): Promise<void>; closeBoard(): Promise<void> }

export type Adapter = { readonly program: string; readonly argv: readonly string[] }

const olderPluginNames = ['cmod/SessionStore', 'cmod/Session']

const startKeys = new Set(['id', 'prompt', 'title', 'harness', 'cwd', 'device', 'parent', 'startedBy', 'fork', 'forkedFrom', 'metadata', 'color', 'isBackground', 'options', 'pluginDirs', 'args', 'disablesInstalledPlugins', 'asAgent', 'agent', 'claims', 'isForeground', 'openedBy', 'profile'])

const olderPluginPath = /^\/api\/sessions\/[\w-]{1,128}(\/events)?$/

const olderPluginPollMs = 8000

const endWaitMs = 10_000

export async function readHere(report: (doing: string, error: unknown) => void): Promise<Pick<SessionData, 'device'>> {
  try {
    const read = await measureDevice({ process: { run: (command) => capture([...command]) }, fs: { read: (path) => readFile(path, 'utf8') } })
    await writeAtomically(devicePath(storeFolder(process.env)), `${JSON.stringify(read)}\n`).catch((error: unknown) => report('reads this computer again in each session, because it did not write device.json', error))
    return { device: { id: read.id, name: read.name } }
  } catch (error) {
    if (!(error instanceof MissingMachineId)) report('names its sessions and providers with no device', error)
    return {}
  }
}

export function serveSessions({ device, index, useIndexSource, report: reportOpen, otlpFd }: { readonly device: Pick<SessionData, 'device'>; readonly otlpFd: number | undefined; readonly index: HistoryIndex; readonly useIndexSource: (source: HeldSource) => void; readonly report: (doing: string, error: unknown, level?: LogLevel) => void }): SessionServer {
  let isClosed = false
  const report = (doing: string, error: unknown, level?: LogLevel) => (isClosed ? undefined : reportOpen(doing, error, level))
  const visitsPath = join(storeFolder(process.env), 'visited.json')
  let visited: Promise<VisitedAt> | undefined
  let writes = Promise.resolve()
  const deviceNamedBy = async (task: unknown) => {
    const { device: here } = device
    return isObject(task) && here !== undefined && (task['device'] === here.id || task['device'] === here.name) ? here : undefined
  }

  const readVisits = (): Promise<VisitedAt> =>
    (visited ??= readJson(visitsPath).then(
      (saved): VisitedAt => (isObject(saved) ? Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {}),
      (error: unknown): VisitedAt => {
        report(`starts with no visits, because ${visitsPath} does not read`, error)
        return {}
      },
    ))

  const writeVisits = async (change: (visits: Record<string, string>) => void) => {
    const visits = { ...(await readVisits()) }
    change(visits)
    visited = Promise.resolve(visits)
    writes = writes.then(() => writeAtomically(visitsPath, `${JSON.stringify(visits, null, 2)}\n`)).catch((error: unknown) => report('kept the visits only in memory', error))
    await writes
  }

  const projectOf = (session: SessionId, context: SessionContext, registeredSession: RegisteredSessionOf) => registeredSession(session)?.project ?? (typeof context['project'] === 'string' ? context['project'] : '')

  const store = openStore(join(storeFolder(process.env), 'cmod.sqlite'))
  const records = sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), device.device)
  const mail = openMail(join(storeFolder(process.env), 'mail.sqlite'), join(dataFolder(storeFolder(process.env), 'cmod'), 'tasks'), records, (session) => routing.changed({ session, part: 'mail' }))
  const telemetry = telemetryInWorker(join(storeFolder(process.env), 'telemetry.sqlite'))

  const { catalogFor, withRoles, withAgent: withKnownAgent } = agentCatalogs({ registered: () => mail.registered(), definedFor: (session) => mail.definedAgent(session), isElsewhere: (session) => records.ranOn(session) !== undefined && !ranHere(session) })

  const checkoutsOf = async (found: IndexedSession | undefined) => (found?.repository === undefined ? [] : await index.checkoutsOf(found.repository))

  const keepKey = async (session: SessionId, found: Repository) => {
    mail.keepRepository(session, found)
    await index.setRepository(session, found)
    routing.changed({ session, part: 'metadata' })
  }

  const discover = async (session: SessionId) => {
    const placed = await index.placeOf(session)
    if (placed === null) return
    const found = await lookupRepository(placed.folder)
    if (found !== undefined && (found.repository !== placed.kept?.repository || found.repositoryUrl !== placed.kept.repositoryUrl || found.root !== placed.kept.root)) await keepKey(session, found)
    if (found !== undefined || placed.kept === undefined || placed.kept.root !== undefined) return
    const rooted = await rootedIn(placed.folder, placed.kept)
    if (rooted.root !== undefined) await keepKey(session, rooted)
  }

  const rootedIn = async (folder: string, found: Repository): Promise<Repository> => {
    if (found.root !== undefined) return found
    const root = await checkoutRootOf(folder)
    return root === undefined ? found : { ...found, root }
  }

  const seeded = index.seedRepositories(mail.repositories()).catch((error: unknown) => report('start with the repository keys the index kept', error))
  void seeded.then(async () => {
    for (const session of await index.unrootedSessions()) await discover(session)
  }).catch((error: unknown) => report('read the checkout roots of the sessions keyed before keys carried one', error))

  const parentsRecorded = records.recordParents(async () => new Map([...(await index.metadataParents()), ...mail.taskParents()])).catch((error: unknown) => report('record the parent of each older session', error))
  void records.recordAgents(mail.agentsHeld()).catch((error: unknown) => report('record the agent of each older session', error))

  const unwrittenStart = (session: SessionId, found: IndexedSession | undefined): SessionData | undefined => (Object.keys(found?.metadata ?? {}).length === 0 ? records.startedOf(session) : undefined)
  const startedAs = ({ forkedFrom, metadata }: SessionData): StartedAs => ({ ...(forkedFrom === undefined ? {} : { forkedFrom }), metadata })

  const resume = async (session: SessionId, project: string, input: unknown) => {
    const { text } = isObject(input) && typeof input['text'] === 'string' ? (input as { readonly text: string }) : { text: '' }
    if (text.trim() === '') throw new Error('send needs text.')
    await refreshRunning()
    if (runs(session)) throw runsUnreached(session, 'send')
    await index.indexSessions([session])
    const found = await index.getSession({ session, held: [], harnessRunning: runningSessions(), by: 'resume' })
    const owner = records.startOf(session).parent
    const harness = found?.harness ?? defaultHarness()
    const cwd = records.rootOf(session) || (found === undefined ? '' : sessionRootOf(found)) || project || process.cwd()
    const checkouts = await checkoutsOf(found)
    const started = unwrittenStart(session, found)
    if (!(await launch(session, { harness, cwd }, () => resumeSession(localHarnesses, { harness, session, cwd, checkouts, prompt: text, ...chosenFor(session, found), ...(started === undefined ? {} : { unwritten: startedAs(started) }), ...(owner === undefined ? {} : { owner }), ...(mail.computer.isBranch(session) ? { isBranch: true } : {}) }, pidSettled, withAgent, report), started))) throw new NotTaken(`Session ${session} starts already, so this message waits for it to take it.`)
    return { session }
  }

  const update = async (session: SessionId, input: unknown, caller: unknown) => {
    const changes = updateOf(input)
    const live = runningSettings.filter((setting) => changes[setting] !== undefined)
    if (live.length > 0) throw new Error(`${session} is not running, so its ${live.join(' and ')} changes when it runs again. Resume it, then update it.`)
    if (changes.metadata !== undefined && typeof caller !== 'string') throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.update takes the calling mod as context.caller, the name of the metadata entry it sets.`)
    const found = await index.getSession({ session, held: [], harnessRunning: runningSessions(), by: 'update' })
    if (found === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
    const kept: SessionMetadata | undefined = changes.metadata === undefined ? undefined : { harness: found.harness, ...(found.forkedFrom === undefined ? {} : { forkedFrom: found.forkedFrom }), isHeadless: found.isHeadless, metadata: withMetadataEntry(found.metadata, String(caller), changes.metadata), ...(found.settings === undefined ? {} : { settings: found.settings }) }
    await (await harnessNamed(localHarnesses, found.harness)).update(session, { ...(changes.title === undefined ? {} : { title: changes.title }), ...(kept === undefined ? {} : { metadata: kept }) })
    if (changes.metadata === undefined) indexing.mark(session)
    else {
      await index.indexSessions([session])
      routing.changed({ session, part: 'metadata' })
    }
    return null
  }

  const isShell = (entry: Shown) => entry.status === 'running' && entry.hasBackgroundWork
  const statusOf = (entry: Shown | undefined, told: ToldAt, session: string): Pick<SessionData, 'process' | 'waitingFor'> => {
    if (entry === undefined) return {}
    const toldAt = told.get(session)
    const isToldNewer = toldAt !== undefined && toldAt > (Date.parse(entry.statusSince ?? '') || 0) && !isShell(entry)
    if (isToldNewer || entry.status === undefined) return { process: { pid: entry.pid, startedAt: entry.startedAt } }
    return { process: { pid: entry.pid, startedAt: entry.startedAt, status: entry.status, ...(entry.statusSince === undefined ? {} : { statusSince: entry.statusSince }), hasBackgroundWork: entry.hasBackgroundWork }, ...(entry.waitingFor === undefined ? {} : { waitingFor: entry.waitingFor }) }
  }

  let running: readonly Running[] = []
  let listedByHarness = new Set<SessionId>()
  const runningSessions = () => running.map((each) => each.session)
  const runningOfSession = (session: string) => running.filter((each) => each.session === session)
  const newestRunning = (session: string) => running.findLast((each) => each.session === session)
  const runs = (session: string) => running.some((each) => each.session === session)
  const pidOf = (session: string) => newestRunning(session)?.pid
  const pidSettled = async (session: string) => (await refreshRunning(), pidOf(session))
  const questions = openQuestions(
    async (session, listed = newestRunning(session)) => {
      const launched = records.launchOf(session)
      const terminal = launched?.terminal ?? (await terminalOfPid(listed?.pid))
      const harness = listed?.native.harness ?? launched?.harness
      return terminal === undefined || harness === undefined ? undefined : { terminal, harness: await harnessNamed(localHarnesses, harness) }
    },
    (error) => report('read no question from the terminal of a session', error, 'warning'),
  )

  let policy = defaultReleasePolicy
  let owners: { readonly runners: ReadonlyMap<number, string>; readonly at: number; readonly running: string } = { runners: new Map(), at: 0, running: '' }
  const ownersMemoMs = 2_000
  const terminalAsked = new Map<number, number>()
  const unseenTerminalMs = 30_000

  const runnersOf = async (pids: readonly number[], isForced: boolean): Promise<ReadonlyMap<number, string>> => {
    for (const pid of terminalAsked.keys()) if (!pids.includes(pid)) terminalAsked.delete(pid)
    const asked = pids.filter((pid) => isForced || (!owners.runners.has(pid) && Date.now() - (terminalAsked.get(pid) ?? 0) >= unseenTerminalMs))
    const kept = new Map([...owners.runners].filter(([pid]) => pids.includes(pid) && !asked.includes(pid)))
    if (asked.length === 0) return kept
    for (const pid of asked) terminalAsked.set(pid, Date.now())
    const found = await terminalsOfPids(asked).catch((error: unknown) => (report('lists each process with no terminal', error, 'warning'), new Map<number, string>()))
    return new Map([...kept, ...found])
  }

  const readOwners = async (isForced = false) => {
    const pids = running.map((each) => each.pid).toSorted((first, second) => first - second)
    if (!isForced && Date.now() - owners.at < ownersMemoMs && owners.running === pids.join()) return
    owners = { runners: await runnersOf(pids, isForced), at: Date.now(), running: pids.join() }
  }

  const servedAt = new Date().toISOString()
  let launches: readonly Launch[] = []
  const lives = (session: SessionId, pid: number, listed: readonly Shown[]) => isAlive(pid) && !listed.some((each) => each.pid === pid && each.session !== session)
  const isLive = (launch: Launch, listed: readonly Shown[]) => (launch.pid === undefined ? launch.openedAt >= servedAt : lives(launch.session, launch.pid, listed))
  const liveLaunch = (session: SessionId) => {
    const found = records.launchOf(session)
    return found !== undefined && isLive(found, running) ? found : undefined
  }
  const launchOf = (entry: Pick<Running, 'pid'>) => launches.find((each) => each.pid === entry.pid)
  const ownedBy = (entry: Shown | undefined): boolean => entry !== undefined && launchOf(entry) !== undefined

  const claimLaunch = (session: SessionId, place: { readonly harness: string; readonly cwd: string }, started?: SessionData, asked?: SessionStartWire, origin?: SessionStarted): boolean => {
    const held = records.processOf(session)?.pid
    return !(held !== undefined && lives(session, held, running)) && records.claimLaunch(session, place, (found) => isLive(found, running), started, asked, origin)
  }

  const launch = async (session: SessionId, place: { readonly harness: string; readonly cwd: string }, start: () => Promise<string | undefined>, started?: SessionData): Promise<boolean> => {
    if (!claimLaunch(session, place, started)) return false
    try {
      await keepLaunched(session, await start())
    } catch (error) {
      records.endLaunch(session, { isUnstarted: true })
      throw error
    }
    return true
  }

  const keepLaunched = async (session: SessionId, terminal: string | undefined) => {
    const pid = terminal === undefined ? undefined : await pidOfTerminal(terminal).catch((error: unknown) => (report('launched a session but read no process of its herdr-core terminal, so it waits for Claude Code to record one', error, 'warning'), undefined))
    records.launched(session, { ...(pid === undefined ? {} : { pid }), ...(terminal === undefined ? {} : { terminal, isExitKept: true as const }) })
    await timedStep('process list', refreshRunning)
  }

  // The starts cmod serve answered and still opens. It waits for them before it exits, and an open or a restart of one waits for it.
  const opening = new Map<SessionId, Promise<void>>()

  // The launch a start has answered for already, so a failure here tells the session that asked for it.
  const openStarted = async (session: SessionId, start: (isWanted: () => boolean) => Promise<string | undefined>) => {
    const openedAt = records.launchOf(session)?.openedAt
    const isWanted = () => records.launchOf(session)?.openedAt === openedAt
    try {
      const terminal = await start(isWanted)
      if (isWanted()) await keepLaunched(session, terminal)
      else if (terminal !== undefined) await killTerminal(terminal)
    } catch (error) {
      if (!isWanted()) return
      records.endLaunch(session, { isUnstarted: true })
      await routing.didNotStart(session, messageOf(error))
    }
    routing.changed({ session, part: 'running' })
  }

  const withProcess = <Data extends Pick<SessionData, 'process'>>(data: Data, entry: Shown | undefined): Data => {
    if (data.process === undefined || entry === undefined) return data
    const terminal = launchOf(entry)?.terminal ?? owners.runners.get(entry.pid)
    return { ...data, process: { ...data.process, id: ProcessId.of(data.process.pid, data.process.startedAt), runner: terminal === undefined ? { kind: 'detached' } : { kind: 'terminal', terminal }, isOwned: ownedBy(entry) } }
  }

  const sessionsData = (sessions: readonly (IndexedSession | SessionData)[], here: Pick<SessionData, 'device'>, visits: VisitedAt, records: ReadonlyMap<string, Shown>, told: ToldAt): SessionData[] => {
    const { started, marks } = mail.keptFor(sessions.map((session) => session.id))
    const rolesAt = performance.now()
    const roled = withRoles(sessions)
    stepNotes.getStore()?.('roles', performance.now() - rolesAt)
    return roled.map((session) => {
      return withProcess(
        {
          ...wireOf(session),
          ...started.get(session.id),
          ...here,
          isRunning: session.isRunning || told.has(session.id),
          release: policy,
          ...(marks.get(session.id) ?? { pinned: false, resting: false }),
          ...(visits[session.id] === undefined ? {} : { visitedAt: visits[session.id] }),
          ...statusOf(records.get(session.id), told, session.id),
        },
        records.get(session.id),
      )
    })
  }

  const diedAt = async (session: SessionId, registeredSession: RegisteredSessionOf): Promise<string | undefined> => {
    const record = newestRunning(session)
    if (record !== undefined) return record.startedAt
    if (registeredSession(session) !== undefined) return undefined
    return (await index.getSession({ session, held: [], harnessRunning: runningSessions(), by: 'diedAt' }))?.lastAt
  }

  const withDeadTasks = (tasks: readonly TaskData[], died: string | undefined): TaskData[] =>
    tasks.map((task) => (died === undefined || task.closedAt !== undefined || task.isBackground === true || task.openedAt > died ? task : { ...task, closedAt: died, status: 'killed' }))

  const refuseOtherPrompt = (session: SessionId, prompt: string | undefined) => {
    const first = mail.firstPrompt(session)
    if (first?.failure === null && prompt !== undefined && prompt !== first.text) throw new RpcError(rpcCodes.refused, `session ${session} started with another first message, so this one was not sent. session.send sends it.`)
  }
  const startOn = async (here: { readonly name: string }, task: SessionStartWire & { readonly startedBy?: SessionId }, cwd: string | undefined, parent?: SessionId, id?: SessionId) => {
    if (cwd === undefined || !isAbsolute(cwd)) throw new Error(`A session with no parent starts in the folder its task names, so give the task a cwd on ${here.name} as a whole path.`)
    if (!existsSync(cwd)) throw new Error(`${here.name} has no folder ${cwd}, so the task did not start. Give the task a cwd on ${here.name}.`)
    const fields = { ...task.options, ...Object.fromEntries(Object.entries(task as Readonly<Record<string, unknown>>).flatMap(([key, value]) => (startKeys.has(key) || value === undefined || typeof value === 'object' ? [] : [[key, String(value)]]))) }
    const harness = task.harness ?? defaultHarness()
    const session = id ?? sessionOfNative({ harness: HarnessId.parse(harness), id: NativeId.parse(randomUUID()) })
    const openedAt = new Date().toISOString()
    const forkedFrom = task.forkedFrom ?? task.fork?.source
    // The index vouches for the conversation and the message a fork names. Any other fork is copied before the start is answered, so the harness refuses one it can't copy.
    const fork = task.fork === undefined ? undefined : { ...task.fork, isCopiedFirst: !(await indexHolds(SessionId.parse(task.fork.source), task.fork.at)) }
    const data: SessionData = { id: session, title: task.title ?? '', project: cwd, cwd, model: fields['model'] ?? '', ...metadataOf({}), metadata: isObject(task.metadata) ? task.metadata : {}, harness: HarnessId.parse(harness), startedAt: openedAt, lastAt: openedAt, isRunning: true, ...(fields['agentType'] === undefined ? {} : { agentType: fields['agentType'] }), ...(forkedFrom === undefined ? {} : { forkedFrom: SessionId.parse(forkedFrom) }) }
    if (task.definition !== undefined) mail.defineAgent(session, definitionOf(task.definition))
    if (task.profile !== undefined) records.keepProfile(session, task.profile)
    const start = await startSession(localHarnesses, { harness, ...(task.profile === undefined ? {} : { profile: task.profile }), ...(task.title === undefined ? {} : { title: task.title }), ...(task.prompt === undefined ? {} : { prompt: task.prompt }), cwd, fields, id: session, ...(parent === undefined ? {} : { parent }), ...(isObject(task.metadata) ? { metadata: task.metadata } : {}), ...(task.color === undefined ? {} : { color: task.color }), ...(fork === undefined ? {} : { fork }), ...(task.forkedFrom === undefined ? {} : { forkedFrom: task.forkedFrom }), ...(task.asAgent === true ? { isBranch: true } : {}), ...(task.pluginDirs === undefined ? {} : { pluginDirs: task.pluginDirs }), ...(task.args === undefined ? {} : { args: task.args }), ...(task.disablesInstalledPlugins === true ? { disablesInstalledPlugins: true } : {}) }, pidSettled, withAgent)
    const started: TaskData = { id: session, title: task.title ?? '', ...(forkedFrom === undefined ? {} : { forkedFrom: SessionId.parse(forkedFrom) }), ...(fields['agentType'] === undefined ? {} : { agentType: fields['agentType'] }), ...(fields['model'] === undefined ? {} : { model: fields['model'] }), openedBy: '', openedAt, isBackground: true }
    if (!claimLaunch(session, { harness, cwd }, data, task, { ...(task.startedBy === undefined ? {} : { by: task.startedBy }), ...(parent === undefined ? {} : { parent }) })) {
      refuseOtherPrompt(session, task.prompt)
      return started
    }
    mail.keepFirstPrompt(session, task.prompt, task.startedBy === undefined)
    if (fields['agentType'] !== undefined) records.chooseAgentType(session, fields['agentType'])
    const underway: Promise<void> = openStarted(session, start).catch((error: unknown) => report('told no session that the one it started did not start', error)).finally(() => void (opening.get(session) === underway && opening.delete(session)))
    opening.set(session, underway)
    return started
  }

  const stopOnce = async (session: SessionId, end: SessionEnd): Promise<boolean> => {
    await mail.computer.endSession(session, end)
    records.stopAsked(session, { reason: end.reason === 'idle' || end.reason === 'release' ? end.reason : 'end', ...(end.by === undefined ? {} : { by: end.by }), ...(end.message === undefined ? {} : { message: end.message }) })
    await refreshRunning()
    const copies = runningOfSession(session)
    const starting = copies.length === 0 ? records.launchOf(session) : undefined
    const startingIn = starting?.listedAt === undefined ? starting?.terminal : undefined
    const isStarting = startingIn !== undefined && (await terminalIsLive(startingIn))
    if (isStarting) await killTerminal(startingIn)
    if (copies.length === 0) records.endLaunch(session)
    if (isStarting && starting?.isExitKept === true) await removeTerminal(startingIn).catch((error: unknown) => report('kept the ended terminal of a session', error, 'warning'))
    const terminals = end.message === undefined ? [] : await Promise.all(copies.filter((each) => !each.isHosted).map((each) => terminalOf(each.pid)))
    const isHarnessEnding = copies.length === 0 || copies.some((each) => each.isHosted)
    const data = isHarnessEnding ? await routing.read(session) : undefined
    const { isEnded } = data === undefined ? { isEnded: false } : await (await harnessNamed(localHarnesses, data.harness)).end(data)
    let signal: NodeJS.Signals | undefined
    for (const copy of copies.filter((each) => !each.isHosted)) {
      if (!(await stopTerminal(copy.pid, end.reason === 'release' || end.reason === 'idle'))) signal = (await stopCopy(copy.pid, await startTime(copy.pid))) ?? signal
    }
    if (signal !== undefined) await mail.computer.endSession(session, { ...end, signal })
    await refreshRunning()
    if (end.message !== undefined) {
      const written = [...new Set(terminals)].flatMap((terminal) => (terminal === undefined ? [] : [writeToTerminal(terminal, `\r\n${end.message}\r\n`)]))
      messageShown.set(session, written.includes(true))
    }
    if (!isEnded && !isStarting && copies.length === 0) report(`found no process of session ${session} to stop`, new Error(`no harness listed a process of it${listFailure === undefined ? '' : `, and the last harness list that failed, at ${listFailure.at}, said: ${listFailure.message}`}`), 'warning')
    return isEnded || isStarting || copies.some((each) => !each.isHosted)
  }

  const messageShown = new Map<SessionId, boolean>()
  const stopping = new Map<SessionId, Promise<unknown>>()

  const stopped = (session: SessionId, end: SessionEnd) => {
    if (end.reason !== 'release') records.dropRelease(session)
    const run = routing.drain(session).then(() => stopOnce(session, end)).catch((error: unknown) => {
      report(`did not stop session ${session}`, error)
      throw error
    })
    stopping.set(session, run)
    const done = () => stopping.get(session) === run && stopping.delete(session)
    run.then(done, done)
    return run
  }

  const shownMessage = async (session: SessionId): Promise<boolean | undefined> => {
    await Promise.allSettled([stopping.get(session)])
    const isShown = messageShown.get(session)
    messageShown.delete(session)
    return isShown
  }

  const endings = new Set<() => void>()
  const ended: SessionComputer['ended'] = (session, askedAt) =>
    new Promise((resolve) => {
      const check = (isLast: boolean) => {
        const record = newestRunning(session)
        const isWaitingSince = record?.status === 'waiting' && (Date.parse(record.statusSince ?? '') || 0) >= askedAt
        if (record !== undefined && !isWaitingSince && !isLast) return
        clearTimeout(timer)
        endings.delete(onChange)
        resolve(record === undefined ? shownMessage(session).then((isMessageShown) => ({ isRunning: false, ...(isMessageShown === undefined ? {} : { isMessageShown }) })) : { isRunning: true, ...recordedStatus(record) })
      }
      const onChange = () => check(false)
      const timer = setTimeout(() => void refreshRunning().then(() => check(true)), endWaitMs)
      endings.add(onChange)
      void refreshRunning().then(() => check(false))
    })

  const supervised = new Map<string, Supervised>()
  const reportBoard = (error: unknown) => report('missed a message of the Board', error, 'warning')
  const titles = new Map<string, string>()
  const touched = new Map<SessionId, number>()
  const forgetSession = (session: SessionId) => {
    titles.delete(session)
    titleAnswered.delete(session)
    touched.delete(session)
    questions.forget(session)
  }
  const retitled = (session: string, title: string) => {
    if (title !== '') titles.set(session, title)
    board.titled(session)
  }
  const holdsConversation = async (session: SessionId): Promise<boolean> => (await index.getSession({ session, held: [], harnessRunning: [], by: 'holds' })) !== undefined
  const indexHolds = async (session: SessionId, message: string | undefined): Promise<boolean> => {
    if (!(await holdsConversation(session))) return false
    if (message === undefined) return true
    try {
      await index.readMessages({ session, around: message, surrounding: 0 })
      return true
    } catch (error) {
      if (!messageOf(error).includes(`has no message ${message}`)) throw error
      return false
    }
  }
  const indexedSession = (session: string, by: string) => index.getSession({ session: SessionId.parse(session), held: [], harnessRunning: runningSessions(), by })
  const titleRead = new Set<string>()
  const titleAnswered = new Set<string>()
  const titleWanted = new Set<string>()
  const readTitles = (wanted: readonly string[]): Promise<void> => {
    const answered = (session: string) => (titleRead.delete(session), titleAnswered.add(session))
    return index
      .titles([...wanted])
      .then((found) => {
        for (const row of found) if (row.title !== '') titles.set(row.id, row.title)
      })
      .catch(reportBoard)
      .finally(() => wanted.forEach(answered))
  }
  const readWanted = () => {
    const wanted = [...titleWanted]
    titleWanted.clear()
    void readTitles(wanted)
  }
  const loadTitles = (agents: readonly string[]): Promise<void> => {
    const unread = [...new Set(agents.map(instanceOf))].filter((session) => SessionId.is(session) && !titleAnswered.has(session) && !titleRead.has(session))
    for (const session of unread) titleRead.add(session)
    return unread.length === 0 ? Promise.resolve() : readTitles(unread)
  }
  const instanceOf = (given: string): string => {
    if (!agentIdPattern.test(given)) return given
    const sessions = mail.computer.agentSessions(given)
    return sessions.find((each) => routing.registeredSession(each) !== undefined) ?? sessions[0] ?? given
  }
  const titleOf = (given: string) => {
    const session = instanceOf(given)
    if (!SessionId.is(session)) return undefined
    if (!titleRead.has(session)) {
      titleRead.add(session)
      if (titleWanted.size === 0) queueMicrotask(readWanted)
      titleWanted.add(session)
    }
    if (!titleAnswered.has(session)) return undefined
    const named = newestRunning(session)?.title
    if (!titles.has(session) && named !== undefined && named !== '') titles.set(session, named)
    return titles.get(session)
  }
  const timers = (ms: number, run: () => void) => {
    const timer = setTimeout(run, ms).unref()
    return { cancel: () => clearTimeout(timer) }
  }
  const agentNamed = (session: string): string => (SessionId.is(session) ? mail.computer.knownAgentOf(session) : undefined) ?? session
  const board = openBoard({
    store: storeFolder(process.env),
    database: store.create({ name: boardDatabase, isReplicated: true }),
    device: Promise.resolve(device.device?.id ?? noDevice),
    ...(device.device === undefined ? {} : { deviceName: device.device.name }),
    now: () => Date.now(),
    after: (ms, run) => void setTimeout(run, ms).unref(),
    report: reportBoard,
    sessions: {
      titleOf,
      projects: () => index.repositories(),
      folderOf: async (given) => {
        const session = instanceOf(given)
        return newestRunning(session)?.cwd ?? (await indexedSession(session, 'folderOf'))?.cwd
      },
      agentOf: agentNamed,
      knownAgentOf: (session) => (SessionId.is(session) ? mail.computer.knownAgentOf(session) : undefined),
      handleOf: (agent) => mail.computer.foundingSession(agent)?.slice(0, 8),
      agentRecords: (sinceMs) => mail.computer.agentRecordsSince(sinceMs),
      agentsNewest: () => mail.computer.agentsNewest(),
      loadTitles,
      agentOfShort: (short) => mail.computer.agentOfShort(short),
      agentOfType: async (agentType, cwd) => {
        const named = resolveAgent(catalogFor(cwd), agentType).settings['cmod']?.['singleInstance'] === true ? agentIdOfName(agentType) : undefined
        if (named !== undefined && mail.computer.agentSessions(named).some((session) => runs(session))) return named
        const started = await startOn(device.device ?? { name: 'this computer' }, { agentType, title: agentType }, cwd)
        return named ?? mail.computer.agentOf(SessionId.parse(started.id))
      },
      isRunning: (session) => runs(session),
      actingAs: (session) => (SessionId.is(session) ? routing.agentOf(session) : session),
      mailsOf: (post) => mail.computer.postMails(post),
      reword: (session, id, rewrite) => routing.reword(SessionId.parse(session), MailId.parse(id), rewrite),
      turnOf: (session) => (SessionId.is(session) ? routing.turnOf(session) : undefined),
      heldPostsOf: (session) => (SessionId.is(session) ? mail.computer.heldPosts(session, new Date(Date.now() - 86_400_000).toISOString()) : []),
      hasMailWaiting: (session) => SessionId.is(session) && mail.computer.hasMailWaiting(session, new Date(Date.now() - 86_400_000).toISOString()),
      runs: async (given) => {
        const session = instanceOf(given)
        return SessionId.is(session) && (runs(session) || routing.registeredSession(session) !== undefined)
      },
      works: async (given) => {
        const sessions = agentIdPattern.test(given) ? mail.computer.agentSessions(given) : [given]
        return (await Promise.all(sessions.map(async (session) => SessionId.is(session) && (await routing.works(session))))).includes(true)
      },
      isAway: (given) => isAway(SessionId.parse(given)),
      wake: async ({ session, text, post, key, byPerson }) => {
        if (session === cmodAccount.account) return
        const id = SessionId.parse(session)
        const away = isAway(id)
        const keyed = key === undefined ? {} : { key: `${key}/${mail.computer.knownAgentOf(id) ?? (away || agentIdPattern.test(session) ? undefined : await routing.heldAgent(id)) ?? session}` }
        const sent = routing.call(id, 'send', { type: Prompt, text, ...(post === undefined ? {} : { post }), ...keyed, ...(byPerson === undefined ? {} : { byPerson }) })
        if (away) void sent.catch((error: unknown) => report('missed a message of the Board', error, 'warning'))
        else await sent
      },
      holds: async (given) => {
        const session = routing.resolvedSession(SessionId.parse(given))
        return runs(session) || routing.registeredSession(SessionId.parse(session)) !== undefined || ((await routing.ownerHolds(SessionId.parse(session))) ?? (await holdsConversation(SessionId.parse(session))))
      },
      forbids: async (session, last) => ((await mail.computer.queued(SessionId.parse(instanceOf(session)))).some((each) => each.text.includes(`"id":${JSON.stringify(last)}`)) ? 'its last send still waits for the session' : null),
    },
    peers: () => boardPeers(),
    sources: async () => {
      const own = device.device?.id ?? noDevice
      return (await routing.providers.list(databaseInterface))
        .filter((provider) => provider.mod === cmodPluginName && provider.device !== undefined && provider.device.id !== own)
        .map((provider) => {
          const ask = (method: string, args: readonly unknown[]) => routing.providers.call({ interface: databaseInterface, method, args: [boardDatabase, ...args], ...provider })
          return { info: async () => (await ask('info', [])) as { sequence: number }, changes: async (options) => (await ask('changes', [options])) as readonly { document: { id: string } }[] }
        })
    },
    changed: (change) => routing.interfaces.emit(boardInterface, 'Change', change),
    told: (event) => routing.interfaces.emit(boardInterface, 'Event', event),
    woke: (wake) => routing.interfaces.emit(boardInterface, 'Wake', wake),
    ask: (write) => routing.ask(boardInterface, 'Post', write, timers, SessionId.parse(write.session)),
    compact: () => store.compact(),
    repository: {
      write: async (name, path) => void (await repositoryCall('write', [name, { path }])),
      read: async (name, path) => void (await repositoryCall('read', [name, { path }])),
      list: async (prefix) => ((await repositoryCall('list', [prefix])) as readonly { readonly name: string }[]).map((each) => each.name),
      delete: async (names) => void (await repositoryCall('delete', [names])),
    },
    fetchFull: async (key, id) => {
      const own = device.device?.id ?? noDevice
      const [peer] = (await routing.providers.list(boardInterface)).filter((provider) => provider.mod === cmodPluginName && provider.device !== undefined && provider.device.id !== own && deviceKeyOf(provider.device.id) === key)
      if (peer === undefined) return undefined
      const answered = (await routing.providers.call({ interface: boardInterface, method: 'download', args: [cmodAccount, id], ...peer })) as { readonly data: string }
      return Buffer.from(answered.data, 'base64')
    },
  })
  const repositoryCall = async (method: string, args: readonly unknown[]): Promise<unknown> => {
    const own = device.device?.id ?? noDevice
    const [provider] = (await routing.providers.list('cmod/Repository')).filter((each) => each.device === undefined || each.device.id === own)
    if (provider === undefined) throw new Error('no program on this computer provides cmod/Repository, so a small copy of a picture waits for anyhost')
    return routing.providers.call({ interface: 'cmod/Repository', method, args, ...provider })
  }
  const boardMods = async () => boardModsOf(await routing.providers.list(boardInterface), device.device?.id ?? noDevice)
  const boardPeers = async (): Promise<BoardPeer[]> => (await boardMods()).map((provider) => boardPeerOf(provider, (method, args, signal) => routing.providers.call({ interface: boardInterface, method, args, ...provider }, signal)))
  const here = Promise.resolve({ id: device.device?.id ?? noDevice, name: device.device?.name ?? '' })
  const workspace = openWorkspace({
    database: store.create({ name: workspaceDatabase, isReplicated: true }),
    here,
    linkTo: async (computer) => {
      const provider = (await routing.providers.list(workspaceInterface)).find((each) => each.mod === cmodPluginName && each.device?.id === computer)
      return provider === undefined ? undefined : (change, sent) => routing.providers.call({ interface: workspaceInterface, method: 'change', args: [change, sent], ...provider }) as Promise<Answered>
    },
    archive: async (session) => {
      const [archive] = await archives()
      if (archive !== undefined) await routing.providers.call({ interface: archiveInterface, method: 'archive', args: [session], ...archive })
      else if (SessionId.is(session) && runs(session)) await routing.call(session, 'end', null)
    },
    now: () => Date.now(),
    after: timers,
    changed: (change) => {
      routing.interfaces.emit(workspaceInterface, 'Change', change)
      releasePending()
    },
    report: (error) => report('kept the Workspace as it was, because a change of it failed', error),
  })
  const archives = async () => {
    const { id } = await here
    return (await routing.providers.list(archiveInterface)).filter((provider) => provider.device === undefined || provider.device.id === id)
  }
  const leaveArchived = async (sessions: readonly string[]) => {
    await workspace.leave(sessions)
    for (const session of sessions) if (SessionId.is(session) && runs(session)) await routing.call(session, 'end', null)
  }
  let archiveHeard: Subscription | undefined
  let hearingArchive = Promise.resolve()
  const hearArchive = () =>
    (hearingArchive = hearingArchive
      .then(async () => {
        const [archive] = await archives()
        const replaced = archiveHeard
        archiveHeard = undefined
        if (archive !== undefined) {
          archiveHeard = await routing.providers.hear(listeningOf(archiveInterface, 'on', 'Change', [], undefined), archive, (change) => {
            if (isObject(change) && change['isArchived'] === true && typeof change['session'] === 'string') void leaveArchived([change['session']]).catch((error: unknown) => report('left an archived session in its pane', error))
          })
          const archived = await routing.providers.call({ interface: archiveInterface, method: 'archived', args: [], ...archive })
          if (Array.isArray(archived)) await leaveArchived(archived.map(String))
        }
        replaced?.remove()
      })
      .catch((error: unknown) => report('missed which sessions are archived, so their panes stay', error, 'warning')))
  let boardsHeard: readonly Subscription[] = []
  let hearingBoards = Promise.resolve()
  const hearBoards = () =>
    (hearingBoards = hearingBoards
      .then(async () => {
        const mods = await boardMods()
        const replaced = boardsHeard
        boardsHeard = await Promise.all(mods.map((provider) => routing.providers.hear(listeningOf(boardInterface, 'on', 'Event', [], undefined), provider, (event) => routing.interfaces.emit(boardInterface, 'Event', event))))
        for (const each of replaced) each.remove()
      })
      .catch(reportBoard))
  const listings = new Map<string, Promise<readonly SessionData[]>>()
  const listSessions = async (scope: Readonly<Record<string, unknown>>, told: ToldAt): Promise<readonly SessionData[]> => {
    if (scope['device'] !== undefined && (await deviceNamedBy(scope)) === undefined) throw new RpcError(rpcCodes.notHeld, `This cmod serve runs on another device than ${String(scope['device'])}.`)
    await timedStep('harnesses', () => Promise.all([settledForRead(), parentsRecorded]))
    const shown = await timedStep('running processes', shownRunning)
    const [visits] = await Promise.all([timedStep('visits', readVisits), timedStep('terminals', () => readOwners())])
    const project = typeof scope['project'] === 'string' ? scope['project'] : undefined
    const byId = new Map(shown.map((each) => [each.session, each]))
    const everyProject = scope['everyProject'] === true || project === undefined
    const since = typeof scope['since'] === 'string' ? scope['since'] : ''
    const metadata = metadataScopeOf(scope['metadata'])
    const listed = await index.listSessions({ project: project ?? '', everyProject, since, held: [...told.keys()], harnessRunning: shown.map((each) => each.session), parented: records.parented(), ...(typeof scope['running'] === 'boolean' ? { running: scope['running'] } : {}), ...(metadata === undefined ? {} : { metadata }) })
    const isInScope = (session: IndexedSession | SessionData) => (everyProject || session.cwd === project || session.cwd.startsWith(`${project}${sep}`)) && session.startedAt >= since && holdsMetadata(session.metadata, metadata ?? {})
    const unindexed = scope['running'] === false ? [] : [...byId.values()].filter((entry) => !listed.some((session) => session.id === entry.session)).map(recordedSession).filter(isInScope)
    // A start that has answered has no process while its conversation is copied, and then one no read of the running sessions holds yet, so its launch is all that lists it.
    const starting = scope['running'] === false ? [] : records.launches().flatMap((each) => (each.started !== undefined && isLive(each, shown) && !byId.has(each.session) && !listed.some((session) => session.id === each.session) ? [{ ...each.started, activity: 'starting' }] : [])).filter(isInScope)
    return sessionsData([...starting, ...unindexed, ...listed].map(withChoice), device, visits, byId, told)
  }
  const writeChoice = async (found: IndexedSession, { title, model, effort, agentType }: ChosenSettings, context: SessionContext): Promise<{ readonly note: string } | null> => {
    const session = found.id
    await (await harnessNamed(localHarnesses, found.harness)).update(session, { ...(title === undefined ? {} : { title }), ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }), ...(agentType === undefined ? {} : { agentType }) })
    await index.indexSessions([session])
    if (title !== undefined) {
      routing.changed({ session, part: 'title' })
      retitled(session, title)
    }
    const entry = newestRunning(session)
    if ((model === undefined && effort === undefined && agentType === undefined) || entry === undefined) return null
    const named = [...(model === undefined ? [] : [`model ${model}`]), ...(effort === undefined ? [] : [`effort ${effort}`]), ...(agentType === undefined ? [] : [`agent ${agentType}`])].join(' and ')
    if (!ownedBy(entry)) return { note: `It runs in a terminal you opened, so cmod leaves it running, and it takes ${named} the next time cmod resumes it.` }
    rolls.set(session, sessionEnd('release', Date.now(), typeof context['caller'] === 'string' ? context['caller'] : undefined))
    releasePending()
    return null
  }
  for (const [session, { agentType }] of records.chosen()) if (agentType !== undefined && records.agentTypeOf(session) === undefined) records.chooseAgentType(session, agentType)
  const settleChoices = async () => {
    for (const [session, settings] of records.chosen()) {
      const found = await index.getSession({ session, held: [], harnessRunning: runningSessions(), by: 'choose' })
      if (found === undefined) continue
      records.forgetChosen(session)
      await writeChoice(found, settings, {})
    }
  }
  const placedRoles = async (session: string) => {
    const id = SessionId.parse(session)
    const found = await index.getSession({ session: id, held: [], harnessRunning: runningSessions(), by: 'telemetry' })
    if (found === undefined) return undefined
    const { agentType } = chosenFor(id, found)
    return withRoles([{ id, ...(agentType === undefined ? {} : { agentType }), project: found.project, cwd: found.cwd }])[0]
  }
  const chosenFor = (session: SessionId, found?: IndexedSession) => {
    const agentType = records.agentTypeOf(session)
    return { ...(found === undefined ? {} : resumedOn(found)), ...resumedChoice(records.chosenOf(session)), ...(agentType === undefined ? {} : { agentType }), ...profileFor(session) }
  }
  const profileFor = (session: SessionId) => {
    const profile = records.profileOf(session)
    return profile === undefined ? {} : { profile }
  }
  const withChoice = <Row extends SessionData>(found: Row): Row => {
    const { model, agentType } = chosenFor(found.id)
    const title = records.chosenOf(found.id)?.title
    return { ...found, ...(title === undefined ? {} : { title }), ...(model === undefined ? {} : { model }), ...(agentType === undefined ? {} : { agentType }), ...profileFor(found.id) }
  }
  const carriedLabels = new Map<SessionId, Readonly<Record<string, string>>>()
  const ranHere = (session: SessionId) => records.ranOn(session)?.id === (device.device?.id ?? noDevice)
  const isAway = (id: SessionId) => records.newestElsewhere(id) !== undefined || (records.ranOn(id) !== undefined && !ranHere(id))
  const openSteps = async (...[session, context, registeredSession, prompt]: Parameters<SessionComputer['open']>) => {
    if (rolls.has(session)) await passOf(session)()
    await Promise.allSettled([stopping.get(session), opening.get(session)])
    touch(session)
    const project = projectOf(session, context, registeredSession)
    if (prompt !== undefined) records.dropRelease(session)
    if (!runs(session)) {
      await index.indexSessions([session])
      const found = await index.getSession({ session, held: [], harnessRunning: runningSessions(), by: 'open' })
      if (found === undefined) {
        if (ranHere(session)) throw new Error(`Session ${session} has no conversation on this computer, where it last ran, so it cannot open.`)
        throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
      }
      const owner = records.startOf(session).parent
      const cwd = records.rootOf(session) || sessionRootOf(found) || project || process.cwd()
      const checkouts = await checkoutsOf(found)
      const started = unwrittenStart(session, found)
      await launch(session, { harness: found.harness, cwd }, async () => {
        const terminal = await resumeSession(localHarnesses, {
          harness: found.harness,
          session,
          cwd,
          checkouts,
          ...chosenFor(session, found),
          ...(owner === undefined ? {} : { owner }),
          ...(started === undefined ? {} : { unwritten: startedAs(started) }),
          ...(mail.computer.isBranch(session) ? { isBranch: true } : {}),
          ...(prompt === undefined ? {} : { prompt }),
        }, pidSettled, withAgent, report)
        const carried = carriedLabels.get(session)
        carriedLabels.delete(session)
        if (terminal !== undefined && carried !== undefined) await labelTerminal(terminal, carried)
        return terminal
      }, started)
      if (!runs(session)) {
        await timedStep('process wait', () => recorded(session))
      }
    }
    const opened = await timedStep('answer', () => openedProcess(session))
    if (opened === undefined) throw new Error(`Session ${session} did not start.`)
    return opened
  }
  const open: SessionComputer['open'] = (session, context, registeredSession, prompt) =>
    stepNotes.run(
      (step, ms, detail) => process.stderr.write(workLine(new Date(), `open of session ${session}: ${step} ${Math.round(ms)} ms${detail === undefined ? '' : `, ${detail}`}`)),
      () => timedStep('open', () => openSteps(session, context, registeredSession, prompt)),
    )

  const askedBefore = (session: SessionId): SessionStartWire => {
    const data = records.startedOf(session)
    return records.askedStartOf(session) ?? (data === undefined ? {} : { metadata: data.metadata, harness: data.harness, ...(data.model === '' ? {} : { model: data.model }) })
  }
  const startAgain = async (session: SessionId, cwd: string | undefined, title: string | undefined) => {
    const labels = carriedLabels.get(session)
    await startOn(device.device ?? { name: 'this computer' }, { ...askedBefore(session), ...chosenFor(session), ...(title === undefined || title === '' ? {} : { title }) }, cwd, records.startOf(session).parent, session)
    await opening.get(session)
    await timedStep('process wait', () => recorded(session))
    const terminal = await terminalOfPid(newestRunning(session)?.pid)
    if (terminal !== undefined && labels !== undefined) await labelTerminal(terminal, labels)
  }

  const reopening = new Map<SessionId, Promise<void>>()
  const reopen = (session: SessionId, end: SessionEnd, prepare: (labels: Readonly<Record<string, string>> | undefined) => Promise<(cwd: string | undefined) => Promise<unknown>>): Promise<void> => {
    const run = async () => {
      const entry = newestRunning(session)
      const labels = entry === undefined ? undefined : await labelsOfPid(entry.pid)
      const startNext = await prepare(labels)
      const oldTerminal = await terminalOfPid(entry?.pid)
      if (labels !== undefined) carriedLabels.set(session, labels)
      try {
        await stopped(session, end)
        await startNext(entry?.cwd)
        const newTerminal = await terminalOfPid(newestRunning(session)?.pid)
        if (oldTerminal !== undefined && newTerminal !== undefined && newTerminal !== oldTerminal) await killTerminal(oldTerminal)
      } finally {
        carriedLabels.delete(session)
      }
    }
    const underway = run().finally(() => reopening.delete(session))
    reopening.set(session, underway)
    return underway
  }

  const restart: SessionComputer['restart'] = async (session, context, registeredSession) => {
    await opening.get(session)
    return (
      reopening.get(session) ??
      reopen(session, sessionEnd('release', Date.now(), typeof context['caller'] === 'string' ? context['caller'] : undefined), async (labels) => {
        if (labels === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} runs in a herdr-core terminal on this computer.`)
        rolls.delete(session)
        const data = await routing.read(session)
        return async (cwd) => {
          if ((await holdsConversation(session))) await open(session, context, registeredSession)
          else await startAgain(session, cwd, data?.title)
        }
      })
    )
  }

  const words = new Map<string, TerminalWord>()
  const agents = serveAgents({
    catalog: catalogFor,
    keep: (registered) => mail.register(registered),
    ask: (project, profile) => routing.ask(agentsInterface, 'List', { project, ...(profile === undefined ? {} : { profile }) }, timers),
    changed: () => routing.interfaces.emit(agentsInterface, 'Change', {}),
    now: () => Date.now(),
    report: (error) => report('kept the last answer of a mod for the agents of a project', error, 'warning'),
  })
  const withAgent: WithAgent = async (intent, session) => {
    await agents.askFor(projectRootOf(intent.cwd), intent.profile)
    return withKnownAgent(intent, session)
  }
  const claimsOf = async (session: SessionId, agent: string): Promise<readonly string[]> => {
    const { tasks } = await (board.implementation['tasksList'] as (as: string, query: Readonly<Record<string, unknown>>) => Promise<{ readonly tasks: readonly { readonly id: string; readonly task?: unknown }[] }>)(session, { state: 'claimed' })
    return tasks.filter((each) => isObject(each.task) && isObject(each.task['claim']) && each.task['claim']['actor'] === `person+${agent}`).map((each) => each.id)
  }
  const mods = serveModList({
    harness: async () => {
      const [harness] = await localHarnesses()
      if (harness === undefined) throw new Error(noHarness)
      return harness
    },
    running: () => running,
    onChange: (folder) => routing.interfaces.emit(modsInterface, 'Change', { folder }),
    report: (error) => report('did not list the mods again', error, 'warning'),
  })
  const routing = routeSessions({
    note: (text) => process.stderr.write(workLine(new Date(), text)),
    cursors: {
      read: async () => {
        const saved = await readJson(eventsPath(storeFolder(process.env))).catch((error: unknown) => {
          report('read no event cursor, so a listener from before this start may miss events without being told', error, 'warning')
          return undefined
        })
        return isObject(saved) && typeof saved['ceiling'] === 'number' ? saved['ceiling'] : undefined
      },
      write: (ceiling) =>
        writeAtomically(eventsPath(storeFolder(process.env)), `${JSON.stringify({ ceiling })}\n`).catch((error: unknown) => report('kept no event cursor, so the next start may give an event number again', error, 'warning')),
    },
    board: board.implementation,
    onStuck: async (mail) => {
      const tried = mail.history?.trimEnd() ?? 'none yet'
      report('delivered no message for an hour', new Error(`Message ${mail.id} from ${mail.fromTitle ?? 'you'} to session ${mail.session} has been in no conversation since ${mail.sentAt}. Each try:\n${tried}`), 'warning')
    },
    onIntake: (mail) => mail.post === undefined || (board.intake(mail.session, mail.post, mail.text), board.mailChanged(mail.post)),
    onMail: (mail) => mail.post === undefined || board.mailChanged(mail.post),
    onAnswering: (session, unsent) => board.answering(session, unsent),
    // A turn a resting session starts by itself, such as at its command's end, is no message to it.
    onPrompt: (session, isAsked) => {
      if (isAsked || records.releaseOf(session)?.starter === undefined) records.dropRelease(session)
    },
    onHandedToHook: (session) => void rewriteLost(storeFolder(process.env), session).catch((error: unknown) => report('did not start the next hook of a session no cmod plugin reaches', error)),
    onTurn: (session, change, isTurnOpen) => {
      if (change === 'ended') board.turnEnded(session)
      else if (isTurnOpen === true) board.refreshed(session)
      board.turnChanged(session)
    },
    onFilesWatched: () => filesWatch.look(),
    onProvidersChange: async (name) => {
      if (name === harnessInterface) void hearHarnesses()
      if (name === sessionsInterface) void hearBoards()
      if (name === boardInterface) await hearBoards()
      if (name === archiveInterface) void hearArchive()
      if (name === workspaceInterface) workspace.linksChanged()
    },
    device: async () => device.device ?? { id: noDevice, name: '' },
    now: () => Date.now(),
    after: (ms, run) => {
      const timer = setTimeout(run, ms).unref()
      return { cancel: () => clearTimeout(timer) }
    },
    report: (error) => report('missed a message between sessions, programs, and devices', error, 'warning'),
    aliases: olderPluginNames,
    terminals: herdrTerminals(pidOf),
    terminalRecords: (session) => words.get(session),
    files: serveFiles({ fs: nodeFiles, yaml: bunYaml, warn: (message) => report('skipped a file while it found files for a mod', new Error(message), 'warning') }),
    database: serveDatabase(store),
    log: serveLogAdd(storeFolder(process.env)),
    workspace: serveWorkspace(workspace),
    agents: agents.implementation,
    mods: { implementation: { list: (folder) => mods.list(folder) }, changed: (part) => mods.changed(part) },
    telemetry: serveTelemetry(telemetry, {
      here: async () => device.device ?? { id: noDevice, name: '' },
      rolesOf: async (session) => (await placedRoles(session))?.roles?.map((role) => role.name) ?? [],
      others: async () => {
        const here = device.device?.id
        return (await routing.providers.list(telemetryInterface)).flatMap((provider) =>
          provider.device === undefined || provider.device.id === here || provider.mod !== cmodPluginName ? [] : [{ device: provider.device, query: (filter) => routing.providers.call({ interface: telemetryInterface, method: 'query', args: [filter], ...provider }) as Promise<TelemetryPage>, sum: (filter, by) => routing.providers.call({ interface: telemetryInterface, method: 'sum', args: [filter, { by }], ...provider }) as Promise<CostPage> }],
        )
      },
      translated: () => translated(),
      costs: {
        openings: (session, since, isAsIndexed) => index.readOpenings({ session: SessionId.parse(session), since, isAsIndexed }),
        tasksOfMail: (id) => mail.contextOfMail(id)?.tasks,
        handedMails: (session) => mail.handedMails(session),
        startOf: (session) => mail.startOf(session),
        placeOf: async (session) => {
          const id = SessionId.parse(session)
          const agent = mail.computer.knownAgentOf(id)
          const found = await index.getSession({ session: id, held: [], harnessRunning: runningSessions(), by: 'telemetry' })
          return { ...(agent === undefined ? {} : { agent }), ...(found === undefined ? {} : { project: basename(found.repository ?? found.project) }) }
        },
        commits: async (since) => Promise.all((await commitsIn(telemetry, since)).map(async (commit) => ({ ...commit, turn: await telemetry.turnBefore(commit.session, commit.at) }))),
        replies: async (within) => index.readReplies({ ...within, device: device.device?.id ?? noDevice }),
        readEverySession: async () => {
          await index.indexSessions()
        },
      },
    }),
    programs: {
      store: storeFolder(process.env),
      files: {
        list: async (path) => (await readdir(path, { withFileTypes: true }).catch(ifMissing([]))).map((entry) => ({ name: entry.name, kind: entry.isDirectory() ? 'dir' : 'file' })),
        read: (path) => readFile(path, 'utf8').catch(ifMissing(undefined)),
      },
      fetch: bunFetch,
      clock: bunClock(true),
      hasExited: (mod, program, session) => hasExited(mod, program, session),
    },
    computer: {
      timings: { call: slowCall, step: timedStep },
      sessions(...[scope, , told]: Parameters<SessionComputer['sessions']>) {
        const key = JSON.stringify([scope, [...told]])
        const listing = listings.get(key)
        if (listing !== undefined) return timedStep('the same list another call reads', () => listing)
        const listed = listSessions(scope, told).finally(() => listings.delete(key))
        listings.set(key, listed)
        return listed
      },
      async session(session, registeredSession, told, by = 'session') {
        const isAsked = by === 'listSessions' || by === 'dataOf'
        await timedStep('harnesses', () => Promise.all([isAsked ? freshForRead() : harnessesStarted.then(refreshForRead), parentsRecorded]))
        const shown = isAsked ? await timedStep('running processes', shownRunning) : running
        const [visits] = await Promise.all([timedStep('visits', readVisits), timedStep('terminals', () => readOwners())])
        const held = registeredSession(session)
        const isRestarting = reopening.has(session) || records.owesRestart(session)
        const restarted = isRestarting ? records.startedOf(session) : undefined
        const listed = new Map(shown.map((each) => [each.session, each]))
        const record = listed.get(session)
        const request = { session, project: held?.project ?? '', held: [...told.keys()], harnessRunning: shown.map((each) => each.session), by }
        const launch = record === undefined ? liveLaunch(session) : undefined
        const indexed = await (by === 'routes' ? index.routedSession(session, record !== undefined).then((row) => row && { ...row, isRunning: request.harnessRunning.includes(session) || told.has(session) }) : record === undefined && by !== 'agentRows' ? index.getSession(request) : index.findSession(request))
        const starting = record === undefined ? (launch?.started ?? restarted) : undefined
        const base = starting ?? indexed
        const found = (launch === undefined && starting === undefined) || base === undefined ? (indexed ?? (record === undefined ? undefined : recordedSession(record)) ?? (held === undefined ? undefined : { id: session, title: '', project: held.project, cwd: held.cwd, model: '', ...metadataOf({}), startedAt: '', lastAt: '', isRunning: true })) : { ...base, ...indexed, id: session, isRunning: true, metadata: { ...indexed?.metadata, ...starting?.metadata }, ...(starting?.forkedFrom === undefined ? {} : { forkedFrom: starting.forkedFrom }) }
        if (found === undefined) return undefined
        return sessionsData([withChoice({ ...(held?.agentType === undefined ? {} : { agentType: held.agentType }), ...found })], device, visits, listed, told)[0]
      },
      unstarted: (session) => {
        const data = records.stateOf(session)?.end?.reason === 'lost' ? records.startedOf(session) : undefined
        return data === undefined ? undefined : { ...data, isRunning: false }
      },
      launchedAt: (session) => {
        const launch = liveLaunch(session)
        return launch === undefined ? undefined : Date.parse(launch.openedAt)
      },
      async status(session, told) {
        await harnessesStarted
        const record = newestRunning(session)
        return withProcess(statusOf(record, told, session), record)
      },
      asks: (session) => {
        const asked = questions.of(session)?.asked
        return asked === undefined ? undefined : { question: asked.text, choices: asked.choices.map(({ label }) => label) }
      },
      readQuestion: (session) => questions.read(session),
      async answer(session, answer) {
        await harnessesStarted
        await questions.answer(session, answer)
        await refreshRunning()
      },
      async indexed(session) {
        await index.indexSessions([session])
      },
      search(text, options) {
        const project = typeof options['project'] === 'string' ? options['project'] : undefined
        return index.searchMessages(text, {
          project: project ?? '',
          everyProject: options['everyProject'] === true || project === undefined,
          since: typeof options['since'] === 'string' ? options['since'] : undefined,
          harnessRunning: runningSessions(),
          ...(typeof options['running'] === 'boolean' ? { running: options['running'] } : {}),
          ...(isObject(options['metadata']) ? { metadata: options['metadata'] as Metadata } : {}),
          ...count('limit', options),
          ...(isObject(options['before']) ? { before: { session: SessionId.parse(options['before']['session']), id: MessageId.parse(options['before']['id']) } } : {}),
          record: recordScopeOf(options['record']),
        })
      },
      async export(session, { to, after, isAll }, _context, signal) {
        const running = newestRunning(session)
        const found = running === undefined ? await index.getSession({ session, held: [], harnessRunning: runningSessions(), by: 'export' }) : undefined
        const harness = running?.native.harness ?? found?.harness
        if (harness === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
        const at = new Date().toISOString()
        const { cursor } = await (await harnessNamed(localHarnesses, harness)).exportSession(NativeId.parse(session), { path: to, ...(after === undefined ? {} : { since: after.cursor }), ...(isAll === true ? { isAll } : {}) }, signal)
        return { session, path: to, at, cursor }
      },
      async import(from) {
        const harness = await harnessOfExports(from.paths)
        const { native } = await harness.importSession({ paths: from.paths, ...(from.cwd === undefined ? {} : { cwd: from.cwd }), ...(from.id === undefined ? {} : { native: from.id }), ...(from.title === undefined ? {} : { title: from.title }) })
        const session = sessionOfNative({ harness: HarnessId.parse((await harness.capabilities()).harness), id: NativeId.parse(native) })
        // A sweep lists the adapters again, so a read of this id a moment ago that found nobody holding it no longer hides the session.
        await index.indexSessions()
        return { session }
      },
      async read(session, part, options, registeredSession) {
        if (options['exports'] !== undefined) {
          const exports = options['exports']
          if (!Array.isArray(exports) || exports.length === 0 || !exports.every((path) => typeof path === 'string')) throw new RpcError(rpcCodes.invalidParams, 'read takes exports as the export files to read, a list of paths.')
          return (await harnessOfExports(exports)).readExports(exports, part, options)
        }
        const task = taskOf(options)
        if (!(await holdsConversation(session))) {
          if (registeredSession(session) === undefined && !runs(session)) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
          return emptyPart(part)
        }
        if (part === 'messages') return index.readMessages({ session, ...task, ...text('turn', options), ...text('after', options), ...count('limit', options), ...count('last', options), ...text('around', options), ...count('surrounding', options) })
        if (part === 'turns') return index.readTurns({ session, ...task, ...count('context', options), ...count('last', options) })
        if (part === 'contexts') return index.readContexts({ session, ...task })
        if (part === 'tasks') return withDeadTasks(await index.readTasks({ session, ...task, ...(options['all'] === true ? { isNested: true } : {}) }), await diedAt(session, registeredSession))
        if (part === 'goal') return index.readGoal({ session, ...task })
        if (part === 'usage') return index.readUsage({ session, ...task })
        if (part === 'state') {
          const found = await index.getSession({ session, held: [], harnessRunning: [], by: 'state' })
          return found === undefined ? null : (await harnessNamed(localHarnesses, found.harness)).state(session)
        }
        throw new RpcError(rpcCodes.invalidParams, `A session has no part ${part}. Read messages, turns, contexts, tasks, goal, usage, state, or mail.`)
      },
      async unheld(session, action, input, context, registeredSession) {
        const named = action === 'startTask' ? await deviceNamedBy(input) : undefined
        if (named !== undefined) return startOn(named, { ...(input as SessionStartWire & { readonly startedBy?: SessionId }), ...profileFor(session) }, (input as SessionStartWire).cwd ?? projectOf(session, context, registeredSession), session)
        if (action === 'end' && (await stopped(session, sessionEnd('end', Date.now(), typeof context['caller'] === 'string' ? context['caller'] : undefined, isObject(input) && typeof input['message'] === 'string' && input['message'] !== '' ? input['message'] : undefined)))) return { ends: 'now' }
        if (action === 'reload' || action === 'restart') await opening.get(session)
        if (runs(session) && action === 'restart') {
          await restart(session, context, registeredSession)
          return { runs: 'now' }
        }
        if (runs(session)) throw runsUnreached(session, action)
        const project = projectOf(session, context, registeredSession)
        if (action === 'end' && ranHere(session)) return null
        const starting = records.launchOf(session)
        if ((action === 'reload' || action === 'restart') && starting?.terminal !== undefined && starting.listedAt === undefined) throw new Error(`Session ${session} still starts in the herdr-core terminal ${starting.terminal}, so it takes no ${action} yet. Answer what its screen asks there with hc attach ${starting.terminal}. Its screen shows:\n\n${await outputOfTerminal(starting.terminal)}`)
        if (!(await holdsConversation(session))) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
        if (action === 'usage') return index.readUsage({ session, ...taskOf(context) })
        if (action === 'surfaces') return []
        if (action === 'end') return null
        if (action === 'reload' || action === 'restart') return { runs: 'atWake' }
        if (action === 'send') {
          process.stderr.write(workLine(new Date(), `resume of session ${session} for mail from ${await resumedBy(this, context)}`))
          return resume(session, project, input)
        }
        if (action === 'update') return update(session, input, context['caller'])
        throw new Error(`session ${session} has ended, so it takes no ${action}. Message it to resume it.`)
      },
      async visit(session, at, registeredSession) {
        if (registeredSession(session) === undefined && !(await holdsConversation(session))) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
        await writeVisits((visits) => {
          visits[session] = at
        })
      },
      stop: stopped,
      restart,
      start: async (task) => {
        if (task.id !== undefined) refuseOtherPrompt(task.id, task.prompt)
        if (task.id !== undefined && typeof mail.firstPrompt(task.id)?.failure !== 'string' && (runs(task.id) || (await holdsConversation(task.id)))) return { id: task.id, title: task.title ?? '', openedBy: '', openedAt: new Date().toISOString(), isBackground: true }
        const started = await startOn(device.device ?? { name: 'this computer' }, task, task.cwd, task.parent, task.id)
        if (typeof task.agent === 'string' && (task.claims?.length ?? 0) > 0) mail.computer.adoptAgent(SessionId.parse(started.id), task.agent)
        for (const claimed of task.claims ?? []) {
          const claim = await (board.implementation['tasksClaim'] as (as: string, target: string) => Promise<BoardClaim | null>)(started.id, claimed)
          if (claim !== null) await keepClaim(claim)
        }
        return started
      },
      open,
      claimsOf,
      dropClaims: async (claims) => void (await Promise.all(claims.map((claimed) => dropClaim(claimed)))),
      release: async (session, end) => {
        if (!runningOfSession(session).some(ownedBy)) throw new Error(`Session ${session} runs in a process cmod did not open, so cmod does not release it. cmod sessions end ${session} ends it.`)
        records.keepRelease(session, end)
        void passOf(session)()
      },
      restWithStarter: async (session, end, starter) => {
        records.keepRelease(session, { ...end, starter })
        void passOf(session)()
      },
      restsWith: (session) => records.releaseOf(session)?.starter,
      repository: async (folder) => {
        if (isGuarded(folder)) return { ...(await index.repositoryAt(folder)), isGuarded: true }
        const hit = cachedRepository(folder)
        return hit === undefined ? await index.repositoryAt(folder) : (hit.found ?? null)
      },
      async forgetRepository(session, told) {
        const placed = await index.placeOf(session)
        if (placed === null) throw new Error(`The conversation index holds no session ${session}.`)
        if (placed.kept === undefined) return
        const named = isGuarded(placed.folder) ? (told === undefined ? undefined : repositoryOf(told)) : await lookupRepository(placed.folder)
        if (named?.repository === placed.kept.repository) throw new Error(`Session ${session} belongs to ${placed.kept.repository}, which its folder names, so cmod sessions update leaves it.`)
        mail.forgetRepository(session)
        await index.forgetRepository(session)
        if (named === undefined) routing.changed({ session, part: 'metadata' })
        else await keepKey(session, named)
      },
      profileOf: records.profileOf,
      async keepProfile(session, profile) {
        records.keepProfile(session, profile)
      },
      async keepRepository(session, repositoryUrl, isUpdate, root) {
        const url = repositoryOf(repositoryUrl)
        const found = url === undefined || root === undefined ? url : { ...url, root }
        if (!isUpdate) return found === undefined ? undefined : keepKey(session, found)
        if (found === undefined) throw new Error(`${repositoryUrl} names no repository. Give a remote URL such as git@github.com:owner/name.git.`)
        const placed = await index.placeOf(session)
        if (placed === null) throw new Error(`The conversation index holds no session ${session}.`)
        if (placed.kept !== undefined) throw new Error(`Session ${session} already belongs to ${placed.kept.repository}, which its folder names, so cmod sessions update leaves it.`)
        await keepKey(session, found)
        void discover(session).catch((error: unknown) => report('read the checkout root of a session update keyed', error))
      },
      async keepMarks(session, marks) {
        if (!runs(session) && !(await holdsConversation(session))) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
        mail.keepMarks(session, marks)
      },
      async choose(session, settings, context, registeredSession) {
        const found = await index.getSession({ session, held: [], harnessRunning: runningSessions(), by: 'choose' })
        if (found === undefined && registeredSession(session) === undefined && newestRunning(session) === undefined && liveLaunch(session) === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
        if (settings.agentType !== undefined) records.chooseAgentType(session, settings.agentType)
        if (found !== undefined) return writeChoice(found, settings, context)
        records.choose(session, settings)
        if (settings.title !== undefined) {
          routing.changed({ session, part: 'title' })
          retitled(session, settings.title)
        }
        return null
      },
      async starter(pid, registered) {
        await refreshForRead()
        const pids = new Map([...(registered ?? []), ...running.map((entry) => [entry.pid, entry.session] as const), ...sessionShells])
        const parents = await parentPids()
        for (let each = parents.get(pid), steps = 0; each !== undefined && each > 1 && steps < 64; each = parents.get(each), steps += 1) {
          const session = pids.get(each)
          if (session !== undefined) return session
        }
        for (const each of await parentTerminalPids(pid).catch((error: unknown) => (report('read no herdr-core terminal that started a session', error, 'warning'), []))) {
          const session = pids.get(each)
          if (session !== undefined) return session
        }
        const parent = parents.get(pid)
        if (parent === undefined) return undefined
        const carried = await carriedBy(pid)
        return carried === undefined || (await isTypedInto(parent)) ? undefined : carried
      },
      ended,
      async remove(session) {
        if (runs(session)) throw new Error(`session ${session} runs, so it stays. End it first.`)
        const found = await index.getSession({ session, held: [], harnessRunning: runningSessions(), by: 'remove' })
        if (found === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
        await (await harnessNamed(localHarnesses, found.harness)).delete(session)
        await rm(join(dataFolder(storeFolder(process.env), 'cmod'), 'goals', `${session}.txt`), { force: true })
        forgetSession(session)
        mail.forgetTasks(session)
        mail.forgetSession(session)
        records.forget(session)
        await index.removeSession(session)
        await writeVisits((visits) => {
          delete visits[session]
        })
      },
      isSingleInstance: (agentType, cwd) => resolveAgent(catalogFor(cwd), agentType).settings['cmod']?.['singleInstance'] === true,
      ranOn: (session) => records.ranOn(session),
      newestElsewhere: (agent) => records.newestElsewhere(agent),
      ran: async (session, root) => {
        const here = device.device
        if (here === undefined) return
        records.ran(session, here, root)
        records.keepAgent(session, mail.computer.agentOf(session))
      },
      ...mail.computer,
    },
  })
  store.onChange((database, { sequence }) => routing.interfaces.emit(databaseInterface, 'Change', { database, sequence }))

  const harnessOf = (provider: ProviderIdentity): Harness => harnessThrough((method, args, signal) => routing.providers.call({ interface: harnessInterface, method, args, ...provider }, signal))
  const harnessNames = new Map<string, string>()
  const naming = new Set<string>()
  const unnamed = new Set<string>()
  const nameOf = (provider: ProviderIdentity): string | undefined => {
    const key = JSON.stringify([provider.mod, provider.program, provider.session ?? null])
    const known = harnessNames.get(key)
    if (known !== undefined || naming.has(key)) return known
    naming.add(key)
    void harnessOf(provider)
      .capabilities()
      .then(
        ({ harness }) => {
          harnessNames.set(key, String(harness))
          unnamed.delete(key)
          void hearHarnesses()
        },
        (error: unknown) => {
          if (!unnamed.has(key) && !isConnectionGone(error)) report(`could not ask ${provider.mod} which harness it runs, so its sessions wait for it`, error, 'warning')
          unnamed.add(key)
        },
      )
      .finally(() => {
        naming.delete(key)
        announceHarnesses()
      })
    return undefined
  }
  const harnessProviders = async (): Promise<{ readonly providers: ProviderIdentity[]; readonly names: ReadonlySet<string> }> => {
    const listed = (await routing.providers.list(harnessInterface, device.device?.id ?? noDevice)).map((provider) => ({ provider, name: nameOf(provider) }))
    const named = listed.flatMap(({ provider, name }) => (name === undefined ? [] : [{ provider, name }]))
    return { providers: named.map(({ provider }) => provider), names: new Set(named.map(({ name }) => name)) }
  }
  let harnessesHeard = Promise.withResolvers<void>()
  const announceHarnesses = () => {
    const heardNow = harnessesHeard
    harnessesHeard = Promise.withResolvers<void>()
    heardNow.resolve()
  }
  const localHarnesses = async (wanted?: string): Promise<Harness[]> => {
    const until = Date.now() + adapterWaitMs
    for (;;) {
      const heardNext = harnessesHeard.promise
      const { providers, names } = await harnessProviders()
      const left = until - Date.now()
      const isNaming = wanted !== undefined && !names.has(wanted) && naming.size > 0
      if (left <= 0 || (!isNaming && areAdaptersStarted && served().every((name) => names.has(name)))) return providers.map(harnessOf)
      await Promise.race([heardNext, new Promise<void>((resolve) => setTimeout(resolve, left).unref())])
    }
  }
  const translated = sharedPass(async () => {
    const harnesses = await localHarnesses()
    if (harnesses.length === 0) return
    const sessions = await telemetry.translate(async (record) => {
      for (const harness of harnesses) {
        const request = await harness.translate(record)
        if (request !== null) return request
      }
      return null
    })
    for (const session of sessions) routing.interfaces.emit(telemetryInterface, 'Change', { session })
  })
  let areAdaptersStarted = false
  const readRegistered = () => registeredAdapters(storeFolder(process.env), (path, error) => report(`starts no adapter of ${path}, because it does not read`, error))
  let registered = readRegistered()
  const modAdapters = (): Adapter[] => registered.map(({ mod, program }) => ({ program, argv: [...cmodArgv(), 'program', mod, '--', join(programsFolder(), program), 'serve'] }))
  const served = () => registered.map(({ harness }) => harness)
  const defaultHarness = (): string => {
    const [only, ...others] = served()
    if (only === undefined || others.length > 0) throw new Error(`Name the harness: cmod serve runs ${served().join(', ') || 'none'}.`)
    return only
  }
  useIndexSource(harnessSource(localHarnesses, async () => {
    const { names } = await harnessProviders()
    return areAdaptersStarted && served().every((name) => names.has(name))
  }))
  const stopPrograms = () => {
    isClosed = true
    for (const each of supervised.values()) each.close()
  }
  const superviseAdapters = () => {
    if (!areAdaptersStarted || isClosed) return
    const wanted = modAdapters()
    for (const adapter of wanted) if (!supervised.has(adapter.program)) supervised.set(adapter.program, keepRunning(adapter, (error) => report(`restarts the ${adapter.program} program`, error)))
    for (const [program, running] of supervised) {
      if (wanted.some((adapter) => adapter.program === program)) continue
      running.close()
      supervised.delete(program)
    }
  }
  const harnessOfExports = async (paths: readonly string[]): Promise<Harness> => {
    const names = [...new Set(await Promise.all(paths.map(harnessOfExport)))]
    const [name] = names
    if (names.length !== 1 || name === undefined) throw new Error(`The export files come from ${names.join(' and ')}, and cmod reads the files of one harness at a time.`)
    return harnessNamed(localHarnesses, name)
  }
  const carriedBy = async (pid: number): Promise<SessionId | undefined> => {
    const listed = running.find((entry) => entry.pid === pid)
    if (listed !== undefined) return listed.carries === undefined ? undefined : sessionOfNative(listed.carries)
    const variables = (await Promise.all((await localHarnesses()).map((harness) => harness.capabilities()))).flatMap(({ sessionVariable }) => (sessionVariable === undefined ? [] : [sessionVariable]))
    const environment = variables.length === 0 ? '' : await environmentOf(pid)
    const carried = variables.map((variable) => new RegExp(`(?:^|[\\s\\0])${variable}=([^\\s\\0]+)`).exec(environment)?.[1]).find((value) => SessionId.is(value))
    return carried === undefined ? undefined : SessionId.parse(carried)
  }
  const summaryOf = (each: Running) => ({ status: JSON.stringify([each.status, each.waitingFor, questions.of(each.session)?.asked.text]), name: each.title })
  const openedEntry = (each: Launch & { readonly pid: number }) => ({ session: each.session, native: { harness: HarnessId.parse(each.harness), id: NativeId.parse(each.session) }, pid: each.pid, startedAt: each.openedAt, hasBackgroundWork: false, cwd: each.cwd, isHosted: false })
  const startingStatusOf = ({ session, listedAt }: Launch) => {
    const held = listedAt === undefined ? questions.of(session) : undefined
    return held === undefined ? { status: 'starting' as const } : { status: 'waiting' as const, statusSince: held.since, waitingFor: { dialog: 'a question at its start' } }
  }
  let known = new Map<SessionId, ReturnType<typeof summaryOf>>()
  const runningListeners = new Set<() => void>()
  let isBaseline = true
  const settled = () => Promise.all([harnessesStarted, hearing])
  const settledForRead = waitAtMost(readWaitMs, async () => void (await settled()))
  const freshForRead = waitAtMost(readWaitMs, async () => {
    await settled()
    await refreshRunning()
  })
  let isListed = false
  let shownFromRecords: Set<SessionId> | undefined
  const shownRunning = async (): Promise<readonly Shown[]> => {
    if (isListed) return running
    const recorded = [...records.launches(), ...records.unlaunched()].flatMap((each) => (each.pid === undefined || runs(each.session) || running.some((entry) => entry.pid === each.pid) ? [] : [{ ...each, pid: each.pid }]))
    const alive = (await Promise.all(recorded.map(async (each) => ((await hasEnded(each.session, each.pid, each.openedAt)) ? [] : [openedEntry(each)])))).flat()
    shownFromRecords = new Set([...(shownFromRecords ?? []), ...alive.map((each) => each.session)])
    return [...running, ...alive]
  }
  const readWaiters: (() => void)[] = []
  const readRunning = (next: readonly Running[], heard: readonly Running[]) => {
    const pidsBefore = new Set(running.map((each) => each.pid))
    listedByHarness = new Set(next.map((each) => each.session))
    launches = records.launches().map((each) => {
      const listed = each.listedAt === undefined ? heard.find((entry) => entry.session === each.session && (each.pid === undefined || entry.pid === each.pid)) : undefined
      if (listed === undefined) return each
      const listedAt = new Date().toISOString()
      records.launched(each.session, { pid: listed.pid, listedAt })
      return { ...each, pid: listed.pid, listedAt }
    })
    const live = launches.filter((each) => isLive(each, next))
    const opened = [...live, ...records.unlaunched().filter((each) => isLive(each, next))].flatMap((each) => (each.pid === undefined || listedByHarness.has(each.session) || next.some((entry) => entry.pid === each.pid) ? [] : [{ ...openedEntry({ ...each, pid: each.pid }), ...startingStatusOf(each) }]))
    running = [...next.map((each) => {
      const own = live.find((launch) => launch.pid === each.pid && launch.session === each.session)
      return own === undefined ? each : { ...each, startedAt: own.openedAt }
    }), ...opened].toSorted((one, other) => Date.parse(one.startedAt) - Date.parse(other.startedAt))
    const read = new Map(running.map((each) => [each.session, summaryOf(each)]))
    for (const session of read.keys()) board.sessionHere(session)
    if (isBaseline) {
      known = read
      return
    }
    for (const session of new Set([...known.keys(), ...read.keys()])) {
      const [before, after] = [known.get(session), read.get(session)]
      if (before === undefined || after === undefined) {
        if (after === undefined) forgetSession(session)
        routing.changed({ session, part: 'running' })
        const listed = before === undefined ? running.find((each) => each.session === session) : undefined
        if (listed !== undefined && !pidsBefore.has(listed.pid) && records.launchOf(session) === undefined) void routing.started(session, listed.pid).catch((error: unknown) => report('found no session that started a session', error))
        continue
      }
      if (before.status !== after.status) routing.changed({ session, part: 'status' })
      if (before.name !== after.name) {
        routing.changed({ session, part: 'title' })
        retitled(session, after.name ?? '')
      }
    }
    known = read
    for (const look of endings) look()
    for (const listener of runningListeners) listener()
    releasePending()
    for (const wake of readWaiters.splice(0)) wake()
  }
  const bootedAt = Date.now() - uptime() * 1000
  const startsSeen = new Set<string>()
  const hasEnded = async (session: SessionId, pid: number, openedAt: string): Promise<boolean> => {
    if (!isAlive(pid)) return true
    const recorded = records.processOf(session)?.procStart
    if (recorded === undefined) return Date.parse(openedAt) < bootedAt
    if (startsSeen.has(`${pid} ${recorded}`)) return false
    if ((await startTime(pid)) !== recorded) return true
    startsSeen.add(`${pid} ${recorded}`)
    return false
  }
  const hasGone = async (each: Launch): Promise<boolean> => {
    if (each.pid === undefined) return each.listedAt === undefined && each.terminal !== undefined && !(await terminalIsLive(each.terminal))
    return hasEnded(each.session, each.pid, each.openedAt)
  }
  const isHeldElsewhere = async (session: SessionId): Promise<boolean> => {
    const ran = records.ranOn(session)
    if (ran === undefined || ran.id === device.device?.id) return false
    const holds = await routing.ownerHolds(session)
    return holds === false || holds === 'unknown'
  }
  const followListed = async (heard: readonly Running[]) => {
    const moved = new Map<SessionId, Running>()
    for (const each of heard) {
      const held = records.processOf(each.session)
      const isStarting = held?.pid === undefined && records.launchOf(each.session) !== undefined
      const isRecorded = held?.pid === each.pid ? held.procStart !== undefined : held?.pid !== undefined && lives(each.session, held.pid, heard)
      if (!each.isHosted && !isStarting && !isRecorded && !moved.has(each.session)) moved.set(each.session, each)
    }
    if (moved.size === 0) return
    const terminals = await coreTerminalsOfPids([...moved.values()].map((each) => each.pid)).catch((error: unknown) => (report('recorded sessions with no herdr-core terminal', error, 'warning'), undefined))
    for (const [session, each] of moved) {
      if (await isHeldElsewhere(session)) continue
      const terminal = terminals?.get(each.pid)
      const own = terminal?.labels?.[sessionLabel] === session ? { terminal: terminal.address, isExitKept: true as const } : {}
      const before = records.processOf(session)
      records.follow(session, { pid: each.pid, procStart: await startTime(each.pid), ...own }, { harness: each.native.harness, cwd: each.cwd })
      if (before?.isExitKept === true && before.terminal !== undefined && before.pid !== undefined && !isAlive(before.pid)) await removeTerminal(before.terminal).catch((error: unknown) => report('kept the ended terminal of a session', error, 'warning'))
    }
  }
  const exitOf = async (each: Launch): Promise<ProgramExit | undefined> => {
    if (each.terminal === undefined || each.isExitKept !== true) return { isClosedByPerson: true }
    const exit = await exitOfTerminal(each.terminal)
    return exit === 'live' ? undefined : exit
  }
  const endGoneLaunches = async () => {
    for (const each of records.launches()) {
      if (!(await hasGone(each))) continue
      const exit = await exitOf(each).catch((error: unknown) => (report(`did not read how the program of session ${each.session} ended, and reads it again`, error, 'warning'), undefined))
      if (exit === undefined) continue
      const isUnstarted = each.listedAt === undefined
      const output = isUnstarted && each.terminal !== undefined ? await outputOfTerminal(each.terminal).catch((error: unknown) => (report('did not read what a program printed before it ended', error, 'warning'), '')) : ''
      const state = records.endLaunch(each.session, { openedAt: each.openedAt, ...exit, ...(isUnstarted ? { isUnstarted: true as const } : {}) })
      if (each.isExitKept === true && each.terminal !== undefined) await removeTerminal(each.terminal).catch((error: unknown) => report('kept the ended terminal of a session', error, 'warning'))
      const reason = state?.end?.reason
      if (!isUnstarted && (reason === 'quit' || reason === 'lost')) await mail.computer.endSession(each.session, { ...sessionEnd(reason, Date.now()), ...(exit.code === undefined ? {} : { exitCode: exit.code }) })
      if (isUnstarted && reason === 'lost') void routing.didNotStart(each.session, `Its program exited${output === '' ? ' and printed nothing.' : ` and last printed:\n\n${output}`}`).catch((error: unknown) => report('told no session that the one it started did not start', error))
      if (!isUnstarted && reason === 'lost') report(`leaves session ${each.session} ended, because its program crashed ${maxCrashStarts} times in ${crashWindowMs / 60_000} minutes`, new Error(`its last exit code was ${exit.code ?? 'not kept'}`))
      routing.changed({ session: each.session, part: 'running' })
    }
    for (const each of records.unlaunched()) {
      if (each.pid === undefined || !(await hasEnded(each.session, each.pid, each.openedAt))) continue
      records.endLaunch(each.session, { isClosedByPerson: true })
      routing.changed({ session: each.session, part: 'running' })
    }
  }
  const restartOwed = sharedPass(async () => {
    for (const session of records.restartsOwed()) {
      if (runningOfSession(session).some((each) => isAlive(each.pid))) records.dropRestart(session)
      else {
        const started = (await holdsConversation(session)) ? undefined : records.startedOf(session)
        await (started === undefined ? routing.restoreSession(session) : startAgain(session, started.cwd, records.chosenOf(session)?.title ?? started.title)).catch((error: unknown) => {
          records.dropRestart(session)
          report(`did not start session ${session} again after its program ended`, error)
        })
      }
    }
  })
  let listFailure: { readonly at: string; readonly message: string } | undefined
  const refreshRunning = sharedPass(async () => {
    const local = await localHarnesses()
    const { names } = await harnessProviders()
    let hasFailed = served().some((name) => !names.has(name))
    const profiles = [undefined, ...records.profiles().filter((profile) => existsSync(profileFolder(profile)))]
    const listed = await Promise.all(local.flatMap((harness) => profiles.map((profile) => harness.list(profile).catch((error: unknown) => {
      hasFailed = true
      listFailure = { at: new Date().toISOString(), message: messageOf(error) }
      if (!(isNotHeld(error) || isConnectionGone(error) || (error instanceof RpcError && error.code === rpcCodes.notProvided))) report('lists the sessions a harness runs', error, 'warning')
      return []
    }))))
    const heard = runningOf(listed.flat())
    await followListed(heard)
    await endGoneLaunches()
    const next = keptWhenListFailed(heard, running, hasFailed)
    const startsToWait = next.filter((each) => each.status === 'waiting' && !running.some((before) => before.session === each.session && before.status === 'waiting' && before.statusSince === each.statusSince))
    await Promise.all(startsToWait.map((each) => questions.read(each.session, each)))
    readRunning(next, heard)
    if (!isListed && !hasFailed) {
      isListed = true
      if (shownFromRecords !== undefined) for (const session of new Set([...shownFromRecords, ...runningSessions()])) routing.changed({ session, part: 'running' })
    }
    if (!isBaseline) void restartOwed()
  })
  const retake = async (session: SessionId, held: SessionRecord) => {
    if (held.openedAt === undefined && !running.some((each) => each.session === session && each.pid === held.state?.process?.pid)) return
    if ((await routing.ownerHolds(session)) !== true) return
    records.retake(session, held)
    await refreshRunning()
  }
  records.onTaken((session, held) => void retake(session, held).catch((error: unknown) => report(`left another computer's name in the record of session ${session}`, error)))
  const readOpenQuestions = async () => {
    const unlisted = launches.filter((each) => each.listedAt === undefined && each.terminal !== undefined && isLive(each, running))
    const unread = running.filter((each) => each.status === 'waiting' && questions.of(each.session) === undefined)
    const asking = [...new Set([...unlisted, ...unread].map((each) => each.session))]
    if (asking.length === 0) return
    await Promise.all(asking.map((session) => questions.read(session)))
    await refreshRunning()
  }
  const refreshForRead = waitAtMost(readWaitMs, refreshRunning)
  let batching: Timer | undefined
  const refreshSoon = () => {
    batching ??= setTimeout(() => {
      batching = undefined
      void refreshRunning().catch((error: unknown) => report('missed the sessions a harness started or ended', error))
    }, runningBatchMs)
  }
  const takeOpenedFirstPrompt = async (session: SessionId) => {
    const first = mail.firstPrompt(session)
    if (first === undefined || first.deliveredAt !== null || first.failure !== null) return
    const [last] = await index.readTurns({ session, last: 1 })
    if (last !== undefined && last.openedAt >= first.sentAt) mail.takeFirstPrompt(session)
  }
  const stopHearingIndex = index.onIndexed((sessions) => {
    for (const session of sessions) {
      routing.changed({ session, part: 'indexed' })
      void takeOpenedFirstPrompt(session).catch((error: unknown) => report('did not read whether a session took its first message', error))
      void seeded.then(() => discover(session)).catch((error: unknown) => report('read the repository of a folder', error))
    }
  })
  const watchingWords = watchTerminals({ onFinished: () => refreshSoon(), onWord: (session, word) => {
    if (!SessionId.is(session)) return
    if (word === undefined) words.delete(session)
    else words.set(session, word)
    routing.changed({ session, part: 'status' })
  } }, (error) => report('missed a word of a session terminal', error, 'warning'))
  const indexing = indexTranscripts({ index, afterPass: settleChoices, report: (error) => report('kept the conversation index as it was', error) })
  const harnessChanged = (payload: unknown) => {
    if (!isObject(payload) || !HarnessId.is(payload['harness']) || !NativeId.is(payload['native'])) return
    const { harness, native, part } = payload as HarnessChange
    const session = sessionOfNative({ harness, id: native })
    if (part !== 'messages') return refreshSoon()
    routing.changed({ session, part: 'messages' })
    indexing.mark(session)
  }
  let heard: readonly Subscription[] = []
  let started = () => undefined as void
  const harnessesStarted = new Promise<void>((resolve) => {
    started = resolve
  })
  // A start answers before its program runs, so one the last cmod serve stopped in the middle of has nobody left to open it.
  const failInterrupted = async () => {
    const interrupted = records.launches().filter((each) => each.started !== undefined && each.pid === undefined && each.terminal === undefined && each.openedAt < servedAt)
    if (interrupted.length === 0) return
    await refreshRunning()
    for (const each of interrupted) {
      if (runs(each.session)) continue
      records.endLaunch(each.session, { openedAt: each.openedAt, isUnstarted: true })
      await routing.didNotStart(each.session, 'cmod serve stopped before its program started, so start it again.')
    }
  }
  void harnessesStarted.then(() => routing.restore()).catch((error: unknown) => report('restores no session it had open before it started', error)).then(restartOwed).then(failInterrupted).catch((error: unknown) => report('told no session that the one it started did not start', error))
  let hearing = Promise.resolve()
  const hearHarnesses = () =>
    (hearing = hearing
      .then(async () => {
        const { providers: local } = await harnessProviders()
        superviseAdapters()
        announceHarnesses()
        const replaced = heard
        heard = await Promise.all(local.map((provider) => routing.providers.hear(listeningOf(harnessInterface, 'on', 'Change', [], undefined), provider, harnessChanged)))
        for (const each of replaced) each.remove()
        await refreshRunning()
        if (local.length >= served().length) {
          records.endUnowed()
          isBaseline = false
          started()
        }
        indexing.sweep()
      })
      .catch((error: unknown) => report('missed the sessions a harness started or ended', error)))
  if (served().length === 0) {
    started()
    indexing.sweep()
  }
  let cmodCopy: Promise<InstalledPlugin> | undefined
  let pluginsCheck: Promise<void> | undefined
  let isPluginsCheckDue = false
  const pluginsCheckIsDue = () => isPluginsCheckDue && !isClosed
  const updating = new AbortController()
  const updated = async (name: string) => {
    if (updating.signal.aborted || (name === cmodPluginName && (await heldCmodVersion()) !== undefined)) return
    const { exitCode, stdout, stderr } = await capture([...cmodArgv(), 'update', name], { signal: updating.signal })
    if (exitCode !== 0) report(`did not update ${name} for the mods that need a newer one`, new Error((stderr || stdout).trim()), 'warning')
  }
  const checkPlugins = () => {
    if (pluginsCheck !== undefined) return void (isPluginsCheckDue = true)
    pluginsCheck = (async () => {
      do {
        isPluginsCheckDue = false
        if (await keepPluginsCurrent(updated, () => mods.plugins().catch((error: unknown) => (isNotHeld(error) || messageOf(error) === noHarness ? [] : Promise.reject(error))))) {
          await mods.changed('pluginsOff')
          routing.interfaces.emit(storeInterface, 'Change', { part: 'pluginsOff' } satisfies StoreChange)
        }
      } while (pluginsCheckIsDue())
    })()
      .catch((error: unknown) => report('did not check which mods need a newer cmod', error, 'warning'))
      .finally(() => void (pluginsCheck = undefined))
  }
  checkPlugins()
  const rootsWatched = () => watchedRoots(routing.interfaces.listeners(filesInterface, 'Change'))
  const isFolder = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true
  const existing = (path: string): string => (existsSync(path) || dirname(path) === path ? path : existing(dirname(path)))
  const cutRoots = new Set<string>()
  let listedRoots: readonly string[] = []
  let baselinedRoots: readonly string[] = []
  const filesWatch = observe({
    folders: () => rootsWatched().filter(isFolder),
    isRecursive: true,
    shallowFolders: () => rootsWatched().flatMap((root) => (isFolder(root) ? [] : [existing(dirname(root))])),
    list: async () => {
      const roots = rootsWatched()
      const under = await Promise.all(roots.map(async (root) => ({ root, ...(await filesUnder(nodeFiles, root)) })))
      for (const root of cutRoots) if (!roots.includes(root)) cutRoots.delete(root)
      for (const { root, isCut } of under) {
        if (!isCut || cutRoots.has(root)) continue
        cutRoots.add(root)
        routing.interfaces.emit(filesInterface, 'Change', { root, error: tooManyFiles(root) } satisfies FilesChange)
      }
      baselinedRoots = listedRoots
      listedRoots = roots
      return [...new Set(under.flatMap(({ files }) => files))]
    },
    mayList: (path) => rootsWatched().some((root) => isUnder(root, path) || isWatchedUnder(path, root)),
    onChange: (changed) => {
      for (const change of changesByRoot(changed, baselinedRoots)) routing.interfaces.emit(filesInterface, 'Change', change)
    },
    report: (error) => report('missed a change of a file a mod watches', error, 'warning'),
  })
  const observers = [
    indexing,
    filesWatch,
    observe({
      folders: () => [recordsFolder(storeFolder(process.env))],
      isRecursive: false,
      list: async () => (await readdir(recordsFolder(storeFolder(process.env))).catch(ifMissing([]))).map((name) => join(recordsFolder(storeFolder(process.env)), name)),
      onChange: () => {
        registered = readRegistered()
        void hearHarnesses()
      },
      report: (error) => report('missed the setup or removal of a harness adapter', error),
    }),
  ]

  const touch = (session: SessionId) => {
    touched.set(session, Date.now())
  }
  const hasDraft = async (session: SessionId): Promise<boolean> => {
    try {
      const held = await routing.call(session, 'draft', null)
      return typeof held === 'object' && held !== null && 'isHeld' in held && held.isHeld === true
    } catch (error) {
      if (!(error instanceof RpcError && error.code === rpcCodes.notHeld) && !isConnectionGone(error)) report(`cannot read the prompt of session ${session}, so it may be released`, error, 'warning')
      return false
    }
  }
  const rolls = new Map<SessionId, SessionEnd>()
  const roll = async (session: SessionId) => {
    const end = rolls.get(session)
    if (end === undefined) return
    const data = await routing.read(session)
    if (rolls.get(session) !== end || reopening.has(session)) return
    const process = data === undefined ? undefined : processOf(data)
    if (process === undefined) rolls.delete(session)
    if (process?.status !== 'ready' && process?.status !== 'stopped') return
    rolls.delete(session)
    await reopen(session, end, async () => async () => {
      await refreshRunning()
      routing.changed({ session, part: 'running' })
      await routing.call(session, 'open', null)
    })
  }
  const release = async (session: SessionId) => {
    const end = records.releaseOf(session)
    if (end === undefined) return
    const { starter } = end
    // The starter came back, so the session no longer rests with it.
    if (starter !== undefined && (await mail.computer.keptSessions(session))[0]?.pausedWith !== starter) return records.dropRelease(session)
    const data = await routing.read(session)
    const process = data === undefined ? undefined : processOf(data)
    if (process === undefined && !records.restartsOwed().includes(session) && !carriedLabels.has(session)) records.dropRelease(session)
    if (rolls.has(session) || process?.status !== 'ready' || workspace.holds(session) || (routing.registeredSession(session) !== undefined && (await hasDraft(session))) || records.releaseOf(session)?.at !== end.at) return
    // A starter's end also waits for background work, as long as the release policy holds an idle session for it.
    if (starter !== undefined && !mayRelease(process, { ...(await currentPolicy()), idleAfterMs: 0 }, Date.now(), {})) return
    records.dropRelease(session)
    await stopped(session, end)
    routing.changed({ session, part: 'running' })
    if (starter !== undefined) await routing.pauseTasksOf(session, end.by)
  }
  const passes = new Map<SessionId, () => Promise<void>>()
  const passOf = (session: SessionId) => {
    const pass = passes.get(session) ?? sharedPass(() => roll(session).then(() => release(session)).catch((error: unknown) => report(`did not release session ${session}, or reopen it on its new model or effort`, error)))
    passes.set(session, pass)
    return pass
  }
  const releasePending = () => {
    for (const session of new Set([...rolls.keys(), ...records.releasesOwed().map(([session]) => session)])) void passOf(session)()
  }
  const recorded = async (session: SessionId) => {
    const deadline = Date.now() + openWaitMs
    await refreshRunning()
    while (!runs(session)) {
      if (Date.now() >= deadline) throw new Error(`Session ${session} started no Claude Code process within ${openWaitMs / 1000} seconds.`)
      const isRead = await Promise.race([new Promise<true>((resolve) => void readWaiters.push(() => resolve(true))), Bun.sleep(openFallbackMs).then(() => false)])
      if (!isRead) await refreshRunning()
    }
  }
  const openedProcess = async (session: SessionId): Promise<SessionProcess | undefined> => {
    await readOwners(true)
    const data = await routing.read(session)
    return data === undefined ? undefined : processOf(data)
  }
  const unreached = watchUnreached(unreachedGraceMs)
  const restartedLost = restartLost()
  const sweepDevelopmentMods = () =>
    void harnessesStarted
      .then(refreshRunning)
      .then(() => tearDownEndedDevelopmentMods(runs))
      .catch((error: unknown) => report('could not tear down a mod only a --plugin-dir session set up', error))
  const developmentMods = setInterval(sweepDevelopmentMods, developmentSweepMs)
  sweepDevelopmentMods()
  const pruneTelemetry = async (sessions: readonly string[]) => {
    let longestStepMs = 0
    for (const session of sessions) {
      const placed = await placedRoles(session)
      const settings = placed?.roleSettings?.['cmod']
      const keeps = isObject(settings) && isObject(settings['telemetry']) ? [settings['telemetry']['keep']].flat().filter((keep) => typeof keep === 'string') : []
      if (keeps.length > 0) longestStepMs = Math.max(longestStepMs, (await telemetry.prune(session, Date.now() - Math.max(...keeps.map(parseDuration)))).longestStepMs)
    }
    return longestStepMs
  }
  const pruneEverySession = async () => {
    const startedAt = performance.now()
    const sessions = await telemetry.sessions()
    const longestStepMs = await pruneTelemetry(sessions)
    if (sessions.length > 0) process.stderr.write(workLine(new Date(), `pruned the telemetry of ${sessions.length} sessions in ${Math.round(performance.now() - startedAt)} ms, its longest step ${Math.round(longestStepMs)} ms`))
  }
  const otlp = serveOtlp(telemetry, otlpFd === undefined ? { port: telemetryPort() } : { fd: otlpFd, path: join(storeFolder(process.env), `otlp.sock.${process.pid}`) }, { recorded: (sessions) => { void translated().catch((error: unknown) => report('read the model requests in telemetry', error)); return pruneTelemetry(sessions).then(() => undefined, (error: unknown) => report('pruned telemetry', error)) }, report: (error) => report('listened for OpenTelemetry', error) })
  const pruning = setInterval(() => void pruneEverySession().catch((error: unknown) => report('pruned telemetry', error)), telemetryPruneMs)
  void pruneEverySession().catch((error: unknown) => report('pruned telemetry', error))
  const forgetEnded = () => void forgetEndedSessionFiles(storeFolder(process.env), Date.now()).catch((error: unknown) => report('forgot the session files of ended sessions', error))
  const forgettingFirst = setTimeout(forgetEnded, forgetEndedFirstMs).unref()
  const forgetting = setInterval(forgetEnded, forgetEndedEveryMs)
  const currentPolicy = async () => {
    policy = await (cmodCopy ??= installedPlugin(cmodPluginName)).then(personOptions).then(releasePolicyOf, (error: unknown) => {
      cmodCopy = undefined
      report('keeps its last release policy, because the cmod plugin options did not read', error, 'warning')
      return policy
    })
    return policy
  }
  const keepLost = (lost: readonly SessionId[]) => void markLost(storeFolder(process.env), lost).catch((error: unknown) => report('did not keep which sessions no cmod plugin reaches', error))
  keepLost([])
  const releasing = setInterval(() => {
    releasePending()
    const { lost, fresh } = unreached(Date.now(), [...new Set(runningSessions())], (each) => routing.registeredSession(each) !== undefined)
    routing.unreached(lost)
    keepLost(lost)
    for (const session of fresh) report(`sees session ${session} run with no cmod plugin reaching it for ${unreachedGraceMs / 60_000} minutes, so it takes its messages while it works and at the end of its turn, or once cmod restarts it when it is idle and a message waits`, new Error('Its cmod plugin stopped polling cmod serve and did not connect again.'), 'warning')
    void restartedLost(
      {
        now: () => Date.now(),
        policy: currentPolicy,
        read: (session) => routing.read(session),
        shownAt: (session) => routing.shownAt(session),
        isWaiting: async (session) => (await mail.computer.queuedSessions()).includes(SessionId.parse(instanceOf(session))),
        restart: (session) => restart(session, {}, routing.registeredSession),
        report: (line) => report(line, new Error('Its cmod plugin stopped again after each restart.'), 'warning'),
      },
      lost,
    ).then(
      (restarted) => {
        for (const session of restarted) report(`restarted session ${session}, because no cmod plugin reached it and a message waited for it`, new Error('Its cmod plugin stopped polling cmod serve and did not connect again.'), 'warning')
      },
      (error: unknown) => report('did not restart a session no cmod plugin reaches', error),
    )
    releaseIdle({
      now: () => Date.now(),
      launches: () => records.launches(),
      forget: () => refreshSoon(),
      entries: () => running,
      isAlive,
      agentOf: (session) => mail.computer.knownAgentOf(session),
      policy: currentPolicy,
      read: (session) => routing.read(session),
      shownAt: (session) => routing.shownAt(session),
      touchedAt: (session) => touched.get(session),
      hasDraft,
      stop: stopped,
    }).then(
      (released) => {
        for (const session of released) routing.changed({ session, part: 'running' })
      },
      (error: unknown) => report('did not release the idle sessions it opened', error),
    )
  }, releaseCheckMs)
  releasing.unref()
  const readingQuestions = setInterval(() => void readOpenQuestions().catch((error: unknown) => report('missed a question a session asks', error, 'warning')), questionReadMs)
  readingQuestions.unref()

  return {
    ...routing,
    routes: { ...routing.routes, drain: async () => void (await Promise.all([...opening.values(), routing.routes.drain()])) },
    heldFor: (session) => [...routing.heldFor(session), ...(titles.has(session) ? ['titles'] : []), ...(touched.has(session) ? ['touched'] : [])],
    filesWork: () => filesWatch.work(),
    visits: readVisits,
    harnessesStarted,
    running: () => running,
    pluginsChanged: () => {
      cmodCopy = undefined
      checkPlugins()
    },
    modsChanged: () => mods.changed('mods'),
    onRunning: (listener) => {
      runningListeners.add(listener)
      return () => void runningListeners.delete(listener)
    },
    startAdapters: () => {
      areAdaptersStarted = true
      superviseAdapters()
      announceHarnesses()
    },
    stopPrograms,
    closeBoard: () => board.close(),
    close: () => {
      isClosed = true
      updating.abort()
      clearInterval(releasing)
      clearInterval(readingQuestions)
      clearInterval(pruning)
      clearTimeout(forgettingFirst)
      clearInterval(forgetting)
      otlp?.stop()
      void telemetry.close().catch((error: unknown) => report('closed the telemetry store', error))
      clearInterval(developmentMods)
      stopHearingIndex()
      watchingWords.close()
      stopPrograms()
      for (const observer of observers) observer.close()
      routing.close()
      mail.close()
      records.close()
    },
  }
}

const releaseCheckMs = 30_000
const questionReadMs = 10_000

const telemetryPruneMs = 60 * 60_000
const forgetEndedFirstMs = 30_000
const forgetEndedEveryMs = 86_400_000

const runningBatchMs = 25

const openWaitMs = 30_000

const openFallbackMs = 2_000

export type ReleaseWatch = {
  now(): number
  launches(): readonly Launch[]
  forget(launch: Launch): void
  entries(): readonly Running[]
  isAlive(pid: number): boolean
  agentOf(session: SessionId): string | undefined
  policy(): Promise<ReleasePolicy>
  read(session: SessionId): Promise<SessionData | undefined>
  shownAt(session: SessionId): number | undefined
  touchedAt(session: SessionId): number | undefined
  hasDraft(session: SessionId): Promise<boolean>
  stop(session: SessionId, end: SessionEnd): Promise<unknown>
}

export const unreachedGraceMs = 2 * 60_000

export async function markLost(store: string, lost: readonly SessionId[]): Promise<void> {
  const folder = join(store, 'lost')
  await mkdir(folder, { recursive: true })
  const marked: readonly string[] = await readdir(folder)
  await Promise.all([
    ...lost.filter((session) => !marked.includes(session)).map((session) => writeFile(join(folder, session), '')),
    ...marked.filter((name) => !(lost as readonly string[]).includes(name)).map((name) => rm(join(folder, name), { force: true })),
  ])
}

export async function rewriteLost(store: string, session: SessionId): Promise<void> {
  const now = new Date()
  await utimes(join(store, 'lost', session), now, now).catch(ifMissing(undefined))
}

const restartSettleMs = 60_000

export function watchUnreached(graceMs: number): (now: number, running: readonly SessionId[], isReached: (session: SessionId) => boolean) => { readonly lost: SessionId[]; readonly fresh: SessionId[] } {
  const since = new Map<SessionId, number>()
  const told = new Set<SessionId>()
  return (now, running, isReached) => {
    const unreached = new Set(running.filter((session) => !isReached(session)))
    for (const session of since.keys()) if (!unreached.has(session)) since.delete(session)
    for (const session of told) if (!unreached.has(session)) told.delete(session)
    const lost: SessionId[] = []
    const fresh: SessionId[] = []
    for (const session of unreached) {
      const first = since.get(session) ?? now
      since.set(session, first)
      if (now - first < graceMs) continue
      lost.push(session)
      if (!told.has(session)) fresh.push(session)
      told.add(session)
    }
    return { lost, fresh }
  }
}

export type RestartWatch = {
  now(): number
  policy(): Promise<ReleasePolicy>
  read(session: SessionId): Promise<SessionData | undefined>
  shownAt(session: SessionId): number | undefined
  isWaiting(session: SessionId): Promise<boolean>
  restart(session: SessionId): Promise<unknown>
  report(line: string): void
}

/** Restarts a session that runs with no cmod plugin reaching it, once it is idle, off screen, free of background work, and a message waits for it. */
export function restartLost(): (watch: RestartWatch, lost: readonly SessionId[]) => Promise<SessionId[]> {
  const starts = new Map<SessionId, number[]>()
  const limited = new Set<SessionId>()
  return async (watch, lost) => {
    const now = watch.now()
    for (const session of starts.keys()) if (!lost.includes(session)) starts.delete(session)
    for (const session of limited) if (!lost.includes(session)) limited.delete(session)
    const restarted: SessionId[] = []
    const policy = await watch.policy()
    for (const session of lost) {
      const data = await watch.read(session)
      const process = data === undefined ? undefined : processOf(data)
      if (process === undefined || !(await watch.isWaiting(session))) continue
      const shownAt = watch.shownAt(session)
      if (!mayRelease(process, { ...policy, idleAfterMs: 0, restingAfterMs: 0 }, now, shownAt === undefined ? {} : { shownAt })) continue
      const recent = (starts.get(session) ?? []).filter((each) => now - each < crashWindowMs)
      if (now - (recent.at(-1) ?? -Infinity) < restartSettleMs) continue
      if (recent.length >= maxCrashStarts) {
        if (!limited.has(session)) watch.report(`leaves session ${session} running with no cmod plugin reaching it, because cmod restarted it ${maxCrashStarts} times in ${crashWindowMs / 60_000} minutes and its plugin stopped again each time`)
        limited.add(session)
        continue
      }
      starts.set(session, [...recent, now])
      try {
        await watch.restart(session)
        restarted.push(session)
      } catch (error) {
        if (!(error instanceof RpcError && error.code === rpcCodes.notHeld)) throw error
      }
    }
    return restarted
  }
}

export async function releaseIdle(watch: ReleaseWatch): Promise<SessionId[]> {
  const launches = watch.launches()
  const entries = watch.entries()
  const launchOf = (entry: Running) => launches.find((launch) => launch.pid === entry.pid)
  const chosen = [...new Set(entries.filter((entry) => !entry.isHosted).map((entry) => entry.session))].filter((session) => entries.some((entry) => entry.session === session && launchOf(entry) === undefined))
  if (launches.length === 0 && chosen.length === 0) return []
  const policy = await watch.policy()
  const now = watch.now()
  const watched: { readonly session: SessionId; readonly openedAt: number }[] = chosen.map((session) => ({ session, openedAt: 0 }))
  for (const launch of launches) {
    const entry = entries.find((each) => launchOf(each) === launch)
    if (entry !== undefined) watched.push({ session: entry.session, openedAt: Date.parse(launch.openedAt) })
    else if (launch.pid !== undefined && !watch.isAlive(launch.pid)) watch.forget(launch)
  }
  const idle: SessionId[] = []
  for (const { session, openedAt } of watched) {
    const data = await watch.read(session)
    const process = data === undefined ? undefined : processOf(data)
    if (process === undefined) continue
    const shownAt = watch.shownAt(session)
    const touchedAt = Math.max(openedAt, watch.touchedAt(session) ?? 0)
    if (!mayRelease(process, policy, now, { ...(shownAt === undefined ? {} : { shownAt }), touchedAt, isPinned: data?.pinned === true, isResting: data?.resting === true })) continue
    if (await watch.hasDraft(session)) continue
    idle.push(session)
  }
  const sameAgent = (session: SessionId) => {
    const agent = watch.agentOf(session)
    return agent === undefined ? [] : [...new Set(entries.map((entry) => entry.session))].filter((other) => other !== session && watch.agentOf(other) === agent)
  }
  const released = idle.filter((session) => sameAgent(session).every((other) => idle.includes(other)))
  for (const session of released) await watch.stop(session, sessionEnd('idle', now))
  return released
}

const indexQuietMs = 2_000

const indexLatestMs = 5_000

const indexSweepMs = 300_000
const developmentSweepMs = 60_000

function indexTranscripts({ index, report, afterPass }: { readonly index: HistoryIndex; readonly report: (error: unknown) => void; readonly afterPass: () => Promise<void> }): { mark(session: SessionId): void; sweep(): void; close(): void } {
  const changed = new Set<SessionId>()
  let isSweep = true
  let isClosed = false
  let quiet: Timer | undefined
  let latest: Timer | undefined
  let passes = Promise.resolve()
  const pass = () => {
    clearTimeout(quiet)
    clearTimeout(latest)
    quiet = latest = undefined
    const sessions = isSweep ? undefined : [...changed]
    isSweep = false
    changed.clear()
    passes = passes.then(async () => {
      if (isClosed) return
      await index.indexSessions(sessions)
      await afterPass()
    }).then(undefined, (error: unknown) => (isClosed ? undefined : report(error)))
  }
  const sweep = () => {
    isSweep = true
    pass()
  }
  const sweeps = setInterval(sweep, indexSweepMs)
  return {
    sweep,
    mark: (session) => {
      changed.add(session)
      clearTimeout(quiet)
      quiet = setTimeout(pass, indexQuietMs)
      latest ??= setTimeout(pass, indexLatestMs)
    },
    close: () => {
      isClosed = true
      clearInterval(sweeps)
      clearTimeout(quiet)
      clearTimeout(latest)
    },
  }
}

const restartMs = 1_000

const adapterWaitMs = 10_000

const readWaitMs = 1000

type Supervised = { isRunning(): boolean; close(): void }

export function keepRunning({ program, argv }: Adapter, report: (error: unknown) => void): Supervised {
  let isClosed = false
  let isRunning = false
  let child: ReturnType<typeof spawn> | undefined
  let restarting: Timer | undefined
  const start = () => {
    child = spawn([...argv], { stdout: 'ignore', stderr: 'inherit', env: { ...process.env, CMOD_MOD: cmodPluginName, CMOD_PROGRAM: program } })
    isRunning = true
    void child.exited.then((code) => {
      isRunning = false
      if (isClosed) return
      report(new Error(`it exited ${code}, so it starts again in ${restartMs / 1000} second.`))
      restarting = setTimeout(start, restartMs)
      restarting.unref()
    })
  }
  start()
  return {
    isRunning: () => isRunning,
    close: () => {
      isClosed = true
      clearTimeout(restarting)
      child?.kill()
    },
  }
}

type MailRow = { id: number; session: string; from: string | null; fromTitle: string | null; fromAgent: string | null; sender: string | null; caller: string | null; type: Mail['type']; text: string; replyTo: number | null; asUser: number; post: string | null; sentAt: string; state: MailState; stateAt: string | null; tries: number | null; nextAt: string | null; alarmedAt: string | null; askedAt: string | null; heardAt: string | null; beforeMail: string | null; turnAt: string | null; key: string | null; byPerson: number | null; history: string | null; handedAt: string | null; handedTo: number | null; deliveredAt: string | null; failure: string | null; discarded: string | null; task: string | null; via: string | null; context: string | null }

type TaskRow = { child: string; parent: string; title: string; openedAt: string; device: string | null; status: TaskState; at: string; key: string | null; wake: number | null; round: number; acknowledged: number; wakeText: string | null; pausedWith: string | null; wakeDeliveredAt?: string | null; held: string | null; isForeground: number | null }

type FirstPrompt = { text: string; sentAt: string; deliveredAt: string | null; failure: string | null }
type SessionRow = { session: string; isTurnOpen: number; pausedWith: string | null; continuations: number; continuedAt: string | null; at: string; endedAt: string | null; endReason: EndReason | null; endedBy: string | null; endMessage: string | null; exitCode: number | null; exitSignal: string | null }

const mailSchema = `create table mail (
  id integer primary key autoincrement,
  session text not null,
  "from" text,
  fromTitle text,
  caller text,
  type text not null,
  text text not null,
  replyTo integer,
  asUser integer not null,
  sentAt text not null,
  deliveredAt text
);
create index mail_by_session on mail (session, deliveredAt, id);
pragma user_version = 1;`

const mailFailures = `alter table mail add column failure text;
pragma user_version = 2;`

const mailReleases = `create table releases (session text primary key, release text not null);
pragma user_version = 3;`

const mailTasks = `create table tasks (child text primary key, parent text not null, title text not null, openedAt text not null, device text, status text not null, at text not null, key text, wake integer);
create index tasks_by_parent on tasks (parent);
alter table mail add column task text;
pragma user_version = 4;`

const mailRounds = `alter table tasks add column round integer not null default 1;
alter table tasks add column acknowledged integer not null default 0;
alter table tasks add column wakeText text;
update tasks set wakeText = (select text from mail where mail.id = tasks.wake) where wake is not null;
pragma user_version = 5;`

const mailSessions = `create table sessions (session text primary key, isTurnOpen integer not null, pausedWith text, continuations integer not null default 0, continuedAt text, at text not null);
alter table tasks add column pausedWith text;
pragma user_version = 6;`

const mailEnds = `alter table sessions add column endedAt text;
alter table sessions add column endReason text;
alter table sessions add column endedBy text;
alter table sessions add column exitCode integer;
alter table sessions add column exitSignal text;
pragma user_version = 7;`

const mailEndMessages = `alter table sessions add column endMessage text;
pragma user_version = 8;`

const mailHeld = `alter table tasks add column held text;
pragma user_version = 9;`

const taskColumns = ['parent', 'title', 'openedAt', 'device', 'taskStatus', 'taskAt', 'key', 'wake', 'round', 'acknowledged', 'wakeText', 'taskPausedWith', 'held', 'isForeground']

const taskSelect = 'session as child, parent, title, openedAt, device, taskStatus as status, taskAt as at, key, wake, round, acknowledged, wakeText, taskPausedWith as pausedWith, held, isForeground'

const mailQueue = `alter table mail rename to queue;
drop index mail_by_session;
create index queue_by_session on queue (session, deliveredAt, id);
alter table sessions add column isKept integer not null default 1;
alter table sessions add column parent text;
alter table sessions add column title text;
alter table sessions add column openedAt text;
alter table sessions add column device text;
alter table sessions add column taskStatus text;
alter table sessions add column taskAt text;
alter table sessions add column key text;
alter table sessions add column wake integer;
alter table sessions add column round integer not null default 1;
alter table sessions add column acknowledged integer not null default 0;
alter table sessions add column wakeText text;
alter table sessions add column taskPausedWith text;
alter table sessions add column held text;
alter table sessions add column boardTask text;
alter table sessions add column claim text;
create index sessions_by_parent on sessions (parent);
update sessions set parent = tasks.parent, title = tasks.title, openedAt = tasks.openedAt, device = tasks.device, taskStatus = tasks.status, taskAt = tasks.at, key = tasks.key, wake = tasks.wake, round = tasks.round, acknowledged = tasks.acknowledged, wakeText = tasks.wakeText, taskPausedWith = tasks.pausedWith, held = tasks.held from tasks where tasks.child = sessions.session;
insert into sessions (session, isTurnOpen, at, isKept, parent, title, openedAt, device, taskStatus, taskAt, key, wake, round, acknowledged, wakeText, taskPausedWith, held) select child, 0, openedAt, 0, parent, title, openedAt, device, status, at, key, wake, round, acknowledged, wakeText, pausedWith, held from tasks where child not in (select session from sessions);
drop index tasks_by_parent;
drop table tasks;
pragma user_version = 10;`

const mailVia = `alter table queue add column via text;
pragma user_version = 11;`

const mailBoardIds = `update sessions set boardTask = null, claim = null where boardTask not glob '*[^0-9]*';
pragma user_version = 12;`

const mailSenders = `alter table queue add column sender text;
pragma user_version = 13;`

const mailReaders = `create index queue_by_from on queue ("from");
create index queue_by_sender on queue (sender);
create index queue_by_first_via on queue (json_extract(via, '$[0]'));
pragma user_version = 14;`

const mailWaiting = `create index queue_waiting on queue (session) where deliveredAt is null and failure is null;
pragma user_version = 15;`

const mailAgents = `alter table queue add column fromAgent text;
pragma user_version = 16;`

const mailRepositories = `create table repositories (session text primary key, repository text not null, repository_url text not null);
pragma user_version = 18;`

const mailDiscards = `alter table queue add column discarded text;
pragma user_version = 17;`

const mailRoots = `alter table repositories add column root text;
pragma user_version = 19;`

const mailDurableAgents = `create table agents (id text primary key, createdAt text not null, forkedFrom text);
create table agent_sessions (session text primary key, agent text not null, at text not null);
create index agent_sessions_by_agent on agent_sessions (agent, at);
pragma user_version = 20;`

async function resumedBy(computer: Pick<SessionComputer, 'starter'>, context: SessionContext): Promise<string> {
  const pid = typeof context['callerPid'] === 'number' ? context['callerPid'] : undefined
  const running = pid === undefined ? undefined : await computer.starter(pid)
  if (running !== undefined) return `session ${running} (process ${pid})`
  if (typeof context['sentBy'] === 'string') return `session ${context['sentBy']}`
  if (typeof context['caller'] === 'string') return `session ${context['caller']}${pid === undefined ? '' : ` (process ${pid})`}`
  return pid === undefined ? 'no caller named' : `process ${pid}`
}

const mailBranches = `alter table agent_sessions add column isBranch integer not null default 0;
pragma user_version = 21;`

const mailLaunches = `create table launches (session text primary key, openedAt text, harness text not null, cwd text not null, pid integer, terminal text, listedAt text, started text);
pragma user_version = 22;`

const mailAgentTypes = `alter table launches add column agentType text;
pragma user_version = 23;`

const mailHanded = `alter table queue add column handedAt text;
pragma user_version = 24;`

const mailNoReleases = `drop table releases;
pragma user_version = 26;`

const mailHandedWakes = `update queue set deliveredAt = handedAt where task is not null and handedAt is not null and deliveredAt is null and failure is null;
pragma user_version = 27;`

const mailNoLaunchAgents = `alter table launches drop column agentType;
pragma user_version = 28;`

const mailStartedBy = `create table started (session text primary key, by text not null);
pragma user_version = 29;`

const mailForeground = `alter table sessions add column isForeground integer;
pragma user_version = 30;`

const mailPost = `alter table queue add column post text;
pragma user_version = 31;`

const mailChoices = `create table choices (session text primary key, title text, model text, effort text, agentType text);
pragma user_version = 32;`

const mailAgentDefinitions = `create table registered (mod text not null, kind text not null, project text not null, items text not null, primary key (mod, kind, project));
create table defined_agents (session text primary key, agent text not null);
pragma user_version = 33;`

const mailContexts = `alter table queue add column context text;
pragma user_version = 34;`

const mailStarts = `create table starts (session text primary key, task text, openedBy text);
pragma user_version = 35;`

const mailHandedTo = `alter table queue add column handedTo integer;
create index queue_handed on queue (session, handedAt) where handedAt is not null;
pragma user_version = 36;`

const mailMarks = `alter table agents add column pinned integer not null default 0;
alter table agents add column resting integer not null default 0;
pragma user_version = 25;`

const mailStates = `alter table queue add column state text not null default 'queued';
alter table queue add column stateAt text;
alter table queue add column tries integer;
alter table queue add column nextAt text;
alter table queue add column alarmedAt text;
alter table queue add column key text;
alter table queue add column byPerson integer;
alter table queue add column history text;
create unique index queue_key on queue (key) where key is not null;
update queue set state = case when discarded is not null then 'taken' when failure is not null then 'failed' when deliveredAt is not null then 'taken' when handedAt is not null then 'held' else 'queued' end, stateAt = coalesce(deliveredAt, handedAt, sentAt);
update queue set state = 'withdrawn', failure = 'An older cmod handed this message to its session with no message id, so cmod does not send it again.' where state = 'held';
pragma user_version = 38;`

const mailTimed = `alter table queue add column askedAt text;
alter table queue add column heardAt text;
alter table queue add column beforeMail text;
alter table queue add column turnAt text;
pragma user_version = 39;`

const mailPostIndex = `create index queue_by_post on queue (post) where post is not null;
pragma user_version = 40;`

const mailReadIndexes = `create index queue_post_times on queue (session, stateAt, state, post) where post is not null;
create index queue_waiting_posts on queue (session, stateAt, state) where deliveredAt is null and post is not null;
create index sessions_by_task_paused_with on sessions (taskPausedWith) where taskPausedWith is not null;
create index sessions_owed_by_parent on sessions (parent, wake) where taskStatus in ('answered', 'failed', 'stopped', 'ended') and wake is not null;
pragma user_version = 41;`

const mailAskedPosts = `alter table sessions add column askedPost text;
pragma user_version = 42;`

const mailNoAskedPosts = `alter table sessions drop column askedPost;
pragma user_version = 43;`

const mailRecords = `drop table launches;
drop table choices;
drop table started;
drop table starts;
pragma user_version = 37;`

type LaunchRow = { readonly session: string; readonly openedAt: string | null; readonly harness: string; readonly cwd: string; readonly pid: number | null; readonly terminal: string | null; readonly listedAt: string | null; readonly started: string | null }

function recordsInMail(db: Database): ReadonlyMap<SessionId, SessionRecord> {
  const found = new Map<SessionId, SessionRecord>()
  const add = (session: string, record: SessionRecord) => found.set(SessionId.parse(session), { ...found.get(SessionId.parse(session)), ...record })
  for (const row of db.query<LaunchRow, []>('select * from launches').all()) {
    const process = { ...(row.pid === null ? {} : { pid: row.pid }), ...(row.terminal === null ? {} : { terminal: row.terminal }) }
    add(row.session, {
      harness: row.harness,
      cwd: row.cwd,
      ...(row.started === null ? {} : { data: JSON.parse(row.started) as SessionData }),
      ...(row.openedAt === null ? {} : { openedAt: row.openedAt, state: row.pid !== null || row.terminal !== null ? { status: 'running', process, startedAt: Date.parse(row.openedAt), crashStarts: [] } : created }),
      ...(row.listedAt === null ? {} : { listedAt: row.listedAt }),
    })
  }
  for (const row of db.query<ChoiceRow, []>('select * from choices').all()) add(row.session, { chosen: choiceOfRow(row) })
  for (const row of db.query<{ session: string; by: string | null; task: string | null; openedBy: string | null }, []>('select session, started.by, starts.task, starts.openedBy from (select session from started union select session from starts) left join started using (session) left join starts using (session)').all()) {
    add(row.session, { started: { ...(row.by === null ? {} : { by: SessionId.parse(row.by) }), ...(row.task === null ? {} : { task: row.task }), ...(row.openedBy === null ? {} : { openedBy: row.openedBy }) } })
  }
  return found
}

function keptSessionOf(row: SessionRow): KeptSession {
  return {
    session: SessionId.parse(row.session),
    isTurnOpen: row.isTurnOpen === 1,
    ...(row.pausedWith === null ? {} : { pausedWith: SessionId.parse(row.pausedWith) }),
    continuations: row.continuations,
    ...(row.continuedAt === null ? {} : { continuedAt: row.continuedAt }),
    at: row.at,
    ...(row.endReason === null || row.endedAt === null ? {} : { end: { reason: row.endReason, at: row.endedAt, ...(row.endedBy === null ? {} : { by: row.endedBy }), ...(row.endMessage === null ? {} : { message: row.endMessage }), exitCode: row.exitCode, signal: row.exitSignal } }),
  }
}

function keptTaskOf(row: TaskRow): KeptTask {
  return {
    child: SessionId.parse(row.child),
    parent: SessionId.parse(row.parent),
    title: row.title,
    openedAt: row.openedAt,
    ...(row.device === null ? {} : { device: DeviceId.parse(row.device) }),
    status: row.status,
    at: row.at,
    round: row.round,
    acknowledged: row.acknowledged === 1,
    ...(row.pausedWith === null ? {} : { pausedWith: SessionId.parse(row.pausedWith) }),
    ...(row.key === null ? {} : { key: row.key }),
    ...(row.wake === null ? {} : { wake: MailId.parse(row.wake) }),
    ...(row.wakeText === null ? {} : { wakeText: row.wakeText }),
    ...(row.wakeDeliveredAt === undefined || row.wakeDeliveredAt === null ? {} : { wakeDeliveredAt: row.wakeDeliveredAt }),
    ...(row.held === null ? {} : { held: JSON.parse(row.held) as SettledTurn }),
    ...(row.isForeground === 1 ? { isForeground: true as const } : {}),
  }
}

function folderTasks(folder: string): { readonly parent: string; readonly task: TaskData }[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder).flatMap((parent) =>
    existsSync(join(folder, parent)) && statSync(join(folder, parent)).isDirectory()
      ? readdirSync(join(folder, parent))
          .filter((name) => name.endsWith('.json'))
          .flatMap((name) => {
            const task: unknown = JSON.parse(readFileSync(join(folder, parent, name), 'utf8'))
            return isObject(task) && typeof task['id'] === 'string' && typeof task['title'] === 'string' && typeof task['openedAt'] === 'string' ? [{ parent, task: task as TaskData }] : []
          })
      : [],
  )
}

type ChoiceRow = { session: string; title: string | null; model: string | null; effort: string | null; agentType: string | null }

function choiceOfRow(row: ChoiceRow): ChosenSettings {
  return { ...(row.title === null ? {} : { title: row.title }), ...(row.model === null ? {} : { model: row.model }), ...(row.effort === null ? {} : { effort: row.effort }), ...(row.agentType === null ? {} : { agentType: row.agentType }) }
}

function resumedChoice(chosen: ChosenSettings | undefined): { readonly model?: string; readonly effort?: string; readonly agentType?: string } {
  const { title: _title, ...settings } = chosen ?? {}
  return settings
}

function resumedOn(found: IndexedSession): { readonly model?: string; readonly effort?: string; readonly agentType?: string; readonly options?: Readonly<Record<string, string>> } {
  const { effort, agentType: launchedAs, compactAt, permissionMode } = found.settings ?? {}
  const agentType = found.agentType ?? (typeof launchedAs === 'string' ? launchedAs : undefined)
  const model = found.model
  const chosenEffort = found.effort ?? (typeof effort === 'string' ? effort : undefined)
  const options = { ...(typeof compactAt === 'number' ? { compactAt: String(compactAt) } : {}), ...(typeof permissionMode === 'string' ? { permissionMode } : {}) }
  return { ...(model ? { model } : {}), ...(agentType === undefined ? {} : { agentType }), ...(chosenEffort === undefined ? {} : { effort: chosenEffort }), ...(Object.keys(options).length > 0 ? { options } : {}) }
}

export function openMail(path: string, tasksFolder: string, records: SessionRecords, onFirstPrompt: (session: SessionId) => void = () => undefined): { firstPrompt(session: SessionId): FirstPrompt | undefined; keepFirstPrompt(session: SessionId, text: string | undefined, isPersons: boolean): void; takeFirstPrompt(session: SessionId): void; readonly computer: Pick<SessionComputer, 'queue' | 'queuedAs' | 'amend' | 'startedBy' | 'keepStart' | 'queued' | 'queuedSessions' | 'stated' | 'delivered' | 'failed' | 'discarded' | 'mail' | 'keepTask' | 'moveTask' | 'startRound' | 'acknowledge' | 'cancelWake' | 'tasks' | 'pauseTask' | 'forgetParent' | 'keepSession' | 'moveSession' | 'endSession' | 'keptSessions' | 'keepClaim' | 'claims' | 'agentOf' | 'joinAgent' | 'nameAgent' | 'adoptAgent' | 'joinBranch' | 'isBranch' | 'boardListeners' | 'keepBoardListeners' | 'boardDeciders' | 'keepBoardDeciders' | 'agentSessions'> & { postMails(post: string): readonly { readonly id: number; readonly session: string; readonly state: string; readonly at: string }[]; heldPosts(session: string, since: string): readonly string[]; hasMailWaiting(session: string, since: string): boolean } & { knownAgentOf(session: SessionId): string | undefined; foundingSession(agent: string): SessionId | undefined; agentRecordsSince(sinceMs: number): readonly (readonly [string, string, number])[]; agentsNewest(): readonly { readonly agent: string; readonly session: string; readonly at: number }[]; agentOfShort(short: string): string | undefined }; contextOfMail(id: number): MailContext | undefined; handedMails: CostSources['handedMails']; startOf(session: string): { readonly task?: string; readonly startedBy?: string; readonly parent?: string; readonly openedBy?: string; readonly openedAt?: string }; agentsHeld(): readonly (readonly [SessionId, string])[]; taskParents(): readonly (readonly [SessionId, SessionId])[]; keepMarks(session: SessionId, marks: { readonly pinned?: boolean; readonly resting?: boolean }): void; marksOf(session: SessionId): { readonly pinned: boolean; readonly resting: boolean }; keptFor(sessions: readonly SessionId[]): { readonly started: ReadonlyMap<SessionId, Pick<SessionData, 'parent' | 'startedBy' | 'openedBy'>>; readonly marks: ReadonlyMap<SessionId, { readonly pinned: boolean; readonly resting: boolean }> }; forgetTasks(session: SessionId): void; forgetSession(session: SessionId): void; keepRepository(session: SessionId, found: Repository): void; forgetRepository(session: SessionId): void; repositories(): readonly (Repository & { readonly session: string })[]; register(registered: Registered): boolean; registered(): readonly Registered[]; defineAgent(session: SessionId, agent: AgentDefinition): void; definedAgent(session: SessionId): AgentDefinition | undefined; close(): void } {
  mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path, { create: true })
  let parsedRegistered: Registered[] | undefined
  db.exec(`pragma busy_timeout = ${lockWaitMs}`)
  switchToWal(db)
  const version = () => db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version
  if (version() === 0) db.transaction(() => db.exec(mailSchema))()
  if (version() === 1) db.transaction(() => db.exec(mailFailures))()
  if (version() === 2) db.transaction(() => db.exec(mailReleases))()
  if (version() === 3) {
    db.transaction(() => {
      db.exec(mailTasks)
      for (const { parent, task } of folderTasks(tasksFolder)) db.query('insert or ignore into tasks (child, parent, title, openedAt, status, at, key) values (?, ?, ?, ?, ?, ?, ?)').run(task.id, parent, task.title, task.openedAt, task.closedAt === undefined ? 'running' : 'answered', task.closedAt ?? task.openedAt, task.closedAt === undefined ? null : 'answered')
    })()
    rmSync(tasksFolder, { recursive: true, force: true })
  }
  if (version() === 4) db.transaction(() => db.exec(mailRounds))()
  if (version() === 5) db.transaction(() => db.exec(mailSessions))()
  if (version() === 6) db.transaction(() => db.exec(mailEnds))()
  if (version() === 7) db.transaction(() => db.exec(mailEndMessages))()
  if (version() === 8) db.transaction(() => db.exec(mailHeld))()
  if (version() === 9) db.transaction(() => db.exec(mailQueue))()
  if (version() === 10) db.transaction(() => db.exec(mailVia))()
  if (version() === 11) db.transaction(() => db.exec(mailBoardIds))()
  if (version() === 12) db.transaction(() => db.exec(mailSenders))()
  if (version() === 13) db.transaction(() => db.exec(mailReaders))()
  if (version() === 14) db.transaction(() => db.exec(mailWaiting))()
  if (version() === 15) db.transaction(() => db.exec(mailAgents))()
  if (version() === 16) db.transaction(() => db.exec(mailDiscards))()
  if (version() === 17) db.transaction(() => db.exec(mailRepositories))()
  if (version() === 18) db.transaction(() => db.exec(mailRoots))()
  if (version() === 19) db.transaction(() => db.exec(mailDurableAgents))()
  if (version() === 20) db.transaction(() => db.exec(mailBranches))()
  if (version() === 21) {
    const claims = join(dirname(path), 'processes.json')
    db.transaction(() => {
      db.exec(mailLaunches)
      const saved: unknown = existsSync(claims) ? JSON.parse(readFileSync(claims, 'utf8')) : {}
      for (const [session, claim] of Object.entries(isObject(saved) ? saved : {})) if (isObject(claim) && typeof claim['openedAt'] === 'string') db.query('insert into launches (session, openedAt, harness, cwd, pid, terminal) values (?, ?, ?, ?, ?, ?)').run(session, claim['openedAt'], claudeCodeHarness, '', typeof claim['pid'] === 'number' ? claim['pid'] : null, typeof claim['terminal'] === 'string' ? claim['terminal'] : null)
    })()
    rmSync(claims, { force: true })
    rmSync(`${claims}.lock`, { force: true })
  }
  if (version() === 22) db.transaction(() => db.exec(mailAgentTypes))()
  if (version() === 23) db.transaction(() => db.exec(mailHanded))()
  if (version() === 24) db.transaction(() => db.exec(mailMarks))()
  if (version() === 25) db.transaction(() => db.exec(mailNoReleases))()
  if (version() === 26) db.transaction(() => db.exec(mailHandedWakes))()
  if (version() === 27) db.transaction(() => db.exec(mailNoLaunchAgents))()
  if (version() === 28) db.transaction(() => db.exec(mailStartedBy))()
  if (version() === 29) db.transaction(() => db.exec(mailForeground))()
  if (version() === 30) db.transaction(() => db.exec(mailPost))()
  if (version() === 31) db.transaction(() => db.exec(mailChoices))()
  if (version() === 32) db.transaction(() => db.exec(mailAgentDefinitions))()
  if (version() === 33) db.transaction(() => db.exec(mailContexts))()
  if (version() === 34) db.transaction(() => db.exec(mailStarts))()
  if (version() === 35) db.transaction(() => db.exec(mailHandedTo))()
  if (version() === 36) {
    for (const [session, record] of recordsInMail(db)) records.merge(session, record)
    db.transaction(() => db.exec(mailRecords))()
  }
  if (version() === 37) db.transaction(() => db.exec(mailStates))()
  if (version() === 38) db.transaction(() => db.exec(mailTimed))()
  if (version() === 39) db.transaction(() => db.exec(mailPostIndex))()
  if (version() === 40) db.transaction(() => db.exec(mailReadIndexes))()
  if (version() === 41) db.transaction(() => db.exec(mailAskedPosts))()
  if (version() === 42) db.transaction(() => db.exec(mailNoAskedPosts))()
  const carryDefinition = (to: SessionId, from: SessionId) => void db.query('insert or ignore into defined_agents (session, agent) select ?1, agent from defined_agents where session = ?2').run(to, from)
  const rowOf = (session: SessionId): string | undefined => db.query<{ agent: string }, [string]>('select agent from agent_sessions where session = ?').get(session)?.agent
  const recorded = (session: SessionId, agent: string): string => {
    records.keepAgent(session, agent)
    return agent
  }
  const agentOf = (session: SessionId, forkedFrom?: SessionId): string => {
    const told = records.agentElsewhere(session)
    if (told === undefined) return recorded(session, rowOrNewAgent(session, forkedFrom))
    if (rowOf(session) !== told) adoptAgent(session, told)
    return told
  }
  const rowOrNewAgent = (session: SessionId, forkedFrom: SessionId | undefined): string =>
    db.transaction(() => {
      const known = rowOf(session)
      if (known !== undefined) return known
      const source = forkedFrom === undefined ? null : agentOf(forkedFrom)
      if (forkedFrom !== undefined) carryDefinition(session, forkedFrom)
      const agent = mintAgentId()
      const at = new Date().toISOString()
      db.query('insert into agents (id, createdAt, forkedFrom) values (?, ?, ?)').run(agent, at, source)
      db.query('insert into agent_sessions (session, agent, at) values (?, ?, ?)').run(session, agent, at)
      return agent
    })()
  const joinAgent = (session: SessionId, previous: SessionId): string =>
    recorded(session, db.transaction(() => {
      const agent = agentOf(previous)
      carryDefinition(session, previous)
      db.query('insert into agent_sessions (session, agent, at) values (?1, ?2, ?3) on conflict (session) do update set agent = ?2, at = ?3').run(session, agent, new Date().toISOString())
      return agent
    })())
  const nameAgent = (session: SessionId, name: string): string =>
    db.transaction(() => {
      const agent = agentIdOfName(name)
      const at = new Date().toISOString()
      db.query('insert into agents (id, createdAt) values (?, ?) on conflict (id) do nothing').run(agent, at)
      db.query('insert into agent_sessions (session, agent, at) values (?1, ?2, ?3) on conflict (session) do update set agent = ?2, at = ?3 where agent != ?2 and isBranch = 0 and agent not in (select id from agents where forkedFrom is not null)').run(session, agent, at)
      return agentOf(session)
    })()
  const adoptAgent = (session: SessionId, agent: string): void => {
    db.transaction(() => {
      const at = new Date().toISOString()
      db.query('insert into agents (id, createdAt) values (?, ?) on conflict (id) do nothing').run(agent, at)
      db.query('insert into agent_sessions (session, agent, at) values (?1, ?2, ?3) on conflict (session) do update set agent = ?2, at = ?3').run(session, agent, at)
    })()
    recorded(session, agent)
  }
  const joinBranch = (session: SessionId, parent: SessionId): string =>
    db.transaction(() => {
      const agent = agentOf(parent)
      db.query('insert into agent_sessions (session, agent, at, isBranch) values (?1, ?2, ?3, 1) on conflict (session) do update set agent = ?2, at = ?3, isBranch = 1').run(session, agent, new Date().toISOString())
      return agent
    })()
  const isBranch = (session: SessionId): boolean => db.query<{ isBranch: number }, [string]>('select isBranch from agent_sessions where session = ?').get(session)?.isBranch === 1
  const knownAgentOf = (session: SessionId): string | undefined => records.agentElsewhere(session) ?? rowOf(session)
  const agentRecordsSince = (sinceMs: number): readonly (readonly [string, string, number])[] =>
    db
      .query<{ session: string; agent: string; at: string }, [string]>('select session, agent, at from agent_sessions where at >= ? order by at asc, rowid asc limit 5000')
      .all(new Date(sinceMs).toISOString())
      .map((row) => [row.session, row.agent, Date.parse(row.at)] as const)
  const agentsNewest = (): readonly { readonly agent: string; readonly session: string; readonly at: number }[] =>
    db
      .query<{ agent: string; session: string; at: string }, []>('select agent, session, max(at) as at from agent_sessions where isBranch = 0 group by agent')
      .all()
      .map((row) => ({ agent: row.agent, session: row.session, at: Date.parse(row.at) }))
  const agentOfShort = (short: string): string | undefined => {
    const found = db.query<{ session: string }, [string]>("select session from agent_sessions where session > ?1 and session < ?1 || 'g' limit 1").get(short)
    return found === null ? undefined : knownAgentOf(SessionId.parse(found.session))
  }
  const foundingSession = (agent: string): SessionId | undefined => {
    const found = db.query<{ session: string }, [string]>('select session from agent_sessions where agent = ? and isBranch = 0 order by at asc, rowid asc limit 1').get(agent)
    return found === null ? undefined : SessionId.parse(found.session)
  }
  const branchesBeside = (session: SessionId): readonly SessionId[] => db.query<{ session: string }, [string]>('select session from agent_sessions where agent = (select agent from agent_sessions where session = ?) and isBranch = 1').all(session).map((row) => SessionId.parse(row.session))
  const boardListeners = (session: SessionId) => branchesBeside(session).flatMap((branch) => (branch === session || records.launchOf(branch) !== undefined ? records.boardListenersOf(branch) : []))
  const agentSessions = (agent: string): readonly SessionId[] => db.query<{ session: string }, [string]>('select session from agent_sessions where agent = ? and isBranch = 0 order by at desc, rowid desc').all(agent).map((row) => SessionId.parse(row.session))
  const taskRow = (child: SessionId) => db.query<TaskRow, [string]>(`select ${taskSelect} from sessions where session = ? and parent is not null`).get(child)
  const queuedAs = (key: string): MailId | undefined => {
    const found = db.query<{ id: number }, [string]>('select id from queue where key = ?').get(key)
    return found === null ? undefined : MailId.parse(found.id)
  }
  const queue = (sent: Parameters<SessionComputer['queue']>[0]) => {
    const known = sent.key === undefined ? undefined : queuedAs(sent.key)
    return MailId.parse(
      known ??
        db
          .query('insert into queue (session, "from", fromTitle, fromAgent, sender, caller, type, text, replyTo, asUser, post, sentAt, task, context, key, stateAt, byPerson) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?12, ?16)')
          .run(sent.session, sent.from ?? null, sent.fromTitle ?? null, sent.fromAgent ?? null, sent.sender ?? null, sent.caller ?? null, sent.type, sent.text, sent.replyTo ?? null, sent.asUser ? 1 : 0, sent.post ?? null, sent.sentAt, sent.task ?? null, sent.context === undefined ? null : JSON.stringify(sent.context), sent.key ?? null, sent.byPerson === true ? 1 : null).lastInsertRowid,
    )
  }
  const isQueued = (mail: MailId) => db.query('select 1 from queue where id = ? and deliveredAt is null and failure is null').get(mail) !== null
  const firstKey = (session: SessionId) => `start:${session}`
  const firstPrompt = (session: SessionId): FirstPrompt | undefined => db.query<FirstPrompt, [string]>('select text, sentAt, deliveredAt, failure from queue where key = ?').get(firstKey(session)) ?? undefined
  const keepFirstPrompt = (session: SessionId, text: string | undefined, isPersons: boolean) => {
    db.query('update sessions set isKept = 0, endedAt = null, endReason = null, endedBy = null, endMessage = null, exitCode = null, exitSignal = null where session = ? and endReason is not null').run(session)
    if (text === undefined || text.trim() === '') db.query('delete from queue where key = ? and failure is not null').run(firstKey(session))
    else
      db.query(`insert into queue (session, type, text, asUser, sentAt, stateAt, state, key) values (?1, ?2, ?3, ?4, ?5, ?5, 'sent', ?6) on conflict (key) where key is not null do update set text = excluded.text, asUser = excluded.asUser, sentAt = excluded.sentAt, stateAt = excluded.stateAt, state = 'sent', failure = null where failure is not null`)
        .run(session, Prompt, text, isPersons ? 1 : 0, new Date().toISOString(), firstKey(session))
    onFirstPrompt(session)
  }
  const takeFirstPrompt = (session: SessionId) => {
    const { changes } = db.query("update queue set deliveredAt = ?1, state = 'taken', stateAt = ?1 where key = ?2 and deliveredAt is null and failure is null").run(new Date().toISOString(), firstKey(session))
    if (changes > 0) onFirstPrompt(session)
  }
  const failFirstPrompt = (session: SessionId, failure: string) => {
    const { changes } = db.query("update queue set failure = ?1, state = 'failed', stateAt = ?2 where key = ?3 and deliveredAt is null and failure is null").run(failure, new Date().toISOString(), firstKey(session))
    if (changes > 0) onFirstPrompt(session)
  }
  const isJoinable = (mail: MailId) => db.query('select 1 from queue where id = ? and deliveredAt is null and failure is null and handedAt is null').get(mail) !== null
  const render = (mail: MailId) => {
    const texts = db.query<{ wakeText: string }, [number]>('select wakeText from sessions where wake = ? and wakeText is not null order by taskAt, rowid').all(mail).map((row) => row.wakeText)
    if (texts.length > 0) db.query('update queue set text = ? where id = ?').run(texts.join('\n\n'), mail)
  }
  const cancelWake = (child: SessionId, reason: string): boolean => {
    const row = taskRow(child)
    if (row === null || row.wake === null || !isQueued(MailId.parse(row.wake))) return false
    db.query('update sessions set wake = null, wakeText = null where session = ?').run(child)
    const left = db.query<{ child: string }, [number]>('select session as child from sessions where wake = ? order by taskAt, rowid').all(row.wake)[0]
    if (left === undefined) db.query("update queue set failure = ?, state = 'withdrawn' where id = ?").run(reason, row.wake)
    else {
      db.query('update queue set task = ? where id = ?').run(left.child, row.wake)
      render(MailId.parse(row.wake))
    }
    return true
  }
  const mailOf = (row: MailRow): Mail => {
    const via = row.via === null ? [] : (JSON.parse(row.via) as string[]).map((each) => SessionId.parse(each))
    return {
      id: MailId.parse(row.id),
      session: SessionId.parse(row.session),
      to: via[0] ?? SessionId.parse(row.session),
      ...(row.from === null ? {} : { from: SessionId.parse(row.from) }),
      ...(row.fromTitle === null ? {} : { fromTitle: row.fromTitle }),
      ...(row.fromAgent === null ? {} : { fromAgent: row.fromAgent }),
      ...(row.sender === null ? {} : { sender: SessionId.parse(row.sender) }),
      ...(row.caller === null ? {} : { caller: row.caller }),
      type: row.type,
      text: row.text,
      ...(row.replyTo === null ? {} : { replyTo: MailId.parse(row.replyTo) }),
      asUser: row.asUser === 1,
      ...(row.post === null ? {} : { post: row.post }),
      context: row.context === null ? contextOf(row.text) : (JSON.parse(row.context) as MailContext),
      sentAt: row.sentAt,
      state: row.state,
      ...(row.stateAt === null ? {} : { stateAt: row.stateAt }),
      ...(row.tries === null ? {} : { tries: row.tries }),
      ...(row.nextAt === null ? {} : { nextAt: row.nextAt }),
      ...(row.alarmedAt === null ? {} : { alarmedAt: row.alarmedAt }),
      ...(row.askedAt === null ? {} : { askedAt: row.askedAt }),
      ...(row.heardAt === null ? {} : { heardAt: row.heardAt }),
      ...(row.beforeMail === null ? {} : { beforeMail: JSON.parse(row.beforeMail) as NonNullable<Mail['beforeMail']> }),
      ...(row.turnAt === null ? {} : { turnAt: row.turnAt }),
      ...(row.key === null ? {} : { key: row.key }),
      ...(row.byPerson === 1 ? { byPerson: true } : {}),
      ...(row.history === null ? {} : { history: row.history }),
      ...(row.handedAt === null ? {} : { handedAt: row.handedAt }),
      ...(row.handedTo === null ? {} : { handedTo: row.handedTo }),
      ...(row.deliveredAt === null ? {} : { deliveredAt: row.deliveredAt }),
      ...(row.failure === null ? {} : { failure: row.failure }),
      ...(row.discarded === null ? {} : { discarded: row.discarded }),
      ...(row.task === null ? {} : { task: SessionId.parse(row.task) }),
      via,
    }
  }
  return {
    firstPrompt,
    keepFirstPrompt,
    takeFirstPrompt,
    computer: {
      agentOf,
      joinAgent,
      nameAgent,
      adoptAgent,
      joinBranch,
      isBranch,
      boardListeners,
      keepBoardListeners: records.keepBoardListeners,
      boardDeciders: records.boardDecidersOf,
      keepBoardDeciders: records.keepBoardDeciders,
      agentSessions,
      knownAgentOf,
      foundingSession,
      agentRecordsSince,
      agentsNewest,
      agentOfShort,
      queue: async (sent) => queue(sent),
      queuedAs: async (key) => queuedAs(key),
      amend: async (id, { session, via, text, type }) => void db.query('update queue set session = coalesce(?, session), via = coalesce(?, via), text = coalesce(?, text), type = coalesce(?, type) where id = ?').run(session ?? null, via === undefined ? null : JSON.stringify(via), text ?? null, type ?? null, id),
      startedBy: async (session) => records.startOf(session).by,
      keepStart: async (session, started) => records.keepStart(session, started),
      keepTask: async (task) =>
        void db
          .query(
            "insert into sessions (session, isTurnOpen, at, isKept, parent, title, openedAt, device, taskStatus, taskAt, isForeground) values (?1, 0, ?2, 0, ?3, ?4, ?2, ?5, 'running', ?2, ?6) on conflict (session) do update set isForeground = excluded.isForeground, parent = excluded.parent, title = excluded.title, openedAt = excluded.openedAt, device = excluded.device, taskStatus = excluded.taskStatus, taskAt = excluded.taskAt where sessions.parent is null",
          )
          .run(task.child, task.openedAt, task.parent, task.title, task.device ?? null, task.isForeground === true ? 1 : null),
      moveTask: async (child, decide, sentAt) =>
        db.transaction((): MovedTask | undefined => {
          const row = taskRow(child)
          if (row === null) return undefined
          const task = keptTaskOf(row)
          const move = decide(task)
          if (move === undefined) return { task, isChanged: false }
          if (move.key !== undefined && move.key === task.key) {
            if (move.wake !== undefined && task.wake !== undefined && isJoinable(task.wake)) {
              db.query('update sessions set wakeText = ? where session = ?').run(move.wake, child)
              render(task.wake)
            }
            return { task, isChanged: false }
          }
          if (move.wake === undefined) {
            const key = move.key ?? (task.key?.startsWith('waiting:') ? null : (task.key ?? null))
            db.query('update sessions set taskStatus = ?, taskAt = ?, key = ?, held = coalesce(?, held) where session = ?').run(move.status, move.status === 'running' ? task.at : sentAt, key, move.held === undefined ? null : JSON.stringify(move.held), child)
            const moved = keptTaskOf(taskRow(child) as TaskRow)
            return { task: moved, isChanged: moved.status !== task.status }
          }
          const open = db.query<{ id: number }, [string]>('select id from queue where session = ? and task is not null and deliveredAt is null and failure is null and handedAt is null order by id limit 1').get(task.parent)
          const mail = open === null ? queue({ session: task.parent, from: task.child, fromTitle: task.title, ...(move.fromAgent === undefined ? {} : { fromAgent: move.fromAgent }), type: Prompt, text: move.wake, asUser: false, sentAt, task: task.child }) : MailId.parse(open.id)
          db.query('update sessions set taskStatus = ?, taskAt = ?, key = ?, wake = ?, wakeText = ? where session = ?').run(move.status, sentAt, move.key ?? null, mail, move.wake, child)
          if (open !== null) render(mail)
          const moved = keptTaskOf(taskRow(child) as TaskRow)
          return { task: moved, isChanged: moved.status !== task.status, mail }
        })(),
      startRound: async (child, sentAt) =>
        db.transaction((): KeptTask | undefined => {
          const row = taskRow(child)
          if (row === null || !settledTasks.includes(row.status)) return undefined
          db.query("update sessions set taskStatus = 'running', taskAt = ?, round = round + 1, acknowledged = 0, key = null, wake = null, wakeText = null, held = null where session = ?").run(sentAt, child)
          return keptTaskOf(taskRow(child) as TaskRow)
        })(),
      acknowledge: async (child, reason) =>
        db.transaction(() => {
          db.query('update sessions set acknowledged = 1 where session = ? and parent is not null').run(child)
          return cancelWake(child, reason)
        })(),
      cancelWake: async (child, reason) => db.transaction(() => cancelWake(child, reason))(),
      forgetParent: async (child) => {
        records.dropParent(child)
        db.transaction(() => {
          db.query('delete from sessions where isKept = 0 and session = ?1').run(child)
          db.query(`update sessions set ${taskColumns.map((column) => `${column} = ${column === 'round' ? '1' : column === 'acknowledged' ? '0' : 'null'}`).join(', ')} where session = ?1`).run(child)
        })()
      },
      pauseTask: async (child, pausedWith) => void db.query('update sessions set taskPausedWith = ? where session = ? and parent is not null').run(pausedWith, child),
      keepSession: async (session, at) => void db.query('insert into sessions (session, isTurnOpen, at) values (?, 0, ?) on conflict (session) do update set isKept = 1, at = excluded.at, endedAt = null, endReason = null, endedBy = null, endMessage = null, exitCode = null, exitSignal = null').run(session, at),
      moveSession: async (session, change) => {
        if (change.isTurnOpen === true) takeFirstPrompt(session)
        db.transaction(() => {
          const row = db.query<SessionRow, [string]>('select * from sessions where session = ? and isKept = 1').get(session)
          if (row === null) return
          db.query('update sessions set isTurnOpen = ?, pausedWith = ?, continuations = ?, continuedAt = ? where session = ?').run(change.isTurnOpen === undefined ? row.isTurnOpen : change.isTurnOpen ? 1 : 0, change.pausedWith === undefined ? row.pausedWith : change.pausedWith, change.continuations ?? row.continuations, change.continuedAt ?? row.continuedAt, session)
        })()
      },
      endSession: async (session, end) => {
        db
          .query(
            'insert into sessions (session, isTurnOpen, at, endedAt, endReason, endedBy, endMessage, exitCode, exitSignal) values (?, 0, ?, ?, ?, ?, ?, ?, ?) on conflict (session) do update set isKept = 1, endedAt = coalesce(endedAt, excluded.endedAt), endReason = coalesce(endReason, excluded.endReason), endedBy = coalesce(endedBy, excluded.endedBy), endMessage = coalesce(endMessage, excluded.endMessage), exitCode = coalesce(exitCode, excluded.exitCode), exitSignal = coalesce(exitSignal, excluded.exitSignal)',
          )
          .run(session, end.at, end.at, end.reason, end.by ?? null, end.message ?? null, end.exitCode, end.signal)
        failFirstPrompt(session, end.message ?? `the session ended with ${end.reason} before it took this message`)
      },
      keptSessions: async (session) => (session === undefined ? db.query<SessionRow, []>('select * from sessions where isKept = 1 order by rowid').all() : db.query<SessionRow, [string]>('select * from sessions where isKept = 1 and session = ?').all(session)).map(keptSessionOf),
      keepClaim: async ({ session, task, claim, leaseMs }) =>
        void db
          .query('insert into sessions (session, isTurnOpen, at, isKept, boardTask, claim) values (?1, 0, ?2, 0, ?3, ?4) on conflict (session) do update set boardTask = excluded.boardTask, claim = excluded.claim')
          .run(session, new Date().toISOString(), task, claim === undefined ? null : JSON.stringify({ claim, leaseMs })),
      claims: async () =>
        db
          .query<{ session: string; boardTask: string; claim: string | null }, []>('select session, boardTask, claim from sessions where boardTask is not null')
          .all()
          .map((row) => {
            const kept = row.claim === null ? undefined : (JSON.parse(row.claim) as { readonly claim: BoardClaim; readonly leaseMs: number })
            return { session: SessionId.parse(row.session), task: row.boardTask, leaseMs: kept?.leaseMs ?? 0, ...(kept === undefined ? {} : { claim: kept.claim }) }
          }),
      tasks: async (scope) =>
        ('parent' in scope
          ? db.query<TaskRow, [string]>(`select ${taskSelect} from sessions where parent = ? order by openedAt`).all(scope.parent)
          : 'child' in scope
            ? db.query<TaskRow, [string]>(`select ${taskSelect} from sessions where parent is not null and session = ?`).all(scope.child)
            : 'pausedWith' in scope
              ? db.query<TaskRow, [string]>(`select ${taskSelect} from sessions where taskPausedWith = ? order by openedAt`).all(scope.pausedWith)
              : 'isOpen' in scope
              ? db.query<TaskRow, [string]>(`select ${taskSelect} from sessions where taskStatus in ('running', 'waiting') and parent = ?`).all(scope.of)
              : 'isOwed' in scope
                ? db.query<TaskRow, [string]>(`select ${taskSelect}, wakeDeliveredAt from (select sessions.rowid as owing, iif(count(queue.deliveredAt) = count(*), max(queue.deliveredAt), null) as wakeDeliveredAt from sessions join queue on queue.id = sessions.wake where parent is not null and wake is not null and taskStatus in ('answered', 'failed', 'stopped', 'ended') and parent = ? and queue.failure is null group by parent) join sessions on sessions.rowid = owing`).all(scope.of)
                : db.query<TaskRow, []>(`select ${taskSelect} from sessions where parent is not null and device is not null and taskStatus != 'ended'`).all()
        ).map(keptTaskOf),
      queued: async (session) => db.query<MailRow, [string]>("select * from queue where session = ? and deliveredAt is null and failure is null and (key is null or key not glob 'start:*') order by id").all(session).map(mailOf),
      postMails: (post: string) => db.query<{ id: number; session: string; state: string; stateAt: string | null }, [string]>('select id, session, state, stateAt from queue where post = ?').all(post).flatMap((row) => (row.stateAt === null ? [] : [{ id: row.id, session: row.session, state: row.state, at: row.stateAt }])),
      heldPosts: (session: string, since: string) => db.query<{ post: string }, [string, string]>("select distinct post from queue where session = ? and post is not null and state in ('queued', 'sent', 'held', 'starting', 'taken') and stateAt > ?").all(session, since).map((row) => row.post),
      hasMailWaiting: (session: string, since: string) => db.query<{ found: number }, [string, string]>("select 1 as found from queue where session = ? and deliveredAt is null and post is not null and state in ('queued', 'sent', 'held', 'starting') and stateAt > ? limit 1").get(session, since) !== null,
      queuedSessions: async () => db.query<{ session: string }, []>("select distinct session from queue where deliveredAt is null and failure is null and (key is null or key not glob 'start:*')").all().map((row) => SessionId.parse(row.session)),
      stated: async (id, { state, at, handedTo, tries, nextAt, alarmedAt, askedAt, heardAt, beforeMail, turnAt }) =>
        void db
          .query("update queue set history = iif(?2 is null, history, coalesce(history, '') || ?3 || ' ' || ?2 || ' ' || session || char(10)), state = coalesce(?2, state), stateAt = iif(?2 is null, stateAt, ?3), handedAt = iif(?2 = 'held', coalesce(handedAt, ?3), handedAt), handedTo = coalesce(?4, handedTo), tries = coalesce(?5, tries), nextAt = coalesce(?6, nextAt), alarmedAt = coalesce(?7, alarmedAt), askedAt = coalesce(askedAt, ?8), heardAt = coalesce(?9, heardAt), beforeMail = coalesce(?10, beforeMail), turnAt = coalesce(?11, turnAt) where id = ?1")
          .run(id, state ?? null, at ?? null, handedTo ?? null, tries ?? null, nextAt ?? null, alarmedAt ?? null, askedAt ?? null, heardAt ?? null, beforeMail === undefined ? null : JSON.stringify(beforeMail), turnAt ?? null),
      delivered: async (id, at) => void db.query("update queue set deliveredAt = ?1, state = 'taken', stateAt = ?1, history = coalesce(history, '') || ?1 || ' taken ' || session || char(10) where id = ?2").run(at, id),
      failed: async (id, failure) => void db.query("update queue set failure = ?, deliveredAt = null, state = 'failed' where id = ?").run(failure, id),
      discarded: async (id, reason, at) => void db.query("update queue set deliveredAt = ?1, discarded = ?2, state = 'taken', stateAt = ?1 where id = ?3").run(at, reason, id),
      mail: async (session, { last, id }) => db.query<MailRow, [string, number | null, number]>(`select * from (select * from queue where (session = ?1 or "from" = ?1 or sender = ?1 or json_extract(via, '$[0]') = ?1) and (?2 is null or id = ?2) order by id desc limit ?3) order by id`).all(session, id ?? null, last ?? -1).map(mailOf),
    },
    keepMarks: (session, marks) =>
      db.transaction(() => {
        const agent = agentOf(session)
        if (marks.pinned !== undefined) db.query('update agents set pinned = ? where id = ?').run(marks.pinned ? 1 : 0, agent)
        if (marks.resting !== undefined) db.query('update agents set resting = ? where id = ?').run(marks.resting ? 1 : 0, agent)
      })(),
    marksOf: (session) => {
      const row = db.query<{ pinned: number; resting: number }, [string]>('select pinned, resting from agents where id = (select agent from agent_sessions where session = ?)').get(session)
      return { pinned: row?.pinned === 1, resting: row?.resting === 1 }
    },
    agentsHeld: () => db.query<{ session: string; agent: string }, []>('select session, agent from agent_sessions').all().map((row) => [SessionId.parse(row.session), row.agent] as const),
    taskParents: () => db.query<{ session: string; parent: string }, []>('select session, parent from sessions where parent is not null and device is null').all().map((row) => [SessionId.parse(row.session), SessionId.parse(row.parent)] as const),
    keptFor: (sessions) => {
      const ids = JSON.stringify(sessions)
      const marked = db.query<{ session: string; pinned: number; resting: number }, [string]>('select agent_sessions.session, agents.pinned, agents.resting from agent_sessions join agents on agents.id = agent_sessions.agent where (agents.pinned = 1 or agents.resting = 1) and agent_sessions.session in (select value from json_each(?))').all(ids)
      return {
        started: new Map(sessions.map((session) => { const { by, parent, openedBy } = records.startOf(session); return [session, { ...(parent === undefined ? {} : { parent }), ...(by === undefined ? {} : { startedBy: by }), ...(openedBy === undefined ? {} : { openedBy }) }] })),
        marks: new Map(marked.map((row) => [SessionId.parse(row.session), { pinned: row.pinned === 1, resting: row.resting === 1 }])),
      }
    },
    forgetTasks: (session) =>
      db.transaction(() => {
        db.query('delete from sessions where isKept = 0 and (parent = ?1 or session = ?1)').run(session)
        db.query(`update sessions set ${taskColumns.map((column) => `${column} = ${column === 'round' ? '1' : column === 'acknowledged' ? '0' : 'null'}`).join(', ')} where parent = ?1 or session = ?1`).run(session)
      })(),
    forgetSession: (session) =>
      db.transaction(() => {
        db.query('delete from sessions where session = ? and parent is null').run(session)
        db.query('delete from repositories where session = ?').run(session)
        db.query('delete from defined_agents where session = ?').run(session)
      })(),
    register: (registered) => {
      const place = [registered.mod, registered.kind, registered.project?.path ?? ''] as const
      const items = JSON.stringify(registered.items)
      const kept = db.query<{ items: string }, [string, string, string]>('select items from registered where mod = ? and kind = ? and project = ?').get(...place)?.items ?? '[]'
      if (kept === items) return false
      if (registered.items.length === 0) db.query('delete from registered where mod = ? and kind = ? and project = ?').run(...place)
      else db.query('insert into registered (mod, kind, project, items) values (?1, ?2, ?3, ?4) on conflict (mod, kind, project) do update set items = ?4').run(...place, items)
      parsedRegistered = undefined
      return true
    },
    // This function is the only writer of the table, so the parsed list stays until `register` changes a row.
    registered: () => (parsedRegistered ??= db.query<{ mod: string; kind: string; project: string; items: string }, []>('select mod, kind, project, items from registered order by mod, kind, project').all().map(({ project, items, ...row }) => ({ ...row, project: project === '' ? null : { path: project }, items: JSON.parse(items) }) as Registered)),
    defineAgent: (session, agent) => void db.query('insert into defined_agents (session, agent) values (?1, ?2) on conflict (session) do update set agent = ?2').run(session, JSON.stringify(agent)),
    definedAgent: (session) => {
      const row = db.query<{ agent: string }, [string]>('select agent from defined_agents where session = ?').get(session)
      return row === null ? undefined : (JSON.parse(row.agent) as AgentDefinition)
    },
    keepRepository: (session, found) => void db.query('insert into repositories (session, repository, repository_url, root) values (?, ?, ?, ?) on conflict (session) do update set repository = excluded.repository, repository_url = excluded.repository_url, root = excluded.root').run(session, found.repository, found.repositoryUrl, found.root ?? null),
    forgetRepository: (session) => void db.query('delete from repositories where session = ?').run(session),
    repositories: () => db.query<{ session: string; repository: string; repositoryUrl: string; root: string | null }, []>('select session, repository, repository_url as repositoryUrl, root from repositories').all().map(({ root, ...kept }) => ({ ...kept, ...(root === null ? {} : { root }) })),
    contextOfMail(id) {
      const row = db.query<{ context: string | null; text: string }, [number]>('select context, text from queue where id = ?').get(id)
      if (row === null) return undefined
      return row.context === null ? contextOf(row.text) : (JSON.parse(row.context) as MailContext)
    },
    handedMails: (session) =>
      db
        .query<{ at: string; text: string; from: string; context: string | null }, [string]>('select handedAt as at, text, "from", context from queue where session = ? and "from" is not null and handedAt is not null order by handedAt')
        .all(session)
        .map(({ context, ...mail }) => ({ ...mail, tasks: (context === null ? contextOf(mail.text) : (JSON.parse(context) as MailContext)).tasks })),
    startOf(session) {
      const row = db.query<{ openedAt: string | null }, [string]>('select openedAt from sessions where session = ?').get(session)
      const { by: startedBy, parent, task, openedBy } = records.startOf(SessionId.parse(session))
      return Object.fromEntries(Object.entries({ task, startedBy, parent, openedBy, ...row }).filter(([, value]) => value !== null && value !== undefined))
    },
    close: () => db.close(),
  }
}

function runsUnreached(session: string, action: string): Error {
  return new Error(`Session ${session} runs, but no cmod plugin in it reaches cmod serve, so it takes no ${action}, and cmod starts no copy of it. Run /reload-plugins in it.`)
}

type Shown = Omit<Running, 'status'> & Partial<Pick<Running, 'status'>>

function recordedSession(entry: Shown): SessionData {
  return { id: entry.session, title: entry.title ?? '', project: entry.cwd, cwd: entry.cwd, model: '', ...metadataOf({}), harness: entry.native.harness, startedAt: entry.startedAt, lastAt: entry.startedAt, isRunning: true }
}

function wireOf(session: IndexedSession | SessionData): SessionData {
  return Object.fromEntries(Object.entries(session).filter(([key]) => key !== 'transcriptPath' && key !== 'settings' && key !== 'chosen')) as unknown as SessionData
}

function metadataScopeOf(given: unknown): Metadata | undefined {
  if (given === undefined) return undefined
  if (!isObject(given)) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.sessions takes metadata as { <name>: <json> }.`)
  return given as Metadata
}

function recordedStatus(entry: Running): Pick<SessionData, 'waitingFor'> & { readonly status: Running['status'] } {
  return { status: entry.status, ...(entry.waitingFor === undefined ? {} : { waitingFor: entry.waitingFor }) }
}

export type AppServer = ServeApps & { stop(): Promise<void> }

const appsPath = '/ui'

const unreadMessage = 1003

export function newServeToken(): string {
  return randomBytes(32).toString('base64url')
}

const bearer = /^Bearer (\S+)$/

export function serveApps(routes: RpcRoutes, token: string, report: (doing: string, error: unknown) => void): AppServer {
  const isToken = (given: string | null | undefined) => typeof given === 'string' && given.length === token.length && timingSafeEqual(Buffer.from(given), Buffer.from(token))
  const server = Bun.serve<{ connection?: RpcConnection }>({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request, server) {
      const url = new URL(request.url)
      const isRpc = url.pathname === rpcPath || url.pathname.startsWith(`${rpcPath}/`)
      if (url.pathname !== appsPath && !isRpc) return Response.json({ error: `cmod serve has no ${url.pathname}. Apps connect to ${appsPath}, and a client posts JSON-RPC to ${rpcPath}.` }, { status: 404 })
      if (!isToken(url.searchParams.get('token') ?? bearer.exec(request.headers.get('authorization') ?? '')?.[1])) return Response.json({ error: 'cmod serve takes the token cmod serve status prints, as Authorization: Bearer <token>.' }, { status: 401 })
      if (isRpc) return answered(routes, request) ?? Response.json({ error: `cmod serve has no ${request.method} ${url.pathname}.` }, { status: 404 })
      return server.upgrade(request, { data: {} }) ? undefined : Response.json({ error: `${appsPath} takes a WebSocket.` }, { status: 426 })
    },
    websocket: {
      open(socket) {
        socket.data.connection = routes.channel((message) => void socket.send(JSON.stringify(message)))
      },
      message(socket, data) {
        let message: unknown
        try {
          message = JSON.parse(String(data))
        } catch (error) {
          report('closed an app that sent a message that is not JSON', error)
          return socket.close(unreadMessage, 'cmod serve reads JSON-RPC messages only.')
        }
        socket.data.connection?.receive(message)
      },
      close(socket) {
        socket.data.connection?.close(new Error('the app closed its connection'))
      },
    },
  })
  return { url: `ws://127.0.0.1:${server.port}${appsPath}`, token, stop: () => server.stop(true) }
}

export function answered(routes: RpcRoutes, request: Request): Promise<Response> | undefined {
  const answer = routes.route({ method: request.method, path: `${new URL(request.url).pathname}${new URL(request.url).search}`, headers: Object.fromEntries(request.headers), signal: request.signal, text: () => request.text() })
  return answer?.then(({ status, json, body }) => (body !== undefined ? new Response(body, { status, headers: { 'content-type': 'application/json' } }) : json === undefined ? new Response(null, { status }) : Response.json(json, { status })))
}

export function answeredOlderPlugin(request: Request): Promise<Response> | undefined {
  const matched = olderPluginPath.exec(new URL(request.url).pathname)
  if (matched === null) return undefined
  const isPoll = matched[1] !== undefined
  if (request.method !== (isPoll ? 'GET' : 'POST')) return undefined
  if (!isPoll) return Promise.resolve(Response.json({}))
  return new Promise((resolve) => {
    const answer = () => {
      clearTimeout(timer)
      resolve(Response.json({ views: [], actions: [] }))
    }
    const timer = setTimeout(answer, olderPluginPollMs)
    request.signal.addEventListener('abort', answer, { once: true })
  })
}

function recordScopeOf(given: unknown): RecordScope {
  if (!isObject(given)) return {}
  const { session, task, turn, context, isAgent } = given
  return {
    ...(session === undefined ? {} : { session: SessionId.parse(session) }),
    ...(task === undefined ? {} : { task: SubagentId.parse(task) }),
    ...(turn === undefined ? {} : { turn: MessageId.parse(turn) }),
    ...(typeof context === 'number' ? { context } : {}),
    ...(isAgent === true ? { isAgent } : {}),
  }
}

function emptyPart(part: string): unknown {
  if (part === 'goal') return { text: '' }
  if (part === 'usage') return { model: '', contextWindow: {} }
  if (part === 'state') return undefined
  return []
}

