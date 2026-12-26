import { Database } from 'bun:sqlite'
import { afterAll, afterEach, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { appendFileSync, statSync } from 'node:fs'
import { appendFile, mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { claudeCodeHarness, sessionMetadataText, type SessionMetadata } from '@cmodjs/core/src/records.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { openStore } from '../src/database.js'
import { harnessSource } from '../src/harness-source.js'
import { getSession, indexSessions, listSessions, openHistory, openIndex, readReplies, readSession, readTasks, searchMessages, type History } from '../src/history.js'
import type { Harness } from '../src/launch.js'
import { weekOf } from '../src/shards.js'
import { NotConnected, type Source } from '../src/source.js'
import { deleteTemporaryHomes, serveChanges, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'
import { changes, messages, sessions, state } from './claude-code/reads.js'
import { adapterSource, at, cmod, conversation, ids, indexed, inHome, json, lines, projectFolder, s1, s2, stopServes, storedIds, withHistory, withIndex, writeHistory, writeLockOn } from './history-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)
afterEach(stopServes)

const metadataRow = (uuid: string, second: number, project: string, metadata: SessionMetadata) => ({ type: 'system', subtype: 'informational', uuid, timestamp: at(second), cwd: project, content: sessionMetadataText(metadata), isMeta: false, level: 'info' })

async function startedUnder(home: string, session: string, parent: string): Promise<void> {
  await mkdir(join(home, '.local/share/cmod'), { recursive: true })
  const store = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
  store.create({ name: 'sessions', isReplicated: true }).put({ id: session, body: { started: { parent } }, base: null })
  store.close()
}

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

test('a transcript rewritten under the index returns its new messages', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await json(home, 'read', 'messages', 's1', '--project', project)
  const rewritten = [{ type: 'user', uuid: 'n1', timestamp: at(20), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `A new first prompt ${'that is longer than before '.repeat(20)}` } }]
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([...rewritten, ...conversation(project)]) })

  expect(ids(await json(home, 'read', 'messages', 's1', '--project', project))).toEqual(['n1', 'u1', 'a1:0', 'a1:1', 'r1', 'p1'])
  expect(await json(home, 'read', 'tasks', 's1', '--project', project)).toEqual([{ id: 'a7', title: 'Find the pane', agentType: 'explorer', openedBy: 'toolu_1', openedAt: at(1), closedAt: at(5), status: 'completed' }])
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

test('a session an agent started empty and then sent mail lists with its parent, as one a person prompted does', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const mail = '<cmod-message id="7" from="planner">\nReply OK.\n</cmod-message>'
  const mailRow = { type: 'attachment', uuid: 'n1', timestamp: at(2), cwd: project, attachment: { type: 'plugin_note', plugin: 'cmod', content: [{ type: 'text', text: mail }] } }
  await writeFiles(home, { [`${projectFolder(project)}/s7.jsonl`]: lines([metadataRow('m1', 1, project, { harness: claudeCodeHarness, isHeadless: false, metadata: {} }), mailRow]) })
  await startedUnder(home, 's7', 'planner')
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
    [`${projectFolder(project)}/s8.jsonl`]: lines([metadataRow('m1', 1, project, { harness: claudeCodeHarness, isHeadless: false, metadata: {} }), noteRow('h1')]),
    [`${projectFolder(project)}/s9.jsonl`]: lines([metadataRow('m2', 1, project, { harness: claudeCodeHarness, isHeadless: false, metadata: {} }), noteRow('h2')]),
  })
  await startedUnder(home, 's8', 'planner')
  await indexed(home)

  const listed = (await json(home, 'list', '--project', project)) as { id: string; parent?: string }[]

  expect(listed.map(({ id, parent }) => ({ id, parent }))).toEqual([{ id: 's8', parent: 'planner' }])
})

test("the index reads each session's harness, headless run, and metadata from its newest metadata row, and cmod/Sessions.sessions with metadata answers only the sessions whose entries hold it", async () => {
  const home = await temporaryHome()
  const { project, other } = await writeHistory(home)
  await appendFile(join(home, projectFolder(project), 's1.jsonl'), lines([metadataRow('m1', 7, project, { harness: claudeCodeHarness, isHeadless: true, metadata: { anyhost: { effort: 'low' } } }), metadataRow('m2', 8, project, { harness: claudeCodeHarness, isHeadless: true, metadata: { anyhost: { effort: 'xhigh', compactWindow: 200000 }, oneclaude: 'a@b.c' } })]))
  await appendFile(join(home, projectFolder(other), 's9.jsonl'), lines([metadataRow('m3', 31, other, { harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'xhigh' } } })]))
  await indexed(home)
  const serve = serveChanges(home)

  const listed = (await json(home, 'list', '--every-project')) as { id: string; harness: string; isHeadless: boolean; metadata: Record<string, unknown> }[]
  const xhigh = (await serve.tell('cmod/Sessions', 'sessions', [{ everyProject: true, metadata: { anyhost: { effort: 'xhigh' } } }])) as { id: string }[]
  const windowed = (await serve.tell('cmod/Sessions', 'sessions', [{ everyProject: true, metadata: { anyhost: { effort: 'xhigh', compactWindow: 200000 }, oneclaude: 'a@b.c' } }])) as { id: string }[]
  const low = (await serve.tell('cmod/Sessions', 'sessions', [{ everyProject: true, metadata: { anyhost: { effort: 'low' } } }])) as { id: string }[]

  expect(listed.map(({ id, harness, isHeadless, metadata }) => ({ id, harness, isHeadless, metadata })).toSorted((first, second) => first.id.localeCompare(second.id))).toEqual([
    { id: 's0', harness: 'claude-code', isHeadless: false, metadata: {} },
    { id: 's1', harness: 'claude-code', isHeadless: true, metadata: { anyhost: { effort: 'xhigh', compactWindow: 200000 }, oneclaude: 'a@b.c' } },
    { id: 's9', harness: 'claude-code', isHeadless: false, metadata: { anyhost: { effort: 'xhigh' } } },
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

test('a list answers at once while a read waits for the index writer to save new lines, and the read then shows them', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await withIndex(home, async (index) => {
    await index.readMessages({ session: s1 })
    await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'user', uuid: 'u9', timestamp: at(9), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Now the file pane' } }]))
    const holder = writeLockOn(home)

    const waiting = index.readMessages({ session: s1, last: 1 })
    const startedAt = Date.now()
    const listed = await index.listSessions({ project, everyProject: false, since: undefined })
    const listedMs = Date.now() - startedAt
    holder.catalog.exec('rollback')
    holder.close()

    expect([listed.map((session) => session.id), listedMs < 5000]).toEqual([[s1], true])
    expect(ids(await waiting)).toEqual(['u9'])
  })
})

test("a read waits for its session's refresh only as long as the index allows, then answers what the index holds, and the refresh still saves the new lines", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await withIndex(
    home,
    async (index) => {
      await index.indexSessions([s1])
      await appendFile(join(home, `${projectFolder(project)}/s1.jsonl`), lines([{ type: 'user', uuid: 'u9', timestamp: at(9), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Now the file pane' } }]))
      const holder = writeLockOn(home)
      const saved = new Promise<readonly SessionId[]>((resolve) => index.onIndexed(resolve))

      const answered = ids(await index.readMessages({ session: s1 }))
      holder.catalog.exec('rollback')
      holder.close()

      expect({ answered, saved: await saved }).toEqual({ answered: ['u1', 'a1:0', 'a1:1', 'r1', 'p1'], saved: [s1] })
      expect(ids(await index.readMessages({ session: s1, last: 1 }))).toEqual(['u9'])
    },
    { waitMs: 0 },
  )
})

test('a read of a session the index does not hold yet waits for its whole first index, however short the wait the index allows', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const long = 'x'.repeat(2_000_000)
  const rows = Array.from({ length: 12 }, (_, index) => ({ type: 'user', uuid: `u${index}`, timestamp: at(index), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Step ${index} ${long}` } }))
  await withIndex(
    home,
    async (index) => {
      expect(await index.listSessions({ project, everyProject: false, since: undefined })).toEqual([])
      await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(rows) })
      const [first, second] = await Promise.all([index.readMessages({ session: s1 }), index.readMessages({ session: s1 })])

      expect([ids(first), ids(second)]).toEqual([rows.map((row) => row.uuid), rows.map((row) => row.uuid)])
    },
    { waitMs: 0 },
  )
})

test('a title asked for a session no adapter holds is searched for once, and answered once the index reads that session', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const session = '0b7c2f4e-1111-4222-8333-944445555666'
  const rows = [{ type: 'user', uuid: 'u0', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Upgrade' } }, { type: 'custom-title', customTitle: 'Upgrade', sessionId: session }]
  await withIndex(home, async (index) => {
    const asked = await index.titles([session])
    await writeFiles(home, { [`${projectFolder(project)}/${session}.jsonl`]: lines(rows) })
    const beforeIndexed = await index.titles([session])
    await index.indexSessions([SessionId.parse(session)])
    const indexed = await index.titles([session])

    expect([asked, beforeIndexed, indexed]).toEqual([[], [], [{ id: session, title: 'Upgrade' }]])
  })
})

test('a read of a session whose first index stopped after its first pages waits for the whole session, however short the wait the index allows', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const long = 'x'.repeat(2_000_000)
  const rows = Array.from({ length: 10 }, (_, index) => ({ type: 'user', uuid: `u${index}`, timestamp: index < 5 ? at(index) : at(index, 20), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Step ${index} ${long}` } }))
  const laterWeek = `.local/share/cmod/history/local/${weekOf(at(5, 20))}.sqlite`
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(rows) })
  await withHistory(
    home,
    async (history) => {
      await writeFiles(home, { [`${laterWeek}/blocked`]: '' })
      expect(() => readSession(history, s1)).toThrow()
    },
    { isInMemory: false },
  )
  await rm(join(home, laterWeek), { recursive: true })

  await withIndex(home, async (index) => expect(ids(await index.readMessages({ session: s1 }))).toEqual(rows.map((row) => row.uuid)), { waitMs: 0 })
})

test('sessions read state of a session no adapter holds says no session is held here', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  const state = await cmod(home, 'sessions', 'read', 'state', 'elsewhere', '--project', project)

  expect([state.exitCode, state.stderr]).toEqual([1, 'cmod sessions: No session elsewhere on this computer.\n'])
})

test('sessions read state takes the start of a session id, as every other cmod sessions command does', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const session = 'b0c1aad3-944c-433e-aa6c-7c174fa0a74d'
  await writeFiles(home, { [`${projectFolder(project)}/${session}.jsonl`]: lines(conversation(project)) })
  await indexed(home)

  const state = await cmod(home, 'sessions', 'read', 'state', 'b0c1aad3', '--project', project)

  expect([state.exitCode, state.stderr]).toEqual([0, ''])
  expect(JSON.parse(state.stdout)).toMatchObject({ session })
})

test("a reader that finds another reader saved its page first drops it, so no row is saved twice", async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  await withHistory(
    home,
    async () => {
      const source = adapterSource(home)
      const other = openHistory({ source })
      const racing = openHistory({ source: { ...source, changes: (native, after) => {
        const page = source.changes(native, after)
        if (after === null) readSession(other, s1)
        return page
      } } })
      try {
        readSession(racing, s1)
      } finally {
        other.close()
        racing.close()
      }

      const saved = storedIds(join(home, '.local/share'), 's1')
      expect([saved.length > 0, new Set(saved).size === saved.length]).toEqual([true, true])
    },
    { isInMemory: false },
  )
})

const failing = (source: Source, failure: () => Error | undefined): Source => {
  const checked = <Value>(read: () => Value): Value => {
    const error = failure()
    if (error !== undefined) throw error
    return read()
  }
  return { sessions: () => checked(source.sessions), changes: (native, after) => checked(() => source.changes(native, after)), messages: (native, places) => checked(() => source.messages(native, places)) }
}

test('with no adapter connected, a read of one session answers what the index holds, or nothing, and a sweep forgets no session', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  let failure: Error | undefined

  await withIndex(
    home,
    async (index) => {
      const read = async (session: SessionId) => (await index.getSession({ session, held: [], harnessRunning: [], by: 'test' }))?.id
      await index.indexSessions()
      failure = new NotConnected('No adapter is connected.')
      const swept = await index.indexSessions().then(() => 'swept', (error: unknown) => (error as Error).message)

      expect([swept, await read(SessionId.parse('s7')), await read(s1), await read(s2)]).toEqual(['No adapter is connected.', undefined, s1, undefined])
      index.work()
      const titled = await index.titles(['s7'])

      expect([titled, index.work().find((each) => each.method === 'getSession')]).toEqual([[], undefined])
    },
    { watching: (source) => failing(source, () => failure) },
  )
})

test('a read of a session the index does not hold names the failure of a connected adapter', async () => {
  const home = await temporaryHome()
  await writeHistory(home)

  await withIndex(
    home,
    async (index) => {
      const read = index.getSession({ session: SessionId.parse('s7'), held: [], harnessRunning: [], by: 'test' })

      expect(await read.then(() => 'answered', (error: unknown) => (error as Error).message)).toBe('The adapter cannot read its files.')
    },
    { watching: (source) => failing(source, () => new Error('The adapter cannot read its files.')) },
  )
})

const taskIds = (history: History): string[] => readTasks(history, { session: s1, isNested: true }).map((task) => task.id)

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

test('a session read again shows the name, color, agent, and metadata it had until its last page', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const file = `${projectFolder(project)}/s1.jsonl`
  const told = (second: number, title: string, color: string, agent: string, parent: string | undefined) => [
    { type: 'custom-title', sessionId: 's1', customTitle: title },
    { type: 'agent-color', sessionId: 's1', agentColor: color },
    { type: 'agent-setting', sessionId: 's1', agentSetting: agent },
    metadataRow(`m${second}`, second, project, { harness: claudeCodeHarness, isHeadless: false, metadata: parent === undefined ? {} : { anyhost: { parent } } }),
  ]
  const asked = (index: number) => ({ type: 'user', uuid: `u${index}`, timestamp: at(index + 2), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `ask ${index}` } })
  await writeFiles(home, { [file]: lines([...told(1, 'first', 'red', 'planner', 's9'), ...[0, 1, 2, 3].map(asked), ...told(20, 'newest', 'blue', 'builder', undefined)]) })
  const paged = { ...adapterSource(home), changes: (native: string, after: string | null) => changes(native, { after }, join(home, 'reads'), 400) }

  await inHome(home, async () => {
    const history = openHistory({ isInMemory: true, source: paged })
    const facts = () => history.catalog.query<{ title: string; color: string; agent_type: string; metadata: string }, []>("select title, color, agent_type, metadata from sessions where id = 's1'").get()
    const readAll = () => {
      const after: ReturnType<typeof facts>[] = []
      do after.push(facts())
      while (!readSession(history, s1, Date.now()).isDone)
      return [...after.slice(1), facts()]
    }
    try {
      readSession(history, s1, Date.now())
      expect(facts()?.title).toBe('first')
      while (!readSession(history, s1, Date.now()).isDone) continue
      const before = facts()
      history.catalog.query("update sessions set cursor = null where id = 's1'").run()
      const again = readAll()

      expect([before?.title, before?.color, before?.agent_type]).toEqual(['newest', 'blue', 'builder'])
      expect(again.length).toBeGreaterThan(2)
      expect(again).toEqual(again.map(() => before))

      await appendFile(join(home, file), lines([{ type: 'custom-title', sessionId: 's1', customTitle: 'renamed' }]))
      history.catalog.query("update sessions set cursor = null where id = 's1'").run()
      readSession(history, s1, Date.now())
      const midway = facts()?.title
      readSession(history, s1)

      expect([midway, facts()?.title]).toEqual(['newest', 'renamed'])
    } finally {
      history.close()
    }
  })
})

test('a rewritten transcript is read again beside the rows it had, so a read between its steps returns every task the session had', async () => {
  const home = await temporaryHome()
  const project = await writeLongHistory(home)
  await withHistory(home, async (history) => {
    readSession(history, s1)
    const main = join(home, `${projectFolder(project)}/s1.jsonl`)
    const kept = (await readFile(main, 'utf8')).split('\n').filter((line) => !line.includes('"uuid":"p1"')).join('\n')
    await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: kept })

    readSession(history, s1, Date.now())
    const midway = taskIds(history)
    const isMidway = history.catalog.query<{ is_rebuilding: number }, []>("select is_rebuilding from sessions where id = 's1'").get()?.is_rebuilding
    while (!readSession(history, s1, Date.now()).isDone) continue
    const prompts = history.catalog.query<{ prompt: string }, []>("select prompt from turns where session = 's1' and task = '' order by opened_at").all().map((turn) => turn.prompt)

    expect([midway, isMidway, prompts.includes('p1')]).toEqual([['a7'], 1, false])
  })
})

test('a transcript rewritten in the middle of its first read leaves no row of the pass the read left', async () => {
  const home = await temporaryHome()
  const project = await writeLongHistory(home)
  await withHistory(
    home,
    async (history) => {
      readSession(history, s1, Date.now())
      await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(conversation(project)) })
      while (!readSession(history, s1, Date.now()).isDone) continue

      const saved = storedIds(join(home, '.local/share'), 's1')
      expect([saved.includes('u1'), saved.includes('f0'), new Set(saved).size === saved.length]).toEqual([true, false, true])
    },
    { isInMemory: false },
  )
})

test('the cost of a finished session holds each request once at its final count, also when the last row holds the final count and when a reply makes no message', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const request = (uuid: string, second: number, id: string, output: number, content: object[]) => ({ type: 'assistant', uuid, timestamp: at(second), cwd: project, message: { id, role: 'assistant', model: 'claude-opus-5-5', content, usage: { input_tokens: 100, cache_read_input_tokens: 50, cache_creation_input_tokens: 10, output_tokens: output } } })
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines([
      { type: 'user', uuid: 'u1', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Rename the tree pane' } },
      request('a1', 1, 'msg_1', 3, [{ type: 'text', text: 'Looking.' }]),
      request('a2', 2, 'msg_1', 40, [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } }]),
      request('a3', 3, 'msg_2', 7, []),
    ]),
  })

  const replies = await withHistory(home, (history) => {
    readSession(history, s1)
    return readReplies(history, { since: at(0), until: at(59), device: '' })
  })

  expect(replies.map(({ id, input, cacheRead, cacheCreation, output }) => ({ id, input, cacheRead, cacheCreation, output })).toSorted((one, other) => one.id.localeCompare(other.id))).toEqual([
    { id: 'msg_1', input: 100, cacheRead: 50, cacheCreation: 10, output: 40 },
    { id: 'msg_2', input: 100, cacheRead: 50, cacheCreation: 10, output: 7 },
  ])
})

test("a read by a message id or a turn seeks that id or turn, so a session with hundreds of thousands of messages costs it no walk of its rows", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([{ type: 'user', uuid: 'u1', timestamp: at(1), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Prompt' } }]) })
  await withHistory(home, (history) => {
    readSession(history, s1)
    const shard = history.shards.shard(weekOf(at(1)))
    const named = (column: string, param: string) => `+m.${column} = (select id from names where name = ${param})`
    const plan = (where: string) => shard.query<{ detail: string }, [Record<string, string>]>(`explain query plan select m.row from messages m where ${named('session', '$session')} and ${named('task', '$task')} ${where}`).all({ $session: 's1', $task: '', $id: 'u1', $turn: 'u1', $type: 'prompt' }).map((row) => row.detail).join('\n')

    expect(plan('and m.id = $id')).toContain('messages_by_id (id=?)')
    expect(plan('and m.turn = (select id from names where name = $turn) and m.type = (select id from names where name = $type)')).toContain('messages_by_turn (turn=? AND type=?)')
  })
})

test("a session list reads each session's parent from the index alone, and indexing a fork's session finds its parent", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await writeFiles(home, { [`${projectFolder(project)}/s2.jsonl`]: lines([{ ...conversation(project)[0], timestamp: at(20) }, { type: 'user', uuid: 'f1', timestamp: at(21), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Add a search pane' } }]) })
  await withHistory(home, (db) => {
    readSession(db, s1)
    readSession(db, s2)

    const listed = listSessions(db, { project, everyProject: false, since: undefined }).find((session) => session.id === 's2')

    expect(listed?.forkedFrom).toBeUndefined()
    indexSessions(db, [s2])
    expect(getSession(db, { session: s2, held: [] })?.forkedFrom).toBe(s1)
  })
})

test('a list of the running sessions names only them, and shows no last turn when two turns opened in one millisecond and the later one is still open', () => {
  const db = openHistory({ isInMemory: true })
  const addSession = db.catalog.query('insert into sessions (id, project, last_at, is_prompted) values (?, ?, ?, 1)')
  for (const id of ['a', 'b', 'c']) addSession.run(id, '/work', '2026-12-23T07:00:00.000Z')
  const addTurn = db.catalog.query("insert into turns (session, task, prompt, context, opened_at, closed_at) values (?, '', ?, 0, ?, ?)")
  addTurn.run('a', 'first', '2026-12-23T07:00:00.000Z', '2026-12-23T07:00:00.000Z')
  addTurn.run('a', 'second', '2026-12-23T07:00:00.000Z', null)
  addTurn.run('b', 'only', '2026-12-23T07:00:01.000Z', '2026-12-23T07:00:02.000Z')
  addTurn.run('c', 'other', '2026-12-23T07:00:01.000Z', '2026-12-23T07:00:02.000Z')

  const listed = listSessions(db, { project: '/work', everyProject: true, since: undefined, running: true, held: [], harnessRunning: ['a', 'b'] })

  expect(listed.map(({ id, lastTurn }) => [id, lastTurn?.at])).toEqual([['a', undefined], ['b', '2026-12-23T07:00:02.000Z']])
})

test('a list, one session, and the names answer within 1.5 s while the adapter answers no message, and the next list holds the late reply and asks nothing again', async () => {
  const home = await temporaryHome()
  const folder = join(home, 'work/app')
  const reply = { type: 'assistant', uuid: 'a1', timestamp: at(1), cwd: folder, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Deployed to production.\nDetails follow.' }] } }
  const prompt = { type: 'user', uuid: 'u1', timestamp: at(0), cwd: folder, origin: { kind: 'human' }, message: { role: 'user', content: 'Deploy it' } }
  const ended = { type: 'system', subtype: 'turn_duration', uuid: 'd1', timestamp: at(2), cwd: folder, durationMs: 2000 }
  await writeFiles(home, { [`${projectFolder(folder)}/s1.jsonl`]: lines([prompt, reply, ended]) })
  const files = adapterSource(home)
  const late = Promise.withResolvers<void>()
  const asked: string[] = []
  let isSilent = false
  const source = {
    sessions: async () => files.sessions(),
    holds: async (native: string) => files.sessions().some((each) => each.native === native),
    changes: async (native: string, after: string | null) => files.changes(native, after),
    messages: async (native: string, places: readonly string[]) => {
      if (isSilent) {
        asked.push(native)
        await late.promise
      }
      return files.messages(native, places)
    },
  }
  const scope = { project: '', everyProject: true, since: undefined, held: [], harnessRunning: ['s1'] }

  await inHome(home, async () => {
    const index = openIndex({ source })
    try {
      await index.indexSessions()
      isSilent = true
      const startedAt = performance.now()
      const listed = await index.listSessions(scope)
      const one = await index.getSession({ session: s1, held: [], harnessRunning: ['s1'], by: 'test' })
      const named = await index.titles(['s1'])
      const tookMs = performance.now() - startedAt
      late.resolve()
      const next = await index.listSessions(scope)

      const answered = { reason: 'answered' as const, at: at(2) }
      expect([listed.map(({ lastTurn }) => lastTurn), one?.lastTurn, named.map(({ id }) => id), tookMs < 1500]).toEqual([[answered], answered, ['s1'], true])
      expect([next.map(({ lastTurn }) => lastTurn), asked]).toEqual([[{ ...answered, reply: 'Deployed to production.' }], ['s1']])
      expect(listed.map((session) => Object.keys(session).includes('replyAt'))).toEqual([false])
    } finally {
      await index.close()
    }
  })
})

test('a list answers while a page of a conversation waits for the adapter', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  const files = adapterSource(home)
  const slow = Promise.withResolvers<void>()
  const asked = Promise.withResolvers<void>()
  let isSlow = false
  const source = {
    sessions: async () => files.sessions(),
    holds: async (native: string) => files.sessions().some((each) => each.native === native),
    changes: async (native: string, after: string | null) => files.changes(native, after),
    messages: async (native: string, places: readonly string[]) => {
      if (isSlow) {
        asked.resolve()
        await slow.promise
      }
      return files.messages(native, places)
    },
  }

  await inHome(home, async () => {
    const index = openIndex({ source })
    try {
      await index.indexSessions()
      isSlow = true
      const order: string[] = []
      const page = Promise.all([index.readMessages({ session: s1 }), index.readTurns({ session: s1 })]).then(() => order.push('page'))
      await asked.promise
      await index.listSessions({ project: '', everyProject: true, since: undefined })
      order.push('list')
      slow.resolve()
      await page

      expect(order).toEqual(['list', 'page'])
    } finally {
      await index.close()
    }
  })
})

test('100 looks of routes at one unchanged session read the index once, and a change of the session reads it again', () =>
  withCounted(async (index, _, home, project) => {
    await index.indexSessions()
    index.work()
    const titles = new Set<string | undefined>()
    for (let look = 0; look < 100; look += 1) titles.add((await index.routedSession(s1, false))?.title)
    const unchanged = index.work().find(({ method }) => method === 'getSession')?.calls

    await appendFile(join(home, projectFolder(project), 's1.jsonl'), lines([{ type: 'custom-title', customTitle: 'Upgrade', sessionId: 's1' }]))
    await index.indexSessions([s1])
    const changed = (await index.routedSession(s1, false))?.title

    expect([[...titles], unchanged, changed]).toEqual([['Tree pane rename'], 1, 'Upgrade'])
  }))

test("a session that a branch copied never lists the branch as its own parent, even when the branch's first row is older", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const branch = SessionId.parse('s3')
  const copied = conversation(project).slice(0, 2).map((row) => ({ ...row, sessionId: branch, forkedFrom: { sessionId: 's1', messageUuid: row.uuid } }))
  await writeFiles(home, { [`${projectFolder(project)}/s3.jsonl`]: lines([{ type: 'user', uuid: 'h0', timestamp: at(0, 10), cwd: project, sessionId: branch, forkedFrom: { sessionId: 's1', messageUuid: 'h0' }, origin: { kind: 'human' }, message: { role: 'user', content: 'Branch off' } }, ...copied]) })
  await withHistory(home, (db) => {
    readSession(db, s1)
    readSession(db, branch)

    indexSessions(db, [s1, branch])

    expect(getSession(db, { session: branch, held: [] })?.forkedFrom).toBe(s1)
    expect(getSession(db, { session: s1, held: [] })?.forkedFrom).toBeUndefined()
  })
})

test('closing the conversation index fails each call still waiting, so cmod serve stops at once while the index is busy', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await withIndex(home, async (index) => {
    const listing = index.listSessions({ project, everyProject: true, since: undefined })

    await index.close()

    await expect(listing).rejects.toThrow('The conversation index closed.')
  })
})

test('a read of a session no adapter holds answers no session at once while a write to the index is held, and asks for no write', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  await withIndex(home, async (index) => {
    await index.indexSessions([s1])
    index.work()
    const holder = writeLockOn(home)

    const found = await index.getSession({ session: SessionId.parse('0b7c2f4e-1111-4222-8333-944445555666'), held: [] })
    const asked = index.work().map(({ method }) => method)
    holder.catalog.exec('rollback')
    holder.close()

    expect([found, asked]).toEqual([undefined, ['getSession']])
  })
})

test("findSession answers only what the index already holds, so cmod serve accepts a running session's mail while the index rebuilds, and getSession indexes the session first", async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  await withIndex(home, async (index) => {
    const request = { session: s1, held: [] }

    const found = await index.findSession(request)
    const got = await index.getSession(request)

    expect({ found, got: got?.id }).toEqual({ found: undefined, got: s1 })
  })
})

test('the index answers which work it did since it last answered, with its calls and time, and nothing when it did none', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await withIndex(
    home,
    async (index) => {
      await index.indexSessions([s1])
      await index.indexSessions([s1])
      await index.listSessions({ project, everyProject: false, since: undefined })

      const work = index.work()

      expect(work.map(({ method, calls }) => [method, calls]).toSorted()).toEqual([['indexSessions', 2], ['listSessions', 1]])
      expect(work.every(({ ms, runMs }) => runMs > 0 && runMs <= ms)).toBe(true)
      expect(work.every(({ ms, runMs, toWorkerMs, backMs }) => toWorkerMs !== undefined && backMs !== undefined && toWorkerMs >= 0 && backMs >= 0 && toWorkerMs + runMs + backMs <= ms + 5)).toBe(true)
      expect(index.work()).toEqual([])
    },
    { waitMs: 0 },
  )
})

test('identical session lists asked while one is being read share that read, and a list asked after it answered reads again', async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  await withIndex(
    home,
    async (index) => {
      const asked = { project, everyProject: false, since: undefined }
      const listCalls = () => index.work().find(({ method }) => method === 'listSessions')?.calls ?? 0
      await index.indexSessions([s1])
      index.work()

      const [first, second] = await Promise.all([index.listSessions(asked), index.listSessions(asked)])
      const shared = listCalls()
      const later = await index.listSessions(asked)

      expect([shared, listCalls()]).toEqual([1, 1])
      expect(second).toEqual(first)
      expect(later).toEqual(first)
    },
    { waitMs: 0 },
  )
})

test('the index tells the most calls of a method it had in flight at once since it last answered', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  await withIndex(
    home,
    async (index) => {
      const peakOf = (method: string) => index.work().find((each) => each.method === method)?.peak
      await index.indexSessions([s1])
      index.work()

      await Promise.all([1, 2, 3, 4].map((count) => index.getSession({ session: s1, held: Array.from({ length: count }, (_, at) => String(at)), harnessRunning: [] })))
      const burst = peakOf('getSession')
      await index.getSession({ session: s1, held: [], harnessRunning: [] })
      const single = peakOf('getSession')

      expect([burst, single]).toEqual([4, 1])
    },
    { waitMs: 0 },
  )
})

test('the index answers titles in one query, reads a session an adapter holds that it does not, and reads nothing for one no adapter holds', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  const elsewhere = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  await withIndex(
    home,
    async (index) => {
      const unindexed = await index.titles([s1, elsewhere])
      const first = index.work()
      const afterUnindexed = { titlesOf: first.find((each) => each.method === 'titlesOf')?.calls, getSession: first.find((each) => each.method === 'getSession')?.by }
      await index.indexSessions([s1])
      index.work()
      const indexed = await index.titles([s1, elsewhere])
      const second = index.work()
      const afterIndexed = { titlesOf: second.find((each) => each.method === 'titlesOf')?.calls, getSession: second.find((each) => each.method === 'getSession') }
      const title = (await index.getSession({ session: s1, held: [], harnessRunning: [] }))?.title ?? ''

      expect({ unindexed, afterUnindexed, indexed, afterIndexed }).toEqual({ unindexed: [{ id: s1, title }], afterUnindexed: { titlesOf: 1, getSession: { titleOf: 1 } }, indexed: [{ id: s1, title }], afterIndexed: { titlesOf: 1, getSession: undefined } })
      expect(title).not.toBe('')
    },
    { waitMs: 0 },
  )
})

test('the index counts each getSession and findSession call by the caller that named itself, even when identical calls share one read', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  await withIndex(
    home,
    async (index) => {
      await index.indexSessions([s1])
      index.work()

      const request = { session: s1, held: [], harnessRunning: [] }
      await Promise.all([index.getSession({ ...request, by: 'dataOf' }), index.getSession({ ...request, by: 'dataOf' }), index.getSession({ ...request, by: 'titleOf' }), index.findSession({ ...request, by: 'session' }), index.getSession(request)])

      expect(index.work().find((each) => each.method === 'getSession')?.by).toEqual({ dataOf: 2, titleOf: 1, session: 1, unnamed: 1 })
    },
    { waitMs: 0 },
  )
})

test('identical session reads asked while one is being read share that read, and a read asked after it answered reads again', async () => {
  const home = await temporaryHome()
  await writeHistory(home)
  await withIndex(
    home,
    async (index) => {
      const asked = { session: s1, held: [], harnessRunning: [] }
      const readCalls = () => index.work().find(({ method }) => method === 'getSession')?.calls ?? 0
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
    },
    { waitMs: 0 },
  )
})

test("the index's write-ahead log stays bounded while a session keeps adding messages and two other threads keep reading the index", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const path = join(home, `${projectFolder(project)}/s1.jsonl`)
  const store = join(home, '.local/share')
  const shardPath = join(store, 'cmod/history/local', `${weekOf(at(0))}.sqlite`)
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([{ type: 'user', uuid: 'u0', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Prompt' } }]), 'reader.ts': `import { Database } from 'bun:sqlite'\nconst shard = new Database(${JSON.stringify(shardPath)})\nshard.exec('pragma busy_timeout = 120000')\npostMessage('reading')\nfor (;;) shard.query('select count(*), sum(length(id)) from messages').get()\n` })
  await withHistory(
    home,
    async (history) => {
      readSession(history, s1)
      const readers = [new Worker(join(home, 'reader.ts')), new Worker(join(home, 'reader.ts'))]
      try {
        await Promise.all(readers.map((reader) => new Promise((resolve) => (reader.onmessage = resolve))))
        let largest = 0
        for (let round = 0; round < 600; round += 1) {
          appendFileSync(path, lines(Array.from({ length: 10 }, (_, index) => ({ type: 'user', uuid: `u${round}-${index}`, timestamp: at(index), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: `Prompt ${round} ${index} ${crypto.randomUUID().repeat(60)}` } }))))
          readSession(history, s1)
          largest = Math.max(largest, statSync(`${shardPath}-wal`).size, statSync(join(store, 'cmod/history.sqlite-wal')).size)
        }

        expect(largest).toBeLessThan(20_971_520)
      } finally {
        for (const reader of readers) reader.terminate()
      }
    },
    { isInMemory: false },
  )
})

test("a search of one project reads each week's ranked matches once, however many better matches of another project stand before its own", async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const other = join(home, 'work/site')
  const said = (uuid: string, cwd: string, content: string) => ({ type: 'user', uuid, timestamp: at(1), cwd, origin: { kind: 'human' }, message: { role: 'user', content } })
  await writeFiles(home, {
    [`${projectFolder(project)}/s1.jsonl`]: lines([said('u1', project, 'the pane stands beside a long list of many other words'), said('u2', project, 'pane pane')]),
    [`${projectFolder(other)}/s9.jsonl`]: lines(Array.from({ length: 2000 }, (_, index) => said(`w${index}`, other, 'pane pane pane'))),
  })
  await indexed(home)

  await withHistory(
    home,
    (history) => {
      const queried = spyOn(Database.prototype, 'query')
      const found = searchMessages(history, 'pane', { project, everyProject: false, since: undefined })
      const rankedReads = queried.mock.calls.filter(([sql]) => sql.includes('f.score, m.at from')).length
      queried.mockRestore()

      expect({ found: ids(found), rankedReads }).toEqual({ found: ['u2', 'u1'], rankedReads: 1 })
    },
    { isInMemory: false },
  )
})

const manyPanes = async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const other = join(home, 'work/site')
  const said = (uuid: string, cwd: string, timestamp: string, content: string) => ({ type: 'user', uuid, timestamp, cwd, origin: { kind: 'human' }, message: { role: 'user', content } })
  const grepped = { type: 'assistant', uuid: 'c1', timestamp: at(2, 12), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'grep pane' } }] } }
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([said('u1', project, at(1, 5), 'pane pane pane'), said('u2', project, at(2, 5), 'pane two'), said('u3', project, at(1, 12), 'the pane three'), grepped, said('u4', project, at(3, 12), 'the pane four')]) })
  await indexed(home)
  await writeFiles(home, { [`${projectFolder(other)}/s9.jsonl`]: lines([said('w1', other, at(4, 12), 'pane of the site'), said('w2', other, at(5, 12), 'another pane of the site')]) })
  await indexed(home)
  return { home, project }
}

const pagesOf = (history: History, scope: Parameters<typeof searchMessages>[2], limit: number, newestFrom: number) => {
  const pages: string[][] = []
  for (let page = searchMessages(history, 'pane', { ...scope, limit }, newestFrom); page.length > 0; ) {
    pages.push(ids(page))
    const last = page.at(-1) as (typeof page)[number]
    page = searchMessages(history, 'pane', { ...scope, limit, before: { session: last.session, id: last.id } }, newestFrom)
  }
  return pages
}

const onDisk = (home: string, run: (history: History) => void) => withHistory(home, run, { isInMemory: false })

const everywhere = { project: '', everyProject: true, since: undefined }

test('a search for words that many messages hold gives the newest that say them first, across weeks, before one that only a tool input holds, and each page goes on where the last ended', async () => {
  const { home } = await manyPanes()

  await onDisk(home, (history) => {
    expect(pagesOf(history, everywhere, 3, 3)).toEqual([['w2', 'w1', 'u4'], ['u3', 'u2', 'u1'], ['c1']])
  })
})

test('a search of one project for words that many messages of every project hold gives its own newest, however few they are', async () => {
  const { home, project } = await manyPanes()

  await onDisk(home, (history) => {
    expect(pagesOf(history, { project, everyProject: false, since: undefined }, 10, 6)).toEqual([['u4', 'u3', 'u2', 'u1', 'c1']])
  })
})

test('a search for words that few messages hold ranks them by how well they match', async () => {
  const { home } = await manyPanes()

  await onDisk(home, (history) => {
    expect(ids(searchMessages(history, 'pane', everywhere, 100))[0]).toBe('u1')
  })
})

test('pages of the newest messages give what was indexed last first and hold each one once, also when a later index run wrote older messages', async () => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  const said = (uuid: string, second: number) => ({ type: 'user', uuid, timestamp: at(second, 12), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'pane' } })
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines([said('u5', 5), said('u6', 6)]) })
  await indexed(home)
  await writeFiles(home, { [`${projectFolder(project)}/s2.jsonl`]: lines([said('v1', 1), said('v2', 2)]) })
  await indexed(home)

  await onDisk(home, (history) => {
    expect(pagesOf(history, everywhere, 3, 3).flat()).toEqual(['v2', 'v1', 'u6', 'u5'])
  })
})

const saidInOrder = async (contents: readonly string[]) => {
  const home = await temporaryHome()
  const project = join(home, 'work/app')
  await writeFiles(home, { [`${projectFolder(project)}/s1.jsonl`]: lines(contents.map((content, index) => ({ type: 'user', uuid: `u${index + 1}`, timestamp: at(index + 1), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content } }))) })
  await indexed(home)
  return home
}

const foundWith = (history: History, text: string, limit?: number) => searchMessages(history, text, { ...everywhere, ...(limit === undefined ? {} : { limit }) }).map((message) => [String(message.id), message.near])

test('a search with a typo gives the messages with the word as typed first, then those with a word near it, and names that word', async () => {
  const home = await saidInOrder(['the repository of breadguy', 'breadgy is how I spelled it', 'nothing of it'])

  await onDisk(home, (history) => {
    expect(foundWith(history, 'breadgy')).toEqual([['u2', undefined], ['u1', ['breadguy']]])
  })
})

test('one wrong, missing, extra, or swapped letter is forgiven from 4 letters on and two from 8, and a short word, a quoted phrase, and most wrong first letters are not', async () => {
  const home = await saidInOrder(['telemetry', 'session', 'deploy', 'constructor', 'cat'])

  await onDisk(home, (history) => {
    const found = (text: string) => searchMessages(history, text, everywhere).map((message) => String(message.id))
    expect(['telemetrq', 'sesion', 'sessiion', 'depoly', 'constrcutoe', 'yelemetry'].map(found)).toEqual([['u1'], ['u2'], ['u2'], ['u3'], ['u4'], ['u1']])
    expect(['yeploy', 'cot', '"sesion"', 'sesion -session'].map(found)).toEqual([[], [], [], []])
  })
})

test('the beginning of a word finds the word also with a typo in it, and a beginning without one finds what it found', async () => {
  const home = await saidInOrder(['the constructor', 'php and r2 in cmod 36.2.0 at f812d0ab'])

  await onDisk(home, (history) => {
    const found = (text: string) => searchMessages(history, text, everywhere).map((message) => String(message.id))
    expect(found('constuc*')).toEqual(['u1'])
    expect(['php*', 'r2*', '36.2*', 'f812d0*'].map(found)).toEqual([['u2'], ['u2'], ['u2'], ['u2']])
  })
})

test('a typo beside a common word is forgiven before the messages that hold only that word, and the next page goes on after them with none repeated', async () => {
  const home = await saidInOrder(['the breadguy repository', 'repository one', 'repository two', 'repository three'])

  await onDisk(home, (history) => {
    const first = searchMessages(history, 'breadgy repository', { ...everywhere, limit: 3 })
    const last = first.at(-1) as (typeof first)[number]
    const second = searchMessages(history, 'breadgy repository', { ...everywhere, limit: 3, before: { session: last.session, id: last.id } })

    expect([first[0]?.id, first[0]?.near]).toEqual(['u1' as never, ['breadguy']])
    expect([...first, ...second].map((message) => String(message.id)).toSorted()).toEqual(['u1', 'u2', 'u3', 'u4'])
    expect([first.length, second.length]).toEqual([3, 1])
  })
})

test('words with a typo among others are each forgiven, and a page filled as typed adds no near word, while the next page goes on with them', async () => {
  const home = await saidInOrder(['the breadguy repository', 'breadgy repositry one', 'breadgy repositry two'])

  await onDisk(home, (history) => {
    const first = searchMessages(history, 'breadgy repositry', { ...everywhere, limit: 2 })
    const last = first.at(-1) as (typeof first)[number]
    const second = searchMessages(history, 'breadgy repositry', { ...everywhere, limit: 2, before: { session: last.session, id: last.id } })

    expect(first.map((message) => message.near)).toEqual([undefined, undefined])
    expect(second.map((message) => [String(message.id), message.near?.toSorted()])).toEqual([['u1', ['breadguy', 'repository']]])
  })
})

const overTheWire = async <Answer>(ask: () => Answer): Promise<Answer> => {
  try {
    return await ask()
  } catch (error) {
    throw new RpcError(rpcCodes.internal, (error as Error).message)
  }
}

const countedAdapter = (home: string) => {
  const adapter: { lists: number; isConnected: boolean; failure?: Error } = { lists: 0, isConnected: true }
  const harness = {
    sessions: async () => ((adapter.lists += 1), sessions()),
    changes: async (native: string, { after }: { readonly after: string | null }) => {
      if (adapter.failure !== undefined) throw adapter.failure
      return overTheWire(() => changes(native, { after }, join(home, 'reads')))
    },
    messages: async (native: string, places: readonly string[]) => overTheWire(() => messages(native, places)),
    state: async (native: string) => state(native),
  } as unknown as Harness
  return { adapter, source: harnessSource(async () => [harness], async () => adapter.isConnected) }
}

const withCounted = async (run: (index: ReturnType<typeof openIndex>, adapter: ReturnType<typeof countedAdapter>['adapter'], home: string, project: string) => Promise<void>) => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)
  const { adapter, source } = countedAdapter(home)
  await inHome(home, async () => {
    const index = openIndex({ source })
    try {
      await run(index, adapter, home, project)
    } finally {
      await index.close()
    }
  })
}

const readOne = async (index: ReturnType<typeof openIndex>, session: SessionId) => (await index.getSession({ session, held: [], harnessRunning: [], by: 'test' }))?.id

const failingAdapter = (error: Error) => {
  const asked: string[] = []
  const harness = {
    sessions: async () => [{ native: 's1', revision: '1' }],
    changes: async () => {
      asked.push('changes')
      throw error
    },
    messages: async () => {
      asked.push('messages')
      throw error
    },
    state: async () => {
      asked.push('state')
      return null
    },
  } as unknown as Harness
  return { asked, source: harnessSource(async () => [harness], async () => true) }
}

const unanswered = [new Error('cmod/Harness.messages passed its 30 s deadline'), new RpcError(rpcCodes.cancelled, 'cmod/Harness.messages was cancelled.'), new RpcError(rpcCodes.closed, 'The connection closed: the adapter stopped')]

test('a read whose call the adapter did not answer fails with that error, and asks the adapter nothing more', async () => {
  const outcomes: unknown[] = []
  for (const error of unanswered) {
    const page = failingAdapter(error)
    const failedPage = await page.source.messages('s1', []).catch((failed: unknown) => failed)
    const step = failingAdapter(error)
    await step.source.sessions()
    const failedStep = await step.source.changes('s1', null).catch((failed: unknown) => failed)
    outcomes.push([failedPage === error, page.asked, failedStep === error, step.asked])
  }

  expect(outcomes).toEqual(unanswered.map(() => [true, ['messages'], true, ['changes']]))
})

test('a session whose adapter answers its messages with an error of its own, and no state, counts as not held', async () => {
  const { source } = failingAdapter(new RpcError(rpcCodes.internal, 'The adapter cannot read its files.'))

  expect(await source.holds('s1')).toBe(false)
})

test('a question about a session no adapter holds lists no conversation', () =>
  withCounted(async (index, adapter) => {
    const answers: unknown[] = []
    for (let asked = 0; asked < 25; asked += 1) answers.push(await readOne(index, SessionId.parse(crypto.randomUUID())), ...(await index.titles([crypto.randomUUID()])))

    expect([answers.filter(Boolean), adapter.lists]).toEqual([[], 0])
  }))

test('a session that started after the last list is read and titled, with no list', () =>
  withCounted(async (index, adapter, home, project) => {
    await index.indexSessions()
    const [read, titled] = [crypto.randomUUID(), crypto.randomUUID()]
    for (const session of [read, titled]) await writeFiles(home, { [`${projectFolder(project)}/${session}.jsonl`]: lines([...conversation(project).slice(0, -1), { type: 'custom-title', customTitle: 'Upgrade', sessionId: session }]) })

    expect([await readOne(index, SessionId.parse(read)), await index.titles([titled]), adapter.lists]).toEqual([SessionId.parse(read), [{ id: titled, title: 'Upgrade' }], 1])
  }))

test('a read of one session that fails gives its own error, with no list', () =>
  withCounted(async (index, adapter) => {
    adapter.failure = new Error('The adapter cannot read its files.')
    const failed = await readOne(index, s1).then(() => 'answered', (error: unknown) => (error as Error).message)

    expect([failed, adapter.lists]).toEqual(['The adapter cannot read its files.', 0])
  }))

test('a session deleted since the last list leaves the index, with no list', () =>
  withCounted(async (index, adapter, home, project) => {
    await index.indexSessions()
    await rm(join(home, `${projectFolder(project)}/s1.jsonl`))
    await index.indexSessions([s1])

    expect([await readOne(index, s1), adapter.lists]).toEqual([undefined, 1])
  }))

test('with an adapter not yet connected, a read of one session takes no adapter at its word, and lists nothing', () =>
  withCounted(async (index, adapter) => {
    adapter.isConnected = false

    expect([await readOne(index, s1), adapter.lists]).toEqual([undefined, 0])
  }))

test("openings asked as indexed are read without a check of the session, so they hold no prompt the index has not read yet", async () => {
  const home = await temporaryHome()
  const { project } = await writeHistory(home)

  await withIndex(home, async (index) => {
    await index.indexSessions()
    const prompts = async (isAsIndexed: boolean) => (await index.readOpenings({ session: s1, since: at(0), isAsIndexed })).flatMap((opening) => opening.prompts.map(({ prompt }) => prompt.text))
    const before = await prompts(true)
    await appendFile(join(home, projectFolder(project), 's1.jsonl'), lines([{ ...conversation(project)[0], uuid: 'later', parentUuid: null, timestamp: at(50), message: { role: 'user', content: 'A later prompt' } }]))

    expect([(await prompts(true)).length, (await prompts(false)).at(-1)]).toEqual([before.length, 'A later prompt'])
  })
})
