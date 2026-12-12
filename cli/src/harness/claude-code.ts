import { randomUUID } from 'node:crypto'
import { appendFileSync, closeSync, existsSync, fsyncSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, watch, writeFileSync, writeSync, type FSWatcher } from 'node:fs'
import { open, readFile, rm, writeFile, type FileHandle } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, sep } from 'node:path'
import { claudeCodeHarness, dataFolder, isObject, storeFolder } from '@cmodjs/core/src/records.js'
import { NativeId, SessionId, sessionOfNative } from '@cmodjs/core/src/ids.js'
import { claudeCodeProcess, type ClaudeCodeStatus } from '@cmodjs/core/src/runtime/claude-code-process.js'
import type { TaskData } from '@cmodjs/core/src/session/conversation.js'
import type { HarnessCapabilities, HarnessChange, HarnessRunning, LaunchIntent, LaunchSpec } from '@cmodjs/core/src/session/session.js'
import { backgroundAgents, claudeCode, pluginDirArguments } from '../claude.js'
import { count, folderOf, indexPaths, leadingJson, openHistory, projectsFolder, readContexts, readFileLines, readGoal, readMessages, readState, readTasks, readTurns, readUsage, refreshSession, sessionTranscripts, summarizedPaths, taskOf, text, transcriptPaths, transcriptText, type SummarizedMark } from '../history.js'
import { exportFormat, exportVersion } from '../launch.js'
import { observe, quietAfterMs, quietScanMs } from '../observer.js'
import { writeAtomically } from '../files.js'
import { capture, cmodArgv, isAlive, sessionEnvironment } from '../process.js'
import { configRoot } from '../settings.js'
import { relocate, type Roots as Relocated } from './relocate.js'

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

let recordNames: { readonly folder: string; readonly changedAt: bigint; readonly names: readonly string[] } | undefined

function recordFiles(): readonly string[] {
  const folder = runningFolder()
  const changedAt = statSync(folder, { bigint: true, throwIfNoEntry: false })?.mtimeNs
  if (changedAt === undefined) return []
  if (recordNames?.folder !== folder || recordNames.changedAt !== changedAt) recordNames = { folder, changedAt, names: readdirSync(folder).filter((name) => name.endsWith('.json')) }
  return recordNames.names
}

function runningEntries(): RunningEntry[] {
  const folder = runningFolder()
  const files = recordFiles()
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
  return alive
    .filter((record) => record.procStart === undefined || checked.get(pairOf(record)) === true)
    .map(({ entry }) => entry)
    .toSorted((one, other) => (one.startedAt ?? 0) - (other.startedAt ?? 0))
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

function linuxStartOf(pid: number): string | undefined {
  const stat = readIfPresent(`/proc/${pid}/stat`)
  return stat?.slice(stat.lastIndexOf(')') + 2).split(' ')[19]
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
  if (process.platform === 'linux') return new Map(pids.flatMap((pid) => {
    const started = linuxStartOf(pid)
    return started === undefined ? [] : [[pid, started] as const]
  }))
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
    ...pluginDirArguments(intent.pluginDirs ?? []),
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

export async function trustFolder(given: string): Promise<void> {
  const cwd = realpathSync(given)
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
  const { exitCode, stdout, stderr } = await capture([claudeCode(), '--bg', ...args], { cwd, env: sessionEnvironment() })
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

type Range = { readonly offset: number; readonly length: number }

type Boundary = Range & { readonly uuid: string; readonly preserved: readonly string[] }

const boundaryMarker = Buffer.from('"compact_boundary"')

const uuidKey = Buffer.from('"uuid":"')

const metadataRowBytes = 4096

export async function openFromLastCompaction(native: NativeId, cwd: string): Promise<void> {
  if (list().some((running) => running.native.id === native)) return
  const [path] = transcriptPaths(indexedAs(native), existsSync(cwd) ? realpathSync(cwd) : cwd)
  const read = path === undefined ? undefined : statSync(path, { throwIfNoEntry: false })
  if (path === undefined || read === undefined) return
  const boundaries: Boundary[] = []
  readFileLines(path, 0, read.size, 0, (line) => {
    const row = line.bytes.includes(boundaryMarker) ? leadingJson(line.bytes.toString('utf8')) : undefined
    if (isObject(row) && row['subtype'] === 'compact_boundary' && typeof row['uuid'] === 'string') boundaries.push({ offset: line.offset, length: line.length, uuid: row['uuid'], preserved: preservedOf(row) })
    return true
  })
  const [first] = boundaries
  const last = boundaries.at(-1)
  if (first === undefined || last === undefined) return
  const summarized = summarizedPaths(path)
  const marked = existsSync(summarized.mark) ? (leadingJson(readFileSync(summarized.mark, 'utf8')) as SummarizedMark | undefined) : undefined
  const isDone = marked === undefined || marked.boundary === first.uuid
  if (isDone && marked !== undefined && first.uuid === last.uuid) return
  const from = marked === undefined ? 0 : isDone ? (statSync(summarized.rows, { throwIfNoEntry: false })?.size ?? 0) : marked.from
  const start = from === 0 ? 0 : first.offset
  if (start >= last.offset) return
  const previous = boundaries.at(-2)?.offset ?? 0
  const kept: Range[] = []
  const metadata = new Map<string, Range>()
  const typesAfter = new Set<string>()
  readFileLines(path, 0, read.size, 0, (line) => {
    const isMetadata = line.length <= metadataRowBytes && !line.bytes.includes(uuidKey)
    const row = isMetadata || (line.offset >= previous && line.offset < last.offset && last.preserved.some((uuid) => line.bytes.includes(uuid))) ? leadingJson(line.bytes.toString('utf8')) : undefined
    if (!isObject(row)) return true
    const type = typeof row['type'] === 'string' ? row['type'] : ''
    if (line.offset >= last.offset) {
      if (isMetadata) typesAfter.add(type)
      return true
    }
    if (isMetadata) metadata.set(type, { offset: line.offset, length: line.length })
    else if (typeof row['uuid'] === 'string' && last.preserved.includes(row['uuid']) && row['subtype'] !== 'compact_boundary') kept.push({ offset: line.offset, length: line.length })
    return true
  })
  const prefix = [...kept, ...[...metadata].flatMap(([type, range]) => (typesAfter.has(type) ? [] : [range]))].sort((a, b) => a.offset - b.offset)
  await writeAtomically(summarized.mark, `${JSON.stringify({ boundary: last.uuid, from } satisfies SummarizedMark)}\n`)
  copyRanges(path, summarized.rows, from, [{ offset: start, length: last.offset - start }])
  const next = `${path}.${process.pid}.tmp`
  copyRanges(path, next, 0, [...prefix.map(({ offset, length }) => ({ offset, length: length + 1 })), { offset: last.offset, length: read.size - last.offset }])
  const now = statSync(path, { throwIfNoEntry: false })
  if (now?.size !== read.size || now.mtimeMs !== read.mtimeMs || now.ino !== read.ino || list().some((running) => running.native.id === native)) {
    rmSync(next, { force: true })
    return
  }
  renameSync(next, path)
}

function preservedOf(boundary: Readonly<Record<string, unknown>>): readonly string[] {
  const metadata = boundary['compactMetadata']
  const preserved = isObject(metadata) ? metadata['preservedMessages'] : undefined
  const uuids = isObject(preserved) ? (preserved['allUuids'] ?? preserved['uuids']) : undefined
  return Array.isArray(uuids) ? uuids.filter((uuid): uuid is string => typeof uuid === 'string') : []
}

function copyRanges(source: string, target: string, at: number, ranges: readonly Range[]): void {
  mkdirSync(dirname(target), { recursive: true })
  const input = openSync(source, 'r')
  const output = openSync(target, existsSync(target) ? 'r+' : 'w')
  try {
    ftruncateSync(output, at)
    const chunk = Buffer.alloc(copyChunkBytes)
    let written = at
    for (const { offset, length } of ranges) {
      for (let done = 0; done < length; ) {
        const count = readSync(input, chunk, 0, Math.min(copyChunkBytes, length - done), offset + done)
        if (count === 0) break
        written += writeSync(output, chunk, 0, count, written)
        done += count
      }
    }
    fsyncSync(output)
  } finally {
    closeSync(input)
    closeSync(output)
  }
}

const copyChunkBytes = 8 * 1024 * 1024

export async function fork(source: NativeId, { at }: { readonly at?: string } = {}): Promise<NativeId> {
  const [main] = sessionTranscripts(indexedAs(source), '')
  if (main === undefined) throw new Error(`session ${source} has no transcript yet, so it has nothing to fork.`)
  const rows = transcriptText(main.path).split('\n').flatMap((line): Row[] => {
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

export function readExports(exports: readonly string[], part: string, options: Readonly<Record<string, unknown>>): unknown {
  const folder = mkdtempSync(join(tmpdir(), 'cmod-exports-'))
  const before = { CLAUDE_CONFIG_DIR: process.env['CLAUDE_CONFIG_DIR'], XDG_DATA_HOME: process.env['XDG_DATA_HOME'] }
  try {
    const machine: Machine = { ...machineHere(), claude: join(folder, 'claude'), cmod: dataFolder(storeFolder({ XDG_DATA_HOME: join(folder, 'share') }), 'cmod') }
    const { native } = importSession({ paths: exports }, machine)
    process.env['CLAUDE_CONFIG_DIR'] = machine.claude
    process.env['XDG_DATA_HOME'] = join(folder, 'share')
    return readImported(indexedAs(native), part, options)
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    rmSync(folder, { recursive: true, force: true })
  }
}

function readImported(session: SessionId, part: string, options: Readonly<Record<string, unknown>>): unknown {
  const [main] = sessionTranscripts(session, '')
  if (main === undefined) throw new Error(`No Claude Code transcript is named ${session}.jsonl under ${join(configRoot(), 'projects')}.`)
  const project = cwdOf(main.path)
  const history = openHistory({ isInMemory: true })
  try {
    indexPaths(history, sessionTranscripts(session, project).map((transcript) => transcript.path))
    refreshSession(history, session, project)
    const request = { session, project, ...taskOf(options) }
    if (part === 'messages') return readMessages(history, { ...request, ...text('turn', options), ...text('after', options), ...count('last', options), ...text('around', options), ...count('surrounding', options) })
    if (part === 'turns') return readTurns(history, { ...request, ...count('context', options), ...count('last', options) })
    if (part === 'contexts') return readContexts(history, request)
    if (part === 'tasks') return readTasks(history, { ...request, ...(options['all'] === true ? { isNested: true } : {}) })
    if (part === 'goal') return readGoal(history, request)
    if (part === 'usage') return readUsage(request)
    if (part === 'state') return readState(history, { session, project })
    throw new Error(`An export holds no part ${part}. Read messages, turns, contexts, tasks, goal, usage, or state.`)
  } finally {
    history.close()
  }
}

export type Roots = Relocated & { readonly cmod: string }

export type Machine = Omit<Roots, 'checkout'>

const chunkBytes = 8 * 1024 * 1024

const tailBytes = 64 * 1024

type Header = { readonly format: string; readonly version: number; readonly harness: string; readonly session: string; readonly roots: Roots; readonly cwd: string }

type Copied = { readonly name: string; readonly from: number; readonly length: number; readonly kind?: 'lines' }

type Removed = { readonly name: string; readonly isRemoved: true }

type Entry = Copied | Removed

type Marks = Readonly<Record<string, string>>

type Cursor = { readonly marks: Marks; readonly named: readonly string[]; readonly cwd?: string }

const historyName = 'claude/history.jsonl'

type SessionFile = { readonly name: string; readonly path: string; readonly mode: 'appended' | 'whole' | 'lines' }

export function machineHere(): Machine {
  return {
    home: homedir(),
    claude: configRoot(),
    claudeTmp: join(realpathSync(process.env['CLAUDE_CODE_TMPDIR'] || '/tmp'), `claude-${process.getuid?.() ?? 0}`),
    cmod: dataFolder(storeFolder(process.env), 'cmod'),
  }
}

function checkoutOf(cwd: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    if (existsSync(join(folder, '.git'))) return folder
    if (dirname(folder) === folder) return cwd
  }
}

export async function exportSession(session: NativeId, to: { readonly path: string; readonly since?: string }, given: Roots | Machine = machineHere(), signal?: AbortSignal): Promise<{ readonly cursor: string }> {
  const before: Cursor = to.since === undefined ? { marks: {}, named: [] } : cursorOf(to.since)
  const main = transcriptOf(session, given.claude, before)
  if (main === undefined) throw new Error(`No Claude Code transcript is named ${session}.jsonl under ${join(given.claude, 'projects')}.`)
  const cwd = before.cwd ?? cwdOf(main)
  const roots: Roots = 'checkout' in given ? given : { ...given, checkout: checkoutOf(cwd) }
  const owned = sessionFiles(session, main, roots).flatMap((file) => seen(file, before.marks) ?? [])
  const appended = owned.filter(({ file, from, end }) => file.mode === 'appended' && end > from)
  const isScanned = to.since === undefined || appended.length > 0
  const plans = isScanned ? filesUnder(join(roots.claude, 'plans')) : []
  const pastes = isScanned ? filesUnder(join(roots.claude, 'paste-cache'), 1) : []
  const found = await namedIn(appended.map(({ file, from, end }) => ({ path: file.path, from, end })), plans, pastes, signal)
  const whole = (path: string): SessionFile => ({ name: `claude/${relative(roots.claude, path)}`, path, mode: 'whole' })
  const candidates = isScanned ? [...plans, ...pastes].map(whole).filter((file) => found.has(file.path) || before.named.includes(file.name)) : before.named.map((name) => whole(join(roots.claude, name.slice('claude/'.length))))
  const named = candidates.flatMap((file) => seen(file, before.marks) ?? [])
  signal?.throwIfAborted()
  const out = await open(to.path, 'w')
  const marks: Record<string, string> = {}
  try {
    const header: Header = { format: exportFormat, version: exportVersion, harness: claudeCodeHarness, session, roots, cwd }
    await out.writeFile(`${JSON.stringify(header)}\n`)
    for (const { file, size, mtimeMs, from, end } of [...owned, ...named]) {
      signal?.throwIfAborted()
      if (file.mode === 'whole') {
        const mark = `${mtimeMs}:${size}`
        marks[file.name] = mark
        if (before.marks[file.name] !== mark) await copyInto(out, { name: file.name, from: 0, length: size }, file.path, signal)
        continue
      }
      marks[file.name] = `${size}:${end}`
      if (file.mode === 'appended') {
        if (end > from) await copyInto(out, { name: file.name, from, length: end - from }, file.path, signal)
        continue
      }
      const lines = end > from ? await linesOf(file.path, from, end, session) : Buffer.alloc(0)
      if (lines.length === 0) continue
      await out.writeFile(`${JSON.stringify({ name: file.name, from, length: lines.length, kind: 'lines' } satisfies Entry)}\n`)
      await out.writeFile(lines)
    }
    for (const name of Object.keys(before.marks)) {
      if (name !== historyName && marks[name] === undefined) await out.writeFile(`${JSON.stringify({ name, isRemoved: true } satisfies Entry)}\n`)
    }
  } catch (error) {
    await rm(to.path, { force: true })
    throw error
  } finally {
    await out.close()
  }
  return { cursor: Buffer.from(JSON.stringify({ marks, named: named.map(({ file }) => file.name), cwd } satisfies Cursor)).toString('base64url') }
}

function transcriptOf(session: string, claude: string, before: Cursor): string | undefined {
  const known = Object.keys(before.marks).find((name) => name.startsWith('claude/projects/') && name.endsWith(`/${session}.jsonl`) && name.split('/').length === 4)
  if (known !== undefined && existsSync(join(claude, known.slice('claude/'.length)))) return join(claude, known.slice('claude/'.length))
  const projects = join(claude, 'projects')
  return existsSync(projects) ? readdirSync(projects).map((folder) => join(projects, folder, `${session}.jsonl`)).find((path) => existsSync(path)) : undefined
}

type Seen = { readonly file: SessionFile; readonly size: number; readonly mtimeMs: number; readonly from: number; readonly end: number }

function seen(file: SessionFile, marks: Marks): Seen | undefined {
  const stat = statSync(file.path, { throwIfNoEntry: false })
  if (stat === undefined) return undefined
  const { size, mtimeMs } = stat
  if (file.mode === 'whole') return { file, size, mtimeMs, from: 0, end: size }
  const [markedSize, markedEnd = 0] = (marks[file.name] ?? '').split(':').map(Number)
  const end = markedSize === size ? markedEnd : lastLineEnd(file.path, size)
  return { file, size, mtimeMs, from: markedEnd <= end ? markedEnd : 0, end }
}

export function importSession(from: { readonly paths: readonly string[]; readonly cwd?: string; readonly native?: string; readonly title?: string }, machine: Machine = machineHere()): { readonly native: NativeId } {
  let native: NativeId | undefined
  for (const path of from.paths) {
    const imported = importFile(path, from, machine)
    if (native !== undefined && native !== imported) throw new Error(`${path} holds session ${imported}, and the export before it holds session ${native}.`)
    native = imported
  }
  if (native === undefined) throw new Error('importSession takes at least one export file.')
  return { native }
}

const sessionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function importFile(path: string, given: { readonly cwd?: string; readonly native?: string; readonly title?: string }, machine: Machine): NativeId {
  if (given.native !== undefined && !sessionIdPattern.test(given.native)) throw new Error(`Claude Code places a session only under a lowercase UUID, not ${given.native}.`)
  const input = openSync(path, 'r')
  try {
    const reader = lineReader(input)
    const header = headerOf(reader.line(), path)
    const session = NativeId.parse(given.native ?? header.session)
    const renamed = (text: string): string => (session === header.session ? text : text.replaceAll(header.session, session).replaceAll(`session-${header.session.slice(0, 8)}`, `session-${session.slice(0, 8)}`))
    const cwd = given.cwd ?? movedPath(header.cwd, header.roots.home, machine.home)
    const below = relative(header.roots.checkout, header.cwd)
    const checkout = below !== '' && cwd.endsWith(`/${below}`) ? cwd.slice(0, -below.length - 1) : cwd
    const to: Roots = { ...machine, checkout }
    const project = projectFolderOf(cwd)
    const recordPath = join(machine.cmod, 'imports', `${session}.json`)
    const held: Record<string, number> = existsSync(recordPath) ? (JSON.parse(readFileSync(recordPath, 'utf8')) as Record<string, number>) : {}
    for (let line = reader.line(); line !== undefined; line = reader.line()) {
      const entry = entryOf(line, path)
      const name = renamed(entry.name)
      const { source } = placesOf(entry.name, header.roots, machine, project)
      const { target } = placesOf(name, header.roots, machine, project)
      if ('isRemoved' in entry) {
        rmSync(target, { force: true })
        delete held[name]
        continue
      }
      const moved = (chunk: Uint8Array): Uint8Array => {
        const bytes = relocate(chunk, source, header.roots, to).bytes
        return session === header.session || entry.name.startsWith('claude/file-history/') ? bytes : withSession(bytes, header.session, session)
      }
      if (entry.kind === 'lines') {
        const chunks: Uint8Array[] = []
        reader.bytes(entry.length, (chunk) => void chunks.push(moved(chunk)))
        appendNewLines(target, Buffer.concat(chunks).toString('utf8'))
        continue
      }
      if (entry.from > 0 && held[name] !== entry.from) throw new Error(`${path} continues ${name} from byte ${entry.from}, and this computer holds ${held[name] ?? 0} bytes of it from earlier imports. Import the exports before it first.`)
      mkdirSync(dirname(target), { recursive: true })
      const out = openSync(target, entry.from === 0 ? 'w' : 'a')
      try {
        reader.bytes(entry.length, (chunk) => void writeSync(out, moved(chunk)))
      } finally {
        closeSync(out)
      }
      held[name] = entry.from + entry.length
    }
    if (given.title !== undefined) appendFileSync(join(machine.claude, 'projects', project, `${session}.jsonl`), `${JSON.stringify({ type: 'custom-title', customTitle: given.title, sessionId: session })}\n`)
    mkdirSync(dirname(recordPath), { recursive: true })
    writeFileSync(`${recordPath}.next`, JSON.stringify(held))
    renameSync(`${recordPath}.next`, recordPath)
    return session
  } finally {
    closeSync(input)
  }
}

function withSession(chunk: Uint8Array, from: string, to: string): Uint8Array {
  const buffer = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
  if (!buffer.includes(from) || buffer.subarray(0, 8000).includes(0)) return chunk
  return Buffer.from(buffer.toString('utf8').replaceAll(from, to))
}

function appendNewLines(target: string, text: string): void {
  const held = existsSync(target) ? readFileSync(target, 'utf8') : ''
  const known = new Set(held.split('\n'))
  const fresh = text.split('\n').filter((line) => line !== '' && !known.has(line))
  if (fresh.length === 0) return
  mkdirSync(dirname(target), { recursive: true })
  appendFileSync(target, `${held === '' || held.endsWith('\n') ? '' : '\n'}${fresh.join('\n')}\n`)
}

const isTransient = (path: string): boolean => basename(path).startsWith('.') || /\.tmp\.[0-9a-f]+$/.test(path)

function sessionFiles(session: string, main: string, roots: Roots): SessionFile[] {
  const claude = (path: string, mode: SessionFile['mode']): SessionFile => ({ name: `claude/${relative(roots.claude, path)}`, path, mode })
  const own = filesUnder(join(dirname(main), session))
  const folders = [join(roots.claude, 'file-history', session), join(roots.claude, 'session-env', session), join(roots.claude, 'tasks', session), join(roots.claude, 'tasks', `session-${session.slice(0, 8)}`)]
  const goal = join(roots.cmod, 'goals', `${session}.txt`)
  return [
    claude(main, 'appended'),
    ...own.map((path) => claude(path, path.endsWith('.jsonl') ? 'appended' : 'whole')),
    ...folders.flatMap((folder) => filesUnder(folder)).map((path) => claude(path, 'whole')),
    claude(join(roots.claude, 'history.jsonl'), 'lines'),
    { name: `cmod/${relative(roots.cmod, goal)}`, path: goal, mode: 'whole' },
  ]
}

function filesUnder(folder: string, depth = Infinity): string[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (isTransient(path)) return []
    return entry.isDirectory() ? (depth > 1 ? filesUnder(path, depth - 1) : []) : entry.isFile() ? [path] : []
  })
}

const hashMarks = [Buffer.from('contentHash":"'), Buffer.from('contentHash\\":\\"')]

const markOverlapBytes = 512

async function namedIn(appended: readonly { readonly path: string; readonly from: number; readonly end: number }[], plans: readonly string[], pastes: readonly string[], signal?: AbortSignal): Promise<Set<string>> {
  const named = new Set<string>()
  const planNames = plans.map((path) => ({ path, name: Buffer.from(basename(path)) }))
  const pasteOf = new Map(pastes.map((path) => [basename(path).replace(/\.[^.]*$/, ''), path]))
  const buffer = Buffer.alloc(chunkBytes + markOverlapBytes)
  for (const { path: transcript, from, end } of appended) {
    if (end <= from) continue
    const handle = await open(transcript, 'r')
    try {
      for (let at = from; at < end; at += chunkBytes) {
        signal?.throwIfAborted()
        const chunk = buffer.subarray(0, (await handle.read(buffer, 0, Math.min(buffer.length, end - at), at)).bytesRead)
        for (const { path, name } of planNames) if (chunk.includes(name)) named.add(path)
        for (const mark of hashMarks) {
          for (let found = chunk.indexOf(mark); found >= 0; found = chunk.indexOf(mark, found + 1)) {
            const hash = /^[0-9a-f]+/.exec(chunk.toString('latin1', found + mark.length, found + mark.length + 130))?.[0]
            const paste = hash === undefined ? undefined : pasteOf.get(hash)
            if (paste !== undefined) named.add(paste)
          }
        }
      }
    } finally {
      await handle.close()
    }
  }
  return named
}

async function linesOf(path: string, from: number, end: number, session: string): Promise<Buffer> {
  const bytes = Buffer.alloc(end - from)
  const handle = await open(path, 'r')
  try {
    for (let done = 0; done < bytes.length; ) {
      const { bytesRead } = await handle.read(bytes, done, bytes.length - done, from + done)
      if (bytesRead === 0) throw new Error(`${path} ended at byte ${from + done} while cmod exported it.`)
      done += bytesRead
    }
  } finally {
    await handle.close()
  }
  const own = bytes.toString('utf8').split('\n').filter((line) => {
    const row = line.includes(session) ? leadingJson(line) : undefined
    return isObject(row) && row['sessionId'] === session
  })
  return Buffer.from(own.map((line) => `${line}\n`).join(''))
}

function placesOf(name: string, from: Roots, machine: Machine, project: string): { readonly source: string; readonly target: string } {
  const [root, ...rest] = name.split('/')
  const inside = rest.join('/')
  if (inside.split('/').includes('..') || rest.length === 0) throw new Error(`The export names ${name}, which is outside a session's files.`)
  if (root === 'cmod') return { source: join(from.cmod, inside), target: join(machine.cmod, inside) }
  if (root !== 'claude') throw new Error(`The export names ${name}, whose root is neither claude nor cmod.`)
  const [folder, , ...below] = rest
  return { source: join(from.claude, inside), target: join(machine.claude, folder === 'projects' ? join('projects', project, ...below) : inside) }
}

function projectFolderOf(cwd: string): string {
  return basename(folderOf(cwd))
}

function movedPath(path: string, from: string, to: string): string {
  return from === to || (path !== from && !path.startsWith(`${from}/`)) ? path : `${to}${path.slice(from.length)}`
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
    const tail = Buffer.alloc(Math.min(size, tailBytes))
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

async function copyInto(out: FileHandle, entry: Copied, path: string, signal?: AbortSignal): Promise<void> {
  await out.writeFile(`${JSON.stringify(entry)}\n`)
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(Math.min(chunkBytes, Math.max(entry.length, 1)))
    for (let done = 0; done < entry.length; ) {
      signal?.throwIfAborted()
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, entry.length - done), entry.from + done)
      if (bytesRead === 0) throw new Error(`${path} ended at byte ${entry.from + done} while cmod exported it.`)
      await out.writeFile(buffer.subarray(0, bytesRead))
      done += bytesRead
    }
  } finally {
    await handle.close()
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
  for (const key of ['harness', 'session', 'cwd']) if (typeof header[key] !== 'string') throw new Error(`${path} names no ${key} in its header.`)
  const roots = header['roots']
  for (const key of ['home', 'claude', 'claudeTmp', 'cmod', 'checkout']) if (!isObject(roots) || typeof roots[key] !== 'string') throw new Error(`${path} names no roots.${key} in its header.`)
  return header as Header
}

function entryOf(line: string, path: string): Entry {
  const entry: unknown = JSON.parse(line)
  if (!isObject(entry) || typeof entry['name'] !== 'string' || (entry['isRemoved'] !== true && (typeof entry['from'] !== 'number' || typeof entry['length'] !== 'number'))) throw new Error(`${path} holds an entry that names no name, or no from and length.`)
  return entry as Entry
}

function cursorOf(cursor: string): Cursor {
  const read: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
  if (!isObject(read) || !isObject(read['marks']) || !Object.values(read['marks']).every((mark) => typeof mark === 'string') || !Array.isArray(read['named']) || !read['named'].every((name) => typeof name === 'string') || (read['cwd'] !== undefined && typeof read['cwd'] !== 'string')) throw new Error('since is not a cursor an export of this harness returned.')
  return read as Cursor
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
    list: async () => recordFiles().map((name) => join(runningFolder(), name)),
    onChange: () => {
      const read = recordsOf()
      for (const session of new Set([...known.keys(), ...read.keys()])) {
        const [before, after] = [known.get(session), read.get(session)]
        if (before === undefined) told(session, 'discovered')
        else if (after === undefined) told(session, 'ended')
        else if (before.status !== after.status) told(session, 'status')
      }
      known = read
      listedAt = 0
      void transcripts.look()
    },
    report,
  })
  const watched = new Map<string, string>()
  let listedAt = 0
  let active: string[] = []
  let transcriptFolders: string[] = []
  const transcripts = observe({
    folders: () => transcriptFolders,
    isRecursive: false,
    list: async () => {
      if (Date.now() - listedAt < quietScanMs) return active
      listedAt = Date.now()
      watched.clear()
      for (const [session, { cwd }] of known) for (const path of transcriptPaths(session, cwd)) watched.set(path, session)
      transcriptFolders = [...new Set([...watched.keys()].map(dirname))]
      const recent = Date.now() - quietAfterMs
      active = [...watched].flatMap(([path, session]) => (path.endsWith(`${sep}${session}.jsonl`) || (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0) >= recent ? [path] : []))
      return active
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
      if (name === null || !watched.has(join(projects, name))) {
        listedAt = 0
        void folders.look()
      }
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
