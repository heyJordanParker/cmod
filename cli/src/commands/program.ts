import { spawn as spawnDetached } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, open, readdir, rm, utimes } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as after } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { countedLog, developmentProgramPath, instancePath, interfaceName, logEntriesOf, logFolder, processTypes, serveSocketPath, serviceLogPath, storeFolder, type LogEntry, type ProcessType, type ProgramInstance } from '@cmodjs/core/src/records.js'
import { connectServe, hearServe, tellServe } from '@cmodjs/core/src/runtime/bun.js'
import { listeningOf, methodName, programsInterface, providerActs, storeInterface, type ProgramsChange } from '@cmodjs/core/src/runtime/interfaces.js'
import { isConnectionGone, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { listenersSocket, namesSocket, otlpSocket, passingSockets, takeSockets, type HeldSocket, type SocketAddress } from '../activation.js'
import { ifMissing, readJson, readText, tilde, writeAtomically } from '../files.js'
import { observe, type Observer } from '../observer.js'
import { capture, readLines, spawn, whenParentEnds } from '../process.js'
import { folderEnvironment, killMs, programsFolder, stopCopy } from '../program.js'
import { holdsPort, removeService, serviceNames, startService } from '../service.js'
import { modLock, replacingCmod, startTime, takeLock } from '../store.js'
import { telemetryPort } from '../telemetry.js'
import { hasTailnetChanged, readTailnet, serveOnTailnet, stopServing, tailnetEnvironment } from '../tailnet.js'

export const summary = "Run one copy of a mod's program for every session."

export const help = `Usage: cmod program <mod> [--web-app --port <tailnet port> [--target-port <port>]] [--development <session>] [--start-timeout <seconds>] [--no-wait | --service [--env <name>]... [--process-type <type>] [--socket <path>] | --remove-service [--reason <text>]] -- <command…>

${summary}

Each session runs it for a program job with singleInstance. The first one
holds instances/<mod>/<program>.json.lock in the cmod store, runs the command
without CLAUDE_CODE_SESSION_ID, because the copy serves every session, writes the command's first line on standard output, its address, to
instances/<mod>/<program>.json with the copy's pid and start time, and prints
it. It tells cmod serve through cmod/Programs each time it writes or deletes
that file. For a command that prints nothing and only provides interfaces, it writes
the pid and start time there once cmod serve says the copy provided one, and
prints provided. The command gets CMOD_MOD, the
mod's name, and CMOD_PROGRAM, the program's, which connect() from
@cmodjs/core/rpc.js reads to provide interfaces, CMOD_SERVICE=1 when the
holder is the program's service, which lets connect().views add computer views, and CMOD_DATA and CMOD_CACHE,
the mod's data and cache folders, as an install step gets them. It touches its file in the lock
every 5 seconds, so a session can tell a live holder from a killed one. Every
other one prints the address in that file, then each new one it reads when
that file changes, and takes over once the holder exits. With --no-wait, another one touches the holder's file,
prints held, and exits 0, and the session follows the instance file itself.
A --no-wait run of a program with a service record does so with no holder too,
because the service's own holder takes the lock back.
The holder stops the command on SIGTERM, SIGINT, or SIGHUP, and when its parent
process exits, and exits with the command's exit code when the command exits on
its own. The cmod command that replaces the command's file in the store's
programs folder, as cmod setup does for a new version, cmod link and cmod watch
for a linked checkout's changed build, and cmod download, sends the copy the
instance file names SIGTERM, then SIGKILL after 5 seconds, whatever cmod
program holds it, and the holder exits with the copy. The next cmod program
starts the new file. Every session runs one once the instance file is gone, and
a service's manager runs one at once. A copy an earlier holder left running gets
SIGTERM, then SIGKILL after 5 seconds, before the new holder starts its own.

With --development <session>, which a program job passes in a session whose development/<session>.json lists
its mod's folder, it holds instances/<mod>/<program>@<session>.json.lock instead, runs
development/<session>/programs/<program> in the cmod store in place of the programs folder's copy, and gives
the command CMOD_SESSION, which connect() sends so only that session reaches it. Nothing is installed
and no service is written.

With --service, which a session passes for a program job with isService, it
makes the holder a service of the computer, com.claudemodmanager.<mod>.<program>,
with @<the first 8 hex digits of the store folder's sha256> after it for a store
outside the account's home in the user database:
a launchd agent in ~/Library/LaunchAgents on macOS, and a systemd user service
in ~/.config/systemd/user on Linux. The service runs cmod program <mod> --
<command…> at login and again whenever it exits, with HOME, XDG_DATA_HOME,
XDG_CACHE_HOME, XDG_CONFIG_HOME, CLAUDE_CONFIG_DIR, and HERDR_APP_HOME as the
session has them, so the program gets the session's CMOD_DATA and CMOD_CACHE,
a PATH of the store's programs folder and the system
folders, CLAUDE_CODE_EXECPATH naming this session's Claude Code by the path
its updates keep, such as ~/.local/bin/claude, and each --env variable, and
cmod records it in services/<mod>/<program>.json. On macOS the service writes
its standard error to services/<mod>/<program>.log, which each holder cuts to
the last whole lines of its last 512 KiB once it passes 1 MiB, and Linux keeps
it in the journal. Holding the mod's lock in the cmod store only while it
writes and loads, it writes the service when it is new or changed, loads it when it
is not loaded, prints held, and exits 0, so every session applies the same service
and none removes one that starts slowly. The session then follows the instance
file. The service's own holder judges the program: a run that exits before it
printed its address or provided an interface, or within 10 seconds of its start,
with a code other than 0, is a failed start, which it records in
instances/<mod>/<program>.starts, and any other run clears. After a failed start
the holder exits only once 10 seconds have passed since that start, so a program
that fails at each start starts once in 10 seconds, and any other one runs again
at once. At the 5th failed start in a row, the holder writes a
failure to the Log and removes the service as cmod remove does, keeping the log,
and cmod list shows it stopped with the reason until a session applies it
again. When the computer does not take the service,
it deletes the service's file and record and runs as --no-wait does. When the
computer took the service and could not start it, it stops, disables, and
deletes the service and its record, as cmod remove does, and fails with the
error. Both failures keep the log and name it, or the journalctl command on
Linux.

With --start-timeout <seconds>, the holder stops a copy that has not printed
its address or provided an interface within that time, as systemd's
TimeoutStartSec does, and a service's holder counts a failed start. Without it,
a copy may wait as long as it needs before it serves, such as a program that
serves only on the computer that holds its data. Until the copy is ready, the
holder asks cmod serve every 5 seconds whether the copy provided an interface.

With --remove-service and --reason <text>, the removal line in the service's log
gives that reason, and the log stays.

With --web-app --port <tailnet port> [--target-port <port>], which a session
passes for a program job with isWebApp, port, and targetPort, the holder puts
the copy on your tailnet while servesTailnet in preferences.json is on, its
default, and Tailscale is signed in with HTTPS on. It gives the copy
CMOD_TAILNET_NAME, this computer's tailnet name, CMOD_TAILNET_LOGIN, your
Tailscale login, and CMOD_PORT, the target port, which is the tailnet port
unless --target-port names another and which --port below 1024 needs. Once the
copy prints 127.0.0.1:<target port>, the holder runs tailscale serve --bg
--https=<tailnet port> before it writes the address, https://<name>/ for port
443 and https://<name>:<tailnet port>/ for another, kept in
tailnet/<mod>/<program>.json, or the reason it is not on the tailnet. A copy
that prints another address is stopped. When another process holds the target
port, the holder starts no copy, writes the holder from lsof to the Log, and
exits 1 without counting a failed start. The holder takes the mapping off when
the copy exits, and stops the copy, so it starts again, when servesTailnet
changes or, checked every minute, Tailscale becomes ready. cmod teardown takes
every mapping of the mod off.

With --socket <path>, which a session passes for a program job with socket
beside --service, the service manager holds that unix socket for every run of
the service: a launchd agent's Sockets key on macOS, and a systemd .socket unit
beside the service on Linux, as socket activation does. The holder takes the
socket once it starts, with launch_activate_socket on macOS or LISTEN_FDS on
Linux, and gives it to its copy as file descriptor 3 with LISTEN_FDS,
LISTEN_FDNAMES, and LISTEN_PID, its own pid, so a call made while the copy restarts waits in the
socket's backlog and the next copy answers it. When the path is gone or names
another socket, the holder starts its copy without the socket and writes a
warning to the Log, and the copy binds as it did before. The service of cmod
serve holds serve.sock whether or not --socket is given, so a session that
still runs an older cmod plugin never writes the socket out of the service.

The service of cmod serve also holds 127.0.0.1:4318, where sessions send their
OpenTelemetry, so what a session sends while cmod serve restarts waits for the
next copy. When another process holds that port, the service starts without it
and the Log names the process.

With --process-type, which a session passes for a program job with
processType, the launchd agent carries that ProcessType: Interactive runs the
program at the priority of an app, where launchd throttles a service with
none, and Background runs it at the lowest. systemd has no such class, so a Linux unit carries none.

With --remove-service, which a session passes for each service in
services/<mod>/ that the mod's setup no longer adds, it stops the program's
service, deletes its unit, its record, and its log, and exits 0. A program
with no service changes nothing.`

const checkMs = 5000

const tellEndMs = 2000

const tailscaleCheckMs = 60_000

const failedRunMs = 10_000

const failedStartsMax = 5


const logBytes = 1_048_576

const signals = ['SIGTERM', 'SIGINT', 'SIGHUP'] as const

export async function run(argv: string[]): Promise<number> {
  const [mod, ...rest] = argv
  const separator = rest.indexOf('--')
  const [executable, ...args] = separator === -1 ? [] : rest.slice(separator + 1)
  if (mod === undefined || executable === undefined) throw new Error(`cmod program takes a mod's name, --, and the program's command.\n\n${help}`)
  const { values } = parseArgs({
    args: rest.slice(0, separator),
    options: {
      'no-wait': { type: 'boolean', default: false },
      service: { type: 'boolean', default: false },
      env: { type: 'string', multiple: true, default: [] },
      'remove-service': { type: 'boolean', default: false },
      reason: { type: 'string' },
      'web-app': { type: 'boolean', default: false },
      port: { type: 'string' },
      'target-port': { type: 'string' },
      provides: { type: 'string', multiple: true, default: [] },
      'process-type': { type: 'string' },
      socket: { type: 'string' },
      'start-timeout': { type: 'string' },
      development: { type: 'string' },
    },
  })
  const startTimeout = values['start-timeout'] === undefined ? undefined : Number(values['start-timeout'])
  if (startTimeout !== undefined && !(Number.isInteger(startTimeout) && startTimeout > 0)) throw new Error(`cmod program --start-timeout takes a whole number of seconds, not ${values['start-timeout']}.`)
  const unnamed = values.provides.find((name) => !interfaceName.test(name))
  if (unnamed !== undefined) throw new Error(`cmod program --provides takes an interface name, <mod>/<Name>, such as cmod/Sessions, not ${unnamed}.`)
  const ports = portsOf(values['web-app'], values.port, values['target-port'])
  const processType = values['process-type']
  if (processType !== undefined && !(processTypes as readonly string[]).includes(processType)) throw new Error(`cmod program --process-type takes ${processTypes.join(' or ')}, not ${processType}.`)
  if (processType !== undefined && !values.service) throw new Error('cmod program --process-type names the launchd class of a service, so it goes with --service.')
  const development = values.development
  if (development !== undefined && values.service) throw new Error('cmod program --development runs a copy for one session, so it takes no --service.')
  const socket = values.socket ?? (values.service && mod === 'cmod' && executable === 'cmod' && args.join(' ') === 'serve' ? serveSocketPath(storeFolder(process.env)) : undefined)
  const holderFlags = [...(values['web-app'] ? ['--web-app'] : []), ...(ports === undefined ? [] : ['--port', String(ports.tailnet), '--target-port', String(ports.target)]), ...values.provides.flatMap((name) => ['--provides', name]), ...(socket === undefined ? [] : ['--socket', socket]), ...(startTimeout === undefined ? [] : ['--start-timeout', String(startTimeout)])]
  if (values['remove-service']) {
    const lock = await takeLock(modLock(mod))
    try {
      await removeService(mod, basename(executable), { reason: values.reason ?? 'cmod program --remove-service, as the mod no longer declares it', keepsLog: values.reason !== undefined })
    } finally {
      await lock[Symbol.asyncDispose]()
    }
    return 0
  }
  const file = instancePath(storeFolder(process.env), mod, basename(executable), development)
  const lockPath = `${file}.lock`
  await mkdir(dirname(file), { recursive: true })
  if (values.service) {
    const lock = await takeLock(modLock(mod))
    const service = await startService(mod, [executable, ...args], values.env, holderFlags, processType as ProcessType | undefined, await socketsOf(mod, basename(executable), socket)).finally(() => lock[Symbol.asyncDispose]())
    if (service !== undefined) {
      process.stdout.write('held\n')
      return 0
    }
  }
  if (values['no-wait'] && development === undefined && (await serviceNames(mod)).includes(basename(executable))) {
    await touchHolders(lockPath)
    process.stdout.write('held\n')
    return 0
  }
  const isNoWait = values['no-wait'] || values.service
  const isServeItself = socket === serveSocketPath(storeFolder(process.env))
  const ending = new AbortController()
  const tellsEnd = new AbortController()
  ending.signal.addEventListener('abort', () => setTimeout(() => tellsEnd.abort(), tellEndMs).unref(), { once: true })
  const tells = isServeItself ? () => Promise.resolve() : (change: ProgramsChange) => tellPrograms(change, tellsEnd.signal)
  let wake = () => undefined as void
  const end = () => {
    ending.abort()
    wake()
  }
  const stopParentCheck = whenParentEnds(end)
  for (const signal of signals) process.on(signal, end)
  let instance: Observer | undefined
  try {
    let printed: string | undefined
    while (!ending.signal.aborted) {
      const lock = await takeLock(lockPath, AbortSignal.abort())
      if (lock !== undefined) {
        const isService = development === undefined && (await serviceNames(mod)).includes(basename(executable))
        const run = { isReady: false, isForUpdate: false }
        const startedAtMs = Date.now()
        let code = 1
        try {
          code = await hold(mod, file, serviceLogPath(storeFolder(process.env), mod, basename(executable)), executable, args, { ports, provides: values.provides, session: development, socket, tells, asksServe: !isServeItself, startTimeoutMs: startTimeout === undefined ? undefined : startTimeout * 1000, isService, run }, ending.signal)
        } finally {
          await lock[Symbol.asyncDispose]()
          await tells({ mod, program: basename(executable) })
          if (isService && !((run.isReady && code === 0) || run.isForUpdate))
            await after(Math.max(startedAtMs + failedRunMs - Date.now(), 0), undefined, { signal: ending.signal }).catch((error: unknown) => {
              if (!ending.signal.aborted) throw error
              code = 0
            })
        }
        return code
      }
      if (isNoWait) {
        await touchHolders(lockPath)
        process.stdout.write('held\n')
        return 0
      }
      if (instance === undefined) {
        instance = followInstance(file, [dirname(file)], () => wake())
        await instance.look()
      }
      const address = ((await readJson(file)) as ProgramInstance | undefined)?.address
      if (address !== undefined && address !== printed) {
        printed = address
        process.stdout.write(`${address}\n`)
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, checkMs)
        wake = () => {
          clearTimeout(timer)
          resolve()
        }
        if (ending.signal.aborted) wake()
      })
    }
    return 0
  } finally {
    instance?.close()
    stopParentCheck()
    for (const signal of signals) process.off(signal, end)
  }
}

async function hold(mod: string, file: string, log: string, executable: string, args: readonly string[], { ports, provides, session, socket, tells, asksServe, startTimeoutMs, isService, run }: { readonly ports: Ports | undefined; readonly provides: readonly string[]; readonly session: string | undefined; readonly socket: string | undefined; readonly tells: (change: ProgramsChange) => Promise<void>; readonly asksServe: boolean; readonly startTimeoutMs: number | undefined; readonly isService: boolean; readonly run: { isReady: boolean; isForUpdate: boolean } }, ending: AbortSignal): Promise<number> {
  const change: ProgramsChange = { mod, program: basename(executable) }
  const left = (await readJson(file)) as ProgramInstance | undefined
  if (left !== undefined) {
    await stopCopy(left.pid, left.started)
    await forget(file, change, tells)
  }
  await trimLog(log)
  const taken = ports === undefined ? undefined : await holderOf(ports.target)
  if (ports !== undefined && taken !== undefined) {
    const message = `${mod}'s ${basename(executable)} needs 127.0.0.1:${ports.target}, which ${taken} holds. Free it and cmod starts ${basename(executable)} again.`
    process.stderr.write(`cmod program: ${message}\n`)
    await writeProgramLog(mod, basename(executable), { mod, id: `program:${basename(executable)}:port`, level: 'error', message, details: `lsof -nP -iTCP:${ports.target} -sTCP:LISTEN shows it.`, at: new Date().toISOString() })
    return 1
  }
  const inherited = socket === undefined ? [] : await heldSockets(mod, basename(executable), socket)
  const tailnet = ports !== undefined ? await readTailnet().catch((error: unknown) => ({ reason: messageOf(error) })) : undefined
  const linked = session === undefined ? join(programsFolder(), executable) : developmentProgramPath(storeFolder(process.env), session, basename(executable))
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'CLAUDE_CODE_SESSION_ID' && key !== 'CMOD_SERVICE')), CMOD_MOD: mod, CMOD_PROGRAM: basename(executable), ...(ports === undefined ? {} : { CMOD_PORT: String(ports.target) }), ...(session === undefined ? {} : { CMOD_SESSION: session }), ...(isService ? { CMOD_SERVICE: '1' } : {}), ...folderEnvironment(mod), ...(tailnet === undefined ? {} : tailnetEnvironment(tailnet)), ...(inherited.length === 0 ? {} : passingSockets(inherited)) }
  const startedAtMs = Date.now()
  const child = spawn([existsSync(linked) ? linked : executable, ...args], { env, stdout: 'pipe', stderr: 'inherit', ...(inherited.length === 0 ? {} : { sockets: inherited.map(({ fd }) => fd) }) })
  const stopping = () => {
    child.kill('SIGTERM')
    setTimeout(() => child.kill('SIGKILL'), killMs).unref()
  }
  ending.addEventListener('abort', stopping)
  if (ending.aborted) stopping()
  const touching = setInterval(() => void touchHolders(`${file}.lock`), checkMs)
  const startLimit =
    startTimeoutMs === undefined
      ? undefined
      : setTimeout(() => {
          if (run.isReady) return
          process.stderr.write(`cmod program: ${new Date().toISOString()} stops ${executable}, because it was not ready ${startTimeoutMs / 1000} seconds after its start\n`)
          stopping()
        }, startTimeoutMs)
  const checkTailnet = (isDueForTailscale: boolean) => {
    if (tailnet === undefined) return
    hasTailnetChanged(tailnet, isDueForTailscale).then(
      (isChanged) => isChanged && stopping(),
      (error: unknown) => void process.stderr.write(`cmod program: could not check whether ${executable} belongs on your tailnet: ${messageOf(error)}\n`),
    )
  }
  const tailscale = tailnet === undefined ? undefined : setInterval(() => checkTailnet(true), tailscaleCheckMs)
  const preferences = tailnet === undefined ? undefined : hearServe([listeningOf(storeInterface, 'on', 'Change', [], { part: 'preferences' })], () => checkTailnet(false), (error) => void process.stderr.write(`cmod program: hears no change of your preferences from cmod serve: ${messageOf(error)}\n`))
  const asking = new AbortController()
  let provided: Promise<void> = Promise.resolve()
  try {
    const started = await startTime(child.pid)
    let recorded: Promise<void> = Promise.resolve()
    const record = (instance: ProgramInstance) => (recorded = recorded.then(async () => {
      run.isReady = true
      await writeAtomically(file, `${JSON.stringify(instance)}\n`)
      await tells(change)
    }))
    provided = (asksServe ? isProvidedOnServe(mod, basename(executable), asking.signal) : Promise.resolve(false))
      .catch((error: unknown) => {
        process.stderr.write(`cmod program: cmod serve did not tell whether ${executable} provides an interface: ${messageOf(error)}\n`)
        return false
      })
      .then(async (isProvided) => {
        if (!isProvided || asking.signal.aborted) return
        await record({ pid: child.pid, started })
        process.stdout.write('provided\n')
      })
    provided.catch(stopping)
    let shown: Promise<void> | undefined
    await readLines(child.stdout, (line) => {
      const address = line.trim()
      if (ports !== undefined && address !== `127.0.0.1:${ports.target}`) {
        process.stderr.write(`cmod program: ${executable} prints ${address}, and its target port is ${ports.target}, so cmod stops it.\n`)
        stopping()
        return
      }
      asking.abort()
      shown ??= (async () => {
        const tailnetUrl = tailnet === undefined || ports === undefined ? undefined : await serveOnTailnet(tailnet, mod, executable, address, ports.tailnet)
        await record({ address, pid: child.pid, started, ...(tailnetUrl === undefined ? {} : { tailnetUrl }), ...(provides.length === 0 ? {} : { provides }) })
        process.stdout.write(`${address}\n`)
      })()
    })
    await shown
    const code = await child.exited
    asking.abort()
    await provided
    run.isForUpdate = code === 0 && (await replacingCmod()) !== undefined
    if (isService && !ending.aborted) await judgeRun(mod, file, log, executable, !run.isForUpdate && (!run.isReady || (code !== 0 && Date.now() - startedAtMs < failedRunMs)))
    return ending.aborted ? 0 : code
  } catch (error) {
    stopping()
    throw error
  } finally {
    asking.abort()
    await Promise.allSettled([provided])
    clearInterval(touching)
    clearTimeout(startLimit)
    clearInterval(tailscale)
    await preferences?.close()
    ending.removeEventListener('abort', stopping)
    await rm(file, { force: true })
    if (tailnet !== undefined) await stopServing(mod, executable)
  }
}

type Ports = { readonly tailnet: number; readonly target: number }

function portsOf(isWebApp: boolean, tailnet: string | undefined, target: string | undefined): Ports | undefined {
  if (!isWebApp) {
    if (tailnet !== undefined || target !== undefined) throw new Error('cmod program --port and --target-port belong to a web app, so they go with --web-app.')
    return undefined
  }
  const numbered = (flag: string, text: string) => {
    const port = Number(text)
    if (!(Number.isInteger(port) && port >= 1 && port <= 65535)) throw new Error(`cmod program ${flag} takes a port from 1 to 65535, not ${text}.`)
    return port
  }
  if (tailnet === undefined) throw new Error('cmod program --web-app takes --port, the tailnet port the web app is served on, such as --port 443.')
  const port = numbered('--port', tailnet)
  if (target === undefined && port < 1024) throw new Error(`cmod program --port ${port} is below 1024, which only root may listen on, so it takes --target-port, the port the web app listens on.`)
  return { tailnet: port, target: target === undefined ? port : numbered('--target-port', target) }
}

async function holdersOf(port: number): Promise<readonly { readonly program: string; readonly pid: string }[]> {
  if (Bun.which('lsof') === null) return []
  const { stdout } = await capture(['lsof', '-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc'])
  return [...stdout.matchAll(/^p(\d+)$(?:\nc(.+)$)?/gm)].map(([, pid = '', program = 'a process']) => ({ program, pid }))
}

async function holderOf(port: number): Promise<string | undefined> {
  const [holder] = await holdersOf(port)
  return holder === undefined ? undefined : `${holder.program} (pid ${holder.pid})`
}

async function judgeRun(mod: string, file: string, log: string, executable: string, isFailed: boolean): Promise<void> {
  const starts = `${file.slice(0, -'.json'.length)}.starts`
  if (!isFailed) {
    await rm(starts, { force: true })
    return
  }
  const now = Date.now()
  const failed = [...((await readText(starts)) ?? '').split('\n').flatMap((line) => (/^\d+$/.test(line) ? [Number(line)] : [])), now]
  await writeAtomically(starts, `${failed.join('\n')}\n`)
  if (failed.length < failedStartsMax) return
  await rm(starts, { force: true })
  const program = basename(executable)
  const reason = `it failed to start ${failedStartsMax} times in a row`
  await writeProgramLog(mod, program, { mod, id: `service:${program}`, level: 'error', message: `The ${program} service of ${mod} failed to start ${failedStartsMax} times in a row, so cmod removed it`, details: `${tilde(log)} shows why.`, at: new Date(now).toISOString() })
  const [command, ...args] = [...(process.platform === 'linux' ? ['systemd-run', '--user', '--scope', '--quiet', '--'] : []), join(programsFolder(), 'cmod'), 'program', mod, '--remove-service', '--reason', reason, '--', executable]
  spawnDetached(command, args, { detached: true, stdio: 'ignore' }).unref()
}

async function socketsOf(mod: string, program: string, socket: string | undefined): Promise<SocketAddress[]> {
  if (socket === undefined) return []
  const listeners: SocketAddress = { name: listenersSocket, path: socket }
  const port = telemetryPort()
  if (socket !== serveSocketPath(storeFolder(process.env)) || port === 0) return [listeners]
  const holders = await holdersOf(port)
  if (holders.length === 0 || holders.some((holder) => holder.program === 'cmod') || (await holdsPort(mod, program, port))) return [listeners, { name: otlpSocket, port }]
  const taken = holders.map((holder) => `${holder.program} (pid ${holder.pid})`).join(' and ')
  await writeProgramLog(mod, program, { mod, id: `service:${program}:otlp`, level: 'error', message: `cmod records no telemetry on this device, because ${taken} holds 127.0.0.1:${port}. Free it, and the next session's start takes it.`, details: `lsof -nP -iTCP:${port} -sTCP:LISTEN shows it.`, at: new Date().toISOString() })
  return [listeners]
}

async function heldSockets(mod: string, program: string, path: string): Promise<HeldSocket[]> {
  const held = takeSockets()
  const listeners = held.find(({ name }) => name === listenersSocket)
  if (listeners === undefined || (await namesSocket(path, listeners.fd))) return held
  await writeProgramLog(mod, program, { mod, id: `service:${program}:socket`, level: 'warning', message: `${basename(path)} no longer names the socket ${process.platform === 'darwin' ? 'launchd' : 'systemd'} holds, so the ${program} program binds its own until the service is written again`, details: `${tilde(path)} is gone or names another socket. Writing the service again binds it.`, at: new Date().toISOString() })
  return held.filter((each) => each !== listeners)
}

async function writeProgramLog(mod: string, program: string, entry: LogEntry): Promise<void> {
  const logFile = join(logFolder(storeFolder(process.env)), `program-${mod}-${program}.json`)
  await writeAtomically(logFile, `${JSON.stringify(countedLog(logEntriesOf(await readText(logFile)), entry), null, 2)}\n`)
}

async function forget(file: string, change: ProgramsChange, tell: (change: ProgramsChange) => Promise<void>): Promise<void> {
  await rm(file, { force: true })
  await tell(change)
}

async function tellPrograms({ mod, program }: ProgramsChange, signal: AbortSignal): Promise<void> {
  await tellServe(methodName(programsInterface, 'changed'), [mod, program], signal).catch((error: unknown) => void process.stderr.write(`cmod program: cmod serve did not hear that ${program}'s instance file changed: ${messageOf(error)}\n`))
}

function followInstance(file: string, hinted: readonly string[], changed: () => void): Observer {
  return observe({ folders: () => hinted, isRecursive: false, list: async () => [file], onChange: changed, report: (error) => void process.stderr.write(`cmod program: missed a change of ${file}: ${messageOf(error)}\n`) })
}

async function isProvidedOnServe(mod: string, program: string, signal: AbortSignal): Promise<boolean> {
  const serve = connectServe({ handle: (method) => Promise.reject(new RpcError(rpcCodes.methodNotFound, `cmod program answers no ${method}.`)) })
  try {
    while (!signal.aborted) {
      const isProvided = await serve.request(providerActs.provider, { mod, program }, signal).then(
        () => true,
        (error: unknown) => {
          if (!signal.aborted && !isConnectionGone(error)) process.stderr.write(`cmod program: cmod serve did not yet tell whether ${program} provides an interface, so it asks again in ${checkMs / 1000} seconds: ${messageOf(error)}\n`)
          return false
        },
      )
      if (isProvided) return true
      await after(checkMs, undefined, { signal }).catch((error: unknown) => {
        if (!signal.aborted) throw error
      })
    }
    return false
  } finally {
    await serve.close()
  }
}

async function trimLog(path: string): Promise<void> {
  const log = await open(path, 'r+').catch(ifMissing(undefined))
  if (log === undefined) return
  try {
    const { size } = await log.stat()
    if (size <= logBytes) return
    const tail = Buffer.alloc(logBytes / 2)
    await log.read(tail, 0, tail.length, size - tail.length)
    const kept = tail.subarray(tail.indexOf('\n') + 1)
    await log.truncate(0)
    await log.write(kept, 0, kept.length, 0)
  } finally {
    await log.close()
  }
}

async function touchHolders(lock: string): Promise<void> {
  const now = new Date()
  for (const holder of await readdir(lock).catch(ifMissing([]))) await utimes(join(lock, holder), now, now).catch(ifMissing(undefined))
}
