import { createHash } from 'node:crypto'
import { existsSync, readlinkSync } from 'node:fs'
import { appendFile, mkdir, readdir, rm, rmdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { isObject, serviceFolder, serviceLogPath, servicePath, storeFolder, type ProcessType } from '@cmodjs/core/src/records.js'
import { formatExit, messageOf } from '@cmodjs/core/src/utils/text.js'
import type { SocketAddress } from './activation.js'
import { home, ifMissing, readJson, readText, tilde, writeAtomically } from './files.js'
import { capture, run } from './process.js'
import { programsFolder } from './program.js'
import { markStoreChanged, modLock, takeLock } from './store.js'

type Service = { readonly label: string; readonly unit: string; readonly environment?: Readonly<Record<string, string>> }

type Manager = {
  unit(label: string): string
  text(mod: string, executable: string, label: string, argv: readonly string[], environment: Readonly<Record<string, string>>, log: string, processType: ProcessType | undefined, sockets: readonly SocketAddress[]): string
  companion?(unit: string, sockets: readonly SocketAddress[]): { readonly path: string; readonly text: string }
  rewritten?(text: string): string
  start(label: string, unit: string, isChanged: boolean, socket: { readonly isChanged: boolean } | undefined, endHolder?: () => Promise<void>): Promise<void>
  remove(label: string, unit: string): Promise<void>
  hasTaken(label: string): Promise<boolean>
  loadedUnit(label: string): Promise<string | undefined>
  status(label: string, log: string): string
  note(log: string, line: string): Promise<void>
}

const passedVariables = ['XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_CONFIG_HOME', 'CLAUDE_CONFIG_DIR', 'HERDR_APP_HOME']

const systemFolders = ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']

export async function startService(mod: string, command: readonly string[], variables: readonly string[], flags: readonly string[], processType: ProcessType | undefined, sockets: readonly SocketAddress[], endHolder?: () => Promise<void>): Promise<{ readonly label: string; readonly status: string } | undefined> {
  const executable = basename(command[0] ?? '')
  const label = await serviceLabel(mod, executable, storeFolder(process.env))
  const unit = manager.unit(label)
  const record = servicePath(storeFolder(process.env), mod, executable)
  const log = serviceLogPath(storeFolder(process.env), mod, executable)
  const sessionNames = ['HOME', 'PATH', 'CLAUDE_CODE_EXECPATH', ...passedVariables]
  const names = [...sessionNames, ...variables, ...(sockets.some((socket) => 'port' in socket) ? ['CMOD_TELEMETRY_PORT'] : [])]
  const own: Record<string, string | undefined> = { ...process.env, HOME: home(), PATH: [programsFolder(), ...systemFolders].join(':'), CLAUDE_CODE_EXECPATH: claudeCodeLauncher() }
  const environmentOf = (values: Readonly<Record<string, string | undefined>>) => Object.fromEntries(names.flatMap((name) => (values[name] ? [[name, values[name]]] : [])))
  const textOf = (environment: Readonly<Record<string, string>>) => manager.text(mod, executable, label, [join(programsFolder(), 'cmod'), 'program', mod, ...flags, '--', ...command], environment, log, processType, sockets)
  const companion = sockets.length === 0 ? undefined : manager.companion?.(unit, sockets)
  let isInstalled = false
  try {
    const service = await readService(record)
    if (service !== undefined && service.label !== label && (await manager.loadedUnit(service.label)) === service.unit) await manager.remove(service.label, service.unit)
    const written = service?.label === label ? service.environment : undefined
    isInstalled = written !== undefined
    const kept = written === undefined ? {} : Object.fromEntries(sessionNames.filter((name) => !variables.includes(name)).map((name) => [name, written[name]]))
    const environment = environmentOf(written === undefined ? own : { ...own, CLAUDE_CONFIG_DIR: written['CLAUDE_CONFIG_DIR'] })
    const before = await readText(unit)
    const isSocketChanged = companion !== undefined && (await readText(companion.path)) !== companion.text
    const isChanged = before !== textOf(environmentOf({ ...own, ...kept })) || isSocketChanged
    if (isChanged || written === undefined) await writeAtomically(record, `${JSON.stringify({ label, unit, environment } satisfies Service)}\n`)
    if (isChanged && before !== undefined) await noteService(log, `rewrote ${label}: ${changedLine(before, textOf(environment))}`)
    if (isChanged) await writeAtomically(unit, textOf(environment), { mode: 0o600 })
    if (isChanged && companion !== undefined) await writeAtomically(companion.path, companion.text, { mode: 0o600 })
    if (isChanged || written === undefined) await markStoreChanged('mods')
    await manager.start(label, unit, isChanged, sockets.length === 0 ? undefined : { isChanged: isSocketChanged }, endHolder)
    return { label, status: manager.status(label, log) }
  } catch (error) {
    // A computer that shuts down refuses a start, so a refused start removes nothing that was installed. A service that keeps failing is removed by its own holder.
    if (isInstalled) throw new Error(`the ${label} service did not start ${executable}: ${messageOf(error)}\n${manager.status(label, log)} shows why.`)
    if (await manager.hasTaken(label)) {
      await removeService(mod, executable, { keepsLog: true, reason: `the service manager took it and could not start it: ${messageOf(error)}` })
      throw new Error(`the ${label} service did not start ${executable}: ${messageOf(error)}\ncmod removed the service. ${manager.status(label, log)} shows why.`)
    }
    await rm(unit, { force: true })
    await removeRecord(record)
    await markStoreChanged('mods')
    process.stderr.write(`cmod program: ${executable} of ${mod} runs only while a session is open, because this computer did not take it as a service: ${messageOf(error)}\n`)
    return undefined
  }
}

export async function rewriteServices(): Promise<void> {
  if (manager.rewritten === undefined) return
  const store = storeFolder(process.env)
  let isRewritten = false
  for (const mod of await readdir(dirname(serviceFolder(store, 'cmod'))).catch(ifMissing<string[]>([]))) {
    const lock = await takeLock(modLock(mod))
    try {
      for (const { name, label, unit } of await recordedServices(mod)) {
        const before = await readText(unit)
        const after = before === undefined ? undefined : manager.rewritten(before)
        if (before === undefined || after === undefined || after === before) continue
        await noteService(serviceLogPath(store, mod, name), `rewrote ${label}: ${changedLine(before, after)}`)
        await writeAtomically(unit, after, { mode: 0o600 })
        isRewritten = true
      }
    } finally {
      await lock[Symbol.asyncDispose]()
    }
  }
  if (isRewritten) await run(['systemctl', '--user', 'daemon-reload'])
}

export async function holdsPort(mod: string, executable: string, port: number): Promise<boolean> {
  const label = await serviceLabel(mod, executable, storeFolder(process.env))
  const unit = manager.unit(label)
  const path = manager.companion?.(unit, []).path
  return path !== undefined && ((await readText(path)) ?? '').includes(`ListenStream=127.0.0.1:${port}\n`) && (await manager.loadedUnit(label)) === unit
}

export async function serviceLabel(mod: string, executable: string, store: string): Promise<string> {
  const base = `com.claudemodmanager.${mod}.${executable}`
  return store === storeFolder({ HOME: await accountHome() }) ? base : `${base}@${createHash('sha256').update(store).digest('hex').slice(0, 8)}`
}

async function accountHome(): Promise<string> {
  const { exitCode, stdout, stderr } = await capture(process.platform === 'darwin' ? ['id', '-P'] : ['getent', 'passwd', String(process.getuid?.() ?? '')])
  const home = stdout.trim().split(':')[process.platform === 'darwin' ? 8 : 5]
  if (exitCode !== 0 || !home) throw new Error(`cmod found no home folder for this account in the user database, so it cannot tell whether this cmod store is the account's own: ${formatExit(exitCode, stderr)}`)
  return home
}

function changedLine(before: string, after: string): string {
  const old = before.split('\n')
  const changed = after.split('\n').findIndex((line, index) => line.trim() !== old[index]?.trim())
  return changed === -1 ? 'only its line count changed' : `line ${changed + 1} was ${JSON.stringify(old[changed]?.trim() ?? '')}, now ${JSON.stringify(after.split('\n')[changed]?.trim() ?? '')}`
}

async function noteService(log: string, what: string): Promise<void> {
  await manager.note(log, `cmod program: ${new Date().toISOString()} ${process.env['CLAUDE_CODE_SESSION_ID'] ?? 'no session'} (pid ${process.pid}, parent ${process.ppid}) ${what}\n`)
}

export async function removeService(mod: string, program: string, { keepsLog = false, reason }: { keepsLog?: boolean; reason?: string } = {}): Promise<void> {
  const record = servicePath(storeFolder(process.env), mod, program)
  const service = await readService(record)
  if (service === undefined) return
  if (reason !== undefined) await noteService(serviceLogPath(storeFolder(process.env), mod, program), `removed ${service.label}: ${reason}`)
  await manager.remove(service.label, service.unit)
  if (!keepsLog) await rm(serviceLogPath(storeFolder(process.env), mod, program), { force: true })
  await removeRecord(record)
  await markStoreChanged('mods')
}

export async function removeServices(mod: string): Promise<void> {
  for (const { label, unit } of await recordedServices(mod)) await manager.remove(label, unit)
  await rm(serviceFolder(storeFolder(process.env), mod), { recursive: true, force: true })
}

export async function serviceNames(mod: string): Promise<string[]> {
  return (await recordedServices(mod)).map(({ name }) => name)
}

export async function stoppedServices(mod: string): Promise<{ readonly program: string; readonly reason: string }[]> {
  const folder = serviceFolder(storeFolder(process.env), mod)
  const entries: string[] = await readdir(folder).catch(ifMissing([]))
  const logs = entries.filter((entry) => entry.endsWith('.log') && !entries.includes(`${entry.slice(0, -'.log'.length)}.json`)).sort()
  const read = await Promise.all(logs.map(async (entry) => ({ program: entry.slice(0, -'.log'.length), text: (await readText(join(folder, entry))) ?? '' })))
  return read.flatMap(({ program, text }) => {
    const removal = text.split('\n').findLast((line) => line.startsWith('cmod program: ') && line.includes(') removed '))
    return removal === undefined ? [] : [{ program, reason: removal.slice(removal.indexOf(': ', removal.indexOf(') removed ')) + 2) }]
  })
}

async function recordedServices(mod: string): Promise<(Service & { readonly name: string })[]> {
  const folder = serviceFolder(storeFolder(process.env), mod)
  const entries = (await readdir(folder).catch(ifMissing([]))).filter((entry) => entry.endsWith('.json')).sort()
  const services = await Promise.all(entries.map(async (entry) => ({ name: entry.slice(0, -'.json'.length), service: await readService(join(folder, entry)) })))
  return services.flatMap(({ name, service }) => (service === undefined ? [] : [{ name, ...service }]))
}

async function readService(path: string): Promise<Service | undefined> {
  const service = await readJson(path)
  if (service === undefined) return undefined
  if (!isObject(service) || typeof service['label'] !== 'string' || typeof service['unit'] !== 'string') throw new Error(`${path} is not a cmod service record. Delete it, and the mod's next session writes it again.`)
  const environment = service['environment']
  return { label: service['label'], unit: service['unit'], ...(isObject(environment) ? { environment: environment as Record<string, string> } : {}) }
}

async function removeRecord(record: string): Promise<void> {
  await rm(record, { force: true })
  await rmdir(dirname(record)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOTEMPTY' && error.code !== 'ENOENT') throw error
  })
}

const domain = () => `gui/${process.getuid?.() ?? 0}`

const bootOutMs = 10_000

async function isLoadedInLaunchd(label: string): Promise<boolean> {
  return (await capture(['launchctl', 'print', `${domain()}/${label}`])).exitCode === 0
}

async function launchdUnit(label: string): Promise<string | undefined> {
  const { exitCode, stdout } = await capture(['launchctl', 'print', `${domain()}/${label}`])
  return exitCode === 0 ? (/^\s*path = (.+)$/m.exec(stdout)?.[1] ?? '') : undefined
}

async function bootOut(label: string): Promise<void> {
  const { exitCode, stderr } = await capture(['launchctl', 'bootout', `${domain()}/${label}`])
  const deadline = Date.now() + bootOutMs
  while (await isLoadedInLaunchd(label)) {
    if (Date.now() >= deadline) throw new Error(`launchctl bootout ${domain()}/${label} ${formatExit(exitCode, stderr)}, and launchd still runs the service ${bootOutMs / 1000} seconds later.`)
    await Bun.sleep(100)
  }
}

const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const launchdAddress = (socket: SocketAddress) =>
  'path' in socket
    ? ['      <key>SockPathName</key>', `      <string>${xml(socket.path)}</string>`, '      <key>SockPathMode</key>', '      <integer>384</integer>']
    : ['      <key>SockNodeName</key>', '      <string>127.0.0.1</string>', '      <key>SockServiceName</key>', `      <string>${socket.port}</string>`, '      <key>SockFamily</key>', '      <string>IPv4</string>']

const launchd: Manager = {
  unit: (label) => join(home(), 'Library', 'LaunchAgents', `${label}.plist`),
  text: (_mod, _executable, label, argv, environment, log, processType, sockets) =>
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      '<dict>',
      '  <key>Label</key>',
      `  <string>${xml(label)}</string>`,
      '  <key>ProgramArguments</key>',
      '  <array>',
      ...argv.map((each) => `    <string>${xml(each)}</string>`),
      '  </array>',
      '  <key>EnvironmentVariables</key>',
      '  <dict>',
      ...Object.entries(environment).flatMap(([name, value]) => [`    <key>${xml(name)}</key>`, `    <string>${xml(value)}</string>`]),
      '  </dict>',
      '  <key>StandardErrorPath</key>',
      `  <string>${xml(log)}</string>`,
      '  <key>RunAtLoad</key>',
      '  <true/>',
      '  <key>KeepAlive</key>',
      '  <true/>',
      ...(processType === undefined ? [] : ['  <key>ProcessType</key>', `  <string>${processType}</string>`]),
      ...(sockets.length === 0 ? [] : ['  <key>Sockets</key>', '  <dict>', ...sockets.flatMap((socket) => [`    <key>${socket.name}</key>`, '    <dict>', ...launchdAddress(socket), '    </dict>']), '  </dict>']),
      '</dict>',
      '</plist>',
      '',
    ].join('\n'),
  async start(label, unit, isChanged) {
    const loaded = await launchdUnit(label)
    if (loaded === unit && !isChanged) return
    if (loaded !== undefined) await bootOut(label)
    await run(['launchctl', 'bootstrap', domain(), unit])
  },
  async remove(label, unit) {
    await bootOut(label)
    await rm(unit, { force: true })
  },
  hasTaken: isLoadedInLaunchd,
  loadedUnit: launchdUnit,
  status: (_label, log) => tilde(log),
  async note(log, line) {
    await mkdir(dirname(log), { recursive: true })
    await appendFile(log, line)
  },
}

const socketUnitOf = (unit: string) => unit.replace(/\.service$/, '.socket')

const quoted = (text: string) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n').replaceAll('%', '%%')}"`

const systemdUnit = (description: string, run: readonly string[]) => ['[Unit]', description, 'StartLimitIntervalSec=0', '', '[Service]', ...run, 'Restart=always', 'RestartSec=100ms', '', '[Install]', 'WantedBy=default.target', ''].join('\n')

const systemd: Manager = {
  unit: (label) => join(process.env['XDG_CONFIG_HOME'] || join(home(), '.config'), 'systemd', 'user', `${label}.service`),
  text: (mod, executable, _label, argv, environment) =>
    systemdUnit(`Description=${executable} of the ${mod} mod, which cmod runs`, [`ExecStart=${argv.map((each) => quoted(each).replaceAll('$', '$$')).join(' ')}`, ...Object.entries(environment).map(([name, value]) => `Environment=${quoted(`${name}=${value}`)}`)]),
  rewritten(text) {
    const lines = text.split('\n')
    return systemdUnit(lines.find((line) => line.startsWith('Description=')) ?? '', lines.filter((line) => /^(ExecStart|Environment)=/.test(line)))
  },
  companion: (unit, sockets) => ({
    path: socketUnitOf(unit),
    text: ['[Unit]', `Description=Socket of ${basename(unit, '.service')}, which cmod holds for every restart of its program`, '', '[Socket]', ...sockets.map((socket) => `ListenStream=${'path' in socket ? socket.path.replaceAll('%', '%%') : `127.0.0.1:${socket.port}`}`), 'SocketMode=0600', '', '[Install]', 'WantedBy=sockets.target', ''].join('\n'),
  }),
  async start(label, _unit, isChanged, socket, endHolder) {
    const isActive = async () => (await capture(['systemctl', '--user', 'is-active', '--quiet', `${label}.socket`])).exitCode === 0
    if (!isChanged && (!socket || (await isActive()))) {
      await run(['systemctl', '--user', 'start', `${label}.service`])
      return
    }
    await run(['systemctl', '--user', 'daemon-reload'])
    if (socket) await run(['systemctl', '--user', 'enable', `${label}.socket`])
    await run(['systemctl', '--user', 'enable', `${label}.service`])
    if (socket) {
      if (socket.isChanged || !(await isActive())) {
        await run(['systemctl', '--user', 'stop', `${label}.socket`])
        await run(['systemctl', '--user', 'stop', `${label}.service`])
        // systemd starts no socket whose address a cmod serve a command started still holds.
        await endHolder?.()
      }
      await run(['systemctl', '--user', 'start', `${label}.socket`])
    }
    await run(['systemctl', '--user', 'restart', `${label}.service`])
  },
  async remove(label, unit) {
    const hasSocket = (await readText(socketUnitOf(unit))) !== undefined
    if (hasSocket) await run(['systemctl', '--user', 'disable', '--now', `${label}.socket`])
    await run(['systemctl', '--user', 'disable', '--now', `${label}.service`])
    await rm(unit, { force: true })
    await rm(socketUnitOf(unit), { force: true })
    await run(['systemctl', '--user', 'daemon-reload'])
  },
  hasTaken: async (label) => Bun.which('systemctl') !== null && (await capture(['systemctl', '--user', 'is-enabled', '--quiet', `${label}.service`])).exitCode === 0,
  status: (label) => `journalctl --user -u ${label}.service`,
  async loadedUnit(label) {
    if (Bun.which('systemctl') === null) return undefined
    const { exitCode, stdout } = await capture(['systemctl', '--user', 'show', '-p', 'FragmentPath', '--value', `${label}.service`])
    return exitCode === 0 && stdout.trim() !== '' ? stdout.trim() : undefined
  },
  note: async (_log, line) => void process.stderr.write(line),
}

const manager = process.platform === 'darwin' ? launchd : systemd

// A service runs outside any session, so it gets the stable launcher of the harness that started it, and the harness's own
// path when that is all there is. No adapter method answers it yet.
function claudeCodeLauncher(): string | undefined {
  const launcher = join(home(), '.local', 'bin', 'claude')
  if (existsSync(launcher)) return launcher
  const started = present(process.env['CLAUDE_CODE_EXECPATH']) ?? parentClaudeCode()
  return started ?? Bun.which('claude') ?? undefined
}

const present = (path: string | undefined) => (path !== undefined && path !== '' && existsSync(path) ? path : undefined)

function parentClaudeCode(): string | undefined {
  const parent = process.platform === 'linux' ? readlinkOf(`/proc/${process.ppid}/exe`) : Bun.spawnSync(['/bin/ps', '-o', 'comm=', '-p', String(process.ppid)]).stdout.toString().trim()
  return parent !== undefined && /(?:^|\/)claude$|\/claude\/versions\/[^/]+$/.test(parent) ? present(parent) : undefined
}

function readlinkOf(path: string): string | undefined {
  try {
    return readlinkSync(path)
  } catch (error) {
    if (['EACCES', 'ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return undefined
    throw error
  }
}
