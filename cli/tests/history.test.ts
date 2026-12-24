import { Database } from 'bun:sqlite'
import { afterAll, afterEach, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { appendFileSync, existsSync, readdirSync } from 'node:fs'
import { appendFile, chmod, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { HarnessId, NativeId } from '@cmodjs/core/src/ids.js'
import { folderOf, followSessions, openHistory } from '../src/history.js'
import { list } from './claude-code/adapter.js'
import { runningOf, type Running } from '../src/running.js'
import { cmodExecutable, cmodWith as cmodWithHere, deleteTemporaryHomes, environment, servedChanges, spawned, spawningTestLimitMs, startCmod, procStartOf, temporaryHome, writeFiles } from './cmod.js'
import { at, cmod, cmodWith, conversation, defaultRelease, firstTurn, ids, indexed, json, lines, mainMessages, outside, projectFolder, s1, served, serves, stopServes, storedIds, storedRows, writeHistory } from './history-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)
afterEach(stopServes)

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

test("--subagent naming the background session a task started reads that session's usage, as the id cmod sessions read subagents prints", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { [`${projectFolder(project)}/c1.jsonl`]: lines([{ type: 'assistant', uuid: 'y1', timestamp: at(3), message: { role: 'assistant', model: 'claude-haiku-5', content: [{ type: 'text', text: 'done' }], usage: { input_tokens: 10, cache_read_input_tokens: 900, cache_creation_input_tokens: 80, output_tokens: 10 } } }]) })

  expect(await json(home, 'read', 'usage', 's1', '--project', project, '--subagent', 'c1')).toEqual({ model: 'claude-haiku-5', contextWindow: { tokenCount: 1000 } })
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
      { type: 'user', uuid: 'c2', timestamp: at(5), isCompactSummary: true, message: { role: 'user', content: 'This session is being continued from a previous conversation.' } },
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

test('a session read a page at a time reads as it does whole, and a page after a message it no longer holds fails', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const time = (second: number) => new Date(Date.UTC(2026, 9, 11, 10, 0, 0) + second * 1000).toISOString()
  const prompt = (at: number) => ({ type: 'user', uuid: `u${at}`, timestamp: time(at), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `step ${at}` } })
  const rows = [
    ...Array.from({ length: 99 }, (_, at) => prompt(at)),
    { type: 'assistant', uuid: 'call', timestamp: time(99), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 'toolu_1', name: 'Read', input: { file_path: join(project, 'a.ts') } }] } },
    { type: 'user', uuid: 'result', timestamp: time(100), cwd: project, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'read' }] } },
    ...Array.from({ length: 149 }, (_, at) => prompt(101 + at)),
  ]
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(rows) })
  const serve = await servedChanges(home)
  serves.set(home, serve.serving)
  const read = async (options: object) => (await serve.tell('cmod/Sessions', 'read', ['s1', 'messages', { project, ...options }])) as { id: string }[]

  const whole = await read({})
  const first = await read({ limit: 100 })
  const second = await read({ limit: 100, after: first.at(-1)?.id })
  const third = await read({ limit: 100, after: second.at(-1)?.id })
  const printed = await cmod(home, 'sessions', 'read', 'messages', 's1', '--project', project, '--json')
  const listed = await cmod(home, 'sessions', 'read', 'messages', 's1', '--project', project)
  const past = await cmod(home, 'sessions', 'read', 'messages', 's1', '--project', project, '--after', 'gone', '--json')

  expect([whole.length, first.length, second.length, third.length]).toEqual([250, 100, 100, 50])
  expect([...first, ...second, ...third]).toEqual(whole)
  await expect(read({ limit: 100, after: 'gone' })).rejects.toThrow('The transcripts of s1 changed while cmod read them. Run the command again.')
  expect(printed).toEqual({ exitCode: 0, stdout: `${JSON.stringify(whole)}\n`, stderr: '' })
  expect(listed.stdout.split('\n').map((line) => line.split('  ')[1]).filter(Boolean)).toEqual(whole.map((message) => message.id))
  expect(past).toEqual({ exitCode: 0, stdout: '[]\n', stderr: '' })

  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([prompt(250), prompt(251)]))
  expect((await read({ limit: 100, after: 'u250' })).map((message) => message.id)).toEqual(['u251'])
  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([prompt(252)]))
  expect((await read({ limit: 100, after: 'u251' })).map((message) => message.id)).toEqual(['u252'])
  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([prompt(253)]))
  expect((await read({ limit: 100, after: second.at(-1)?.id })).map((message) => message.id).slice(-3)).toEqual(['u251', 'u252', 'u253'])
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
    { agent: expect.stringMatching(/^ag_[a-z2-7]{12}$/), pinned: false, resting: false, roles: [], roleSettings: {}, id: 's1', title: 'Tree pane rename', project, cwd: project, model: 'claude-opus-5-5', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: at(0), lastAt: at(6), isRunning: true, process: expect.any(Object), device: expect.any(Object), release: defaultRelease },
    { agent: expect.stringMatching(/^ag_[a-z2-7]{12}$/), pinned: false, resting: false, roles: [], roleSettings: {}, id: 's0', title: 'Add the tree pane', project, cwd: project, model: '', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: at(0, 1), lastAt: at(0, 1), isRunning: false, device: expect.any(Object), release: defaultRelease },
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
  const late = { agent: expect.stringMatching(/^ag_[a-z2-7]{12}$/), pinned: false, resting: false, roles: [], roleSettings: {}, id: 'late', title: 'Start the late session', project, cwd: project, model: '', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: at(4), lastAt: at(4), isRunning: false, device: expect.any(Object), release: defaultRelease }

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
  expect(version).toBe(32)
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
  newer.exec('pragma user_version = 33')
  newer.close()
  const refused = await cmod(home, 'sessions', 'index')

  expect(ids(rebuilt)).toEqual(['u1', 'o1'])
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod sessions: A newer cmod built the conversation index at version 33, and this cmod reads version 32. Run cmod update cmod.\n'])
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
