import { workLine } from '../worklog.js'
import { samplingProfilerStackTraces, startSamplingProfiler } from 'bun:jsc'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readdir, rename, rm, rmdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { listenMethod, storeInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { claudeCodeHarness, countedLog, isObject, dataFolder, isLogMidWrite, logEntriesOf, logFolder, parseLog, parsePreferences, parseServeApps, parseTailnetRecord, preferencesPath, serveAppsPath, serveSocketPath, storeFolder, tailnetPath, type LogLevel, type ServeApps } from '@cmodjs/core/src/records.js'
import { fakeHarness } from '../harness/fake.js'
import { longestPollMs, rpcPath } from '@cmodjs/core/src/runtime/rpc.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { listenersSocket, otlpSocket, passConnections, socketsPassedTo } from '../activation.js'
import { ifMissing, readJson, readText, writeAtomically } from '../files.js'
import { labelRunners, removeHerdrMod } from '../herdr.js'
import { openIndex } from '../history.js'
import { cmodArgv, whenParentEnds } from '../process.js'
import { answered, answeredOlderPlugin, newServeToken, readHere, serveApps, serveSessions } from '../serve.js'
import { rewriteServices } from '../service.js'
import { replacingCmod, markStoreChanged, readSecret, storeSecret, takeLock } from '../store.js'
import { readTailnet, serveOnTailnet, stopServing } from '../tailnet.js'

const apiProgram = 'api'

const apiTailnetPort = 8443

const heldRequestSeconds = longestPollMs / 1000 + 15

export const summary = "Serve this computer's sessions to every session and script."

export const help = `Usage: cmod serve
       cmod serve status [--json]
       cmod serve profile <minutes>

${summary}

cmod serve is the one server of this computer's Claude Code sessions. The cmod
plugin runs it as a service of the computer, com.claudemodmanager.cmod.cmod, of
launchd's Interactive class on macOS, because every session waits on it. It
listens on serve.sock in the cmod store, which only you can open, and prints
unix:<socket> once it listens. It exits 0 once it finds a newer cmod in the
cmod store, at its start and each time cmod/Store tells that the plugins
changed, so its service starts the newer one.

On that socket it serves the cmod/Sessions interface: the reads cmod sessions
answers, from the conversation index it keeps open, the actions on a session,
and a Change event for each session that starts or stops running, is visited,
or changes its tasks, goal, or status. It keeps the conversation index current
by following every transcript, within 5 s of a change, and tells an indexed
Change for each session the index read again, to a listener that names it. It lists each running session's status
from Claude Code's record of it and from what the session's cmod plugin hears:
whether a turn runs, what a dialog waits on, how full its context is, and how
its last turn ended. Each session's cmod plugin holds one connection
to it and names the session it holds, so a call on a session, such as a
message, reaches the session that runs it. A message to a session that has
ended resumes it in the background. It keeps when each
session was last opened in visited.json in the cmod store.

It also holds every interface a program on this computer provides through
connect() from @cmodjs/core/rpc.js, and carries each call and listener from a
session or script to the connection that provides it. A program's providers
end with its connection. A program from a 7.0.0 core, which names its
interfaces as provides in its instance file, it reaches at that file's address.
It connects to the cmod serve of each device a cmod/Devices provider names, at
the address the provider gives, or over the messages the provider carries with
its send and Message, lists that device's providers, and carries
each call and listener on one of them there. It offers another device only
this computer's providers, and starts a background task whose device names
this computer. At its start it
deletes each file of the cmod plugin's before folder, where a cmod plugin from
before 7.0.0 kept its session's before listeners, whose session no longer runs,
and moves the replies marked read before 7.0.0, web-read.json, to visited.json.

An app that is no session, such as cmod-herdr-ui, reaches the same calls
over a WebSocket on 127.0.0.1 at /ui, or posts one JSON-RPC 2.0 request or a
batch to /rpc there and reads the answers in the response. Its address and the
token are in serve.json in the cmod store, which only you can read, and a
request without the token, as Authorization: Bearer <token> or ?token=<token>,
is refused. cmod makes the token once and keeps it among cmod's secrets.

While "Let agents on your tailnet reach your sessions" and "Open web apps from
your other devices, through Tailscale" are on in Settings, under cmod,
Preferences, Tailscale serves the same /rpc and /ui at
https://<computer>.<tailnet>.ts.net:8443/, with the same token, so an agent
on another device lists, reads, messages, and starts this computer's sessions
with the methods cmod/Sessions names, such as:

  curl -H "Authorization: Bearer $TOKEN" -d '{"jsonrpc":"2.0","id":1,
    "method":"cmod/Sessions.sessions","params":[{"running":true}]}' \\
    https://<computer>.<tailnet>.ts.net:8443/rpc

cmod serve status prints each address cmod serve answers at, and the token.

cmod serve profile <minutes> sets profileServeUntil in preferences.json in the
cmod store to that many minutes from now and tells cmod/Store. The running cmod
serve then samples its own CPU until that time and writes the samples to
profiles/serve-<start>.txt in the cmod store, so its service unit stays as it
is. A cmod serve that exits before that time writes no profile.

At its start it also deletes the Herdr mod an older cmod placed in mods/cmod
of Herdr's home, each file herdr.json in the cmod store records that still
holds what cmod wrote, as cmod-herdr-ui draws every session in Herdr.`

export async function run(argv: string[]): Promise<number> {
  if (argv[0] === 'status') return printStatus(argv.slice(1))
  if (argv[0] === 'profile') return profileServe(argv.slice(1))
  if (argv.length > 0) throw new Error(`cmod serve takes no arguments but status and profile.\n\n${help}`)
  return serve()
}

async function profileServe(argv: readonly string[]): Promise<number> {
  const minutes = Number(argv[0])
  if (argv.length !== 1 || !Number.isFinite(minutes) || minutes <= 0) throw new Error(`cmod serve profile takes the minutes to profile for, such as 10, not ${argv.join(' ')}.`)
  const path = preferencesPath(storeFolder(process.env))
  const saved = await readJson(path)
  parsePreferences(saved, path)
  const until = new Date(Date.now() + minutes * 60_000).toISOString()
  await writeAtomically(path, `${JSON.stringify({ ...(isObject(saved) ? saved : {}), profileServeUntil: until }, null, 2)}\n`)
  await markStoreChanged('preferences')
  process.stdout.write(`cmod serve profiles until ${until} and writes profiles/serve-<start>.txt in the cmod store.\n`)
  return 0
}

const tokenKey = 'serveToken'

async function serveToken(): Promise<string> {
  const kept = await readSecret('cmod', tokenKey)
  if (kept !== undefined) return kept
  const made = newServeToken()
  await storeSecret('cmod', tokenKey, made)
  return made
}

async function printStatus(argv: readonly string[]): Promise<number> {
  const isJson = argv.includes('--json')
  const unknown = argv.filter((each) => each !== '--json')
  if (unknown.length > 0) throw new Error(`cmod serve status takes only --json, not ${unknown.join(' ')}.`)
  const store = storeFolder(process.env)
  const path = serveAppsPath(store)
  const apps = parseServeApps(await readJson(path), path)
  if (apps === undefined) throw new Error(`cmod serve is not running: ${path} does not exist. A Claude Code session with the cmod plugin starts it.`)
  const socket = `unix:${serveSocketPath(store)}`
  const tailnet = parseTailnetRecord(await readJson(tailnetPath(store, 'cmod', apiProgram)), tailnetPath(store, 'cmod', apiProgram))
  const api = apps.api === undefined ? undefined : `${apps.api.replace(/\/+$/, '')}${rpcPath}`
  if (isJson) {
    process.stdout.write(`${JSON.stringify({ socket, apps: apps.url, ...(api === undefined ? {} : { api }), token: apps.token }, null, 2)}\n`)
    return 0
  }
  const lines = [
    `sessions and scripts here  ${socket}`,
    `apps here                  ${apps.url}`,
    `agents on your tailnet     ${api ?? `off: ${tailnet?.reason ?? 'Off in Settings, under cmod, Preferences.'}`}`,
    `token                      ${apps.token}`,
  ]
  process.stdout.write(`${lines.join('\n')}\n`)
  return 0
}

function serveLog(store: string): (doing: string, error: unknown, level?: LogLevel) => void {
  const path = join(logFolder(store), 'cmod-serve.json')
  let writing = Promise.resolve()
  return (doing, error, level = 'error') => {
    process.stderr.write(`cmod serve: ${doing}: ${messageOf(error)}\n`)
    const entry = { mod: 'cmod', id: `serve:${doing}:${messageOf(error)}`, level, message: `cmod serve ${doing}`, details: messageOf(error), at: new Date().toISOString() }
    writing = writing
      .then(async () => writeAtomically(path, `${JSON.stringify(countedLog(logEntriesOf(await readText(path)), entry), null, 2)}\n`))
      .catch((failed: unknown) => void process.stderr.write(`cmod serve: wrote no Log entry to ${path}: ${messageOf(failed)}\n`))
  }
}

const keptCallers = 15

function byMethod(callers: readonly { readonly key: string; readonly count: number }[]): string {
  const methods = new Map<string, { count: number; callers: number }>()
  for (const { key, count } of callers) {
    const method = /(\S+)(?: \([^)]*\))?$/.exec(key)?.[1] ?? key
    const held = methods.get(method) ?? { count: 0, callers: 0 }
    methods.set(method, { count: held.count + count, callers: held.callers + 1 })
  }
  return [...methods].toSorted(([, first], [, second]) => second.count - first.count).map(([method, { count, callers: from }]) => `${method} ${count}× from ${from}`).join(', ')
}

export async function serve(): Promise<number> {
  const harnesses = harnessesOf(process.env['CMOD_HARNESSES'])
  const store = storeFolder(process.env)
  const socket = serveSocketPath(store)
  const report = serveLog(store)
  const passedSockets = socketsPassedTo(process.ppid)
  const listeners = passedSockets.find(({ name }) => name === listenersSocket)?.fd
  const isInherited = listeners !== undefined
  const lock = join(store, 'serve.lock')
  await using held = await takeLock(lock, AbortSignal.abort())
  if (held === undefined) {
    process.stderr.write(`cmod serve: process ${(await readdir(lock).catch(ifMissing([]))).join(', ')} already serves ${store}, and one cmod serve serves every session of this computer.\n`)
    return 1
  }
  process.env['CMOD_SERVE'] = `${process.pid}:${store}`
  await keepReadMarks(store)
  await setAsideUnreadableLogs(store, report)
  await removeHerdrMod().catch((error: unknown) => report('removed no Herdr mod', error))
  void labelRunners().catch((error: unknown) => report('labeled no runner terminal', error))
  void rewriteServices().catch((error: unknown) => report('did not write its services again', error))
  const index = openIndex()
  const sessions = serveSessions({ device: await readHere(report), index, adapters: (harnesses ?? []).filter((name) => name === fakeHarness).map((name) => ({ program: `harness-${name}`, argv: [...cmodArgv(), 'harness', name] })), harnesses, report, otlpFd: passedSockets.find(({ name }) => name === otlpSocket)?.fd })
  const loop = { lateMs: 0, at: performance.now() }
  const loopTick = setInterval(() => {
    const at = performance.now()
    loop.lateMs = Math.max(loop.lateMs, at - loop.at - loopTickMs)
    loop.at = at
  }, loopTickMs)
  const workLog = setInterval(() => {
    process.stderr.write(workLine(new Date(), `event loop in the last ${workLogMs / 1000} s: ticks came up to ${Math.round(loop.lateMs)} ms late`))
    loop.lateMs = 0
    const built = sessions.changeWork()
    const work = [...index.work(), ...(built.calls === 0 ? [] : [{ method: 'changeData', calls: built.calls, ms: built.ms, runMs: built.ms }]), ...(built.status.calls === 0 ? [] : [{ method: `statusChange (longest wait ${Math.round(built.status.maxWaitMs)} ms, longest from the cmod plugin's send to the handler ${Math.round(built.status.maxTransitMs)} ms, of which the plugin's batch waited behind another post ${Math.round(built.status.maxPluginQueueMs)} ms, its timer hop took ${Math.round(built.status.maxPluginHopMs)} ms, and Claude Code's fetch took ${Math.round(built.status.maxPluginFetchMs)} ms, longest in the handler ${Math.round(built.status.maxHandleMs)} ms, in the queue ${Math.round(built.status.maxQueueMs)} ms, building ${Math.round(built.status.maxBuildMs)} ms)`, calls: built.status.calls, ms: built.status.waitMs, runMs: built.status.buildMs }])]
    if (work.length > 0) process.stderr.write(workLine(new Date(), `index work in the last ${workLogMs / 1000} s: ${work.map(({ method, calls, ms, runMs, toWorkerMs, backMs, peak, by }) => `${method} ${calls}× ${Math.round(ms)} ms, ${Math.round(runMs)} ms running${toWorkerMs === undefined ? '' : ` (${Math.round(toWorkerMs)} ms to the worker's start, ${Math.round(backMs ?? 0)} ms back to this thread${peak === undefined ? '' : `, at most ${peak} at once`})`}${by === undefined ? '' : `, asked by ${Object.entries(by).toSorted(([, first], [, second]) => second - first).map(([name, count]) => `${name} ${count}`).join(' ')}`}`).join(', ')}`))
    const files = sessions.filesWork()
    if (files.looks > 0) process.stderr.write(workLine(new Date(), `files watch in the last ${workLogMs / 1000} s: ${files.looks} looks, ${files.lists} of them listed every root, ${files.files} files each look`))
    const callers = sessions.callWork()
    if (callers.length > 0) process.stderr.write(workLine(new Date(), `calls in the last ${workLogMs / 1000} s: ${callers.slice(0, keptCallers).map(({ key, count }) => `${key} ${count}×`).join(', ')}; by method: ${byMethod(callers)}`))
    const timed = sessions.methodWork()
    if (timed.length > 0) process.stderr.write(workLine(new Date(), `answer times in the last ${workLogMs / 1000} s: ${timed.slice(0, keptCallers).map(({ method, count, ms, maxMs }) => `${method} ${count}× ${Math.round(ms)} ms, longest ${Math.round(maxMs)} ms`).join(', ')}`))
    const carried = sessions.carryWork()
    if (carried.length > 0) process.stderr.write(workLine(new Date(), `messages to other devices in the last ${workLogMs / 1000} s: ${carried.reduce((sum, { count }) => sum + count, 0)}, ${carried.slice(0, keptCallers).map(({ key, count }) => `${key} ${count}×`).join(', ')}`))
  }, workLogMs)
  await mkdir(dirname(socket), { recursive: true })
  const bound = `${socket}.${process.pid}`
  await rm(bound, { force: true })
  const ending = new AbortController()
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.once(signal, () => ending.abort(`it got ${signal}`))
  const stopParentCheck = whenParentEnds(() => ending.abort('the process that started it ended'))
  const server = Bun.serve({
    unix: bound,
    async fetch(request) {
      const answer = await (answered(sessions.routes, request) ?? answeredOlderPlugin(request) ?? Response.json({ error: `cmod serve has no ${request.method} ${new URL(request.url).pathname}.` }, { status: 404 }))
      if (ending.signal.aborted) answer.headers.set('connection', 'close')
      return answer
    },
    ...({ idleTimeout: heldRequestSeconds } as object),
  })
  await chmod(bound, 0o600)
  if (!isInherited) await rename(bound, socket)
  const ownSocket = isInherited ? undefined : (await stat(socket)).ino
  const passing = listeners === undefined ? undefined : passConnections(listeners, bound)
  sessions.startAdapters()
  const apps = serveApps(sessions.routes, await serveToken(), report)
  let api: string | undefined
  const served = { isApiOn: false }
  const writeApps = () => writeAtomically(serveAppsPath(store), `${JSON.stringify({ url: apps.url, token: apps.token, ...(api === undefined ? {} : { api }) } satisfies ServeApps, null, 2)}\n`, { mode: 0o600 })
  await writeApps()
  let step = 'answered the calls it took'
  const profile: { startedAt: string | undefined; timer?: Timer } = { startedAt: undefined }
  const writeProfile = async (startedAt: string) => {
    const path = join(store, 'profiles', `serve-${startedAt.replaceAll(':', '-')}.txt`)
    await writeAtomically(path, JSON.stringify(samplingProfilerStackTraces()))
    process.stderr.write(`cmod serve: wrote a CPU profile to ${path}\n`)
    ending.abort('it wrote its CPU profile, and the sampler it started cannot stop')
  }
  const keepProfile = (until: string | undefined) => {
    const untilMs = until === undefined ? 0 : Date.parse(until)
    if (untilMs <= Date.now()) return
    if (profile.startedAt === undefined) {
      profile.startedAt = new Date().toISOString()
      startSamplingProfiler()
    }
    const startedAt = profile.startedAt
    clearTimeout(profile.timer)
    profile.timer = setTimeout(() => {
      profile.startedAt = undefined
      writeProfile(startedAt).catch((error: unknown) => report('wrote no CPU profile', error))
    }, untilMs - Date.now())
  }
  let checking = Promise.resolve()
  const check = () =>
    void (checking = checking.then(async () => {
      if (ending.signal.aborted) return
      const replacement = await replacingCmod()
      if (replacement !== undefined) return ending.abort(replacement)
      const preferences = parsePreferences(await readJson(preferencesPath(store)), preferencesPath(store))
      keepProfile(preferences.profileServeUntil)
      const isApiWanted = preferences.servesApi && preferences.servesTailnet
      if (isApiWanted && !served.isApiOn) {
        api = await serveOnTailnet(await readTailnet().catch((error: unknown) => ({ reason: messageOf(error) })), 'cmod', apiProgram, `127.0.0.1:${new URL(apps.url).port}`, apiTailnetPort)
        served.isApiOn = true
        await writeApps()
        await sessions.modsChanged()
        if (api !== undefined) process.stderr.write(`cmod serve: serves its API to your tailnet at ${api}\n`)
      }
      if (!isApiWanted && served.isApiOn) {
        served.isApiOn = false
        api = undefined
        await stopServing('cmod', apiProgram)
        await writeApps()
        await sessions.modsChanged()
        process.stderr.write('cmod serve: took its API off your tailnet, because it is off in Settings\n')
      }
    }).catch((error: unknown) => report('kept its API as it was', error)))
  const heard = (_method: string, params: unknown) => {
    check()
    if (isObject(params) && isObject(params['payload']) && params['payload']['part'] === 'plugins') sessions.pluginsChanged()
  }
  const own = { request: () => Promise.reject(new Error('cmod serve hears its own cmod/Store and answers no request.')), notify: heard }
  await sessions.interfaces.handler(own)(listenMethod, { id: 'serve', interface: storeInterface, event: 'Change', kind: 'on', matcher: { part: ['preferences', 'plugins'] } }, ending.signal)
  check()
  await waitForHarnesses(sessions.harnessesStarted, report)
  await forgetEndedBefores(store, new Set<string>(sessions.running().map((each) => each.session)))
  process.stdout.write(`unix:${socket}\n`)
  try {
    if (!ending.signal.aborted) await new Promise<void>((resolve) => ending.signal.addEventListener('abort', () => resolve(), { once: true }))
    await Promise.race([checking, Bun.sleep(closingMs)])
    process.stderr.write(`cmod serve: ${new Date().toISOString()} exits, because ${String(ending.signal.reason)}\n`)
  } finally {
    setTimeout(() => {
      process.stderr.write(`cmod serve: ${new Date().toISOString()} ends, because ${closingMs / 1000} s after it said it exits it had not ${step}\n`)
      process.exit()
    }, closingMs)
    await sessions.routes.drain()
    const taken = passing?.stop(false)
    sessions.stopPrograms()
    step = "stopped the Board's schedules"
    await sessions.closeBoard().catch((error: unknown) => report('stopped the Board\'s schedules', error))
    stopParentCheck()
    clearTimeout(profile.timer)
    clearInterval(workLog)
    clearInterval(loopTick)
    sessions.interfaces.closed(own)
    step = 'taken its API off your tailnet'
    if (served.isApiOn) await stopServing('cmod', apiProgram).catch((error: unknown) => report('kept its API on your tailnet', error))
    step = 'closed its mail and records'
    sessions.close()
    step = 'answered the connections it took'
    await taken
    step = 'stopped its server'
    await server.stop()
    await passing?.finished()
    step = 'stopped its apps server'
    await apps.stop()
    step = 'removed its socket and serve.json'
    if (isInherited) await rm(bound, { force: true })
    else if ((await stat(socket).catch(ifMissing(undefined)))?.ino === ownSocket) await rm(socket, { force: true })
    if (parseServeApps(await readJson(serveAppsPath(store)), serveAppsPath(store))?.url === apps.url) await rm(serveAppsPath(store), { force: true })
    step = 'closed its history index'
    await index.close()
  }
  process.exit(0)
}

const closingMs = 5000

const workLogMs = 60_000

const loopTickMs = 100

const harnessWaitMs = 15_000

function harnessesOf(listed: string | undefined): string[] | undefined {
  if (listed === undefined) return undefined
  const names = listed.split(',').map((name) => name.trim())
  if (names.some((name) => name === '') || new Set(names).size !== names.length) throw new Error(`CMOD_HARNESSES is a comma-separated list of distinct harness names, such as ${claudeCodeHarness}, not "${listed}".`)
  return names
}

async function waitForHarnesses(started: Promise<void>, report: (doing: string, error: unknown) => void): Promise<void> {
  let timer: Timer | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), harnessWaitMs)
  })
  if ((await Promise.race([started, late])) === 'late') report('starts sessions only once each harness adapter provides cmod/Harness', new Error(`they did not within ${harnessWaitMs / 1000} seconds`))
  clearTimeout(timer)
}

async function forgetEndedBefores(store: string, running: ReadonlySet<string>): Promise<void> {
  const folder = join(dataFolder(store, 'cmod'), 'before')
  const files = await readdir(folder).catch(ifMissing([]))
  for (const name of files) if (!running.has(name.replace(/\.json$/, ''))) await rm(join(folder, name), { force: true })
  if (files.length > 0) await rmdir(folder).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY') throw error
  })
}

async function setAsideUnreadableLogs(store: string, report: (doing: string, error: unknown, level?: LogLevel) => void): Promise<void> {
  const folder = logFolder(store)
  for (const name of await readdir(folder).catch(ifMissing([]))) {
    if (!name.endsWith('.json')) continue
    const path = join(folder, name)
    try {
      parseLog(JSON.parse((await readText(path)) ?? '[]'), path)
    } catch (error) {
      const changed = await stat(path).catch(ifMissing(undefined))
      if (changed === undefined || isLogMidWrite(changed.mtimeMs, Date.now())) continue
      await rename(path, `${path}~`).catch(ifMissing(undefined))
      report(`set aside the unreadable Log file ${name} as ${name}~`, error, 'warning')
    }
  }
}

async function keepReadMarks(store: string): Promise<void> {
  const marks = join(store, 'web-read.json')
  if (existsSync(join(store, 'visited.json'))) await rm(marks, { force: true })
  else await rename(marks, join(store, 'visited.json')).catch(ifMissing(undefined))
}
