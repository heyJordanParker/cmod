import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NativeId, sessionOfNative, type SessionId } from '@cmodjs/core/src/ids.js'
import { claudeCodeHarness, isObject } from '@cmodjs/core/src/records.js'
import { Message, type Unplaced } from '@cmodjs/core/src/session/context/turn/message/message.js'
import { ToolCall } from '@cmodjs/core/src/session/context/turn/message/tool-call.js'
import { ToolResult } from '@cmodjs/core/src/session/context/turn/message/tool-result.js'
import { createConversation, emptyConversation, metadataOf, type ConversationState } from '@cmodjs/core/src/session/conversation.js'
import { UsageChange, type ChangePage, type HeldSession, type PageRequest, type PlacedChange, type SessionFacts } from '@cmodjs/core/src/session/session.js'
import { factsAfter, noFacts, placeReader, projectFolders, savedGoal, sessionTranscripts, sizeOf, stepThrough, transcriptPaths, usageOfRow, type Facts, type LineAt, type Place, type Step, type Transcript } from './transcripts.js'

export type Handover = { readonly files: readonly { readonly path: string; readonly offset: number }[]; readonly state: ConversationState; readonly session: SessionFacts; readonly messages: string }

type Kept = {
  readonly offsets: Readonly<Record<string, number>>
  readonly state: ConversationState
  readonly facts: Facts
  readonly calls: Readonly<Record<string, number>>
  readonly held?: LineAt
}

const readsVersion = 1

const pageBytes = 2_097_152

const transcriptName = /^(.+)\.jsonl$/

const subagentName = /^agent-(.+)\.jsonl$/

export function sessions(): HeldSession[] {
  const found = new Map<NativeId, string>()
  for (const folder of projectFolders()) {
    for (const name of readdirSync(folder)) {
      const native = transcriptName.exec(name)?.[1]
      if (!NativeId.is(native) || found.has(native)) continue
      const subagents = join(folder, native, 'subagents')
      const files = [join(folder, name), ...(existsSync(subagents) ? readdirSync(subagents).filter((each) => subagentName.test(each)).map((each) => join(subagents, each)) : [])]
      const seen = files.map((path) => {
        const stat = statSync(path, { throwIfNoEntry: false })
        return stat === undefined ? '' : `${stat.size}:${stat.mtimeMs}`
      })
      found.set(native, Bun.hash(seen.join()).toString(36))
    }
  }
  return [...found].map(([native, revision]) => ({ native, revision }))
}

function transcriptsOf(native: string): Transcript[] {
  return sessionTranscripts(sessionOf(native), '')
}

function sessionOf(native: string): SessionId {
  return sessionOfNative({ harness: claudeCodeHarness, id: NativeId.parse(native) })
}

export function changes(native: string, { after }: { readonly after: string | null }, folder: string, limit = pageBytes): ChangePage {
  const transcripts = transcriptsOf(native)
  const handed = after?.startsWith('{') === true ? (JSON.parse(after) as Handover) : undefined
  const kept = handed !== undefined ? keptFrom(handed, transcripts) : after === null ? undefined : keptAt(folder, native, after)
  const start = kept !== undefined && isReadOn(kept, transcripts) ? kept : undefined
  const { page, next } = readOn(sessionOf(native), transcripts, start, limit)
  const cursor = cursorOf(next)
  keep(folder, native, cursor, next, after)
  return { ...page, cursor, isRestart: after !== null && start === undefined, ...(handed === undefined ? {} : { places: placesOf(handed) }) }
}

// What a conversation resumes from: the state after the last page, the agent a person chose, and the goal cmod saved.
export function state(native: string): ConversationState | null {
  const session = sessionOf(native)
  if (transcriptPaths(session, '').length === 0) return null
  const transcripts = transcriptsOf(native)
  let kept: Kept | undefined
  for (let isLast = false; !isLast; ) {
    const { page, next } = readOn(session, transcripts, kept, pageBytes)
    kept = next
    isLast = page.isLast
  }
  const goal = savedGoal(session)
  const chosen = kept?.facts.agentChoice
  return { ...(kept?.state ?? emptyConversation(session)), ...(chosen === null || chosen === undefined ? {} : { agentType: chosen }), ...(goal === undefined ? {} : { goal }) }
}

function readOn(session: SessionId, transcripts: readonly Transcript[], start: Kept | undefined, limit: number): { readonly page: Pick<ChangePage, 'changes' | 'requests' | 'session' | 'isLast'>; readonly next: Kept } {
  const conversation = createConversation(start?.state ?? emptyConversation(session))
  const offsets = new Map(transcripts.map(({ path, task }) => [path, start?.offsets[task ?? ''] ?? 0]))
  const calls = new Map(Object.entries(start?.calls ?? {}))
  const placed: PlacedChange[] = []
  const requests: PageRequest[] = []
  let facts = start?.facts ?? noFacts
  let held = start?.held
  const { reached, isEnded } = stepThrough(
    conversation,
    transcripts,
    offsets,
    (step) => {
      if (step.at.task === undefined) facts = factsAfter(facts, session, step.raw, step.row)
      const request = requestOf(step)
      if (request !== undefined) requests.push(request)
      for (const change of step.changes) {
        if (change.type !== Message) {
          placed.push({ change, place: null })
          continue
        }
        const { message } = change
        const { released } = step
        const isReleased = released !== undefined && isOf(message.id, released.row)
        const at = isReleased ? released : step.at
        const call = message.type === ToolResult ? calls.get(message.callId) : undefined
        if (message.type === ToolCall) calls.set(message.callId, at.offset)
        if (message.type === ToolResult) calls.delete(message.callId)
        const place = placeText({ task: at.task ?? '', offset: at.offset, length: at.length, part: message.id === at.row ? 0 : Number(message.id.slice(at.row.length + 1)), ...(call === undefined ? {} : { call }) })
        placed.push({ change, place })
      }
      const usage = step.at.task === undefined && step.changes.length > 0 ? usageOfRow(step.raw) : undefined
      if (usage !== undefined) placed.push({ change: { type: UsageChange, usage }, place: null })
      held = step.holding
    },
    { limit, ...(held === undefined ? {} : { held }) },
  )
  return {
    page: { changes: placed, requests, session: sessionFacts(facts, conversation.state, session), isLast: isEnded },
    next: {
      offsets: Object.fromEntries(transcripts.map(({ path, task }) => [task ?? '', reached.get(path) ?? offsets.get(path) ?? 0])),
      state: conversation.state,
      facts,
      calls: Object.fromEntries(calls),
      ...(held === undefined ? {} : { held }),
    },
  }
}

function isOf(message: string, row: string): boolean {
  return message === row || message.startsWith(`${row}:`)
}

function requestOf({ at, raw }: Step): PageRequest | undefined {
  const message = raw['type'] === 'assistant' && raw['forkedFrom'] === undefined && isObject(raw['message']) ? raw['message'] : undefined
  const usage = usageOfRow(raw)
  if (message === undefined || usage === undefined || typeof message['id'] !== 'string' || typeof raw['timestamp'] !== 'string') return undefined
  const counts = message['usage'] as Readonly<Record<string, unknown>>
  const count = (key: string, of = counts) => (typeof of[key] === 'number' ? of[key] : 0)
  const written = isObject(counts['cache_creation']) ? counts['cache_creation'] : {}
  return { id: message['id'], at: raw['timestamp'], ...(at.task === undefined ? {} : { task: at.task }), model: usage.model, kind: at.task === undefined ? 'turn' : 'subagent', input: count('input_tokens'), output: count('output_tokens'), cacheRead: count('cache_read_input_tokens'), cacheCreation: count('cache_creation_input_tokens'), cacheCreationHour: count('ephemeral_1h_input_tokens', written), isFast: counts['speed'] === 'fast', costUsd: null, durationMs: null }
}

function sessionFacts({ title, customTitle, model, modelChoice, color, agentType, agentChoice, effort, cwd, forkedFrom }: Facts, state: ConversationState, session: SessionId): SessionFacts {
  return { title: customTitle ?? title, model: modelChoice ?? model, color: color === 'default' ? null : color, agentType: agentChoice ?? agentType, effort, cwd, forkedFrom: forkedFrom === null ? null : NativeId.parse(forkedFrom), metadata: metadataOf(state), goal: savedGoal(session) ?? state.goal ?? null }
}

function isReadOn(kept: Kept, transcripts: readonly Transcript[]): boolean {
  const paths = new Map(transcripts.map(({ path, task }) => [task ?? '', path]))
  return Object.entries(kept.offsets).every(([task, offset]) => {
    const path = paths.get(task)
    return offset === 0 || (path !== undefined && sizeOf(path) >= offset)
  })
}

function placeText({ task, offset, length, part, call }: Place): string {
  return [task, offset, length, part, ...(call === undefined ? [] : [call])].join(':')
}

const placePattern = /^([^:]*):(\d+):(\d+):(\d+)(?::(\d+))?$/

export function placeIn(text: string): Place | undefined {
  const [, task, offset, length, part, call] = placePattern.exec(text) ?? []
  return task === undefined ? undefined : { task, offset: Number(offset), length: Number(length), part: Number(part), ...(call === undefined ? {} : { call: Number(call) }) }
}

export function messages(native: string, places: readonly string[]): (Unplaced | null)[] {
  const reader = placeReader(transcriptsOf(native))
  try {
    return places.map((text) => {
      const place = placeIn(text)
      return place === undefined ? null : (reader.messageAt(place) ?? null)
    })
  } finally {
    reader.close()
  }
}

function taskOf(path: string): string {
  return subagentName.exec(path.slice(path.lastIndexOf('/') + 1))?.[1] ?? ''
}

function keptFrom({ files, state, session }: Handover, transcripts: readonly Transcript[]): Kept {
  const offsets = new Map(files.map(({ path, offset }) => [taskOf(path), offset]))
  return { offsets: Object.fromEntries(transcripts.map(({ task }) => [task ?? '', offsets.get(task ?? '') ?? 0])), state, facts: { ...noFacts, ...session }, calls: {} }
}

function placesOf({ files, messages: held }: Handover): string {
  const tasks = files.map(({ path }) => taskOf(path))
  return held === '' ? '' : held.split('\n').map((line) => {
    const at = line.indexOf(':')
    return `${tasks[Number(line.slice(0, at))]}${line.slice(at)}`
  }).join('\n')
}

function cursorOf({ offsets, held }: Kept): string {
  return `${readsVersion}-${offsets[''] ?? 0}-${Bun.hash(JSON.stringify([offsets, held?.offset])).toString(36)}`
}

const cursorPattern = new RegExp(`^${readsVersion}-\\d+-[0-9a-z]+$`)

let last: { readonly path: string; readonly kept: Kept } | undefined

function keptAt(folder: string, native: string, cursor: string): Kept | undefined {
  if (!cursorPattern.test(cursor)) return undefined
  const path = keptPath(folder, native, cursor)
  if (!existsSync(path)) return undefined
  return last?.path === path ? last.kept : (JSON.parse(Buffer.from(Bun.zstdDecompressSync(readFileSync(path))).toString('utf8')) as Kept)
}

function keptPath(folder: string, native: string, cursor: string): string {
  return join(folder, native, `${cursor}.json.zst`)
}

function keep(folder: string, native: string, cursor: string, kept: Kept, asked: string | null): void {
  const path = keptPath(folder, native, cursor)
  if (!existsSync(path)) {
    mkdirSync(join(folder, native), { recursive: true })
    writeFileSync(`${path}.next`, Bun.zstdCompressSync(Buffer.from(JSON.stringify(kept)), { level: 1 }))
    renameSync(`${path}.next`, path)
  }
  last = { path, kept }
  const wanted = new Set([cursor, asked].map((each) => `${each}.json.zst`))
  for (const name of readdirSync(join(folder, native))) if (!wanted.has(name)) rmSync(join(folder, native, name))
}

export function forgetDeleted(folder: string, natives: readonly string[] | undefined): void {
  const kept = natives ?? (existsSync(folder) ? readdirSync(folder) : [])
  const projects = projectFolders()
  for (const native of kept) {
    if (NativeId.is(native) && !projects.some((project) => existsSync(join(project, `${native}.jsonl`)))) rmSync(join(folder, native), { recursive: true, force: true })
  }
}
