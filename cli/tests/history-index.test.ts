import { Database } from 'bun:sqlite'
import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { appendFileSync, statSync } from 'node:fs'
import { appendFile, readFile, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { claudeCodeHarness, sessionMetadataText, type SessionMetadata } from '@cmodjs/core/src/records.js'
import { AgentId, NativeId, SessionId } from '@cmodjs/core/src/ids.js'
import { backfillReplies, folderOf, getSession, indexSessions, listSessions, openHistory, openIndex, readSession, readTasks, type History } from '../src/history.js'
import { openFromLastCompaction } from './claude-code/adapter.js'
import { weekOf } from '../src/shards.js'
import { deleteTemporaryHomes, serveChanges, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'
import { at, cmod, conversation, ids, indexed, json, lines, projectFolder, s1, s2, stopServes, storedIds, writeHistory, writeLockOn } from './history-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)
afterEach(stopServes)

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

test('a title asked for a session with no conversation file searches the folders once, and answers once the index reads that file', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const session = '0b7c2f4e-1111-4222-8333-944445555666'
  const rows = [{ type: 'user', uuid: 'u0', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Upgrade' } }, { type: 'custom-title', customTitle: 'Upgrade', sessionId: session }]
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex()
  try {
    const asked = await index.titles([session])
    await writeFiles(home, { [`${projectFolder(project)}/${session}.jsonl`]: lines(rows) })
    const beforeIndexed = await index.titles([session])
    await index.indexSessions([SessionId.parse(session)])
    const indexed = await index.titles([session])

    expect([asked, beforeIndexed, indexed]).toEqual([[], [], [{ id: session, title: 'Upgrade' }]])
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

test("sessions read state names the agent a session was changed to while another cmod holds the index's write lock, also once its next start wrote the older one again", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await json(home, 'read', 'messages', 's1', '--project', project)
  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'agent-setting', agentSetting: 'cto', sessionId: 's1' }, { type: 'cmod-settings', agentType: 'jarvis', sessionId: 's1' }, { type: 'agent-setting', agentSetting: 'cto', sessionId: 's1' }]))
  const holder = writeLockOn(home)

  const state = await cmod(home, 'sessions', 'read', 'state', 's1', '--project', project)
  holder.catalog.exec('rollback')
  holder.close()

  expect([state.exitCode, JSON.parse(state.stdout)]).toEqual([0, expect.objectContaining({ agentType: 'jarvis' })])
})

test('sessions read state of a session with no transcript on this computer says it reads only this computer, and which command reads it on any device', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  const state = await cmod(home, 'sessions', 'read', 'state', 'elsewhere', '--project', project)

  expect([state.exitCode, state.stderr]).toEqual([1, 'cmod sessions: cmod sessions read state reads what a conversation on this computer resumes from, and session elsewhere has no transcript on this computer. cmod sessions read turns elsewhere reads it on any device.\n'])
})

test('sessions read state names the agent a session was changed to, as sessions list does, also once its next start wrote the older one again', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'agent-setting', agentSetting: 'cto', sessionId: 's1' }, { type: 'cmod-settings', agentType: 'jarvis', sessionId: 's1' }, { type: 'agent-setting', agentSetting: 'cto', sessionId: 's1' }]))

  await indexed(home)
  const listed = (await json(home, 'list', '--project', project)) as readonly { readonly id: string; readonly agentType?: string }[]
  const state = (await json(home, 'read', 'state', 's1', '--project', project)) as { readonly agentType?: string }

  expect([listed.find(({ id }) => id === 's1')?.agentType, state.agentType]).toEqual(['jarvis', 'jarvis'])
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
      for (const column of ['repository_root', 'model_choice', 'effort_choice', 'agent_choice']) older.catalog.exec(`alter table sessions drop column ${column}`)
      older.catalog.exec('drop table replies')
      older.catalog.exec('drop table reply_backfill')
      older.catalog.exec('drop index turns_by_time')
      older.catalog.exec('pragma user_version = 25')
      older.close()

      const opened = openHistory()
      const version = opened.catalog.query<{ user_version: number }, []>('pragma user_version').get()?.user_version
      const tasks = taskIds(opened, project)
      const isRead = readSession(opened, transcripts)
      opened.close()

      expect([version, tasks, isRead]).toEqual([32, ['a7'], false])
    })
  } finally {
    if (before === undefined) delete process.env['XDG_DATA_HOME']
    else process.env['XDG_DATA_HOME'] = before
  }
})

test('the replies an older index skipped are read in slices, and each is kept once', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const path = join(home, `${projectFolder(project)}/s1.jsonl`)
  const reply = (id: string, second: number) => ({ type: 'assistant', uuid: id, timestamp: at(second), cwd: project, message: { id, role: 'assistant', model: 'claude-opus-5-5', content: [], usage: { input_tokens: second, output_tokens: 1 } } })
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([reply('a1', 1), reply('a2', 2), reply('a3', 3)]) })
  const history = openHistory({ isInMemory: true })
  readSession(history, [{ path, folder: dirname(path), session: s1, task: undefined }])
  history.catalog.exec('delete from replies; insert into reply_backfill (file) select id from files')

  let slices = 1
  while (!backfillReplies(history, 0)) slices += 1

  expect(history.catalog.query<{ id: string; input: number }, []>('select id, input from replies order by at').all()).toEqual([{ id: 'a1', input: 1 }, { id: 'a2', input: 2 }, { id: 'a3', input: 3 }])
  expect(slices).toBeGreaterThan(1)
  history.close()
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

test('a list of the running sessions names only them, and shows no last turn when two turns opened in one millisecond and the later one is still open', () => {
  const db = openHistory({ isInMemory: true })
  const addSession = db.catalog.query('insert into sessions (id, folder, last_at, is_prompted) values (?, ?, ?, 1)')
  for (const id of ['a', 'b', 'c']) addSession.run(id, folderOf('/work'), '2026-12-23T07:00:00.000Z')
  const addTurn = db.catalog.query("insert into turns (session, task, prompt, context, opened_at, closed_at) values (?, '', ?, 0, ?, ?)")
  addTurn.run('a', 'first', '2026-12-23T07:00:00.000Z', '2026-12-23T07:00:00.000Z')
  addTurn.run('a', 'second', '2026-12-23T07:00:00.000Z', null)
  addTurn.run('b', 'only', '2026-12-23T07:00:01.000Z', '2026-12-23T07:00:02.000Z')
  addTurn.run('c', 'other', '2026-12-23T07:00:01.000Z', '2026-12-23T07:00:02.000Z')

  const listed = listSessions(db, { project: '/work', everyProject: true, since: undefined, running: true, held: [], harnessRunning: ['a', 'b'] })

  expect(listed.map(({ id, lastTurn }) => [id, lastTurn?.at])).toEqual([['a', undefined], ['b', '2026-12-23T07:00:02.000Z']])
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

test('a resume links the transcript in as a summarized segment and opens only what the last compaction kept, every read and fresh index holds the whole conversation, a segment not yet in place reads nothing, a move cut short reads whole and completes at the next resume, and an archive another one overwrote hides only its own messages', async () => {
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

  await writeFiles(home, { [`${projectFolder(project)}/s1/summarized/1.jsonl`]: lines(beforeSecond) })
  const isBeforeFirst = (message: { readonly text?: string }) => ['Remember BLUE-HERON', 'Noted.'].includes(message.text ?? '')
  const pastBadArchive = (await json(home, 'read', 'messages', 's1', '--project', project, '--transcripts', join(home, '.claude'))) as readonly { readonly text?: string }[]
  expect(pastBadArchive.map((message) => message.text)).toEqual((longer as readonly { readonly text?: string }[]).filter((message) => !isBeforeFirst(message)).map((message) => message.text))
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
    expect(work.every(({ ms, runMs, toWorkerMs, backMs }) => toWorkerMs !== undefined && backMs !== undefined && toWorkerMs >= 0 && backMs >= 0 && toWorkerMs + runMs + backMs <= ms + 5)).toBe(true)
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

test('the index tells the most calls of a method it had in flight at once since it last answered', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex({ waitMs: 0 })
  const peakOf = (method: string) => index.work().find((each) => each.method === method)?.peak
  try {
    await index.indexSessions([s1])
    index.work()

    await Promise.all([1, 2, 3, 4].map((count) => index.getSession({ session: s1, project, held: Array.from({ length: count }, (_, at) => String(at)), harnessRunning: [] })))
    const burst = peakOf('getSession')
    await index.getSession({ session: s1, project, held: [], harnessRunning: [] })
    const single = peakOf('getSession')

    expect([burst, single]).toEqual([4, 1])
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('the index answers titles in one query, reads an unindexed session that has a transcript here, and asks nothing for one it holds no file of', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex({ waitMs: 0 })
  const elsewhere = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  try {
    const unindexed = await index.titles([s1, elsewhere])
    const first = index.work()
    const afterUnindexed = { titlesOf: first.find((each) => each.method === 'titlesOf')?.calls, getSession: first.find((each) => each.method === 'getSession')?.by }
    await index.indexSessions([s1])
    index.work()
    const indexed = await index.titles([s1, elsewhere])
    const second = index.work()
    const afterIndexed = { titlesOf: second.find((each) => each.method === 'titlesOf')?.calls, getSession: second.find((each) => each.method === 'getSession') }
    const title = (await index.getSession({ session: s1, project, held: [], harnessRunning: [] }))?.title ?? ''

    expect({ unindexed, afterUnindexed, indexed, afterIndexed }).toEqual({ unindexed: [{ id: s1, title }], afterUnindexed: { titlesOf: 1, getSession: { titleOf: 1 } }, indexed: [{ id: s1, title }], afterIndexed: { titlesOf: 1, getSession: undefined } })
    expect(title).not.toBe('')
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('the index counts each getSession and findSession call by the caller that named itself, even when identical calls share one read', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex({ waitMs: 0 })
  try {
    await index.indexSessions([s1])
    index.work()

    const request = { session: s1, project, held: [], harnessRunning: [] }
    await Promise.all([index.getSession({ ...request, by: 'dataOf' }), index.getSession({ ...request, by: 'dataOf' }), index.getSession({ ...request, by: 'titleOf' }), index.findSession({ ...request, by: 'session' }), index.getSession(request)])

    expect(index.work().find((each) => each.method === 'getSession')?.by).toEqual({ dataOf: 2, titleOf: 1, session: 1, unnamed: 1 })
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('identical session reads asked while one is being read share that read, and a read asked after it answered reads again', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const before = { data: process.env['XDG_DATA_HOME'], config: process.env['CLAUDE_CONFIG_DIR'] }
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const index = openIndex({ waitMs: 0 })
  const asked = { session: s1, project, held: [], harnessRunning: [] }
  const readCalls = () => index.work().find(({ method }) => method === 'getSession')?.calls ?? 0
  try {
    await index.indexSessions([s1])
    index.work()

    const answers = await Promise.all([index.getSession(asked), index.getSession(asked), index.getSession(asked)])
    const shared = readCalls()
    const later = await index.getSession(asked)

    expect([shared, readCalls()]).toEqual([1, 1])
    expect(answers[0]).toBeDefined()
    expect(answers[1]).toEqual(answers[0])
    expect(answers[2]).toEqual(answers[0])
    expect(later).toEqual(answers[0])
  } finally {
    await index.close()
    for (const [name, value] of [['XDG_DATA_HOME', before.data], ['CLAUDE_CONFIG_DIR', before.config]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test("a session whose last answer is Claude Code's own synthetic message keeps the model that last answered, so a resume starts on that model", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const prompt = (uuid: string, second: number, text: string) => ({ type: 'user', uuid, timestamp: at(second), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: text } })
  const answer = (uuid: string, second: number, model: string, text: string) => ({ type: 'assistant', uuid, timestamp: at(second), cwd: project, message: { role: 'assistant', model, content: [{ type: 'text', text }] } })
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([prompt('u1', 0, 'Plan the week'), answer('a1', 1, 'claude-opus-5-5', 'Planned.'), prompt('u2', 2, 'ok'), answer('a2', 3, '<synthetic>', 'No response requested.')]) })
  await indexed(home)

  const listed = (await json(home, 'list', '--project', project)) as { id: string; model: string }[]

  expect(listed.map(({ id, model }) => ({ id, model }))).toEqual([{ id: 's1', model: 'claude-opus-5-5' }])
})
