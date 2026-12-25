import { expect } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { SessionId } from '@cmodjs/core/src/ids.js'
import { openHistory, openIndex, type History, type HistoryIndex, type Steps } from '../src/history.js'
import { NotHeld, type HeldSource, type Source } from '../src/source.js'
import { changes, messages, sessions } from './claude-code/reads.js'
import { openShards } from '../src/shards.js'
import { cmodWith as cmodWithHere, startCmod, writeFiles } from './cmod.js'

export const [s1, s2] = [SessionId.parse('s1'), SessionId.parse('s2')]

export const defaultRelease = { idleAfterMs: 86_400_000, holdWhileShownMs: 90_000, maxBackgroundHoldMs: 14_400_000, restingAfterMs: 300_000 }

export const serves = new Map<string, ReturnType<typeof startCmod>>()

export async function stopServes(): Promise<void> {
  const stopped = [...serves.values()]
  serves.clear()
  for (const serving of stopped) serving.child.kill()
  await Promise.all(stopped.map((serving) => serving.done))
}

export const served = (home: string, args: readonly string[]) => {
  if (args[0] !== 'sessions' && args[0] !== 'history') return Promise.resolve()
  const serving = serves.get(home) ?? startCmod(home, 'serve')
  serves.set(home, serving)
  return serving.firstLine()
}

export const outside = { CLAUDE_CODE_SESSION_ID: '' }

export const cmod = async (home: string, ...args: string[]) => {
  await served(home, args)
  return cmodWithHere(home, outside, ...args)
}

export const cmodWith = async (home: string, env: Record<string, string>, ...args: string[]) => {
  await served(home, args)
  return cmodWithHere(home, { ...outside, ...env }, ...args)
}

export const at = (second: number, day = 11) => `2026-10-${String(day).padStart(2, '0')}T10:00:${String(second).padStart(2, '0')}.000Z`

export const lines = (rows: readonly object[]) => rows.map((row) => `${JSON.stringify(row)}\n`).join('')

export const projectFolder = (project: string) => `.claude/projects/${project.replace(/[^A-Za-z0-9]/g, '-')}`

export const ids = (found: unknown) => (found as { id: string }[]).map((message) => message.id)

export const storedRows = (store: string, session: string) => {
  const folder = join(store, 'cmod/history')
  if (!existsSync(folder)) return []
  return readdirSync(folder).flatMap((device) => {
    const shards = openShards(join(folder, device))
    try {
      return shards.weeks().flatMap((week) => shards.shard(week).query<{ id: string; row: number }, [string]>("select m.id, m.row from messages m join names s on s.id = m.session join names t on t.id = m.task where s.name = ? and t.name = '' order by m.row").all(session))
    } finally {
      shards.close()
    }
  })
}

export const storedIds = (store: string, session: string) => storedRows(store, session).map((row) => row.id)

export function conversation(project: string) {
  return [
    { type: 'user', uuid: 'u1', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Rename the tree pane' } },
    { type: 'assistant', uuid: 'a1', timestamp: at(1), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'I will find it first.' }, { type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { prompt: 'find the pane file' } }] } },
    { type: 'user', uuid: 'r1', timestamp: at(5), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'found src/panes/tree.tsx' }] } },
    { type: 'user', uuid: 'p1', timestamp: at(6), origin: { kind: 'plugin', name: 'demo' }, message: { role: 'user', content: 'Switch to build mode' } },
    { type: 'custom-title', customTitle: 'Tree pane rename', sessionId: 's1' },
  ]
}

export async function writeHistory(home: string): Promise<{ project: string; other: string }> {
  const project = join(home, 'work/app')
  const other = join(home, 'work/site')
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines(conversation(project)),
    [`${projectFolder(project)}/s1/subagents/agent-a7.jsonl`]: lines([{ type: 'user', uuid: 'x1', timestamp: at(2), message: { role: 'user', content: 'find the pane file' } }]),
    [`${projectFolder(project)}/s1/subagents/agent-a7.meta.json`]: JSON.stringify({ agentType: 'explorer', description: 'Find the pane', toolUseId: 'toolu_1' }),
    [`${projectFolder(project)}/s0.jsonl`]: lines([{ type: 'user', uuid: 'o1', timestamp: at(0, 1), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Add the tree pane' } }]),
    [`${projectFolder(other)}/s9.jsonl`]: lines([{ type: 'user', uuid: 'w1', timestamp: at(30), cwd: other, origin: { kind: 'scheduled-trigger' }, message: { role: 'user', content: 'Rename the deploy job' } }]),
  })
  return { project, other }
}

export function writeLockOn(home: string): History {
  const before = process.env['XDG_DATA_HOME']
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  try {
    const holder = openHistory()
    holder.catalog.exec('begin immediate')
    return holder
  } finally {
    if (before === undefined) delete process.env['XDG_DATA_HOME']
    else process.env['XDG_DATA_HOME'] = before
  }
}

// cmod serve answers a list only once its own sweep is done, so a test that changes the files after it ran starts from a quiet serve.
export const indexed = async (home: string) => {
  const result = await cmod(home, 'sessions', 'index')
  await cmod(home, 'sessions', 'list', '--running', '--json')
  return result
}

export const json = async (home: string, ...args: string[]): Promise<unknown> => {
  const result = await cmod(home, 'sessions', ...args, '--json')
  expect(result.stderr).toBe('')
  return JSON.parse(result.stdout)
}

export function firstTurn() {
  return { id: 'u1', type: 'prompt', at: at(0), session: 's1', context: 1, turn: 'u1', text: 'Rename the tree pane', from: { type: 'person' }, images: [] }
}

export function mainMessages(project: string) {
  return [
    firstTurn(),
    { id: 'a1:0', type: 'reply', at: at(1), session: 's1', context: 1, turn: 'u1', text: 'I will find it first.' },
    { id: 'a1:1', type: 'toolCall', at: at(1), session: 's1', context: 1, turn: 'u1', callId: 'toolu_1', name: 'Agent', input: { prompt: 'find the pane file' }, cwd: project, files: { read: [], changed: [] } },
    { id: 'r1', type: 'toolResult', at: at(5), session: 's1', context: 1, turn: 'u1', callId: 'toolu_1', name: 'Agent', input: { prompt: 'find the pane file' }, cwd: project, files: { read: [], changed: [] }, images: [], loadedTools: [], output: 'found src/panes/tree.tsx', isError: false },
    { id: 'p1', type: 'prompt', at: at(6), session: 's1', context: 1, turn: 'p1', text: 'Switch to build mode', from: { type: 'mod', name: 'demo' }, images: [] },
  ]
}

// What the index reads in a test: the sessions of the test adapter, which reads the transcripts of the home.
export function adapterSource(home: string): Source {
  const reads = join(home, 'reads')
  const held = (native: string) => {
    if (!sessions().some((each) => each.native === native)) throw new NotHeld(`No adapter holds ${native}.`)
  }
  return {
    sessions: () => sessions(),
    changes: (native, after) => {
      held(native)
      return changes(native, { after }, reads)
    },
    messages: (native, places) => {
      held(native)
      return messages(native, places)
    },
  }
}

const asynchronous = (source: Source): HeldSource => ({
  sessions: async () => source.sessions(),
  holds: async (session) => source.sessions().some(({ native }) => native === session),
  changes: async (native, after) => source.changes(native, after),
  messages: async (native, places) => source.messages(native, places),
})

export async function inHome<Result>(home: string, run: () => Promise<Result> | Result): Promise<Result> {
  const before = { home: process.env['HOME'], data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['HOME'] = home
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    return await run()
  } finally {
    for (const [name, value] of [['HOME', before.home], ['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

export const withIndex = <Result>(home: string, run: (index: HistoryIndex) => Promise<Result>, options: { readonly waitMs?: number; readonly watching?: (source: Source) => Source } = {}): Promise<Result> =>
  inHome(home, async () => {
    const index = openIndex({ source: asynchronous((options.watching ?? ((source) => source))(adapterSource(home))), ...(options.waitMs === undefined ? {} : { waitMs: options.waitMs }) })
    try {
      return await run(index)
    } finally {
      await index.close()
    }
  })

export const withHistory = <Result>(home: string, run: (history: History) => Promise<Result> | Result, options: { readonly isInMemory?: boolean; readonly steps?: Steps } = { isInMemory: true }): Promise<Result> =>
  inHome(home, async () => {
    const history = openHistory({ ...options, source: adapterSource(home) })
    try {
      return await run(history)
    } finally {
      history.close()
    }
  })
