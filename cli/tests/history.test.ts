import { Database } from 'bun:sqlite'
import { afterAll, afterEach, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { appendFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { appendFile, chmod, readFile, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { claudeCodeHarness, sessionMetadataText, type SessionMetadata } from '@cmodjs/core/src/records.js'
import { AgentId, HarnessId, NativeId, SessionId } from '@cmodjs/core/src/ids.js'
import { folderOf, followSessions, getSession, indexSessions, listSessions, openHistory, openIndex, readSession, readTasks, type History } from '../src/history.js'
import { list, openFromLastCompaction } from '../src/harness/claude-code.js'
import { runningOf, type Running } from '../src/running.js'
import { openShards, weekOf } from '../src/shards.js'
import { cmodExecutable, cmodWith as cmodWithHere, deleteTemporaryHomes, environment, servedChanges, serveChanges, spawned, spawningTestLimitMs, startCmod, procStartOf, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const [s1, s2] = [SessionId.parse('s1'), SessionId.parse('s2')]

const defaultRelease = { idleAfterMs: 120_000, holdWhileShownMs: 90_000, maxBackgroundHoldMs: 14_400_000 }

const serves = new Map<string, ReturnType<typeof startCmod>>()

afterEach(async () => {
  const stopped = [...serves.values()]
  serves.clear()
  for (const serving of stopped) serving.child.kill()
  await Promise.all(stopped.map((serving) => serving.done))
})

const served = (home: string, args: readonly string[]) => {
  if (args[0] !== 'sessions' && args[0] !== 'history') return Promise.resolve()
  const serving = serves.get(home) ?? startCmod(home, 'serve')
  serves.set(home, serving)
  return serving.firstLine()
}

const outside = { CLAUDE_CODE_SESSION_ID: '' }

const cmod = async (home: string, ...args: string[]) => {
  await served(home, args)
  return cmodWithHere(home, outside, ...args)
}

const cmodWith = async (home: string, env: Record<string, string>, ...args: string[]) => {
  await served(home, args)
  return cmodWithHere(home, { ...outside, ...env }, ...args)
}

const at = (second: number, day = 11) => `2026-10-${String(day).padStart(2, '0')}T10:00:${String(second).padStart(2, '0')}.000Z`

const lines = (rows: readonly object[]) => rows.map((row) => `${JSON.stringify(row)}\n`).join('')

const projectFolder = (project: string) => `.claude/projects/${project.replace(/[^A-Za-z0-9]/g, '-')}`

const ids = (found: unknown) => (found as { id: string }[]).map((message) => message.id)

const storedRows = (store: string, session: string) => {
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

const storedIds = (store: string, session: string) => storedRows(store, session).map((row) => row.id)

function conversation(project: string) {
  return [
    { type: 'user', uuid: 'u1', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Rename the tree pane' } },
    { type: 'assistant', uuid: 'a1', timestamp: at(1), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'I will find it first.' }, { type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { prompt: 'find the pane file' } }] } },
    { type: 'user', uuid: 'r1', timestamp: at(5), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'found src/panes/tree.tsx' }] } },
    { type: 'user', uuid: 'p1', timestamp: at(6), origin: { kind: 'plugin', name: 'demo' }, message: { role: 'user', content: 'Switch to build mode' } },
    { type: 'custom-title', customTitle: 'Tree pane rename', sessionId: 's1' },
  ]
}

async function writeHistory(home: string): Promise<{ project: string; other: string }> {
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

function writeLockOn(home: string): History {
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

const indexed = (home: string) => cmod(home, 'sessions', 'index')

const json = async (home: string, ...args: string[]): Promise<unknown> => {
  const result = await cmod(home, 'sessions', ...args, '--json')
  expect(result.stderr).toBe('')
  return JSON.parse(result.stdout)
}

function firstTurn() {
  return { id: 'u1', type: 'prompt', at: at(0), session: 's1', context: 1, turn: 'u1', text: 'Rename the tree pane', from: { type: 'person' }, images: [] }
}

function mainMessages(project: string) {
  return [
    firstTurn(),
    { id: 'a1:0', type: 'reply', at: at(1), session: 's1', context: 1, turn: 'u1', text: 'I will find it first.' },
    { id: 'a1:1', type: 'toolCall', at: at(1), session: 's1', context: 1, turn: 'u1', callId: 'toolu_1', name: 'Agent', input: { prompt: 'find the pane file' }, cwd: project, files: { read: [], changed: [] } },
    { id: 'r1', type: 'toolResult', at: at(5), session: 's1', context: 1, turn: 'u1', callId: 'toolu_1', name: 'Agent', input: { prompt: 'find the pane file' }, cwd: project, files: { read: [], changed: [] }, images: [], loadedTools: [], output: 'found src/panes/tree.tsx', isError: false },
    { id: 'p1', type: 'prompt', at: at(6), session: 's1', context: 1, turn: 'p1', text: 'Switch to build mode', from: { type: 'mod', name: 'demo' }, images: [] },
  ]
}

test("the index names each message's agent type, a task's from its agent, and the main agent's from the session's agent-setting row, which cmod sessions list names too", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines([{ type: 'agent-setting', agentSetting: 'release-captain', sessionId: 's1' }, ...conversation(project)]),
    [`${projectFolder(project)}/s1/subagents/agent-a7.jsonl`]: lines([{ type: 'user', uuid: 'x1', timestamp: at(2), message: { role: 'user', content: 'find the pane file' } }]),
    [`${projectFolder(project)}/s1/subagents/agent-a7.meta.json`]: JSON.stringify({ agentType: 'explorer', description: 'Find the pane', toolUseId: 'toolu_1' }),
  })
  await indexed(home)

  const listed = (await json(home, 'list', '--project', project)) as { id: string; agentType?: string }[]
  const main = (await json(home, 'read', 'messages', 's1', '--project', project)) as { id: string; agentType?: string }[]
  const task = (await json(home, 'read', 'messages', 's1', '--project', project, '--task', 'a7')) as { id: string; agentType?: string }[]

  expect(listed.map((session) => [session.id, session.agentType])).toEqual([['s1', 'release-captain']])
  expect(main.map((message) => [message.id, message.agentType])).toEqual([
    ['u1', 'release-captain'],
    ['a1:0', 'release-captain'],
    ['a1:1', 'release-captain'],
    ['r1', 'release-captain'],
    ['p1', 'release-captain'],
  ])
  expect(task.map((message) => [message.id, message.agentType])).toEqual([['x1', 'explorer']])
})

test('readers of a session longer than several write batches, running at once, each read it whole, with no row twice', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const long = 'x'.repeat(2_000_000)
  const time = (second: number) => new Date(Date.UTC(2026, 9, 11, 10, 0, 0) + second * 1000).toISOString()
  const rows = Array.from({ length: 20 }, (_, index) => [
    { type: 'user', uuid: `u${index}`, timestamp: time(index * 3), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Step ${index} ${long}` } },
    { type: 'assistant', uuid: `a${index}`, timestamp: time(index * 3 + 1), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: `Did step ${index}.` }, ...(index === 3 ? [{ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { prompt: 'look' } }] : [])] } },
  ]).flat()
  const taskRows = Array.from({ length: 6 }, (_, index) => ({ type: 'user', uuid: `t${index}`, timestamp: time(10 + index), message: { role: 'user', content: `task ${index} ${long}` } }))
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines(rows),
    [`${projectFolder(project)}/s1/subagents/agent-a7.jsonl`]: lines(taskRows),
    [`${projectFolder(project)}/s1/subagents/agent-a7.meta.json`]: JSON.stringify({ agentType: 'explorer', description: 'Look', toolUseId: 'toolu_1' }),
  })

  const commands = [
    ['messages', 's1', '--project', project, '--json'],
    ['messages', 's1', '--project', project, '--json'],
    ['messages', 's1', '--project', project, '--task', 'a7', '--json'],
    ['turns', 's1', '--project', project, '--json'],
  ]
  await served(home, ['sessions'])
  const results = await Promise.all(commands.map((args) => cmodWithHere(home, outside, 'sessions', 'read', ...args)))
  expect(results.map(({ exitCode, stderr }, index) => ({ command: commands[index]?.join(' '), exitCode, stderr }))).toEqual(commands.map((args) => ({ command: args.join(' '), exitCode: 0, stderr: '' })))
  const [first, second, task, turns] = results.map((result, index) => {
    try {
      return JSON.parse(result.stdout) as { id: string }[]
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      throw new Error(`cmod sessions read ${commands[index]?.join(' ')} printed ${result.stdout.length} characters of stdout that are not JSON`)
    }
  })
  const expected = rows.map((row) => row.uuid).flatMap((id) => (id === 'a3' ? ['a3:0', 'a3:1'] : [id]))
  const stored = storedIds(join(home, '.local/share'), 's1')

  expect(first?.map((message) => message.id)).toEqual(expected)
  expect(second?.map((message) => message.id)).toEqual(expected)
  expect(task?.map((message) => message.id)).toEqual(taskRows.map((row) => row.uuid))
  expect(turns).toHaveLength(20)
  expect(stored.toSorted()).toEqual(expected.toSorted())
})

test('each cmod history form a released session or the inbox runs prints what its cmod sessions form prints, on the same store', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await indexed(home)
  const forms = [
    [['history', 'sessions', '--all', '--json'], ['sessions', 'list', '--every-project', '--json']],
    [['history', 'sessions', '--project', project], ['sessions', 'list', '--project', project]],
    [['history', 'search', 'rename', '--all', '--json'], ['sessions', 'search', 'rename', '--every-project', '--json']],
    ...['messages', 'turns', 'contexts', 'tasks', 'goal', 'usage', 'state'].map((part) => [
      ['history', part, 's1', '--project', project, '--json'],
      ['sessions', 'read', part, 's1', '--project', project, '--json'],
    ]),
    [['history', 'index'], ['sessions', 'index']],
  ]

  for (const [old, current] of forms) {
    const [printed, expected] = [await cmod(home, ...(old as string[])), await cmod(home, ...(current as string[]))]
    expect({ form: old, ...printed }).toEqual({ form: old, ...expected, exitCode: 0, stderr: '' })
  }
  expect((await cmod(home, 'history', 'messages', 's3', '--project', project)).stderr).toBe('cmod history: no session s3 on any of your devices.\n')
})

test('messages reads a conversation as typed messages placed in their context and turn, and --task reads a task', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  expect(await json(home, 'read', 'messages', 's1', '--project', project)).toEqual(mainMessages(project))
  expect(await json(home, 'read', 'messages', 's1', '--project', project, '--task', 'a7')).toEqual([{ id: 'x1', type: 'prompt', at: at(2), session: 's1', context: 1, task: 'a7', agentType: 'explorer', turn: 'x1', text: 'find the pane file', from: { type: 'task' }, images: [] }])
  expect(ids(await json(home, 'read', 'messages', 's1', '--project', project, '--last', '1'))).toEqual(['p1'])
  expect(ids(await json(home, 'read', 'messages', 's1', '--project', project, '--after', 'a1:1'))).toEqual(['r1', 'p1'])
  expect(ids(await json(home, 'read', 'messages', 's1', '--project', project, '--turn', 'p1'))).toEqual(['p1'])
})

test('read --exports takes only the parts an export holds, and --exports belongs to read alone', async () => {
  const home = await temporaryHome()

  expect(await cmod(home, 'sessions', 'list', '--exports', join(home, 'copied'))).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: cmod sessions takes --exports only with read <part> <session>.\n' })
  expect(await cmod(home, 'sessions', 'read', 'mail', 's1', '--exports', join(home, 'copied'))).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: cmod sessions read takes --exports only with messages, turns, contexts, subagents, tasks, goal, usage, state, not mail.\n' })
})

test("read --transcripts reads a copied Claude Code folder's conversation through an index of its own, so cmod's index never lists it", async () => {
  const home = await temporaryHome()
  const copied = join(home, 'copied')
  const project = join(home, 'work/app')
  await writeFiles(copied, {
    [`projects/${project.replace(/[^A-Za-z0-9]/g, '-')}/s1.jsonl`]: lines(conversation(project)),
    [`projects/${project.replace(/[^A-Za-z0-9]/g, '-')}/s1/subagents/agent-a7.jsonl`]: lines([{ type: 'user', uuid: 'x1', timestamp: at(2), message: { role: 'user', content: 'find the pane file' } }]),
  })

  expect(await json(home, 'read', 'messages', 's1', '--project', project, '--transcripts', copied)).toEqual(mainMessages(project))
  expect(ids(await json(home, 'read', 'messages', 's1', '--project', project, '--transcripts', copied, '--task', 'a7'))).toEqual(['x1'])
  expect(await json(home, 'read', 'turns', 's1', '--transcripts', copied, '--last', '1')).toEqual([{ prompt: mainMessages(project)[4], context: 1, openedAt: at(6) }])
  expect(await json(home, 'list', '--every-project')).toEqual([])
  expect(await cmod(home, 'sessions', 'list', '--transcripts', copied)).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: cmod sessions takes --transcripts only with read <part> <session>.\n' })
  expect(await cmod(home, 'sessions', 'read', 'messages', 's1', '--transcripts', join(home, 'work'))).toEqual({ exitCode: 1, stdout: '', stderr: `cmod sessions: ${join(home, 'work')} holds no projects folder, so it is not a Claude Code folder.\n` })
})

test("each mod's note in a hook row is indexed as a Note from that mod", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const hookRow = { type: 'attachment', uuid: 'h1', timestamp: at(2), attachment: { type: 'hook_additional_context', hookName: 'PostToolUse', content: ['<demo_mod>\nsrc/CLAUDE.md is held.\n</demo_mod>'] } }
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([conversation(project)[0] as object, hookRow]) })

  expect(await json(home, 'read', 'messages', 's1', '--project', project)).toEqual([firstTurn(), { id: 'h1', type: 'note', at: at(2), session: 's1', context: 1, turn: 'u1', text: 'src/CLAUDE.md is held.', from: { type: 'mod', name: 'demo' } }])
})

test("a plugin's appended note is indexed, so read and search show the mail the cmod plugin appended as its Prompt and another mod's note as a Note", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const mail = '<cmod-message id="7" from="planner">\nRerun the deploy\n</cmod-message>'
  const mailRow = { type: 'attachment', uuid: 'n1', timestamp: at(2), attachment: { type: 'plugin_note', plugin: 'cmod', content: [{ type: 'text', text: mail }] } }
  const noteRow = { type: 'attachment', uuid: 'n2', timestamp: at(3), attachment: { type: 'plugin_note', plugin: 'rulebook', content: [{ type: 'text', text: '<rulebook_mod>\nNever write em dashes.\n</rulebook_mod>' }] } }
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([conversation(project)[0] as object, mailRow, noteRow]) })

  const read = (await json(home, 'read', 'messages', 's1', '--project', project)) as readonly { readonly id: string; readonly type: string; readonly text: string; readonly from: unknown }[]
  const found = await cmod(home, 'sessions', 'search', 'deploy', '--project', project)

  expect(read.map(({ id, type, text, from }) => ({ id, type, text, from }))).toEqual([
    { id: 'u1', type: 'prompt', text: 'Rename the tree pane', from: { type: 'person' } },
    { id: 'n1', type: 'prompt', text: mail, from: { type: 'mod', name: 'cmod' } },
    { id: 'n2', type: 'note', text: 'Never write em dashes.', from: { type: 'mod', name: 'rulebook' } },
  ])
  expect(found.stdout).toContain('n1')
})

test("a prompt the person typed while Claude worked, which Claude Code writes as a queued_command attachment row, is indexed as their Prompt at the row's time", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const queuedRow = { type: 'attachment', uuid: 'q1', timestamp: at(2), attachment: { type: 'queued_command', prompt: 'Also fix the footer', commandMode: 'prompt' } }
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([conversation(project)[0] as object, queuedRow]) })

  const read = (await json(home, 'read', 'messages', 's1', '--project', project)) as readonly { readonly id: string; readonly type: string; readonly at: string; readonly text: string; readonly from: unknown }[]

  expect(read.map(({ id, type, at, text, from }) => ({ id, type, at, text, from }))).toEqual([
    { id: 'u1', type: 'prompt', at: at(0), text: 'Rename the tree pane', from: { type: 'person' } },
    { id: 'q1', type: 'prompt', at: at(2), text: 'Also fix the footer', from: { type: 'person' } },
  ])
})

test("each turn ran on the device the cmod plugin's last note before it names, and a transcript without such a note has turns without a device", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const mac = { id: '2e08a4bd6c674208b4d150deaa95ebc6', name: 'mac', os: 'darwin', arch: 'arm64' }
  const linux = { id: 'dc896649b2c644849a1caf192c072c77', name: 'linux', os: 'linux', arch: 'x64' }
  const noted = (uuid: string, second: number, device: typeof mac) => ({
    type: 'attachment',
    uuid,
    timestamp: at(second),
    attachment: { type: 'hook_additional_context', hookName: 'SessionStart', content: [`<cmod_mod>\nAs of ${at(second)}, this session runs on ${device.name}, a ${device.os} ${device.arch} computer with the cmod device id ${device.id}.\n\nThe demo mod adds these rules from now on:\n\nWrite a test first.\n</cmod_mod>`] },
  })
  const prompt = (uuid: string, second: number, text: string) => ({ type: 'user', uuid, timestamp: at(second), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: text } })
  const agentCall = { type: 'assistant', uuid: 'a3', timestamp: at(7), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 'toolu_3', name: 'Agent', input: { prompt: 'look' } }] } }
  await writeFiles(home, {
    [`${projectFolder(project)}/moved.jsonl`]: lines([noted('n1', 0, mac), prompt('u1', 1, 'Plan it'), prompt('u2', 3, 'Build it'), noted('n2', 5, linux), prompt('u3', 6, 'Ship it'), agentCall, noted('n3', 9, mac), prompt('u4', 10, 'Check it')]),
    [`${projectFolder(project)}/moved/subagents/agent-t3.jsonl`]: lines([{ type: 'user', uuid: 'x3', timestamp: at(8), message: { role: 'user', content: 'look' } }]),
    [`${projectFolder(project)}/moved/subagents/agent-t3.meta.json`]: JSON.stringify({ agentType: 'explorer', description: 'Look', toolUseId: 'toolu_3' }),
    [`${projectFolder(project)}/older.jsonl`]: lines([prompt('o1', 1, 'Plan it'), prompt('o2', 3, 'Build it')]),
  })

  const devices = async (...args: string[]) => ((await json(home, 'read', 'turns', ...args, '--project', project)) as { prompt: { id: string }; device?: unknown }[]).map((turn) => [turn.prompt.id, turn.device])

  expect(await devices('moved')).toEqual([['u1', mac], ['u2', mac], ['u3', linux], ['u4', mac]])
  expect(await devices('moved', '--task', 't3')).toEqual([['x3', linux]])
  expect(await devices('older')).toEqual([['o1', undefined], ['o2', undefined]])
})

test('turns, contexts, tasks, and goal read the shape of a conversation', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  expect(await json(home, 'read', 'turns', 's1', '--project', project)).toEqual([
    { prompt: firstTurn(), context: 1, openedAt: at(0), closedAt: at(6) },
    { prompt: mainMessages(project)[4], context: 1, openedAt: at(6) },
  ])
  expect(await json(home, 'read', 'turns', 's1', '--project', project, '--last', '1')).toEqual([{ prompt: mainMessages(project)[4], context: 1, openedAt: at(6) }])
  expect(await json(home, 'read', 'contexts', 's1', '--project', project)).toEqual([{ number: 1, openedAt: at(0) }])
  expect(await json(home, 'read', 'tasks', 's1', '--project', project)).toEqual([{ id: 'a7', title: 'Find the pane', agentType: 'explorer', openedBy: 'toolu_1', openedAt: at(1), closedAt: at(5), status: 'completed' }])
  expect(await json(home, 'read', 'goal', 's1', '--project', project)).toEqual({ text: 'Rename the tree pane' })
})

test('--subagent reads what --task reads, on messages, turns, contexts, and usage, and --task still works', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  for (const part of ['messages', 'turns', 'contexts', 'usage']) {
    const bySubagent = await json(home, 'read', part, 's1', '--project', project, '--subagent', 'a7')
    expect(bySubagent).toEqual(await json(home, 'read', part, 's1', '--project', project, '--task', 'a7'))
    if (part === 'messages' || part === 'turns') expect(bySubagent).not.toEqual(await json(home, 'read', part, 's1', '--project', project))
  }
  expect((await cmod(home, 'sessions', 'read', 'messages', 's1', '--project', project, '--subagent', 'a7', '--task', 'a7')).stderr).toBe('cmod sessions: cmod sessions takes --subagent or --task, not both: --task is the old name of --subagent.\n')
})

test("--task reads the agent a task runs like a conversation: its turns, context, goal, and usage", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await appendFile(join(home, `${projectFolder(project)}/s1/subagents/agent-a7.jsonl`), lines([{ type: 'assistant', uuid: 'x2', timestamp: at(3), message: { role: 'assistant', model: 'claude-haiku-5', content: [{ type: 'text', text: 'It is src/panes/tree.tsx.' }], usage: { input_tokens: 10, cache_read_input_tokens: 900, cache_creation_input_tokens: 80, output_tokens: 10 } } }]))
  const prompt = { id: 'x1', type: 'prompt', at: at(2), session: 's1', context: 1, task: 'a7', agentType: 'explorer', turn: 'x1', text: 'find the pane file', from: { type: 'task' }, images: [] }

  expect(await json(home, 'read', 'turns', 's1', '--project', project, '--task', 'a7')).toEqual([{ prompt, context: 1, openedAt: at(2), closedAt: at(5) }])
  expect(await json(home, 'read', 'contexts', 's1', '--project', project, '--task', 'a7')).toEqual([{ number: 1, openedAt: at(1), closedAt: at(5), task: 'a7' }])
  expect(await json(home, 'read', 'goal', 's1', '--project', project, '--task', 'a7')).toEqual({ text: 'find the pane file' })
  expect(await json(home, 'read', 'usage', 's1', '--project', project, '--task', 'a7')).toEqual({ model: 'claude-haiku-5', contextWindow: { tokenCount: 1000 } })
  expect(await json(home, 'read', 'usage', 's1', '--project', project)).toEqual({ model: '', contextWindow: {} })
})

test('search --session keeps one conversation, and --task, --turn, and --agent keep a part of it', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  expect(ids(await json(home, 'search', 'pane', '--project', project, '--session', 's1'))).toEqual(['x1', 'u1', 'a1:1'])
  expect(ids(await json(home, 'search', 'pane', '--project', project, '--session', 's1', '--task', 'a7'))).toEqual(['x1'])
  expect(ids(await json(home, 'search', 'pane', '--project', project, '--session', 's1', '--agent'))).toEqual(['u1', 'a1:1'])
  expect(ids(await json(home, 'search', 'pane', '--project', project, '--session', 's1', '--task', 'a7', '--agent'))).toEqual(['x1'])
  expect(ids(await json(home, 'search', 'pane', '--project', project, '--session', 's1', '--turn', 'u1'))).toEqual(['u1', 'a1:1'])
  expect(ids(await json(home, 'search', 'pane', '--project', project, '--session', 's1', '--context', '1'))).toEqual(['u1', 'a1:1'])
  expect(ids(await json(home, 'search', 'pane', '--project', project, '--session', 's1', '--task', 'a7', '--context', '1'))).toEqual(['x1'])
  expect((await cmod(home, 'sessions', 'search', 'pane', '--task', 'a7')).stderr).toContain('cmod sessions search takes --task, --turn, --context, and --agent only with --session.')
})

test('a compaction closes the context and opens the next, and a turn closes when Claude finishes', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines([
      ...conversation(project).slice(0, 2),
      { type: 'system', subtype: 'turn_duration', uuid: 'd1', timestamp: at(3), durationMs: 3000 },
      { type: 'system', subtype: 'compact_boundary', uuid: 'c1', timestamp: at(4), content: 'Conversation compacted' },
      { type: 'user', uuid: 'u2', timestamp: at(7), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Now the file pane' } },
    ]),
  })

  expect(await json(home, 'read', 'contexts', 's1', '--project', project)).toEqual([
    { number: 1, openedAt: at(0), closedAt: at(4) },
    { number: 2, openedAt: at(4) },
  ])
  expect(await json(home, 'read', 'turns', 's1', '--project', project, '--context', '2')).toEqual([{ prompt: { id: 'u2', type: 'prompt', at: at(7), session: 's1', context: 2, turn: 'u2', text: 'Now the file pane', from: { type: 'person' }, images: [] }, context: 2, openedAt: at(7) }])
  expect((await json(home, 'read', 'turns', 's1', '--project', project, '--context', '1')) as unknown[]).toEqual([{ prompt: firstTurn(), context: 1, openedAt: at(0), closedAt: at(3) }])
})

test('the goal a mod saved replaces the first prompt, and state resumes from it', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { '.local/share/cmod/data/cmod/goals/s1.txt': 'Ship the tree pane' })

  expect(await json(home, 'read', 'goal', 's1', '--project', project)).toEqual({ text: 'Ship the tree pane' })
  expect(await json(home, 'read', 'state', 's1', '--project', project)).toMatchObject({ session: 's1', context: 1, goal: 'Ship the tree pane', turn: { prompt: { id: 'p1' } } })
})

test('messages and search print one line per message, with the local time, and search adds the date and session', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  const messages = await cmodWith(home, { TZ: 'UTC' }, 'sessions', 'read', 'messages', 's1', '--project', project)
  const found = await cmodWith(home, { TZ: 'UTC' }, 'sessions', 'search', 'rename', '--project', project)

  expect(messages.stdout).toBe(
    [
      '10:00  u1  person   Rename the tree pane',
      '10:00  a1:0  claude   I will find it first.',
      '10:00  a1:1  claude   Agent  {"prompt":"find the pane file"}',
      '10:00  r1  →        found src/panes/tree.tsx',
      '10:00  p1  mod demo  Switch to build mode',
      '',
    ].join('\n'),
  )
  expect(found.stdout).toBe('2026-10-11 10:00  s1  u1  person   Rename the tree pane\n')
})

test('messages after the last one read returns only the lines saved since', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await json(home, 'read', 'messages', 's1', '--project', project)
  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'assistant', uuid: 'a2', timestamp: at(9), message: { role: 'assistant', content: [{ type: 'text', text: 'Build mode is on.' }] } }]))

  expect(await json(home, 'read', 'messages', 's1', '--project', project, '--after', 'p1')).toEqual([{ id: 'a2', type: 'reply', at: at(9), session: 's1', context: 1, turn: 'p1', text: 'Build mode is on.' }])
})

test('follow prints a row Claude Code was still writing when follow started', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const prompt = JSON.stringify({ type: 'user', uuid: 'u1', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Rename the pane' } })
  const reply = JSON.stringify({ type: 'assistant', uuid: 'a1', timestamp: at(1), message: { role: 'assistant', content: [{ type: 'text', text: 'Renamed.' }] } })
  const half = Math.floor(reply.length / 2)
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: `${prompt}\n${reply.slice(0, half)}` })
  await served(home, ['sessions'])
  const following = startCmod(home, 'sessions', 'follow', 's1', '--project', project, '--json')
  await following.waitForOutput('Following s1')

  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), `${reply.slice(half)}\n${lines([{ type: 'system', subtype: 'turn_duration', uuid: 'd1', timestamp: at(2) }])}`)
  await following.waitForOutput('"turnEnd"')
  following.child.kill()
  const { stdout } = await following.done

  expect(stdout).toContain('"Renamed."')
})

test('follow exits when its parent process dies, so an agent shell that ended leaves no follow behind', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await served(home, ['sessions'])
  await writeFiles(home, { 'bin/cmod': cmodExecutable })
  const parent = spawned(['sh', '-c', `cmod sessions follow s1 --project '${project}' & wait`], { cwd: home, env: environment(home), stdout: 'ignore', stderr: 'pipe' })
  const output = parent.stderr.getReader()
  const decoder = new TextDecoder()
  let printed = ''
  while (!printed.includes('Following s1')) printed += decoder.decode((await output.read()).value, { stream: true })

  parent.kill('SIGKILL')
  while (!(await output.read()).done);

  expect((await output.read()).done).toBe(true)
})

test('follow prints each change saved after it started, and nothing saved before', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await served(home, ['sessions'])
  const following = startCmod(home, 'sessions', 'follow', 's1', '--project', project, '--json')
  await following.waitForOutput('Following s1')

  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'assistant', uuid: 'a2', timestamp: at(9), message: { role: 'assistant', content: [{ type: 'text', text: 'Build mode is on.' }] } }, { type: 'system', subtype: 'turn_duration', uuid: 'd2', timestamp: at(10) }]))
  await following.waitForOutput('"turnEnd"')
  following.child.kill()
  const { stdout } = await following.done

  expect(stdout.trim().split('\n').map((line) => JSON.parse(line) as unknown)).toEqual([
    { session: 's1', isInProject: true, change: { type: 'message', message: { id: 'a2', type: 'reply', at: at(9), session: 's1', context: 1, turn: 'p1', text: 'Build mode is on.' } } },
    { session: 's1', isInProject: true, change: { type: 'turnEnd', turn: { prompt: mainMessages(project)[4], context: 1, openedAt: at(6), closedAt: at(10) } } },
  ])
})

test('follow --running prints a session of the project that starts after it from its first row, whenever follow notices it, and no other project', async () => {
  const home = await temporaryHome()
  const { project, other } = await writeHistory(home)
  await served(home, ['sessions'])
  const following = startCmod(home, 'sessions', 'follow', '--running', '--project', project, '--json')
  await following.waitForOutput('Following every running session of the project')

  const startedAt = Date.now()
  const now = new Date(startedAt).toISOString()
  await writeFiles(home, {
    [`${projectFolder(other)}/s8.jsonl`]: lines([{ type: 'user', uuid: 'w2', timestamp: now, cwd: other, origin: { kind: 'human' }, message: { role: 'user', content: 'Ship the site' } }]),
    [`${projectFolder(project)}/s2.jsonl`]: lines([{ type: 'user', uuid: 'n1', timestamp: now, cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Add a search pane' } }]),
    '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 's2', cwd: project, startedAt }),
    '.claude/sessions/2.json': JSON.stringify({ pid: process.pid, sessionId: 's8', cwd: other, startedAt }),
  })
  await following.waitForOutput('"Add a search pane"')
  following.child.kill()
  const { stdout } = await following.done

  expect([...new Set(stdout.trim().split('\n').map((line) => (JSON.parse(line) as { session: string }).session))]).toEqual(['s2'])
})

test('follow --running prints a session resumed after it only from the rows the resume added', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await served(home, ['sessions'])
  const following = startCmod(home, 'sessions', 'follow', '--running', '--project', project, '--json')
  await following.waitForOutput('Following every running session of the project')

  const startedAt = Date.now()
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 's1', cwd: project, startedAt }) })
  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'user', uuid: 'n1', timestamp: new Date(startedAt).toISOString(), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Add a search pane' } }]))
  await following.waitForOutput('"Add a search pane"')
  following.child.kill()
  const { stdout } = await following.done

  const changes = stdout
    .trim()
    .split('\n')
    .map((line) => (JSON.parse(line) as { change: { type: string; message?: { id: string }; turn?: { prompt: { id: string } } } }).change)
  expect(changes.map(({ type, message, turn }) => [type, message?.id ?? turn?.prompt.id])).toEqual([
    ['turnEnd', 'p1'],
    ['turnStart', 'n1'],
    ['message', 'n1'],
  ])
})

test('follow reads a session again only when told to, as cmod serve tells it each time the messages change', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const heard: unknown[] = []
  try {
    const follower = followSessions(openHistory({ isInMemory: true }), { sessions: [s1], isEveryRunning: false, running: () => [] }, project, (_session, change) => void heard.push(change))

    appendFileSync(join(folderOf(project), 's1.jsonl'), lines([{ type: 'user', uuid: 'n1', timestamp: at(41), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Add a search pane' } }]))
    const beforeTold = heard.length
    follower.step('s1')

    expect(beforeTold).toBe(0)
    expect(heard).toContainEqual({ type: 'message', message: expect.objectContaining({ id: 'n1', text: 'Add a search pane' }) })
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
})

test('follow --running prints every row a session added since it started when it was not running as follow started, even one that started in the same millisecond', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const heard: string[] = []
  try {
    let running: Running[] = []
    const follower = followSessions(openHistory({ isInMemory: true }), { sessions: [], isEveryRunning: true, running: () => running }, project, (session, change) => void heard.push(`${session} ${change.type}`))
    const startedAt = Date.now() - 1000
    running = runningOf([{ native: { harness: HarnessId.parse('claude-code'), id: NativeId.parse('s1') }, pid: process.pid, startedAt: new Date(startedAt).toISOString(), status: 'running', hasBackgroundWork: false, cwd: project, isHosted: false }])
    appendFileSync(join(folderOf(project), 's1.jsonl'), lines([{ type: 'user', uuid: 'n1', timestamp: new Date(startedAt + 500).toISOString(), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Add a search pane' } }]))

    follower.look()

    expect(heard).toEqual(['s1 turnEnd', 's1 turnStart', 's1 message'])
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
})

test('cmod serve indexes a transcript written while it runs, so list and search show it once cmod serve tells its Change, which carries the session, and a deleted one leaves them', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const path = join(home, `${projectFolder(project)}/s1.jsonl`)
  const serve = await servedChanges(home)
  serves.set(home, serve.serving)
  const indexed = await serve.listen('cmod/Sessions', { part: 'indexed' })

  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([conversation(project)[0] as object]) })
  expect(await indexed()).toEqual({ session: 's1', part: 'indexed', sequence: expect.any(String), data: expect.objectContaining({ id: 's1', isRunning: false }) })
  expect(ids(await json(home, 'list', '--every-project'))).toEqual(['s1'])

  await appendFile(path, lines([{ type: 'user', uuid: 'u2', timestamp: at(9), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Add a search pane' } }]))
  expect(await indexed()).toEqual({ session: 's1', part: 'indexed', sequence: expect.any(String), data: expect.objectContaining({ id: 's1', isRunning: false }) })
  expect(ids(await json(home, 'search', 'search pane', '--every-project'))).toEqual(['u2', 'u1'])

  await rm(path)
  expect(await indexed()).toEqual({ session: 's1', part: 'indexed', sequence: expect.any(String) })
  expect(await json(home, 'list', '--every-project')).toEqual([])
})

test('list and search over every project read the index alone, so they answer while the projects folder cannot be listed', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  await cmod(home, 'sessions', 'index')
  const projects = join(home, '.claude/projects')
  await chmod(projects, 0o311)
  try {
    expect(ids(await json(home, 'list', '--every-project'))).toEqual(['s9', 's1', 's0'])
    expect(ids(await json(home, 'search', 'rename', '--every-project'))).toEqual(['w1', 'u1'])
  } finally {
    await chmod(projects, 0o755)
  }
})

test('the conversation the command runs in has no messages before its first is saved, and another unsaved session id fails', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 's2', cwd: project }) })

  const running = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 's2' }, 'sessions', 'read', 'messages', '--project', project, '--json')
  const unknown = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 's2' }, 'sessions', 'read', 'messages', 's3', '--project', project, '--json')

  expect([running.exitCode, running.stdout]).toEqual([0, '[]\n'])
  expect([unknown.exitCode, unknown.stderr]).toEqual([1, 'cmod sessions: no session s3 on any of your devices.\n'])
})

test("list lists the project's conversations newest first, and --every-project, --since, and --running change the scope, --running to every project's running sessions unless --project names one", async () => {
  const home = await temporaryHome()
  const { project, other } = await writeHistory(home)
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 's1', cwd: project }), '.claude/sessions/2.json': JSON.stringify({ pid: 2 ** 22 + 7, sessionId: 's0', cwd: project }), '.claude/sessions/3.json': JSON.stringify({ pid: process.pid, sessionId: 's9', cwd: other }) })
  await indexed(home)

  expect(await json(home, 'list', '--project', project)).toEqual([
    { id: 's1', title: 'Tree pane rename', project, cwd: project, model: 'claude-opus-5-5', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: at(0), lastAt: at(6), isRunning: true, process: expect.any(Object), device: expect.any(Object), release: defaultRelease },
    { id: 's0', title: 'Add the tree pane', project, cwd: project, model: '', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: at(0, 1), lastAt: at(0, 1), isRunning: false, device: expect.any(Object), release: defaultRelease },
  ])
  expect(ids(await json(home, 'list', '--project', project, '--every-project'))).toEqual(['s9', 's1', 's0'])
  expect(ids(await json(home, 'list', '--project', other, '--since', '2026-10-05'))).toEqual(['s9'])
  expect(ids(await json(home, 'list', '--project', project, '--since', '2026-10-05'))).toEqual(['s1'])
  expect(ids(await json(home, 'list', '--project', project, '--running'))).toEqual(['s1'])
  expect(ids(await json(home, 'list', '--running'))).toEqual(['s9', 's1'])
  expect(ids(await json(home, 'search', 'tree pane', '--project', project, '--running'))).toEqual(['u1', 'x1', 'a1:1'])
})

test('a running session whose process started at another time than Claude Code recorded is a reused pid, so it does not count as running', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const started = await procStartOf(process.pid)
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 's1', cwd: project, procStart: 'Mon Jan  1 00:00:00 2001' }), '.claude/sessions/2.json': JSON.stringify({ pid: process.pid, sessionId: 's0', cwd: project, procStart: started }) })
  await indexed(home)

  expect(ids(await json(home, 'list', '--project', project, '--running'))).toEqual(['s0'])
})

test('a registry write that changes only a status starts no process, and only a new pid is checked, in one ps run, or from /proc with no process on Linux', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const other = spawned(['/bin/sleep', '30'])
  const record = (session: string, pid: number, procStart: string, status: string) => JSON.stringify({ pid, sessionId: session, cwd: project, procStart, status })
  const ownStart = await procStartOf(process.pid)
  const otherStart = await procStartOf(other.pid)
  const listed = () => {
    const configRoot = process.env['CLAUDE_CONFIG_DIR']
    process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
    try {
      return list().map(({ native, status }) => `${native.id} ${status}`)
    } finally {
      if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
      else process.env['CLAUDE_CONFIG_DIR'] = configRoot
    }
  }
  const spawnedSync = spyOn(Bun, 'spawnSync')
  const psRuns: unknown[] = []
  try {
    await writeFiles(home, { '.claude/sessions/1.json': record('s1', process.pid, ownStart, 'busy') })
    expect(listed()).toEqual(['s1 running'])
    await writeFiles(home, { '.claude/sessions/1.json': record('s1', process.pid, ownStart, 'idle') })
    expect(listed()).toEqual(['s1 ready'])
    await writeFiles(home, { '.claude/sessions/2.json': record('s2', other.pid, otherStart, 'busy') })
    expect(listed().sort()).toEqual(['s1 ready', 's2 running'])
    for (const [command] of spawnedSync.mock.calls) if (Array.isArray(command) && command[0] === '/bin/ps') psRuns.push(command.at(-1))
  } finally {
    spawnedSync.mockRestore()
    other.kill()
  }

  expect(psRuns).toEqual(process.platform === 'linux' ? [] : [String(process.pid), String(other.pid)])
})

test('sessions carries the color each session last took with /color, and none after a reset to default', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const transcript = (session: string) => join(home, projectFolder(project), `${session}.jsonl`)
  const colors = async () => Object.fromEntries(((await json(home, 'list', '--project', project)) as { id: string; color?: string }[]).map(({ id, color }) => [id, color ?? 'none']))
  await appendFile(transcript('s1'), lines([{ type: 'agent-color', agentColor: 'cyan', sessionId: 's1' }, { type: 'agent-color', agentColor: 'green', sessionId: 's1' }]))
  await indexed(home)

  expect(await colors()).toEqual({ s1: 'green', s0: 'none' })

  await appendFile(transcript('s1'), lines([{ type: 'agent-color', agentColor: 'default', sessionId: 's1' }]))
  await appendFile(transcript('s0'), lines([{ type: 'agent-color', agentColor: 'purple', sessionId: 's0' }, { type: 'agent-color', agentColor: 'orange', sessionId: 's0' }]))
  await indexed(home)

  expect(await colors()).toEqual({ s1: 'none', s0: 'orange' })
})

test('search finds every message whose text or tool input holds every word, best first, in the project or every project, and never a tool result', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await indexed(home)

  expect(ids(await json(home, 'search', 'RENAME', '--project', project))).toEqual(['u1'])
  expect(ids(await json(home, 'search', 'rename', '--project', project, '--every-project'))).toEqual(['w1', 'u1'])
  expect(ids(await json(home, 'search', 'pane file', '--project', project))).toEqual(['x1', 'a1:1', 'u1', 'o1'])
  expect(await json(home, 'search', 'panes/tree.tsx', '--project', project)).toEqual([])
})

test("a subagent whose meta.json is empty still reads, as a task opened at its first message", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { [`${projectFolder(project)}/s1/subagents/agent-a7.meta.json`]: '' })

  expect(ids(await json(home, 'read', 'messages', 's1', '--project', project, '--task', 'a7'))).toEqual(['x1'])
  expect(await json(home, 'read', 'tasks', 's1', '--project', project)).toEqual([{ id: 'a7', title: '', agentType: 'general-purpose', openedBy: '', openedAt: at(2), closedAt: at(6), status: 'killed' }])
})

test("a fork Claude's Agent tool started reads as a task forked from its session, with no agent type", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { [`${projectFolder(project)}/s1/subagents/agent-a7.meta.json`]: JSON.stringify({ agentType: 'fork', isFork: true, description: 'Find the pane', toolUseId: 'toolu_1' }) })

  expect(await json(home, 'read', 'tasks', 's1', '--project', project)).toEqual([{ id: 'a7', title: 'Find the pane', forkedFrom: 's1', openedBy: 'toolu_1', openedAt: at(1), closedAt: at(5), status: 'completed' }])
})

test('two reads started together on a new transcript save each message once', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  await Promise.all([json(home, 'read', 'messages', 's1', '--project', project), json(home, 'read', 'messages', 's1', '--project', project, '--task', 'a7'), json(home, 'search', 'tree pane', '--project', project)])

  expect(await json(home, 'read', 'messages', 's1', '--project', project)).toEqual(mainMessages(project))
  expect(await json(home, 'read', 'turns', 's1', '--project', project)).toHaveLength(2)
})

test('several processes that open the conversation index at once, while its file is as empty as its first opener leaves it, each read the same state, with no error', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { '.local/share/cmod/history.sqlite': '' })

  const read = await Promise.all(Array.from({ length: 6 }, () => startCmod(home, 'sessions', 'read', 'state', 's1', '--project', project, '--json').done))

  expect(read.map(({ exitCode, stderr }) => ({ exitCode, stderr }))).toEqual(read.map(() => ({ exitCode: 0, stderr: '' })))
  expect(new Set(read.map(({ stdout }) => stdout)).size).toBe(1)
  expect(JSON.parse(read[0]?.stdout ?? '')).toMatchObject({ session: 's1', context: 1, turn: { prompt: { id: 'p1' } } })
})

test('search returns the best messages up to --limit, and --before pages through a forked copy without repeats or gaps', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { [`${projectFolder(project)}/s2.jsonl`]: lines([{ ...conversation(project)[0], forkedFrom: { sessionId: 's1' } }]) })
  await indexed(home)

  const page = async (...before: string[]) => ((await json(home, 'search', 'tree pane', '--project', project, '--limit', '1', ...before)) as { session: string; id: string }[]).map((message) => `${message.session}:${message.id}`)

  const first = await page()
  const second = await page('--before', first[0] ?? '')
  const third = await page('--before', second[0] ?? '')
  const fourth = await page('--before', third[0] ?? '')

  expect([[...first, ...second].toSorted(), third, fourth]).toEqual([['s1:u1', 's2:u1'], ['s0:o1'], []])
})

test('search finds a value in a tool input, misses one past its first 1,024 characters, and refuses a text with no word', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const write = { type: 'tool_use', id: 'toolu_9', name: 'Write', input: { file_path: 'notes.md', content: `${'x'.repeat(1100)}needle-after-the-cut` } }
  const bash = { type: 'tool_use', id: 'toolu_8', name: 'Bash', input: { command: 'bun run deploy-preview' } }
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([{ type: 'assistant', uuid: 'a1', timestamp: at(1), cwd: project, message: { role: 'assistant', content: [bash, write] } }]) })
  await indexed(home)

  expect(ids(await json(home, 'search', 'deploy-preview', '--project', project))).toEqual(['a1:0'])
  expect(await json(home, 'search', 'needle-after-the-cut', '--project', project)).toEqual([])
  expect(await cmod(home, 'sessions', 'search', '...', '--project', project)).toMatchObject({ exitCode: 1, stderr: 'cmod sessions: cmod sessions search takes at least one word to find. Words are ANDed, and OR, NOT, -word, "a phrase", prefix*, and parentheses work.\n' })
})

test('sessions leaves out a session no one prompted, and lists one whose first prompt follows 64 KB of hook rows', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const hook = (uuid: string, second: number) => ({ type: 'attachment', uuid, timestamp: at(second), cwd: project, attachment: { type: 'hook_success', content: 'x'.repeat(70_000) } })
  await writeFiles(home, {
    [`${projectFolder(project)}/quiet.jsonl`]: lines([hook('h1', 1)]),
    [`${projectFolder(project)}/late.jsonl`]: lines([hook('h2', 2), hook('h3', 3), { type: 'user', uuid: 'u9', timestamp: at(4), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Start the late session' } }]),
  })
  await indexed(home)
  const late = { id: 'late', title: 'Start the late session', project, cwd: project, model: '', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: at(4), lastAt: at(4), isRunning: false, device: expect.any(Object), release: defaultRelease }

  expect(await json(home, 'list', '--project', project)).toEqual([late])
  await cmod(home, 'sessions', 'index')
  expect(await json(home, 'list', '--project', project)).toEqual([late])
})

test('sessions lists a session the person started with a slash command, titled with the command', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const typed = { type: 'user', uuid: 'c1', timestamp: at(1), cwd: project, rowSource: 'local', message: { role: 'user', content: '<command-message>prompt-audit</command-message>\n<command-name>/prompt-audit</command-name>\n<command-args>rules/</command-args>' } }
  const output = { type: 'user', uuid: 'c2', timestamp: at(2), cwd: project, message: { role: 'user', content: '<local-command-stdout>Audited 3 files</local-command-stdout>' } }
  await writeFiles(home, { [`${projectFolder(project)}/audit.jsonl`]: lines([typed]), [`${projectFolder(project)}/printed.jsonl`]: lines([output]) })
  await indexed(home)

  expect(await json(home, 'list', '--project', project)).toMatchObject([{ id: 'audit', title: '/prompt-audit rules/' }])
})

test('the numbered index files of an older cmod are deleted, and the index is history.sqlite at its version', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const older = ['history-2.sqlite', 'history-13.sqlite', 'history-14.sqlite', 'history-14.sqlite-wal', 'history-14.sqlite-shm']
  await writeFiles(home, Object.fromEntries(older.map((name) => [`.local/share/cmod/${name}`, 'an older index\n'])))

  await json(home, 'list', '--project', project)
  const db = new Database(join(home, '.local/share/cmod/history.sqlite'), { readonly: true })
  const version = db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version
  db.close()

  expect([...older, 'history.sqlite'].map((name) => existsSync(join(home, '.local/share/cmod', name)))).toEqual([...older.map(() => false), true])
  expect(version).toBe(27)
})

test('an index of an older version is rebuilt in place, and one of a newer version is refused', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const path = join(home, '.local/share/cmod/history.sqlite')
  await writeFiles(home, { '.local/share/cmod/.keep': '' })
  const older = new Database(path)
  older.exec("create table messages (id text); insert into messages values ('stale'); pragma user_version = 15")
  older.close()

  await indexed(home)
  const rebuilt = await json(home, 'search', 'rename tree', '--project', project)
  const newer = new Database(path)
  newer.exec('pragma busy_timeout = 10000')
  newer.exec('pragma user_version = 28')
  newer.close()
  const refused = await cmod(home, 'sessions', 'index')

  expect(ids(rebuilt)).toEqual(['u1', 'o1'])
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod sessions: A newer cmod built the conversation index at version 28, and this cmod reads version 27. Run cmod update cmod.\n'])
})

test('search ranks prompts and replies over tool calls, ANDs its words, matches any of them when fewer than 3 messages hold all, and reads OR, -word, "a phrase", and prefix*', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const prompt = (uuid: string, second: number, content: string) => ({ type: 'user', uuid, timestamp: at(second), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content } })
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines([
      prompt('u1', 1, 'deploy the parser'),
      { type: 'assistant', uuid: 'a1', timestamp: at(2), cwd: project, message: { role: 'assistant', content: [{ type: 'text', text: 'the parser deploys on Friday' }] } },
      { type: 'assistant', uuid: 'a2', timestamp: at(3), cwd: project, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'deploy the parser' } }] } },
      prompt('u2', 4, 'rename the tree'),
      prompt('u3', 5, 'parsing tests fail'),
    ]),
  })
  await indexed(home)
  const search = async (text: string) => ids(await json(home, 'search', text, '--project', project))

  expect(await search('deploy parser')).toEqual(['u1', 'a2', 'a1'])
  expect(await search('tree banana')).toEqual(['u2'])
  expect(await search('deploy -Bash')).toEqual(['u1'])
  expect(await search('"the parser"')).toEqual(['u1', 'a1', 'a2'])
  expect(await search('pars*')).toEqual(['u3', 'u1', 'a1', 'a2'])
  expect(await search('rename OR parsing')).toEqual(['u3', 'u2'])
})

test('search --sessions prints each session with its number of matches, --max-tokens stops the output at its budget, and read messages --around prints a hit with the messages beside it', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await indexed(home)

  const sessions = await json(home, 'search', 'pane', '--project', project, '--sessions')
  const budget = await cmod(home, 'sessions', 'search', 'pane', '--project', project, '--max-tokens', '20')
  const around = await json(home, 'read', 'messages', 's1', '--project', project, '--around', 'a1:1', '-C', '1')

  expect(sessions).toEqual([{ session: 's1', matches: 3, lastAt: at(2) }, { session: 's0', matches: 1, lastAt: at(0, 1) }])
  expect(budget.stdout.trimEnd().split('\n')).toHaveLength(1)
  expect(ids(around)).toEqual(['a1:0', 'a1:1', 'r1'])
})

test('a task transcript rewritten under the index is read again alone, and the main conversation keeps its rows', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await json(home, 'read', 'messages', 's1', '--project', project, '--task', 'a7')
  const mainRows = () => storedRows(join(home, '.local/share'), 's1')
  const before = mainRows()
  await writeFiles(home, { [`${projectFolder(project)}/s1/subagents/agent-a7.jsonl`]: lines([{ type: 'user', uuid: 'x9', timestamp: at(3), message: { role: 'user', content: 'look again' } }]) })

  expect(ids(await json(home, 'read', 'messages', 's1', '--project', project, '--task', 'a7'))).toEqual(['x9'])
  expect(mainRows()).toEqual(before)
  expect(await json(home, 'read', 'tasks', 's1', '--project', project)).toEqual([{ id: 'a7', title: 'Find the pane', agentType: 'explorer', openedBy: 'toolu_1', openedAt: at(1), closedAt: at(5), status: 'completed' }])
})

test('search --session takes the start of a session id, as read does', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const session = 'b0c1aad3-944c-433e-aa6c-7c174fa0a74d'
  await writeFiles(home, { [`${projectFolder(project)}/${session}.jsonl`]: lines(conversation(project)) })

  expect(ids(await json(home, 'search', 'tree pane', '--project', project, '--session', 'b0c1aad3'))).toEqual(['u1', 'a1:1'])
})

test('the README names the conversation index cmod writes', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await json(home, 'list', '--project', project)
  const written = readdirSync(join(home, '.local/share/cmod')).filter((name) => /^history.*\.sqlite$/.test(name))

  const readme = await readFile(join(import.meta.dir, '..', '..', 'README.md'), 'utf8')

  expect([...new Set(readme.match(/history[-\d]*\.sqlite/g))]).toEqual(written)
})

test("a task's compaction gives its owner a new context, and contexts --task lists both", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await appendFile(join(home, `${projectFolder(project)}/s1/subagents/agent-a7.jsonl`), lines([{ type: 'system', subtype: 'compact_boundary', uuid: 'c1', timestamp: at(3) }]))

  expect(await json(home, 'read', 'contexts', 's1', '--task', 'a7', '--project', project)).toEqual([
    { number: 1, openedAt: at(1), closedAt: at(3), task: 'a7' },
    { number: 2, openedAt: at(3), closedAt: at(5), task: 'a7' },
  ])
})

test("a deleted project folder's sessions leave the index after cmod sessions index", async () => {
  const home = await temporaryHome()
  const { project, other } = await writeHistory(home)
  await cmod(home, 'sessions', 'index')
  await rm(join(home, projectFolder(other)), { recursive: true })

  await cmod(home, 'sessions', 'index')

  expect(ids(await json(home, 'search', 'rename', '--project', project, '--every-project'))).toEqual(['u1'])
})

test('reading an unchanged transcript takes no write lock on the index', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), '{"type":"user","uuid":"half-written"')
  await json(home, 'list', '--project', project)
  await json(home, 'read', 'messages', 's1', '--project', project)
  const holder = writeLockOn(home)

  const startedAt = Date.now()
  const listed = await cmod(home, 'sessions', 'list', '--project', project, '--json')
  const read = await cmod(home, 'sessions', 'read', 'messages', 's1', '--project', project, '--json')
  holder.catalog.exec('rollback')
  holder.close()

  expect([listed.exitCode, read.exitCode, Date.now() - startedAt < 5000]).toEqual([0, 0, true])
})

test('a list answers at once while a read waits for the index writer to save new lines, and the read then shows them', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex()
  try {
    await index.readMessages({ session: s1, project })
    await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'user', uuid: 'u9', timestamp: at(9), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Now the file pane' } }]))
    const holder = writeLockOn(home)

    const waiting = index.readMessages({ session: s1, project, last: 1 })
    const startedAt = Date.now()
    const listed = await index.listSessions({ project, everyProject: false, since: undefined })
    const listedMs = Date.now() - startedAt
    holder.catalog.exec('rollback')
    holder.close()

    expect([listed.map((session) => session.id), listedMs < 5000]).toEqual([[s1], true])
    expect(ids(await waiting)).toEqual(['u9'])
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test("a read waits for its session's refresh only as long as the index allows, then answers what the index holds, and the refresh still saves the new lines", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex({ waitMs: 0 })
  try {
    await index.indexSessions([s1])
    await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'user', uuid: 'u9', timestamp: at(9), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Now the file pane' } }]))
    const holder = writeLockOn(home)
    const saved = new Promise<readonly SessionId[]>((resolve) => index.onIndexed(resolve))

    const answered = ids(await index.readMessages({ session: s1, project }))
    holder.catalog.exec('rollback')
    holder.close()

    expect({ answered, saved: await saved }).toEqual({ answered: ['u1', 'a1:0', 'a1:1', 'r1', 'p1'], saved: [s1] })
    expect(ids(await index.readMessages({ session: s1, project, last: 1 }))).toEqual(['u9'])
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('a read of a session the index does not hold yet waits for its whole first index, however short the wait the index allows', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const long = 'x'.repeat(2_000_000)
  const rows = Array.from({ length: 12 }, (_, index) => ({ type: 'user', uuid: `u${index}`, timestamp: at(index), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Step ${index} ${long}` } }))
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex({ waitMs: 0 })
  try {
    expect(await index.listSessions({ project, everyProject: false, since: undefined })).toEqual([])
    await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(rows) })
    const [first, second] = await Promise.all([index.readMessages({ session: s1, project }), index.readMessages({ session: s1, project })])

    expect([ids(first), ids(second)]).toEqual([rows.map((row) => row.uuid), rows.map((row) => row.uuid)])
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('a read of a session whose first index stopped after its first batch waits for the whole session, however short the wait the index allows', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const path = join(home, `${projectFolder(project)}/s1.jsonl`)
  const store = join(home, '.local/share')
  const long = 'x'.repeat(2_000_000)
  const rows = Array.from({ length: 10 }, (_, index) => ({ type: 'user', uuid: `u${index}`, timestamp: index < 5 ? at(index) : at(index, 20), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Step ${index} ${long}` } }))
  const laterWeek = `.local/share/cmod/history/local/${weekOf(at(5, 20))}.sqlite`
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(rows) })
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = store
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const history = openHistory()
  await writeFiles(home, { [`${laterWeek}/blocked`]: '' })
  expect(() => readSession(history, [{ path, folder: dirname(path), session: s1, task: undefined }])).toThrow()
  history.close()
  await rm(join(home, laterWeek), { recursive: true })
  const index = openIndex({ waitMs: 0 })
  try {
    expect(ids(await index.readMessages({ session: s1, project }))).toEqual(rows.map((row) => row.uuid))
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test("sessions read state reads the lines the index has not yet saved while another cmod holds the index's write lock", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await json(home, 'read', 'messages', 's1', '--project', project)
  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'user', uuid: 'u9', timestamp: at(9), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Now the file pane' } }]))
  const holder = writeLockOn(home)

  const startedAt = Date.now()
  const state = await cmod(home, 'sessions', 'read', 'state', 's1', '--project', project)
  holder.catalog.exec('rollback')
  holder.close()

  expect([state.exitCode, Date.now() - startedAt < 5000]).toEqual([0, true])
  expect(JSON.parse(state.stdout)).toMatchObject({ session: 's1', context: 1, turn: { prompt: { id: 'u9', text: 'Now the file pane' } } })
})

test('sessions read state of a session with no transcript on this computer says it reads only this computer, and which command reads it on any device', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  const state = await cmod(home, 'sessions', 'read', 'state', 'elsewhere', '--project', project)

  expect([state.exitCode, state.stderr]).toEqual([1, 'cmod sessions: cmod sessions read state reads what a conversation on this computer resumes from, and session elsewhere has no transcript on this computer. cmod sessions read turns elsewhere reads it on any device.\n'])
})

test('sessions read state takes the start of a session id, as every other cmod sessions command does', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const session = 'b0c1aad3-944c-433e-aa6c-7c174fa0a74d'
  await writeFiles(home, { [`${projectFolder(project)}/${session}.jsonl`]: lines(conversation(project)) })

  const state = await cmod(home, 'sessions', 'read', 'state', 'b0c1aad3', '--project', project)

  expect([state.exitCode, state.stderr]).toEqual([0, ''])
  expect(JSON.parse(state.stdout)).toMatchObject({ session })
})

test('a transcript rewritten under the index returns its new messages', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await json(home, 'read', 'messages', 's1', '--project', project)
  const rewritten = [{ type: 'user', uuid: 'n1', timestamp: at(20), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `A new first prompt ${'that is longer than before '.repeat(20)}` } }]
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([...rewritten, ...conversation(project)]) })

  expect(ids(await json(home, 'read', 'messages', 's1', '--project', project))).toEqual(['n1', 'u1', 'a1:0', 'a1:1', 'r1', 'p1'])
  expect(await json(home, 'read', 'tasks', 's1', '--project', project)).toEqual([{ id: 'a7', title: 'Find the pane', agentType: 'explorer', openedBy: 'toolu_1', openedAt: at(1), closedAt: at(5), status: 'completed' }])
})

test("a reader that finds another reader's offsets past its own after a write batch goes on from theirs, so it saves no row they saved", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const rows = Array.from({ length: 1100 }, (_, index) => ({ type: 'user', uuid: `u${index}`, timestamp: at(index % 60), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Prompt ${index} ${'x'.repeat(8_000)}` } }))
  const path = join(home, `${projectFolder(project)}/s1.jsonl`)
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(rows) })
  const end = Bun.file(path).size
  const before = process.env['XDG_DATA_HOME']
  process.env['XDG_DATA_HOME'] = join(home, 'data')
  const history = openHistory()
  try {
    history.catalog.exec(`create trigger another_reader after update of offset on files when new.offset > 0 and new.offset < ${end} begin update files set offset = ${end} where id = new.id; end`)

    readSession(history, [{ path, folder: dirname(path), session: s1, task: undefined }])

    const saved = storedIds(join(home, 'data'), 's1')
    expect([saved.length > 0, saved.includes('u0'), saved.includes('u1099')]).toEqual([true, true, false])
  } finally {
    history.close()
    if (before === undefined) delete process.env['XDG_DATA_HOME']
    else process.env['XDG_DATA_HOME'] = before
  }
})

test("a typed command waits for the next row to decide it, and the index keeps each message at its own row across reads", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const path = join(home, `${projectFolder(project)}/s1.jsonl`)
  const invocation = '<command-name>/context</command-name>\n<command-message>context</command-message>\n<command-args></command-args>'
  const row = (fields: object) => ({ cwd: project, ...fields })
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines([
      row({ type: 'user', uuid: 'c1', timestamp: at(1), origin: { kind: 'human' }, message: { role: 'user', content: invocation } }),
      row({ type: 'system', subtype: 'local_command', uuid: 'c2', timestamp: at(2), content: invocation }),
      row({ type: 'system', subtype: 'local_command', uuid: 'c3', timestamp: at(3), content: '<local-command-stdout>Context usage</local-command-stdout>' }),
      row({ type: 'user', uuid: 'r1', timestamp: at(4), origin: { kind: 'human' }, message: { role: 'user', content: '<command-name>/review</command-name>\n<command-args>12</command-args>' } }),
    ]),
  })
  await indexed(home)

  const waiting = await json(home, 'read', 'messages', 's1', '--project', project)
  appendFileSync(path, lines([row({ type: 'assistant', uuid: 'a1', timestamp: at(5), message: { role: 'assistant', model: 'claude-test', content: [{ type: 'text', text: 'Reviewing.' }] } })]))
  await indexed(home)
  const decided = await json(home, 'read', 'messages', 's1', '--project', project)

  expect(ids(waiting)).toEqual(['c2', 'c3'])
  expect(ids(decided)).toEqual(['c2', 'c3', 'r1', 'a1'])
  expect((decided as { id: string; type: string; text?: string }[]).filter((message) => message.id === 'r1')).toMatchObject([{ type: 'prompt', text: '/review 12' }])
})

test('a conversation whose transcript was deleted leaves the sessions list and the search', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await indexed(home)
  await json(home, 'search', 'tree pane', '--project', project)
  await rm(join(home, `${projectFolder(project)}/s0.jsonl`))
  await indexed(home)

  expect(ids(await json(home, 'list', '--project', project))).toEqual(['s1'])
  expect(ids(await json(home, 'search', 'tree pane', '--project', project))).toEqual(['u1', 'x1', 'a1:1'])
})

test('a session an older cmod read is read again whole at its next read, with no message twice and none it no longer holds', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const history = openHistory({ isInMemory: true })
    const transcript = { path: join(folderOf(project), 's1.jsonl'), folder: folderOf(project), session: s1, task: undefined }
    readSession(history, [transcript])
    const shard = history.shards.shard(weekOf(at(0)))
    shard.query("insert into messages (id, session, task, type, context, at, file, offset, length, part, built, source) values ('gone', (select id from names where name = 's1'), 0, 0, 1, 0, 1, 999999, 1, 0, 0, x'')").run()
    history.catalog.query("update sessions set indexed_by = 0 where id = 's1'").run()

    expect(readSession(history, [transcript])).toBe(true)
    expect(shard.query<{ id: string }, []>("select m.id from messages m join names s on s.id = m.session where s.name = 's1' order by m.offset, m.part").all().map((row) => row.id)).toEqual(['u1', 'a1:0', 'a1:1', 'r1', 'p1'])
    expect(readSession(history, [transcript])).toBe(false)
    history.close()
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
})

const withConfig = async (home: string, run: () => Promise<void> | void) => {
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    await run()
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
}

const transcriptsOf = (project: string): Parameters<typeof readSession>[1] => {
  const folder = folderOf(project)
  return [{ path: join(folder, 's1.jsonl'), folder, session: s1, task: undefined }, { path: join(folder, 's1/subagents/agent-a7.jsonl'), folder, session: s1, task: AgentId.parse('a7') }]
}

async function writeLongHistory(home: string): Promise<string> {
  const project = join(home, 'work/app')
  const filler = Array.from({ length: 10 }, (_, index) => ({ type: 'user', uuid: `f${index}`, timestamp: at(index), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Long prompt ${index} ${'x'.repeat(1_000_000)}` } }))
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines([...filler, ...conversation(project).map((row) => ('timestamp' in row ? { ...row, timestamp: at(20 + Number(row.timestamp.slice(17, 19))) } : row))]),
    [`${projectFolder(project)}/s1/subagents/agent-a7.jsonl`]: lines([{ type: 'user', uuid: 'x1', timestamp: at(22), message: { role: 'user', content: 'find the pane file' } }]),
    [`${projectFolder(project)}/s1/subagents/agent-a7.meta.json`]: JSON.stringify({ agentType: 'explorer', description: 'Find the pane', toolUseId: 'toolu_1' }),
  })
  return project
}

const taskIds = (history: History, project: string): string[] => readTasks(history, { session: s1, project, isNested: true }).map((task) => task.id)

test('a session read again whole, after its reader changed, stops at the end of a step and keeps every task it had before between the steps', async () => {
  const home = await temporaryHome()
  const project = await writeLongHistory(home)
  await withConfig(home, () => {
    const transcripts = transcriptsOf(project)
    const history = openHistory({ isInMemory: true })
    readSession(history, transcripts)
    const before = taskIds(history, project)
    history.catalog.query("update sessions set indexed_by = 0 where id = 's1'").run()

    readSession(history, transcripts, undefined, Date.now())
    const midway = taskIds(history, project)
    const isMidway = history.catalog.query<{ is_rebuilding: number }, []>("select is_rebuilding from sessions where id = 's1'").get()?.is_rebuilding
    while (readSession(history, transcripts, undefined, Date.now())) continue
    const after = taskIds(history, project)
    history.close()

    expect([before, midway, isMidway, after]).toEqual([['a7'], ['a7'], 1, ['a7']])
  })
})

test('a rewritten transcript is read again beside the rows it had, so a read between its steps returns every task the session had', async () => {
  const home = await temporaryHome()
  const project = await writeLongHistory(home)
  await withConfig(home, async () => {
    const transcripts = transcriptsOf(project)
    const history = openHistory({ isInMemory: true })
    readSession(history, transcripts)
    const [main] = transcripts
    if (main === undefined) throw new Error('no main transcript')
    const kept = (await readFile(main.path, 'utf8')).split('\n').filter((line) => !line.includes('"uuid":"p1"')).join('\n')
    await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: kept })

    readSession(history, transcripts, undefined, Date.now())
    const midway = taskIds(history, project)
    const isMidway = history.catalog.query<{ is_rebuilding: number }, []>("select is_rebuilding from sessions where id = 's1'").get()?.is_rebuilding
    while (readSession(history, transcripts, undefined, Date.now())) continue
    const prompts = history.catalog.query<{ prompt: string }, []>("select prompt from turns where session = 's1' and task = '' order by opened_at").all().map((turn) => turn.prompt)
    history.close()

    expect([midway, isMidway, prompts.includes('p1')]).toEqual([['a7'], 1, false])
  })
})

test('an index of the previous version opens at the new one in place, with every task, and reads no transcript again', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const store = join(home, 'data')
  const before = process.env['XDG_DATA_HOME']
  process.env['XDG_DATA_HOME'] = store
  try {
    await withConfig(home, () => {
      const transcripts = transcriptsOf(project)
      const older = openHistory()
      readSession(older, transcripts)
      for (const table of ['sessions', 'turns', 'contexts', 'tasks']) older.catalog.exec(`alter table ${table} drop column built`)
      older.catalog.exec('alter table sessions drop column repository_root')
      older.catalog.exec('pragma user_version = 25')
      older.close()

      const opened = openHistory()
      const version = opened.catalog.query<{ user_version: number }, []>('pragma user_version').get()?.user_version
      const tasks = taskIds(opened, project)
      const isRead = readSession(opened, transcripts)
      opened.close()

      expect([version, tasks, isRead]).toEqual([27, ['a7'], false])
    })
  } finally {
    if (before === undefined) delete process.env['XDG_DATA_HOME']
    else process.env['XDG_DATA_HOME'] = before
  }
})

test("a read by a message id or a turn seeks that id or turn, so a session with hundreds of thousands of messages costs it no walk of its rows", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const path = join(home, `${projectFolder(project)}/s1.jsonl`)
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([{ type: 'user', uuid: 'u1', timestamp: at(1), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Prompt' } }]) })
  const history = openHistory({ isInMemory: true })
  readSession(history, [{ path, folder: dirname(path), session: s1, task: undefined }])
  const shard = history.shards.shard(weekOf(at(1)))
  const named = (column: string, param: string) => `+m.${column} = (select id from names where name = ${param})`
  const plan = (where: string) => shard.query<{ detail: string }, [Record<string, string>]>(`explain query plan select m.row from messages m where ${named('session', '$session')} and ${named('task', '$task')} ${where} order by m.offset desc, m.part desc limit 1`).all({ $session: 's1', $task: '', $id: 'u1', $turn: 'u1', $type: 'reply' }).map((step) => step.detail).join('\n')

  expect(plan('and m.id = $id')).toContain('messages_by_id (id=?)')
  expect(plan('and m.turn = (select id from names where name = $turn) and m.type = (select id from names where name = $type)')).toContain('messages_by_turn (turn=? AND type=?)')
  history.close()
})

test("the index's write-ahead log stays bounded while a session keeps adding messages and two other threads keep reading the index", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const path = join(home, `${projectFolder(project)}/s1.jsonl`)
  const store = join(home, 'data')
  const shardPath = join(store, 'cmod/history/local', `${weekOf(at(0))}.sqlite`)
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([{ type: 'user', uuid: 'u0', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Prompt' } }]), 'reader.ts': `import { Database } from 'bun:sqlite'\nconst shard = new Database(${JSON.stringify(shardPath)})\nshard.exec('pragma busy_timeout = 120000')\npostMessage('reading')\nfor (;;) shard.query('select count(*), sum(length(id)) from messages').get()\n` })
  const before = process.env['XDG_DATA_HOME']
  process.env['XDG_DATA_HOME'] = store
  const history = openHistory()
  const transcript = [{ path, folder: dirname(path), session: s1, task: undefined }]
  readSession(history, transcript)
  const readers = [new Worker(join(home, 'reader.ts')), new Worker(join(home, 'reader.ts'))]
  try {
    await Promise.all(readers.map((reader) => new Promise((resolve) => (reader.onmessage = resolve))))
    let largest = 0
    for (let round = 0; round < 600; round += 1) {
      appendFileSync(path, lines(Array.from({ length: 10 }, (_, index) => ({ type: 'user', uuid: `u${round}-${index}`, timestamp: at(index), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Prompt ${round} ${index} ${crypto.randomUUID().repeat(60)}` } }))))
      readSession(history, transcript)
      largest = Math.max(largest, statSync(`${shardPath}-wal`).size, statSync(join(store, 'cmod/history.sqlite-wal')).size)
    }

    expect(largest).toBeLessThan(20_971_520)
  } finally {
    for (const reader of readers) reader.terminate()
    history.close()
    if (before === undefined) delete process.env['XDG_DATA_HOME']
    else process.env['XDG_DATA_HOME'] = before
  }
})

const metadataRow = (uuid: string, second: number, project: string, metadata: SessionMetadata) => ({ type: 'system', subtype: 'informational', uuid, timestamp: at(second), cwd: project, content: sessionMetadataText(metadata), isMeta: false, level: 'info' })

test('a session an agent started empty and then sent mail lists with its parent, as one a person prompted does', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const mail = '<cmod-message id="7" from="planner">\nReply OK.\n</cmod-message>'
  const mailRow = { type: 'attachment', uuid: 'n1', timestamp: at(2), cwd: project, attachment: { type: 'plugin_note', plugin: 'cmod', content: [{ type: 'text', text: mail }] } }
  await writeFiles(home, { [`${projectFolder(project)}/s7.jsonl`]: lines([metadataRow('m1', 1, project, { harness: claudeCodeHarness, parent: SessionId.parse('planner'), isHeadless: false, metadata: {} }), mailRow]) })
  await indexed(home)

  const listed = (await json(home, 'list', '--project', project)) as { id: string; parent?: string }[]

  expect(listed.map(({ id, parent }) => ({ id, parent }))).toEqual([{ id: 's7', parent: 'planner' }])
})

test('a session nobody started whose only prompt is mail from another session lists', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const mail = '<cmod-message id="7" from="planner">\nReply OK.\n</cmod-message>'
  const mailRow = { type: 'attachment', uuid: 'n1', timestamp: at(2), cwd: project, attachment: { type: 'plugin_note', plugin: 'cmod', content: [{ type: 'text', text: mail }] } }
  await writeFiles(home, { [`${projectFolder(project)}/s6.jsonl`]: lines([metadataRow('m1', 1, project, { harness: claudeCodeHarness, isHeadless: false, metadata: {} }), mailRow]) })
  await indexed(home)

  const listed = (await json(home, 'list', '--project', project)) as { id: string; parent?: string }[]

  expect(listed.map(({ id, parent }) => ({ id, parent }))).toEqual([{ id: 's6', parent: undefined }])
})

test('a session an agent started that never got a prompt lists with its parent, and one nobody started or prompted does not list', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const noteRow = (uuid: string) => ({ type: 'attachment', uuid, timestamp: at(2), cwd: project, attachment: { type: 'hook_additional_context', hookName: 'SessionStart', content: ['<demo_mod>\nStarted.\n</demo_mod>'] } })
  await writeFiles(home, {
    [`${projectFolder(project)}/s8.jsonl`]: lines([metadataRow('m1', 1, project, { harness: claudeCodeHarness, parent: SessionId.parse('planner'), isHeadless: false, metadata: {} }), noteRow('h1')]),
    [`${projectFolder(project)}/s9.jsonl`]: lines([metadataRow('m2', 1, project, { harness: claudeCodeHarness, isHeadless: false, metadata: {} }), noteRow('h2')]),
  })
  await indexed(home)

  const listed = (await json(home, 'list', '--project', project)) as { id: string; parent?: string }[]

  expect(listed.map(({ id, parent }) => ({ id, parent }))).toEqual([{ id: 's8', parent: 'planner' }])
})

test("the index reads each session's harness, parent, headless run, and metadata from its newest metadata row, and cmod/Sessions.sessions with metadata answers only the sessions whose entries hold it", async () => {
  const home = await temporaryHome()
  const { project, other } = await writeHistory(home)
  await appendFile(join(home, projectFolder(project), 's1.jsonl'), lines([metadataRow('m1', 7, project, { harness: claudeCodeHarness, parent: SessionId.parse('planner'), isHeadless: true, metadata: { anyhost: { effort: 'low' } } }), metadataRow('m2', 8, project, { harness: claudeCodeHarness, parent: SessionId.parse('planner'), isHeadless: true, metadata: { anyhost: { effort: 'xhigh', compactWindow: 200000 }, oneclaude: 'a@b.c' } })]))
  await appendFile(join(home, projectFolder(other), 's9.jsonl'), lines([metadataRow('m3', 31, other, { harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'xhigh' } } })]))
  await indexed(home)
  const serve = serveChanges(home)

  const listed = (await json(home, 'list', '--every-project')) as { id: string; harness: string; parent?: string; isHeadless: boolean; metadata: Record<string, unknown> }[]
  const xhigh = (await serve.tell('cmod/Sessions', 'sessions', [{ everyProject: true, metadata: { anyhost: { effort: 'xhigh' } } }])) as { id: string }[]
  const windowed = (await serve.tell('cmod/Sessions', 'sessions', [{ everyProject: true, metadata: { anyhost: { effort: 'xhigh', compactWindow: 200000 }, oneclaude: 'a@b.c' } }])) as { id: string }[]
  const low = (await serve.tell('cmod/Sessions', 'sessions', [{ everyProject: true, metadata: { anyhost: { effort: 'low' } } }])) as { id: string }[]

  expect(listed.map(({ id, harness, parent, isHeadless, metadata }) => ({ id, harness, parent, isHeadless, metadata })).toSorted((first, second) => first.id.localeCompare(second.id))).toEqual([
    { id: 's0', harness: 'claude-code', parent: undefined, isHeadless: false, metadata: {} },
    { id: 's1', harness: 'claude-code', parent: SessionId.parse('planner'), isHeadless: true, metadata: { anyhost: { effort: 'xhigh', compactWindow: 200000 }, oneclaude: 'a@b.c' } },
    { id: 's9', harness: 'claude-code', parent: undefined, isHeadless: false, metadata: { anyhost: { effort: 'xhigh' } } },
  ])
  expect(xhigh.map(({ id }) => id).toSorted()).toEqual(['s1', 's9'])
  expect(windowed.map(({ id }) => id)).toEqual(['s1'])
  expect(low).toEqual([])
})

test('an index row an older cmod stored with labels and no metadata lists with metadata {}, and a list with no metadata filter keeps it', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  await indexed(home)
  const db = new Database(join(home, '.local/share/cmod/history.sqlite'))
  db.exec('pragma busy_timeout = 10000')
  db.query("update sessions set metadata = ? where id = 's0'").run('{"harness":"claude-code","isHeadless":false,"labels":{}}')
  db.close()

  const listed = (await json(home, 'list', '--every-project')) as { id: string; metadata: Record<string, unknown> }[]

  expect(listed.find(({ id }) => id === 's0')?.metadata).toEqual({})
})

test("a session list reads each session's parent from the index alone, and indexing a fork's session finds its parent", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { [`${projectFolder(project)}/s2.jsonl`]: lines([{ ...conversation(project)[0], timestamp: at(20) }, { type: 'user', uuid: 'f1', timestamp: at(21), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Try the other pane' } }]) })
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const db = openHistory({ isInMemory: true })
    const transcript = (session: SessionId) => ({ path: join(folderOf(project), `${session}.jsonl`), folder: folderOf(project), session, task: undefined })
    readSession(db, [transcript(s1)])
    readSession(db, [transcript(s2)])

    const listed = listSessions(db, { project, everyProject: false, since: undefined }).find((session) => session.id === 's2')

    expect(listed?.forkedFrom).toBeUndefined()
    indexSessions(db, [s2])
    expect(getSession(db, { session: s2, project, held: [] })?.forkedFrom).toBe(s1)
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
})

test("a session that a branch copied never lists the branch as its own parent, even when the branch's first row is older", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const branch = SessionId.parse('s3')
  const copied = conversation(project).slice(0, 2).map((row) => ({ ...row, sessionId: branch, forkedFrom: { sessionId: 's1', messageUuid: row.uuid } }))
  await writeFiles(home, { [`${projectFolder(project)}/s3.jsonl`]: lines([{ type: 'user', uuid: 'h0', timestamp: at(0, 10), cwd: project, sessionId: branch, forkedFrom: { sessionId: 's1', messageUuid: 'h0' }, origin: { kind: 'human' }, message: { role: 'user', content: 'Start the branch' } }, ...copied, { type: 'user', uuid: 'b1', timestamp: at(9), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Try the branch' } }]) })
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const db = openHistory({ isInMemory: true })
    const transcript = (session: SessionId) => ({ path: join(folderOf(project), `${session}.jsonl`), folder: folderOf(project), session, task: undefined })
    readSession(db, [transcript(s1)])
    readSession(db, [transcript(branch)])

    indexSessions(db, [s1, branch])

    expect(getSession(db, { session: branch, project, held: [] })?.forkedFrom).toBe(s1)
    expect(getSession(db, { session: s1, project, held: [] })?.forkedFrom).toBeUndefined()
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
})

test('closing the conversation index fails each call still waiting, so cmod serve stops at once while the index is busy', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const index = openIndex()
    const listing = index.listSessions({ project, everyProject: true, since: undefined })

    await index.close()

    await expect(listing).rejects.toThrow('The conversation index closed.')
  } finally {
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test("findSession answers only what the index already holds, so cmod serve accepts a running session's mail while the index rebuilds, and getSession indexes the transcript first", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const index = openIndex()
    const request = { session: s1, project, held: [] }

    const found = await index.findSession(request)
    const got = await index.getSession(request)
    await index.close()

    expect({ found, got: got?.id }).toEqual({ found: undefined, got: s1 })
  } finally {
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

async function asResumedOn(home: string, project: string): Promise<void> {
  const before = { CLAUDE_CONFIG_DIR: process.env['CLAUDE_CONFIG_DIR'], XDG_DATA_HOME: process.env['XDG_DATA_HOME'] }
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  try {
    await openFromLastCompaction(NativeId.parse('s1'), project)
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

test('a resume links the transcript in as a summarized segment and opens only what the last compaction kept, every read and fresh index holds the whole conversation, a segment not yet in place reads nothing, and a move cut short reads whole and completes at the next resume', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const folder = join(home, projectFolder(project))
  const transcript = join(folder, 's1.jsonl')
  const prompt = (uuid: string, second: number, text: string) => ({ type: 'user', uuid, timestamp: at(second), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: text } })
  const answer = (uuid: string, second: number, text: string) => ({ type: 'assistant', uuid, timestamp: at(second), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }] } })
  const boundary = (uuid: string, second: number, kept: readonly string[]) => ({ type: 'system', subtype: 'compact_boundary', uuid, parentUuid: null, timestamp: at(second), compactMetadata: { trigger: 'manual', preservedMessages: { anchorUuid: `${uuid}-summary`, uuids: kept } } })
  const summary = (uuid: string, second: number) => ({ type: 'user', uuid: `${uuid}-summary`, parentUuid: uuid, isCompactSummary: true, timestamp: at(second), message: { role: 'user', content: 'Summary: the code word is BLUE-HERON.' } })
  const mode = { type: 'mode', mode: 'normal', sessionId: 's1' }
  const firstPart = [
    { type: 'custom-title', customTitle: 'Herons', sessionId: 's1' },
    prompt('u1', 0, 'Remember BLUE-HERON'),
    answer('a1', 1, 'Noted.'),
    prompt('u2', 2, 'Write about kingfishers'),
    answer('a2', 3, 'Kingfishers dive.'),
    mode,
    boundary('b1', 4, ['u2', 'a2']),
    summary('b1', 5),
    prompt('u3', 6, 'Remember GREEN-FINCH'),
    { type: 'custom-title', customTitle: 'Herons and finches', sessionId: 's1' },
  ]
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(firstPart) })
  const whole = await json(home, 'read', 'messages', 's1', '--project', project)
  const firstSegment = { file: 'summarized/1.jsonl', to: { uuid: 'b1', offset: lines(firstPart.slice(0, 6)).length } }

  await asResumedOn(home, project)

  const opened = [prompt('u2', 2, 'Write about kingfishers'), answer('a2', 3, 'Kingfishers dive.'), mode, ...firstPart.slice(6)]
  expect(await readFile(transcript, 'utf8')).toBe(lines(opened))
  expect(await readFile(join(folder, 's1/summarized/1.jsonl'), 'utf8')).toBe(lines(firstPart))
  expect(JSON.parse(await readFile(join(folder, 's1/summarized.json'), 'utf8'))).toEqual({ boundary: 'b1', segments: [firstSegment] })
  expect(await json(home, 'read', 'messages', 's1', '--project', project)).toEqual(whole)
  expect(await json(home, 'read', 'messages', 's1', '--project', project, '--transcripts', join(home, '.claude'))).toEqual(whole)

  await rename(join(folder, 's1/summarized/1.jsonl'), join(home, 'segment.jsonl'))
  expect(await json(home, 'read', 'messages', 's1', '--project', project)).toEqual([])
  await rename(join(home, 'segment.jsonl'), join(folder, 's1/summarized/1.jsonl'))
  expect(await json(home, 'read', 'messages', 's1', '--project', project)).toEqual(whole)

  const secondPart = [prompt('u4', 7, 'Write about finches'), boundary('b2', 8, ['u4']), summary('b2', 9), prompt('u5', 10, 'List both code words')]
  await appendFile(transcript, lines(secondPart))
  const longer = await json(home, 'read', 'messages', 's1', '--project', project)
  const beforeSecond = [...opened, ...secondPart]
  const marked = { boundary: 'b2', segments: [firstSegment, { file: 'summarized/2.jsonl', from: { uuid: 'b1', offset: lines(opened.slice(0, 3)).length }, to: { uuid: 'b2', offset: lines([...opened, prompt('u4', 7, 'Write about finches')]).length } }] }
  await writeFiles(home, { [`${projectFolder(project)}/s1/summarized/2.jsonl`]: lines(beforeSecond), [`${projectFolder(project)}/s1/summarized.json`]: JSON.stringify(marked) })
  expect(await json(home, 'read', 'messages', 's1', '--project', project, '--transcripts', join(home, '.claude'))).toEqual(longer)
  await asResumedOn(home, project)
  await asResumedOn(home, project)

  expect(await readFile(transcript, 'utf8')).toBe(lines([mode, firstPart[9] as object, ...secondPart]))
  expect(await readFile(join(folder, 's1/summarized/2.jsonl'), 'utf8')).toBe(lines(beforeSecond))
  expect(JSON.parse(await readFile(join(folder, 's1/summarized.json'), 'utf8'))).toEqual(marked)
  expect(await json(home, 'read', 'messages', 's1', '--project', project)).toEqual(longer)
  expect(await json(home, 'read', 'messages', 's1', '--project', project, '--transcripts', join(home, '.claude'))).toEqual(longer)
})

test('a resume moves the transcript in the folder Claude Code resumes it from, though another project folder holds an older copy of the session', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const older = join(home, 'work/aa')
  const prompt = (uuid: string, text: string) => ({ type: 'user', uuid, timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: text } })
  const rows = [prompt('u1', 'Remember BLUE-HERON'), prompt('u2', 'Write about kingfishers'), { type: 'system', subtype: 'compact_boundary', uuid: 'b1', parentUuid: null, timestamp: at(1), compactMetadata: { preservedMessages: { uuids: ['u2'] } } }, prompt('u3', 'Remember GREEN-FINCH')]
  const copy = lines([prompt('o1', 'An older copy')])
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(rows), [`${projectFolder(older)}/s1.jsonl`]: copy })

  await asResumedOn(home, project)

  expect(await readFile(join(home, projectFolder(project), 's1.jsonl'), 'utf8')).toBe(lines(rows.slice(1)))
  expect(await readFile(join(home, projectFolder(project), 's1/summarized/1.jsonl'), 'utf8')).toBe(lines(rows))
  expect(await readFile(join(home, projectFolder(older), 's1.jsonl'), 'utf8')).toBe(copy)
})

test("a deleted subagent transcript leaves the index in the pass its session's change starts, and another session's subagent stays", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { [`${projectFolder(project)}/s0/subagents/agent-b2.jsonl`]: lines([{ type: 'user', uuid: 'y1', timestamp: at(2), message: { role: 'user', content: 'find the other pane' } }]) })
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const db = openHistory({ isInMemory: true })
    indexSessions(db)
    await rm(join(home, `${projectFolder(project)}/s1/subagents/agent-a7.jsonl`))
    await rm(join(home, `${projectFolder(project)}/s0/subagents/agent-b2.jsonl`))

    indexSessions(db, [s1])
    const files = db.catalog.query<{ path: string }, []>('select path from files order by path').all().map(({ path }) => basename(path)).toSorted()

    expect(files).toEqual(['agent-b2.jsonl', 's0.jsonl', 's1.jsonl', 's9.jsonl'])
    db.close()
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
})

test("a pass that names the files a change touched reads only those, and leaves an append to an unnamed file for the next whole pass", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const subagents = join(home, `${projectFolder(project)}/s1/subagents`)
  await writeFiles(home, { [`${projectFolder(project)}/s1/subagents/agent-a8.jsonl`]: lines([{ type: 'user', uuid: 'z1', timestamp: at(2), message: { role: 'user', content: 'count the panes' } }]) })
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const db = openHistory({ isInMemory: true })
    indexSessions(db)
    await appendFile(join(subagents, 'agent-a7.jsonl'), lines([{ type: 'user', uuid: 'a7-2', timestamp: at(3), message: { role: 'user', content: 'named append' } }]))
    await appendFile(join(subagents, 'agent-a8.jsonl'), lines([{ type: 'user', uuid: 'a8-2', timestamp: at(3), message: { role: 'user', content: 'unnamed append' } }]))
    const behind = () =>
      db.catalog
        .query<{ path: string; offset: number }, []>("select path, offset from files where path like '%agent-a%'")
        .all()
        .flatMap(({ path, offset }) => (offset < statSync(path).size ? [basename(path)] : []))

    indexSessions(db, [s1], { [s1]: [join(subagents, 'agent-a7.jsonl')] })
    const afterNamed = behind()
    indexSessions(db, [s1])
    const afterWhole = behind()

    expect([afterNamed, afterWhole]).toEqual([['agent-a8.jsonl'], []])
    db.close()
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
})

test("a named transcript deleted while its session is marked leaves the index in that pass, and another session's deleted file waits for its own change", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { [`${projectFolder(project)}/s0/subagents/agent-b2.jsonl`]: lines([{ type: 'user', uuid: 'y1', timestamp: at(2), message: { role: 'user', content: 'find the other pane' } }]) })
  const configRoot = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const db = openHistory({ isInMemory: true })
    indexSessions(db)
    const named = join(home, `${projectFolder(project)}/s1/subagents/agent-a7.jsonl`)
    await rm(named)
    await rm(join(home, `${projectFolder(project)}/s0/subagents/agent-b2.jsonl`))

    indexSessions(db, [s1], { [s1]: [named] })
    const files = db.catalog.query<{ path: string }, []>('select path from files').all().map(({ path }) => basename(path)).toSorted()

    expect(files).toEqual(['agent-b2.jsonl', 's0.jsonl', 's1.jsonl', 's9.jsonl'])
    db.close()
  } finally {
    if (configRoot === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = configRoot
  }
})

test('the index answers which work it did since it last answered, with its calls and time, and nothing when it did none', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex({ waitMs: 0 })
  try {
    await index.indexSessions([s1])
    await index.indexSessions([s1])
    await index.listSessions({ project, everyProject: false, since: undefined })

    const work = index.work()

    expect(work.map(({ method, calls }) => [method, calls]).toSorted()).toEqual([['indexSessions', 2], ['listSessions', 1]])
    expect(work.every(({ ms, runMs }) => runMs > 0 && runMs <= ms)).toBe(true)
    expect(index.work()).toEqual([])
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('identical session lists asked while one is being read share that read, and a list asked after it answered reads again', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex({ waitMs: 0 })
  const asked = { project, everyProject: false, since: undefined }
  const listCalls = () => index.work().find(({ method }) => method === 'listSessions')?.calls ?? 0
  try {
    await index.indexSessions([s1])
    index.work()

    const [first, second] = await Promise.all([index.listSessions(asked), index.listSessions(asked)])
    const shared = listCalls()
    const later = await index.listSessions(asked)

    expect([shared, listCalls()]).toEqual([1, 1])
    expect(second).toEqual(first)
    expect(later).toEqual(first)
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})
