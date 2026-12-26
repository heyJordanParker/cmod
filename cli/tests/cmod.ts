import { Database } from 'bun:sqlite'
import { existsSync, linkSync, mkdirSync, renameSync, rmSync, statSync, watch, writeFileSync } from 'node:fs'
import { appendFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { readSteps, scriptsSha256, serveSocketPath, storeFolder } from '@cmodjs/core/src/records.js'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { beforeMethod, listenMethod, methodName, onMethod, type Heard } from '@cmodjs/core/src/runtime/interfaces.js'
import { addressCall, connectRpc } from '@cmodjs/core/src/runtime/rpc.js'
import { ifMissing, listFiles, readText, writeAtomically } from '../src/files.js'
import { capture, type Captured, type RunOptions } from '../src/process.js'
import { cmodBinary, fakeAdapter } from './cmod-binary.js'
import { fakePrograms } from './fake-programs.js'

export const spawningTestLimitMs = 60_000

const homes: string[] = []
type Started = { readonly exitCode: number | null; readonly exited: Promise<number>; kill(signal: NodeJS.Signals): void }
const started: (() => Promise<void>)[] = []
const temporaryRoot = await realpath(tmpdir())

export const cmodExecutable = `#!/bin/sh
exec "${cmodBinary}" "$@"
`

export const cmodOfStep = 'cmod=$PPID; [ "$(ps -o comm= -p $cmod)" = sh ] && cmod=$(ps -o ppid= -p $cmod | tr -d " ")'


export async function deleteTemporaryHomes(): Promise<void> {
  const made = homes.splice(0)
  await Promise.all(started.splice(0).map((stop) => stop()))
  const ended = new Set<string>()
  if (made.length > 0) endCmodRuns(await runningIn(made), ended)
  await Promise.all(made.map((home) => stopFakeService(home, ended)))
  const left = await stopLeftIn(made, ended)
  for (const home of made) await removeTemporary(home)
  if (left.length > 0) throw new Error(`These processes still ran in a test home after their tests ended, so cmod's tests killed them:\n${left.join('\n')}`)
}

// A program's holder sends SIGKILL 5 s after SIGTERM, so a program serve stopped is gone within this.
const exitGraceMs = 8000

const processLines = async (...flags: string[]): Promise<string[]> => (await capture(['ps', ...flags, '-o', 'pid=,command='])).stdout.split('\n').map((line) => line.trim())

const pidOf = (line: string): string => line.slice(0, line.indexOf(' '))

export async function runningIn(made: readonly string[]): Promise<string[]> {
  const ofHomes = new Set((await processLines('axeww')).filter((line) => made.some((home) => line.includes(home))).map(pidOf))
  return (await processLines('-ax')).filter((line) => ofHomes.has(pidOf(line)))
}

function signalLines(lines: readonly string[], signal: NodeJS.Signals): void {
  for (const line of lines) {
    try {
      process.kill(Number(pidOf(line)), signal)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    }
  }
}

function endCmodRuns(lines: readonly string[], ended: Set<string>): void {
  const found = lines.filter((line) => / (serve|update \S+)$/.test(line) && !ended.has(pidOf(line)))
  for (const line of found) ended.add(pidOf(line))
  signalLines(found, 'SIGTERM')
}

// A cmod serve that was killed leaves the programs it started to end themselves, which takes about 3 s, so a test that kills one ends them itself.
export async function killProgramsIn(home: string): Promise<void> {
  signalLines(await runningIn([home]), 'SIGKILL')
}

async function stopLeftIn(made: readonly string[], ended: Set<string>): Promise<string[]> {
  if (made.length === 0) return []
  const until = Date.now() + exitGraceMs
  let left = await runningIn(made)
  while (left.length > 0 && Date.now() < until) {
    endCmodRuns(left, ended)
    await Bun.sleep(100)
    left = await runningIn(made)
  }
  const named = await Promise.all(left.map(async (line) => `${line}\n  its parent: ${(await capture(['/bin/sh', '-c', `ps -o pid=,command= -p $(ps -o ppid= -p ${line.split(' ')[0]})`])).stdout.trim()}`))
  signalLines(left, 'SIGKILL')
  return named
}

export function spawned<const In extends Bun.SpawnOptions.Writable = 'ignore', const Out extends Bun.SpawnOptions.Readable = 'pipe', const Err extends Bun.SpawnOptions.Readable = 'inherit'>(
  argv: string[],
  options?: Bun.SpawnOptions.SpawnOptions<In, Out, Err>,
): Bun.Subprocess<In, Out, Err> {
  const child = Bun.spawn(argv, options)
  started.push(() => stopStarted(child))
  return child
}

export function captured(argv: string[], options: RunOptions = {}): Promise<Captured> {
  const stopping = new AbortController()
  const result = capture(argv, { ...options, signal: stopping.signal })
  started.push(async () => {
    stopping.abort()
    await Promise.allSettled([result])
  })
  return result
}

async function stopStarted(child: Started): Promise<void> {
  if (child.exitCode !== null) return
  child.kill('SIGTERM')
  const killing = setTimeout(() => child.kill('SIGKILL'), 5000)
  await child.exited
  clearTimeout(killing)
}

async function stopFakeService(home: string, ended: Set<string>): Promise<void> {
  if (!existsSync(join(home, 'service-calls'))) return
  if (existsSync(join(home, 'services-loaded'))) await Bun.spawn([join(home, 'bin', 'launchctl'), 'bootout', 'tests'], { env: { ...process.env, HOME: home } }).exited
  const deadline = Date.now() + 10_000
  while ((await Bun.spawn(['pgrep', '-f', home], { stdout: 'ignore' }).exited) === 0) {
    endCmodRuns(await runningIn([home]), ended)
    if (Date.now() > deadline) throw new Error(`The fake service in ${home} still runs 10 seconds after cmod's tests stopped it:\n${Bun.spawnSync(['/bin/sh', '-c', `ps -o pid,ppid,lstart,args -p "$(pgrep -d, -f '${home}')"; cat ${home}/service-calls; cat ${home}/services-loaded/*.pid; ps -o pid,ppid,args -p $(ps -o ppid= -p $(pgrep -f "${home}" | head -1))`]).stdout.toString()}`)
    await Bun.sleep(100)
  }
}

async function removeTemporary(folder: string): Promise<void> {
  if (!folder.startsWith(join(temporaryRoot, 'cmod-'))) throw new Error(`${folder} is not a folder the cmod program's tests made in ${temporaryRoot}, so they leave it.`)
  await rm(folder, { recursive: true, force: true })
}


export const claudeCodeProgram = `#!/bin/sh\nexec "${process.execPath}" "${fakeAdapter}" "$@"\n`

const cleansUpEndedRun = `cat > /dev/null
while running=$(ps axeww -o pid=,command=); pids=$(printf '%s\\n' "$running" | grep -F -f "$1" | awk '{ print $1 }'); [ -n "$pids" ]; do
  kill -9 $pids 2>/dev/null
done
while read -r home; do rm -rf "$home"; done < "$1"
rm -f "$1"`
const homesOfRun = join(temporaryRoot, `cmod-run-${process.pid}.homes`)
let isWatching = false

function watchRun(): void {
  if (isWatching) return
  isWatching = true
  // The watcher reads its standard input, which only this run holds open, so the end of the run ends its read at once.
  Bun.spawn(['/bin/sh', '-c', cleansUpEndedRun, 'sh', homesOfRun], { stdin: 'pipe', stdout: 'inherit', stderr: 'ignore', detached: true }).unref()
}

export async function temporaryHome(): Promise<string> {
  watchRun()
  const home = await mkdtemp(join(temporaryRoot, 'cmod-test-'))
  homes.push(home)
  await appendFile(homesOfRun, `${home}\n`)
  await writeFile(join(home, 'test-run'), String(process.pid))
  await mkdir(join(home, 'tmp'))
  await writeFiles(home, Object.fromEntries(Object.entries({ ...fakePrograms, 'cmod-claude-code': claudeCodeProgram }).map(([name, text]) => [`bin/${name}`, text])))
  registerAdapters(home, ['claude-code'])
  return home
}

export async function cmod(home: string, ...args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return startCmod(home, ...args).done
}

export function startCmod(home: string, ...args: string[]) {
  return startCmodWith(home, {}, ...args)
}

export function startCmodWith(home: string, env: Record<string, string>, ...args: string[]) {
  const child = spawned([cmodBinary, ...args], { cwd: home, env: { ...environment(home), ...registered(home, env, args) }, stdout: 'pipe', stderr: 'pipe' })
  return { child, ...watchOutput(child) }
}

export function startCmodTyping(home: string, env: Record<string, string>, ...args: string[]) {
  const child = spawned([cmodBinary, ...args], { cwd: home, env: { ...environment(home), ...registered(home, env, args) }, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  return { child, ...watchOutput(child) }
}

export function startProcess(home: string, argv: string[], cwd = home): Started {
  return spawned(argv, { cwd, env: environment(home), stdout: 'ignore', stderr: 'ignore' })
}

export async function cmodOnPath(home: string, path: string, ...args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return cmodWith(home, { PATH: path }, ...args)
}

export async function cmodWith(home: string, env: Record<string, string>, ...args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const child = spawned([cmodBinary, ...args], { cwd: home, env: { ...environment(home), ...registered(home, env, args) }, stdout: 'pipe', stderr: 'pipe' })
  return watchOutput(child).done
}

export async function cmodInTerminal(home: string, ...args: string[]): Promise<{ exitCode: number; output: string }> {
  const { exitCode, stdout } = await startCmodInTerminal(home, ...args).done
  return { exitCode, output: stdout }
}

export function startCmodInTerminal(home: string, ...args: string[]) {
  const command = ['sh', '-c', 'trap : INT; "$0" "$@"; exit $?', cmodBinary, ...args]
  const terminal = process.platform === 'darwin' ? ['script', '-q', '/dev/null', ...command] : ['script', '-q', '-e', '-c', command.map(shellWord).join(' '), '/dev/null']
  const child = spawned(terminal, {
    cwd: home,
    env: environment(home),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  writeFileSync(join(home, 'terminal-pid'), `${child.pid}\n`)
  return { child, ...watchOutput(child) }
}

function shellWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`
}

function watchOutput(child: Started & { stdout: ReadableStream<Uint8Array>; stderr: ReadableStream<Uint8Array> }) {
  const output = { stdout: '', stderr: '' }
  let isDone = false
  const printedLine = Promise.withResolvers<void>()
  const read = async (name: 'stdout' | 'stderr') => {
    const decoder = new TextDecoder()
    for await (const bytes of child[name]) {
      output[name] += decoder.decode(bytes, { stream: true })
      if (output.stdout.includes('\n')) printedLine.resolve()
    }
  }
  const done = Promise.all([read('stdout'), read('stderr'), child.exited]).then(([, , exitCode]) => {
    isDone = true
    return { exitCode, ...output }
  })
  async function firstLine(): Promise<string> {
    await Promise.race([printedLine.promise, done])
    if (!output.stdout.includes('\n')) throw new Error(`cmod exited ${child.exitCode} before it printed a line. It printed:\n${output.stderr}`)
    return output.stdout.slice(0, output.stdout.indexOf('\n'))
  }
  async function waitForOutput(text: string): Promise<void> {
    while (!output.stdout.includes(text) && !output.stderr.includes(text)) {
      if (isDone) throw new Error(`cmod exited ${child.exitCode} before it printed "${text}". It printed:\n${output.stdout}${output.stderr}`)
      await Bun.sleep(10)
    }
  }
  return { done, waitForOutput, firstLine, printed: () => `${output.stdout}${output.stderr}` }
}

export function environment(home: string): Record<string, string | undefined> {
  return {
    ...process.env,
    HOME: home,
    TMPDIR: join(home, 'tmp'),
    XDG_DATA_HOME: '',
    XDG_CONFIG_HOME: '',
    XDG_CACHE_HOME: '',
    HERDR_APP_HOME: '',
    CLAUDE_CONFIG_DIR: '',
    CLAUDE_CODE_EXECPATH: '',
    BROWSER: '',
    SSH_CONNECTION: '',
    CMOD_DATA: undefined,
    CMOD_CACHE: undefined,
    CMOD_MOD: undefined,
    CMOD_AS: undefined,
    CLAUDE_CODE_SESSION_ID: undefined,
    CMOD_PROGRAM: undefined,
    HC_TERMINAL_ID: undefined,
    PATH: `${join(home, 'bin')}:${process.env['PATH']}`,
    CMOD_CORE: `file:${join(import.meta.dir, '..', '..', 'core')}`,
    CMOD_TELEMETRY_PORT: '0',
  }
}

export async function hashOf(root: string): Promise<string> {
  const steps = readSteps(JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))) ?? {}
  return scriptsSha256(steps, { read: (path) => readText(join(root, path)), list: (folder) => listFiles(join(root, folder)) })
}

export async function writeLinked(home: string, checkout: string): Promise<void> {
  const parent = dirname(checkout)
  const marketplace = `${basename(parent)}-linked`
  const { name } = JSON.parse(await readFile(join(checkout, '.claude-plugin/plugin.json'), 'utf8')) as { name: string }
  await writeFiles(parent, { '.claude-plugin/marketplace.json': JSON.stringify({ name: marketplace, owner: { name: 'cmod link' }, plugins: [{ name, source: `./${basename(checkout)}`, description: name }] }) })
  await writeFiles(home, {
    '.claude/plugins/known_marketplaces.json': JSON.stringify({ [marketplace]: { source: { source: 'directory', path: parent }, installLocation: parent } }),
    '.local/share/cmod/links.json': JSON.stringify({ marketplaces: { [marketplace]: parent }, turnedOff: { [name]: [] } }),
  })
}

const programsFolder = join(temporaryRoot, 'cmod-programs')

export function placeProgram(path: string, text: string, folder = programsFolder): void {
  const kept = join(folder, Bun.hash(text).toString(16))
  if (!existsSync(kept)) {
    mkdirSync(folder, { recursive: true })
    const own = `${kept}.${process.pid}`
    writeFileSync(own, text, { mode: 0o555 })
    try {
      linkSync(own, kept)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    rmSync(own)
  }
  if (statSync(path, { throwIfNoEntry: false })?.ino === statSync(kept).ino) return
  rmSync(`${path}.new`, { force: true })
  linkSync(kept, `${path}.new`)
  renameSync(`${path}.new`, path)
}

export async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    const isProgram = path.endsWith('.sh') || path.startsWith('bin/') || path.includes('cmod/programs/')
    if (!isProgram) {
      await Bun.write(join(root, path), text)
      continue
    }
    placeProgram(join(root, path), text)
  }
}

export const fourStepInstall = `#!/bin/sh
echo "progress 1 4 Checking Homebrew"
echo "progress 2 4 Installing trash"
echo "progress 3 4 Adding the zsh alias"
echo "progress 4 4 Finishing"
echo "ran in $CMOD_PLUGIN_ROOT at $CMOD_VERSION" >> "$CMOD_DATA/runs"
`

export async function createMod(home: string, install = fourStepInstall): Promise<string> {
  const root = join(home, 'demo')
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', cmod: { install: './setup/install.sh', uninstall: './setup/uninstall.sh' } }),
    'setup/install.sh': install,
    'setup/uninstall.sh': '#!/bin/sh\necho "uninstalled from $CMOD_PLUGIN_ROOT" >> "$HOME/uninstalls"\n',
  })
  return root
}

export const platform = `${process.platform}-${process.arch}`
export const release = '/owner/hello-mod/releases/download/v0.2.0'
export const helloBuild = { [`hello-${platform}`]: '#!/bin/sh\necho "hello 0.2.0"\n' }

export function sha256Sums(files: Record<string, string>): string {
  return Object.entries(files)
    .map(([name, text]) => `${new Bun.CryptoHasher('sha256').update(text).digest('hex')}  ${name}\n`)
    .join('')
}

export function serveRelease(files: Record<string, string>, delayMs = 0) {
  return Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      const { pathname } = new URL(request.url)
      const file = pathname.startsWith(`${release}/`) ? files[pathname.slice(release.length + 1)] : undefined
      await Bun.sleep(delayMs)
      return file === undefined ? new Response('Not Found', { status: 404 }) : new Response(file)
    },
  })
}

export async function createProgramMod(home: string, repository: string): Promise<string> {
  const root = join(home, 'hello-mod')
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0', repository }),
    'package.json': JSON.stringify({ name: 'hello-mod', cmod: { program: 'hello', install: './setup/install.sh' } }),
    'setup/install.sh': '#!/bin/sh\necho "progress 1 2 Adding the alias"\necho "progress 2 2 Finishing"\necho ran >> "$CMOD_DATA/runs"\n',
  })
  return root
}

export async function waitFor(path: string): Promise<void> {
  while (!existsSync(path)) await Bun.sleep(10)
}

export const lockNotice = 'Waiting for ~/.local/share/cmod/records/demo.json.lock'

export const isGone = (path: string) => lstat(path).then(() => false, ifMissing(true))

export async function goneProcessId(): Promise<number> {
  const child = spawned(['true'])
  await child.exited
  return child.pid
}

export function endOf(home: string, session: string) {
  const database = new Database(join(home, '.local/share/cmod/mail.sqlite'), { readonly: true })
  try {
    database.exec('pragma busy_timeout = 5000')
    return database.query('select endReason, endedBy, exitCode, exitSignal from sessions where session = ?').get(session)
  } finally {
    database.close()
  }
}

export async function procStartOf(processId: number): Promise<string> {
  if (process.platform !== 'linux') return startOf(processId)
  const stat = await readFile(`/proc/${processId}/stat`, 'utf8')
  return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? ''
}

export async function startOf(processId: number): Promise<string> {
  return (await captured(['/bin/ps', '-o', 'lstart=', '-p', String(processId)], { env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' } })).stdout.trim()
}

export async function servedChanges(home: string) {
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  return { serving, ...serveChanges(home) }
}

// A cmod serve whose adapter, the test program cmod-claude-code, answers, so a command that asks the adapter has one to ask.
export async function servedAdapter(home: string, env: Record<string, string> = {}) {
  const socket = serveSocketPath(storeFolder({ HOME: home }))
  const isServing = await fetch('http://localhost/', { unix: socket }).then(
    () => true,
    (error: Error & { readonly code?: string }) => error.code !== 'ENOENT' && error.code !== 'ConnectionRefused' && error.code !== 'FailedToOpenSocket',
  )
  if (isServing) return undefined
  const serving = startCmodWith(home, env, 'serve')
  await serving.waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')
  return serving
}

// A cmod serve that finds another cmod in the store ends, so the next command starts the one that runs.
export async function endedServe(home: string, forMs = 10_000): Promise<void> {
  const until = Date.now() + forMs
  while (Date.now() < until && (await readdir(join(storeFolder({ HOME: home }), 'serve.lock')).catch(ifMissing([]))).length > 0) await Bun.sleep(100)
}

export function serveChanges(home: string) {
  const heard = new Map<string, (payload: unknown) => unknown>()
  const client = connectRpc({
    call: addressCall(bunFetch, `unix:${serveSocketPath(storeFolder({ HOME: home }))}`),
    handle: async (method, params) => {
      if (method === beforeMethod) return heard.get((params as Heard).id)?.((params as Heard).payload) ?? null
      if (method !== onMethod) throw new Error(`The test answers no ${method}.`)
      heard.get((params as Heard).id)?.((params as Heard).payload)
      return null
    },
    clock: bunClock(true),
  })
  started.push(() => client.close())
  let next = 0
  return {
    tell: (name: string, method: string, args: readonly unknown[]) => client.request(methodName(name, method), args),
    request: (method: string, params: unknown) => client.request(method, params),
    async answer(name: string, event: string, answer: (payload: unknown) => unknown): Promise<void> {
      const id = String((next += 1))
      heard.set(id, answer)
      await client.request(listenMethod, { id, interface: name, event, kind: 'before' })
    },
    async listen(name: string, matcher?: Readonly<Record<string, unknown>>, event = 'Change'): Promise<() => Promise<unknown>> {
      const id = String((next += 1))
      const told: unknown[] = []
      let wake = () => undefined as void
      heard.set(id, (payload) => {
        told.push(payload)
        wake()
      })
      await client.request(listenMethod, { id, interface: name, event, kind: 'on', ...(matcher === undefined ? {} : { matcher }) })
      return () =>
        new Promise((resolve) => {
          if (told.length > 0) return resolve(told.shift())
          wake = () => {
            wake = () => undefined
            resolve(told.shift())
          }
        })
    },
  }
}

export async function recordedRunning(home: string, files: Record<string, string>, sessions: number, part: 'running' | 'status' | 'title' = 'running'): Promise<void> {
  const changed = await serveChanges(home).listen('cmod/Sessions', { part })
  await writeFiles(home, files)
  for (let each = 0; each < sessions; each += 1) await changed()
}

// A cmod serve runs the adapter of each record that names a harness, so each test home registers the test adapter of Claude Code, as an installed mod does, and a test that scripts a session registers the fake harness too.
export const fakeHarness = { adapters: 'claude-code,fake' }

export const fakeOnly = { adapters: 'fake' }

const adapterPrograms: Readonly<Record<string, string>> = { 'claude-code': claudeCodeProgram, fake: `#!/bin/sh\nexec "${cmodBinary}" harness fake\n` }

function registerAdapters(home: string, harnesses: readonly string[]): void {
  const store = join(home, '.local/share/cmod')
  mkdirSync(join(store, 'programs'), { recursive: true })
  mkdirSync(join(store, 'records'), { recursive: true })
  for (const harness of ['claude-code', 'fake']) {
    const name = `cmod-${harness}`
    if (!harnesses.includes(harness)) rmSync(join(store, 'records', `${name}.json`), { force: true })
    else {
      placeProgram(join(store, 'programs', name), adapterPrograms[harness] ?? '')
      writeFileSync(join(store, 'records', `${name}.json`), JSON.stringify({ name, version: '0.1.0', root: join(home, 'dev', name), installedAt: '2026-12-22T10:00:00.000Z', scriptsSha256: '', uninstall: null, program: name, harness }))
    }
  }
}

function registered(home: string, { adapters, ...env }: Record<string, string>, args: readonly string[]): Record<string, string> {
  if (adapters !== undefined && args[0] === 'serve') registerAdapters(home, adapters.split(','))
  return env
}

export async function fakeSession(home: string, native: string, fields: Readonly<Record<string, unknown>> = {}): Promise<void> {
  const path = join(home, `.local/share/cmod/harness-fake/${native}.json`)
  await mkdir(dirname(path), { recursive: true })
  await writeAtomically(path, JSON.stringify({ native, cwd: join(home, 'work'), status: 'ready', startedAt: new Date().toISOString(), ...fields }))
}

export async function fakeRunning(home: string, sessions: Readonly<Record<string, Readonly<Record<string, unknown>>>>, part: 'running' | 'status' = 'running'): Promise<void> {
  const changed = await serveChanges(home).listen('cmod/Sessions', { part })
  for (const [native, fields] of Object.entries(sessions)) await fakeSession(home, native, fields)
  for (let each = 0; each < Object.keys(sessions).length; each += 1) await changed()
}

let lastPort = 10_000 + (process.pid % 1000) * 20

export const freePort = () => String(++lastPort)

export function changedTo(folder: string, isDone: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (!isDone()) return
      watcher.close()
      resolve()
    }
    const watcher = watch(folder, { recursive: true }, check)
    check()
  })
}

export async function until(isDone: () => boolean): Promise<void> {
  while (!isDone()) await Bun.sleep(100)
}
