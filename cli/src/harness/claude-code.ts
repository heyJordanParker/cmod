import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, watch, writeFileSync, writeSync, type FSWatcher } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, sep } from 'node:path'
import { claudeCodeHarness, dataFolder, isObject, storeFolder } from '@cmodjs/core/src/records.js'
import { NativeId, SessionId, sessionOfNative } from '@cmodjs/core/src/ids.js'
import { claudeCodeProcess, type ClaudeCodeStatus } from '@cmodjs/core/src/runtime/claude-code-process.js'
import type { SessionData, TaskData } from '@cmodjs/core/src/session/conversation.js'
import type { HarnessCapabilities, HarnessChange, HarnessRunning, LaunchIntent, LaunchSpec } from '@cmodjs/core/src/session/session.js'
import { backgroundAgents, claudeCode } from '../claude.js'
import { folderOf, getSession, indexPaths, leadingJson, openHistory, projectsFolder, readGoal, readMessages, readTasks, readTurns, readUsage, refreshSession, sessionTranscripts, transcriptPaths } from '../history.js'
import { observe } from '../observer.js'
import { writeAtomically } from '../files.js'
import { capture, cmodArgv, isAlive } from '../process.js'
import { configRoot } from '../settings.js'

export const capabilities: HarnessCapabilities = { harness: claudeCodeHarness, canFork: true, canResume: true }

const sdkEntrypoint = 'sdk-cli'

export function currentSession(env: Readonly<Record<string, string | undefined>>): SessionId | undefined {
  const id = env['CLAUDE_CODE_SESSION_ID']
  return id === undefined || id === '' ? undefined : SessionId.parse(id)
}

export function runningFolder(): string {
  return join(configRoot(), 'sessions')
}

type RunningEntry = { readonly session: SessionId; readonly cwd: string; readonly pid: number; readonly entrypoint: string; readonly kind?: string; readonly jobId?: string; readonly name?: string; readonly status?: ClaudeCodeStatus; readonly waitingFor?: string; readonly statusAt?: number; readonly startedAt?: number }

const recordedStatuses: readonly unknown[] = ['busy', 'shell', 'idle', 'waiting'] satisfies ClaudeCodeStatus[]

type RegistryRecord = { readonly changedAt: bigint; readonly size: bigint; readonly entry: RunningEntry | undefined; readonly procStart: string | undefined }

const registryRecords = new Map<string, RegistryRecord>()
let startedAsRecorded = new Map<string, boolean>()

function runningEntries(): RunningEntry[] {
  const folder = runningFolder()
  if (!existsSync(folder)) return []
  const files = readdirSync(folder).filter((name) => name.endsWith('.json'))
  for (const name of registryRecords.keys()) if (!files.includes(name)) registryRecords.delete(name)
  const alive = files.flatMap((name) => {
    const record = registryRecordOf(join(folder, name), registryRecords.get(name))
    if (record === undefined) return []
    registryRecords.set(name, record)
    return record.entry !== undefined && isAlive(record.entry.pid) ? [{ entry: record.entry, procStart: record.procStart }] : []
  })
  const pairOf = ({ entry, procStart }: { readonly entry: RunningEntry; readonly procStart: string | undefined }) => `${entry.pid} ${procStart}`
  const started = startTimes(alive.flatMap((record) => (record.procStart === undefined || startedAsRecorded.has(pairOf(record)) ? [] : [record.entry.pid])))
  const checked = new Map(alive.flatMap((record) => (record.procStart === undefined ? [] : [[pairOf(record), startedAsRecorded.get(pairOf(record)) ?? started.get(record.entry.pid) === record.procStart] as const])))
  startedAsRecorded = checked
  return alive.filter((record) => record.procStart === undefined || checked.get(pairOf(record)) === true).map(({ entry }) => entry)
}

function registryRecordOf(path: string, known: RegistryRecord | undefined): RegistryRecord | undefined {
  const stat = statSync(path, { bigint: true, throwIfNoEntry: false })
  if (stat === undefined) return undefined
  const { mtimeNs, size } = stat
  if (known?.changedAt === mtimeNs && known.size === size) return known
  const text = readIfPresent(path)
  if (text === undefined) return undefined
  const read = leadingJson(text)
  const row = isObject(read) ? read : undefined
  if (typeof row?.['pid'] !== 'number' || !SessionId.is(row['sessionId'])) return { changedAt: mtimeNs, size, entry: undefined, procStart: undefined }
  return {
    changedAt: mtimeNs,
    size,
    entry: {
      session: row['sessionId'],
      cwd: typeof row['cwd'] === 'string' ? row['cwd'] : '',
      pid: row['pid'],
      entrypoint: typeof row['entrypoint'] === 'string' ? row['entrypoint'] : '',
      ...(typeof row['kind'] === 'string' ? { kind: row['kind'] } : {}),
      ...(typeof row['jobId'] === 'string' ? { jobId: row['jobId'] } : {}),
      ...(typeof row['name'] === 'string' && row['name'] !== '' ? { name: row['name'] } : {}),
      ...(recordedStatuses.includes(row['status']) ? { status: row['status'] as ClaudeCodeStatus } : {}),
      ...(typeof row['waitingFor'] === 'string' ? { waitingFor: row['waitingFor'] } : {}),
      ...(typeof row['statusUpdatedAt'] === 'number' ? { statusAt: row['statusUpdatedAt'] } : {}),
      ...(typeof row['startedAt'] === 'number' ? { startedAt: row['startedAt'] } : {}),
    },
    procStart: typeof row['procStart'] === 'string' ? row['procStart'].replace(/\s+/g, ' ') : undefined,
  }
}

function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

function startTimes(pids: readonly number[]): Map<number, string> {
  if (pids.length === 0 || !existsSync('/bin/ps')) return new Map()
  const listed = Bun.spawnSync(['/bin/ps', '-o', 'pid=,lstart=', '-p', [...new Set(pids)].join(',')], { cwd: '/', env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' } })
  return new Map(
    listed.stdout
      .toString()
      .split('\n')
      .flatMap((line) => {
        const [, pid, started] = /^\s*(\d+)\s+(.+?)\s*$/.exec(line) ?? []
        return pid === undefined || started === undefined ? [] : [[Number(pid), started.replace(/\s+/g, ' ')] as const]
      }),
  )
}

export function list(): HarnessRunning[] {
  return runningEntries()
    .filter((entry) => entry.entrypoint !== sdkEntrypoint)
    .map((entry): HarnessRunning => {
      const { status, hasBackgroundWork } = claudeCodeProcess(entry.status)
      return {
        native: { harness: claudeCodeHarness, id: NativeId.parse(entry.session) },
        pid: entry.pid,
        startedAt: new Date(entry.startedAt ?? entry.statusAt ?? 0).toISOString(),
        status,
        ...(entry.statusAt === undefined ? {} : { statusSince: new Date(entry.statusAt).toISOString() }),
        hasBackgroundWork,
        ...(status === 'waiting' && entry.waitingFor !== undefined ? { waitingFor: { dialog: entry.waitingFor } } : {}),
        cwd: entry.cwd,
        ...(entry.name === undefined ? {} : { title: entry.name }),
        isHosted: entry.kind === 'bg',
      }
    })
}

const options = ['compactAt', 'permissionMode'] as const
const permissionModes = ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions']

export function launch(intent: LaunchIntent, now: Date = new Date()): LaunchSpec {
  const refused = Object.keys(intent.options ?? {}).find((option) => !(options as readonly string[]).includes(option))
  if (refused !== undefined) throw new Error(`Claude Code takes no field ${refused}. It takes model, effort, agentType, ${options.slice(0, -1).join(', ')}, and ${options.at(-1)}.`)
  if (intent.kind === 'start' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(intent.native)) throw new Error(`Claude Code starts a session only under a lowercase UUID, not ${intent.native}.`)
  const compactAt = intent.options?.['compactAt']
  if (compactAt !== undefined && !/^[1-9]\d*$/.test(compactAt)) throw new Error(`Claude Code takes compactAt as a whole number of tokens, not ${compactAt}.`)
  const permissionMode = intent.options?.['permissionMode']
  if (permissionMode !== undefined && !permissionModes.includes(permissionMode)) throw new Error(`Claude Code takes permissionMode as one of ${permissionModes.join(', ')}, not ${permissionMode}.`)
  const owned = [
    ...(permissionMode === undefined ? [] : ['--permission-mode', permissionMode]),
    ...(intent.agentType === undefined ? [] : ['--agent', intent.agentType]),
    ...(intent.model === undefined ? [] : ['--model', intent.model]),
    ...(intent.effort === undefined ? [] : ['--effort', intent.effort]),
    ...(intent.title === undefined ? [] : ['--name', intent.title]),
    ...settingsOf(intent, compactAt, permissionMode, now),
    ...(intent.prompt === undefined ? [] : ['--', intent.prompt]),
  ]
  if (intent.isBackground === true) return { program: cmodArgv()[0] as string, args: [...cmodArgv().slice(1), 'harness', claudeCodeHarness, 'detach', '--', ...(intent.kind === 'resume' ? ['--resume', intent.native] : []), ...owned], env: {}, cwd: intent.cwd, isDetached: true }
  return { program: claudeCode(), args: [intent.kind === 'start' ? '--session-id' : '--resume', intent.native, ...owned], env: {}, cwd: intent.cwd }
}

function settingsOf(intent: LaunchIntent, compactAt: string | undefined, permissionMode: string | undefined, now: Date): string[] {
  const settings = {
    ...(intent.effort === undefined ? {} : { effort: intent.effort }),
    ...(compactAt === undefined ? {} : { compactAt: Number(compactAt) }),
    ...(permissionMode === undefined ? {} : { permissionMode }),
    ...(intent.agentType === undefined ? {} : { agentType: intent.agentType }),
    ...(intent.isBackground === undefined ? {} : { isBackground: intent.isBackground }),
  }
  if (intent.parent === undefined && intent.metadata === undefined && intent.color === undefined && Object.keys(settings).length === 0) return []
  const task: Omit<TaskData, 'id'> & { readonly session: string } = {
    session: intent.parent ?? '',
    title: intent.title ?? '',
    ...(intent.forkedFrom === undefined ? {} : { forkedFrom: intent.forkedFrom }),
    ...(intent.agentType === undefined ? {} : { agentType: intent.agentType }),
    ...(intent.model === undefined ? {} : { model: intent.model }),
    openedBy: '',
    openedAt: now.toISOString(),
    isBackground: true,
  }
  const told = { ...task, ...(intent.metadata === undefined ? {} : { metadata: intent.metadata }), ...(intent.color === undefined ? {} : { color: intent.color }), ...(Object.keys(settings).length === 0 ? {} : { settings }) }
  return ['--settings', JSON.stringify({ env: { CMOD_TASK: JSON.stringify(told), ...(compactAt === undefined ? {} : { CLAUDE_CODE_AUTO_COMPACT_WINDOW: compactAt }) } })]
}

export async function trustFolder(cwd: string): Promise<void> {
  const path = join(process.env['CLAUDE_CONFIG_DIR'] || homedir(), '.claude.json')
  const text = await readFile(path, 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '{}'
    throw error
  })
  const config: unknown = JSON.parse(text)
  if (!isObject(config)) throw new Error(`${path} holds no JSON object, so cmod cannot record that Claude Code trusts ${cwd}.`)
  const projects = isObject(config['projects']) ? config['projects'] : {}
  const isTrusted = (folder: string): boolean => {
    const project = projects[folder]
    if (isObject(project) && project['hasTrustDialogAccepted'] === true) return true
    return dirname(folder) !== folder && isTrusted(dirname(folder))
  }
  if (isTrusted(cwd)) return
  const project = projects[cwd]
  const mode = statSync(path, { throwIfNoEntry: false })?.mode ?? 0o600
  await writeAtomically(path, `${JSON.stringify({ ...config, projects: { ...projects, [cwd]: { ...(isObject(project) ? project : {}), hasTrustDialogAccepted: true } } }, null, 2)}\n`, { mode: mode & 0o777 })
}

export async function detach(args: readonly string[], cwd: string): Promise<string> {
  const { exitCode, stdout, stderr } = await capture([claudeCode(), '--bg', ...args], { cwd, env: { ...process.env, CLAUDE_CODE_SESSION_ID: undefined } })
  const printed = `${stdout}${stderr}`.trim()
  if (exitCode !== 0) throw new Error(`claude --bg exited ${exitCode}${printed === '' ? '' : `:\n${printed.split('\n').slice(-5).join('\n')}`}`)
  const short = /backgrounded · (\S+)/.exec(printed)?.[1]
  if (short === undefined) throw new Error(`claude --bg printed no session id:\n${printed}`)
  const found = (await backgroundAgents()).find((agent) => agent.id === short || agent.sessionId.startsWith(short))
  if (found === undefined) throw new Error(`claude agents --json --all lists no background session ${short}.`)
  return found.sessionId
}

export async function stop(native: NativeId): Promise<{ readonly isStopped: boolean }> {
  const session = indexedAs(native)
  const records = runningEntries().filter((entry) => entry.session === session && entry.kind === 'bg')
  for (const record of records) {
    if (record.jobId === undefined) throw new Error(`Claude Code's record of background session ${session} names no jobId, so cmod cannot run claude stop for it.`)
    const { exitCode, stdout, stderr } = await capture([claudeCode(), 'stop', record.jobId])
    if (exitCode !== 0) throw new Error(`claude stop ${record.jobId} exited ${exitCode}: ${`${stdout}${stderr}`.trim()}`)
  }
  return { isStopped: records.length > 0 }
}

type Row = Readonly<Record<string, unknown>> & { readonly type?: unknown; readonly uuid?: unknown; readonly parentUuid?: unknown; readonly isSidechain?: unknown }

const messageTypes = new Set(['user', 'assistant', 'attachment', 'system', 'progress'])

const carriedTypes = new Set(['content-replacement', 'memory-mode', 'relocated'])

function indexedAs(native: NativeId): SessionId {
  return sessionOfNative({ harness: claudeCodeHarness, id: native })
}

export async function fork(source: NativeId, { at }: { readonly at?: string } = {}): Promise<NativeId> {
  const [main] = sessionTranscripts(indexedAs(source), '')
  if (main === undefined) throw new Error(`session ${source} has no transcript yet, so it has nothing to fork.`)
  const rows = (await readFile(main.path, 'utf8')).split('\n').flatMap((line): Row[] => {
    const row = leadingJson(line)
    return isObject(row) ? [row] : []
  })
  const messages = new Map(rows.flatMap((row) => (typeof row.uuid === 'string' && messageTypes.has(String(row.type)) && row.isSidechain !== true ? [[row.uuid, row] as const] : [])))
  const last = at ?? rows.findLast((row) => (row.type === 'user' || row.type === 'assistant') && typeof row.uuid === 'string' && messages.has(row.uuid))?.uuid
  if (typeof last !== 'string' || !messages.has(last)) throw new Error(at === undefined ? `session ${source} holds no message to fork.` : `session ${source} holds no message ${at} to fork from. Its read lists each message's id.`)
  const chain: Row[] = []
  for (let uuid: unknown = last; typeof uuid === 'string' && !chain.some((row) => row.uuid === uuid); uuid = messages.get(uuid)?.parentUuid) {
    const row = messages.get(uuid)
    if (row === undefined) break
    chain.unshift(row)
  }
  const forked = NativeId.parse(randomUUID())
  let parentUuid: unknown = null
  const lines: unknown[] = []
  for (const row of chain) {
    lines.push({ ...row, sessionId: forked, parentUuid, isSidechain: false, forkedFrom: { sessionId: source, messageUuid: row.uuid } })
    if (row.type !== 'progress') parentUuid = row.uuid
  }
  for (const row of rows) if (carriedTypes.has(String(row.type)) && row['sessionId'] === source) lines.push({ ...row, sessionId: forked })
  await writeFile(join(main.folder, `${forked}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''), { flag: 'wx' })
  return forked
}

export type Snapshot = { readonly session: SessionData; readonly messages: readonly unknown[]; readonly turns: readonly unknown[]; readonly tasks: readonly unknown[]; readonly goal: string; readonly usage: unknown }

export function snapshot(of: { readonly native: NativeId } | { readonly exports: readonly string[] }): Snapshot {
  if ('native' in of) return snapshotHere(indexedAs(of.native), false)
  const [first] = of.exports
  if (first === undefined) throw new Error('snapshot takes at least one export file.')
  const folder = mkdtempSync(join(tmpdir(), 'cmod-snapshot-'))
  const before = process.env['CLAUDE_CONFIG_DIR']
  try {
    const roots: Roots = { claude: join(folder, 'claude'), cmod: join(folder, 'cmod'), home: homedir() }
    let { native } = importSession({ path: first }, roots)
    for (const path of of.exports.slice(1)) native = importSession({ path }, roots).native
    process.env['CLAUDE_CONFIG_DIR'] = roots.claude
    return snapshotHere(indexedAs(native), true)
  } finally {
    if (before === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = before
    rmSync(folder, { recursive: true, force: true })
  }
}

function snapshotHere(session: SessionId, isImported: boolean): Snapshot {
  const [main] = sessionTranscripts(session, '')
  if (main === undefined) throw new Error(`No Claude Code transcript is named ${session}.jsonl under ${join(configRoot(), 'projects')}.`)
  const project = cwdOf(main.path)
  const history = openHistory({ isInMemory: isImported })
  try {
    if (isImported) indexPaths(history, sessionTranscripts(session, project).map((transcript) => transcript.path))
    refreshSession(history, session, project)
    const request = { session, project }
    const found = getSession(history, { ...request, held: [] })
    if (found === undefined) throw new Error(`The index holds no session ${session}.`)
    return { session: found, messages: readMessages(history, request), turns: readTurns(history, request), tasks: readTasks(history, request), goal: readGoal(history, request).text, usage: readUsage(request) }
  } finally {
    history.close()
  }
}

export const exportFormat = 'claude-code-export'

const exportVersion = 1

const chunkBytes = 8 * 1024 * 1024

export type Roots = { readonly claude: string; readonly cmod: string; readonly home: string }

type Header = { readonly format: string; readonly version: number; readonly session: string; readonly home: string; readonly cwd: string; readonly project: string }

type Entry = { readonly name: string; readonly from: number; readonly length: number }

type Marks = Readonly<Record<string, string>>

type SessionFile = { readonly name: string; readonly path: string; readonly isAppended: boolean }

export function rootsHere(): Roots {
  return { claude: configRoot(), cmod: dataFolder(storeFolder(process.env), 'cmod'), home: homedir() }
}

export function exportSession(session: NativeId, to: { readonly path: string; readonly since?: string }, roots: Roots = rootsHere()): { readonly cursor: string } {
  const files = sessionFiles(session, roots)
  const main = files[0]
  if (main === undefined) throw new Error(`No Claude Code transcript is named ${session}.jsonl under ${join(roots.claude, 'projects')}.`)
  const before = to.since === undefined ? {} : marksOf(to.since)
  const out = openSync(to.path, 'w')
  const marks: Record<string, string> = {}
  try {
    const header: Header = { format: exportFormat, version: exportVersion, session, home: roots.home, cwd: cwdOf(main.path), project: relative(join(roots.claude, 'projects'), dirname(main.path)) }
    writeSync(out, `${JSON.stringify(header)}\n`)
    for (const file of files) {
      const { size, mtimeMs } = statSync(file.path)
      if (file.isAppended) {
        const end = lastLineEnd(file.path, size)
        const known = Number(before[file.name] ?? 0)
        const from = known <= end ? known : 0
        marks[file.name] = String(end)
        if (end > from) copyInto(out, { name: file.name, from, length: end - from }, file.path)
        continue
      }
      const mark = `${mtimeMs}:${size}`
      marks[file.name] = mark
      if (before[file.name] !== mark) copyInto(out, { name: file.name, from: 0, length: size }, file.path)
    }
  } finally {
    closeSync(out)
  }
  return { cursor: Buffer.from(JSON.stringify(marks)).toString('base64url') }
}

export function importSession(from: { readonly path: string }, roots: Roots = rootsHere()): { readonly native: NativeId } {
  const input = openSync(from.path, 'r')
  try {
    const reader = lineReader(input)
    const header = headerOf(reader.line(), from.path)
    const cwd = movedPath(header.cwd, header.home, roots.home)
    const project = cwd === header.cwd ? header.project : projectFolderOf(cwd)
    const recordPath = join(roots.cmod, 'imports', `${header.session}.json`)
    const held: Record<string, number> = existsSync(recordPath) ? (JSON.parse(readFileSync(recordPath, 'utf8')) as Record<string, number>) : {}
    for (let line = reader.line(); line !== undefined; line = reader.line()) {
      const entry = entryOf(line, from.path)
      const target = targetOf(entry.name, header.project, project, roots)
      if (entry.from > 0 && held[entry.name] !== entry.from) throw new Error(`${from.path} continues ${entry.name} from byte ${entry.from}, and this computer holds ${held[entry.name] ?? 0} bytes of it from earlier imports. Import the exports before it first.`)
      mkdirSync(dirname(target), { recursive: true })
      const out = openSync(target, entry.from === 0 ? 'w' : 'a')
      try {
        const isTranscript = entry.name.endsWith('.jsonl')
        reader.bytes(entry.length, (chunk) => void writeSync(out, isTranscript ? movedRows(chunk, header.home, roots.home) : chunk))
      } finally {
        closeSync(out)
      }
      held[entry.name] = entry.from + entry.length
    }
    mkdirSync(dirname(recordPath), { recursive: true })
    writeFileSync(`${recordPath}.next`, JSON.stringify(held))
    renameSync(`${recordPath}.next`, recordPath)
    return { native: NativeId.parse(header.session) }
  } finally {
    closeSync(input)
  }
}

function sessionFiles(session: string, roots: Roots): SessionFile[] {
  const projects = join(roots.claude, 'projects')
  const main = existsSync(projects) ? readdirSync(projects).map((folder) => join(projects, folder, `${session}.jsonl`)).find((path) => existsSync(path)) : undefined
  if (main === undefined) return []
  const files: SessionFile[] = [{ name: claudeName(main, roots), path: main, isAppended: true }]
  const own = join(dirname(main), session)
  for (const path of filesUnder(own)) files.push({ name: claudeName(path, roots), path, isAppended: path.endsWith('.jsonl') })
  for (const path of [join(roots.cmod, 'goals', `${session}.txt`)].filter((each) => existsSync(each))) files.push({ name: `cmod/${relative(roots.cmod, path)}`, path, isAppended: false })
  return files
}

function claudeName(path: string, roots: Roots): string {
  return `claude/${relative(roots.claude, path)}`
}

function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(join(folder, entry.name)) : entry.isFile() ? [join(folder, entry.name)] : []))
}

function targetOf(name: string, exported: string, project: string, roots: Roots): string {
  const [root, ...rest] = name.split('/')
  const inside = rest.join('/')
  if (inside.split('/').includes('..') || rest.length === 0) throw new Error(`The export names ${name}, which is outside a session's files.`)
  if (root === 'cmod') return join(roots.cmod, inside)
  if (root !== 'claude') throw new Error(`The export names ${name}, whose root is neither claude nor cmod.`)
  const projectPrefix = `projects/${exported}/`
  return join(roots.claude, inside.startsWith(projectPrefix) ? `projects/${project}/${inside.slice(projectPrefix.length)}` : inside)
}

function projectFolderOf(cwd: string): string {
  return basename(folderOf(cwd))
}

function movedPath(path: string, from: string, to: string): string {
  return from === to || (path !== from && !path.startsWith(`${from}/`)) ? path : `${to}${path.slice(from.length)}`
}

function movedRows(chunk: Uint8Array, from: string, to: string): Uint8Array {
  if (from === to) return chunk
  const text = Buffer.from(chunk).toString('utf8')
  const lines = text.split('\n').map((line) => {
    if (!line.includes(from)) return line
    const row = leadingJson(line)
    if (!isObject(row) || typeof row['cwd'] !== 'string') return line
    const cwd = movedPath(row['cwd'], from, to)
    return cwd === row['cwd'] ? line : JSON.stringify({ ...row, cwd })
  })
  return Buffer.from(lines.join('\n'))
}

function cwdOf(transcript: string): string {
  const head = Buffer.alloc(Math.min(statSync(transcript).size, 256 * 1024))
  const handle = openSync(transcript, 'r')
  try {
    readSync(handle, head, 0, head.length, 0)
  } finally {
    closeSync(handle)
  }
  for (const line of head.toString('utf8').split('\n')) {
    const row = leadingJson(line)
    if (isObject(row) && typeof row['cwd'] === 'string' && row['cwd'] !== '') return row['cwd']
  }
  throw new Error(`${transcript} names no working folder in its first 256 KiB, so cmod cannot say where the session ran.`)
}

function lastLineEnd(path: string, size: number): number {
  const handle = openSync(path, 'r')
  try {
    const tail = Buffer.alloc(Math.min(size, chunkBytes))
    for (let end = size; end > 0; end -= tail.length) {
      const start = Math.max(0, end - tail.length)
      const read = readSync(handle, tail, 0, end - start, start)
      const at = tail.subarray(0, read).lastIndexOf(10)
      if (at >= 0) return start + at + 1
    }
    return 0
  } finally {
    closeSync(handle)
  }
}

function copyInto(out: number, entry: Entry, path: string): void {
  writeSync(out, `${JSON.stringify(entry)}\n`)
  const handle = openSync(path, 'r')
  try {
    const buffer = Buffer.alloc(Math.min(chunkBytes, Math.max(entry.length, 1)))
    for (let done = 0; done < entry.length; ) {
      const read = readSync(handle, buffer, 0, Math.min(buffer.length, entry.length - done), entry.from + done)
      if (read === 0) throw new Error(`${path} ended at byte ${entry.from + done} while cmod exported it.`)
      writeSync(out, buffer.subarray(0, read))
      done += read
    }
  } finally {
    closeSync(handle)
  }
}

function lineReader(handle: number) {
  const buffer = Buffer.alloc(chunkBytes)
  let held = Buffer.alloc(0)
  let position = 0
  const fill = () => {
    const read = readSync(handle, buffer, 0, buffer.length, position)
    position += read
    held = Buffer.concat([held, buffer.subarray(0, read)])
    return read
  }
  return {
    line(): string | undefined {
      for (;;) {
        const at = held.indexOf(10)
        if (at >= 0) {
          const line = held.subarray(0, at).toString('utf8')
          held = held.subarray(at + 1)
          return line
        }
        if (fill() === 0) {
          if (held.length === 0) return undefined
          throw new Error('The export ends inside a line, so it was cut short.')
        }
      }
    },
    bytes(length: number, each: (chunk: Uint8Array) => void): void {
      let left = length
      let partial = Buffer.alloc(0)
      while (left > 0) {
        if (held.length === 0 && fill() === 0) throw new Error(`The export ends ${left} bytes before its entry does, so it was cut short.`)
        const taken = held.subarray(0, Math.min(left, held.length))
        held = held.subarray(taken.length)
        left -= taken.length
        const joined = Buffer.concat([partial, taken])
        const end = left === 0 ? joined.length : joined.lastIndexOf(10) + 1
        if (end > 0) each(joined.subarray(0, end))
        partial = Buffer.from(joined.subarray(end))
      }
    },
  }
}

function headerOf(line: string | undefined, path: string): Header {
  const header: unknown = line === undefined ? undefined : JSON.parse(line)
  if (!isObject(header) || header['format'] !== exportFormat) throw new Error(`${path} is not a ${exportFormat} file.`)
  if (header['version'] !== exportVersion) throw new Error(`${path} is version ${String(header['version'])} of ${exportFormat}, and this cmod reads version ${exportVersion}. Update cmod.`)
  for (const key of ['session', 'home', 'cwd', 'project']) if (typeof header[key] !== 'string') throw new Error(`${path} names no ${key} in its header.`)
  return header as Header
}

function entryOf(line: string, path: string): Entry {
  const entry: unknown = JSON.parse(line)
  if (!isObject(entry) || typeof entry['name'] !== 'string' || typeof entry['from'] !== 'number' || typeof entry['length'] !== 'number') throw new Error(`${path} holds an entry that names no name, from, and length.`)
  return entry as Entry
}

function marksOf(cursor: string): Marks {
  const marks: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
  if (!isObject(marks) || !Object.values(marks).every((mark) => typeof mark === 'string')) throw new Error('since is not a cursor an export of this harness returned.')
  return marks as Marks
}

const tellMs = 200

export function followClaudeCode(tell: (change: HarnessChange) => void, report: (error: unknown) => void): { close(): void } {
  const pending = new Map<NativeId, Set<HarnessChange['part']>>()
  let flush: ReturnType<typeof setTimeout> | undefined
  const told = (given: string, part: HarnessChange['part']) => {
    if (!NativeId.is(given)) return
    pending.set(given, (pending.get(given) ?? new Set()).add(part))
    flush ??= setTimeout(() => {
      flush = undefined
      const changes = [...pending]
      pending.clear()
      for (const [each, parts] of changes) for (const changed of parts) tell({ harness: claudeCodeHarness, native: each, part: changed })
    }, tellMs)
  }
  const recordsOf = () => new Map(runningEntries().map((entry) => [entry.session, { status: JSON.stringify([entry.status, entry.waitingFor, entry.name]), cwd: entry.cwd }]))
  let known = recordsOf()
  const records = observe({
    folders: () => [runningFolder()],
    isRecursive: false,
    list: async () => (existsSync(runningFolder()) ? readdirSync(runningFolder()).filter((name) => name.endsWith('.json')).map((name) => join(runningFolder(), name)) : []),
    onChange: () => {
      const read = recordsOf()
      for (const session of new Set([...known.keys(), ...read.keys()])) {
        const [before, after] = [known.get(session), read.get(session)]
        if (before === undefined) told(session, 'discovered')
        else if (after === undefined) told(session, 'ended')
        else if (before.status !== after.status) told(session, 'status')
      }
      known = read
      void transcripts.look()
    },
    report,
  })
  const watched = new Map<string, string>()
  const transcripts = observe({
    folders: () => [...new Set([...watched.keys()].map(dirname))],
    isRecursive: false,
    list: async () => {
      watched.clear()
      for (const [session, { cwd }] of known) for (const path of transcriptPaths(session, cwd)) watched.set(path, session)
      return [...watched.keys()]
    },
    onChange: (changed) => {
      for (const path of changed.keys()) {
        const session = watched.get(path)
        if (session !== undefined) told(session, 'messages')
      }
    },
    report,
  })
  const projects = projectsFolder()
  mkdirSync(projects, { recursive: true })
  mkdirSync(runningFolder(), { recursive: true })
  const transcriptNames = (folder: string) => new Set(existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.jsonl')) : [])
  const listed = new Map<string, ReadonlySet<string>>()
  let isBaseline = true
  const folders = observe({
    folders: () => [],
    isRecursive: false,
    list: async () => {
      const found = readdirSync(projects, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [join(projects, entry.name)] : []))
      if (isBaseline) for (const folder of found) listed.set(folder, transcriptNames(folder))
      isBaseline = false
      return found
    },
    onChange: (changed) => {
      for (const folder of changed.keys()) {
        const now = transcriptNames(folder)
        const before = listed.get(folder) ?? new Set()
        for (const name of now) if (!before.has(name)) told(name.slice(0, -'.jsonl'.length), 'messages')
        listed.set(folder, now)
      }
    },
    report,
  })
  const watcher = watchedFolder(
    projects,
    (name) => {
      void folders.look()
      const [, file] = name === null ? [] : name.split(sep)
      const session = file?.endsWith('.jsonl') === true ? file.slice(0, -'.jsonl'.length) : file
      if (session !== undefined && session !== '') told(session, 'messages')
    },
    report,
  )
  return {
    close: () => {
      watcher?.close()
      records.close()
      transcripts.close()
      folders.close()
      clearTimeout(flush)
    },
  }
}

const watchLimits: readonly unknown[] = ['ENOSPC', 'EMFILE', 'ENFILE']

function watchedFolder(folder: string, onChange: (name: string | null) => void, report: (error: unknown) => void): FSWatcher | undefined {
  try {
    const watcher = watch(folder, { recursive: true }, (_event, name) => onChange(name))
    watcher.on('error', report)
    return watcher
  } catch (error) {
    if (!watchLimits.includes((error as NodeJS.ErrnoException).code)) throw error
    report(new Error(`cmod cannot watch ${folder}, so a new session reaches a list or search within 30 seconds instead of 5: ${(error as Error).message}`))
    return undefined
  }
}
