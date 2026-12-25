import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { dataFolder, isObject, settingsRow, storeFolder } from '@cmodjs/core/src/records.js'
import { Message, messagesOf, rowOfLine, type Row, type Unplaced } from '@cmodjs/core/src/session/context/turn/message/message.js'
import { Prompt } from '@cmodjs/core/src/session/context/turn/message/prompt.js'
import { Command } from '@cmodjs/core/src/session/context/turn/message/command.js'
import { Person } from '@cmodjs/core/src/session/context/turn/message/sender.js'
import { ToolCall } from '@cmodjs/core/src/session/context/turn/message/tool-call.js'
import { ToolResult } from '@cmodjs/core/src/session/context/turn/message/tool-result.js'
import type { Usage } from '@cmodjs/core/src/session/session.js'
import { ownerOfSpawn, type Conversation, type SessionChange, type TaskData } from '@cmodjs/core/src/session/conversation.js'
import { firstLine } from '@cmodjs/core/src/utils/text.js'
import { AgentId, SessionId, SubagentId } from '@cmodjs/core/src/ids.js'
import { configRoot } from './settings.js'

type Raw = Readonly<Record<string, unknown>>

export type Transcript = { readonly path: string; readonly folder: string; readonly session: SessionId; readonly task: AgentId | undefined }

type Line = { readonly bytes: Buffer; readonly offset: number; readonly length: number }

type Meta = { readonly task: AgentId; readonly title: string; readonly agentType: string; readonly call: string }

export type LineAt = { readonly task: AgentId | undefined; readonly offset: number; readonly length: number; readonly row: string }

export type Step = { readonly transcript: Transcript; readonly at: LineAt; readonly raw: Raw; readonly row: Row | undefined; readonly changes: readonly SessionChange[]; readonly released?: LineAt; readonly holding?: LineAt }

const chunkBytes = 65_536

const tailBytes = 65_536

const wantedRows: readonly string[] = ['"type":"user"', '"type":"assistant"', '"type":"system"', '"type":"custom-title"', '"type":"agent-color"', '"type":"agent-setting"', '"type":"cmod-settings"', '"nested_memory"', '"type":"file"', '"compact_file_reference"', '"edited_text_file"', '"hook_additional_context"', '"plugin_note"', '"queued_command"', '"forkedFrom"']

export function projectsFolder(): string {
  return join(configRoot(), 'projects')
}

export function folderOf(project: string): string {
  return join(projectsFolder(), project.replace(/[^A-Za-z0-9]/g, '-'))
}

export function projectFolders(): string[] {
  return existsSync(projectsFolder()) ? readdirSync(projectsFolder(), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(projectsFolder(), entry.name)) : []
}

export function leadingJson(text: string): unknown {
  let depth = 0
  let isInString = false
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (isInString) {
      if (char === '\\') at += 1
      else if (char === '"') isInString = false
    } else if (char === '"') isInString = true
    else if (char === '{' || char === '[') depth += 1
    else if ((char === '}' || char === ']') && --depth === 0) return parsedRow(text.slice(0, at + 1))
  }
  return undefined
}

function taskTranscripts(main: Transcript): Transcript[] {
  const subagents = join(main.folder, main.session, 'subagents')
  if (!existsSync(subagents)) return []
  return readdirSync(subagents)
    .flatMap((name) => {
      const task = /^agent-(.+)\.jsonl$/.exec(name)?.[1]
      return !AgentId.is(task) ? [] : [{ transcript: { path: join(subagents, name), folder: main.folder, session: main.session, task }, born: statSync(join(subagents, name)).birthtimeMs }]
    })
    .sort((first, second) => first.born - second.born)
    .map(({ transcript }) => transcript)
}

function sessionFolder(session: SessionId, project: string): string | undefined {
  const preferred = folderOf(project)
  return [preferred, ...projectFolders().filter((folder) => folder !== preferred)].find((each) => existsSync(join(each, `${session}.jsonl`)))
}

export function transcriptPaths(session: SessionId, project: string): string[] {
  const folder = existsSync(join(folderOf(project), `${session}.jsonl`)) ? folderOf(project) : sessionFolder(session, project)
  if (folder === undefined) return []
  const main = { path: join(folder, `${session}.jsonl`), folder, session, task: undefined }
  return [main.path, ...taskTranscripts(main).map((transcript) => transcript.path)]
}

export function sessionTranscripts(session: SessionId, project: string): Transcript[] {
  const folder = sessionFolder(session, project)
  if (folder === undefined && session === process.env['CLAUDE_CODE_SESSION_ID']) return []
  if (folder === undefined) throw new Error(`No Claude Code transcript is named ${session}.jsonl under ${projectsFolder()}. cmod sessions list --every-project lists the sessions.`)
  const main = { path: join(folder, `${session}.jsonl`), folder, session, task: undefined }
  return [main, ...taskTranscripts(main)]
}

export function sizeOf(path: string): number {
  return piecesOf(path).reduce((total, piece) => total + piece.to - piece.from, 0)
}

export type SummarizedBoundary = { readonly uuid: string; readonly offset: number }

export type SummarizedSegment = { readonly file: string; readonly from?: SummarizedBoundary; readonly to?: SummarizedBoundary }

export type Summarized = { readonly boundary: string; readonly segments?: readonly SummarizedSegment[] }

export function summarizedFolder(transcript: string): string {
  return join(dirname(transcript), basename(transcript, '.jsonl'))
}

export function readSummarized(transcript: string): Summarized | undefined {
  const path = join(summarizedFolder(transcript), 'summarized.json')
  const read = existsSync(path) ? leadingJson(readFileSync(path, 'utf8')) : undefined
  return isObject(read) && typeof read['boundary'] === 'string' ? (read as Summarized) : undefined
}

export function segmentsOf(summarized: Summarized): readonly SummarizedSegment[] {
  return summarized.segments ?? [{ file: 'summarized.jsonl' }]
}

type Piece = { readonly path: string; readonly from: number; readonly to: number }

const firstBoundaries = new Map<string, { readonly key: string; readonly boundary: SummarizedBoundary | undefined }>()

export function firstBoundaryOf(path: string): SummarizedBoundary | undefined {
  const stat = statSync(path, { throwIfNoEntry: false })
  if (stat === undefined) return undefined
  const key = `${stat.ino}:${stat.birthtimeMs}`
  const known = firstBoundaries.get(path)
  if (known?.key === key && known.boundary !== undefined) return known.boundary
  const boundary = boundaryIn(path, stat.size, () => true)
  firstBoundaries.set(path, { key, boundary })
  return boundary
}

function boundaryIn(path: string, size: number, isWanted: (uuid: string) => boolean): SummarizedBoundary | undefined {
  let boundary: SummarizedBoundary | undefined
  readFileLines(path, 0, size, 0, (line) => {
    const row = line.bytes.includes(boundaryMarker) ? parsedRow(line.bytes.toString('utf8')) : undefined
    if (row?.['subtype'] !== 'compact_boundary' || typeof row['uuid'] !== 'string' || !isWanted(row['uuid'])) return true
    boundary = { offset: line.offset, uuid: row['uuid'] }
    return false
  })
  return boundary
}

const boundaryMarker = Buffer.from('"compact_boundary"')

const placedBoundaries = new Map<string, number | undefined>()

function offsetOf(path: string, boundary: SummarizedBoundary): number | undefined {
  const stat = statSync(path, { throwIfNoEntry: false })
  if (stat === undefined) return undefined
  const key = `${path}:${stat.ino}:${stat.size}:${boundary.uuid}`
  if (placedBoundaries.has(key)) return placedBoundaries.get(key)
  const offset = isBoundaryAt(path, boundary) ? boundary.offset : boundaryIn(path, stat.size, (uuid) => uuid === boundary.uuid)?.offset
  placedBoundaries.set(key, offset)
  return offset
}

function isBoundaryAt(path: string, boundary: SummarizedBoundary): boolean {
  const descriptor = openSync(path, 'r')
  try {
    const before = Buffer.alloc(1)
    if (boundary.offset > 0 && (readSync(descriptor, before, 0, 1, boundary.offset - 1) !== 1 || before[0] !== 10)) return false
    const bytes = Buffer.alloc(boundaryProbeBytes)
    const count = readSync(descriptor, bytes, 0, bytes.length, boundary.offset)
    const end = bytes.subarray(0, count).indexOf(10)
    const line = bytes.subarray(0, end < 0 ? count : end)
    return line.includes(boundaryMarker) && line.includes(`"uuid":"${boundary.uuid}"`)
  } finally {
    closeSync(descriptor)
  }
}

const boundaryProbeBytes = 262_144

export function piecesOf(path: string): Piece[] {
  const size = existsSync(path) ? statSync(path).size : 0
  const whole = [{ path, from: 0, to: size }]
  const summarized = readSummarized(path)
  if (summarized === undefined) return whole
  const segments = segmentsOf(summarized)
  const first = firstBoundaryOf(path)
  const isLanded = first?.uuid === summarized.boundary
  const settled = isLanded ? segments : segments.slice(0, -1)
  const pending = segments.at(-1)?.from
  const start = isLanded ? first.offset : pending === undefined ? 0 : offsetOf(path, pending)
  if (settled.length === 0 || start === undefined) return whole
  const folder = summarizedFolder(path)
  const pieces = settled.flatMap((segment): Piece[] => {
    const file = join(folder, segment.file)
    const held = statSync(file, { throwIfNoEntry: false })?.size
    const from = segment.from === undefined ? 0 : offsetOf(file, segment.from)
    const to = segment.to === undefined ? held : offsetOf(file, segment.to)
    return held === undefined || from === undefined || to === undefined ? [] : [{ path: file, from, to }]
  })
  return [...pieces, { path, from: start, to: Math.max(size, start) }]
}

export function stepThrough(conversation: Conversation, transcripts: readonly Transcript[], offsets: ReadonlyMap<string, number>, onStep: (step: Step) => void, { held, limit = Number.POSITIVE_INFINITY }: { readonly held?: LineAt; readonly limit?: number } = {}): { readonly reached: ReadonlyMap<string, number>; readonly isEnded: boolean } {
  const isStarted = (task: string) => conversation.state.tasks[task] !== undefined
  const started = new Set(Object.keys(conversation.state.tasks))
  const metas = metasOf(transcripts.filter((transcript) => transcript.task !== undefined && !started.has(transcript.task)))
  const reached = new Map<string, number>()
  let holding = held
  let left = limit
  for (const transcript of transcripts) {
    const { task } = transcript
    let isSummaryDue = false
    reached.set(
      transcript.path,
      readLines(transcript.path, offsets.get(transcript.path) ?? 0, sizeOf(transcript.path), (line) => {
        left -= line.length + 1
        const raw = wantedRow(line)
        if (raw === undefined) return left > 0 || isSummaryDue
        if (task === undefined && raw['type'] === 'agent-setting' && typeof raw['agentSetting'] === 'string') conversation.changeAgentType(raw['agentSetting'])
        const row = rowOfLine(raw)
        const changes: SessionChange[] = []
        const released = holding
        if (row !== undefined) {
          if (task !== undefined && !started.has(task) && !isStarted(task)) changes.push(...conversation.startSubagent(taskData([...metas.values()].find((meta) => meta.task === task) ?? { task, title: '', agentType: 'general-purpose', call: '' }, row.at, transcript.session)))
          if (task !== undefined) started.add(task)
          const added = conversation.add(row, task)
          changes.push(...added)
          for (const change of added) {
            const meta = change.type === Message && change.message.type === ToolCall ? metas.get(change.message.callId) : undefined
            if (meta !== undefined && !isStarted(meta.task)) changes.push(...conversation.startSubagent(taskData(meta, row.at, transcript.session, task)))
          }
          if (row.type === 'system' && row.name === 'compact_boundary') isSummaryDue = true
          else if (row.type === 'assistant' || (row.type === 'user' && !row.isMeta)) isSummaryDue = false
        }
        const at = { task, offset: line.offset, length: line.length, row: typeof raw['uuid'] === 'string' ? raw['uuid'] : '' }
        if (conversation.held === undefined) holding = undefined
        else if (conversation.held.id === raw['uuid']) holding = at
        onStep({ transcript, at, raw, row, changes, ...(released === undefined ? {} : { released }), ...(holding === undefined ? {} : { holding }) })
        return left > 0 || isSummaryDue
      }),
    )
    if (left <= 0) return { reached, isEnded: false }
  }
  return { reached, isEnded: true }
}

const readMetas = new Map<string, Meta>()

function metasOf(tasks: readonly Transcript[]): Map<string, Meta> {
  const metas = new Map<string, Meta>()
  for (const { path, task } of tasks) {
    const metaPath = path.replace(/\.jsonl$/, '.meta.json')
    const meta = task === undefined ? undefined : (readMetas.get(metaPath) ?? metaIn(metaPath, task))
    if (meta === undefined) continue
    readMetas.set(metaPath, meta)
    metas.set(meta.call, meta)
  }
  return metas
}

function metaIn(path: string, task: AgentId): Meta | undefined {
  const meta = existsSync(path) ? parsedRow(readFileSync(path, 'utf8')) : undefined
  if (typeof meta?.['toolUseId'] !== 'string') return undefined
  return { task, title: typeof meta['description'] === 'string' ? meta['description'] : '', agentType: typeof meta['agentType'] === 'string' ? meta['agentType'] : 'general-purpose', call: meta['toolUseId'] }
}

function taskData(meta: Meta, at: string, session: SessionId, parent?: AgentId): TaskData {
  return { id: meta.task, title: meta.title, ...ownerOfSpawn(meta.agentType, session), openedBy: meta.call, openedAt: at, ...(parent === undefined ? {} : { parent }) }
}

function readLines(path: string, from: number, to: number, onLine: (line: Line) => boolean): number {
  if (from >= to) return from
  let base = 0
  let reached = from
  for (const piece of piecesOf(path)) {
    const length = piece.to - piece.from
    const start = Math.max(from, base)
    const end = Math.min(to, base + length)
    if (start < end) {
      const reading = { isStopped: false }
      const ended = readFileLines(piece.path, piece.from + start - base, piece.from + end - base, base - piece.from, (line) => {
        reading.isStopped = !onLine(line)
        return !reading.isStopped
      })
      reached = ended + base - piece.from
      if (reading.isStopped) return reached
    }
    base += length
  }
  return reached
}

export function readFileLines(path: string, from: number, to: number, shift: number, onLine: (line: Line) => boolean): number {
  if (from >= to) return from
  const descriptor = openSync(path, 'r')
  const chunk = Buffer.alloc(chunkBytes)
  let carry = Buffer.alloc(0)
  let carried = 0
  const keep = (piece: Buffer) => {
    if (carried + piece.length > carry.length) {
      const grown = Buffer.alloc(Math.max(carry.length * 2, carried + piece.length))
      carry.copy(grown, 0, 0, carried)
      carry = grown
    }
    carried += piece.copy(carry, carried)
  }
  let lineStart = from
  let read = from
  try {
    while (read < to) {
      const count = readSync(descriptor, chunk, 0, Math.min(chunkBytes, to - read), read)
      if (count === 0) break
      read += count
      const bytes = chunk.subarray(0, count)
      let start = 0
      for (let stop = bytes.indexOf(10); stop >= 0; stop = bytes.indexOf(10, start)) {
        if (carried > 0) keep(bytes.subarray(start, stop))
        const line = carried > 0 ? carry.subarray(0, carried) : bytes.subarray(start, stop)
        carried = 0
        const offset = lineStart + shift
        lineStart += line.length + 1
        start = stop + 1
        if (line.length > 1 && !onLine({ bytes: line, offset, length: line.length })) return lineStart
      }
      if (start < count) keep(bytes.subarray(start))
    }
  } finally {
    closeSync(descriptor)
  }
  return lineStart
}

function wantedRow(line: Line): Raw | undefined {
  return wantedRows.some((marker) => line.bytes.includes(marker)) ? parsedRow(line.bytes.toString('utf8')) : undefined
}

export type Facts = { readonly title: string | null; readonly customTitle: string | null; readonly model: string | null; readonly modelChoice: string | null; readonly color: string | null; readonly agentType: string | null; readonly agentChoice: string | null; readonly effort: string | null; readonly cwd: string | null; readonly forkedFrom: string | null }

export const noFacts: Facts = { title: null, customTitle: null, model: null, modelChoice: null, color: null, agentType: null, agentChoice: null, effort: null, cwd: null, forkedFrom: null }

const syntheticModel = '<synthetic>'

export function factsAfter(facts: Facts, session: SessionId, raw: Raw, row: Row | undefined): Facts {
  const told = (type: string, key: string) => (raw['type'] === type && typeof raw[key] === 'string' ? { found: raw[key] } : undefined)
  const forked = isObject(raw['forkedFrom']) ? raw['forkedFrom']['sessionId'] : undefined
  const chose = row?.type === 'user' ? choiceIn(row.content) : undefined
  return {
    title: facts.title ?? (row === undefined ? null : titleIn(row)),
    customTitle: told('custom-title', 'customTitle')?.found ?? facts.customTitle,
    model: row?.type === 'assistant' && row.model !== undefined && row.model !== syntheticModel ? row.model : facts.model,
    modelChoice: chose?.model ?? told(settingsRow, 'model')?.found ?? facts.modelChoice,
    color: told('agent-color', 'agentColor')?.found ?? facts.color,
    agentType: told('agent-setting', 'agentSetting')?.found ?? facts.agentType,
    agentChoice: told(settingsRow, 'agentType')?.found ?? facts.agentChoice,
    effort: chose?.effort ?? told(settingsRow, 'effort')?.found ?? facts.effort,
    cwd: typeof raw['cwd'] === 'string' ? raw['cwd'] : facts.cwd,
    forkedFrom: typeof forked === 'string' && forked !== session ? forked : facts.forkedFrom,
  }
}

function titleIn(row: Row): string | null {
  for (const message of messagesOf(row, false)) {
    if (message.type === Command && message.name !== '' && row.type === 'user') return `${message.name} ${message.args}`.trim()
    if (message.type === Prompt && message.from.type === Person && firstLine(message.text) !== '') return firstLine(message.text)
  }
  return null
}

const personChoice = /^<command-name>\/(model|effort)<\/command-name>[\s\S]*?<command-args>([^<]+)<\/command-args>/

function choiceIn(content: readonly unknown[]): { readonly model?: string; readonly effort?: string } {
  const [first] = content
  const [, setting, value] = isObject(first) && typeof first['text'] === 'string' ? (personChoice.exec(first['text']) ?? []) : []
  return setting === undefined || value === undefined ? {} : { [setting]: value.trim() }
}

export function taskOf(options: Readonly<Record<string, unknown>>): { readonly task?: SubagentId } {
  return options['task'] === undefined ? {} : { task: SubagentId.parse(options['task']) }
}

export function text(key: string, options: Readonly<Record<string, unknown>>): Readonly<Record<string, string>> {
  return typeof options[key] === 'string' ? { [key]: options[key] } : {}
}

export function count(key: string, options: Readonly<Record<string, unknown>>): Readonly<Record<string, number>> {
  return typeof options[key] === 'number' ? { [key]: options[key] } : {}
}

export function readUsage(request: { readonly session: SessionId; readonly project: string; readonly task?: SubagentId }): Usage {
  const transcripts = sessionTranscripts(request.session, request.project)
  const transcript = transcripts.find((each) => each.task === request.task)
  if (transcript === undefined) throw new Error(`Session ${request.session} has no task ${request.task ?? ''}.`)
  const size = sizeOf(transcript.path)
  let usage: Usage | undefined
  let tail = Math.max(0, size - tailBytes)
  while (usage === undefined) {
    let isPartial = tail > 0
    readLines(transcript.path, tail, size, (line) => {
      const raw = isPartial ? undefined : parsedRow(line.bytes.toString('utf8'))
      isPartial = false
      usage = usageOfRow(raw) ?? usage
      return true
    })
    if (tail === 0) break
    tail = Math.max(0, tail - tailBytes)
  }
  return usage ?? { model: '', contextWindow: {} }
}

export function usageOfRow(raw: Raw | undefined): Usage | undefined {
  const message = raw?.['type'] === 'assistant' && isObject(raw['message']) ? raw['message'] : undefined
  const counts = message !== undefined && isObject(message['usage']) ? message['usage'] : undefined
  if (message === undefined || counts === undefined || typeof message['model'] !== 'string' || message['model'] === '<synthetic>') return undefined
  const count = (key: string) => (typeof counts[key] === 'number' ? counts[key] : 0)
  return { model: message['model'], contextWindow: { tokenCount: count('input_tokens') + count('cache_creation_input_tokens') + count('cache_read_input_tokens') + count('output_tokens') } }
}

export function savedGoal(owner: SubagentId): string | undefined {
  const path = join(dataFolder(storeFolder(process.env), 'cmod'), 'goals', `${owner}.txt`)
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined
}

export type Place = { readonly task: string; readonly offset: number; readonly length: number; readonly part: number; readonly call?: number }

export type PlaceReader = { messageAt(place: Place): Unplaced | undefined; close(): void }

export function placeReader(transcripts: readonly Transcript[]): PlaceReader {
  const paths = new Map(transcripts.map(({ path, task }) => [task ?? '', path]))
  const pieces = new Map<string, readonly (Piece & { readonly base: number })[]>()
  const descriptors = new Map<string, number>()
  const parsed = new Map<string, readonly Unplaced[]>()
  const piecesIn = (task: string) => {
    const known = pieces.get(task)
    if (known !== undefined) return known
    const path = paths.get(task)
    let base = 0
    const placed = (path === undefined ? [] : piecesOf(path)).map((piece) => {
      const each = { ...piece, base }
      base += piece.to - piece.from
      return each
    })
    pieces.set(task, placed)
    return placed
  }
  const read = (task: string, from: number, to: number): Buffer => {
    const buffer = Buffer.alloc(Math.max(0, to - from))
    let end = 0
    for (const piece of piecesIn(task)) {
      const start = Math.max(from, piece.base)
      const stop = Math.min(to, piece.base + piece.to - piece.from)
      if (start >= stop) continue
      if (!descriptors.has(piece.path)) descriptors.set(piece.path, openSync(piece.path, 'r'))
      end = start - from + readSync(descriptors.get(piece.path) as number, buffer, start - from, stop - start, piece.from + start - piece.base)
    }
    return buffer.subarray(0, end)
  }
  const lineFrom = (task: string, offset: number): string => {
    for (let length = chunkBytes; ; length *= 4) {
      const bytes = read(task, offset, offset + length)
      const end = bytes.indexOf(10)
      if (end >= 0 || bytes.length < length) return bytes.toString('utf8', 0, end < 0 ? bytes.length : end)
    }
  }
  const messagesIn = (task: string, offset: number, length?: number): readonly Unplaced[] => {
    const key = `${task}:${offset}`
    const known = parsed.get(key)
    if (known !== undefined) return known
    const raw = parsedRow(length === undefined ? lineFrom(task, offset) : read(task, offset, offset + length).toString('utf8'))
    const row = raw === undefined ? undefined : rowOfLine(raw)
    const messages = row === undefined ? [] : messagesOf(row, task !== '')
    parsed.set(key, messages)
    return messages
  }
  const callIn = (messages: readonly Unplaced[], callId: string) => messages.find((message): message is Unplaced<ToolCall> => message.type === ToolCall && message.callId === callId)
  const callBefore = (task: string, before: number, callId: string): Unplaced<ToolCall> | undefined => {
    const mark = Buffer.from(`"id":"${callId}"`)
    for (let end = before; end > 0; ) {
      const from = Math.max(0, end - lookbackBytes)
      const bytes = read(task, from, end)
      for (let found = bytes.lastIndexOf(mark); found >= 0; found = found === 0 ? -1 : bytes.lastIndexOf(mark, found - 1)) {
        const call = callIn(messagesIn(task, lineStart(task, from + found)), callId)
        if (call !== undefined) return call
      }
      end = from === 0 ? 0 : from + mark.length - 1
    }
    return undefined
  }
  const lineStart = (task: string, within: number): number => {
    for (let end = within; end > 0; ) {
      const from = Math.max(0, end - chunkBytes)
      const found = read(task, from, end).lastIndexOf(10)
      if (found >= 0) return from + found + 1
      end = from
    }
    return 0
  }
  return {
    messageAt({ task, offset, length, part, call }) {
      const message = messagesIn(task, offset, length)[part]
      if (message?.type !== ToolResult) return message
      const called = (call === undefined ? undefined : callIn(messagesIn(task, call), message.callId)) ?? callBefore(task, offset, message.callId)
      return called === undefined ? message : { ...message, name: called.name, input: called.input, cwd: called.cwd }
    },
    close() {
      for (const descriptor of descriptors.values()) closeSync(descriptor)
    },
  }
}

const lookbackBytes = 1_048_576

function parsedRow(line: string): Raw | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return isObject(value) ? value : undefined
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

export function transcriptText(path: string): string {
  return piecesOf(path)
    .map((piece) => {
      const descriptor = openSync(piece.path, 'r')
      try {
        const buffer = Buffer.alloc(piece.to - piece.from)
        readSync(descriptor, buffer, 0, buffer.length, piece.from)
        return buffer.toString('utf8')
      } finally {
        closeSync(descriptor)
      }
    })
    .join('')
}
