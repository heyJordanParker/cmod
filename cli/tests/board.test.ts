import { afterAll, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { deflateSync } from 'node:zlib'
import { Database as Sqlite } from 'bun:sqlite'
import { join, relative } from 'node:path'
import type { BoardAttachment, BoardChannel, BoardChannels, BoardClaim, BoardEvent, BoardEvents, BoardWrite, BoardInboxPage, BoardLabels, BoardMessage, BoardScheduleView, BoardTasks, BoardThread, BoardThreads, BoardVersion } from '@cmodjs/core/src/mod.js'
import { aliasOfRoot } from '../src/board/aliases.js'
import { claimFile } from '../src/board/claims.js'
import { nextCron, parseCron } from '../src/board/cron.js'
import { deviceKeyOf } from '../src/board/ids.js'
import { runInShell, sessionShells } from '../src/board/schedules.js'
import { textOfEntry, type BoardEntry } from '../src/board/record.js'
import { openStore, type Database, type Store } from '../src/database.js'
import { boardDatabase, createStream, deviceOfKey } from '../src/board/stream.js'
import { deviceWaitMs, openBoard, readBoard, type BoardOptions, type BoardPeer, type BoardRepository, type BoardSessions } from '../src/board/route.js'
import type { Wake } from '../src/board/wake.js'
import { retriedAfterDeadline } from '../src/board/retry.js'
import { ifMissing } from '../src/files.js'
import { storeFolder } from '@cmodjs/core/src/records.js'
import { cmod, cmodInTerminal, cmodWith, deleteTemporaryHomes, killProgramsIn, spawningTestLimitMs, startCmodWith, temporaryHome, writeFiles } from './cmod.js'
import { transcript } from './interfaces-kit.js'

setDefaultTimeout(spawningTestLimitMs)

const folders: string[] = []
const stores: Store[] = []

afterAll(async () => {
  for (const each of stores.splice(0)) each.close()
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
  await deleteTemporaryHomes()
})

const device = '6649fe3715ce42ba91d9ea8ff5b8f67f'
const worker = '11111111-2222-4333-8444-555555555555'
const lead = '99999999-8888-4777-8666-555555555555'

const messageOf = (run: Promise<unknown>) => run.then(() => 'accepted', (error: unknown) => (error as Error).message)

type Timer = { readonly at: number; readonly run: () => unknown }

function fakeClock(start = Date.parse('2026-12-11T09:00:00Z')) {
  let now = start
  const timers: Timer[] = []
  return {
    now: () => now,
    after: (ms: number, run: () => unknown) => void timers.push({ at: now + ms, run }),
    async advance(ms: number) {
      const until = now + ms
      for (;;) {
        timers.sort((left, right) => left.at - right.at)
        const due = timers[0]
        if (due === undefined || due.at > until) break
        timers.shift()
        now = due.at
        await due.run()
      }
      now = until
    },
  }
}

type Board = {
  upload(as: string | null, file: { data: string; name: string; type?: string }): Promise<BoardAttachment>
  download(as: string | null, id: string): Promise<BoardAttachment & { data: string }>
  post(as: string | null, channel: string, input: unknown): Promise<BoardMessage>
  edit(as: string | null, id: string, text: string): Promise<{ ok: true }>
  versions(id: string): Promise<BoardVersion[]>
  delete(as: string | null, id: string): Promise<{ ok: true }>
  move(as: string | null, id: string, channel: string): Promise<BoardMessage>
  reply(as: string | null, id: string, input: unknown): Promise<BoardMessage>
  label(as: string | null, id: string, change: unknown): Promise<{ ok: true }>
  thread(as: string | null, id: string): Promise<BoardThread>
  typing(as: string | null, thread: string): Promise<{ ok: true }>
  threads(as: string | null, query?: unknown): Promise<BoardThreads>
  poll(as: string | null, query?: unknown): Promise<BoardEvents>
  tasksCreate(as: string | null, target: unknown, input?: unknown): Promise<{ task: BoardMessage; claim?: BoardClaim }>
  tasksList(as: string | null, query?: unknown): Promise<BoardTasks>
  tasksClaim(as: string | null, target: unknown, options?: unknown): Promise<BoardClaim | null>
  tasksComplete(as: string | null, id: string, proof?: unknown, result?: string): Promise<BoardMessage>
  tasksRelease(as: string | null, id: string, proof: { readonly epoch: number; readonly token: string }): Promise<BoardMessage>
  tasksRenew(as: string | null, id: string, proof: { readonly epoch: number; readonly token: string }, lease?: number): Promise<BoardClaim>
  tasksBlock(as: string | null, id: string, reason: string, options?: { readonly kind?: string; readonly message?: string; readonly proof?: { readonly epoch: number; readonly token: string } }): Promise<BoardMessage>
  tasksBlockedBy(as: string | null, id: string, options: { readonly by: unknown; readonly proof?: unknown }): Promise<BoardMessage>
  tasksUnblock(as: string | null, id: string, options?: { readonly by?: unknown }): Promise<BoardMessage>
  tasksFail(as: string | null, id: string, proof: unknown, reason: string): Promise<BoardMessage>
  tasksAssign(as: string | null, id: string, actor: string): Promise<BoardMessage>
  tasksCancel(as: string | null, id: string, reason?: string): Promise<BoardMessage>
  tasksReopen(as: string | null, id: string, reason?: string): Promise<BoardMessage>
  inboxItems(as: string | null, query?: unknown): Promise<BoardInboxPage>
  inboxMark(as: string | null, id: string, options?: unknown): Promise<unknown>
  inboxDone(as: string | null, id: string): Promise<unknown>
  inboxSave(as: string | null, id: string): Promise<BoardInboxPage['items'][number]>
  inboxUnsave(as: string | null, id: string): Promise<unknown>
  inboxSettings(as: string | null): Promise<{ readonly paused: string | null; readonly levels: Readonly<Record<string, string>>; readonly threads: Readonly<Record<string, string>> }>
  react(as: string | null, id: string, emoji: string, options?: unknown): Promise<unknown>
  inboxUnfollow(as: string | null, id: string): Promise<unknown>
  inboxFollow(as: string | null, target: string | { readonly channel?: string; readonly id?: string }): Promise<unknown>
  inboxRestoreFollows(as: string | null): Promise<{ readonly restored: number }>
  inboxMarkAll(as: string | null): Promise<{ readonly marked: number }>
  inboxLevel(as: string | null, target: string, level: string): Promise<{ readonly channel?: string; readonly thread?: string; readonly level: string }>
  inboxPause(as: string | null, until: string | null): Promise<{ readonly until: string | null }>
  inboxSnooze(as: string | null, id: string, until: string | null): Promise<unknown>
  inboxCatchUp(as: string | null, options?: { readonly keep?: boolean }): Promise<{ readonly item: Record<string, unknown> | null; readonly left: number }>
  schedule(as: string | null, target: unknown, input: unknown): Promise<BoardScheduleView>
  schedules(as: string | null, query?: unknown): Promise<BoardScheduleView[]>
  pauseSchedule(as: string | null, id: string): Promise<BoardScheduleView>
  resumeSchedule(as: string | null, id: string): Promise<BoardScheduleView>
  editSchedule(as: string | null, id: string, input: unknown): Promise<BoardScheduleView>
  channels(as: string | null, query?: unknown): Promise<BoardChannels>
  labels(as: string | null): Promise<BoardLabels>
  profile(as: string | null, change: unknown): Promise<{ name: string; look?: { color?: string; icon?: string; picture?: string } | null }>
  accountsList(as: string | null): Promise<{ id: string; kind: string; name: string; createdAt: string }[]>
  pendingWakes(as: string | null, agent?: string): Promise<Wake[]>
  ackWake(as: string | null, key: string): Promise<{ ok: true }>
  artifactPublish(as: string | null, input: unknown): Promise<Record<string, unknown>>
  artifactRead(as: string | null, id: string, options?: unknown): Promise<Record<string, unknown>>
  artifactVersions(as: string | null, id: string): Promise<Record<string, unknown>[]>
  artifacts(as: string | null): Promise<Record<string, unknown>[]>
  artifactDelete(as: string | null, id: string): Promise<{ ok: true }>
  artifactAnswer(as: string | null, id: string, answer: unknown): Promise<Record<string, unknown>>
  artifactAnswers(as: string | null, id: string): Promise<Record<string, unknown>[]>
  createChannel(as: string | null, path: string, options?: unknown): Promise<{ channel: BoardChannel; created: boolean }>
  renameChannel(as: string | null, path: string, to: string): Promise<BoardChannel>
  archiveChannel(as: string | null, path: string): Promise<BoardChannel>
  unarchiveChannel(as: string | null, path: string): Promise<BoardChannel>
  openDirect(as: string | null, direct: { readonly agent: string } | { readonly agentType: string; readonly cwd?: string }): Promise<BoardChannel>
  deleteChannel(as: string | null, path: string): Promise<{ ok: true }>
}

async function boardOn(options: { readonly sources?: BoardOptions['sources']; readonly deviceName?: string; readonly repository?: BoardRepository; readonly fetchFull?: BoardOptions['fetchFull']; readonly compact?: () => void; readonly watched?: (database: Database) => Database; readonly store?: string; readonly device?: string; readonly clock?: ReturnType<typeof fakeClock>; readonly sessions?: Partial<BoardSessions>; readonly run?: (command: string, folder: string) => Promise<{ exit: number; output: string }>; readonly peers?: () => Promise<readonly BoardPeer[]>; readonly changed?: () => void; readonly told?: (event: BoardEvent) => void; readonly woke?: (wake: Wake) => void; readonly ask?: (write: BoardWrite) => Promise<readonly unknown[]>; readonly report?: (error: unknown) => void } = {}) {
  const store = options.store ?? (await mkdtemp(join(tmpdir(), 'cmod-board-')))
  if (options.store === undefined) folders.push(store)
  const clock = options.clock ?? fakeClock()
  const wakes: Wake[] = []
  const opened = openStore(join(store, 'cmod.sqlite'))
  stores.push(opened)
  const database = opened.create({ name: boardDatabase, isReplicated: true })
  const served = openBoard({
    store,
    database: options.watched?.(database) ?? database,
    device: Promise.resolve(options.device ?? device),
    now: clock.now,
    after: clock.after,
    report:
      options.report ??
      ((error) => {
        throw error
      }),
    sessions: {
      titleOf: (session) => ({ [worker]: 'Fix the login bug', [lead]: 'Lead' })[session],
      folderOf: async () => store,
      wake: async (wake) => void wakes.push(wake),
      holds: async () => true,
      forbids: async () => null,
      ...options.sessions,
    },
    ...(options.run === undefined ? {} : { run: options.run }),
    ...(options.peers === undefined ? {} : { peers: options.peers }),
    ...(options.sources === undefined ? {} : { sources: options.sources }),
    ...(options.changed === undefined ? {} : { changed: options.changed }),
    ...(options.told === undefined ? {} : { told: options.told }),
    ...(options.woke === undefined ? {} : { woke: options.woke }),
    ...(options.ask === undefined ? {} : { ask: options.ask }),
    ...(options.repository === undefined ? {} : { repository: options.repository }),
    ...(options.fetchFull === undefined ? {} : { fetchFull: options.fetchFull }),
    ...(options.deviceName === undefined ? {} : { deviceName: options.deviceName }),
    ...(options.compact === undefined ? {} : { compact: options.compact }),
  })
  await served.opened
  return { board: served.implementation as unknown as Board, served, store, database, clock, wakes }
}

const checkpoints = new WeakMap<Database, string>()
const everything = () => true
const replicate = (source: Database, target: Database, only: (id: string) => boolean = everything) => {
  const label = checkpoints.get(source) ?? String(checkpoints.set(source, crypto.randomUUID()).get(source))
  const since = (target.getLocal(`from-${label}`) as number | null) ?? 0
  const changes = source.changes({ since }).filter(({ document }) => only(document.id))
  const offered = changes.map(({ document }) => ({ id: document.id, revisions: [document.revision] }))
  target.bulkDocs(source.bulkGet(target.revsDiff(offered).flatMap(({ id, missing }) => missing.map((revision) => ({ id, revision })))))
  if (changes.length > 0 && only === everything) target.putLocal(`from-${label}`, changes.at(-1)?.sequence ?? since)
}

const linesOf = (database: Database) =>
  database
    .changes()
    .filter(({ document }) => document.id.startsWith('e/'))
    .map(({ sequence, document }) => `${JSON.stringify({ ...(document.body as object), seq: sequence })}\n`)
    .join('')

const devboxDevice = '0a1b2c3d4e5f40718293a4b5c6d7e8f9'

type PictureStores = { readonly repository?: BoardRepository; readonly fetchFull?: BoardOptions['fetchFull']; readonly deviceName?: string }

async function linkedDevices(macSessions: Partial<BoardSessions> = {}, devboxSessions: Partial<BoardSessions> = {}, files: { readonly mac?: PictureStores; readonly devbox?: PictureStores } = {}) {
  const clock = fakeClock()
  const told: { mac: BoardEvent[]; devbox: BoardEvent[] } = { mac: [], devbox: [] }
  const mac = await boardOn({ clock, sessions: macSessions, told: (event) => void told.mac.push(event), ...files.mac })
  const devbox = await boardOn({ clock, device: devboxDevice, sessions: devboxSessions, told: (event) => void told.devbox.push(event), ...files.devbox })
  const sync = () => {
    replicate(mac.database, devbox.database)
    replicate(devbox.database, mac.database)
  }
  return { mac, devbox, clock, sync, told }
}

const repliesOf = async (board: Board, id: string) => (await board.thread(you, id)).replies.map((reply) => reply.text)

test("a person names themself once, and every post of theirs shows the name, a post of the browser's person+person too, on this device and a linked one", async () => {
  const { mac, devbox, sync } = await linkedDevices()
  const first = await mac.board.post(you, 'dev', 'from the shell')
  const login = first.author.name

  const named = await mac.board.profile(worker, { name: 'Jordan' })
  const shell = await mac.board.post(you, 'dev', 'again from the shell')
  const browser = await mac.board.post(you, 'dev', 'from the browser')
  sync()

  expect(named).toEqual({ name: 'Jordan' })
  expect(login).not.toBe('Jordan')
  expect([(await mac.board.thread(you, first.id)).message.author, (await mac.board.thread(you, shell.id)).message.author.name, (await mac.board.thread(you, browser.id)).message.author]).toEqual([
    { kind: 'person', handle: first.author.handle, name: 'Jordan', avatar: null },
    'Jordan',
    { kind: 'person', handle: first.author.handle, name: 'Jordan', avatar: null },
  ])
  expect((await devbox.board.thread(you, browser.id)).message.author.name).toBe('Jordan')
  await expect(mac.board.profile(you, { name: '' })).rejects.toThrow('name:')
  await expect(mac.board.profile(you, { name: 'Jo @[x]' })).rejects.toThrow('name:')
})

const accountOf = (account: string, by?: 'press' | 'type' | 'view') => ({ account, ...(by === undefined ? {} : { by }) }) as unknown as string

const you = accountOf('person', 'press')

test("a call names who does it, and one that names nobody, or the person without the act that made it, is refused", async () => {
  const { board } = await boardOn()
  const asked = await board.post(worker, 'dev', 'Ship it @[person]?')

  const pressed = await board.reply(accountOf('person', 'press'), asked.id, 'Ship it.')
  const read = board.inboxMark(accountOf('person', 'view'), asked.id)

  expect(pressed.author.kind).toBe('person')
  expect(await messageOf(read)).toBe('accepted')
  expect(await messageOf(board.reply(null, asked.id, 'nobody'))).toContain('Say who does this')
  expect(await messageOf(board.thread(null, asked.id))).toContain('Say who does this')
  expect(await messageOf(board.reply('person', asked.id, 'the person with no act'))).toContain('Say who does this')
  expect(await messageOf(board.reply(accountOf('person'), asked.id, 'no act'))).toContain('Say who does this')
  expect(await messageOf(board.reply({} as unknown as string, asked.id, 'no account'))).toContain('Say who does this')
  expect(await messageOf(board.reply(accountOf('person', 'view'), asked.id, 'seen is not said'))).toContain('Say who does this')
  expect(await messageOf(board.inboxFollow(accountOf('person', 'view'), { id: asked.id }))).toContain('Say who does this')
  expect(await repliesOf(board, asked.id)).toEqual(['Ship it.'])
  expect((await board.reply(accountOf(`person+${worker}`), asked.id, 'shipped')).author).toEqual(asked.author)
})

test("an app posts as itself, and changes nothing of the person's", async () => {
  const { board } = await boardOn()
  const asked = await board.post(worker, 'dev', 'Ship it @[person]?')
  const before = await board.inboxItems(you)

  const posted = await board.reply(accountOf('app+schedule'), asked.id, '14 threads')

  expect(posted.author).toEqual({ kind: 'app', handle: 'schedule', name: 'schedule', avatar: null })
  expect(await messageOf(board.inboxFollow(accountOf('app+herdr'), { id: asked.id }))).toContain('changes nothing of a person')
  expect(await messageOf(board.inboxDone(accountOf('app+herdr'), asked.id))).toContain('changes nothing of a person')
  expect(await messageOf(board.edit(accountOf('app+herdr'), asked.id, 'mine now'))).toContain('only the author')
  expect((await board.reply(worker, asked.id, 'ask @schedule')).text).toBe('ask @schedule')
  expect((await board.inboxItems(accountOf('app+herdr'))).items.map((item) => item['thread'])).toEqual(before.items.map((item) => item['thread']))
})

test('a reply of the person to a thread an app opened wakes no session, and a schedule that runs a command posts as the app schedule', async () => {
  const { board, wakes, clock } = await boardOn({ run: async () => ({ exit: 0, output: '14 threads' }) })
  const opened = await board.post(accountOf('app+herdr'), 'dev', 'the feed broke')
  await board.reply(you, opened.id, 'looking')
  const root = await board.post(you, 'dev', 'daily flow')
  await board.schedule(you, { re: root.id }, { run: 'flow', folder: '/work', in: '5m' })
  await clock.advance(5 * 60_000)

  const posted = (await board.thread(you, root.id)).replies[0]

  expect(wakes.map((wake) => wake.session)).toEqual([])
  expect(posted?.author).toEqual({ kind: 'app', handle: 'schedule', name: 'schedule', avatar: null })
})

type Accounts = Board & {
  accountsList(as: string | null): Promise<{ id: string; kind: string; name: string }[]>
  accountsCreate(as: string | null, name: string, options?: { readonly empty?: boolean }): Promise<{ id: string }>
  accountsDelete(as: string | null, name: string): Promise<{ ok: true }>
}

test("a test user sees the Board with a copy of the person's inbox, and nothing it writes reaches the real Board or an agent", async () => {
  const served = await boardOn()
  const board = served.board as Accounts
  const asked = await board.post(worker, 'dev', 'Ship it @[person]?')
  await board.accountsCreate(lead, 'probe')
  const probe = accountOf('test+probe')
  const real = () => JSON.stringify(served.database.changes())
  const before = { real: real(), inbox: (await board.inboxItems(you)).items.map((item) => item['thread']), wakes: served.wakes.length }

  expect((await board.inboxItems(probe)).items.map((item) => item['thread'])).toEqual(before.inbox)
  await board.reply(probe, asked.id, `tried it @[person+${worker}]`)
  await board.post(probe, 'dev', 'from the test user @[person]')
  await board.inboxDone(probe, asked.id)

  expect(await repliesOf(board, asked.id)).toEqual([])
  expect((await board.thread(probe, asked.id)).replies.length).toBe(1)
  expect((await board.inboxItems(probe)).items.map((item) => item['thread'])).not.toContain(asked.id)
  expect({ real: real(), inbox: (await board.inboxItems(you)).items.map((item) => item['thread']), wakes: served.wakes.length }).toEqual(before)

  const later = await board.post(worker, 'dev', 'posted after the test user was made')
  expect((await board.thread(probe, later.id)).message.text).toBe('posted after the test user was made')

  await board.accountsDelete(lead, 'probe')
  expect(await messageOf(board.threads(probe))).toContain('no test user named probe')
})

test('a test user closes when nobody calls it, and its next call opens it again with all it wrote', async () => {
  const clock = fakeClock()
  const served = await boardOn({ clock })
  const board = served.board as Accounts
  await board.accountsCreate(worker, 'probe', { empty: true })
  const posted = await board.post(accountOf('test+probe'), 'dev', 'kept')

  const openBefore = served.served.testUsersOpen()
  await clock.advance(60_000)

  expect([openBefore, served.served.testUsersOpen()]).toEqual([['probe'], []])
  expect((await board.thread(accountOf('test+probe'), posted.id)).message.text).toBe('kept')
  await board.accountsDelete(worker, 'probe')
  expect(served.served.testUsersOpen()).toEqual([])
})

test('an empty test user starts with nothing, and accounts list names every person, agent, app, and test user', async () => {
  const served = await boardOn()
  const board = served.board as Accounts
  await board.post(worker, 'dev', 'here')
  await board.post(accountOf('app+schedule'), 'dev', '14 threads')
  await board.accountsCreate(worker, 'bare', { empty: true })

  expect((await board.threads(accountOf('test+bare'))).threads).toEqual([])
  expect((await board.accountsList(worker)).map(({ id, kind }) => `${kind} ${id}`).sort()).toEqual([`agent person+${worker}`, 'app app+schedule', 'person person', 'test test+bare'])
  expect(await messageOf(board.accountsCreate(worker, 'bare'))).toContain('a test user named bare exists')
  expect(await messageOf(board.accountsCreate(worker, 'No Good'))).toContain('lowercase')
})

const pageOf = (text: string) => ({ data: Buffer.from(text).toString('base64'), name: 'tests.html' })

test('an agent publishes a page and publishes it again to the same id, every version stays readable, a stale publish names the newest, and only its author or the person deletes it', async () => {
  const { board } = await boardOn()

  const first = await board.artifactPublish(worker, { ...pageOf('<p>one</p>'), title: 'Tests' })
  const id = first['id'] as string
  const second = await board.artifactPublish(lead, { ...pageOf('<p>two</p>'), to: id, from: 1 })

  expect(id).toMatch(/^ar_[a-z2-7]{12}$/)
  expect([first['version'], second['version'], second['title'], second['type']]).toEqual([1, 2, 'Tests', 'text/html'])
  expect((await board.artifactRead(you, id))['text']).toBe('<p>two</p>')
  expect((await board.artifactRead(you, id, { version: 1 }))['text']).toBe('<p>one</p>')
  expect((await board.artifacts(you)).map((each) => [each['id'], each['version']])).toEqual([[id, 2]])
  expect((await board.artifactVersions(you, id)).map((each) => each['version'])).toEqual([1, 2])
  await expect(board.artifactPublish(worker, { ...pageOf('<p>late</p>'), to: id, from: 1 })).rejects.toThrow('is at version 2')
  await expect(board.artifactPublish(worker, { data: pageOf('x').data, name: 'notes.txt' })).rejects.toThrow('.html, .md, or .json')
  await expect(board.artifactRead(you, id, { version: 3 })).rejects.toThrow('no version 3')
  await expect(board.artifactDelete(lead, id)).rejects.toThrow('only the artifact')
  await board.artifactDelete(worker, id)
  expect(await board.artifacts(you)).toEqual([])
  await expect(board.artifactRead(you, id)).rejects.toThrow('artifact not found')
})

const stateChart = { questions: [{ question: 'Which state chart should agents draw?', header: 'State chart', options: [{ label: 'The flow' }, { label: 'The machine' }] }] }

const optionsFile = (options: unknown) => ({ data: Buffer.from(JSON.stringify(options)).toString('base64'), name: 'options.json' })

const eventOf = (wake: Wake | undefined) => JSON.parse((wake?.text ?? '').slice('<board-event>'.length, -'</board-event>'.length)) as { type: string; payload: Record<string, unknown>; message?: { id: string } }

test('a file of options publishes as an artifact that a search finds by a word of an option, and one with a missing field is refused, naming it', async () => {
  const { board } = await boardOn()

  const published = await board.artifactPublish(worker, optionsFile(stateChart))
  const post = await board.post(worker, 'dev', `Pick one:\n![options](artifact:${published['id'] as string})`)

  expect([published['type'], published['title']]).toEqual(['application/json', 'options'])
  expect((await board.threads(you, { text: 'machine' })).threads.map(({ message }) => message.id)).toEqual([post.id])
  await expect(board.artifactPublish(worker, optionsFile({ questions: [{ question: 'Q', options: [{ label: 'A' }] }] }))).rejects.toThrow('questions[0].header')
})

test("a person's answer stays on the post with its version and picks, is no message of the thread, wakes the agent that posted it once with the words, and takes the question out of their inbox", async () => {
  const { board, wakes } = await boardOn()
  const { id } = (await board.artifactPublish(worker, optionsFile(stateChart))) as { id: string }
  const asked = await board.post(worker, 'dev', `@[person] #options Which one?\n![options](artifact:${id})`)
  const before = (await board.inboxItems(you)).items.map((item) => [item['thread'], item['question']?.label])
  await board.artifactPublish(worker, { ...optionsFile(stateChart), to: id })
  const input = { id: 'first', version: 1, text: '- Picked: The machine', items: { 'pick 0 1': '1' }, on: { post: asked.id } }

  const sent = await board.artifactAnswer(you, id, input)
  const again = await board.artifactAnswer(you, id, input)

  const { items: _items, ...shown } = sent
  const thread = await board.thread(you, asked.id)
  expect(sent).toEqual({ ...input, artifact: id, by: expect.objectContaining({ kind: 'person' }), createdAt: expect.any(String) })
  expect(again).toEqual(sent)
  expect(await board.artifactAnswers(you, id)).toEqual([sent])
  expect([thread.replies, thread.message.answers]).toEqual([[], [shown as never]])
  expect(before).toEqual([[asked.id, 'options']])
  expect((await board.inboxItems(you)).items.map((item) => [item['thread'], item['question']])).toEqual([[asked.id, null]])
  expect(wakes.map((wake) => [wake.session, eventOf(wake).type, eventOf(wake).payload['answer'], eventOf(wake).message?.id])).toEqual([[worker, 'artifact.answered', shown, asked.id]])
})

test('an answer on a session reply wakes that session, and an agent that answers for itself wakes nobody', async () => {
  const { board, wakes } = await boardOn()
  const { id } = (await board.artifactPublish(worker, optionsFile(stateChart))) as { id: string }
  const own = await board.post(lead, 'dev', `![options](artifact:${id})`)

  const inReply = await board.artifactAnswer(you, id, { id: 'in-reply', version: 1, text: '- Picked: The flow', items: {}, on: { session: worker } })
  const self = await board.artifactAnswer(lead, id, { id: 'self', version: 1, text: '- Picked: The machine', items: {}, on: { post: own.id } })

  expect(wakes.map((wake) => [wake.session, (eventOf(wake).payload['answer'] as { id: string }).id])).toEqual([[worker, 'in-reply']])
  expect((await board.artifactAnswers(you, id)).map((each) => [each['id'], each['on']])).toEqual([['in-reply', { session: worker }], ['self', { post: own.id }]])
  expect([inReply['by'], self['by']]).toEqual([expect.objectContaining({ kind: 'person' }), expect.objectContaining({ kind: 'agent' })])
})

test("an answer ends a task's block on the person, as their reply does", async () => {
  const { board } = await boardOn()
  const { id } = (await board.artifactPublish(worker, optionsFile(stateChart))) as { id: string }
  const task = await board.post(worker, 'dev', `![options](artifact:${id})`)
  await board.tasksCreate(worker, { re: task.id }, { for: worker })
  await board.tasksBlockedBy(worker, task.id, { by: 'person' })

  await board.artifactAnswer(you, id, { id: 'first', version: 1, text: '- Picked: The flow', items: {}, on: { post: task.id } })

  expect((await board.thread(you, task.id)).message.task?.['state']).toBe('ready')
})

test('an answer is refused from an app, for a version or a post that is not there, for more than a page can store, and under an id that was used for another answer', async () => {
  const { board } = await boardOn()
  const { id } = (await board.artifactPublish(worker, optionsFile(stateChart))) as { id: string }
  const post = await board.post(worker, 'dev', `![options](artifact:${id})`)
  const input = { id: 'first', version: 1, text: 'No answer.', items: {}, on: { post: post.id } }
  await board.artifactAnswer(you, id, input)

  await expect(board.artifactAnswer(accountOf('app+schedule'), id, { ...input, id: 'app' })).rejects.toThrow('a person or an agent')
  await expect(board.artifactAnswer(you, id, { ...input, id: 'second', version: 2 })).rejects.toThrow('no version 2')
  await expect(board.artifactAnswer(you, id, { ...input, id: 'third', on: { post: 'th_222222222222' } })).rejects.toThrow('message not found')
  await expect(board.artifactAnswer(you, id, { ...input, id: 'fourth', items: { a: 'x'.repeat(200_000) } })).rejects.toThrow('200,000')
  await expect(board.artifactAnswer(you, id, { ...input, id: 'fifth', text: '' })).rejects.toThrow('text')
  await expect(board.artifactAnswer(worker, id, input)).rejects.toThrow('already used')
  expect((await board.artifactAnswers(you, id)).map((each) => each['id'])).toEqual(['first'])
})

test('a post that places an artifact carries its title and newest version, and a code span places none', async () => {
  const { board } = await boardOn()
  const { id } = (await board.artifactPublish(worker, { ...pageOf('<p>one</p>'), title: 'Tests' })) as { id: string }
  await board.artifactPublish(worker, { ...pageOf('<p>two</p>'), to: id })

  const placed = await board.post(worker, 'dev', `Green:\n![Tests](artifact:${id})\n\`![no](artifact:${id})\``)
  const plain = await board.post(worker, 'dev', 'nothing here')

  expect(placed['artifacts']).toEqual([{ id, title: 'Tests', type: 'text/html', version: 2 }])
  expect(plain['artifacts']).toBeUndefined()
})

test('a page stays a file on the computer that made it: the second device reads both versions from it, and names it when it is off', async () => {
  const isOn = { mac: true }
  let mac: Awaited<ReturnType<typeof boardOn>> | undefined
  const fetched: string[] = []
  const linked = await linkedDevices({}, {}, { mac: { deviceName: 'Mac Studio' }, devbox: { deviceName: 'devbox', fetchFull: async (key, id) => (fetched.push(`${key} ${id}`), isOn.mac && mac !== undefined ? Buffer.from((await mac.board.download(you, id)).data, 'base64') : undefined) } })
  mac = linked.mac
  const { devbox, sync, told } = linked
  const first = await mac.board.artifactPublish(worker, { ...pageOf('<p>one</p>'), title: 'Tests' })
  await mac.board.artifactPublish(worker, { ...pageOf('<p>two</p>'), to: first['id'] })
  sync()
  const stored = [...(await mac.board.artifactVersions(you, first['id'] as string))]

  expect(told.mac.filter((event) => event.type === 'artifact.published').map((event) => event.payload['version'])).toEqual([1, 2])
  expect((await devbox.board.inboxItems(worker)).items).toEqual([])
  expect(stored).toHaveLength(2)
  expect((await devbox.board.artifactRead(you, first['id'] as string, { version: 1 }))['text']).toBe('<p>one</p>')
  expect((await devbox.board.artifactRead(you, first['id'] as string))['text']).toBe('<p>two</p>')
  expect(fetched).toHaveLength(2)
  expect(devbox.database.changes({ since: 0, limit: 1000, prefix: 'a/' })).toEqual([])
  isOn.mac = false
  await expect(devbox.board.artifactRead(you, first['id'] as string)).rejects.toThrow('Mac Studio is off, and it holds version 2')
  expect((await devbox.board.artifacts(you)).map((each) => each['version'])).toEqual([2])
})

test('a search for a word of an artifact finds the post that places it, on every device', async () => {
  const { mac, devbox, sync } = await linkedDevices()
  const { id } = (await mac.board.artifactPublish(worker, { ...pageOf('<html><style>.x{}</style><body><h1>Deploy latency</h1><script>var hidden = 1</script></body></html>'), title: 'Tests' })) as { id: string }
  const placed = await mac.board.post(worker, 'dev', `Numbers:\n![Tests](artifact:${id})`)
  await mac.board.post(worker, 'dev', 'something else')
  sync()

  const found = async (board: typeof mac.board, text: string) => (await board.threads(you, { text })).threads.map(({ message }) => message.id)

  expect(await found(mac.board, 'latency')).toEqual([placed.id])
  expect(await found(devbox.board, 'LATENCY')).toEqual([placed.id])
  expect(await found(mac.board, 'hidden')).toEqual([])
})

test('an artifact.published event tells a client the id, title, type and version of each new version', async () => {
  const told: BoardEvent[] = []
  const { board } = await boardOn({ told: (event) => void told.push(event) })

  const { id } = (await board.artifactPublish(worker, { ...pageOf('<p>one</p>'), title: 'Tests' })) as { id: string }
  await board.artifactPublish(worker, { ...pageOf('<p>two</p>'), to: id })

  expect(told.filter((event) => event.type === 'artifact.published').map((event) => Object.keys(event.payload).sort())).toEqual([['by', 'id', 'title', 'type', 'version'], ['by', 'id', 'title', 'type', 'version']])
  expect(told.filter((event) => event.type === 'artifact.published').map((event) => [event.payload['id'], event.payload['version'], event.payload['title'], event.payload['type']])).toEqual([[id, 1, 'Tests', 'text/html'], [id, 2, 'Tests', 'text/html']])
})

test('a post and its replies read back as one thread, each by the session that wrote it', async () => {
  const { board } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'checkout times out', labels: { kind: 'bug' } })
  const reply = await board.reply(lead, root.id, 'on it')

  const thread = await board.thread(you, reply.id)

  expect(root.id).toMatch(/^th_[a-z2-7]{12}$/)
  expect(thread.message).toMatchObject({ id: root.id, channel: 'dev', text: 'checkout times out', labels: { kind: 'bug' }, author: { kind: 'agent', handle: '11111111', name: 'Fix the login bug' } })
  expect(thread.replies).toMatchObject([{ id: reply.id, re: root.id, text: 'on it', author: { name: 'Lead' } }])
})

test("a read gives each reference in a post with its offsets and its label: the title of a thread, a reply id's thread, and the name of an agent, and a bare id is no reference", async () => {
  const { board } = await boardOn()
  const target = await board.post(worker, 'dev', 'Checkout times out\nit takes 40 s')
  const answer = await board.reply(lead, target.id, 'on it')
  const text = `see #${target.id} and #${answer.id}, not ${target.id}, for @[person+${lead}]`
  const post = await board.post(worker, 'dev', text)

  const thread = await board.thread(you, post.id)

  expect(thread.message.references).toEqual([
    { kind: 'thread', id: target.id, start: text.indexOf(`#${target.id}`), end: text.indexOf(`#${target.id}`) + target.id.length + 1, label: 'Checkout times out' },
    { kind: 'thread', id: answer.id, start: text.indexOf(`#${answer.id}`), end: text.indexOf(`#${answer.id}`) + answer.id.length + 1, label: 'Checkout times out' },
    { kind: 'agent', id: lead, start: text.indexOf('@[person+'), end: text.length, label: 'Lead' },
  ])
  expect(target.references).toEqual([])
})

test('a tag of the person is a reference labeled with the name their own posts carry', async () => {
  const { board } = await boardOn()
  const own = await board.post(you, 'dev', 'Checkout times out')
  const asked = await board.reply(worker, own.id, `@[person] Your question is in #${own.id}`)

  expect(asked.references).toEqual([
    { kind: 'person', id: 'person', start: 0, end: 9, label: own.author.name },
    { kind: 'thread', id: own.id, start: 30, end: 31 + own.id.length, label: 'Checkout times out' },
  ])
})

test('a new thread gets an id of its own, th_ and 12 base32 characters, and its reply keeps that id in front of its number', async () => {
  const { board } = await boardOn()
  const first = await board.post(worker, 'dev', 'checkout times out')
  const second = await board.post(worker, 'dev', 'deploys are green again')
  const reply = await board.reply(lead, first.id, 'on it')

  expect(first.id).toMatch(/^th_[a-z2-7]{12}$/)
  expect(second.id).toMatch(/^th_[a-z2-7]{12}$/)
  expect(second.id).not.toBe(first.id)
  expect(reply.id).toMatch(new RegExp(`^${first.id}-[0-9a-z]+$`))
  expect((await board.thread(you, reply.id)).message.id).toBe(first.id)
})

test('a thread made before th_ ids shows as a th_ id, and its old id and its th_ id both read and take a reply', async () => {
  const first = await boardOn()
  const made = await first.board.post(worker, 'dev', 'checkout times out')
  await first.board.reply(lead, made.id, 'on it')
  const text = linesOf(first.database).replaceAll(`${made.id}-`, '6649fe37-').replaceAll(made.id, '6649fe37-1')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-old-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', '6649fe37-1.jsonl'), text)
  const { board } = await boardOn({ store })
  const alias = aliasOfRoot('6649fe37-1')

  const byOld = await board.thread(you, '6649fe37-1')
  await board.reply(lead, '6649fe37-1', 'by the old id')
  await board.reply(lead, alias, 'by the th_ id')

  expect(byOld.message.id).toBe(alias)
  expect(byOld.replies.map((reply) => reply.re)).toEqual([alias])
  expect((await board.thread(you, alias)).replies.map((reply) => reply.text)).toEqual(['on it', 'by the old id', 'by the th_ id'])
  expect((await board.threads(you, { channel: 'dev' })).threads.map((each) => each.message.id)).toEqual([alias])
})



test("a reply to a reply works by the id the Board lists, in a thread whose root a session's own board stored and whose replies this computer stored", async () => {
  const first = await boardOn()
  const made = await first.board.post(worker, 'dev', 'Checkout times out')
  await first.board.reply(lead, made.id, 'on it')
  const root = 'b441c43e-d144-414e-861c-2704c8612d6c-1'
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-old-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', `${root}.jsonl`), linesOf(first.database).replaceAll(`${made.id}-`, '6649fe37-').replaceAll(made.id, root))
  const { board } = await boardOn({ store })
  const [listed] = (await board.thread(you, aliasOfRoot(root))).replies

  const answer = await board.reply(worker, listed?.id ?? '', 'found it')

  expect(answer.replyTo).toBe(listed?.id ?? '')
  expect((await board.thread(you, aliasOfRoot(root))).replies.map((reply) => reply.text)).toEqual(['on it', 'found it'])
})

test('a label that names a thread stored under an old id by its th_ id finds what carries it, in a list, a read, a claim, and a saved view', async () => {
  const first = await boardOn()
  const made = await first.board.post(worker, 'goals', 'Ship the parser')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-old-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'goals'), { recursive: true })
  await writeFile(join(store, 'board', 'goals', '6649fe37-1.jsonl'), linesOf(first.database).replaceAll(made.id, '6649fe37-1'))
  const { board } = await boardOn({ store })
  const goal = aliasOfRoot('6649fe37-1')
  const serving = (await board.tasksCreate(lead, 'work', { text: 'Parse the labels', labels: { goal } })).task.id
  const other = (await board.tasksCreate(lead, 'work', { text: 'Parse the titles', labels: { goal: 'other' } })).task.id
  await board.createChannel(lead, 'parser', { rules: [{ channels: ['work'], labels: [`goal=${goal}`] }] })
  const tasks = async (label: string) => (await board.tasksList(you, { label })).tasks.map((each) => each.id).toSorted()

  const listed = await tasks(`goal=${goal}`)
  const read = (await board.threads(you, { label: `goal=${goal}` })).threads.map((each) => each.message.id)
  const viewed = (await board.threads(you, { channel: 'parser' })).threads.map((each) => each.message.id)
  const claimed = await board.tasksClaim(worker, { channel: 'work', label: `goal=${goal}` })

  expect([listed, read, viewed, claimed?.task.id]).toEqual([[serving], [serving], [serving], serving])
  expect(await tasks(`goal!=${goal}`)).toEqual([other])
  expect(await tasks(`goal=${goal}|other`)).toEqual([serving, other].toSorted())
})

test("a post that names a thread stored under an old id by its th_ id labels the reference with that thread's first line", async () => {
  const first = await boardOn()
  const made = await first.board.post(worker, 'dev', 'Checkout times out\nit takes 40 s')
  const text = linesOf(first.database).replaceAll(`${made.id}-`, '6649fe37-').replaceAll(made.id, '6649fe37-1')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-old-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', '6649fe37-1.jsonl'), text)
  const { board } = await boardOn({ store })

  const post = await board.post(lead, 'dev', `see #${aliasOfRoot('6649fe37-1')}`)

  expect(post.references.map((each) => each.label)).toEqual(['Checkout times out'])
})

test("an edit of a thread stored under an old id tells label.changed under its th_ id and under its old id", async () => {
  const first = await boardOn()
  const made = await first.board.post(worker, 'dev', 'Checkout times out')
  const text = linesOf(first.database).replaceAll(`${made.id}-`, '6649fe37-').replaceAll(made.id, '6649fe37-1')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-old-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', '6649fe37-1.jsonl'), text)
  const told: BoardEvent[] = []
  const { board } = await boardOn({ store, told: (event) => told.push(event) })
  const alias = aliasOfRoot('6649fe37-1')

  await board.edit(worker, alias, 'Checkout is slow')

  expect(told.filter((event) => event.type === 'label.changed' && event.payload['kind'] === 'thread').map((event) => event.payload)).toEqual([
    { kind: 'thread', id: alias, label: 'Checkout is slow' },
    { kind: 'thread', id: '6649fe37-1', label: 'Checkout is slow' },
  ])
  expect((await board.labels(you)).threads).toEqual({ [alias]: 'Checkout is slow', '6649fe37-1': 'Checkout is slow' })
})

test("a thread's assignee edits its opening post, and its versions list each text with its author, oldest first", async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'dev', { text: 'Checkout times out', for: worker })

  await board.edit(worker, task.id, 'Proposal: retry the payment')

  const versions = await board.versions(task.id)
  expect(versions.map((version) => [version.text, version.author.handle])).toEqual([['Checkout times out', '99999999'], ['Proposal: retry the payment', '11111111']])
})

test("a post's versions read by its id alone, where cmod serve knows sessions by their agents", async () => {
  const { board } = await boardOn({ sessions: { ...asAgent, actingAs: (session: string) => ofAgent[session] ?? 'ag_othersession' } })
  const post = await board.post(worker, 'dev', 'Checkout times out')
  await board.edit(worker, post.id, 'Checkout times out for Visa')

  expect((await board.versions(post.id)).map((version) => version.text)).toEqual(['Checkout times out', 'Checkout times out for Visa'])
})

test('a post edited twice answers its three texts with their times and authors, also after a restart', async () => {
  const clock = fakeClock()
  const { board, store } = await boardOn({ clock })
  const { task } = await board.tasksCreate(lead, 'dev', { text: 'Checkout times out', for: worker })
  await clock.advance(1000)
  await board.edit(worker, task.id, 'Proposal: retry the payment')
  await clock.advance(1000)
  await board.edit(lead, task.id, 'Proposal: queue the payment')
  const read = async (from: Board) => (await from.versions(task.id)).map((version) => [version.text, version.author.handle, version.at])
  const texts = [['Checkout times out', '99999999', '2026-12-11T09:00:00.000Z'], ['Proposal: retry the payment', '11111111', '2026-12-11T09:00:01.000Z'], ['Proposal: queue the payment', '99999999', '2026-12-11T09:00:02.000Z']]

  expect(await read(board)).toEqual(texts)
  expect(await read((await boardOn({ clock, store })).board)).toEqual(texts)
})

const found = async (board: Board, text: string) => (await board.threads(lead, { text })).threads.map((each) => each.message.text).sort()

test('a search finds a post by a part of a word, in any capitals, with an accent, a quote, or two letters', async () => {
  const { board } = await boardOn()
  const checkout = 'Checkout times out for the Café'
  const quoted = 'The banner says "try again"'
  await board.post(lead, 'dev', checkout)
  await board.reply(worker, (await board.post(lead, 'dev', quoted)).id, 'Only on Visa')

  expect(await Promise.all(['heckou', 'CHECKOUT TIMES', 'café', '"try ag', 'vi', 'out for the café', 'nothing', 'x'.repeat(5000)].map((text) => found(board, text)))).toEqual([[checkout], [checkout], [checkout], [quoted], [quoted], [checkout], [], []])
})

test('cmod serve answers while it indexes the posts of before, and a search then finds one written meanwhile', async () => {
  const before = await boardOn()
  await before.board.post(lead, 'dev', 'Checkout times out')
  await before.served.close()
  await Promise.all(['', '-wal', '-shm'].map((file) => rm(join(before.store, `cmod-text.sqlite${file}`), { force: true })))
  const { board, served, database } = await boardOn({ store: before.store })

  await board.post(lead, 'dev', 'The banner is blank')
  const first = await Promise.race([Promise.resolve(served.indexed).then(() => 'indexed'), board.threads(lead, {}).then(() => 'answered')])
  await served.indexed
  const index = database.index((body) => textOfEntry(body as unknown as BoardEntry))

  expect([first, index.search('checkout')?.length, index.search('banner')?.length]).toEqual(['answered', 1, 1])
})

test('a search pages its threads newest first', async () => {
  const { board, clock } = await boardOn()
  for (const text of ['Visa fails', 'Cart is empty', 'Visa is slow', 'Visa works']) {
    await board.post(lead, 'dev', text)
    await clock.advance(1000)
  }
  const first = await board.threads(lead, { text: 'visa', limit: 2 })
  const next = await board.threads(lead, { text: 'visa', limit: 2, before: first.older })

  expect([first, next].map((page) => [page.threads.map((each) => each.message.text), page.older === null])).toEqual([[['Visa is slow', 'Visa works'], false], [['Visa fails'], true]])
})

test('a search finds no text that a post held before its edit or its deletion', async () => {
  const { board } = await boardOn()
  const edited = await board.post(lead, 'dev', 'Checkout times out')
  const removed = await board.post(lead, 'dev', 'Search is slow')

  await board.edit(lead, edited.id, 'Payment retries')
  await board.delete(lead, removed.id)

  expect(await Promise.all(['times out', 'is slow', 'retries'].map((text) => found(board, text)))).toEqual([[], [], ['Payment retries']])
})

test('a Board written before posts were indexed answers a search right after its start and once indexed', async () => {
  const older = await boardOn()
  for (let each = 0; each < 620; each += 1) await older.board.post(lead, 'dev', each === 3 ? 'Checkout times out' : `Note ${each}`)
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-'))
  folders.push(store)
  const copied = openStore(join(store, 'cmod.sqlite'))
  replicate(older.database, copied.create({ name: boardDatabase, isReplicated: true }))
  copied.close()
  const { board, clock } = await boardOn({ store })

  expect(await found(board, 'times out')).toEqual(['Checkout times out'])
  await clock.advance(1000)
  expect(await found(board, 'times out')).toEqual(['Checkout times out'])
})

test('poll answers the events of an edited, a moved, and a deleted post, after a cursor, by a filter, and as the last ones', async () => {
  const { board, store } = await boardOn()
  const before = (await board.poll(you, {})).cursor
  const kept = await board.post(lead, 'dev', 'Checkout times out')
  const moved = await board.post(lead, 'dev', 'Search is slow')
  const gone = await board.post(lead, 'dev', 'Typo')
  await board.edit(lead, kept.id, 'Checkout times out for Visa')
  await board.move(lead, moved.id, 'ops')
  await board.delete(lead, gone.id)
  await board.react(worker, kept.id, 'eyes')
  const told = async (from: Board, query: unknown) => (await from.poll(you, query)).events.map((event) => [event.type, event.payload['id'] ?? event.payload['thread']])
  const all = [['message.posted', kept.id], ['message.posted', moved.id], ['message.posted', gone.id], ['message.edited', kept.id], ['thread.moved', moved.id], ['message.deleted', gone.id], ['reaction.added', kept.id]]
  const restarted = (await boardOn({ store })).board

  for (const each of [board, restarted]) {
    expect(await told(each, { after: before })).toEqual(all)
    expect(await told(each, { last: 3 })).toEqual(all.slice(-3))
    expect(await told(each, { after: before, channel: 'ops' })).toEqual([['thread.moved', moved.id]])
    expect(await told(each, { last: 2, channel: 'dev' })).toEqual([['message.deleted', gone.id], ['reaction.added', kept.id]])
  }
})

test('poll with last answers the newest events by their time, also when an older post of another computer arrives after them', async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  await devbox.board.post(worker, 'dev', 'written first on the devbox')
  await clock.advance(1000)
  for (let each = 0; each < 30; each++) await mac.board.post(lead, 'dev', `post ${each}`)
  sync()

  const { events } = await mac.board.poll(you, { last: 2 })

  expect(events.map((event) => event.payload['text'])).toEqual(['post 28', 'post 29'])
})

test("an agent that neither wrote nor is assigned a thread edits no post of it, and the assignee edits no reply of another", async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'dev', { text: 'Checkout times out', for: worker })
  const reply = await board.reply(lead, task.id, { text: 'It fails for Visa' })
  const refused = "only the author, or the thread's assignee for its opening post, can edit a message"

  expect([await messageOf(board.edit('stranger', task.id, 'Mine')), await messageOf(board.edit(worker, reply.id, 'Mine'))]).toEqual([refused, refused])
})

test("a task's saved claim is found by its old id and by its th_ id, whichever id claimed it", () => {
  const old = '6649fe37-9db'
  const alias = aliasOfRoot(old)

  expect([claimFile(old), claimFile(alias)]).toEqual([claimFile(alias), claimFile(alias)])
})

const agent = 'ag_abcdefghijkl'
const forked = '33333333-2222-4333-8444-555555555555'
const ofAgent: Record<string, string> = { [worker]: agent, [forked]: agent }
const asAgent = { agentOf: (session: string) => ofAgent[session] ?? session, knownAgentOf: (session: string) => ofAgent[session], actingAs: (session: string) => ofAgent[session] ?? session, handleOf: (id: string) => (id === agent ? worker.slice(0, 8) : undefined) }

test("a Board write by a session is by its agent, with the handle of the agent's founding session, and a fork of the session under a new id writes as the same actor", async () => {
  const { board } = await boardOn({ sessions: asAgent })

  const first = await board.post(worker, 'dev', 'from the founding session')
  const second = await board.post(forked, 'dev', 'from its fork')

  expect([first.by.actor, second.by.actor]).toEqual([`person+${agent}`, `person+${agent}`])
  expect([first.author.handle, second.author.handle]).toEqual(['11111111', '11111111'])
})

test("a post that mentions an agent's old session form lands in the inbox of the agent's fork", async () => {
  const { board } = await boardOn({ sessions: asAgent })

  const root = await board.post(lead, 'dev', `review this @[person+${worker}]`)

  expect((await board.inboxItems(forked, { unread: true })).items).toMatchObject([{ thread: root.id, reasons: expect.arrayContaining(['mention']) }])
})


test("a post that mentions an agent's old session form wakes the agent, not the old session", async () => {
  const { board, wakes } = await boardOn({ sessions: asAgent })

  await board.post(lead, 'dev', `please look @[person+${worker}]`)

  expect(wakes.map((wake) => wake.session)).toEqual([agent])
})

test("tasks --for finds the tasks assigned to an agent and the claims it holds, by the id of any of its sessions or by the agent's own id", async () => {
  const { board } = await boardOn({ sessions: asAgent })
  const assigned = await board.tasksCreate(lead, 'work', { text: 'assigned to the agent', for: agent })
  const claimed = await board.tasksCreate(lead, 'work', 'claimed by the agent')
  await board.tasksClaim(worker, claimed.task.id)
  await board.tasksCreate(lead, 'work', { text: 'for the lead', for: lead })
  const idsFor = async (named: string, state?: string) => (await board.tasksList(you, { for: named, ...(state === undefined ? {} : { state }) })).tasks.map((each) => each.id)

  expect([(await idsFor(worker)).toSorted(), (await idsFor(forked)).toSorted(), (await idsFor(agent)).toSorted()]).toEqual(Array.from({ length: 3 }, () => [assigned.task.id, claimed.task.id].toSorted()))
  expect(await idsFor(worker, 'claimed')).toEqual([claimed.task.id])
})

test("a task assigned to a session before its agent was known is claimed and completed by that session, which acts as its agent", async () => {
  let isKnown = false
  const { board } = await boardOn({ sessions: { ...asAgent, knownAgentOf: (session) => (isKnown ? ofAgent[session] : undefined) } })
  const { task } = await board.tasksCreate(lead, 'work', 'verified and ready to close')
  await board.tasksAssign(lead, task.id, worker)
  isKnown = true

  const claim = (await board.tasksClaim(worker, task.id)) as BoardClaim
  const done = await board.tasksComplete(worker, task.id, { epoch: claim.epoch, token: claim.token }, 'shipped')

  expect(done.task?.['state']).toBe('completed')
})

test('delete turns one message into a tombstone for its author or the person, refuses another session, and leaves the rest of the thread', async () => {
  const { board } = await boardOn()
  const root = await board.post(lead, 'dev', 'root')
  const mine = await board.reply(lead, root.id, 'a wrong reply')
  const other = await board.reply(worker, root.id, 'a right reply')
  const third = await board.reply(worker, root.id, 'a reply the person removes')
  const view = async () => (await board.thread(you, root.id)).replies.map((reply) => [reply.id, reply.text, reply.deleted])

  await expect(board.delete(worker, mine.id)).rejects.toMatchObject({ data: { code: 'forbidden' } })
  await board.delete(lead, mine.id)
  await board.delete(you, third.id)
  await board.delete(you, third.id)

  expect(await view()).toEqual([[mine.id, '', true], [other.id, 'a right reply', false], [third.id, '', true]])
  await expect(board.delete(lead, `${root.id}-zzz`)).rejects.toThrow('message not found')
})

test('move refiles one thread whole in another channel, with its replies, labels, and task, and the new channel keeps it after a restart', async () => {
  const first = await boardOn()
  const { board, store } = first
  const { task } = await board.tasksCreate(lead, 'dev', { text: 'wrong channel', labels: { step: 'fix' } })
  const reply = await board.reply(worker, task.id, 'a reply')
  const stays = await board.post(lead, 'dev', 'stays in dev')

  const moved = await board.move(lead, reply.id, 'ops')
  await board.reply(worker, task.id, 'a reply after the move')
  const listed = async (named: Board, channel: string) => (await named.threads(you, { channel })).threads.map((each) => each.message.id)

  expect(moved.id).toBe(task.id)
  expect([await listed(board, 'ops'), await listed(board, 'dev')]).toEqual([[task.id], [stays.id]])
  const thread = await board.thread(you, task.id)
  expect([thread.message.channel, thread.message.labels['step'], thread.message.task?.['state'], ...thread.replies.map((each) => each.channel)]).toEqual(['ops', 'fix', 'ready', 'ops', 'ops'])
  await expect(board.move(lead, task.id, 'ops')).resolves.toMatchObject({ channel: 'ops' })

  const again = await boardOn({ store })
  expect([await listed(again.board, 'ops'), (await again.board.thread(you, task.id)).replies.map((each) => each.text)]).toEqual([[task.id], ['a reply', 'a reply after the move']])
})

test('a file uploaded to the Board posts by its id or as uploaded, reads back on the message with the name, type, and size the Board stored, and downloads whole', async () => {
  const { board } = await boardOn()
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3])
  const shot = await board.upload(worker, { data: Buffer.from(png).toString('base64'), name: '../shots/after.png' })
  const log = await board.upload(worker, { data: Buffer.from('ran 12 tests\n').toString('base64'), name: 'playwright.log', type: 'text/plain; charset=utf-8' })

  const root = await board.post(worker, 'dev', { text: 'fixed, see after', attachments: [shot.id] })
  const reply = await board.reply(lead, root.id, { text: 'and the log', attachments: [log] })
  const thread = await board.thread(you, root.id)
  const downloaded = await board.download(lead, shot.id)

  expect(shot).toEqual({ id: expect.stringMatching(/^6649fe37-f[0-9a-f]{32}$/), name: 'after.png', type: 'image/png', size: 12 })
  expect(log).toMatchObject({ name: 'playwright.log', type: 'text/plain', size: 13 })
  expect(thread.message.attachments).toEqual([shot])
  expect(thread.replies.map((each) => each.attachments)).toEqual([[log]])
  expect(reply.attachments).toEqual([log])
  expect({ ...downloaded, data: [...Buffer.from(downloaded.data, 'base64')] }).toEqual({ ...shot, data: [...png] })
})

test('a message holds 120,000 characters whole, and one character more is refused with the way to send the rest', async () => {
  const { board } = await boardOn()
  const paste = `${'ERROR build failed at line 42\n'.repeat(4_001)}end of the log`
  const whole = paste.slice(0, 120_000)

  const posted = await board.post(worker, 'dev', whole)
  const reply = await board.reply(lead, posted.id, whole)

  expect([(await board.thread(you, posted.id)).message.text, reply.text].map((text) => text.length)).toEqual([120_000, 120_000])
  expect((await board.thread(you, posted.id)).replies[0]?.text).toBe(whole)
  await expect(board.post(worker, 'dev', `${whole}x`)).rejects.toThrow('a message is at most 120,000 characters; send the rest with --attach')
  await expect(board.schedule(you, { re: posted.id }, { text: `${whole}x`, in: '5m' })).rejects.toThrow('a message is at most 120,000 characters')
})

test('a file of 30 MB stays a file on its computer, out of the synced record, and a second computer reads it whole', async () => {
  let mac: Awaited<ReturnType<typeof boardOn>> | undefined
  const fetched: string[] = []
  const linked = await linkedDevices({}, {}, { devbox: { fetchFull: async (key, id) => (fetched.push(`${key} ${id}`), Buffer.from((await (mac as Awaited<ReturnType<typeof boardOn>>).board.download(you, id)).data, 'base64')) } })
  mac = linked.mac
  const { devbox, sync } = linked
  const bytes = Buffer.alloc(30 * 1024 * 1024, 'log line\n')

  const file = await mac.board.upload(lead, { data: bytes.toString('base64'), name: 'pasted-text.txt' })
  const root = await mac.board.post(lead, 'dev', { text: 'the whole log', attachments: [file.id] })
  sync()
  const there = await devbox.board.download(worker, file.id)

  expect(file).toEqual({ id: expect.stringMatching(/^6649fe37-f[0-9a-f]{32}$/), name: 'pasted-text.txt', type: 'text/plain', size: bytes.length })
  expect(mac.database.get<{ data?: string }>(`a/${file.id}`)?.body.data).toBeUndefined()
  expect((await readFile(join(mac.store, 'files', file.id, 'pasted-text.txt'))).equals(bytes)).toBe(true)
  expect((await devbox.board.thread(you, root.id)).message.attachments).toEqual([file])
  expect([there.size, Buffer.from(there.data, 'base64').equals(bytes), fetched]).toEqual([bytes.length, true, [`6649fe37 ${file.id}`]])
})

test('a file whose computer is off is named, and read again once it is on', async () => {
  const isOn = { mac: false }
  let mac: Awaited<ReturnType<typeof boardOn>> | undefined
  const linked = await linkedDevices({}, {}, { mac: { deviceName: 'Mac Studio' }, devbox: { fetchFull: async (_key, id) => (isOn.mac ? Buffer.from((await (mac as Awaited<ReturnType<typeof boardOn>>).board.download(you, id)).data, 'base64') : undefined) } })
  mac = linked.mac
  const file = await mac.board.upload(lead, { data: Buffer.from('red on step 3').toString('base64'), name: 'build.log' })
  linked.sync()

  await expect(linked.devbox.board.download(worker, file.id)).rejects.toThrow('Mac Studio is off, and it holds build.log')
  isOn.mac = true

  expect(Buffer.from((await linked.devbox.board.download(worker, file.id)).data, 'base64').toString()).toBe('red on step 3')
})

test("an agent's event names the path of each file the message carries, and the file there holds its bytes", async () => {
  const { board, store, wakes } = await boardOn({ sessions: { runs: async () => false } })
  const file = await board.upload(lead, { data: Buffer.from('ran 12 tests\n').toString('base64'), name: 'pasted-text.txt' })
  const talk = await board.post(you, 'work', 'the design')
  wakes.length = 0

  await board.reply(you, talk.id, { text: `@[person+${worker}] read the log`, attachments: [file.id] })

  const [event] = wakes.filter((wake) => wake.session === worker).map((wake) => JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')) as { message: { attachments: { id: string; path: string }[] } })
  expect(event?.message.attachments).toEqual([{ ...file, path: join(store, 'files', file.id, 'pasted-text.txt') }])
  expect(await readFile(event?.message.attachments[0]?.path as string, 'utf8')).toBe('ran 12 tests\n')
})

test('a file an older cmod stored in the database becomes a file on the computer that posted it when serve starts, and a record of another computer keeps its bytes', async () => {
  const { board, store, database, clock } = await boardOn()
  const mine = '6649fe37-f00000000000000000000000000000011'
  const theirs = 'abcdef12-f00000000000000000000000000000012'
  for (const id of [mine, theirs]) database.put({ id: `a/${id}`, body: { attachment: { id, name: 'old.log', type: 'text/plain', size: 5 }, data: Buffer.from('older').toString('base64') }, base: null })

  await clock.advance(10_000)
  await until(() => withoutBytes(database, mine))

  expect(await readFile(join(store, 'files', mine, 'old.log'), 'utf8')).toBe('older')
  expect([withoutBytes(database, mine), withoutBytes(database, theirs)]).toEqual([true, false])
  expect(await Promise.all([mine, theirs].map(async (id) => Buffer.from((await board.download(lead, id)).data, 'base64').toString()))).toEqual(['older', 'older'])
})

test('a reply carries every file it names, from the Board and from cmod board --attach', async () => {
  const home = await temporaryHome()
  const names = Array.from({ length: 14 }, (_, index) => `shot-${index + 1}.txt`)
  await writeFiles(home, Object.fromEntries(names.map((name) => [name, name])))
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: worker }, ...args)
  const root = JSON.parse((await as('board', 'post', 'dev', 'see', '--json')).stdout) as { id: string }

  const replied = await as('board', 'reply', root.id, 'all of them', ...names.flatMap((name) => ['--attach', `${home}/${name}`]), '--json')
  const read = JSON.parse((await as('board', 'read', root.id, '--json')).stdout) as { replies: { attachments: { name: string }[] }[] }
  serving.child.kill()
  await serving.child.exited

  expect(replied.stderr).toBe('')
  expect(read.replies.map((reply) => reply.attachments.map((file) => file.name))).toEqual([names])
})

test("cmod board download saves a file by its id and by the attachment: address a message's link writes", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'note.txt': 'ran 12 tests\n' })
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: worker }, ...args)
  const file = JSON.parse((await as('board', 'upload', `${home}/note.txt`, '--json')).stdout) as { id: string }

  const byId = await as('board', 'download', file.id, '-')
  const byLink = await as('board', 'download', `attachment:${file.id}`, '-')
  serving.child.kill()
  await serving.child.exited

  expect([byId, byLink]).toEqual([
    { exitCode: 0, stdout: 'ran 12 tests\n', stderr: '' },
    { exitCode: 0, stdout: 'ran 12 tests\n', stderr: '' },
  ])
})

test('the Board refuses a post that names a file it never stored, and a name that starts with a dot', async () => {
  const { board } = await boardOn()

  await expect(board.post(worker, 'dev', { text: 'see', attachments: ['6649fe37-f00000000000000000000000000000000'] })).rejects.toThrow('attachment not found: 6649fe37-f00000000000000000000000000000000')
  await expect(board.post(worker, 'dev', { text: 'see', attachments: ['not-an-attachment'] })).rejects.toThrow('attachment not found: not-an-attachment')
  await expect(board.upload(worker, { data: 'aGk=', name: '.npmrc' })).rejects.toThrow("attachment names can't start with a dot")
  expect((await board.threads(you, { channel: 'dev' })).threads).toEqual([])
})

test('opening a Board reads its entries, read marks, and schedules once each in full, and wakes the reader of a post no wake reached before the restart', async () => {
  const clock = fakeClock()
  const first = await boardOn({ clock, sessions: { wake: async () => Promise.reject(new Error('down')) }, report: () => undefined })
  const root = await first.board.post(you, 'dev', 'Deploy')
  await first.board.schedule(you, { re: root.id }, { text: 'tick', every: '30m' })
  const unqueued = await first.board.reply(you, root.id, `@[person+${worker}] one`)
  const reads: string[] = []
  const woken = Promise.withResolvers<Wake>()

  await boardOn({
    store: first.store,
    clock,
    sessions: { wake: async (wake) => woken.resolve(wake) },
    watched: (database) => ({
      ...database,
      changes: (options = {}) => {
        if (options.limit === undefined && !options.since) reads.push(options.prefix ?? '')
        return database.changes(options)
      },
      allDocs: (options) => {
        if ('prefix' in options) reads.push(options.prefix)
        return database.allDocs(options)
      },
    }),
  })

  expect((await woken.promise).post).toBe(unqueued.id)
  expect(reads.sort()).toEqual(['e/', 'r/', 's/'])
})

test('the Board keeps every thread across a restart of cmod serve', async () => {
  const first = await boardOn()
  const root = await first.board.post(you, 'dev', 'deploys are green again')
  await first.board.reply(worker, root.id, 'confirmed')

  const again = await boardOn({ store: first.store })

  expect(await repliesOf(again.board, root.id)).toEqual(['confirmed'])
  expect((await again.board.post(you, 'dev', 'next')).id).toMatch(/^th_[a-z2-7]{12}$/)
})


function mailbox() {
  const mails: { readonly session: string; readonly post?: string; readonly key?: string; text: string; state: string }[] = []
  const sessions: Partial<BoardSessions> = {
    wake: async ({ session, post, key, text }) => {
      if (key === undefined || !mails.some((mail) => mail.key === `${key}/${session}`)) mails.push({ session, ...(post === undefined ? {} : { post }), ...(key === undefined ? {} : { key: `${key}/${session}` }), text, state: 'queued' })
    },
    mailsOf: (post) => mails.flatMap((mail, id) => (mail.post === post ? [{ id, session: mail.session, state: mail.state, at: '2026-12-11T09:00:00.000Z' }] : [])),
    reword: async (_session, id, rewrite) => {
      const mail = mails[id]!
      if (mail.state !== 'queued') return false
      mail.text = rewrite(mail.text)
      return true
    },
  }
  return {
    sessions,
    take: () => mails.forEach((mail) => (mail.state = 'taken')),
    heard: () => mails.map((mail) => JSON.parse(mail.text.slice('<board-event>'.length, -'</board-event>'.length)) as { type: string; message: { text: string } }).map((event) => [event.type, event.message.text]),
  }
}

const asked = `@[person+${worker}]`
const settled = () => new Promise<void>((resolve) => void setImmediate(resolve))

test("a person's edit of a post a session took sends it one message.edited event with the new words, and an agent's edit sends none", async () => {
  const mail = mailbox()
  const { board } = await boardOn({ sessions: mail.sessions })
  const mine = await board.post(you, 'dev', `${asked} yes`)
  const theirs = await board.post(lead, 'dev', `${asked} ship it`)
  mail.take()

  await board.edit(you, mine.id, `${asked} no`)
  await board.edit(lead, theirs.id, `${asked} hold it`)
  await settled()

  expect(mail.heard().slice(2)).toEqual([['message.edited', `${asked} no`]])
})

test('an edit of a post that still waits for its session leaves it one message, with only the new words, whoever wrote the edit', async () => {
  const mail = mailbox()
  const { board } = await boardOn({ sessions: mail.sessions })
  const mine = await board.post(you, 'dev', `${asked} yes`)
  const theirs = await board.post(lead, 'dev', `${asked} ship it`)

  await board.edit(you, mine.id, `${asked} no`)
  await board.edit(lead, theirs.id, `${asked} hold it`)
  await settled()

  expect(mail.heard()).toEqual([
    ['message.posted', `${asked} no`],
    ['message.posted', `${asked} hold it`],
  ])
})

test('two edits of a taken post before its session looks leave it one correction, with the last words', async () => {
  const mail = mailbox()
  const { board } = await boardOn({ sessions: mail.sessions })
  const root = await board.post(you, 'dev', `${asked} yes`)
  mail.take()

  await board.edit(you, root.id, `${asked} no`)
  await board.edit(you, root.id, `${asked} wait`)
  await settled()

  expect(mail.heard().slice(1)).toEqual([['message.edited', `${asked} wait`]])
})

test('an edit written on one computer reaches, once, the session that took the post on another', async () => {
  const onMac = mailbox()
  const onDevbox = mailbox()
  const { mac, devbox, sync } = await linkedDevices(onMac.sessions, onDevbox.sessions)
  const root = await mac.board.post(you, 'dev', `${asked} yes`)
  onMac.take()
  sync()
  await settled()

  await devbox.board.edit(you, root.id, `${asked} no`)
  sync()
  await settled()
  sync()
  await settled()

  expect(onMac.heard().slice(1)).toEqual([['message.edited', `${asked} no`]])
  expect(onDevbox.heard()).toEqual([])
})

test('a correction cmod serve stopped before sending is sent once at its next start', async () => {
  const mail = mailbox()
  const clock = fakeClock()
  let isDown = false
  const first = await boardOn({ clock, report: () => undefined, sessions: { ...mail.sessions, wake: async (wake) => (isDown ? Promise.reject(new Error('down')) : mail.sessions.wake!(wake)) } })
  const root = await first.board.post(you, 'dev', `${asked} yes`)
  mail.take()
  isDown = true
  await first.board.edit(you, root.id, `${asked} no`)
  await settled()

  await boardOn({ store: first.store, clock, sessions: mail.sessions })
  await settled()
  await boardOn({ store: first.store, clock, sessions: mail.sessions })
  await settled()

  expect(mail.heard().slice(1)).toEqual([['message.edited', `${asked} no`]])
})

test('a post with an idempotency key posts once, however often it is sent', async () => {
  const { board } = await boardOn()
  const first = await board.post(worker, 'dev', { text: 'once', id: 'deploy-7' })
  const second = await board.post(worker, 'dev', { text: 'once', id: 'deploy-7' })

  expect(second.id).toBe(first.id)
  expect((await board.threads(you, { channel: 'dev' })).threads).toHaveLength(1)
})

test('a label with an if precondition is refused once another writer changed it', async () => {
  const { board } = await boardOn()
  const root = await board.post(you, 'dev', 'take me')
  await board.label(worker, root.id, { set: { owner: 'worker' }, if: { owner: null } })

  await expect(board.label(lead, root.id, { set: { owner: 'lead' }, if: { owner: null } })).rejects.toThrow('owner is set')
  expect((await board.thread(you, root.id)).message.labels).toEqual({ owner: 'worker' })
})

test('threads read only the ones whose root carries a label', async () => {
  const { board } = await boardOn()
  const bug = await board.post(you, 'dev', 'flaky test')
  await board.post(you, 'dev', 'unrelated')
  await board.label(you, bug.id, { set: { kind: 'bug' } })

  expect((await board.threads(you, { channel: 'dev', label: 'kind=bug' })).threads.map((each) => each.message.id)).toEqual([bug.id])
})

test('a label filter that starts with ! or holds != reads the threads that lack the label or any of its values, and a task claim reads it the same way', async () => {
  const { board } = await boardOn()
  const open = await board.post(you, 'dev', { text: 'flaky test', labels: { status: 'open', kind: 'bug' } })
  const answered = await board.post(you, 'dev', { text: 'renamed flag', labels: { status: 'answered' } })
  const plain = await board.post(you, 'dev', 'unrelated')
  const ids = async (label: string | string[]) => (await board.threads(you, { channel: 'dev', label })).threads.map((each) => each.message.id).sort()
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123', labels: { step: 'fix' } })

  expect({
    lacking: await ids('!kind'),
    notOpen: await ids('status!=open'),
    neither: await ids('status!=open|answered'),
    both: await ids(['status', '!kind']),
    claimed: (await board.tasksClaim(worker, { channel: 'work', label: ['!blocked', 'step!=review'] }))?.task.id,
  }).toEqual({ lacking: [answered.id, plain.id].sort(), notOpen: [answered.id, plain.id].sort(), neither: [plain.id], both: [answered.id], claimed: task.id })
  await expect(board.threads(you, { label: '!kind=bug' })).rejects.toThrow('label filters look like key, key=value, key=a|b, !key, or key!=a|b')
  expect(open.labels).toEqual({ status: 'open', kind: 'bug' })
})

const statusEventsOf = (told: readonly BoardEvent[]) => told.filter((event) => event.type === 'thread.status').map((event) => [event.payload['actor'], event.payload['status']])

test('a session shows as thinking in a thread once its model answers the post it took, and its reply there clears it', async () => {
  const told: BoardEvent[] = []
  const { board, served, wakes, clock } = await boardOn({ told: (event) => void told.push(event) })
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  served.intake(worker, (wakes[0] as Wake & { readonly post: string }).post, 'review the fix')
  const before = await board.thread(lead, root.id)
  served.answering(worker, [])
  const during = await board.thread(lead, root.id)
  await board.reply(worker, root.id, 'looking')
  const after = await board.thread(lead, root.id)

  expect([(wakes[0] as Wake & { readonly post: string }).post, before.statuses, during.statuses, after.statuses]).toEqual([root.id, [], [{ actor: `person+${worker}`, status: 'thinking', since: new Date(clock.now()).toISOString() }], []])
  expect(statusEventsOf(told)).toEqual([[`person+${worker}`, 'thinking'], [`person+${worker}`, null]])
})

test("a session's turn ending clears its status with no reply, and a post it takes in mid-turn shows as thinking once its model is sent it", async () => {
  const { board, served, wakes } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  served.intake(worker, (wakes[0] as Wake & { readonly post: string }).post, 'review the fix')
  served.answering(worker, [])
  served.turnEnded(worker)
  const ended = (await board.thread(lead, root.id)).statuses
  const reply = await board.reply(lead, root.id, 'and this too')
  served.intake(worker, (wakes[1] as Wake & { readonly post: string }).post, 'and this too')
  served.answering(worker, ['<cmod-message>and this too</cmod-message>'])
  const unsent = (await board.thread(lead, root.id)).statuses
  served.answering(worker, [])

  expect([ended, unsent, (await board.thread(lead, root.id)).statuses.map((status) => status.actor), reply.re]).toEqual([[], [], [`person+${worker}`], root.id])
})

test('a session that already replied after a post never shows as thinking about it again in that turn', async () => {
  const { board, served, wakes } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  await board.reply(worker, root.id, 'looking')
  served.intake(worker, (wakes[0] as Wake & { readonly post: string }).post, 'review the fix')
  served.answering(worker, [])

  expect((await board.thread(lead, root.id)).statuses).toEqual([])
})

test("a status stays while the session's turn keeps reporting and clears two minutes after it went silent", async () => {
  const told: BoardEvent[] = []
  const { board, served, wakes, clock } = await boardOn({ told: (event) => void told.push(event) })
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  served.intake(worker, (wakes[0] as Wake & { readonly post: string }).post, 'review the fix')
  served.answering(worker, [])
  await clock.advance(100_000)
  served.refreshed(worker)
  await clock.advance(100_000)
  const kept = (await board.thread(lead, root.id)).statuses.length
  await clock.advance(21_000)
  const gone = (await board.thread(lead, root.id)).statuses.length

  expect([kept, gone, statusEventsOf(told)]).toEqual([1, 0, [[`person+${worker}`, 'thinking'], [`person+${worker}`, null]]])
})

test("the thread list answers each thread's statuses, and three agents thinking in one thread all show", async () => {
  const { board, served, wakes } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  const other = await board.post(lead, 'work', { text: 'a quiet thread' })
  const first = (wakes[0] as Wake & { readonly post: string }).post
  for (const session of [worker, lead, 'third']) {
    served.intake(session, first, 'review the fix')
    served.answering(session, [])
  }
  const listed = (await board.threads(lead, { channel: 'work' })).threads

  expect(Object.fromEntries(listed.map(({ message, statuses }) => [message.id, statuses.map((status) => status.actor).sort()]))).toEqual({ [root.id]: [`person+${worker}`, `person+${lead}`, 'person+third'], [other.id]: [] })
})

test('an agent woken by posts in two threads shows as thinking only in the one it works in, and nowhere once it posts there', async () => {
  const told: BoardEvent[] = []
  const { board, served, wakes } = await boardOn({ told: (event) => void told.push(event) })
  const first = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  const second = await board.post(lead, 'work', { text: 'release it', labels: { wake: worker } })
  for (const [index, text] of ['review the fix', 'release it'].entries()) served.intake(worker, (wakes[index] as Wake & { readonly post: string }).post, text)
  const shown = async () => [(await board.thread(lead, first.id)).statuses.length, (await board.thread(lead, second.id)).statuses.length]
  served.answering(worker, [])
  const woken = await shown()
  await board.label(worker, second.id, { set: { stage: 'release' } })
  const labeled = await shown()
  await board.reply(worker, first.id, 'reviewed')
  const posted = await shown()
  await board.label(worker, first.id, { set: { stage: 'verify' } })
  const finished = await shown()
  await board.label(worker, second.id, { set: { stage: 'verify' } })
  const moved = await shown()
  await board.reply(worker, second.id, 'released')
  await board.thread(worker, first.id)

  expect({ woken, labeled, posted, finished, moved, read: await shown() }).toEqual({ woken: [1, 0], labeled: [0, 1], posted: [0, 0], finished: [0, 0], moved: [0, 1], read: [0, 0] })
  expect(statusEventsOf(told).map(([, status]) => status)).toEqual(['thinking', null, 'thinking', null, 'thinking', null])
})

test('a write by an agent whose turn ended shows it as thinking nowhere', async () => {
  const { board, served } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'review the fix' })
  served.refreshed(worker)
  served.turnEnded(worker)
  await board.label(worker, root.id, { set: { stage: 'release' } })

  expect((await board.thread(lead, root.id)).statuses).toEqual([])
})

test('typing tells every subscriber a person types in the thread and writes nothing', async () => {
  const told: BoardEvent[] = []
  const { board } = await boardOn({ told: (event) => void told.push(event) })
  const root = await board.post(lead, 'work', { text: 'review the fix' })
  const written = (await board.poll(you, { all: true })).events.length
  await board.typing(you, root.id)

  expect([told.filter((event) => event.type === 'user.typing').map((event) => event.payload), (await board.poll(you, { all: true })).events.length]).toEqual([[{ thread: root.id, actor: 'person' }], written])
})

test("a post in a thread labeled wake=<session> wakes that session, except its own posts", async () => {
  const { board, wakes } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  await board.reply(worker, root.id, 'looking')
  await board.reply(lead, root.id, 'thanks')
  await board.reply(you, root.id, 'ship it')

  expect(wakes.map((wake) => wake.session)).toEqual([worker, worker, worker])
  expect(JSON.parse((wakes[1] as Wake).text.replace(/^<board-event>|<\/board-event>$/g, ''))).toMatchObject({ type: 'message.posted', message: { text: 'thanks', re: root.id } })
})

test("a running session hears each post in a thread it follows, and an ended one is resumed by a thread it asked to follow, not by one it only posted in", async () => {
  let isWorkerRunning = true
  const { board, wakes } = await boardOn({ sessions: { runs: async (session) => session === worker && isWorkerRunning } })
  const root = await board.post(lead, 'work', { text: 'review the fix' })
  await board.reply(worker, root.id, 'version 1 is up')
  const posted = await board.post(lead, 'work', { text: 'another review' })
  await board.reply(worker, posted.id, 'looking')
  await board.inboxFollow(worker, root.id)
  await board.reply(lead, root.id, 'verdict: accepted')
  isWorkerRunning = false
  await board.reply(lead, root.id, 'one more note')
  await board.reply(lead, posted.id, 'a note in a thread the worker only posted in')
  await board.reply(lead, root.id, '@11111111 please ship it')

  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).message.text])).toEqual([
    [worker, 'verdict: accepted'],
    [worker, 'one more note'],
    [worker, `@[person+${worker}] please ship it`],
  ])
})

test('a mention in the thread of a completed task resumes the ended session it names, and other posts there wake no one', async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => false } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix the typing lag', for: worker })
  const claim = (await board.tasksClaim(worker, task.id)) as BoardClaim
  await board.tasksComplete(worker, task.id, { epoch: claim.epoch, token: claim.token }, 'shipped')
  wakes.length = 0

  await board.reply(lead, task.id, 'a note after the release')
  await board.reply(lead, task.id, '@11111111 typing in the web chat still fails')

  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).message.text])).toEqual([[worker, "@11111111 typing in the web chat still fails"]])
})

test("the person's reply under an agent's post wakes that agent with no tag, also once it ended and its thread is finished, and an agent's reply there wakes none", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => false } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix the typing lag', for: worker })
  const claim = (await board.tasksClaim(worker, task.id)) as BoardClaim
  const reported = await board.reply(worker, task.id, 'typing is fast now')
  await board.tasksComplete(worker, task.id, { epoch: claim.epoch, token: claim.token }, 'shipped')
  wakes.length = 0

  await board.reply(lead, reported.id, 'thanks')
  await board.reply(you, reported.id, 'which version has it?')

  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).message.text])).toEqual([[worker, 'which version has it?']])
})

test("an untagged reply of the person in a finished thread wakes the agent its task is for, or else the thread's writer, also once it ended", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => false } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix the typing lag', for: worker })
  const claim = (await board.tasksClaim(worker, task.id)) as BoardClaim
  await board.tasksComplete(worker, task.id, { epoch: claim.epoch, token: claim.token }, 'shipped')
  const { task: unassigned } = await board.tasksCreate(lead, 'work', { text: 'fix the scroll' })
  const taken = (await board.tasksClaim(you, unassigned.id)) as BoardClaim
  await board.tasksComplete(you, unassigned.id, { epoch: taken.epoch, token: taken.token }, 'shipped')
  const plain = await board.post(worker, 'work', { text: 'my notes on the lag' })
  wakes.length = 0

  await board.reply(you, task.id, 'QUOTE ME.')
  await board.reply(you, unassigned.id, 'get them going')
  await board.reply(you, plain.id, 'why?')

  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).message.text])).toEqual([
    [worker, 'QUOTE ME.'],
    [lead, 'get them going'],
    [worker, 'why?'],
  ])
})

test("the person's answer on a task blocked on them reaches the task's ended assignee, which finds the task ready", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => false } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'ship the release', for: worker })
  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  wakes.length = 0

  await board.reply(you, task.id, 'publish under @cmodjs')

  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).type])).toEqual([[lead, 'message.posted'], [worker, 'task.unblocked']])
  expect((await board.inboxItems(worker, {})).items).toMatchObject([{ thread: task.id, reasons: ['task', 'thread'], unreadTask: 'ready' }])
})

test("an untagged reply of an agent that answers a running agent's post wakes it only when it follows the thread, and still lands in its inbox", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => true } })
  const root = await board.post(you, 'work', { text: 'what slows the suite?' })
  const asked = await board.reply(lead, root.id, `@${worker.slice(0, 8)} can you measure it?`)
  wakes.length = 0

  await board.reply(worker, root.id, 'thanks, noted')
  const heard = wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).message.text])
  await board.inboxFollow(lead, root.id)
  await board.reply(worker, root.id, 'it is the cli suite')

  expect(heard).toEqual([])
  expect((await board.inboxItems(lead, {})).items).toMatchObject([{ thread: root.id, reasons: expect.arrayContaining(['answer']) }])
  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).message.text])).toEqual([[lead, 'it is the cli suite']])
  expect(asked.id).toBeDefined()
})

test("a new thread in a channel an ended session follows resumes it, and a new thread in another channel does not", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => false } })
  await board.inboxFollow(worker, { channel: 'work' })

  await board.post(lead, 'other', { text: 'a thread elsewhere' })
  await board.post(lead, 'work', { text: 'a new thread in work' })

  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).message.text])).toEqual([[worker, 'a new thread in work']])
})

test("a post in a thread whose task finished wakes no one, the session its wake label names included", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => true } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123', labels: { wake: worker } })
  await board.reply(worker, task.id, 'on it')
  const claim = (await board.tasksClaim(worker, task.id)) as BoardClaim
  await board.tasksComplete(worker, task.id, { epoch: claim.epoch, token: claim.token }, 'fixed')
  wakes.length = 0

  await board.reply(lead, task.id, 'thanks')

  expect(wakes).toEqual([])
})

test("a Board wake names no sender, so its delivery waits on no session of the poster", async () => {
  const { board, wakes } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  await board.reply(lead, root.id, 'thanks')

  expect(wakes.map((wake) => Object.keys(wake).sort())).toEqual([['key', 'post', 'session', 'text'], ['key', 'post', 'session', 'text']])
})

test("a post by an agent's branch wakes no session of that agent, as a post by the agent itself wakes none", async () => {
  const branch = 'c3c3c3c3-0000-4000-8000-000000000000'
  const { board, wakes } = await boardOn({ sessions: { agentOf: (session) => (session === worker || session === branch ? 'ag_workerworker' : session) } })
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  await board.reply(branch, root.id, 'looked at it in a branch')
  await board.reply(lead, root.id, 'thanks')

  expect(wakes.map((wake) => wake.session)).toEqual([worker, worker])
})

test("a post by an agent's branch that mentions or follows no wake label wakes no session of that agent either", async () => {
  const branch = 'c3c3c3c3-0000-4000-8000-000000000000'
  const { board, wakes } = await boardOn({ sessions: { runs: async () => true, agentOf: (session) => (session === worker || session === branch ? 'ag_workerworker' : session) } })
  const root = await board.post(worker, 'work', 'review the fix')
  await board.inboxFollow(worker, root.id)
  await board.reply(branch, root.id, `@[person+${worker}] looked at it in a branch`)
  await board.reply(lead, root.id, 'thanks')

  expect(wakes.map((wake) => wake.session)).toEqual([worker])
})

test("a post by an agent's branch is authored by the agent's instance, as every write of the branch is", async () => {
  const branch = 'c3c3c3c3-0000-4000-8000-000000000000'
  const { board } = await boardOn({ sessions: { agentOf: (session) => (session === worker || session === branch ? 'ag_workerworker' : session), actingAs: (session) => (session === branch ? worker : session) } })
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  const reply = await board.reply(branch, root.id, 'looked at it in a branch')

  expect([reply.author.handle, reply.author.name]).toEqual([worker.slice(0, 8), 'Fix the login bug'])
})

test("a Board read asks for an author's title once a half minute, however many times it reads and however many messages the author wrote", async () => {
  const asked: string[] = []
  const { board, clock } = await boardOn({ sessions: { titleOf: (session) => (asked.push(session), session === worker ? 'Fix the login bug' : undefined) } })
  const root = await board.post(worker, 'work', 'review the fix')
  await board.reply(worker, root.id, 'one')
  await board.reply(worker, root.id, 'two')
  asked.length = 0

  for (let read = 0; read < 5; read += 1) await board.thread(you, root.id)
  const withinHalfMinute = asked.filter((session) => session === worker).length
  await clock.advance(31_000)
  await board.thread(you, root.id)

  expect([withinHalfMinute, asked.filter((session) => session === worker).length]).toEqual([0, 1])
})

test("a thread one device writes reads, takes replies, and lists on the other once the devices replicate, with the same replies on both", async () => {
  const { mac, devbox, sync } = await linkedDevices()
  const there = await devbox.board.post(worker, 'dev', 'the devbox build is red')
  const here = await mac.board.post(lead, 'dev', 'the mac build is green')

  sync()
  await mac.board.reply(lead, there.id, 'looking')
  await mac.board.label(you, there.id, { set: { status: 'triaged' } })
  sync()

  expect(await repliesOf(devbox.board, there.id)).toEqual(['looking'])
  expect((await devbox.board.thread(you, there.id)).message.labels).toMatchObject({ status: 'triaged' })
  expect((await mac.board.threads(you, { channel: 'dev' })).threads.map((each) => each.message.id).toSorted()).toEqual([there.id, here.id].toSorted())
})

test('replies two devices write to one thread while apart reach both, in the same order on each', async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  const root = await mac.board.post(lead, 'dev', 'checkout times out')
  sync()

  await devbox.board.reply(worker, root.id, 'devbox first')
  await clock.advance(1000)
  await mac.board.reply(lead, root.id, 'mac second')
  sync()

  expect(await repliesOf(mac.board, root.id)).toEqual(['devbox first', 'mac second'])
  expect(await repliesOf(devbox.board, root.id)).toEqual(['devbox first', 'mac second'])
  expect(new Set((await mac.board.thread(you, root.id)).replies.map((reply) => reply.id)).size).toBe(2)
})

test("an entry that arrives late from another device is folded into its thread, and the Board is not read whole again", async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  const root = await mac.board.post(lead, 'dev', '@[person] checkout times out, do I retry it? #question')
  await mac.board.reply(you, root.id, 'retry it once')
  sync()

  await devbox.board.reply(worker, root.id, 'devbox first')
  await devbox.board.label(worker, root.id, { set: { status: 'open' } })
  await clock.advance(1000)
  await mac.board.reply(lead, root.id, 'mac second')
  await mac.board.label(lead, root.id, { set: { status: 'fixed' } })
  const read = spyOn(mac.database, 'allDocs')
  sync()

  expect(await repliesOf(mac.board, root.id)).toEqual(['retry it once', 'devbox first', 'mac second'])
  expect((await mac.board.thread(you, root.id)).message.labels).toMatchObject({ status: 'fixed' })
  expect(read.mock.calls.flatMap(([asked]) => ('prefix' in asked && asked.prefix === 'e/' ? [asked] : []))).toEqual([])
})

test("two devices that claim one task while apart agree on one claim, and the other claim's proof is refused", async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  const { task } = await mac.board.tasksCreate(lead, 'work', 'migrate the schema')
  sync()

  const first = await devbox.board.tasksClaim(worker, task.id)
  await clock.advance(1000)
  const second = await mac.board.tasksClaim(lead, task.id)
  if (first === null || second === null) throw new Error('a device claimed nothing')
  sync()
  await devbox.board.tasksComplete(worker, task.id, { epoch: first.epoch, token: first.token }, 'migrated')
  sync()

  await expect(mac.board.tasksComplete(lead, task.id, { epoch: second.epoch, token: second.token }, 'also migrated')).rejects.toThrow()
  expect((await mac.board.thread(you, task.id)).message.task).toMatchObject({ state: 'completed', result: 'migrated' })
})

test('a post that wakes a session wakes it from the device that wrote it, and the other device tells its listeners with no wake', async () => {
  const { mac, devbox, sync, told } = await linkedDevices()

  const thread = await mac.board.post(lead, 'dev', { text: 'take the login bug', labels: { wake: worker } })
  sync()
  await devbox.board.threads(you, { channel: 'dev' })

  expect(mac.wakes.map((wake) => wake.session)).toEqual([worker])
  expect(devbox.wakes).toEqual([])
  expect(told.devbox.filter((event) => event.type === 'message.posted').map((event) => event.message?.id)).toEqual([thread.id])
})

test("a person's inbox on one device lists the mentions written on the other, newest first", async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  await mac.board.post(worker, 'dev', 'first @person')
  await clock.advance(60_000)
  await devbox.board.post(worker, 'dev', 'second @person')
  sync()

  const inbox = await mac.board.inboxItems(you, {})

  expect(inbox.items.map((item) => (item['last'] as BoardMessage).text)).toEqual(['second @person', 'first @person'])
})

test("a read mark made on one device stays read on the other, after either device writes more to the thread that mentions no one", async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  const root = await mac.board.post(lead, 'dev', `look @[person+${worker}]`)
  sync()

  await devbox.board.inboxMark(worker, root.id)
  await clock.advance(1000)
  await mac.board.label(you, root.id, { set: { status: 'triaged' } })
  sync()

  expect((await mac.board.inboxItems(worker, { unread: true })).items).toEqual([])
  expect((await devbox.board.inboxItems(worker, { unread: true })).items).toEqual([])
})

test('a file one device stores reaches the other with the reply that carries it', async () => {
  let mac: Awaited<ReturnType<typeof boardOn>> | undefined
  const linked = await linkedDevices({}, {}, { devbox: { fetchFull: async (_key, id) => Buffer.from((await (mac as Awaited<ReturnType<typeof boardOn>>).board.download(you, id)).data, 'base64') } })
  mac = linked.mac
  const { devbox, sync } = linked
  const there = await devbox.board.post(worker, 'dev', 'the devbox build is red')
  sync()
  const log = await mac.board.upload(lead, { data: Buffer.from('red on step 3').toString('base64'), name: 'build.log' })

  await mac.board.reply(lead, there.id, { text: 'here is my log', attachments: [log.id] })
  sync()

  expect((await devbox.board.thread(you, there.id)).replies[0]?.attachments).toEqual([log])
  expect(Buffer.from((await devbox.board.download(worker, log.id)).data, 'base64').toString()).toBe('red on step 3')
})

test("a device's schedule sends only from that device, and the other device lists it", async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  const root = await mac.board.post(lead, 'work', 'loop')
  await mac.board.schedule(you, { re: root.id }, { text: 'tick', every: '30m' })
  sync()

  await clock.advance(30 * 60_000)
  sync()

  expect(await repliesOf(devbox.board, root.id)).toEqual(['tick'])
  expect((await devbox.board.schedules(you)).map((each) => each.sent)).toEqual([1])
})

test("a root post that lands from another device tells label.changed here, with its channel and its author", async () => {
  const { devbox, sync, told } = await linkedDevices()

  const there = await devbox.board.post(worker, 'ops', 'Deploy stuck\nsince noon')
  sync()
  await devbox.board.threads(you, {})

  expect(told.mac.filter((event) => event.type === 'label.changed').map((event) => event.payload)).toEqual([
    { kind: 'thread', id: there.id, label: 'Deploy stuck' },
    { kind: 'channel', id: 'ops', label: 'ops' },
    { kind: 'agent', id: worker, label: 'Fix the login bug' },
  ])
})

test('a Board kept in files by an older cmod is read into its database once, with every thread, inbox item, and schedule', async () => {
  const first = await boardOn()
  const root = await first.board.post(worker, 'dev', 'checkout times out @person')
  await first.board.reply(lead, root.id, 'on it')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-files-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', `${root.id}.jsonl`), linesOf(first.database))

  const { board, database } = await boardOn({ store })
  const again = await boardOn({ store })

  expect(await repliesOf(board, root.id)).toEqual(['on it'])
  expect(database.changes().filter(({ document }) => document.id.startsWith('e/')).length).toBe(2)
  expect(await repliesOf(again.board, root.id)).toEqual(['on it'])
})

test('cmod board takes the start of a session id in a wake label, also of a session cmod serve has not read yet, as cmod sessions does, and labels the thread with the whole id', async () => {
  const home = await temporaryHome()
  const id = '7e57ab1e-0000-4000-8000-000000000003'
  const serving = startCmodWith(home, { PATH: `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin` }, 'serve')
  await serving.firstLine()
  await cmod(home, 'sessions', 'list', '--every-project')
  await writeFiles(home, { [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/${id}.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'u1', timestamp: '2026-12-09T10:00:00.000Z', cwd: home, origin: { kind: 'human' }, message: { role: 'user', content: 'Review the fix' } })}\n` })

  const posted = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: lead }, 'board', 'post', 'work', 'review the fix', '--label', `wake=${id.slice(0, 8)}`, '--json')
  serving.child.kill()
  await serving.child.exited

  expect([posted.stderr, posted.exitCode]).toEqual(['', 0])
  expect((JSON.parse(posted.stdout) as BoardMessage).labels).toEqual({ wake: id })
})

test("a claim another session of the same agent made is released, completed, and blocked from any session, since the Board records the claim for the agent and not for a session", async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (session: string) => (...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: session }, 'board', 'tasks', ...args, '--json')
  const [first, second] = [as(lead), as(worker)]
  const made = JSON.parse((await first('create', 'work', 'fix the build')).stdout) as { task: BoardMessage }
  const id = made.task.id

  await first('claim', id)
  const released = await second('release', id)
  await first('claim', id)
  const completed = await second('complete', id, 'fixed')
  const again = JSON.parse((await first('create', 'work', 'fix the docs')).stdout) as { task: BoardMessage }
  await first('claim', again.task.id)
  const blocked = await second('block', again.task.id, 'waits on the person', '--kind', 'jordan')
  serving.child.kill()
  await serving.child.exited

  expect([released.stderr, completed.stderr, blocked.stderr]).toEqual(['', '', ''])
  expect([released.exitCode, completed.exitCode, blocked.exitCode]).toEqual([0, 0, 0])
})

test('the holder of a live claim claims its task again, with a new proof, though the task was assigned to someone else', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'fix the build')
  const first = (await board.tasksClaim(worker, task.id)) as BoardClaim
  await board.tasksAssign(lead, task.id, lead)

  const again = (await board.tasksClaim(worker, task.id)) as BoardClaim
  const other = board.tasksClaim(lead, task.id)

  expect(again.token).not.toBe(first.token)
  await expect(other).rejects.toMatchObject({ data: { code: 'task_claimed' } })
})

test('a claimed task is fenced: once its lease lapses, the old claim completes nothing and another session claims it', async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123', labels: { step: 'fix' } })
  const held = (await board.tasksClaim(worker, task.id, { lease: 60 })) as BoardClaim

  await clock.advance(61_000)

  await expect(board.tasksComplete(worker, task.id, { epoch: held.epoch, token: held.token }, 'done')).rejects.toThrow(`this claim on #${task.id} is over`)
  expect(await board.tasksClaim(lead, { channel: 'work', label: { step: 'fix' } })).toMatchObject({ task: { id: task.id }, epoch: held.epoch + 1 })
})

test('tasks list --state claimed answers the live claims from the log, so a claim shows once taken and no longer once released, completed, blocked, canceled, lapsed, or reopened by another, also after a restart', async () => {
  const clock = fakeClock()
  const first = await boardOn({ clock })
  const { board } = first
  const claimedIds = async (on: Board = board) => (await on.tasksList(you, { state: 'claimed', limit: 500 })).tasks.map((each) => each.id).toSorted()
  const made = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map((text) => board.tasksCreate(lead, 'work', text)))
  const ids = made.map(({ task }) => task.id)
  const claims = [] as BoardClaim[]
  for (const id of ids) claims.push((await board.tasksClaim(worker, id, { lease: 60 })) as BoardClaim)
  const proof = (index: number) => ({ epoch: (claims[index] as BoardClaim).epoch, token: (claims[index] as BoardClaim).token })
  const taken = await claimedIds()

  await board.tasksRelease(worker, ids[0] as string, proof(0))
  await board.tasksComplete(worker, ids[1] as string, proof(1), 'done')
  await board.tasksBlock(worker, ids[2] as string, 'waits on the person', { kind: 'jordan', proof: proof(2) })
  await board.tasksCancel(lead, ids[3] as string, 'not needed')
  const afterEnds = await claimedIds()
  await clock.advance(30_000)
  await board.tasksRenew(worker, ids[4] as string, proof(4), 60)
  await clock.advance(40_000)
  const afterLapse = await claimedIds()
  const restarted = await boardOn({ store: first.store, clock })
  const afterRestart = await claimedIds(restarted.board)

  expect(taken).toEqual(ids.toSorted())
  expect(afterEnds).toEqual(ids.slice(4).toSorted())
  expect(afterLapse).toEqual(ids.slice(4, 5))
  expect(afterRestart).toEqual(ids.slice(4, 5))
})

test("a claim renews itself while its holder's session works, and lapses once it stops working, as a Kubernetes Lease holder renews while alive", async () => {
  const clock = fakeClock()
  let isWorking = true
  const { board } = await boardOn({ clock, sessions: { works: async (session: string) => session === worker && isWorking } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123' })
  const made = (await board.tasksCreate(worker, 'work', { text: 'migrate the schema', claim: true, lease: 30 })) as unknown as { readonly task: { readonly id: string } }
  await board.tasksClaim(worker, task.id, { lease: 30 })

  await clock.advance(200_000)
  const whileWorking = await Promise.all([task.id, made.task.id].map((id) => board.tasksClaim(lead, id).catch((error: { readonly data?: { readonly code?: string } }) => error.data?.code)))
  isWorking = false
  await clock.advance(31_000)

  expect(whileWorking).toEqual(['task_claimed', 'task_claimed'])
  expect(await board.tasksClaim(lead, task.id)).toMatchObject({ task: { id: task.id } })
  expect(await board.tasksClaim(lead, made.task.id)).toMatchObject({ task: { id: made.task.id } })
})

async function claimedOnAnotherComputer() {
  const mac = await boardOn()
  const done = await mac.board.tasksCreate(lead, 'work', { text: 'fix CVE-123', for: worker })
  const open = await mac.board.tasksCreate(lead, 'work', { text: 'migrate the schema', for: worker })
  const claim = (await mac.board.tasksClaim(worker, done.task.id, { lease: 30 })) as BoardClaim
  await mac.board.tasksClaim(worker, open.task.id, { lease: 30 })
  const halfway = new Set(mac.database.changes().map(({ document }) => document.id))
  await mac.board.tasksComplete(worker, done.task.id, { epoch: claim.epoch, token: claim.token }, 'shipped')
  const reached = [mac.database]
  const sources = async () => reached.map((database) => ({ info: async () => database.info(), changes: async (options: { since: number; prefix: string }) => database.changes(options) }))
  const join = (store?: string) => boardOn({ clock: fakeClock(Date.parse('2026-12-12T09:00:00Z')), device: devboxDevice, sources, ...(store === undefined ? {} : { store }) })
  const pull = async (into: Awaited<ReturnType<typeof join>>, only?: (id: string) => boolean) => {
    replicate(mac.database, into.database, only)
    await settled()
    await into.clock.advance(10 * 60_000)
  }
  const written = (on: Awaited<ReturnType<typeof join>>) =>
    on.database
      .changes({ prefix: 'e/' })
      .filter(({ document }) => deviceOfKey(document.id) === deviceKeyOf(devboxDevice))
      .map(({ document }) => document.body as { type: string; payload: { id: string } })
      .map(({ type, payload }) => [type, payload.id])
  const freedOnce = [['task.expired', open.task.id], ['task.ready', open.task.id]]
  return { mac, halfway, reached, join, pull, written, freedOnce }
}

test("a computer that joins writes nothing and wakes nobody for another computer's lapsed claim until its copy of the Board holds what that computer holds, and then frees the claim still open once", async () => {
  const { halfway, join, pull, written, freedOnce } = await claimedOnAnotherComputer()
  const joined = await join()

  await pull(joined, (id) => halfway.has(id))
  const beforeWhole = [written(joined), joined.wakes.length]
  await pull(joined)

  expect(beforeWhole).toEqual([[], 0])
  expect(written(joined)).toEqual(freedOnce)
})

test('a computer that starts with a half-pulled Board on its disk writes nothing and wakes nobody until the pull is whole', async () => {
  const { mac, halfway, join: joinOn, pull, written, freedOnce } = await claimedOnAnotherComputer()
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-'))
  folders.push(store)
  const onDisk = openStore(join(store, 'cmod.sqlite'))
  replicate(mac.database, onDisk.create({ name: boardDatabase, isReplicated: true }), (id) => halfway.has(id))
  onDisk.close()

  const started = await joinOn(store)
  await started.clock.advance(10 * 60_000)
  const beforeWhole = [written(started), started.wakes.length]
  await pull(started)

  expect(beforeWhole).toEqual([[], 0])
  expect(written(started)).toEqual(freedOnce)
})

test("a computer that reaches no other computer frees no other computer's claim", async () => {
  const { reached, join, pull, written } = await claimedOnAnotherComputer()
  const joined = await join()
  reached.length = 0

  await pull(joined)

  expect(written(joined)).toEqual([])
})

test('a computer with no other computer to pull from still frees its own lapsed claim after a restart', async () => {
  const sources = async () => []
  const { board, store } = await boardOn({ sources })
  const task = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123', for: worker })
  await board.tasksClaim(worker, task.task.id, { lease: 30 })
  const clock = fakeClock(Date.parse('2026-12-12T09:00:00Z'))
  const restarted = await boardOn({ clock, store, sources })

  await clock.advance(10 * 60_000)

  expect(restarted.database.changes({ prefix: 'e/' }).map(({ document }) => (document.body as { type: string }).type).slice(-2)).toEqual(['task.expired', 'task.ready'])
})

test('the claim of a session that is open and stopped working lapses, and its assignee hears that the task is ready', async () => {
  const clock = fakeClock()
  const { board, wakes } = await boardOn({ clock, sessions: { runs: async () => true, works: async () => false } })
  const assigned = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123', for: worker })
  const unassigned = await board.tasksCreate(lead, 'work', { text: 'migrate the schema' })
  const claimed = [assigned.task.id, unassigned.task.id]
  for (const id of claimed) await board.tasksClaim(worker, id, { lease: 30 })
  wakes.length = 0

  await clock.advance(31_000)

  expect((await board.inboxItems(worker, {})).items.map(({ thread, unreadTask }) => [thread, unreadTask]).sort()).toEqual(claimed.map((id) => [id, 'ready']).sort())
  expect(wakes.filter((wake) => wake.session === worker).map((wake) => JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).type)).toEqual(['task.ready', 'task.ready'])
})

test('a blocked task tells nobody when the lease it was claimed with runs out', async () => {
  const clock = fakeClock()
  const { board, wakes } = await boardOn({ clock, sessions: { runs: async () => true, works: async () => false } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123', for: worker })
  const claim = (await board.tasksClaim(worker, task.id, { lease: 30 })) as BoardClaim
  await board.tasksBlock(worker, task.id, 'which npm scope to publish under', { kind: 'jordan', proof: { epoch: claim.epoch, token: claim.token } })
  wakes.length = 0

  await clock.advance(31_000)

  expect(wakes).toEqual([])
})

test("a session claims again a task its own agent holds, and the claim of the agent's earlier session is fenced out, as a Kubernetes Lease holder's identity takes its lease over", async () => {
  const copy = forked
  const { board } = await boardOn({ sessions: asAgent })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123' })
  const held = (await board.tasksClaim(worker, task.id)) as BoardClaim

  const taken = (await board.tasksClaim(copy, task.id)) as BoardClaim

  expect(taken.epoch).toBe(held.epoch + 1)
  await expect(board.tasksClaim(lead, task.id)).rejects.toThrow(`#${task.id} is claimed by`)
  await expect(board.tasksComplete(worker, task.id, { epoch: held.epoch, token: held.token }, 'done')).rejects.toThrow()
  expect(await board.tasksComplete(copy, task.id, { epoch: taken.epoch, token: taken.token }, 'done')).toMatchObject({ id: task.id })
})

test("tasksReopen puts a completed, failed, or canceled task back to ready and unclaimed, posts its reason in the thread, and lists it again", async () => {
  const { board } = await boardOn()
  const done = (await board.tasksCreate(lead, 'work', 'fix it')).task
  const doneClaim = (await board.tasksClaim(worker, done.id)) as BoardClaim
  await board.tasksComplete(worker, done.id, { epoch: doneClaim.epoch, token: doneClaim.token }, 'fixed')
  const canceled = (await board.tasksCreate(lead, 'work', 'drop it')).task
  await board.tasksCancel(lead, canceled.id, 'not needed')
  const idle = (await board.tasksCreate(lead, 'work', 'still open')).task

  const reopened = await board.tasksReopen(lead, done.id, 'the released work is not done')
  await board.tasksReopen(lead, canceled.id, 'needed after all')

  expect(reopened).toMatchObject({ id: done.id, task: { state: 'ready', claim: null } })
  expect((await board.tasksList(lead, { channel: 'work' })).tasks.map((each) => each.id).toSorted()).toEqual([canceled.id, done.id, idle.id].toSorted())
  expect((await board.thread(lead, done.id)).replies.map((reply) => reply.text)).toEqual(['Reopened: the released work is not done'])
  await expect(board.tasksReopen(lead, idle.id, 'why')).rejects.toThrow(`#${idle.id} is ready`)
  expect(await board.tasksClaim(worker, done.id)).toMatchObject({ epoch: doneClaim.epoch + 1 })
})

test('tasksRelease ends a claim at once, so another session claims the task', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'fix it')
  const held = (await board.tasksClaim(worker, task.id)) as BoardClaim

  await (board as unknown as { tasksRelease: (as: string, id: string, proof: { epoch: number; token: string }) => Promise<unknown> }).tasksRelease(worker, task.id, { epoch: held.epoch, token: held.token })

  expect(await board.tasksClaim(lead, task.id)).toMatchObject({ task: { id: task.id }, epoch: held.epoch + 1 })
})

test("a refused claim names the session that holds the task, by its title and id", async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'fix it')
  await board.tasksClaim(worker, task.id)

  const refusal = await board.tasksClaim(lead, task.id).then(() => '', (error: unknown) => (error as Error).message)

  expect(refusal).toContain(`claimed by Fix the login bug (${worker})`)
})

test('completing a task makes the task that needs it ready', async () => {
  const { board } = await boardOn()
  const { task: fix } = await board.tasksCreate(lead, 'work', 'fix it')
  const { task: review } = await board.tasksCreate(lead, 'work', { text: 'review it', needs: [fix.id] })
  const claim = (await board.tasksClaim(worker, fix.id)) as BoardClaim

  await board.tasksComplete(worker, fix.id, { epoch: claim.epoch, token: claim.token }, 'fixed in a1b2c3')

  expect((await board.thread(you, review.id)).message.task).toMatchObject({ state: 'ready' })
  expect(await board.tasksClaim(worker, { channel: 'work' })).toMatchObject({ task: { id: review.id } })
})

const blockersOf = (message: BoardMessage) => (message.task as { readonly blockedBy: readonly { readonly kind: string }[] }).blockedBy
const stateOf = (message: BoardMessage) => message.task?.['state']

test('a task blocked by a thread is ready once that task is canceled, and its event says why', async () => {
  const { board } = await boardOn()
  const { task: fix } = await board.tasksCreate(lead, 'work', 'fix it')
  const { task: review } = await board.tasksCreate(lead, 'work', { text: 'review it', for: worker })
  const blocked = await board.tasksBlockedBy(lead, review.id, { by: fix.id })

  await board.tasksCancel(lead, fix.id, 'the old page is gone')

  expect(blocked.task).toMatchObject({ state: 'waiting', blockedBy: [{ kind: 'thread', thread: fix.id, by: `person+${lead}` }] })
  expect((await board.thread(you, review.id)).message.task).toMatchObject({ state: 'ready', blockedBy: [] })
  const { events } = await board.poll(you, { last: 100 })
  expect(events.find((event) => event.type === 'task.ready')?.payload).toMatchObject({ because: `#${fix.id} was canceled: the old page is gone` })
})

test('a task blocked by the person and by an agent is ready once both have posted in its thread', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.tasksBlockedBy(lead, task.id, { by: ['person', worker] })

  await board.reply(lead, task.id, 'one more note')
  const both = await board.thread(you, task.id)
  await board.reply(worker, task.id, 'the numbers are in')
  const one = await board.thread(you, task.id)
  await board.reply(you, task.id, 'ship it')
  const none = await board.thread(you, task.id)

  expect(blockersOf(both.message).map((each) => each.kind)).toEqual(['person', 'agent'])
  expect([blockersOf(one.message).map((each) => each.kind), stateOf(one.message)]).toEqual([['person'], 'waiting'])
  expect([blockersOf(none.message), stateOf(none.message)]).toEqual([[], 'ready'])
})

test("a task blocked by an agent's name, in any case, is ready once that agent posts in its thread, and wakes its assignee", async () => {
  const { board, wakes } = await boardOn()
  await board.post(lead, 'work', 'hello')
  const { task } = await board.tasksCreate(worker, 'work', { text: 'wait for the review', for: worker })
  await board.tasksBlockedBy(worker, task.id, { by: 'LEAD' })

  const waiting = await board.thread(you, task.id)
  await board.reply(lead, task.id, 'it holds')
  const ready = await board.thread(you, task.id)

  expect([blockersOf(waiting.message).map((each) => each.kind), stateOf(waiting.message)]).toEqual([['agent'], 'waiting'])
  expect([blockersOf(ready.message), stateOf(ready.message)]).toEqual([[], 'ready'])
  expect(wakes.some((wake) => wake.session === worker)).toBe(true)
})

test('a block by a name no agent on the Board has is refused, and changes nothing, and an agent id is taken before its first post', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(worker, 'work', 'wait for the review')

  const refused = await messageOf(board.tasksBlockedBy(worker, task.id, { by: 'nobody' }))
  const taken = await board.tasksBlockedBy(worker, task.id, { by: 'person+ag_aqvskuv4gw6s' })

  expect(refused).toBe('nobody: no agent of that id, short id, or name has posted on the Board. Name its id, such as person+ag_...')
  expect(blockersOf(taken)).toEqual([expect.objectContaining({ kind: 'agent', agent: 'person+ag_aqvskuv4gw6s' })])
})

test('a name that a program posted under and an agent is called goes to the agent, and a program stays reachable by its own name once no agent has it', async () => {
  const { board } = await boardOn({ sessions: { titleOf: (session) => (session === lead ? 'cmod' : undefined) } })
  await board.post('cmod', 'work', 'a message is late')
  await board.post(lead, 'work', 'hello')

  const { task } = await board.tasksCreate(worker, 'work', { text: 'check the release', for: 'cmod' })
  const listed = await board.tasksList(you, { for: 'cmod' })
  const alone = await boardOn()
  await alone.board.post('cmod', 'work', 'a message is late')
  const program = await alone.board.tasksCreate(worker, 'work', { text: 'read the alert', for: 'cmod' })

  expect([task.task?.['for'], listed.tasks.map((each) => each.id), program.task.task?.['for']]).toEqual([`person+${lead}`, [task.id], 'person+cmod'])
})

test('a block by a name two agents have is refused with the id of each', async () => {
  const { board } = await boardOn({ sessions: { titleOf: () => 'Reviewer' } })
  await board.post(lead, 'work', 'one')
  await board.post(worker, 'work', 'two')
  const { task } = await board.tasksCreate(lead, 'work', 'wait for the review')

  const refused = await messageOf(board.tasksBlockedBy(lead, task.id, { by: 'reviewer' }))

  expect(refused).toBe(`reviewer: 2 agents have that name. Name one by its id: person+${lead}, person+${worker}`)
})

test("reading by an agent's name lists that agent's posts", async () => {
  const { board } = await boardOn()
  const mine = await board.post(lead, 'work', 'from the lead')
  await board.post(worker, 'work', 'from the worker')

  const found = await board.threads(you, { by: 'lead' })

  expect(found.threads.map((each) => each.message.id)).toEqual([mine.id])
})

test('a task blocked by a reply is ready once someone answers that reply, and not at another post', async () => {
  const { board } = await boardOn()
  const talk = await board.post(lead, 'work', 'the design')
  const question = await board.reply(lead, talk.id, `@[person+${worker}] which port?`)
  const { task } = await board.tasksCreate(lead, 'work', 'open the port')
  await board.tasksBlockedBy(lead, task.id, { by: question.id })

  await board.reply(you, talk.id, 'looks good')
  const before = await board.thread(you, task.id)
  await board.reply(worker, talk.id, '8443')
  const after = await board.thread(you, task.id)

  expect([stateOf(before.message), stateOf(after.message)]).toEqual(['waiting', 'ready'])
})

test("a task blocked by a reply wakes its assignee once an agent answers that reply, with the task ready and no wake for the answer itself", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => false } })
  const talk = await board.post(you, 'work', 'the design')
  const question = await board.reply(lead, talk.id, `@[person+${worker}] which port?`)
  const { task } = await board.tasksCreate(lead, 'work', { text: 'open the port', for: lead })
  await board.tasksBlockedBy(lead, task.id, { by: question.id })
  wakes.length = 0

  await board.reply(worker, talk.id, '8443')

  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).type])).toEqual([[lead, 'task.ready']])
})

test('a task blocked by a check runs it every 10 minutes in its folder, and is ready once it exits 0', async () => {
  const ran: string[] = []
  const exits = [1, 1, 0]
  const { board, clock } = await boardOn({ run: async (command, folder) => (ran.push(`${folder} ${command}`), { exit: exits.shift() ?? 0, output: '' }) })
  const { task } = await board.tasksCreate(lead, 'work', 'use the new release')
  await board.tasksBlockedBy(lead, task.id, { by: { check: 'npm view pkg@2', folder: '/srv/app' } })

  await clock.advance(0)
  const first = await board.thread(you, task.id)
  await clock.advance(600_000)
  await clock.advance(600_000)
  await clock.advance(600_000)

  expect(blockersOf(first.message)).toMatchObject([{ kind: 'check', command: 'npm view pkg@2', exit: 1 }])
  expect(stateOf((await board.thread(you, task.id)).message)).toBe('ready')
  expect(ran).toEqual(['/srv/app npm view pkg@2', '/srv/app npm view pkg@2', '/srv/app npm view pkg@2'])
})

test('a claim that ran out stops no block, and a live claim another agent holds refuses the old one', async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const claimed = async (text: string) => {
    const { task } = await board.tasksCreate(lead, 'work', text)
    return { task, proof: (await board.tasksClaim(worker, task.id, { lease: 60 })) as BoardClaim }
  }
  const [waits, held, retaken] = [await claimed('waits on the design'), await claimed('waits on the person'), await claimed('taken over')]
  await clock.advance(61_000)
  await board.tasksClaim(lead, retaken.task.id)

  await board.tasksBlockedBy(worker, waits.task.id, { by: 'person', proof: waits.proof })
  await board.tasksBlock(worker, held.task.id, 'which port', { proof: held.proof })

  expect([stateOf((await board.thread(you, waits.task.id)).message), stateOf((await board.thread(you, held.task.id)).message)]).toEqual(['waiting', 'blocked'])
  await expect(board.tasksBlockedBy(worker, retaken.task.id, { by: 'person', proof: retaken.proof })).rejects.toThrow(`this claim on #${retaken.task.id} is over`)
  await expect(board.tasksBlock(worker, retaken.task.id, 'which port', { proof: retaken.proof })).rejects.toThrow(`this claim on #${retaken.task.id} is over`)
})

test('an agent that blocks an unassigned task is its assignee, and its inbox holds the task as ready once the blocker ends', async () => {
  const { board } = await boardOn()
  const { task: design } = await board.tasksCreate(lead, 'work', 'the design')
  const { task: build } = await board.tasksCreate(lead, 'work', 'the build')
  const { task: port } = await board.tasksCreate(lead, 'work', 'the port')

  await board.tasksBlockedBy(worker, build.id, { by: design.id })
  await board.tasksBlock(worker, port.id, 'which port')
  await board.tasksComplete(lead, design.id)

  expect((await board.thread(you, build.id)).message.task?.['for']).toBe(`person+${worker}`)
  expect((await board.thread(you, port.id)).message.task?.['for']).toBe(`person+${worker}`)
  expect((await board.inboxItems(worker, {})).items).toMatchObject([{ thread: build.id, unreadTask: 'ready' }])
})

test('unblock lifts one blocker or all, and a blocker that can never end is refused', async () => {
  const { board } = await boardOn()
  const talk = await board.post(lead, 'work', 'a plain thread')
  const { task: done } = await board.tasksCreate(lead, 'work', 'done')
  await board.tasksCancel(lead, done.id, 'dropped')
  const { task } = await board.tasksCreate(lead, 'work', { text: 'ship it', blockedBy: ['person', worker] })

  const one = await board.tasksUnblock(lead, task.id, { by: worker })
  const kinds = blockersOf(one).map((each) => each.kind)
  const all = await board.tasksUnblock(lead, task.id)

  expect(kinds).toEqual(['person'])
  expect(stateOf(all)).toBe('ready')
  expect(await messageOf(board.tasksBlockedBy(lead, task.id, { by: done.id }))).toBe(`#${done.id} was canceled: dropped, so it blocks nothing`)
  expect(await messageOf(board.tasksBlockedBy(lead, task.id, { by: talk.id }))).toBe(`#${talk.id} is no task, so it never ends: name the reply or the person you wait for`)
  expect(await messageOf(board.tasksBlockedBy(lead, task.id, { by: task.id }))).toBe(`#${task.id} can't block itself`)
})

test("a task blocked by the person asks for him in his inbox until he posts, and lists under task.blocked-by", async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'approve the plan')
  await board.tasksBlockedBy(lead, task.id, { by: 'person' })

  const asked = await board.inboxItems(you, { unread: true })
  const [blocker] = blockersOf(task) as readonly unknown[]
  const handle = ((await board.thread(you, task.id)).message.task as { readonly blockedBy: readonly { readonly person: string }[] }).blockedBy[0]?.person
  const listed = await board.threads(you, { label: `task.blocked-by=${handle}` })
  const byQuery = await board.tasksList(you, { blockedBy: 'person' })
  await board.reply(you, task.id, 'approved')
  const answered = await board.inboxItems(you, { unread: true })

  expect(blocker).toBeUndefined()
  expect(asked.items).toMatchObject([{ thread: task.id, reasons: ['review'] }])
  expect(listed.threads.map((each) => each.message.id)).toEqual([task.id])
  expect(byQuery.tasks.map((each) => each.id)).toEqual([task.id])
  expect(answered.items).toEqual([])
})

test("an assignee follows the thread it is given, and Done takes the item out without following", async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix the login bug', for: worker })
  await board.inboxDone(worker, task.id)
  await board.reply(you, task.id, 'it also fails on Safari')
  const other = await board.post(lead, 'work', `@[person+${worker}] have a look`)
  await board.inboxUnfollow(worker, other.id)
  await board.inboxDone(worker, other.id)
  await board.reply(you, other.id, 'a later note')

  const page = await board.inboxItems(worker, { unread: true })

  expect(page.items.map((each) => each['thread'])).toEqual([task.id])
})

test('an inbox item counts its unread posts that mention or answer the reader', async () => {
  const { board } = await boardOn()
  const root = await board.post(lead, 'work', `@[person+${worker}] which port is it?`)
  await board.inboxFollow(lead, root.id)
  await board.reply(you, root.id, 'a note')
  await board.reply(worker, root.id, 'it is 8443')
  await board.reply(you, root.id, `@[person+${lead}] use it`)

  const before = await board.inboxItems(lead, { unread: true })
  await board.inboxMark(lead, root.id)
  await board.reply(you, root.id, 'one more note')
  const after = await board.inboxItems(lead, { unread: true })

  expect(before.items).toMatchObject([{ thread: root.id, unread: 3, mentions: 2 }])
  expect(after.items).toMatchObject([{ thread: root.id, unread: 1, mentions: 0 }])
})

test('an event the Board makes by itself, such as a task turning ready, names the Board as its actor, so every event a feed reads has one', async () => {
  const { board } = await boardOn()
  const { task: fix } = await board.tasksCreate(lead, 'work', 'fix it')
  await board.tasksCreate(lead, 'work', { text: 'review it', needs: [fix.id] })
  const claim = (await board.tasksClaim(worker, fix.id)) as BoardClaim
  await board.tasksComplete(worker, fix.id, { epoch: claim.epoch, token: claim.token }, 'fixed in a1b2c3')

  const { events } = await board.poll(you, { last: 100 })

  expect(events.find((event) => event.type === 'task.ready')?.actor).toEqual({ id: 'board', kind: 'system', handle: 'board', name: 'Board', avatar: null })
  expect(events.filter((event) => typeof (event.actor as unknown) !== 'object').map((event) => event.type)).toEqual([])
})

test('poll with last n answers the last n events in order, however large n is, so a client counts a day of events', async () => {
  const { board } = await boardOn()
  for (let each = 0; each < 130; each++) await board.post(lead, 'work', `post ${each}`)

  const { events } = await board.poll(you, { last: 130 })

  expect(events.length).toBe(130)
  expect(events.map((event) => event.createdAt)).toEqual(events.map((event) => event.createdAt).toSorted())
})

test('a read of the whole Board in pages gives each post once, also the post of another computer that arrives after later ones, and a post made meanwhile reaches the reader', async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  await devbox.board.post(worker, 'dev', 'written first on the devbox')
  await clock.advance(1000)
  for (let each = 0; each < 250; each++) await mac.board.post(lead, 'dev', `post ${each}`)
  sync()
  const seen: string[] = []
  let cursor = ''

  for (;;) {
    const page = await mac.board.poll(you, { after: cursor, wait: 0 })
    if (page.events.length === 0) break
    seen.push(...page.events.filter((event) => event.type === 'message.posted').map((event) => event.payload['id'] as string))
    cursor = page.cursor
  }
  const late = await mac.board.post(lead, 'dev', 'made while the reader reads')
  const next = await mac.board.poll(you, { after: cursor, wait: 0 })

  expect([seen.length, new Set(seen).size]).toEqual([251, 251])
  expect(next.events.map((event) => event.payload['id'])).toEqual([late.id])
})

test("an event shows its post in the channel the post was in at that moment, after the channel was renamed", async () => {
  const { board } = await boardOn()
  const first = await board.post(lead, 'dev', 'before the rename')
  await board.createChannel(you, 'dev')
  await board.renameChannel(you, 'dev', 'work')
  await board.post(lead, 'work', 'after the rename')

  const { events } = await board.poll(you, { after: '' })

  expect(events.filter((event) => event.type === 'message.posted').map((event) => [event.payload['id'] === first.id, event.message?.channel])).toEqual([[true, 'dev'], [false, 'work']])
  expect(events.some((event) => event.type === 'channel.renamed')).toBe(true)
})

const second = 'ag_mnopqrstuvwx'
const other = '55555555-2222-4333-8444-555555555555'
const known = [
  { agent, session: worker, at: Date.parse('2026-12-20T10:00:00Z') },
  { agent: second, session: other, at: Date.parse('2026-12-24T10:00:00Z') },
]
const jarvises = (running: readonly string[]) => ({
  ...asAgent,
  knownAgentOf: (session: string) => (session === other ? second : ofAgent[session]),
  titleOf: (id: string) => ({ [agent]: 'Jarvis', [second]: 'jarvis', [worker]: 'Jarvis', [other]: 'jarvis' })[id],
  agentsNewest: () => known,
  agentOfShort: (short: string) => (worker.startsWith(short) ? agent : undefined),
  isRunning: (session: string) => running.includes(session),
})

test('a tag by name or by a short session id reaches an agent that never posted, a name shared by agents means the one that runs now, else the one active last, and a name in code stays text', async () => {
  const { board } = await boardOn({ sessions: jarvises([worker]) })

  const byName = await board.post(lead, 'dev', 'hello @Jarvis, and `@jarvis` in code')
  const byShort = await board.post(lead, 'dev', 'and @11111111 too')
  const stranger = await board.post(lead, 'dev', 'nobody is @ghost')

  expect([byName.text, byShort.text, stranger.text]).toEqual([`hello @[person+${agent}], and \`@jarvis\` in code`, `and @[person+${agent}] too`, 'nobody is @ghost'])
  expect((await board.inboxItems(agent, { unread: true })).items.map((item) => item['thread']).sort()).toEqual([byName.id, byShort.id].sort())

  const ended = await boardOn({ sessions: jarvises([]) })
  expect((await ended.board.post(lead, 'dev', 'ping @jarvis')).text).toBe(`ping @[person+${second}]`)
})

test("a tag in brackets by a short session id, or by a name, is stored with the agent's id and wakes that agent, who does not follow the thread", async () => {
  const titled = jarvises([worker])
  let isTitled = false
  const { board } = await boardOn({ sessions: { ...titled, titleOf: (id: string) => (isTitled ? titled.titleOf(id) : undefined), loadTitles: async () => void (isTitled = true) } })
  const root = await board.post(lead, 'dev', 'deploys')

  const byName = await board.reply(lead, root.id, 'and @[person+Jarvis/review] too')
  const byShort = await board.reply(lead, root.id, 'is it up, @[person+11111111]?')

  expect([byName.text, byShort.text]).toEqual([`and @[person+${agent}/review] too`, `is it up, @[person+${agent}]?`])
  expect((await board.inboxItems(agent, { unread: true })).items.map((item) => item['thread'])).toEqual([root.id])
})

test('a post and an edit that tag an id nobody has are refused with that tag, and change nothing', async () => {
  const { board } = await boardOn({ sessions: jarvises([worker]) })
  const root = await board.post(lead, 'dev', 'deploys')

  const posted = await messageOf(board.post(lead, 'dev', 'is it up, @[person+deadbeef]?'))
  const edited = await messageOf(board.edit(lead, root.id, 'deploys, @[person+ghost]'))

  const nobody = 'no agent of that id, short id, or name has posted on the Board. Name its id, such as person+ag_...'
  expect([posted, edited]).toEqual([`@[person+deadbeef]: ${nobody}`, `@[person+ghost]: ${nobody}`])
  expect((await board.threads(you)).threads.map((each) => each.message.text)).toEqual(['deploys'])
})

test('a tag in code, the person, the whole id of an agent that never posted, and the id of anyone who posted are stored as typed', async () => {
  const { board } = await boardOn({ sessions: jarvises([worker]) })
  await board.post('deploy-bot', 'dev', 'deployed')
  const typed = `\`@[person+deadbeef]\`, @[person], @[person+ag_zzzzzzzzzzzz], @[person+ag_zzzzzzzzzzzz/review], @[person+77777777-2222-4333-8444-555555555555], and @[person+deploy-bot]`

  const stored = await board.post(lead, 'dev', typed)

  expect(stored.text).toBe(typed)
})

test("a person's name tags the person, and the tag draws the new name after a rename", async () => {
  const { board } = await boardOn({ sessions: jarvises([]) })
  await board.profile(you, { name: 'Boss' })

  const root = await board.post(lead, 'dev', '@boss please look')
  const renamed = await board.profile(you, { name: 'Jo' })

  expect(root.text).toBe('@[person] please look')
  expect(renamed).toEqual({ name: 'Jo' })
  expect((await board.thread(you, root.id)).message['references']).toMatchObject([{ kind: 'person', label: 'Jo' }])
  expect((await board.labels(you)).people).toEqual({ person: 'Jo' })
  expect((await board.labels(you)).names).toMatchObject({ jo: 'person', jarvis: second })
})

test('a post stores each reference with @ also when it was typed with #, an edit does the same, and a hashtag and a reference in code stay as written', async () => {
  const { board } = await boardOn()
  const typed = 'see #th_abcdefghijkl, #th_abcdefghijkl-gur, #channel:dev, #project:owner/name, #time:2026-12-20T03:30Z, `#th_abcdefghijkl`, and #question'
  const stored = 'see @th_abcdefghijkl, @th_abcdefghijkl-gur, @channel:dev, @project:owner/name, @time:2026-12-20T03:30Z, `#th_abcdefghijkl`, and #question'

  const root = await board.post(lead, 'dev', typed)
  await board.edit(lead, root.id, `${typed} again`)
  const read = (await board.thread(you, root.id)).message

  expect([root.text, read.text]).toEqual([stored, `${stored} again`])
  expect((read['references'] as readonly unknown[]).slice(0, 5)).toMatchObject([{ kind: 'thread' }, { kind: 'thread' }, { kind: 'channel' }, { kind: 'project' }, { kind: 'time' }])
})

test('a post stored with # before this still reads its references, and its text stays as it was written', async () => {
  const first = await boardOn()
  const made = await first.board.post(worker, 'dev', 'see @th_abcdefghijkl and @channel:dev')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-old-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', `${made.id}.jsonl`), linesOf(first.database).replaceAll('@th_abcdefghijkl', '#th_abcdefghijkl').replaceAll('@channel:dev', '#channel:dev'))
  const { board } = await boardOn({ store })

  const read = (await board.thread(you, made.id)).message

  expect(read.text).toBe('see #th_abcdefghijkl and #channel:dev')
  expect(read['references']).toMatchObject([{ kind: 'thread', id: 'th_abcdefghijkl' }, { kind: 'channel', id: 'dev' }])
})

test('the labels hold the person under people alone, also after the person posted', async () => {
  const { board } = await boardOn()
  await board.post(you, 'dev', 'from the shell')

  const { agents, people } = await board.labels(you)

  expect([Object.keys(agents).includes('person'), people]).toEqual([false, { person: expect.any(String) }])
})

test('a post by name waits for the titles that are not loaded yet, and a short id in an older post draws as its agent while the stored text stays', async () => {
  let loaded = false
  let shortsKnown = false
  const loading = { ...jarvises([worker]), titleOf: (id: string) => (loaded ? jarvises([]).titleOf(id) : undefined), loadTitles: async () => { await Promise.resolve(); loaded = true }, agentOfShort: (short: string) => (shortsKnown && worker.startsWith(short) ? agent : undefined) }
  const { board } = await boardOn({ sessions: loading })

  const byShort = await board.post(lead, 'dev', 'old @11111111 post')
  const byName = await board.post(lead, 'dev', 'now @jarvis')
  shortsKnown = true
  const read = await board.thread(you, byShort.id)

  expect(byName.text).toBe(`now @[person+${agent}]`)
  expect(byShort.text).toBe('old @11111111 post')
  expect(read.message.text).toBe('old @11111111 post')
  expect(read.message['references']).toMatchObject([{ kind: 'agent', id: agent, start: 4, end: 13, label: 'Jarvis' }])
})

test('a label.changed event of kind name tells a client when a name starts to mean another agent, once for each name that moved', async () => {
  const titles: Record<string, string> = { [agent]: 'Jarvis', [second]: 'jarvis' }
  const told: BoardEvent[] = []
  const { board, served } = await boardOn({ sessions: { ...jarvises([]), titleOf: (id: string) => titles[id] }, told: (event) => void told.push(event) })
  expect((await board.labels(you)).names).toMatchObject({ jarvis: second })

  titles[second] = 'Scribe'
  served.titled(other)
  await board.profile(you, { name: 'Boss' })

  const names = told.filter((event) => event.type === 'label.changed' && event.payload['kind'] === 'name').map((event) => event.payload)
  expect(names).toEqual([
    { kind: 'name', id: 'jarvis', label: agent },
    { kind: 'name', id: 'scribe', label: second },
    { kind: 'name', id: 'boss', label: 'person' },
  ])
})

test('an at-word whose reader cmod cannot name reaches no one, and the post still reaches every session it mentions', async () => {
  const reported: unknown[] = []
  const { board } = await boardOn({ report: (error) => void reported.push(error), sessions: { titleOf: (session) => (session === 'broken' ? ((): never => { throw new Error('"broken" is no session') })() : session === worker ? 'Fix the login bug' : undefined) } })
  await board.inboxFollow('broken', { channel: 'dev' })

  const root = await board.post(lead, 'dev', `@ghost and @[person+${worker}] please look`)

  expect((await board.inboxItems(worker, { unread: true })).items).toMatchObject([{ thread: root.id, reasons: expect.arrayContaining(['mention']) }])
  expect(reported).toHaveLength(1)
})

test('a name that is no actor never becomes a reader, so a file of one in the inbox stays unread and untouched, and a post that mentions one is refused and writes none', async () => {
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-'))
  folders.push(store)
  const file = join(store, 'inbox', 'person+d7522ce2 copium.jsonl')
  await mkdir(join(store, 'inbox'), { recursive: true })
  await writeFile(file, '{"type":"channel.level","channel":"dev","level":"all","at":"2026-12-17T10:26:09.555Z"}\n')
  const { board } = await boardOn({ store })

  await messageOf(board.post(lead, 'dev', '@[person+Not.An+Actor] look'))
  await board.post(lead, 'dev', `look, @[person+${worker}]`)

  expect(await readFile(file, 'utf8')).toBe('{"type":"channel.level","channel":"dev","level":"all","at":"2026-12-17T10:26:09.555Z"}\n')
  expect((await readdir(join(store, 'inbox'))).filter((name) => name.includes('Not'))).toEqual([])
  expect((await board.inboxItems(worker, { unread: true })).items).toHaveLength(1)
})

test("a mention typed as @[person+person]+<id> or @<id> is stored as @[person+<id>] and reaches that session", async () => {
  const { board } = await boardOn()
  await board.post(lead, 'dev', 'warm-up')
  const root = await board.post(worker, 'dev', 'I am the worker')
  const first = await board.reply(lead, root.id, `@[person+person]+${worker} please look`)
  const second = await board.reply(lead, root.id, `then @${worker} again`)

  expect([first.text, second.text]).toEqual([`@[person+${worker}] please look`, `then @[person+${worker}] again`])
  expect((await board.inboxItems(worker, { unread: true })).items).toMatchObject([{ thread: root.id, reasons: ['mention'], unread: 2 }])
})

test("a followed channel brings the first post of each new thread in it, and no reply or ready task of one", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => true } })
  await board.inboxFollow(worker, { channel: 'work' })
  const root = await board.post(lead, 'work', { text: 'a new thread' })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'a new task', for: lead })
  const heardRoots = wakes.length

  await board.reply(lead, root.id, 'a reply')
  await board.tasksBlockedBy(lead, task.id, { by: other })
  await board.reply(other, task.id, 'done with my part')

  expect([heardRoots, wakes.filter((wake) => wake.session === worker).length]).toEqual([2, 2])
  expect((await board.inboxItems(worker, {})).items.map((each) => [each['thread'], each['unread'], each['unreadTask']])).toEqual([[task.id, 1, null], [root.id, 1, null]])
})

test('an agent that starts a thread hears none of its later replies until it follows the thread, and a mention follows nothing', async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => true } })
  await board.post(lead, 'dev', 'warm-up')
  const unread = async (as: string | null) => (await board.inboxItems(as, { unread: true })).items.map((each) => [each['thread'], each['reasons'], each['unread']])
  const idea = await board.post(you, 'ideas', 'an idea of the person')
  const root = await board.post(worker, 'dev', 'a thread of the worker')

  await board.reply(lead, idea.id, 'a reply to the idea')
  await board.reply(lead, root.id, 'a note')
  const started = [await unread(worker), wakes.length]
  await board.reply(you, root.id, `@[person+${lead}] look at this`)
  await board.inboxMarkAll(lead)
  await board.reply(other, root.id, 'on it')
  const mentionedOnce = await unread(lead)
  await board.inboxFollow(worker, root.id)
  await board.reply(lead, root.id, 'another one')

  expect(started).toEqual([[], 0])
  expect(mentionedOnce).toEqual([])
  expect((await unread(worker)).map(([thread, reasons]) => [thread, reasons])).toEqual([[root.id, expect.arrayContaining(['thread'])]])
})

test("a follow an older cmod wrote when an agent started a thread brings that agent nothing, and one the agent asked for after it counts", async () => {
  const first = await boardOn()
  const started = await first.board.post(worker, 'dev', 'started last week')
  const asked = await first.board.post(worker, 'dev', 'started and then followed')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-files-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', `${started.id}.jsonl`), linesOf(first.database))
  await mkdir(join(store, 'inbox'), { recursive: true })
  const follow = (thread: string, by: string) => `${JSON.stringify({ type: 'thread.followed', thread, by, at: started.createdAt })}\n`
  await writeFile(join(store, 'inbox', `person+${worker}.jsonl`), follow(started.id, 'posted') + follow(asked.id, 'posted') + follow(asked.id, 'asked'))

  const { board } = await boardOn({ store })
  await board.reply(lead, started.id, 'a reply')
  await board.reply(lead, asked.id, 'a reply')

  expect((await board.inboxItems(worker, {})).items.map((each) => each['thread'])).toEqual([asked.id])
})

test('inbox unfollow of a thread the reader started sticks, and a later reply of the reader follows it no more', async () => {
  const { board } = await boardOn()
  await board.post(lead, 'dev', 'warm-up')
  const idea = await board.post(you, 'ideas', 'an idea of the person')
  await board.inboxUnfollow(you, idea.id)

  await board.reply(lead, idea.id, 'a reply')
  await board.reply(you, idea.id, 'my own reply')
  await board.reply(lead, idea.id, 'another reply')

  expect((await board.inboxItems(you, { unread: true })).items).toEqual([])
})

test('mark all reads every unread item of the reader at once, tasks included, and the unread count falls to 0', async () => {
  const { board } = await boardOn()
  await board.post(lead, 'dev', 'warm-up')
  const first = await board.post(lead, 'dev', `@[person+${worker}] first`)
  const second = await board.post(lead, 'dev', `@[person+${worker}] second`)
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix it', for: worker })
  const before = await board.inboxItems(worker, { unread: true })

  const marked = await board.inboxMarkAll(worker)
  const after = await board.inboxItems(worker, { unread: true })
  const all = await board.inboxItems(worker, {})

  expect(before.items.map((each) => each['thread']).toSorted()).toEqual([first.id, second.id, task.id].toSorted())
  expect(marked).toEqual({ marked: 3 })
  expect(after).toMatchObject({ items: [], unread: 0 })
  expect(all.items).toHaveLength(3)
})

test('a channel level brings every post at all, only mentions at mentions, the default, and nothing but mentions at mute, and the inbox page counts mentions apart from the rest', async () => {
  const { board } = await boardOn()
  const arrived = async (text: string) => (await board.inboxItems(worker, {})).items.filter((each) => (each['first'] as { text: string }).text.endsWith(text)).map((each) => each['reasons'])

  await board.inboxLevel(worker, 'dev', 'all')
  await board.post(lead, 'dev', 'plain at all')
  await board.inboxLevel(worker, 'dev', 'mentions')
  await board.post(lead, 'dev', 'plain at mentions')
  await board.post(lead, 'dev', `@[person+${worker}] mention at mentions`)
  await board.inboxLevel(worker, 'dev', 'mute')
  await board.post(lead, 'dev', 'plain at mute')
  await board.post(lead, 'dev', `@[person+${worker}] mention at mute`)
  const page = await board.inboxItems(worker, {})
  await expect(board.inboxLevel(worker, 'dev', 'loud')).rejects.toMatchObject({ data: { code: 'invalid_request' } })

  expect([await arrived('plain at all'), await arrived('plain at mentions'), await arrived('mention at mentions'), await arrived('plain at mute'), await arrived('mention at mute')]).toEqual([[['channel']], [], [['mention']], [], [['mention']]])
  expect(page).toMatchObject({ mentions: 2, unread: 1 })
})

test('pause holds every wake of the reader until it ends, items keep collecting, and one wake then lists what arrived, and a resume ends the pause at once', async () => {
  const clock = fakeClock()
  const { board, wakes } = await boardOn({ clock })
  const first = await board.post(lead, 'dev', `@[person+${worker}] first`)
  expect(wakes.map((wake) => wake.session)).toEqual([worker])

  const until = new Date(clock.now() + 3_600_000).toISOString()
  await board.inboxPause(worker, until)
  const second = await board.post(lead, 'dev', `@[person+${worker}] second`)
  const third = await board.post(lead, 'dev', `@[person+${worker}] third`)
  const held = wakes.length
  const listed = (await board.inboxItems(worker, { unread: true })).items.map((each) => each['thread'])
  await clock.advance(3_599_000)
  const stillHeld = wakes.length
  await clock.advance(2_000)

  expect([held, stillHeld]).toEqual([1, 1])
  expect(listed.toSorted()).toEqual([first.id, second.id, third.id].toSorted())
  expect(wakes).toHaveLength(2)
  expect(wakes[1]?.session).toBe(worker)
  expect(wakes[1]?.text).toContain(second.id)
  expect(wakes[1]?.text).toContain(third.id)
  expect(wakes[1]?.text).not.toContain(first.id)
  expect([await unreadOf(board, worker, first.id), await unreadOf(board, worker, second.id), await unreadOf(board, worker, third.id)]).toEqual([[first.id], [], []])

  await board.inboxPause(worker, new Date(clock.now() + 3_600_000).toISOString())
  await board.post(lead, 'dev', `@[person+${worker}] fourth`)
  await board.inboxPause(worker, null)
  await clock.advance(3_700_000)
  expect(wakes).toHaveLength(3)
})

test('a pause that spans a restart still hands over what arrived during it', async () => {
  const clock = fakeClock()
  const { board, store } = await boardOn({ clock })
  const first = await board.post(lead, 'dev', `@[person+${worker}] first`)
  await board.inboxPause(worker, new Date(clock.now() + 3_600_000).toISOString())
  const second = await board.post(lead, 'dev', `@[person+${worker}] second`)

  const restarted = await boardOn({ clock, store })
  const third = await restarted.board.post(lead, 'dev', `@[person+${worker}] third`)
  await restarted.board.inboxPause(worker, null)
  await clock.advance(1000)

  const told = restarted.wakes.map((wake) => wake.text).join('\n')
  expect([first.id, second.id, third.id].map((id) => told.includes(id))).toEqual([false, true, true])
})

test('a snooze ends at its time with an item.woke event naming the thread and the reader and no read, and an unsnoozed or re-snoozed thread tells nothing at the old time', async () => {
  const clock = fakeClock()
  const told: BoardEvent[] = []
  const { board } = await boardOn({ clock, told: (event) => told.push(event) })
  const first = await board.post(lead, 'dev', `@[person+${worker}] first`)
  const second = await board.post(lead, 'dev', `@[person+${worker}] second`)
  const third = await board.post(lead, 'dev', `@[person+${worker}] third`)
  const woke = () => told.filter((event) => event.type === 'item.woke')

  await board.inboxSnooze(worker, first.id, new Date(clock.now() + 60_000).toISOString())
  await board.inboxSnooze(worker, second.id, new Date(clock.now() + 60_000).toISOString())
  await board.inboxSnooze(worker, second.id, null)
  await board.inboxSnooze(worker, third.id, new Date(clock.now() + 60_000).toISOString())
  await board.inboxSnooze(worker, third.id, new Date(clock.now() + 120_000).toISOString())
  await clock.advance(59_000)
  const early = woke().length
  await clock.advance(2_000)
  const atFirst = woke().map((event) => event.payload)
  await clock.advance(60_000)

  expect(early).toBe(0)
  expect(atFirst).toEqual([{ thread: first.id, reader: `person+${worker}` }])
  expect(woke().map((event) => event.payload)).toEqual([{ thread: first.id, reader: `person+${worker}` }, { thread: third.id, reader: `person+${worker}` }])
  expect(woke()[0]).toMatchObject({ type: 'item.woke', actor: { id: 'board' } })
  expect((await board.inboxItems(worker, { snoozed: true })).items).toEqual([])
})

const hours = (count: number) => count * 3_600_000

async function snoozedQuestion(clock: ReturnType<typeof fakeClock>, sessions: Partial<BoardSessions> = {}) {
  const opened = await boardOn({ clock, sessions })
  const asked = await opened.board.post(worker, 'dev', 'Ship it @[person] #question')
  await opened.board.inboxSnooze(worker, asked.id, new Date(clock.now() + hours(3)).toISOString())
  return { ...opened, asked }
}

const turnsOf = (wakes: readonly Wake[], thread: string) => wakes.map((wake) => [wake.session, wake.text.includes('"type":"item.woke"') ? 'snooze' : 'post', wake.text.includes(thread)])

test('an agent that asked gets one turn naming the thread at the time it snoozed it, also when its session ended, and the thread gets no post', async () => {
  const clock = fakeClock()
  const { board, wakes, asked } = await snoozedQuestion(clock, { runs: async () => false })

  await clock.advance(hours(3) - 1000)
  const early = wakes.length
  await clock.advance(2000)
  await clock.advance(hours(3))

  const listed = (await board.inboxItems(worker)).items.map((item) => [item['thread'], item['reasons'], item['unread']])
  expect([early, turnsOf(wakes, asked.id), listed, await repliesOf(board, asked.id)]).toEqual([0, [[worker, 'snooze', true]], [[asked.id, [], 0]], []])
})

test("the person's answer before that time wakes the agent, and nothing does at that time", async () => {
  const clock = fakeClock()
  const { board, wakes, asked } = await snoozedQuestion(clock, { runs: async () => false })

  await board.reply(you, asked.id, 'yes')
  await clock.advance(hours(4))

  expect(turnsOf(wakes, asked.id)).toEqual([[worker, 'post', true]])
})

test("a reply that resumes no ended session and a reaction of the person leave the agent's snooze", async () => {
  const clock = fakeClock()
  const { board, wakes, asked } = await snoozedQuestion(clock, { runs: async () => false })

  await board.reply(lead, asked.id, 'a note')
  await board.react(you, asked.id, 'thumbs_up')
  await clock.advance(hours(4))

  expect(turnsOf(wakes, asked.id)).toEqual([[worker, 'snooze', true]])
})

test("a reaction of the person leaves a running agent's snooze", async () => {
  const clock = fakeClock()
  const { board, wakes, asked } = await snoozedQuestion(clock, { runs: async () => true })

  await board.react(you, asked.id, 'thumbs_up')
  await clock.advance(hours(4))

  expect(turnsOf(wakes, asked.id)).toEqual([[worker, 'snooze', true]])
})

test('a paused agent gets the turn of its snooze when the pause ends', async () => {
  const clock = fakeClock()
  const { board, wakes, asked } = await snoozedQuestion(clock)
  await board.inboxPause(worker, new Date(clock.now() + hours(6)).toISOString())

  await clock.advance(hours(5))
  const held = wakes.length
  await clock.advance(hours(2))

  expect([held, turnsOf(wakes, asked.id)]).toEqual([0, [[worker, 'snooze', true]]])
})

test('a snooze that came due while cmod serve was down wakes the agent once, at its next start', async () => {
  const first = await snoozedQuestion(fakeClock())
  await first.served.close()
  const later = fakeClock(first.clock.now() + hours(4))

  const second = await boardOn({ store: first.store, clock: later })
  await later.advance(0)
  await second.served.close()
  const third = await boardOn({ store: first.store, clock: later })
  await later.advance(0)

  expect([turnsOf(second.wakes, first.asked.id), third.wakes]).toEqual([[[worker, 'snooze', true]], []])
})

test('only the computer that took the snooze wakes the agent, also after another one restarts with a copy of it', async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  const asked = await mac.board.post(worker, 'dev', 'Ship it @[person] #question')
  await mac.board.inboxSnooze(worker, asked.id, new Date(clock.now() + hours(3)).toISOString())
  sync()
  await devbox.served.close()
  const restarted = await boardOn({ clock, device: devboxDevice, store: devbox.store })

  await clock.advance(hours(4))

  expect([turnsOf(mac.wakes, asked.id), restarted.wakes]).toEqual([[[worker, 'snooze', true]], []])
})

test('catch up shows the unread threads one at a time, oldest first, marks each read when the reader moves on, keeps one unread when told, and ends with none', async () => {
  const { board } = await boardOn()
  const first = await board.post(lead, 'dev', `@[person+${worker}] first`)
  const second = await board.post(lead, 'dev', `@[person+${worker}] second`)
  const third = await board.post(lead, 'dev', `@[person+${worker}] third`)

  const one = await board.inboxCatchUp(worker)
  const two = await board.inboxCatchUp(worker, { keep: true })
  const three = await board.inboxCatchUp(worker)
  const end = await board.inboxCatchUp(worker)
  const unread = (await board.inboxItems(worker, { unread: true })).items.map((each) => each['thread'])

  expect([one.item?.['thread'], one.left]).toEqual([first.id, 2])
  expect([two.item?.['thread'], two.left]).toEqual([second.id, 1])
  expect([three.item?.['thread'], three.left]).toEqual([third.id, 0])
  expect(end).toEqual({ item: null, left: 0 })
  expect(unread).toEqual([first.id])
  expect((await board.inboxCatchUp(worker)).item?.['thread']).toBe(first.id)
})

test('inbox unfollow stops the posts of a thread reaching a session, and a later post that mentions it reaches it again, as GitHub unsubscribe does', async () => {
  const { board } = await boardOn()
  await board.post(lead, 'dev', 'warm-up')
  const root = await board.post(worker, 'dev', 'I am the worker')
  await board.inboxFollow(worker, root.id)
  const unread = async () => (await board.inboxItems(worker, { unread: true })).items.map((each) => each['unread'])
  await board.reply(lead, root.id, 'first')
  await board.inboxMark(worker, root.id)

  await board.inboxUnfollow(worker, root.id)
  await board.reply(lead, root.id, 'second')
  const whileUnfollowed = await unread()
  await board.reply(lead, root.id, '@11111111 third')

  expect(whileUnfollowed).toEqual([])
  expect(await unread()).toEqual([1])
  await expect(board.inboxUnfollow(worker, 'missing-thread')).rejects.toMatchObject({ data: { code: 'message_not_found' } })
})

test("a thread read gives each label change of the thread with its value, actor, and time, so a client counts how often a due moved, as Linear's issue history does", async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const root = await board.post(lead, 'work', { text: 'ship the release', labels: { stage: 'todo', due: '2026-12-19T10:00:00Z' } })
  await clock.advance(60_000)
  await board.label(worker, root.id, { set: { due: '2026-12-19T12:00:00Z' } })
  await clock.advance(60_000)
  await board.label(lead, root.id, { set: { stage: 'build' }, unset: ['due'] })
  const reply = await board.reply(lead, root.id, 'on it')
  await board.label(lead, reply.id, { set: { note: 'x' } })

  const { labelChanges } = (await board.thread(you, root.id)) as unknown as { readonly labelChanges: readonly Record<string, unknown>[] }

  expect(labelChanges.map((change) => [change['label'], change['value'], (change['by'] as { readonly profile: string }).profile, change['at']])).toEqual([
    ['stage', 'todo', lead, new Date(clock.now() - 120_000).toISOString()],
    ['due', '2026-12-19T10:00:00Z', lead, new Date(clock.now() - 120_000).toISOString()],
    ['due', '2026-12-19T12:00:00Z', worker, new Date(clock.now() - 60_000).toISOString()],
    ['stage', 'build', lead, new Date(clock.now()).toISOString()],
    ['due', null, lead, new Date(clock.now()).toISOString()],
  ])
})

test('a mention puts the thread in the mentioned session inbox until it reads it', async () => {
  const { board } = await boardOn()
  await board.post(lead, 'dev', 'warm-up')
  const root = await board.post(worker, 'dev', 'I am the worker')
  await board.reply(lead, root.id, '@11111111 please look')

  const unread = await board.inboxItems(worker, { unread: true })
  await board.inboxMark(worker, root.id)

  expect(unread.items).toMatchObject([{ thread: root.id, reasons: ['mention'], unread: 1 }])
  expect((await board.inboxItems(worker, { unread: true })).items).toEqual([])
})

test('a schedule whose text @mentions the session that set it wakes that session, as a Slack /remind reaches who set it', async () => {
  const clock = fakeClock()
  const { board, wakes } = await boardOn({ clock })
  const root = await board.post(lead, 'work', 'loop')
  await board.schedule(lead, { re: root.id }, { text: `@[person+${lead}] tick`, every: '30m' })

  await clock.advance(30 * 60_000)

  expect(wakes.map((wake) => [wake.session, JSON.parse(wake.text.replace(/^<board-event>|<\/board-event>$/g, '')).message.text])).toEqual([[lead, `@[person+${lead}] tick`]])
})

test('a schedule posts at each send, and skips while paused', async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const root = await board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  const made = await board.schedule(lead, { re: root.id }, { text: 'tick', every: '30m' })

  await clock.advance(30 * 60_000)
  await board.pauseSchedule(lead, made.id)
  await clock.advance(60 * 60_000)
  await board.resumeSchedule(lead, made.id)
  await clock.advance(30 * 60_000)

  expect((await board.thread(you, root.id)).replies.map((reply) => [reply.text, (reply as BoardMessage & { schedule?: unknown }).schedule])).toEqual([
    ['tick', { id: made.id, n: 0 }],
    ['tick', { id: made.id, n: 1 }],
  ])
  expect(await board.schedules(you)).toMatchObject([{ id: made.id, sent: 2, state: 'pending' }])
})

test('editing a schedule changes the text of its next sends and moves its next send, keeps its id and its sent count, and survives a restart', async () => {
  const clock = fakeClock()
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-'))
  folders.push(store)
  const { board } = await boardOn({ clock, store })
  const root = await board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  const made = await board.schedule(lead, { re: root.id }, { text: 'tick', every: '30m' })
  await clock.advance(30 * 60_000)

  const retexted = await board.editSchedule(lead, made.id, { text: 'tock' })
  const moved = await board.editSchedule(lead, made.id, { in: '10m' })
  await clock.advance(10 * 60_000)
  const every = await board.editSchedule(lead, made.id, { every: '1h' })
  await clock.advance(60 * 60_000)

  expect([retexted.text, retexted.sent, moved.next === new Date(clock.now() - 60 * 60_000).toISOString(), every.every]).toEqual(['tock', 1, true, 3_600_000])
  expect((await board.thread(you, root.id)).replies.map((reply) => reply.text)).toEqual(['tick', 'tock', 'tock'])
  const again = await boardOn({ clock, store })
  expect(await again.board.schedules(you)).toMatchObject([{ id: made.id, text: 'tock', every: 3_600_000, sent: 3 }])
})

test('editing a schedule refuses what a new one refuses, and a schedule that finished', async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const root = await board.post(lead, 'work', 'loop')
  const made = await board.schedule(lead, { re: root.id }, { text: 'tick', in: '5m' })

  expect(await messageOf(board.editSchedule(lead, made.id, {}))).toContain('change')
  expect(await messageOf(board.editSchedule(lead, made.id, { text: ' ' }))).toContain('empty')
  expect(await messageOf(board.editSchedule(lead, made.id, { in: '5m', at: '2026-12-12T09:00:00Z' }))).toContain('contradict')
  expect(await messageOf(board.editSchedule(lead, made.id, { every: '10s' }))).toContain('at least 1m')
  await clock.advance(5 * 60_000)
  expect(await messageOf(board.editSchedule(lead, made.id, { text: 'late' }))).toContain('done')
})

test("a run schedule posts what its command printed at each send, and keeps the whole output in the schedule's log", async () => {
  const clock = fakeClock()
  const ran: string[] = []
  const { board, store } = await boardOn({ clock, run: async (command, folder) => (ran.push(`${command} in ${folder}`), { exit: 0, output: 'loop.md says: fix the flaky test\n' }) })
  const root = await board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  const made = await board.schedule(lead, { re: root.id }, { run: 'cat loop.md', folder: '/work', in: '5m' })

  await clock.advance(5 * 60_000)

  expect(ran).toEqual(['cat loop.md in /work'])
  expect(await repliesOf(board, root.id)).toEqual(['loop.md says: fix the flaky test\n'])
  expect(await readFile(join(store, 'schedules', made.id, '0.log'), 'utf8')).toBe('loop.md says: fix the flaky test\n')
})

test('the shell of a schedule counts as the session that owns the schedule while its command runs', async () => {
  const ran = runInShell('true', tmpdir(), 10_000, 'planner')
  const during = [...sessionShells.values()]
  await ran

  expect([during.map(String), [...sessionShells.values()].map(String)]).toEqual([['planner'], []])
})

const printedBy = async (output: string) => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock, sessions: jarvises([worker]), run: async () => ({ exit: 0, output }) })
  const root = await board.post(lead, 'work', 'watch')
  await board.schedule(worker, { re: root.id }, { run: 'cat tick', folder: '/work', in: '5m' })
  await clock.advance(5 * 60_000)
  return { posted: await repliesOf(board, root.id), woken: (await board.inboxItems(agent, { unread: true })).items.map((item) => item['thread']), root: root.id }
}

test("a schedule whose command prints the short id of its writer's agent stores the agent's id and wakes that agent", async () => {
  const { posted, woken, root } = await printedBy('@11111111 tick\n')

  expect([posted, woken]).toEqual([[`@[person+${agent}] tick\n`], [root]])
})

test("a schedule whose command prints @[person+<short id>] of its writer's agent stores the agent's id and wakes that agent", async () => {
  const { posted, woken, root } = await printedBy('@[person+11111111] tick\n')

  expect([posted, woken]).toEqual([[`@[person+${agent}] tick\n`], [root]])
})

test('a schedule whose command prints a tag of nobody posts the output as it was printed', async () => {
  const { posted, woken } = await printedBy('@deadbeef and @[person+deadbeef] in a log line\n')

  expect([posted, woken]).toEqual([['@deadbeef and @[person+deadbeef] in a log line\n'], []])
})

test("a run schedule whose command prints nothing posts nothing and counts a skipped send, as cron mails nothing for a job that prints nothing, and a failing run still posts its exit", async () => {
  const clock = fakeClock()
  const outputs = [{ exit: 0, output: '' }, { exit: 0, output: '@lead has work\n' }, { exit: 2, output: '' }]
  const { board } = await boardOn({ clock, run: async () => outputs.shift() ?? { exit: 0, output: '' } })
  const root = await board.post(lead, 'work', { text: 'tick', labels: { wake: lead } })
  const made = await board.schedule(lead, { re: root.id }, { run: 'check', folder: '/work', every: '30m' })

  await clock.advance(30 * 60_000)
  const afterSilent = await repliesOf(board, root.id)
  await clock.advance(60 * 60_000)

  expect(afterSilent).toEqual([])
  expect(await repliesOf(board, root.id)).toEqual(['@lead has work\n', '`check` printed nothing and exited 2.'])
  expect((await board.schedules(lead, { re: root.id })).find((each) => each.id === made.id)).toMatchObject({ sent: 3, skipped: 1 })
})

test('a run schedule no session holds runs its command as the app schedule, and one a session holds as that session', async () => {
  const alone = await runInShell('printf %s "$CMOD_AS"', tmpdir(), 10_000)
  const held = await runInShell('printf %s "$CMOD_AS"', tmpdir(), 10_000, 'planner')

  expect([alone.output, held.output]).toEqual(['app+schedule', ''])
})

test("a run schedule a session holds runs its command as that session, as cron runs a job as the user who owns it, so a cmod sessions start in it makes that session the parent", async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const root = await board.post(lead, 'work', { text: 'retro', labels: { wake: lead } })
  await board.schedule(lead, { re: root.id }, { run: 'printf %s "$CLAUDE_CODE_SESSION_ID"', folder: tmpdir(), in: '5m' })

  await clock.advance(5 * 60_000)

  expect(await repliesOf(board, root.id)).toEqual([lead])
})

test("a schedule skips a send while its session's last send is not done, as a CronJob with Forbid does", async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock, sessions: { forbids: async () => 'its last tick is still queued' } })
  const root = await board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  await board.schedule(lead, { re: root.id }, { text: 'tick', every: '30m' })

  await clock.advance(60 * 60_000)

  expect(await repliesOf(board, root.id)).toEqual(['tick'])
})

test('a schedule keeps its sends across a restart, and sends once for the slot it missed', async () => {
  const clock = fakeClock()
  const first = await boardOn({ clock })
  const root = await first.board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  await first.board.schedule(lead, { re: root.id }, { text: 'tick', every: '30m' })
  const later = fakeClock(clock.now() + 50 * 60_000)

  const again = await boardOn({ store: first.store, clock: later })
  await later.advance(0)

  expect(await repliesOf(again.board, root.id)).toEqual(['tick'])
})

test('a schedule that comes due while cmod serve shuts down sends nothing there, and the next cmod serve sends it and wakes the session once', async () => {
  const clock = fakeClock()
  const lost: Wake[] = []
  let isClosing = false
  const first = await boardOn({ clock, sessions: { wake: async (wake) => void (isClosing ? lost.push(wake) : first.wakes.push(wake)) } })
  const root = await first.board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  await first.board.schedule(lead, { re: root.id }, { text: 'tick', every: '30m' })

  isClosing = true
  await first.served.close()
  await clock.advance(30 * 60_000)
  const again = await boardOn({ store: first.store, clock })
  await clock.advance(0)

  expect({ lost: lost.length, replies: await repliesOf(again.board, root.id), woken: again.wakes.map((wake) => wake.session) }).toEqual({ lost: 0, replies: ['tick'], woken: [lead] })
})

test("a session's schedule waits while it is unknown whether this computer holds the session, sends nothing while the session runs elsewhere, and sends here again once the session runs here", async () => {
  const clock = fakeClock()
  let held: boolean | 'unknown' = true
  const { board, served } = await boardOn({ clock, sessions: { holds: async () => held } })
  const root = await board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  await board.schedule(lead, { re: root.id }, { text: 'tick', every: '30m' })

  held = 'unknown'
  await clock.advance(30 * 60_000)
  const whileUnknown = await repliesOf(board, root.id)
  held = true
  await clock.advance(60_000)
  const onceHeld = await repliesOf(board, root.id)
  held = false
  await clock.advance(29 * 60_000)
  const whileAway = await repliesOf(board, root.id)
  held = true
  served.sessionHere(lead)
  await clock.advance(0)

  expect(whileUnknown).toEqual([])
  expect(onceHeld).toEqual(['tick'])
  expect(whileAway).toEqual(['tick'])
  expect(await repliesOf(board, root.id)).toEqual(['tick', 'tick'])
})


test('a cron schedule names its next send, such as 9:00 on the next weekday', () => {
  const friday = new Date(2026, 11, 11, 10, 0).getTime()

  expect(new Date(nextCron(parseCron('0 9 * * 1-5'), friday, friday + 7 * 86_400_000) as number)).toEqual(new Date(2026, 11, 14, 9, 0))
  expect(() => parseCron('0 9 * *')).toThrow("isn't a cron of five fields")
})












test('a mod Board that never answers leaves channels and threads answering with this computer\'s rows within deviceWaitMs', async () => {
  const clock = fakeClock()
  const asked = Promise.withResolvers<void>()
  const silent: BoardPeer = { key: 'mirror:', name: 'mirror', call: (_method, _args, signal) => (asked.resolve(), new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))) }
  const { board } = await boardOn({ clock, peers: async () => [silent] })
  await board.post(lead, 'dev', 'held here')

  const listing = Promise.all([board.channels(you), board.threads(you, { channel: 'dev' })])
  await asked.promise
  await clock.advance(deviceWaitMs)
  const [channels, threads] = await listing

  expect({ channels: channels.channels.map((each) => each.path), threads: threads.threads.map((each) => each.message.text) }).toEqual({ channels: ['dev'], threads: ['held here'] })
})

test("a post and a task on a mod's own channel go to the mod that provides it, and a channel no mod provides is refused by name", async () => {
  const called: { readonly method: string; readonly args: readonly unknown[] }[] = []
  const inbox: BoardPeer = { key: 'inbox:', name: 'inbox', call: async (method, args) => (called.push({ method, args }), { id: 'inbox:7', channel: args[1] }) }
  const { board } = await boardOn({ peers: async () => [inbox] })

  const posted = await board.post(worker, 'inbox:review', { text: 'approve the plan' })
  const created = await board.tasksCreate(worker, 'inbox:review', 'review the plan')
  const refused = await board.post(worker, 'notes:today', 'hello').catch((error: unknown) => (error as Error).message)

  expect(posted).toEqual({ id: 'inbox:7', channel: 'inbox:review' } as unknown as BoardMessage)
  expect(created).toEqual({ id: 'inbox:7', channel: 'inbox:review' } as unknown as Awaited<ReturnType<Board['tasksCreate']>>)
  expect(called).toEqual([
    { method: 'post', args: [worker, 'inbox:review', { text: 'approve the plan' }] },
    { method: 'tasksCreate', args: [worker, 'inbox:review', 'review the plan'] },
  ])
  expect(refused).toBe('No mod named notes provides cmod/Board, so nothing holds notes:today.')
})



test("a session's post, reply, and edit take the text and labels a beforePost listener gives, and a person's post asks nothing", async () => {
  const asked: BoardWrite[] = []
  const { board } = await boardOn({ ask: async (write) => (asked.push(write), [{ text: `${write.text} [checked]`, labels: { checked: 'yes' } }]) })

  const root = await board.post(worker, 'dev', { text: 'deploy failed', labels: { kind: 'bug' } })
  const reply = await board.reply(worker, root.id, 'retrying')
  await board.edit(worker, reply.id, 'retried')
  const personal = await board.post(you, 'dev', 'by hand')

  const thread = await board.thread(you, root.id)
  expect(thread.message).toMatchObject({ text: 'deploy failed [checked]', labels: { kind: 'bug', checked: 'yes' } })
  expect(thread.replies.map((each) => each.text)).toEqual(['retried [checked]'])
  expect(personal.text).toBe('by hand')
  expect(asked.map(({ action, target, session }) => `${action} ${target} ${session}`)).toEqual([`post dev ${worker}`, `reply ${root.id} ${worker}`, `edit ${reply.id} ${worker}`])
})

test("a post of a session with an agent asks the session's own beforePost listeners, and is the agent's", async () => {
  const asked: BoardWrite[] = []
  const { board } = await boardOn({ sessions: { actingAs: () => lead }, ask: async (write) => (asked.push(write), []) })

  const root = await board.post(worker, 'dev', 'deploy failed')
  const reply = await board.reply(worker, root.id, 'retrying')
  await board.edit(worker, reply.id, 'retried')

  expect(asked.map(({ action, session }) => `${action} ${session}`)).toEqual([`post ${worker}`, `reply ${worker}`, `edit ${worker}`])
  expect(root.by.actor).toBe(`person+${lead}`)
})

test('a beforePost refusal stops the post and says why', async () => {
  const { board } = await boardOn({ ask: async () => [{ refuse: 'no deploy talk on Fridays' }] })

  const refused = await board.post(worker, 'dev', 'deploying now').catch((error: unknown) => (error as Error).message)

  expect(refused).toBe('A beforePost listener refused the post: no deploy talk on Fridays')
  expect((await board.threads(you, { channel: 'dev' })).threads).toEqual([])
})



test('a root post, its edit and its delete each tell label.changed with the first line and then null, a reply tells only its new author, and a channel and an author tell once', async () => {
  const told: BoardEvent[] = []
  const { board } = await boardOn({ told: (event) => told.push(event) })

  const root = await board.post(lead, 'dev', 'Login loops\nmore')
  await board.reply(worker, root.id, 'a reply')
  await board.reply(worker, root.id, 'another reply')
  await board.edit(lead, root.id, 'Login hangs\nmore')
  await board.delete(lead, root.id)

  expect(told.filter((event) => event.type === 'label.changed').map((event) => event.payload)).toEqual([
    { kind: 'thread', id: root.id, label: 'Login loops' },
    { kind: 'channel', id: 'dev', label: 'dev' },
    { kind: 'agent', id: lead, label: 'Lead' },
    { kind: 'agent', id: worker, label: 'Fix the login bug' },
    { kind: 'thread', id: root.id, label: 'Login hangs' },
    { kind: 'thread', id: root.id, label: null },
  ])
})

test('a channel that is created, renamed and deleted tells label.changed for each, the old path with null once renamed', async () => {
  const told: BoardEvent[] = []
  const { board } = await boardOn({ told: (event) => told.push(event) })

  await board.createChannel(you, 'ideas')
  await board.renameChannel(you, 'ideas', 'plans')
  await board.deleteChannel(you, 'plans')

  expect(told.filter((event) => event.type === 'label.changed').map((event) => event.payload)).toEqual([
    { kind: 'channel', id: 'ideas', label: 'ideas' },
    { kind: 'channel', id: 'ideas', label: null },
    { kind: 'channel', id: 'plans', label: 'plans' },
    { kind: 'channel', id: 'plans', label: null },
  ])
})


test("a session's new title tells label.changed for its agent at once, where the author's name waited for the name cache", async () => {
  const told: BoardEvent[] = []
  const titles: Record<string, string> = { [worker]: 'Fix the login bug' }
  const { board, served } = await boardOn({ told: (event) => told.push(event), sessions: { titleOf: (session) => titles[session] } })
  await board.post(worker, 'dev', 'hello')

  titles[worker] = 'Fix the logout bug'
  served.titled(worker)

  expect(told.filter((event) => event.type === 'label.changed' && event.payload['kind'] === 'agent').map((event) => event.payload)).toEqual([
    { kind: 'agent', id: worker, label: 'Fix the login bug' },
    { kind: 'agent', id: worker, label: 'Fix the logout bug' },
  ])
})

async function filesOf(folder: string) {
  const entries = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile())
  return Object.fromEntries(await Promise.all(entries.map(async (entry) => [relative(folder, join(entry.parentPath, entry.name)), await readFile(join(entry.parentPath, entry.name), 'utf8')] as const)))
}

test("a Board read from another computer's files lists its threads, tasks, inbox, and schedules as that computer's cmod serve did", async () => {
  const { board, store, clock } = await boardOn({ sessions: { titleOf: () => undefined } })
  const root = await board.post(worker, 'dev', { text: 'checkout times out', labels: { kind: 'bug' } })
  await board.reply(lead, root.id, 'on it')
  const woken = await board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  const { task } = await board.tasksCreate(lead, 'work', 'migrate the schema')
  await board.post(worker, 'dev', 'ping @person')
  await board.schedule(lead, { re: woken.id }, { text: 'tick', every: '30m' })
  const copy = await mkdtemp(join(tmpdir(), 'cmod-board-copy-'))
  folders.push(copy)
  await cp(store, copy, { recursive: true })
  const kept = await filesOf(copy)

  const acted = { account: 'person', by: 'press' } as const
  const read = await readBoard({ store: copy, device, now: clock.now })

  expect(await read.threads(acted, {})).toEqual(await board.threads(you, {}))
  expect(await read.thread(acted, root.id, {})).toEqual(await board.thread(you, root.id))
  expect(await read.thread(acted, woken.id, {})).toEqual(await board.thread(you, woken.id))
  expect(await read.tasksList(acted, {})).toEqual(await board.tasksList(you, {}))
  expect((await read.tasksList(acted, {})).tasks.map((each) => each.id)).toEqual([task.id])
  expect(await read.inboxItems(acted, {})).toEqual(await board.inboxItems(you, {}))
  expect((await read.inboxItems(acted, {})).items).toHaveLength(1)
  expect(await read.schedules(acted, {})).toEqual(await board.schedules(you, {}))
  expect(await read.schedules(acted, {})).toHaveLength(1)
  expect(await filesOf(copy)).toEqual(kept)
  await read.close()
})

test('a Board read from files fires no schedule', async () => {
  const { board, store, clock } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  await board.schedule(lead, { re: root.id }, { text: 'tick', in: '5m' })
  const copy = await mkdtemp(join(tmpdir(), 'cmod-board-copy-'))
  folders.push(copy)
  await cp(store, copy, { recursive: true })
  const kept = await filesOf(copy)
  const read = await readBoard({ store: copy, device, now: clock.now })

  await clock.advance(10 * 60_000)

  const acted = { account: 'person', by: 'press' } as const
  expect((await read.thread(acted, root.id, {})).replies).toEqual([])
  expect(await read.schedules(acted, {})).toMatchObject([{ sent: 0, state: 'pending' }])
  expect(await filesOf(copy)).toEqual(kept)
  await read.close()
})

test('cmod board tasks lists each blocked task with who it waits on and why, as a person reads the listing', async () => {
  const { board, store } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  const home = await temporaryHome()

  const listed = await cmod(home, 'board', 'tasks', '--store', store, '--device', device, '--state', 'blocked', '--as', 'app+probe')

  expect([listed.exitCode, listed.stderr, listed.stdout]).toEqual([0, '', `#${task.id}  blocked   work  ship the release · jordan: which npm scope to publish under\n`])
})

test('cmod board tasks <channel> lists that channel\'s open tasks, as its help shows', async () => {
  const { board, store } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.tasksCreate(lead, 'home', 'water the plants')
  const home = await temporaryHome()

  const listed = await cmod(home, 'board', 'tasks', 'work', '--store', store, '--device', device, '--as', 'app+probe')

  expect([listed.exitCode, listed.stderr, listed.stdout]).toEqual([0, '', `#${task.id}  ready     work  ship the release\n`])
})

test("cmod board --store takes every query field of a read as --cli-input-json, and a flag overrides the same field", async () => {
  const { board, store } = await boardOn()
  await board.tasksCreate(lead, 'work', 'migrate the schema')
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  const home = await temporaryHome()

  const latest = await cmod(home, 'board', 'tasks', '--store', store, '--device', device, '--json', '--cli-input-json', '{"latest":true,"limit":5}', '--limit', '1', '--as', 'app+probe')
  const refused = await cmod(home, 'board', 'tasks', '--store', store, '--device', device, '--cli-input-json', '[1]', '--as', 'app+probe')

  expect([latest.exitCode, latest.stderr]).toEqual([0, ''])
  expect((JSON.parse(latest.stdout) as BoardTasks).tasks.map((each) => each.id)).toEqual([task.id])
  expect(refused.stderr).toBe('cmod board: --cli-input-json takes a JSON object of the query\'s fields, such as {"latest":true}, got: [1]\n')
})

test('the inbox answers only the fields asked for of each item, in the same order with the same counts, for an agent and for a person', async () => {
  const { board } = await boardOn()
  for (const title of ['first', 'second']) await board.post(lead, 'work', `@[person+${worker}] @[person] ${title} ${'long '.repeat(200)}`)

  const whole = await board.inboxItems(worker, {})
  const picked = await board.inboxItems(worker, { fields: ['thread', 'at', 'unread'] })
  const own = await board.inboxItems(you, {})
  const ownPicked = await board.inboxItems(you, { fields: ['thread', 'last.title'] })

  expect(whole.items).toHaveLength(2)
  expect(picked).toStrictEqual({ ...whole, items: whole.items.map(({ thread, at, unread }) => ({ thread, at, unread })) } as unknown as typeof picked)
  expect(ownPicked.items).toStrictEqual(own.items.map((item) => ({ thread: item['thread'], last: { title: (item['last'] as BoardMessage).title } })) as unknown as typeof ownPicked.items)
})

test("tasks answer only the fields asked for, a mod's tasks among them with their title, in the order and cursor of the whole answer", async () => {
  const asked: unknown[] = []
  const theirs = { id: 'inbox:7', channel: 'inbox:review', text: '**Approve** the <mark>plan</mark>', createdAt: '2000-01-01T00:00:00.000Z', task: { state: 'ready' } }
  const inbox: BoardPeer = { key: 'inbox:', name: 'inbox', call: async (_method, args) => (asked.push(args[1]), { tasks: [theirs], cursor: null }) }
  const { board } = await boardOn({ peers: async () => [inbox] })
  const { task } = await board.tasksCreate(lead, 'work', '## Ship the **release**')
  await board.tasksComplete(lead, task.id)

  const whole = await board.tasksList(lead, { state: 'all' })
  const picked = await board.tasksList(lead, { state: 'all', fields: ['id', 'title', 'task.closed.at', 'by.actor'] })

  const closed = whole.tasks[1]?.task as { readonly closed?: { readonly at: string } }
  expect(picked.tasks as unknown).toStrictEqual([
    { id: 'inbox:7', title: 'Approve the plan', task: {} },
    { id: task.id, title: 'Ship the release', task: { closed: { at: closed.closed?.at } }, by: { actor: `person+${lead}` } },
  ])
  expect(picked.cursor).toBe(whole.cursor)
  expect(asked).toEqual([{ state: 'all' }, { state: 'all' }])
})

test('every field of a whole task and inbox item can be asked for, and a name no record has, or no name, is refused', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', `@[person+${worker}] @[person] ship the release`)
  await board.reply(lead, task.id, 'today')
  const tasks = await board.tasksList(worker, {})
  const items = await board.inboxItems(worker, {})
  const own = await board.inboxItems(you, {})

  expect((await board.tasksList(worker, { fields: Object.keys(tasks.tasks[0] as object) })).tasks).toStrictEqual(tasks.tasks)
  for (const [reader, whole] of [[worker, items], [you, own]] as const) expect((await board.inboxItems(reader, { fields: Object.keys(whole.items[0] as object) })).items).toStrictEqual(whole.items)
  const refusal = (answer: Promise<unknown>) => answer.then(() => 'answered', (error: unknown) => (error as Error).message)
  expect(await refusal(board.tasksList(worker, { fields: ['txet'] }))).toMatch(/^fields: .*txet.* id, channel, /)
  expect(await refusal(board.tasksList(worker, { fields: [] }))).toMatch(/^fields: .* id, channel, /)
  expect(await refusal(board.inboxItems(worker, { fields: ['id', 'txet'] }))).toMatch(/^fields: .*txet.* id, thread, /)
  expect(await refusal(board.inboxItems(you, { fields: [] }))).toMatch(/^fields: .* id, thread, /)
})

test("a thread has one whole title, without Markdown or the agents it opens with, and a link to it shows that title's first 80 characters", async () => {
  const { board } = await boardOn()
  const long = `fix ${'the very '.repeat(12)}long line`
  const posts = ['## **Checkout** times out', `@[person+${worker}] & @[person+${lead}] ${long}`, '`tasks [<channel>]`, but only <mark>Done</mark> ones']
  const titles = ['Checkout times out', long, 'tasks [<channel>], but only Done ones']
  const roots = []
  for (const text of posts) roots.push(await board.post(lead, 'work', text))

  const answers = []
  for (const root of roots) answers.push(await board.reply(lead, root.id, `see #${root.id}`))

  expect(roots.map((root) => root.title)).toEqual(titles)
  expect(answers.map((answer) => [answer.title, answer.references[0]?.label])).toEqual(titles.map((title) => [title, title.slice(0, 80)]))
})

test('cmod board refuses fields without --json, and with it prints only those', async () => {
  const { board, store } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  const home = await temporaryHome()
  const read = (...args: string[]) => cmod(home, 'board', ...args, '--store', store, '--device', device, '--as', 'app+probe', '--cli-input-json', '{"fields":["id"]}')

  const [tasks, inbox, printed] = [await read('tasks'), await read('inbox'), await read('tasks', '--json')]

  expect([tasks.exitCode, inbox.exitCode, printed.exitCode, printed.stderr]).toEqual([1, 1, 0, ''])
  expect([tasks.stderr, inbox.stderr]).toEqual(['cmod board: fields shapes the JSON answer: add --json.\n', 'cmod board: fields shapes the JSON answer: add --json.\n'])
  expect((JSON.parse(printed.stdout) as BoardTasks).tasks as unknown).toStrictEqual([{ id: task.id }])
})

const inboxRule = [{ channels: [], labels: ['task.blocked=jordan'] }]

test('a saved view listed again checks only the posts of the thread that changed', async () => {
  const { board } = await boardOn()
  const rules = [{ channels: [], labels: ['cmodviewprobe'] }]
  const root = await board.post(lead, 'work', 'first')
  await board.post(lead, 'work', 'second')
  await board.post(lead, 'work', 'third')
  const checked = new Set<unknown>()
  Object.defineProperty(Object.prototype, 'cmodviewprobe', {
    configurable: true,
    get(this: unknown) {
      checked.add(this)
      return undefined
    },
  })
  try {
    await board.createChannel(lead, 'goals', { rules })
    await board.channels(you)
    const atFirst = checked.size
    checked.clear()
    await board.channels(you)
    await board.threads(you, { channel: 'goals' })
    const unchanged = checked.size
    await board.reply(lead, root.id, 'on it')
    checked.clear()
    await board.channels(you)

    expect([atFirst, unchanged, checked.size]).toEqual([3, 0, 2])
  } finally {
    delete (Object.prototype as unknown as Record<string, unknown>)['cmodviewprobe']
  }
})

test("a saved view takes a thread that gets its label, and drops one that loses it, is deleted, or whose channel is renamed, also after it was listed", async () => {
  const { board, clock } = await boardOn()
  await board.createChannel(lead, 'goals', { rules: [{ channels: ['work'], labels: ['status'] }] })
  const view = async () => {
    const row = (await board.channels(you)).channels.find((each) => each.path === 'goals')
    return [(await board.threads(you, { channel: 'goals' })).threads.map((each) => each.message.text), row?.lastIndex === undefined ? undefined : new Date(row.lastIndex).toISOString()]
  }
  const first = await board.post(lead, 'work', 'first')
  await clock.advance(1000)
  const second = await board.post(lead, 'work', 'second')
  const none = await view()
  await board.label(lead, first.id, { set: { status: 'on-track' } })
  await board.label(lead, second.id, { set: { status: 'on-track' } })
  const both = await view()
  await board.label(lead, second.id, { unset: ['status'] })
  const lost = await view()
  await board.delete(lead, first.id)
  const deleted = await view()
  await board.label(lead, second.id, { set: { status: 'at-risk' } })
  const back = await view()
  await board.renameChannel(lead, 'work', 'shop')
  const renamed = await view()

  expect([none, both, lost, deleted, back, renamed]).toEqual([
    [[], undefined],
    [['first', 'second'], second.createdAt],
    [['first'], first.createdAt],
    [[], undefined],
    [['second'], second.createdAt],
    [[], undefined],
  ])
})

test('an agent without a title is asked for its name once for all its posts, and a title it gets shows in the next answer', async () => {
  const asked: string[] = []
  const titles: Record<string, string> = {}
  const { board, served } = await boardOn({ sessions: { titleOf: (session) => (asked.push(session), titles[session]) } })
  const root = await board.post(worker, 'work', 'review the fix')
  for (let post = 0; post < 20; post += 1) await board.reply(worker, root.id, `note ${post}`)
  served.titled(worker)
  asked.length = 0
  await board.thread(you, root.id)
  await board.thread(you, root.id)
  const forTwentyOnePosts = asked.filter((session) => session === worker).length
  titles[worker] = 'Fix the login bug'
  served.titled(worker)

  const named = await board.thread(you, root.id)

  expect([forTwentyOnePosts, named.message.author.name]).toEqual([0, 'Fix the login bug'])
})

test('channels lists each channel by path with its last activity, counts, and a query channel with its rules', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', 'checkout times out')
  await clock.advance(1000)
  await board.reply(lead, root.id, 'on it')
  await board.post(lead, 'work', 'ship it')
  await board.createChannel(lead, 'view', { rules: [{ channels: ['dev'], labels: [] }] })
  const active = Date.parse('2026-12-11T09:00:01Z')

  expect((await board.channels(you)).channels).toEqual([
    { path: 'dev', lastIndex: active, messages: 2, threads: 1 },
    { path: 'view', rules: [{ channels: ['dev'], labels: [] }], lastIndex: active },
    { path: 'work', lastIndex: active, messages: 1, threads: 1 },
  ])
  expect((await board.channels(you, { prefix: 'w' })).channels.map((each) => each.path)).toEqual(['work'])
})

test('createChannel makes an empty channel once, and refuses a query channel on a taken path with 409 channel_exists', async () => {
  const { board } = await boardOn()

  const made = await board.createChannel(lead, 'ops')
  const again = await board.createChannel(lead, 'ops')
  await board.post(lead, 'dev', 'hello')
  const posted = await board.createChannel(lead, 'dev')

  expect([made, again.created, posted.created]).toEqual([{ channel: { path: 'ops', messages: 0, threads: 0 }, created: true }, false, false])
  expect((await board.channels(you)).channels.map((each) => each.path)).toEqual(['dev', 'ops'])
  await expect(board.createChannel(lead, 'dev', { rules: inboxRule })).rejects.toMatchObject({ data: { code: 'channel_exists', status: 409 } })
  await expect(board.createChannel(lead, 'ops', { rules: inboxRule })).rejects.toMatchObject({ data: { code: 'channel_exists', status: 409 } })
})

test('renaming a posted channel moves every thread of it, and renaming a query channel changes its path only', async () => {
  const { board } = await boardOn()
  const root = await board.post(worker, 'dev', 'checkout times out')
  const other = await board.post(worker, 'dev', 'second')
  await board.createChannel(lead, 'view', { rules: [{ channels: [], labels: [] }] })

  await board.renameChannel(lead, 'dev', 'platform')
  await board.renameChannel(lead, 'view', 'platform-view')
  await board.reply(lead, root.id, 'after the rename')

  expect((await board.thread(you, root.id)).message.channel).toBe('platform')
  expect((await board.thread(you, other.id)).message.channel).toBe('platform')
  expect((await board.threads(you, { channel: 'platform' })).threads).toHaveLength(2)
  expect((await board.threads(you, { channel: 'platform-view' })).threads).toHaveLength(2)
  expect((await board.channels(you)).channels.map((each) => each.path)).toEqual(['platform', 'platform-view'])
})

test('a rename survives a restart of the Board, and a path already taken is refused', async () => {
  const first = await boardOn()
  const root = await first.board.post(worker, 'dev', 'checkout times out')
  await first.board.post(worker, 'work', 'taken')
  await first.board.renameChannel(lead, 'dev', 'platform')
  await first.board.reply(lead, root.id, 'after the rename')

  const second = await boardOn({ store: first.store })

  expect((await second.board.thread(you, root.id)).message.channel).toBe('platform')
  expect((await second.board.thread(you, root.id)).replies).toHaveLength(1)
  await expect(second.board.renameChannel(lead, 'platform', 'work')).rejects.toMatchObject({ data: { code: 'channel_exists', status: 409 } })
  await expect(second.board.renameChannel(lead, 'missing', 'x')).rejects.toMatchObject({ data: { code: 'channel_not_found', status: 404 } })
})

test('archiving hides a channel from channels and keeps its threads, and unarchiving lists it again', async () => {
  const { board } = await boardOn()
  const root = await board.post(worker, 'boardtest', 'probe')

  await board.archiveChannel(lead, 'boardtest')

  expect((await board.channels(you)).channels).toEqual([])
  expect((await board.threads(you, { channel: 'boardtest' })).threads.map((each) => each.message.id)).toEqual([root.id])
  await board.unarchiveChannel(lead, 'boardtest')
  expect((await board.channels(you)).channels.map((each) => each.path)).toEqual(['boardtest'])
})

const talker = 'ag_qrstuvwxyzab'
const bystander = 'ag_mnopqrstuvwx'
const direct = `dm/${talker}`

test('a person and an agent write to each other in a direct message with no tag, and a mute does not stop it', async () => {
  const { board, clock, wakes } = await boardOn()
  const opened = await board.openDirect(you, { agent: talker })
  await board.inboxLevel(talker, direct, 'mute')
  await clock.advance(1_000)

  const asked = await board.post(you, direct, 'what is your plan?')
  const heard = wokenBy(wakes)
  const answered = await board.post(talker, direct, 'the plan is in the design')
  await clock.advance(1_000)
  const replied = await board.reply(talker, asked.id, 'and one more thing')

  expect(opened).toMatchObject({ path: direct, members: ['person', `person+${talker}`] })
  expect((await board.openDirect(you, { agent: talker })).members).toEqual(opened.members)
  expect(heard).toEqual([talker])
  expect(wokenBy(wakes)).toEqual([talker])
  expect((await board.threads(you, { unread: true })).threads.map((each) => each.message.id).sort()).toEqual([asked.id, answered.id].sort())
  expect((await board.inboxItems(you, {})).items).toHaveLength(2)
  expect(replied.re).toBe(asked.id)
  await board.post(talker, direct, 'ship it? @[person]')
  expect((await board.inboxItems(you, {})).items).toHaveLength(3)
})

test("a direct message lists for its two members alone, a search finds it, and a thread opens by its id for anyone", async () => {
  const { board } = await boardOn()
  await board.openDirect(you, { agent: talker })
  const said = await board.post(you, direct, 'the launch moves to friday')

  const rows = (as: string | null) => board.channels(as).then((page) => page.channels.map((each) => each.path))
  const events = (as: string | null) => board.poll(as, { last: 20 }).then((page) => page.events.some((event) => event.payload['channel'] === direct || event.message?.channel === direct))

  expect([await rows(you), await rows(talker), await rows(bystander)]).toEqual([[direct], [direct], []])
  expect((await board.threads(talker)).threads).toHaveLength(1)
  expect((await board.threads(bystander)).threads).toEqual([])
  expect((await board.threads(bystander, { text: 'friday' })).threads.map((each) => each.message.id)).toEqual([said.id])
  expect((await board.thread(bystander, said.id)).message.id).toBe(said.id)
  expect([await events(you), await events(talker), await events(bystander)]).toEqual([true, true, false])
  await expect(board.openDirect(bystander, { agent: talker })).rejects.toMatchObject({ data: { code: 'forbidden', status: 403 } })
  await expect(board.openDirect(you, { agent: 'cmod' })).rejects.toMatchObject({ data: { code: 'invalid_request' } })
})

test('openDirect with an agent type and a folder answers the direct message of the agent that type starts, and the first post wakes it', async () => {
  const started: string[] = []
  const { board, wakes } = await boardOn({ sessions: { agentOfType: async (agentType, cwd) => (started.push(`${agentType} in ${cwd}`), talker) } })

  const opened = await board.openDirect(you, { agentType: 'planner', cwd: '/work/app' })
  await board.post(you, opened.path, 'start with the plan')

  expect({ path: opened.path, started, woken: wokenBy(wakes) }).toEqual({ path: direct, started: ['planner in /work/app'], woken: [talker] })
  await expect(board.openDirect(you, { agentType: 'planner' })).rejects.toMatchObject({ data: { code: 'invalid_request' } })
})

test('a post lists an archived direct message again', async () => {
  const { board } = await boardOn()
  await board.openDirect(you, { agent: talker })
  await board.archiveChannel(you, direct)
  expect((await board.channels(you)).channels).toEqual([])

  await board.post(talker, direct, 'one more thing')

  expect((await board.channels(you)).channels.map((each) => each.path)).toEqual([direct])
  await board.archiveChannel(you, direct)
  expect((await board.openDirect(you, { agent: talker })).path).toBe(direct)
  expect((await board.channels(you)).channels.map((each) => each.path)).toEqual([direct])
})

test('with two questions open in a direct message, a message that names the first ends it alone, an empty list ends neither, and a reply under the second ends that one', async () => {
  const { board, clock } = await boardOn()
  await board.openDirect(you, { agent: talker })
  const first = await board.post(talker, direct, '@[person] ship it? #question')
  await clock.advance(1_000)
  const second = await board.post(talker, direct, '@[person] and the price? #question')
  await clock.advance(1_000)
  const open = async () => (await board.inboxItems(you, {})).items.filter((item) => item['question'] != null).map((item) => (item['post'] as BoardMessage).id).sort()

  await board.post(you, direct, { text: 'one note first', answers: [] })
  const both = await open()
  await board.post(you, direct, { text: 'yes', answers: [first.id] })
  const rest = await open()
  await clock.advance(1_000)
  await board.reply(you, second.id, '10 dollars')

  expect(both).toEqual([first.id, second.id].sort())
  expect(rest).toEqual([second.id])
  expect(await open()).toEqual([])
})

test("a channel an older cmod made under a path today's refuses, such as a thread id with #, lists and can be renamed, archived, and deleted by that path", async () => {
  const first = await boardOn()
  const root = await first.board.post(worker, 'dev', 'posted under a thread id')
  const stray = '#d784a290-3900-4af1-9c53-adf42b208f67-d'
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-stray-'))
  folders.push(store)
  await writeFiles(store, { [join('board', stray, `${root.id}.jsonl`)]: linesOf(first.database).replaceAll('"channel":"dev"', `"channel":"${stray}"`) })
  const { board } = await boardOn({ store })

  await board.archiveChannel(lead, stray)

  expect((await board.channels(you)).channels).toEqual([])
  await board.unarchiveChannel(lead, stray)
  await board.renameChannel(lead, stray, 'moved')
  expect((await board.channels(you)).channels.map((each) => each.path)).toEqual(['moved'])
  await board.deleteChannel(lead, 'moved')
  expect((await board.channels(you)).channels).toEqual([])
})

test('deleting a posted channel tombstones every message in it, and the channel is gone after a restart', async () => {
  const { board, store } = await boardOn()
  const root = await board.post(worker, 'scratch', { text: 'probe', labels: { kind: 'bug' } })
  const reply = await board.reply(lead, root.id, 'noted')
  const kept = await board.post(worker, 'dev', 'stays')

  await board.deleteChannel(lead, 'scratch')

  const restarted = (await boardOn({ store })).board
  for (const read of [board, restarted]) {
    expect((await read.thread(you, root.id)).message).toMatchObject({ deleted: true, text: '', labels: {} })
    expect((await read.thread(you, root.id)).replies[0]).toMatchObject({ id: reply.id, deleted: true, text: '' })
    expect((await read.channels(you)).channels.map((each) => each.path)).toEqual(['dev'])
    expect((await read.threads(you, {})).threads.map((each) => each.message.id)).toEqual([kept.id])
  }
})

test('deleting a query channel removes only the channel, and every thread it showed still reads in its own channel', async () => {
  const { board } = await boardOn()
  const dev = await board.post(worker, 'dev', 'checkout times out')
  const work = await board.post(lead, 'work', 'ship it')
  await board.createChannel(lead, 'view', { rules: [{ channels: [], labels: [] }] })
  expect((await board.threads(you, { channel: 'view' })).threads.map((each) => each.message.id).sort()).toEqual([dev.id, work.id].sort())

  await board.deleteChannel(lead, 'view')

  expect((await board.channels(you)).channels.map((each) => each.path)).toEqual(['dev', 'work'])
  expect((await board.thread(you, dev.id)).message).toMatchObject({ channel: 'dev', deleted: false, text: 'checkout times out' })
  expect((await board.thread(you, work.id)).message).toMatchObject({ channel: 'work', deleted: false, text: 'ship it' })
  expect((await board.threads(you, { channel: 'dev' })).threads).toHaveLength(1)
})

test('a post to a query channel is refused channel_is_query, and a post to a message id is refused channel_is_message', async () => {
  const { board } = await boardOn()
  const root = await board.post(worker, 'dev', 'checkout times out')
  await board.createChannel(lead, 'view', { rules: [{ channels: ['dev'], labels: [] }] })

  await expect(board.post(lead, 'view', 'hello')).rejects.toMatchObject({ message: 'view shows threads from other channels; post to one of them', data: { code: 'channel_is_query' } })
  await expect(board.tasksCreate(lead, 'view', 'a task')).rejects.toMatchObject({ data: { code: 'channel_is_query' } })
  await expect(board.post(lead, root.id, 'hello')).rejects.toMatchObject({ message: `${root.id} is a message; reply to it with cmod board reply ${root.id}`, data: { code: 'channel_is_message' } })
})

test('a query channel answers its rules: a task.blocked=jordan rule matches a thread blocked with --kind jordan', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  const other = await board.tasksCreate(lead, 'work', 'migrate the schema')
  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  await board.tasksBlock(lead, other.task.id, 'waiting on ops', { kind: 'ops' })
  await board.createChannel(lead, 'inbox', { rules: inboxRule })

  const found = await board.threads(you, { channel: 'inbox' })
  const asVercel = await board.threads(you, { label: 'board.task=blocked' })
  const words = await board.threads(you, { label: ['task.state=blocked', 'task.blocked=ops', `task.for=person+${lead}`] })

  expect(found.threads.map((each) => each.message.id)).toEqual([task.id])
  expect(asVercel.threads).toHaveLength(2)
  expect(words.threads.map((each) => each.message.id)).toEqual([other.task.id])
  expect((await board.channels(you)).channels.find((each) => each.path === 'inbox')).toMatchObject({ rules: inboxRule })
})

test('a reply by the person a task is blocked on leaves it ready and out of the task.blocked=jordan list, and a reply by a session leaves it blocked', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  const blockedOnJordan = async () => (await board.threads(you, { label: 'task.blocked=jordan' })).threads.map((each) => each.message.id)

  await board.reply(lead, task.id, 'I wonder too.')
  expect(await blockedOnJordan()).toEqual([task.id])
  await board.reply(you, task.id, '@cmodjs')

  expect((await board.thread(you, task.id)).message.task).toMatchObject({ state: 'ready', blocked: null })
  expect(await blockedOnJordan()).toEqual([])
})

test("a task blocked with kind jordan posts its question as a reply that mentions the person, so it reaches his inbox as that mention and no other item", async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  const other = await board.tasksCreate(lead, 'work', 'migrate the schema')

  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  await board.tasksBlock(lead, other.task.id, 'waiting on ops', { kind: 'ops' })

  const listed = await board.inboxItems(you, { unread: true })
  const replies = (await board.thread(you, task.id)).replies
  expect(listed.items.map((each) => each['id'])).toEqual([task.id])
  expect(listed.items[0]).toMatchObject({ reasons: ['mention'], unread: 1, unreadTask: null })
  expect(replies.map((reply) => [reply.text, reply.by.profile])).toEqual([['@[person] which npm scope to publish under', lead]])
  expect((await board.thread(you, other.task.id)).replies).toEqual([])
})

test("the inbox item of a task blocked on the person carries the post the block names, by default the question the block posts", async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.reply(lead, task.id, 'the options are scope A or scope B')
  await board.reply(lead, task.id, 'scope B costs nothing')
  const named = await board.tasksCreate(lead, 'work', 'migrate the schema')
  const proposal = await board.reply(lead, named.task.id, 'the proposal')
  await board.reply(lead, named.task.id, 'a later note')

  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  await board.tasksBlock(lead, named.task.id, 'approve the proposal', { kind: 'jordan', message: proposal.id })
  const items = (await board.inboxItems(you, {})).items

  const question = (await board.thread(you, task.id)).replies.find((reply) => reply.text.startsWith('@[person] '))
  expect(items.map((each) => [each['thread'], each['message']]).sort()).toEqual([[task.id, question?.id], [named.task.id, proposal.id]].sort())
  const third = await board.tasksCreate(lead, 'work', 'rotate the keys')
  await expect(board.tasksBlock(lead, third.task.id, 'again', { kind: 'jordan', message: 'missing-post' })).rejects.toMatchObject({ data: { code: 'message_not_found' } })
})

test("a reaction to a session's post reaches its inbox as an item with the reason reaction, wakes no session, and a reaction to one's own post reaches nothing", async () => {
  const { board, wakes } = await boardOn({ sessions: { runs: async () => true } })
  const post = await board.post(worker, 'dev', 'checkout times out')
  await board.react(worker, post.id, 'thumbs_up')
  await board.react(lead, post.id, 'tada')

  const page = await board.inboxItems(worker, {})

  expect(page.items).toMatchObject([{ thread: post.id, reasons: ['reaction'], unread: 1, unreadFrom: post.id }])
  expect(page).toMatchObject({ mentions: 0, unread: 1 })
  expect(wakes).toEqual([])
  expect((await board.inboxItems(lead, {})).items).toEqual([])
})

test("a reaction settles the reader's own row as a reply does, taking it back unsettles nothing, and it leaves every other reader's row unread", async () => {
  const { board } = await boardOn()
  const post = await board.post(lead, 'dev', `@[person+${worker}] ready for you`)
  const last = await board.reply(lead, post.id, `@[person+${worker}] and @[person+${other}] with the numbers`)
  const unread = async (reader: string) => (await board.inboxItems(reader, {})).items.map((item) => item['unread'])
  const before = await unread(worker)

  await board.react(worker, post.id, 'thumbs_up')
  const reacted = await unread(worker)
  await board.react(worker, post.id, 'thumbs_up', { remove: true })
  await board.reply(lead, last.id, `@[person+${worker}] one more thing`)

  expect([before, reacted, await unread(worker), await unread(other)]).toEqual([[2], [0], [1], [1]])
})

test('inbox done moves an item to the cleared list, newest first, and the next post that reaches the reader takes it back', async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const first = await board.post(lead, 'dev', `@[person+${worker}] first`)
  const second = await board.post(lead, 'dev', `@[person+${worker}] second`)
  await board.inboxDone(worker, first.id)
  await clock.advance(1000)
  await board.inboxDone(worker, second.id)

  const cleared = await board.inboxItems(worker, { cleared: true })
  await board.reply(lead, second.id, 'a post for no one')
  await board.reply(lead, first.id, `@[person+${worker}] one more`)

  expect(cleared.items).toMatchObject([{ thread: second.id, cleared: expect.any(String) }, { thread: first.id }])
  expect((await board.inboxItems(worker, { cleared: true })).items).toMatchObject([{ thread: second.id }])
  expect((await board.inboxItems(worker, {})).items).toMatchObject([{ thread: first.id, cleared: null }])
  await expect(board.inboxItems(worker, { cleared: true, saved: true })).rejects.toMatchObject({ data: { code: 'invalid_request' } })
})

test('inbox save keeps any thread to come back to, newest first, and unsave drops it', async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const plain = await board.post(lead, 'dev', 'nobody mentioned the reader here')
  const mentioned = await board.post(lead, 'dev', `@[person+${worker}] look`)
  const saved = await board.inboxSave(worker, plain.id)
  await clock.advance(1000)
  await board.inboxSave(worker, mentioned.id)
  await board.inboxSave(worker, mentioned.id)

  const listed = await board.inboxItems(worker, { saved: true })
  await board.inboxUnsave(worker, plain.id)

  expect(saved).toMatchObject({ thread: plain.id, saved: expect.any(String) })
  expect(listed.items).toMatchObject([{ thread: mentioned.id, saved: expect.any(String), reasons: ['mention'] }, { thread: plain.id, reasons: [] }])
  expect((await board.inboxItems(worker, { saved: true })).items).toMatchObject([{ thread: mentioned.id }])
  expect((await board.inboxItems(worker, {})).items).toMatchObject([{ thread: mentioned.id, saved: expect.any(String) }])
  await expect(board.inboxSave(worker, 'missing-thread')).rejects.toMatchObject({ data: { code: 'message_not_found' } })
})

test("inbox settings reads back the pause and the level of each channel the reader set", async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  expect(await board.inboxSettings(worker)).toEqual({ paused: null, levels: {}, threads: {} })
  const until = new Date(clock.now() + 3_600_000).toISOString()
  await board.inboxPause(worker, until)
  await board.inboxLevel(worker, 'dev', 'mute')
  await board.inboxLevel(worker, 'ops/', 'all')
  await board.inboxLevel(worker, 'www', 'mentions')

  expect(await board.inboxSettings(worker)).toEqual({ paused: until, levels: { dev: 'mute', 'ops/': 'all', www: 'mentions' }, threads: {} })
  await clock.advance(2 * 3_600_000)
  expect((await board.inboxSettings(worker)).paused).toBeNull()
})

test('inbox done removes an item until the next post that reaches the reader, and read, unread, and snooze keep their meanings', async () => {
  const { board, clock } = await boardOn()
  const task = await board.post(lead, 'work', '@[person] ship the release')
  const listed = async () => (await board.inboxItems(you, {})).items.map((each) => each['id'])

  await board.inboxMark(you, task.id)
  expect(await listed()).toEqual([task.id])
  await clock.advance(1_000)
  await board.inboxDone(you, task.id)
  expect(await listed()).toEqual([])
  await clock.advance(1_000)
  await board.reply(lead, task.id, 'a note for myself')
  expect(await listed()).toEqual([])
  await board.reply(lead, task.id, '@[person] any answer yet?')

  expect(await listed()).toEqual([task.id])
  await expect(board.inboxDone(you, 'missing-thread')).rejects.toMatchObject({ data: { code: 'message_not_found' } })
})

test('a task for a name that is no session id is refused, so no wake reads a session id with a space', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')

  await expect(board.tasksCreate(lead, 'work', { text: 'migrate the schema', for: `${worker} constructor` })).rejects.toMatchObject({ data: { code: 'invalid_request' } })
  await expect(board.tasksAssign(lead, task.id, `${worker} constructor`)).rejects.toMatchObject({ data: { code: 'invalid_request' } })
})

test('a reply sent twice with one id writes one message, and both calls answer its id', async () => {
  const { board } = await boardOn()
  const root = await board.post(lead, 'work', 'hello')

  const first = await board.reply(lead, root.id, { text: 'landed', id: 'one-key' })
  const second = await board.reply(lead, root.id, { text: 'landed', id: 'one-key' })

  expect(second.id).toBe(first.id)
  expect((await board.thread(you, root.id)).replies).toHaveLength(1)
})

test('a reply whose first answer passed its deadline tries again with the same id, answers the landed post, and the thread holds one copy', async () => {
  const { board } = await boardOn()
  const root = await board.post(lead, 'work', 'hello')
  let asked = 0
  const lossy = async (input: { readonly text: string; readonly id: string }) => {
    asked += 1
    const landed = await board.reply(lead, root.id, input)
    if (asked === 1) throw new Error('cmod/Board.reply passed its 30 s deadline')
    return landed
  }

  const answered = await retriedAfterDeadline(() => lossy({ text: 'landed', id: 'one-key' }))
  const read = await board.thread(you, root.id)

  expect(asked).toBe(2)
  expect(read.replies.map((reply) => reply.id)).toEqual([answered.id])
  await expect(retriedAfterDeadline(async () => Promise.reject(new Error('refused')))).rejects.toThrow('refused')
})

test("a command an app's account runs reads a thread and marks nothing read for the person", async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const posted = await cmodInTerminal(home, 'board', 'post', 'probe', 'hello', '--json')
  const { id } = JSON.parse(posted.output.slice(posted.output.indexOf('{'))) as { readonly id: string }
  await startCmodWith(home, { CLAUDE_CODE_SESSION_ID: 'lead' }, 'board', 'reply', id, 'from an agent').done

  const read = await startCmodWith(home, { CMOD_AS: 'app+herdr' }, 'board', 'read', id).done
  const made = await startCmodWith(home, { CMOD_AS: 'app+herdr' }, 'board', 'post', 'probe', 'from the app', '--json').done
  serving.child.kill()
  await serving.child.exited

  expect([read.exitCode, read.stderr]).toEqual([0, ''])
  expect((JSON.parse(made.stdout) as { readonly by: { readonly actor: string } }).by.actor).toBe('app+herdr')
})

test("a script with no session is refused and works with --as, and a typed command is the person's", async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()

  const unnamed = await cmod(home, 'board', 'post', 'probe', 'from a script')
  const named = await cmod(home, 'board', 'post', 'probe', 'from a script', '--as', 'app+probe', '--json')
  const typed = await cmodInTerminal(home, 'board', 'post', 'probe', 'typed', '--json')
  serving.child.kill()
  await serving.child.exited

  expect([unnamed.exitCode, named.exitCode, typed.exitCode]).toEqual([1, 0, 0])
  expect(unnamed.stderr).toContain('Say who does this')
  expect([named.stdout, typed.output.slice(typed.output.indexOf('{'))].map((printed) => (JSON.parse(printed) as { readonly by: { readonly actor: string } }).by.actor)).toEqual(['app+probe', 'person'])
})

test('cmod board --as runs a command as a test user that accounts create made, and the real Board holds none of it', async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: lead }, 'board', ...args)
  await as('post', 'probe', 'real')

  const made = await as('accounts', 'create', 'agent-run')
  const posted = await as('post', 'probe', 'tried', '--as', 'test+agent-run')
  const tried = await as('read', 'probe', '--as', 'test+agent-run')
  const real = await as('read', 'probe')
  const listed = await as('accounts', 'list')
  const asPerson = await as('read', '--as', 'person')
  const removed = await as('accounts', 'delete', 'agent-run')
  serving.child.kill()
  await serving.child.exited

  expect([made, posted, tried, real, listed, removed].map((run) => [run.exitCode, run.stderr])).toEqual(Array.from({ length: 6 }, () => [0, '']))
  expect(tried.stdout).toContain('tried')
  expect(tried.stdout).toContain('real')
  expect(real.stdout).not.toContain('tried')
  expect(listed.stdout).toContain('test+agent-run')
  expect(asPerson.stderr).toContain('--as takes a test user or an app')
  expect(existsSync(join(storeFolder({ HOME: home }), 'test-users', 'agent-run'))).toBe(false)
})

const pictureOf = (width: number, height: number): Buffer => {
  const row = Buffer.alloc(1 + width)
  for (let x = 0; x < width; x += 1) row[1 + x] = (x >> 3) & 255
  const crc = (kind: string, data: Buffer) => {
    const out = Buffer.alloc(4)
    out.writeUInt32BE(Bun.hash.crc32(Buffer.concat([Buffer.from(kind), data])) >>> 0)
    return out
  }
  const chunk = (kind: string, data: Buffer) => Buffer.concat([Buffer.from(Uint32Array.of(data.length).buffer).reverse(), Buffer.from(kind), data, crc(kind, data)])
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 0, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0))])
}

const widthOf = async (bytes: Uint8Array | string) => (await new Bun.Image(typeof bytes === 'string' ? new Uint8Array(Buffer.from(bytes, 'base64')) : new Uint8Array(bytes)).metadata()).width

const fakeR2 = () => {
  const kept = new Map<string, Buffer>()
  const repository: BoardRepository = {
    write: async (name, path) => void kept.set(name, await readFile(path)),
    read: async (name, path) => {
      const found = kept.get(name)
      if (found === undefined) throw new Error(`R2 holds no ${name}`)
      await writeFile(path, found)
    },
    list: async (prefix) => [...kept.keys()].filter((name) => name.startsWith(prefix)),
    delete: async (names) => {
      for (const name of names) kept.delete(name)
    },
  }
  return { kept, repository }
}

const until = async (check: () => boolean) => {
  for (let tries = 0; tries < 400 && !check(); tries += 1) await Bun.sleep(5)
}

test('a picture posted becomes two WebP files made at once: the full one of at most 2,576 px in a file of the computer that posted it, the small one of at most 1,000 px in R2, and nothing of it in the database', async () => {
  const r2 = fakeR2()
  const { board, store, database } = await boardOn({ repository: r2.repository })

  const posted = await board.upload(worker, { data: pictureOf(5120, 3000).toString('base64'), name: 'after.png' })
  await until(() => r2.kept.has(`board/${posted.id}`))
  const downloaded = await board.download(lead, posted.id)
  const stored = database.get<{ attachment: BoardAttachment; data?: string }>(`a/${posted.id}`)

  expect([posted.type, posted.name, await widthOf(downloaded.data), downloaded.size]).toEqual(['image/webp', 'after.png', 2576, posted.size])
  expect(posted.size).toBe((await readFile(join(store, 'attachments', posted.id))).length)
  expect(await widthOf(r2.kept.get(`board/${posted.id}`) as Buffer)).toBe(1000)
  expect(stored?.body.data).toBeUndefined()
  expect(existsSync(join(store, 'attachments', `${posted.id}.small`))).toBe(false)
})

test('a picture of another computer opens from that computer in full, and as its small copy from R2 when that computer does not answer within 1 s, and the computer that opens it keeps nothing', async () => {
  const r2 = fakeR2()
  let reached = false
  let answer: () => Promise<Buffer | undefined> = async () => undefined
  const { mac, devbox, clock, sync } = await linkedDevices({}, {}, { mac: { repository: r2.repository }, devbox: { repository: r2.repository, fetchFull: () => answer() } })
  const posted = await mac.board.upload(worker, { data: pictureOf(5120, 3000).toString('base64'), name: 'after.png' })
  await until(() => r2.kept.has(`board/${posted.id}`))
  sync()
  const waited = async <Answer,>(reading: Promise<Answer>) => {
    const done = { is: false }
    void reading.finally(() => void (done.is = true))
    while (!done.is) {
      await Bun.sleep(1)
      await clock.advance(1000)
    }
    return reading
  }

  answer = async () => Buffer.from((await mac.board.download(worker, posted.id)).data, 'base64')
  const near = await devbox.board.download(lead, posted.id)
  answer = () => new Promise(() => void (reached = true))
  const silent = await waited(devbox.board.download(lead, posted.id))

  expect([await widthOf(near.data), await widthOf(silent.data), reached]).toEqual([2576, 1000, true])
  expect(await readdir(join(devbox.store, 'attachments')).catch(ifMissing([] as string[]))).toEqual([])
})

test('a picture full version more than a month old is deleted by the daily upkeep, and the picture then opens as its small copy', async () => {
  const r2 = fakeR2()
  const { board, store, clock } = await boardOn({ repository: r2.repository })
  const posted = await board.upload(worker, { data: pictureOf(3000, 2000).toString('base64'), name: 'old.png' })
  await until(() => r2.kept.has(`board/${posted.id}`))

  await clock.advance(29 * 86_400_000)
  const young = existsSync(join(store, 'attachments', posted.id))
  await clock.advance(3 * 86_400_000)
  const opened = await board.download(lead, posted.id)

  expect([young, existsSync(join(store, 'attachments', posted.id)), await widthOf(opened.data)]).toEqual([true, false, 1000])
})

const withoutBytes = (database: Database, id: string) => (database.get<{ data?: string }>(`a/${id}`)?.body.data === undefined)

test('a picture stored in the database by an older cmod gets its full and small versions from the daily upkeep, and its document loses the bytes only on the computer that posted it', async () => {
  const r2 = fakeR2()
  const { board, store, database, clock } = await boardOn({ repository: r2.repository })
  const old = async (id: string) => {
    const attachment = { id, name: 'old.png', type: 'image/png', size: 1 }
    database.put({ id: `a/${id}`, body: { attachment, data: pictureOf(4000, 2500).toString('base64') }, base: null })
  }
  const mine = '6649fe37-f00000000000000000000000000000001'
  const theirs = 'abcdef12-f00000000000000000000000000000002'
  await old(mine)
  await old(theirs)
  await board.post(worker, 'dev', { text: 'old shots', attachments: [mine, theirs] })

  await clock.advance(10_000)
  await until(() => r2.kept.has(`board/${mine}`) && r2.kept.has(`board/${theirs}`) && withoutBytes(database, mine))

  expect([await widthOf(r2.kept.get(`board/${mine}`) as Buffer), await widthOf(r2.kept.get(`board/${theirs}`) as Buffer)]).toEqual([1000, 1000])
  expect([await widthOf(await readFile(join(store, 'attachments', mine))), existsSync(join(store, 'attachments', theirs))]).toEqual([2576, false])
  expect([withoutBytes(database, mine), withoutBytes(database, theirs)]).toEqual([true, false])
  expect(database.get<{ attachment: { type: string } }>(`a/${mine}`)?.body.attachment.type).toBe('image/webp')
  expect(await widthOf((await board.download(lead, mine)).data)).toBe(2576)
  expect((await board.download(lead, theirs)).data).toBe(pictureOf(4000, 2500).toString('base64'))
})

test('an old picture document keeps its bytes when its small copy does not read back from R2, and the log names the picture', async () => {
  const r2 = fakeR2()
  const down: BoardRepository = { ...r2.repository, write: async () => Promise.reject(new Error('R2 is not there')), read: async () => Promise.reject(new Error('R2 is not there')) }
  const reports: unknown[] = []
  const { database, clock } = await boardOn({ repository: down, report: (error) => void reports.push(error) })
  const id = '6649fe37-f00000000000000000000000000000003'
  database.put({ id: `a/${id}`, body: { attachment: { id, name: 'old.png', type: 'image/png', size: 1 }, data: pictureOf(4000, 2500).toString('base64') }, base: null })

  await clock.advance(10_000)
  await until(() => reports.some((each) => String(each instanceof Error ? each.message : each).includes(id)))

  expect(withoutBytes(database, id)).toBe(false)
})

test('one old picture document that R2 cannot read back keeps its bytes and the log names it, and the pictures after it still lose theirs', async () => {
  const r2 = fakeR2()
  const stuck = '6649fe37-f00000000000000000000000000000006'
  const fine = '6649fe37-f00000000000000000000000000000007'
  r2.kept.set(`board/${stuck}`, pictureOf(1000, 600))
  const flaky: BoardRepository = { ...r2.repository, read: async (name, path) => (name.endsWith(stuck) ? Promise.reject(new Error('R2 timed out')) : r2.repository.read(name, path)) }
  const reports: string[] = []
  const { database, clock } = await boardOn({ repository: flaky, report: (error) => void reports.push(String(error instanceof Error ? error.message : error)) })
  for (const id of [stuck, fine]) database.put({ id: `a/${id}`, body: { attachment: { id, name: 'old.png', type: 'image/png', size: 1 }, data: pictureOf(3000, 2000).toString('base64') }, base: null })

  await clock.advance(10_000)
  await until(() => withoutBytes(database, fine) && reports.length > 0)

  expect([withoutBytes(database, stuck), reports.some((each) => each.includes(stuck))]).toEqual([false, true])
})

test('a picture document of more than a month ago loses its bytes once its small copy reads back from R2, and no full version is made', async () => {
  const r2 = fakeR2()
  const { board, store, database, clock } = await boardOn({ repository: r2.repository })
  const id = '6649fe37-f00000000000000000000000000000004'
  database.put({ id: `a/${id}`, body: { attachment: { id, name: 'old.png', type: 'image/png', size: 1 }, data: pictureOf(4000, 2500).toString('base64') }, base: null })
  await board.post(worker, 'dev', { text: 'a month ago', attachments: [id] })

  await clock.advance(32 * 86_400_000)
  await until(() => withoutBytes(database, id))

  expect(existsSync(join(store, 'attachments', id))).toBe(false)
  expect(await widthOf((await board.download(lead, id)).data)).toBe(1000)
})

test('each upkeep ends by asking the database to compact, after the old pictures lost their bytes', async () => {
  const r2 = fakeR2()
  const { database, clock } = await boardOn({ repository: r2.repository, compact: () => void compacted.push(withoutBytes(database, id)) })
  const compacted: boolean[] = []
  const id = '6649fe37-f00000000000000000000000000000005'
  database.put({ id: `a/${id}`, body: { attachment: { id, name: 'old.png', type: 'image/png', size: 1 }, data: pictureOf(3000, 2000).toString('base64') }, base: null })

  await clock.advance(10_000)
  await until(() => compacted.length > 0)

  expect(compacted).toEqual([true])
})

test('a small copy that R2 did not take before cmod stopped is sent by the next start', async () => {
  const r2 = fakeR2()
  const down: BoardRepository = { ...r2.repository, write: async () => Promise.reject(new Error('R2 is not there')) }
  const first = await boardOn({ repository: down, report: () => undefined })
  const posted = await first.board.upload(worker, { data: pictureOf(3000, 2000).toString('base64'), name: 'late.png' })
  await Bun.sleep(20)
  expect(r2.kept.size).toBe(0)

  const second = await boardOn({ store: first.store, repository: r2.repository })
  await second.clock.advance(10_000)
  await until(() => r2.kept.has(`board/${posted.id}`))

  expect(await widthOf(r2.kept.get(`board/${posted.id}`) as Buffer)).toBe(1000)
})

const unreadOf = async (board: Board, as: string | null, id: string) => (await board.thread(as, id)).unread

const inboxIds = async (board: Board, as: string | null) => (await board.inboxItems(as, { unread: true })).items.map((item) => item.id)

test('a person and a session that open a post read that post alone, in a thread that never reached their inbox', async () => {
  const { board } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'plan' })
  const first = await board.reply(lead, root.id, 'one')
  const second = await board.reply(lead, root.id, 'two')

  const marked = [await board.inboxMark(worker, first.id), await board.inboxMark(you, second.id)]

  expect([marked, await unreadOf(board, worker, root.id), await unreadOf(board, you, root.id)]).toEqual([[null, null], [root.id, second.id], [root.id, first.id]])
})

const readers = [
  { named: 'a session', reader: worker, tag: `@[person+${worker}]` },
  { named: 'a person', reader: you, tag: '@person' },
]

test.each(readers)('$named that marks a thread, catches up, or marks all reads every unread post of those threads, and a post marked unread is unread again with every later one', async ({ reader, tag }) => {
  const { board } = await boardOn()
  const threadOf = async (text: string) => {
    const root = await board.post(lead, 'work', { text: `${text} ${tag}` })
    return [root.id, (await board.reply(lead, root.id, `${text} again`)).id] as const
  }
  const [a, b, c] = [await threadOf('a'), await threadOf('b'), await threadOf('c')]

  await board.inboxMark(reader, a[0])
  const marked = [await unreadOf(board, reader, a[0]), await unreadOf(board, reader, b[0])]
  await board.inboxCatchUp(reader)
  await board.inboxCatchUp(reader)
  const caughtUp = await unreadOf(board, reader, b[0])
  await board.inboxMarkAll(reader)
  const all = await unreadOf(board, reader, c[0])
  await board.inboxMark(reader, a[1], { unread: true })
  const again = await unreadOf(board, reader, a[0])

  expect([marked, caughtUp, all, again]).toEqual([[[], [...b]], [], [], [a[1]]])
})

test.each(readers)('a reply and a reaction of $named settle the row and read nothing, and a reader is never behind on their own posts', async ({ reader, tag }) => {
  const { board } = await boardOn()
  const replied = await board.post(lead, 'work', { text: `look ${tag}` })
  const unopened = await board.reply(lead, replied.id, `more ${tag}`)
  const reacted = await board.post(lead, 'work', { text: `and ${tag}` })

  await board.reply(reader, replied.id, 'on it')
  await board.react(reader, reacted.id, 'thumbs_up')

  expect(await inboxIds(board, reader)).toEqual([])
  expect([await unreadOf(board, reader, replied.id), await unreadOf(board, reader, reacted.id)]).toEqual([[replied.id, unopened.id], [reacted.id]])
})

test('a post opened or handed over in a message is read, and its row stays in Unread', async () => {
  const { board, served } = await boardOn()
  const handed = await board.post(lead, 'work', { text: `look @[person+${worker}]` })
  const opened = await board.post(lead, 'work', { text: 'plan' })
  const reply = await board.reply(lead, opened.id, `see @[person+${worker}]`)

  served.intake(worker, handed.id, 'look')
  served.answering(worker, ['look'])
  const held = await unreadOf(board, worker, handed.id)
  served.answering(worker, [])
  await board.inboxMark(worker, reply.id)

  expect([held, await unreadOf(board, worker, handed.id), await unreadOf(board, worker, opened.id)]).toEqual([[handed.id], [], [opened.id]])
  expect((await inboxIds(board, worker)).sort()).toEqual([handed.id, opened.id].sort())
})

test('the threads with a post the reader has not read are the ones they posted in, were tagged in, or follow', async () => {
  const { board } = await boardOn()
  const posted = await board.post(worker, 'work', { text: 'mine' })
  await board.reply(lead, posted.id, 'answered')
  const tagged = await board.post(lead, 'work', { text: `for @[person+${worker}]` })
  const followed = await board.post(lead, 'work', { text: 'release notes' })
  await board.inboxFollow(worker, followed.id)
  await board.post(lead, 'work', { text: 'none of theirs' })
  const listed = async () => (await board.threads(worker, { unread: true })).threads.map((each) => each.message.id).sort()

  const before = await listed()
  for (const root of [posted, tagged, followed]) await board.inboxMark(worker, root.id)

  expect([before, await listed()]).toEqual([[posted.id, tagged.id, followed.id].sort(), []])
})

test('an empty unread inbox names each thread of yours that waits at triage', async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (session: string) => async (...args: string[]) => (await cmodWith(home, { CLAUDE_CODE_SESSION_ID: session }, 'board', ...args)).stdout
  const file = async (session: string, title: string, stage: string, ...more: string[]) => (JSON.parse(await as(session)('tasks', 'create', 'work', title, '--label', `stage=${stage}`, ...more, '--json')) as { task: { id: string } }).task.id
  const unread = () => as(worker)('inbox', '--unread')

  const others = await file(lead, 'the lead files its own', 'triage', '--for', lead)
  await file(lead, 'the lead files one for nobody', 'triage')
  await file(worker, 'the worker files one for later', 'backlog', '--for', worker)
  await file(worker, 'the worker files one that waits', 'triage', '--for', worker, '--blocked-by', others)
  const before = await unread()
  const assigned = await file(worker, 'the worker files one for itself', 'triage', '--for', worker)
  const one = await unread()
  const unassigned = await file(worker, 'the worker files one for nobody', 'triage')
  const two = await unread()
  const page = JSON.parse(await as(worker)('inbox', '--unread', '--json')) as Record<string, unknown>
  serving.child.kill()
  await serving.child.exited

  expect(before).toBe('nothing reached you\n')
  expect(one).toBe(`nothing reached you\n1 thread of yours waits at triage:\n#${assigned}  ready     work  the worker files one for itself\n`)
  expect(two).toBe(`nothing reached you\n2 threads of yours wait at triage:\n#${assigned}  ready     work  the worker files one for itself\n#${unassigned}  ready     work  the worker files one for nobody\n`)
  expect(Object.keys(page).sort()).toEqual(['items', 'mentions', 'older', 'questions', 'unread'])
})

test("cmod board read prints each reply under the post it answers, three levels deep, and reads what it printed", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/${worker}.jsonl`]: '' })
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (session: string) => async (...args: string[]) => (await cmodWith(home, { CLAUDE_CODE_SESSION_ID: session }, 'board', ...args)).stdout
  const write = async (...args: string[]) => (JSON.parse(await as(lead)(...args, '--json')) as BoardMessage).id
  await as(worker)('inbox')
  const root = await write('post', 'work', `plan @[person+${worker}]`)
  const a = await write('reply', root, 'a')
  const b = await write('reply', a, 'b')
  const c = await write('reply', b, 'c')
  const d = await write('reply', c, 'd')
  const e = await write('reply', root, 'e')
  const unread = async (...range: string[]) => (JSON.parse(await as(worker)('read', root, ...range, '--json')) as BoardThread).unread

  const all = await unread('--limit', '1')
  const rest = await unread('--limit', '1')
  const text = await as(worker)('read', root)
  const printed = text.split('\n').flatMap((line) => {
    const head = /^( *(?:↳ )?)#(\S+).*?( · answers #\S+)?$/.exec(line)
    return head === null ? [] : [`${head[1]}#${head[2]}${head[3] ?? ''}`]
  })
  const left = await unread()
  const row = JSON.parse(await as(worker)('inbox', '--unread', '--json')) as BoardInboxPage
  serving.child.kill()
  await serving.child.exited

  expect(text).toContain(' · now')
  expect([all, rest, left]).toEqual([[root, a, b, c, d, e], [a, b, c, d], []])
  expect(printed).toEqual([`#${root}`, `  ↳ #${a}`, `      ↳ #${b}`, `          ↳ #${c}`, `          ↳ #${d} · answers #${c}`, `  ↳ #${e}`])
  expect(row.items.map((item) => item.id)).toEqual([root])
})

test('at the first start everything read before it stays read, except the posts an inbox lists as unread, and the next start gives the same', async () => {
  const first = await boardOn()
  const root = await first.board.post(lead, 'dev', 'plan')
  const listed = await first.board.reply(lead, root.id, `one @[person+${worker}]`)
  await first.board.reply(lead, root.id, 'two')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-files-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', `${root.id}.jsonl`), linesOf(first.database))
  await mkdir(join(store, 'inbox'), { recursive: true })
  await writeFile(join(store, 'inbox', `person+${worker}.jsonl`), `${JSON.stringify({ type: 'item.arrived', thread: root.id, message: listed.id, reasons: ['mention'], at: listed.createdAt })}\n`)

  const { board } = await boardOn({ store })
  const later = await board.reply(lead, root.id, 'three')
  const again = await boardOn({ store })

  expect([await unreadOf(board, worker, root.id), await unreadOf(board, you, root.id)]).toEqual([[listed.id, later.id], [later.id]])
  expect([await unreadOf(again.board, worker, root.id), await unreadOf(again.board, you, root.id)]).toEqual([[listed.id, later.id], [later.id]])
})

test("a post a second computer wrote before this one began and copied here after it is unread, and an older cmod's read mark reads no post", async () => {
  const devbox = await boardOn({ device: devboxDevice })
  const early = await devbox.board.post(lead, 'dev', 'early')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-'))
  folders.push(store)
  const copied = openStore(join(store, 'cmod.sqlite'))
  replicate(devbox.database, copied.create({ name: boardDatabase, isReplicated: true }))
  copied.close()
  const late = await devbox.board.post(lead, 'dev', 'late')
  const mac = await boardOn({ store })
  createStream(devbox.database, devboxDevice).append('r', [{ type: 'item.read', thread: late.id, through: late.id, actor: 'person', at: late.createdAt }])

  replicate(devbox.database, mac.database)

  expect([await unreadOf(mac.board, you, early.id), await unreadOf(mac.board, you, late.id)]).toEqual([[], [late.id]])

  const fresh = await boardOn({ device: 'f0e1d2c3b4a5968778695a4b3c2d1e0f' })
  replicate(fresh.database, mac.database)

  expect([await unreadOf(mac.board, you, early.id), await unreadOf(mac.board, you, late.id)]).toEqual([[], [late.id]])
})

test("the posts of one computer that reach a third through a second arrive in the order of their numbers, with the link cut and restored halfway", async () => {
  const mac = await boardOn()
  const devbox = await boardOn({ device: devboxDevice })
  const third = await boardOn({ device: 'f0e1d2c3b4a5968778695a4b3c2d1e0f' })
  const root = await mac.board.post(lead, 'dev', 'one')
  const written = (database: Database) => database.changes().flatMap(({ document }) => (document.id.startsWith('e/') && deviceOfKey(document.id) === device ? [parseInt(document.id.slice(document.id.lastIndexOf('/') + 1), 36)] : []))
  const held: number[][] = []
  const carry = (isLinked: boolean) => {
    replicate(mac.database, devbox.database)
    if (isLinked) replicate(devbox.database, third.database)
    held.push(written(third.database))
  }

  await mac.board.reply(lead, root.id, 'two')
  carry(true)
  await mac.board.reply(lead, root.id, 'three')
  carry(false)
  await mac.board.reply(lead, root.id, 'four')
  carry(true)

  const all = written(mac.database)
  expect(all).toEqual([...all].sort((one, other) => one - other))
  expect(held).toEqual([all.slice(0, 2), all.slice(0, 2), all])
})

test("an agent's post that tags the person with #question waits on them, with the post and since when, and their answer ends it and wakes the agent once", async () => {
  const { board, clock, wakes } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'the checkout design' })
  await clock.advance(1_000)
  const asked = await board.reply(worker, root.id, '@[person] ship it today? #question')
  await clock.advance(1_000)
  await board.reply(worker, root.id, 'the build is green')

  const waiting = await board.inboxItems(you, { unread: true })
  expect(waiting).toMatchObject({ questions: 1, items: [{ thread: root.id, why: 'question', isUnread: true, post: { id: asked.id }, question: { label: 'question', since: asked.createdAt } }] })
  await board.react(you, asked.id, 'thumbs_up')
  expect((await board.inboxItems(you, { unread: true })).items).toMatchObject([{ why: 'question', isUnread: true }])

  wakes.length = 0
  await board.reply(you, root.id, 'yes')
  expect((await board.inboxItems(you, {})).items).toMatchObject([{ thread: root.id, why: 'tag', question: null, isUnread: true }])
  expect(wakes.filter((wake) => wake.session === worker)).toHaveLength(1)
})


const clearedQuestion = async (board: Board, clock: ReturnType<typeof fakeClock>, root: string, text = '@[person] ship it today? #question') => {
  const asked = await board.reply(worker, root, text)
  await clock.advance(1_000)
  await board.inboxDone(you, root)
  await clock.advance(1_000)
  return asked
}

test('Done on an open question takes it out of Unread and the count of questions, goes to Done as any item does, and leaves its task waiting and its agent asleep', async () => {
  const { board, clock, wakes } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await clock.advance(1_000)
  const asked = await board.reply(lead, task.id, '@[person] which scope? #question')
  const before = await board.inboxItems(you, { unread: true })
  wakes.length = 0

  await board.inboxDone(you, task.id)

  expect(before).toMatchObject({ questions: 1 })
  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ questions: 0, items: [] })
  expect((await board.inboxItems(you, {})).items).toEqual([])
  expect((await board.inboxItems(you, { cleared: true })).items).toMatchObject([{ thread: task.id, why: 'question', isUnread: false, post: { id: asked.id }, question: { label: 'question', since: asked.createdAt } }])
  expect((await board.thread(you, task.id)).message.task).toMatchObject({ state: 'waiting', blockedBy: [{ kind: 'person' }] })
  expect((await board.tasksList(you, { blockedBy: 'person' })).tasks.map((each) => each.id)).toEqual([task.id])
  expect(wakes).toEqual([])
})

test('a question asked after Done, or a block on the person, brings the item back to Unread at the newer one', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'the checkout design' })
  await clock.advance(1_000)
  await clearedQuestion(board, clock, root.id)

  const newer = await board.reply(worker, root.id, '@[person] and the refund? #question')

  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ questions: 1, items: [{ thread: root.id, why: 'question', isUnread: true, post: { id: newer.id }, question: { since: newer.createdAt } }] })
})

test('a tag that asks nothing brings a cleared question back as a tag, with the question still named and out of the count of questions', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'the checkout design' })
  await clock.advance(1_000)
  const asked = await clearedQuestion(board, clock, root.id)

  const tag = await board.reply(worker, root.id, '@[person] the build is green')

  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ questions: 0, mentions: 1, items: [{ thread: root.id, why: 'tag', isUnread: true, post: { id: tag.id }, question: { since: asked.createdAt } }] })
})

test('a reply that tags nobody brings a cleared question back only in a thread the person follows', async () => {
  const { board, clock } = await boardOn()
  const followed = await board.post(worker, 'dev', { text: 'the checkout design' })
  const other = await board.post(worker, 'dev', { text: 'the refund design' })
  await clock.advance(1_000)
  await board.inboxFollow(you, followed.id)
  await clock.advance(1_000)
  await clearedQuestion(board, clock, followed.id)
  await clearedQuestion(board, clock, other.id)

  const reply = await board.reply(worker, followed.id, 'still working')
  await board.reply(worker, other.id, 'still working')

  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ questions: 0, unread: 1, items: [{ thread: followed.id, why: 'follow', isUnread: true, post: { id: reply.id } }] })
  expect((await board.inboxItems(you, { cleared: true })).items).toMatchObject([{ thread: other.id, why: 'question', isUnread: false }])
})

test('the Unread act puts a cleared question back, and the answer of the person ends it for good', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'the checkout design' })
  await clock.advance(1_000)
  await clearedQuestion(board, clock, root.id)

  await board.inboxMark(you, root.id, { unread: true })
  const back = await board.inboxItems(you, { unread: true })
  await clock.advance(1_000)
  await board.inboxDone(you, root.id)
  await clock.advance(1_000)
  await board.reply(you, root.id, 'yes')

  expect(back).toMatchObject({ questions: 1, items: [{ thread: root.id, why: 'question', isUnread: true }] })
  expect((await board.inboxItems(you, { cleared: true })).items).toMatchObject([{ thread: root.id, question: null, isUnread: false }])
  expect((await board.inboxItems(you, { unread: true })).items).toEqual([])
})

test('Done takes two open questions of one thread out of Unread together, and a third asked after it is the only one that counts', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'the checkout design' })
  await clock.advance(1_000)
  await board.reply(worker, root.id, '@[person] ship it today? #question')
  await clock.advance(1_000)
  await board.reply(lead, root.id, '@[person] and the refund? #question')
  await clock.advance(1_000)

  await board.inboxDone(you, root.id)
  const done = await board.inboxItems(you, { unread: true })
  await clock.advance(1_000)
  const third = await board.reply(worker, root.id, '@[person] one more? #question')

  expect(done).toMatchObject({ questions: 0, items: [] })
  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ questions: 1, items: [{ thread: root.id, post: { id: third.id } }] })
})

test('a question marked done on one computer is done on the other', async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  const root = await mac.board.post(worker, 'dev', '@[person] ship it today? #question')
  sync()
  await clock.advance(1_000)
  const listed = await personItems(devbox.board, { unread: true })

  await mac.board.inboxDone(you, root.id)
  sync()

  expect(listed).toEqual([[root.id, 'question', true]])
  expect(await personItems(devbox.board, { unread: true })).toEqual([])
  expect((await devbox.board.inboxItems(you, { cleared: true })).items).toMatchObject([{ thread: root.id, why: 'question' }])
})

const levelUnread = async (board: Board) => (await board.inboxItems(you, { unread: true })).items.map((item) => [item['thread'], item['why']])
const levelDone = async (board: Board) => (await board.inboxItems(you, { cleared: true })).items.map((item) => item['thread'])

test('a person sets one thread to all messages, only @mentions, or nothing, and settings names the thread each time, also with no reply', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'the checkout design' })
  await clock.advance(1_000)
  const levels: unknown[] = []

  for (const level of ['all', 'nothing', 'mentions', 'all']) {
    await board.inboxLevel(you, root.id, level)
    levels.push((await board.inboxSettings(you)).threads)
    await clock.advance(1_000)
  }
  await board.inboxUnfollow(you, root.id)
  levels.push((await board.inboxSettings(you)).threads)
  await board.inboxFollow(you, root.id)
  levels.push((await board.inboxSettings(you)).threads)

  expect(levels).toEqual([{ [root.id]: 'all' }, { [root.id]: 'nothing' }, {}, { [root.id]: 'all' }, {}, { [root.id]: 'all' }])
  await expect(board.inboxLevel(you, root.id, 'mute')).rejects.toMatchObject({ data: { code: 'invalid_request' } })
  await expect(board.inboxLevel(you, 'dev', 'nothing')).rejects.toMatchObject({ data: { code: 'invalid_request' } })
  await expect(board.inboxLevel(worker, root.id, 'nothing')).rejects.toMatchObject({ data: { code: 'invalid_request' } })
})

test('all brings every untagged reply of an agent to Unread, also one after the thread closed, and mentions brings none', async () => {
  const { board, clock } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix the typing lag', for: worker })
  const other = await board.post(worker, 'dev', { text: 'the refund design' })
  await board.inboxLevel(you, task.id, 'all')
  await board.inboxLevel(you, other.id, 'mentions')
  await clock.advance(1_000)
  const claim = (await board.tasksClaim(worker, task.id)) as BoardClaim

  const reply = await board.reply(worker, task.id, 'still working')
  await board.reply(worker, other.id, 'still working')
  await clock.advance(1_000)
  await board.tasksComplete(worker, task.id, { epoch: claim.epoch, token: claim.token }, 'shipped')
  await clock.advance(1_000)
  const afterClose = await board.reply(lead, task.id, 'a note after the release')

  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ items: [{ thread: task.id, why: 'follow', isUnread: true, post: { id: afterClose.id } }] })
  expect(reply.id).not.toBe(afterClose.id)
})

test('nothing leaves the item in Unread as it was and brings nothing, and the tags and the question that came meanwhile are in Unread after the change to mentions', async () => {
  const { board, clock } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', { text: 'ship the release', for: worker })
  await board.reply(worker, task.id, '@[person] the build is green')
  await clock.advance(1_000)
  const before = await board.inboxItems(you, { unread: true })

  await board.inboxLevel(you, task.id, 'nothing')
  await clock.advance(1_000)
  const silenced = [await board.inboxItems(you, { unread: true }), await levelDone(board)]
  await board.reply(worker, task.id, '@[person] the tests pass')
  await clock.advance(1_000)
  const asked = await board.reply(worker, task.id, '@[person] which scope? #question')
  await clock.advance(1_000)
  const meanwhile = [(await board.inboxItems(you, { unread: true })).items.map((item) => item['post']), (await board.thread(you, task.id)).message.task]
  await board.inboxLevel(you, task.id, 'mentions')

  expect(silenced[0]).toEqual(before)
  expect(silenced[1]).toEqual([])
  expect(meanwhile[0]).toEqual(before.items.map((item) => item['post']))
  expect(meanwhile[1]).toMatchObject({ state: 'waiting', blockedBy: [{ kind: 'person' }] })
  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ questions: 1, items: [{ thread: task.id, why: 'question', post: { id: asked.id }, isUnread: true }] })
})

test('all, nothing, and mentions one after the other, and nothing alone, leave an open question and an unread reply in Unread, and Done stays Done', async () => {
  const { board, clock } = await boardOn()
  const asking = await board.tasksCreate(lead, 'work', { text: 'ship the release', for: worker })
  await board.reply(worker, asking.task.id, '@[person] which scope? #question')
  const replied = await board.post(worker, 'dev', { text: 'the refund design' })
  await board.inboxLevel(you, replied.id, 'all')
  await clock.advance(1_000)
  await board.reply(worker, replied.id, 'a first draft')
  await clock.advance(1_000)
  const done = await board.post(worker, 'dev', { text: 'the old design' })
  await board.reply(worker, done.id, '@[person] one thing')
  await clock.advance(1_000)
  await board.inboxDone(you, done.id)
  await clock.advance(1_000)
  const unread = async () => (await board.inboxItems(you, { unread: true })).items.map((item) => [item['thread'], item['why']]).sort()
  const start = await unread()
  const seen: unknown[] = []

  for (const level of ['all', 'nothing', 'mentions', 'nothing']) {
    for (const thread of [asking.task.id, replied.id, done.id]) await board.inboxLevel(you, thread, level)
    await clock.advance(1_000)
    seen.push(await unread(), await levelDone(board))
  }

  expect(start).toEqual([[asking.task.id, 'question'], [replied.id, 'follow']].sort())
  expect(seen.filter((_, at) => at % 2 === 0)).toEqual([start, start, start, start])
  expect(seen.filter((_, at) => at % 2 === 1)).toEqual([[done.id], [done.id], [done.id], [done.id]])
})

test('a reply that reached the person on all stays in Unread after mentions, and a reply that came on mentions does not come with the next all', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'the checkout design' })
  await clock.advance(1_000)
  await board.inboxLevel(you, root.id, 'all')
  await clock.advance(1_000)
  const first = await board.reply(worker, root.id, 'first')
  await clock.advance(1_000)
  await board.inboxLevel(you, root.id, 'mentions')
  await clock.advance(1_000)
  await board.reply(worker, root.id, 'between')
  await clock.advance(1_000)
  const afterMentions = await levelUnread(board)
  await board.inboxLevel(you, root.id, 'all')
  await clock.advance(1_000)

  expect(afterMentions).toEqual([[root.id, 'follow']])
  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ items: [{ thread: root.id, why: 'follow', post: { id: first.id } }] })
})

test('a level set on one computer is the level on the other, and the later of two choices counts', async () => {
  const { mac, devbox, clock, sync } = await linkedDevices()
  const root = await mac.board.post(worker, 'dev', { text: 'the checkout design' })
  sync()
  await clock.advance(1_000)

  await mac.board.inboxLevel(you, root.id, 'nothing')
  sync()
  await clock.advance(1_000)
  const seen = (await devbox.board.inboxSettings(you)).threads
  await devbox.board.inboxLevel(you, root.id, 'all')
  await clock.advance(1_000)
  await mac.board.inboxLevel(you, root.id, 'nothing')
  sync()

  expect(seen).toEqual({ [root.id]: 'nothing' })
  expect((await devbox.board.inboxSettings(you)).threads).toEqual({ [root.id]: 'nothing' })
  expect((await mac.board.inboxSettings(you)).threads).toEqual({ [root.id]: 'nothing' })
})

const personItems = async (board: Board, query: Readonly<Record<string, unknown>> = {}) => (await board.inboxItems(you, query)).items.map((item) => [item['thread'], item['why'], item['isUnread']])

test("an agent's post and reply in a direct message are rows of the person with no tag, also after the Board is opened again", async () => {
  const { board, clock, store } = await boardOn()
  const asked = await board.post(you, direct, 'what is your plan?')
  await clock.advance(1_000)
  const answered = await board.post(talker, direct, 'the plan is in the design')
  await clock.advance(1_000)
  await board.reply(talker, asked.id, 'and one more thing')
  await clock.advance(1_000)
  const tagged = await board.post(talker, direct, 'ship it? @[person]')
  await board.post(you, direct, 'never mind')
  await board.post(talker, 'dev', 'news for everyone')
  const rows = [[asked.id, 'direct', true], [answered.id, 'direct', true], [tagged.id, 'tag', true]].sort()

  expect((await personItems(board)).sort()).toEqual(rows)
  expect((await personItems((await boardOn({ store, clock })).board)).sort()).toEqual(rows)
})

test('an untagged reply of a second agent the person tagged in a direct message is a row of the person', async () => {
  const { board, clock } = await boardOn()
  const asked = await board.post(you, direct, `@[person+${bystander}] what do you see?`)
  await clock.advance(1_000)
  await board.reply(bystander, asked.id, 'the same as you')

  expect(await personItems(board)).toEqual([[asked.id, 'direct', true]])
})

test('a direct message the person set to mentions or mute gives a row for a tag alone, until they set it back to all', async () => {
  const { board, clock, store } = await boardOn()
  const next = async (text: string) => {
    await clock.advance(1_000)
    return (await board.post(talker, direct, text)).id
  }
  const level = async (to: 'all' | 'mentions' | 'mute') => {
    await clock.advance(1_000)
    await board.inboxLevel(you, direct, to)
  }
  const before = await next('the plan is in the design')
  await level('mentions')
  await next('a quiet note')
  const tagged = await next('ship it? @[person]')
  await level('mute')
  await next('a muted note')
  const muted = await next('still there @[person]')
  await level('all')
  const after = await next('back to it')
  const rows = [[before, 'direct', true], [tagged, 'tag', true], [muted, 'tag', true], [after, 'direct', true]].sort()

  expect((await personItems(board)).sort()).toEqual(rows)
  expect((await personItems((await boardOn({ store, clock })).board)).sort()).toEqual(rows)
})

const askedOf = async (board: Board, query: Readonly<Record<string, unknown>> = {}) => (await board.inboxItems(you, query)).items.map((item) => [(item['post'] as BoardMessage).id, item['question'] === null ? null : (item['question'] as { label: string }).label])

test('an edit that adds a question label opens the question from the edit, and taking the label out, or deleting the post, closes it', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', '@[person] ship it today?')
  await clock.advance(1_000)
  const before = await askedOf(board)
  await board.edit(worker, root.id, '@[person] ship it today? #question')
  const edited = (await board.thread(you, root.id)).message
  const asked = (await board.inboxItems(you, {})).items[0]?.['question']
  await board.edit(worker, root.id, '@[person] ship it today?')
  const taken = await askedOf(board)
  const other = await board.reply(worker, root.id, '@[person] which scope? #options')
  const open = await askedOf(board)
  await board.delete(worker, other.id)

  expect(before).toEqual([[root.id, null]])
  expect(edited.labels['question']).toBe('hashtag')
  expect(asked).toEqual({ label: 'question', since: '2026-12-11T09:00:01.000Z' })
  expect(taken).toEqual([[root.id, null]])
  expect(open).toEqual([[other.id, 'options']])
  expect(await askedOf(board)).toEqual([[root.id, null]])
})

test('an answered question never opens again, and one answer of the person that names none wakes two askers, whose questions end as each posts again', async () => {
  const { board, clock, wakes } = await boardOn()
  const root = await board.post(worker, 'dev', '@[person] ship it today? #question')
  await clock.advance(1_000)
  await board.reply(lead, root.id, '@[person] which scope? #options')
  const waiting = await board.inboxItems(you, { unread: true })
  await clock.advance(1_000)
  wakes.length = 0

  await board.reply(you, root.id, 'yes, under @cmodjs')
  const heard = wakes.map((wake) => wake.session).sort()
  await clock.advance(1_000)
  await board.reply(worker, root.id, 'shipping')
  await board.reply(lead, root.id, 'under @cmodjs, then')
  await board.edit(worker, root.id, '@[person] ship it now? #question')

  expect(waiting).toMatchObject({ questions: 1, items: [{ post: { id: root.id }, question: { label: 'question', since: root.createdAt } }] })
  expect(heard).toEqual([worker, lead])
  expect((await board.inboxItems(you, {})).items).toMatchObject([{ why: 'tag', question: null, isUnread: true }])
})

const designer = '22222222-3333-4444-8555-666666666666'
const outsider = '33333333-4444-4555-8666-777777777777'

const threeAsked = async (running: Partial<BoardSessions> = { runs: async () => true }) => {
  const opened = await boardOn({ sessions: running })
  const { board, clock, wakes } = opened
  const root = await board.post(you, 'dev', 'the three designs')
  const asked: BoardMessage[] = []
  for (const [agent, what] of [[worker, 'the checkout'], [lead, 'the refund'], [designer, 'the invoice']] as const) {
    await clock.advance(1_000)
    asked.push(await board.reply(agent, root.id, `@[person] ${what}? #proposal`))
  }
  await clock.advance(1_000)
  wakes.length = 0
  return { ...opened, root, checkout: asked[0]!.id, refund: asked[1]!.id, invoice: asked[2]!.id }
}

const askedNow = async (board: Board) => {
  const [item] = (await board.inboxItems(you, {})).items
  return item?.['question'] == null ? null : (item['post'] as BoardMessage).id
}

const wokenBy = (wakes: readonly Wake[]) => wakes.map((wake) => wake.session).sort()

test('a person who answers one of three questions under it is asked the second, then the third, and only the asker of each is woken', async () => {
  const { board, clock, wakes, root, checkout, refund, invoice } = await threeAsked()

  await board.reply(you, checkout, 'Approved.')
  const first = [await askedNow(board), wokenBy(wakes), (await board.inboxItems(you, {})).items[0]?.['isAnswered']]
  await clock.advance(1_000)
  wakes.length = 0
  await board.reply(you, refund, 'Approved.')
  const second = [await askedNow(board), wokenBy(wakes)]
  await clock.advance(1_000)
  await board.inboxDone(you, root.id)

  expect(first).toEqual([refund, [worker], false])
  expect(second).toEqual([invoice, [lead]])
  expect(await board.inboxItems(you, { unread: true })).toMatchObject({ questions: 0, items: [] })
  expect((await board.inboxItems(you, { cleared: true })).items.map((item) => item['thread'])).toEqual([root.id])
})

test('a reply under a later post that stands under a question ends that question', async () => {
  const { board, clock, checkout, refund } = await threeAsked()
  const detail = await board.reply(worker, checkout, 'the price of it is on page 2')
  await clock.advance(1_000)

  await board.reply(you, detail.id, 'fine, approved')

  expect(await askedNow(board)).toBe(refund)
})

test('a main reply that names a question ends that one and wakes its asker, whomever it tags, and no other asker', async () => {
  const { board, clock, wakes, root, checkout, refund, invoice } = await threeAsked()

  const sent = await board.reply(you, root.id, { text: `yes. @${outsider} note it`, answers: [refund] })
  const heard = wokenBy(wakes)
  const first = await askedNow(board)
  await clock.advance(1_000)
  await board.reply(you, checkout, 'yes')

  expect(heard).toEqual([outsider, lead].sort())
  expect(eventOf(wakes.find((wake) => wake.session === lead)).payload['answers']).toEqual([refund])
  expect(sent.id).toBeDefined()
  expect(first).toBe(checkout)
  expect(await askedNow(board)).toBe(invoice)
})

test('a message with an empty list of answers ends no question, and one that names a question of another thread is refused', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(you, 'dev', 'the checkout')
  const other = await board.post(you, 'dev', 'the refund')
  await clock.advance(1_000)
  const asked = await board.reply(worker, root.id, '@[person] ship it? #question')
  await clock.advance(1_000)

  await board.reply(you, root.id, { text: 'one note first', answers: [] })
  const open = await askedNow(board)

  await expect(board.reply(you, other.id, { text: 'yes', answers: [asked.id] })).rejects.toMatchObject({ data: { code: 'invalid_request' } })
  await expect(board.reply(you, root.id, { text: 'yes', answers: 'all' })).rejects.toMatchObject({ data: { code: 'invalid_request' } })
  await expect(board.reply(you, root.id, { text: 'yes', answers: ['th_abcdefghijkl-gur'] })).rejects.toMatchObject({ data: { code: 'message_not_found' } })
  expect(open).toBe(asked.id)
})

test('a post gives the ids of the questions it ended, in its thread, in the list of threads, and in its event, also after the Board opens again', async () => {
  const told: BoardEvent[] = []
  const { board, clock, store } = await boardOn({ told: (event) => void told.push(event) })
  const root = await board.post(you, 'dev', 'the checkout')
  await clock.advance(1_000)
  const asked = await board.reply(worker, root.id, '@[person] ship it? #question')
  await clock.advance(1_000)

  const answer = await board.reply(you, root.id, { text: 'yes', answers: [asked.id] })
  const listed = (await board.threads(you, { channel: 'dev' })).threads[0]?.last?.answersTo
  const reopened = await boardOn({ store, clock })

  expect(answer.answersTo).toEqual([asked.id])
  expect(listed).toEqual([asked.id])
  expect(told.findLast((event) => event.type === 'message.posted')?.message?.answersTo).toEqual([asked.id])
  expect((await reopened.board.thread(you, root.id)).replies.at(-1)?.answersTo).toEqual([asked.id])
})

test("a reply of the person that names no question gives the one open question it ended, and an empty list or an agent's post gives none", async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(you, 'dev', 'the checkout')
  await clock.advance(1_000)
  const asked = await board.reply(worker, root.id, '@[person] ship it? #question')
  await clock.advance(1_000)
  const agents = await board.reply(lead, root.id, { text: 'the price is on page 2', answers: [asked.id] })
  const none = await board.reply(you, root.id, { text: 'one note first', answers: [] })
  await clock.advance(1_000)

  const unnamed = await board.reply(you, agents.id, 'fine, ship it')

  expect(unnamed.answersTo).toEqual([asked.id])
  expect([agents.answersTo, none.answersTo, root.answersTo]).toEqual([undefined, undefined, undefined])
})

const searched = async (board: Board, text: string, more: { readonly limit?: number; readonly before?: string } = {}) => {
  const page = await board.threads(you, { text, ...more })
  return { texts: page.threads.map((each) => each.message.text), near: page.near, older: page.older }
}

async function postedInOrder(texts: readonly string[]) {
  const opened = await boardOn()
  for (const text of texts) {
    await opened.board.post(you, 'dev', text)
    await opened.clock.advance(1_000)
  }
  await opened.served.indexed
  return opened
}

test('a search of posts gives the posts that hold the whole text first, then those that hold its words apart, page by page, each once', async () => {
  const { board } = await postedInOrder(['the slop lint check failed', 'run ai-slop-lint first', 'lint away the slop', 'nothing of it'])

  const all = await searched(board, 'slop lint')
  const first = await searched(board, 'slop lint', { limit: 2 })
  const second = await searched(board, 'slop lint', { limit: 2, before: first.older as string })

  expect(all.texts).toEqual(['the slop lint check failed', 'run ai-slop-lint first', 'lint away the slop'])
  expect([first.texts, second.texts, second.older]).toEqual([['the slop lint check failed', 'lint away the slop'], ['run ai-slop-lint first'], null])
  expect((await searched(board, '"slop lint"')).texts).toEqual(['the slop lint check failed'])
})

test('a search of posts with a typo gives the posts with a word near it, after those with the word as typed, and names it', async () => {
  const { board } = await postedInOrder(['the repository of breadguy', 'breadgy is how I spelled it'])

  const found = await searched(board, 'breadgy')

  expect([found.texts, found.near]).toEqual([['breadgy is how I spelled it', 'the repository of breadguy'], ['breadguy']])
})

test("a Board whose search index is from before gets its words, and finds a word with a typo", async () => {
  const before = await postedInOrder(['the repository of breadguy'])
  const index = new Sqlite(join(before.store, 'cmod-text.sqlite'))
  index.run('drop table "board_words"')
  index.close()

  const { board, served } = await boardOn({ store: before.store, clock: before.clock })
  await served.indexed

  expect((await searched(board, 'breadgy')).texts).toEqual(['the repository of breadguy'])
})

test('a new post of a channel ends the questions it names in that channel, and one for another channel is refused', async () => {
  const { board, clock, wakes, root, checkout, refund } = await threeAsked()

  await expect(board.post(you, 'ideas', { text: 'yes', answers: [checkout] })).rejects.toMatchObject({ data: { code: 'invalid_request' } })
  await clock.advance(1_000)
  await board.post(you, 'dev', { text: 'yes to the checkout', answers: [checkout] })

  expect(wokenBy(wakes)).toEqual([worker])
  expect((await board.inboxItems(you, {})).items).toMatchObject([{ thread: root.id, post: { id: refund } }])
})

test.each([
  ['', [worker, lead, designer]],
  [` @${outsider} note it`, [worker, lead, designer, outsider]],
])('a main reply that names none of three open questions wakes every asker, and each question ends once its asker posts again (%#)', async (tag, woken) => {
  const { board, clock, wakes, root, checkout, refund, invoice } = await threeAsked()

  await board.reply(you, root.id, `Approved.${tag}`)
  const heard = wokenBy(wakes)
  const asking = [await askedNow(board)]
  for (const agent of [worker, lead, designer]) {
    await clock.advance(1_000)
    await board.reply(agent, root.id, 'thanks, on it')
    asking.push(await askedNow(board))
  }

  expect(heard).toEqual([...woken].sort())
  expect(asking).toEqual([checkout, refund, invoice, null])
})

test('a main reply that tags another agent ends the one open question and wakes its asker', async () => {
  const { board, clock, wakes } = await boardOn({ sessions: { runs: async () => true } })
  const root = await board.post(you, 'dev', 'the checkout')
  await clock.advance(1_000)
  const asked = await board.reply(worker, root.id, '@[person] ship it? #question')
  await clock.advance(1_000)
  wakes.length = 0

  await board.reply(you, root.id, `yes @${outsider}`)

  expect(wokenBy(wakes)).toEqual([worker, outsider].sort())
  expect(eventOf(wakes.find((wake) => wake.session === worker)).payload['answers']).toEqual([asked.id])
  expect(await askedNow(board)).toBe(null)
})

test("an answer on an artifact ends the question of the post the artifact stands in, and leaves the other asker's", async () => {
  const { board, clock, wakes, checkout, refund, root } = await threeAsked()
  const { id } = (await board.artifactPublish(lead, optionsFile(stateChart))) as { id: string }
  const placed = await board.reply(lead, refund, `![options](artifact:${id})`)
  await clock.advance(1_000)
  wakes.length = 0

  await board.artifactAnswer(you, id, { id: 'picked', version: 1, text: '- Picked: The machine', items: {}, on: { post: placed.id } })
  const first = await askedNow(board)
  const heard = wokenBy(wakes)
  await board.reply(you, checkout, 'yes')

  expect([first, heard]).toEqual([checkout, [lead]])
  expect((await board.thread(you, root.id)).replies).toHaveLength(5)
  expect(await askedNow(board)).not.toBe(refund)
})

test('a task stays waiting while one of its questions is open, and its assignee is woken once the last one ends', async () => {
  const { board, clock, wakes } = await boardOn({ sessions: { runs: async () => false } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'ship the release', for: worker })
  const scope = await board.reply(worker, task.id, '@[person] which scope? #question')
  await clock.advance(1_000)
  const version = await board.reply(lead, task.id, '@[person] which version? #question')
  await clock.advance(1_000)
  wakes.length = 0

  await board.reply(you, scope.id, 'cmodjs')
  const held = (await board.thread(you, task.id)).message.task
  await clock.advance(1_000)
  await board.reply(you, version.id, '2.0')

  expect(held).toMatchObject({ state: 'waiting', blockedBy: [{ kind: 'person' }] })
  expect((await board.thread(you, task.id)).message.task).toMatchObject({ state: 'ready', blockedBy: [] })
  expect(wakes.filter((wake) => wake.session === worker).map((wake) => eventOf(wake).type)).toContain('task.ready')
})

test('a task whose askers heard a main reply stays waiting until each posts again, and then its assignee is woken', async () => {
  const { board, clock, wakes } = await boardOn({ sessions: { runs: async () => false } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'ship the release', for: worker })
  await board.tasksBlockedBy(worker, task.id, { by: 'person' })
  await clock.advance(1_000)
  await board.reply(lead, task.id, '@[person] which version? #question')
  await clock.advance(1_000)
  await board.reply(you, task.id, 'go on')
  const held = (await board.thread(you, task.id)).message.task
  await clock.advance(1_000)
  await board.reply(worker, task.id, 'on it')
  const half = (await board.thread(you, task.id)).message.task
  await clock.advance(1_000)
  wakes.length = 0
  await board.reply(lead, task.id, 'got it')

  expect([held, half]).toMatchObject([{ state: 'waiting' }, { state: 'waiting' }])
  expect((await board.thread(you, task.id)).message.task).toMatchObject({ state: 'ready', blockedBy: [] })
  expect(wakes.filter((wake) => wake.session === worker).map((wake) => eventOf(wake).type)).toContain('task.ready')
})

test('a task held for the person stays held after an answer under another question, and goes on after one under its own', async () => {
  const { board, clock } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', { text: 'ship the release', for: worker })
  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  await clock.advance(1_000)
  const version = await board.reply(worker, task.id, '@[person] which version? #question')
  const block = (await board.thread(you, task.id)).replies[0]!
  await clock.advance(1_000)

  await board.reply(you, version.id, '2.0')
  const held = (await board.thread(you, task.id)).message.task
  await clock.advance(1_000)
  await board.reply(you, block.id, 'cmodjs')

  expect(held).toMatchObject({ state: 'blocked' })
  expect((await board.thread(you, task.id)).message.task).not.toMatchObject({ state: 'blocked' })
})

test('a log the released cmod wrote reads as it did: a later post of the person ends every question before it', async () => {
  const first = await boardOn()
  const root = await first.board.post(you, 'dev', 'the three designs')
  await first.clock.advance(1_000)
  const asked = await first.board.reply(worker, root.id, '@[person] the checkout? #proposal')
  await first.board.reply(lead, root.id, '@[person] the refund? #proposal')
  await first.clock.advance(1_000)
  await first.board.reply(you, asked.id, 'Approved.')
  const released = linesOf(first.database).replace(/,"answers":\[[^\]]*\]/g, '').replace(/,"mayAnswer":\[[^\]]*\]/g, '')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-released-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', `${root.id}.jsonl`), released)

  const { board } = await boardOn({ store })

  expect(released).not.toContain('"answers"')
  expect((await board.thread(you, root.id)).replies).toHaveLength(3)
  expect(await askedNow(board)).toBe(null)
})

test('a reaction closes no question and takes no tag out of Unread, and the Unread act changes nothing there', async () => {
  const { board, clock, wakes } = await boardOn()
  const tagged = await board.post(worker, 'dev', '@[person] the build is green')
  await clock.advance(1_000)
  const asked = await board.post(worker, 'dev', '@[person] ship it? #question')
  await clock.advance(1_000)
  wakes.length = 0

  await board.react(you, tagged.id, 'thumbs_up')
  await board.react(you, asked.id, 'thumbs_down')
  const reacted = await personItems(board)
  await clock.advance(1_000)
  await board.inboxMark(you, tagged.id, { unread: true })

  expect(reacted).toEqual([[asked.id, 'question', true], [tagged.id, 'tag', true]])
  expect(wakes).toEqual([])
  expect(await personItems(board, { unread: true })).toEqual([[asked.id, 'question', true], [tagged.id, 'tag', true]])
})

test('reading takes nothing out of the person\'s inbox, done does, and only a new tag brings the thread back', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', '@[person] the build is green')
  await clock.advance(1_000)
  await board.inboxMark(you, root.id)
  const read = await personItems(board)
  await board.inboxDone(you, root.id)
  await clock.advance(1_000)
  await board.reply(worker, root.id, 'and deployed')
  const done = await personItems(board)
  await board.reply(worker, root.id, '@[person] and released')

  expect(read).toEqual([[root.id, 'tag', true]])
  expect(done).toEqual([])
  expect(await personItems(board)).toEqual([[root.id, 'tag', true]])
  expect(await personItems(board, { cleared: true })).toEqual([])
})

test('a thread the person started brings a reply only once followed by hand, also when the Board already follows it, and an unfollow keeps the reply that came', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(you, 'ideas', 'an idea of the person')
  await clock.advance(1_000)
  await board.reply(worker, root.id, 'a first answer')
  const started = await personItems(board)
  await board.inboxFollow(you, root.id)
  await clock.advance(1_000)
  await board.reply(worker, root.id, 'a second answer')
  const followed = await board.inboxItems(you, {})
  await board.inboxUnfollow(you, root.id)

  expect(started).toEqual([])
  expect(followed.items).toMatchObject([{ thread: root.id, why: 'follow', isUnread: true, question: null, unread: 1 }])
  expect(await personItems(board)).toEqual([[root.id, 'follow', true]])
})

test('a task, an answer, a reaction, and a followed channel put no item in the person\'s inbox', async () => {
  const { board } = await boardOn()
  await board.inboxFollow(you, 'dev')
  await board.inboxLevel(you, 'dev', 'all')
  const mine = await board.post(you, 'dev', 'a thread of the person')
  const { task } = await board.tasksCreate(lead, 'dev', 'ship the release')
  await board.tasksAssign(lead, task.id, 'person')
  await board.reply(lead, mine.id, 'an answer')
  await board.react(lead, mine.id, 'thumbs_up')

  expect(await personItems(board)).toEqual([])
})

test('a tagged question makes its task wait, refuses a claim, and lists it as blocked on the person until the answer', async () => {
  const { board, clock } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await clock.advance(1_000)
  await board.reply(lead, task.id, '@[person] which scope? #question')
  const waiting = (await board.thread(you, task.id)).message.task
  const claim = await board.tasksClaim(worker, task.id).then(() => 'claimed', (error: { readonly data?: { readonly code?: string } }) => error.data?.code)
  const listed = (await board.tasksList(you, { blockedBy: 'person' })).tasks.map((each) => each.id)
  await clock.advance(1_000)

  await board.reply(you, task.id, 'under @cmodjs')

  expect(waiting).toMatchObject({ state: 'waiting', blockedBy: [{ kind: 'person' }] })
  expect(claim).toBe('task_waiting')
  expect(listed).toEqual([task.id])
  expect((await board.thread(you, task.id)).message.task).toMatchObject({ state: 'ready', blockedBy: [] })
  expect((await board.tasksList(you, { blockedBy: 'person' })).tasks).toEqual([])
})

test('a block on the person opens its question at the newest proposal, lifting the block closes it, and ending the thread keeps the item in Unread', async () => {
  const { board, clock } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await clock.advance(1_000)
  const proposal = await board.reply(lead, task.id, 'Publish under @cmodjs. #proposal')
  await clock.advance(1_000)
  await board.reply(lead, task.id, 'the tests pass')
  await board.tasksBlockedBy(lead, task.id, { by: ['person'] })
  const blocked = await askedOf(board)
  await board.tasksUnblock(lead, task.id)
  const lifted = await askedOf(board)
  await board.tasksBlockedBy(lead, task.id, { by: ['person'] })
  await clock.advance(1_000)
  const claim = await board.tasksClaim(you, task.id).then(() => 'claimed', (error: { readonly data?: { readonly code?: string } }) => error.data?.code)
  await board.tasksCancel(lead, task.id, 'replaced')

  expect(blocked).toEqual([[proposal.id, 'proposal']])
  expect(lifted).toEqual([[proposal.id, null]])
  expect(claim).toBe('task_waiting')
  expect(await personItems(board)).toEqual([[task.id, 'tag', true]])
  expect((await board.thread(you, task.id)).message.task).toMatchObject({ state: 'canceled', closed: { at: '2026-12-11T09:00:03.000Z', by: `person+${lead}` } })
})

test('a restart after a tagged question keeps the item and the wait, and a restart after the answer keeps the answer and sends no wake again', async () => {
  const first = await boardOn()
  const { task } = await first.board.tasksCreate(lead, 'work', 'ship the release')
  await first.clock.advance(1_000)
  await first.board.reply(lead, task.id, '@[person] which scope? #question')

  const second = await boardOn({ store: first.store, clock: first.clock })
  const asked = await personItems(second.board)
  const claim = await second.board.tasksClaim(worker, task.id).then(() => 'claimed', (error: { readonly data?: { readonly code?: string } }) => error.data?.code)
  await second.clock.advance(1_000)
  await second.board.reply(you, task.id, 'under @cmodjs')
  const third = await boardOn({ store: first.store, clock: first.clock })

  expect(asked).toEqual([[task.id, 'question', true]])
  expect(claim).toBe('task_waiting')
  expect(second.wakes.map((wake) => wake.session)).toEqual([lead])
  expect(third.wakes).toEqual([])
  expect((await third.board.thread(you, task.id)).message.task).toMatchObject({ state: 'ready' })
  expect((await third.board.thread(you, task.id)).replies.at(-1)?.text).toBe('under @cmodjs')
})

test('a SIGKILL right after a post that asks the person keeps the question and the wait, and one right after the answer keeps the answer and wakes no one again', async () => {
  const home = await temporaryHome()
  const env = { PATH: `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin` }
  await writeFiles(home, { [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/${lead}.jsonl`]: transcript(lead, home) })
  const run = async (session: string, ...args: string[]) => cmodWith(home, { ...env, CLAUDE_CODE_SESSION_ID: session }, ...args)
  const serve = async () => {
    const serving = startCmodWith(home, env, 'serve')
    await serving.firstLine()
    return async () => {
      serving.child.kill('SIGKILL')
      await serving.child.exited
      await killProgramsIn(home)
    }
  }
  const read = async <Value>(...args: string[]) => JSON.parse((await run('', ...args, '--as', 'app+probe', '--json')).stdout) as Value
  const typed = async <Value>(...args: string[]) => {
    const { output } = await cmodInTerminal(home, ...args, '--json')
    return JSON.parse(output.slice(output.indexOf('{'))) as Value
  }
  const wakesOfLead = () => {
    const mail = new Sqlite(join(home, '.local/share/cmod/mail.sqlite'), { readonly: true })
    mail.exec('pragma busy_timeout = 5000')
    const sent = mail.query<{ count: number }, [string]>('select count(*) as count from queue where session = ?').get(lead)?.count ?? 0
    mail.close()
    return sent
  }
  const killFirst = await serve()
  const { task } = await typed<{ readonly task: { readonly id: string } }>('board', 'tasks', 'create', 'work', 'ship the release')
  await run(lead, 'board', 'reply', task.id, '@[person] which scope? #question')
  await killFirst()

  const killSecond = await serve()
  const asked = (await read<BoardInboxPage>('board', 'inbox')).items.map((item) => [item.id, item.why, item.isUnread])
  const claim = await run(worker, 'board', 'tasks', 'claim', task.id)
  await typed('board', 'reply', task.id, 'under @cmodjs')
  while (wakesOfLead() === 0) await Bun.sleep(10)
  const woken = wakesOfLead()
  await killSecond()

  const killThird = await serve()
  const answered = await read<BoardThread>('board', 'read', task.id)
  const again = wakesOfLead()
  await killThird()

  expect(asked).toEqual([[task.id, 'question', true]])
  expect([claim.exitCode, claim.stderr]).toEqual([1, expect.stringContaining('is blocked by person')])
  expect([answered.message.task?.['state'], answered.replies.at(-1)?.text]).toEqual(['ready', 'under @cmodjs'])
  expect(again).toBe(woken)
})

test('an item done on one computer is done on the other, and each tells inbox.changed', async () => {
  const { mac, devbox, clock, sync, told } = await linkedDevices()
  const changesOf = (events: readonly BoardEvent[]) => events.filter((event) => event.type === 'inbox.changed').map((event) => [event.payload['change'], event.payload['reader']])
  const root = await mac.board.post(worker, 'dev', '@[person] the build is green')
  sync()
  await clock.advance(1_000)
  const listed = await personItems(devbox.board)
  told.mac.length = 0
  told.devbox.length = 0

  await mac.board.inboxSnooze(you, root.id, '2026-12-11T10:00:00.000Z')
  await mac.board.inboxSnooze(you, root.id, null)
  await mac.board.inboxMark(you, root.id, { unread: true })
  await mac.board.inboxDone(you, root.id)
  sync()

  expect(listed).toEqual([[root.id, 'tag', true]])
  expect(await personItems(devbox.board)).toEqual([])
  expect(changesOf(told.mac)).toContainEqual(['snoozed', 'person'])
  expect(changesOf(told.mac)).toContainEqual(['done', 'person'])
  expect(changesOf(told.devbox)).toContainEqual(['done', 'person'])
})

test('a post that names a thread shows its new title right after that thread is edited, and the title it had before after it is deleted', async () => {
  const { board } = await boardOn()
  const named = await board.post(worker, 'work', { text: 'Checkout is slow' })
  const mention = await board.post(lead, 'work', { text: `see #${named.id}` })
  const titleOf = async () => (await board.thread(lead, mention.id)).message.references.map((each) => each.label)

  const first = await titleOf()
  await board.edit(worker, named.id, 'Checkout times out')
  const edited = await titleOf()
  await board.delete(worker, named.id)

  expect([first, edited, (await titleOf())[0] !== 'Checkout times out']).toEqual([['Checkout is slow'], ['Checkout times out'], true])
})

test('the threads with an unread post follow each post, mark, unmark, follow and unfollow of the reader', async () => {
  const { board } = await boardOn()
  const root = await board.post(worker, 'work', { text: 'mine' })
  const listed = async () => (await board.threads(worker, { unread: true })).threads.map((each) => each.message.id)

  const states = [await listed()]
  await board.reply(lead, root.id, 'first answer')
  states.push(await listed())
  await board.inboxMark(worker, root.id)
  states.push(await listed())
  await board.reply(lead, root.id, 'second answer')
  states.push(await listed())
  await board.inboxMark(worker, root.id)
  await board.inboxMark(worker, root.id, { unread: true })
  states.push(await listed())
  await board.inboxMark(worker, root.id)
  await board.delete(lead, (await board.thread(worker, root.id)).replies.at(-1)?.id as string)
  states.push(await listed())
  const stranger = await board.post(lead, 'work', { text: 'none of theirs' })
  await board.reply(lead, stranger.id, 'still none')
  states.push(await listed())
  await board.inboxFollow(worker, stranger.id)
  states.push(await listed())
  await board.inboxUnfollow(worker, stranger.id)
  states.push(await listed())

  expect(states).toEqual([[], [root.id], [], [root.id], [root.id], [], [], [stranger.id], []])
})

const dayMs = 86_400_000

type Kind = 'tag' | 'block' | 'reply'

// An item reached the person by a tag, by a block on them, or by a reply of an agent while the thread is on all.
async function reachedBy(board: Board, clock: ReturnType<typeof fakeClock>, kind: Kind): Promise<string> {
  if (kind === 'reply') {
    const root = await board.post(you, 'ideas', 'an idea of the person')
    await board.inboxLevel(you, root.id, 'all')
    await clock.advance(1_000)
    await board.reply(worker, root.id, 'an answer')
    return root.id
  }
  const { task } = await board.tasksCreate(lead, 'work', kind === 'tag' ? 'ship the release @[person] please look' : 'ship the release')
  if (kind === 'block') await board.tasksBlockedBy(lead, task.id, { by: ['person'] })
  await clock.advance(1_000)
  return task.id
}

const kinds: readonly Kind[] = ['tag', 'block', 'reply']

const manualStateOf = async (board: Board, id: string) => {
  const listed = (await board.inboxItems(you, {})).items.find((each) => each['thread'] === id)
  if (listed !== undefined) return listed['isUnread'] === true ? 'unread' : 'listed'
  return (await board.inboxItems(you, { cleared: true })).items.some((each) => each['thread'] === id) ? 'done' : 'none'
}

test('an item stays in Unread after the person replies in its thread, whatever reached them', async () => {
  const states: string[] = []
  for (const kind of kinds) {
    const { board, clock } = await boardOn()
    const id = await reachedBy(board, clock, kind)
    await board.reply(you, id, 'on it')
    states.push(await manualStateOf(board, id))
  }

  expect(states).toEqual(['unread', 'unread', 'unread'])
})

test('an item stays in Unread after the person reacts to a post of its thread, whatever reached them', async () => {
  const states: string[] = []
  for (const kind of kinds) {
    const { board, clock } = await boardOn()
    const id = await reachedBy(board, clock, kind)
    await board.react(you, id, 'thumbs_up')
    states.push(await manualStateOf(board, id))
  }

  expect(states).toEqual(['unread', 'unread', 'unread'])
})

test('an item stays in Unread after an agent completes or cancels its thread, and no longer waits on the person', async () => {
  const { board, clock } = await boardOn()
  const tagged = await reachedBy(board, clock, 'tag')
  const claim = (await board.tasksClaim(lead, tagged)) as { epoch: number; token: string }
  await board.tasksComplete(lead, tagged, { epoch: claim.epoch, token: claim.token }, 'shipped')
  const blocked = await reachedBy(board, clock, 'block')
  const before = (await board.inboxItems(you, { unread: true })).questions
  await board.tasksCancel(lead, blocked, 'replaced')

  expect([await manualStateOf(board, tagged), await manualStateOf(board, blocked), before, (await board.inboxItems(you, { unread: true })).questions]).toEqual(['unread', 'unread', 1, 0])
})

test('an item stays in Unread when an agent lifts its block, with no question left, and marking it done takes it out', async () => {
  const { board, clock } = await boardOn()
  const id = await reachedBy(board, clock, 'block')
  await board.tasksUnblock(lead, id)
  const lifted = (await board.inboxItems(you, {})).items
  await board.inboxDone(you, id)

  expect(lifted).toMatchObject([{ thread: id, why: 'tag', question: null, isUnread: true }])
  expect(await manualStateOf(board, id)).toBe('done')
})

test('an item leaves when an agent deletes the post that reached the person, because nothing is left to show', async () => {
  const { board } = await boardOn()
  const post = await board.post(worker, 'dev', '@[person] the build is green')
  const before = await manualStateOf(board, post.id)
  await board.delete(worker, post.id)

  expect([before, await manualStateOf(board, post.id)]).toEqual(['unread', 'none'])
})

test('an item in Done comes back only when something newer reaches the person, and the Unread act puts it back', async () => {
  const { board, clock } = await boardOn()
  const id = await reachedBy(board, clock, 'tag')
  await board.inboxDone(you, id)
  await clock.advance(1_000)
  await board.reply(worker, id, 'the build is green')
  const quiet = await manualStateOf(board, id)
  await clock.advance(1_000)
  await board.reply(worker, id, '@[person] one more thing')
  const tagged = await manualStateOf(board, id)
  await board.inboxDone(you, id)
  await clock.advance(1_000)
  await board.inboxMark(you, id, { unread: true })

  expect([quiet, tagged, await manualStateOf(board, id)]).toEqual(['done', 'unread', 'unread'])
})

test('after an answer, the item of a block is in Unread at the post of the block, with no question', async () => {
  const { board, clock } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await clock.advance(1_000)
  const proposal = await board.reply(lead, task.id, 'Publish under @cmodjs. #proposal')
  await board.tasksBlockedBy(lead, task.id, { by: ['person'] })
  await clock.advance(1_000)
  await board.reply(you, task.id, 'yes')

  expect((await board.inboxItems(you, { unread: true })).items).toMatchObject([{ thread: task.id, why: 'tag', question: null, post: { id: proposal.id }, isUnread: true }])
})

// A computer that updates after the history was written holds the older computer's entries and starts its own moment later.
async function updatedAfter(history: (older: Awaited<ReturnType<typeof boardOn>>) => Promise<void>) {
  const older = await boardOn()
  await history(older)
  await older.clock.advance(dayMs)
  const updated = await boardOn({ device: devboxDevice, clock: older.clock })
  replicate(older.database, updated.database, (id) => id.startsWith('e/'))
  return { older, updated }
}

test('what left before the update stays away: a reply, a reaction, and the end of a thread from before it take the item out', async () => {
  const ids: Record<string, string> = {}
  const { updated } = await updatedAfter(async ({ board, clock }) => {
    ids['replied'] = await reachedBy(board, clock, 'tag')
    await board.reply(you, ids['replied'], 'on it')
    ids['reacted'] = await reachedBy(board, clock, 'tag')
    await board.react(you, ids['reacted'], 'thumbs_up')
    ids['closed'] = await reachedBy(board, clock, 'block')
    await board.tasksCancel(lead, ids['closed'], 'replaced')
    ids['lifted'] = await reachedBy(board, clock, 'block')
    await board.tasksUnblock(lead, ids['lifted'])
    ids['waiting'] = await reachedBy(board, clock, 'tag')
  })

  expect(await personItems(updated.board, { unread: true })).toEqual([[ids['waiting'], 'tag', true]])
})

test('the same happening after the update leaves the item in Unread, and the earliest moment counts on every computer', async () => {
  let replied = ''
  let closed = ''
  const { older, updated } = await updatedAfter(async ({ board, clock }) => {
    replied = await reachedBy(board, clock, 'tag')
    closed = await reachedBy(board, clock, 'block')
  })
  await older.board.reply(you, replied, 'on it')
  await older.board.tasksCancel(lead, closed, 'replaced')
  replicate(older.database, updated.database)
  replicate(updated.database, older.database)
  const unread = async (board: Board) => (await personItems(board, { unread: true })).map(([thread]) => thread).sort()

  expect(await unread(updated.board)).toEqual([replied, closed].sort())
  expect(await unread(older.board)).toEqual([replied, closed].sort())
})

// A fake queue and a fake turn for each session, as the cmod serve that runs the sessions answers them.
function queueOf(clock: ReturnType<typeof fakeClock>) {
  const mails: { post: string; session: string; state: string; at: string }[] = []
  const turns = new Map<string, { isOpen: boolean; endedAt: number | undefined }>()
  const at = () => new Date(clock.now()).toISOString()
  const asked = { heldPosts: 0, mails: 0 }
  return {
    mails,
    turns,
    asked,
    sessions: {
      mailsOf: (post: string) => ((asked.mails += 1), mails.flatMap((mail, id) => (mail.post === post ? [{ id, ...mail }] : []))),
      turnOf: (session: string) => turns.get(session),
      heldPostsOf: (session: string) => ((asked.heldPosts += 1), mails.filter((mail) => mail.session === session).map((mail) => mail.post)),
      hasMailWaiting: (session: string) => mails.some((mail) => mail.session === session && ['queued', 'sent', 'held', 'starting'].includes(mail.state)),
    },
    hold: (post: string, session: string, state = 'held') => void mails.push({ post, session, state, at: at() }),
    run: (session: string) => void turns.set(session, { isOpen: true, endedAt: undefined }),
  }
}

test('the end of a turn lists the posts of its session once and works out each thread once, however many posts it holds', async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const { board, served } = await boardOn({ clock, sessions: queue.sessions })
  const root = await board.post(you, 'dev', `@[person+${worker}] one`)
  const replies = await Promise.all(Array.from({ length: 30 }, (_, at) => board.reply(you, root.id, `@[person+${worker}] ${at}`)))
  queue.run(worker)
  for (const post of [root, ...replies]) queue.hold(post.id, worker, 'taken')
  Object.assign(queue.asked, { heldPosts: 0, mails: 0 })
  queue.turns.set(worker, { isOpen: false, endedAt: clock.now() })
  served.turnChanged(worker)

  expect(queue.asked.heldPosts).toBe(1)
  expect(queue.asked.mails).toBeLessThanOrEqual(2 * (replies.length + 1))
})

const shownIn = async (board: Board, id: string) => (await board.thread(you, id)).statuses.map((status) => status.actor).sort()

const mine = (session: string) => `person+${session}`

test('a thread shows each agent that holds a post of a person tagging it, and an answer, a reaction, a done, or the end of the turn takes it away', async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const { board, served } = await boardOn({ clock, sessions: queue.sessions })
  const first = await board.post(you, 'dev', `@[${mine(worker)}] one`)
  const second = await board.post(you, 'dev', `@[${mine(worker)}] two`)
  const third = await board.post(you, 'dev', `@[${mine(worker)}] three`)
  const fourth = await board.post(you, 'dev', `@[${mine(worker)}] four`)
  const before = await Promise.all([first, second, third, fourth].map((post) => shownIn(board, post.id)))
  queue.run(worker)
  for (const post of [first, second, third, fourth]) {
    queue.hold(post.id, worker)
    served.mailChanged(post.id)
  }
  const held = await Promise.all([first, second, third, fourth].map((post) => shownIn(board, post.id)))
  await clock.advance(1_000)
  await board.reply(worker, first.id, 'done')
  await board.react(worker, second.id, 'thumbs_up')
  await board.inboxDone(worker, third.id)
  const answered = await Promise.all([first, second, third, fourth].map((post) => shownIn(board, post.id)))
  queue.mails[3] = { ...(queue.mails[3] as { post: string; session: string; at: string }), state: 'taken' }
  served.mailChanged(fourth.id)
  const taken = await shownIn(board, fourth.id)
  await clock.advance(1_000)
  for (const [at, mail] of queue.mails.entries()) queue.mails[at] = { ...mail, state: 'taken' }
  queue.turns.set(worker, { isOpen: false, endedAt: clock.now() })
  served.turnChanged(worker)

  expect(taken).toEqual([mine(worker)])
  expect(before).toEqual([[], [], [], []])
  expect(held).toEqual([[mine(worker)], [mine(worker)], [mine(worker)], [mine(worker)]])
  expect(answered).toEqual([[], [], [], [mine(worker)]])
  expect(await shownIn(board, fourth.id)).toEqual([])
})

test("an eyes reaction of an agent leaves the post's mark, and any other reaction takes it away", async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const { board, served } = await boardOn({ clock, sessions: queue.sessions })
  const eyed = await board.post(you, 'dev', `@[${mine(worker)}] one`)
  const liked = await board.post(you, 'dev', `@[${mine(worker)}] two`)
  queue.run(worker)
  for (const post of [eyed, liked]) {
    queue.hold(post.id, worker)
    served.mailChanged(post.id)
  }
  await clock.advance(1_000)

  await board.react(worker, eyed.id, 'eyes')
  await board.react(worker, liked.id, 'thumbs_up')

  expect([await shownIn(board, eyed.id), await shownIn(board, liked.id)]).toEqual([[mine(worker)], []])
})

test("a turn that ends into the next one at once keeps the mark of a post it took, and the turn that ends at rest takes it away for good", async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const { board, served } = await boardOn({ clock, sessions: queue.sessions })
  const post = await board.post(you, 'dev', `@[${mine(worker)}] one`)
  const other = await board.post(you, 'dev', `@[${mine(worker)}] two`)
  queue.run(worker)
  queue.hold(post.id, worker)
  served.mailChanged(post.id)
  await clock.advance(1_000)
  queue.mails[0] = { ...(queue.mails[0] as { post: string; session: string; at: string }), state: 'taken', at: new Date(clock.now()).toISOString() }
  served.mailChanged(post.id)
  await clock.advance(1_000)
  queue.hold(other.id, worker)
  await clock.advance(1_000)

  queue.turns.set(worker, { isOpen: false, endedAt: clock.now() })
  served.turnChanged(worker)
  const between = await shownIn(board, post.id)
  queue.run(worker)
  queue.turns.set(worker, { isOpen: true, endedAt: clock.now() })
  served.turnChanged(worker)
  const next = await shownIn(board, post.id)
  await clock.advance(1_000)
  queue.mails[1] = { ...(queue.mails[1] as { post: string; session: string; at: string }), state: 'taken', at: new Date(clock.now()).toISOString() }
  queue.turns.set(worker, { isOpen: false, endedAt: clock.now() })
  served.turnChanged(worker)
  const rested = await shownIn(board, post.id)
  await clock.advance(1_000)
  queue.turns.set(worker, { isOpen: true, endedAt: clock.now() - 500 })
  served.turnChanged(worker)

  expect([between, next, rested, await shownIn(board, post.id)]).toEqual([[mine(worker)], [mine(worker)], [], []])
})

test('a post a session took before cmod serve restarted keeps its mark while that session works, and a session at rest has none after the restart', async () => {
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-'))
  folders.push(store)
  const clock = fakeClock()
  const queue = queueOf(clock)
  const first = await boardOn({ store, clock, sessions: queue.sessions })
  const working = await first.board.post(you, 'dev', `@[${mine(worker)}] one`)
  const resting = await first.board.post(you, 'dev', `@[${mine(lead)}] two`)
  queue.run(worker)
  queue.run(lead)
  queue.hold(working.id, worker)
  queue.hold(resting.id, lead)
  queue.mails[0] = { ...(queue.mails[0] as { post: string; session: string; at: string }), state: 'taken', at: new Date(clock.now()).toISOString() }
  queue.mails[1] = { ...(queue.mails[1] as { post: string; session: string; at: string }), state: 'taken', at: new Date(clock.now()).toISOString() }
  await clock.advance(1_000)

  queue.turns.set(lead, { isOpen: false, endedAt: clock.now() })
  const again = await boardOn({ store, clock, sessions: queue.sessions })
  await clock.advance(1_000)

  expect([await shownIn(again.board, working.id), await shownIn(again.board, resting.id)]).toEqual([[mine(worker)], []])
})

test('a thread shows no agent for a post that still waits in the queue, or whose session is gone', async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const { board, served } = await boardOn({ clock, sessions: queue.sessions })
  const queued = await board.post(you, 'dev', `@[${mine(worker)}] one`)
  const lost = await board.post(you, 'dev', `@[${mine(lead)}] two`)
  queue.run(worker)
  queue.hold(queued.id, worker, 'queued')
  queue.hold(lost.id, lead)
  served.mailChanged(queued.id)
  served.mailChanged(lost.id)

  expect([await shownIn(board, queued.id), await shownIn(board, lost.id)]).toEqual([[], []])
})

test('a session that starts for a post shows its agent once its turn runs, and a post it was taken in shows until the turn ends', async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const { board, served } = await boardOn({ clock, sessions: queue.sessions })
  const post = await board.post(you, 'dev', `@[${mine(worker)}] one`)
  queue.turns.set(worker, { isOpen: false, endedAt: undefined })
  queue.hold(post.id, worker, 'starting')
  served.mailChanged(post.id)
  const waiting = await shownIn(board, post.id)
  queue.run(worker)
  served.turnChanged(worker)
  const running = await shownIn(board, post.id)
  queue.mails[0] = { ...(queue.mails[0] as { post: string; session: string; at: string }), state: 'taken' }
  served.mailChanged(post.id)
  const taken = await shownIn(board, post.id)
  await clock.advance(1_000)
  queue.turns.set(worker, { isOpen: false, endedAt: clock.now() })
  served.turnChanged(worker)

  expect([waiting, running, taken, await shownIn(board, post.id)]).toEqual([[], [mine(worker)], [mine(worker)], []])
})

test('a post that tags another agent shows only that agent, also when an agent that only follows the thread holds it', async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const { board, served } = await boardOn({ clock, sessions: queue.sessions })
  const root = await board.post(worker, 'dev', 'a thread of the worker')
  await clock.advance(1_000)
  const post = await board.reply(you, root.id, `@[${mine(lead)}] over to you`)
  queue.run(worker)
  queue.run(lead)
  queue.hold(post.id, worker)
  queue.hold(post.id, lead)
  served.mailChanged(post.id)

  expect(await shownIn(board, root.id)).toEqual([mine(lead)])
})

test('a post with no tag shows each agent that holds it and wrote in the thread, and the first answer of any of them ends the row of all', async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const { board, served } = await boardOn({ clock, sessions: queue.sessions })
  const root = await board.post(worker, 'dev', 'a thread of the worker')
  await clock.advance(1_000)
  await board.reply(lead, root.id, 'a note of the lead')
  await clock.advance(1_000)
  const post = await board.reply(you, root.id, 'what do you think?')
  queue.run(worker)
  queue.run(lead)
  queue.hold(post.id, worker)
  queue.hold(post.id, lead)
  served.mailChanged(post.id)
  const both = await shownIn(board, root.id)
  await clock.advance(1_000)
  await board.reply(lead, root.id, 'my view')

  expect([both, await shownIn(board, root.id)]).toEqual([[mine(lead), mine(worker)].sort(), []])
})

test('a post of an agent to another agent before it took the post of the person ends nothing, and each row comes with its own event', async () => {
  const clock = fakeClock()
  const queue = queueOf(clock)
  const told: BoardEvent[] = []
  const { board, served } = await boardOn({ clock, sessions: queue.sessions, told: (event) => void told.push(event) })
  const root = await board.post(you, 'dev', `@[${mine(worker)}] start`)
  await clock.advance(1_000)
  await board.reply(worker, root.id, '@lead a question for you')
  await clock.advance(1_000)
  const post = await board.reply(you, root.id, `@[${mine(worker)}] and now?`)
  queue.run(worker)
  queue.hold(post.id, worker)
  served.mailChanged(post.id)
  const shown = await shownIn(board, root.id)
  await clock.advance(1_000)
  await board.reply(worker, root.id, 'now this')

  expect(shown).toEqual([mine(worker)])
  expect(told.filter((event) => event.type === 'thread.status').map((event) => (event.payload as { status: string | null }).status)).toEqual(['thinking', null])
})

const answeredOf = async (board: Board, id: string) => (await board.inboxItems(you, {})).items.find((item) => item['thread'] === id)?.['isAnswered']

test('an item is answered once the person replied after what last reached them', async () => {
  const { board, clock } = await boardOn()
  const id = await reachedBy(board, clock, 'tag')
  const before = await answeredOf(board, id)
  await clock.advance(1_000)
  await board.reply(you, id, 'on it')

  expect([before, await answeredOf(board, id)]).toEqual([false, true])
})

test('an item is answered once the person reacted after what last reached them', async () => {
  const { board, clock } = await boardOn()
  const id = await reachedBy(board, clock, 'tag')
  await clock.advance(1_000)
  await board.react(you, id, 'thumbs_up')

  expect(await answeredOf(board, id)).toBe(true)
})

test('an item is not answered once a newer post reaches the person after the answer', async () => {
  const { board, clock } = await boardOn()
  const id = await reachedBy(board, clock, 'tag')
  await clock.advance(1_000)
  await board.reply(you, id, 'on it')
  const answered = await answeredOf(board, id)
  await clock.advance(1_000)
  await board.reply(worker, id, '@[person] one more thing')

  expect([answered, await answeredOf(board, id)]).toEqual([true, false])
})

test('marking an item unread takes the answer back, also for an item that came back from Done', async () => {
  const { board, clock } = await boardOn()
  const id = await reachedBy(board, clock, 'tag')
  await clock.advance(1_000)
  await board.reply(you, id, 'on it')
  await clock.advance(1_000)
  await board.inboxMark(you, id, { unread: true })
  const marked = await answeredOf(board, id)
  await clock.advance(1_000)
  await board.reply(you, id, 'and again')
  await clock.advance(1_000)
  await board.inboxDone(you, id)
  await clock.advance(1_000)
  await board.inboxMark(you, id, { unread: true })
  const { items } = await board.inboxItems(you, { unread: true })

  expect([marked, items.find((item) => item['thread'] === id)?.['isAnswered']]).toEqual([false, false])
})

test('a question answered in a direct message is answered, also after the Board is opened again, until a later tag in its thread', async () => {
  const { board, clock, store } = await boardOn()
  await board.openDirect(you, { agent: talker })
  const asked = await board.post(talker, direct, '@[person] ship it? #question')
  await clock.advance(1_000)
  await board.post(you, direct, { text: 'one note first', answers: [] })
  const noted = await answeredOf(board, asked.id)
  await clock.advance(1_000)
  await board.post(you, direct, { text: 'yes', answers: [asked.id] })
  const answered = await answeredOf(board, asked.id)
  const reopened = (await boardOn({ store, clock })).board
  const again = await answeredOf(reopened, asked.id)
  await clock.advance(1_000)
  await reopened.reply(talker, asked.id, '@[person] one more thing')

  expect([noted, answered, again, await answeredOf(reopened, asked.id)]).toEqual([false, true, true, false])
})

test('the end of a thread does not answer an item', async () => {
  const { board, clock } = await boardOn()
  const id = await reachedBy(board, clock, 'block')
  await board.tasksCancel(lead, id, 'replaced')

  expect(await answeredOf(board, id)).toBe(false)
})

const closedOf = async (board: Board, id: string) => {
  const message = (await board.thread(you, id)).message as BoardMessage & { closed?: { by: string; as: string } }
  return [message.closed === undefined ? null : [message.closed.by, message.closed.as], message.task?.['state'] ?? null, message.labels['board.task'] ?? null]
}

test('a person and an agent close a plain post as completed or canceled and open it again, with no proof and no reason, and a closed post is no task', async () => {
  const { board } = await boardOn()
  const first = await board.post(lead, 'dev', 'talk about the checkout')
  const second = await board.post(lead, 'dev', 'another thought')
  const reply = await board.reply(worker, first.id, 'a reply')

  await board.tasksComplete(you, first.id)
  await board.tasksCancel(worker, second.id)
  const closed = [await closedOf(board, first.id), await closedOf(board, second.id)]
  const again = await board.tasksComplete(you, first.id).then(() => 'closed', (error: Error) => error.message)
  const onReply = await board.tasksComplete(you, reply.id).then(() => 'closed', (error: Error) => error.message)
  await board.tasksReopen(worker, first.id)
  await board.tasksReopen(you, second.id)

  expect(closed).toEqual([[['person', 'completed'], null, null], [[`person+${worker}`, 'canceled'], null, null]])
  expect([again, onReply]).toEqual([`#${first.id} is closed as completed`, `#${reply.id} is a reply, and only a thread closes`])
  expect([await closedOf(board, first.id), await closedOf(board, second.id)]).toEqual([[null, null, null], [null, null, null]])
  expect((await board.tasksList(lead, { channel: 'dev' })).tasks).toEqual([])
  expect((await board.thread(you, first.id)).replies.map((each) => each.text)).toEqual(['a reply'])
})

test('a person and an agent complete and cancel a task in any open state with no proof and no reason, and an old claim proves nothing on a task another session holds now', async () => {
  const { board } = await boardOn()
  const ready = (await board.tasksCreate(lead, 'dev', 'ready work')).task
  const waiting = (await board.tasksCreate(lead, 'dev', { text: 'waiting work', needs: [ready.id] })).task
  const held = (await board.tasksCreate(lead, 'dev', 'held work')).task
  const old = (await board.tasksClaim(worker, held.id)) as BoardClaim
  await (board as unknown as { tasksRelease: (as: string, id: string, proof: { epoch: number; token: string }) => Promise<unknown> }).tasksRelease(worker, held.id, { epoch: old.epoch, token: old.token })
  const now = (await board.tasksClaim(lead, held.id, { lease: 3600 })) as BoardClaim

  const stale = await board.tasksComplete(worker, held.id, { epoch: old.epoch, token: old.token }).then(() => 'completed', (error: Error) => error.message)
  await board.tasksComplete(you, held.id)
  await board.tasksCancel(worker, waiting.id)
  await board.tasksComplete(lead, ready.id)

  expect([stale, now.epoch]).toEqual([`this claim on #${held.id} is over: claim it again`, old.epoch + 1])
  expect(await Promise.all([held, waiting, ready].map(async (each) => (await board.thread(you, each.id)).message.task?.['state']))).toEqual(['completed', 'canceled', 'completed'])
})

test('closing a post frees a task blocked by a reply in it, and a reopened post is the post it was', async () => {
  const { board } = await boardOn()
  const post = await board.post(lead, 'dev', 'the question')
  const asked = await board.reply(lead, post.id, 'which one?')
  const { task } = await board.tasksCreate(lead, 'dev', { text: 'wait for the answer', needs: [asked.id] })

  await board.tasksComplete(you, post.id)

  expect([(await board.thread(you, task.id)).message.task?.['state'], (await closedOf(board, post.id))[0]]).toEqual(['ready', ['person', 'completed']])
})

test('a reopened task with no reason posts no reply, and one with a reason posts it', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'dev', 'work')
  await board.tasksCancel(you, task.id)

  await board.tasksReopen(you, task.id)
  await board.tasksCancel(you, task.id)
  await board.tasksReopen(you, task.id, 'needed after all')

  expect((await board.thread(you, task.id)).replies.map((reply) => reply.text)).toEqual(['Reopened: needed after all'])
})

test('cmod board tasks complete, cancel, and reopen close a plain post and open it again, a task completes with a claim file left from a claim that lapsed, and read says who closed a post', async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: lead }, 'board', ...args)
  const post = JSON.parse((await as('post', 'work', 'talk about the build', '--json')).stdout) as BoardMessage
  const task = (JSON.parse((await as('tasks', 'create', 'work', 'fix the build', '--json')).stdout) as { task: BoardMessage }).task

  const completed = await as('tasks', 'complete', post.id)
  const closedText = (await as('read', post.id)).stdout
  const reopened = await as('tasks', 'reopen', post.id)
  const canceled = await as('tasks', 'cancel', post.id)
  const canceledText = (await as('read', post.id)).stdout
  const claimed = await as('tasks', 'claim', task.id)
  const kept = await readFile(claimFile(task.id).replace(storeFolder(process.env), storeFolder({ HOME: home })), 'utf8')
  await as('tasks', 'release', task.id)
  await writeFile(claimFile(task.id).replace(storeFolder(process.env), storeFolder({ HOME: home })), kept)
  const lapsed = await as('tasks', 'complete', task.id)
  serving.child.kill()
  await serving.child.exited

  expect([completed.stderr, reopened.stderr, canceled.stderr, claimed.stderr, lapsed.stderr]).toEqual(['', '', '', '', ''])
  expect([closedText, canceledText].map((text) => /closed {2}(completed|canceled) · by /.exec(text)?.[1])).toEqual(['completed', 'canceled'])
})

test('cmod sessions list --running shows in task the Board task a session claimed with cmod board tasks claim, and none once it releases it', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: worker, cwd: home, kind: 'interactive', status: 'idle' }) })
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: worker }, ...args)
  const taskOf = async () => (JSON.parse((await as('sessions', 'list', '--running', '--json')).stdout) as { id: string; task?: { message: { id: string } } }[]).find((row) => row.id === worker)?.task?.message.id ?? null
  const made = JSON.parse((await as('board', 'tasks', 'create', 'work', 'fix the build', '--json')).stdout) as { task: BoardMessage }

  const before = await taskOf()
  await as('board', 'tasks', 'claim', made.task.id)
  const claimed = await taskOf()
  await as('board', 'tasks', 'release', made.task.id)
  const released = await taskOf()
  serving.child.kill()
  await serving.child.exited

  expect([before, claimed, released]).toEqual([null, made.task.id, null])
})

test('cmod board tasks create makes a task of a plain post, answers the same key with that task, and refuses another key', async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: worker }, ...args)
  const post = JSON.parse((await as('board', 'post', 'work', 'ship the fix', '--json')).stdout) as { id: string }

  const first = await as('board', 'tasks', 'create', post.id, '--for', worker, '--idempotency-key', 'take-on')
  const again = await as('board', 'tasks', 'create', post.id, '--for', worker, '--idempotency-key', 'take-on')
  const other = await as('board', 'tasks', 'create', post.id)
  const claimed = await as('board', 'tasks', 'claim', post.id)
  serving.child.kill()
  await serving.child.exited

  expect([first.stderr, again.stderr, claimed.stderr]).toEqual(['', '', ''])
  expect([first.stdout, again.stdout]).toEqual([`#${post.id}\n`, `#${post.id}\n`])
  expect(other.stderr).toContain(`#${post.id} is a task already`)
  expect(claimed.stdout).toContain(`#${post.id}  yours until`)
})

test('an external agent registers its name with profile({ external: true }), replicates across devices, is addressable before its first post, and renames without renaming the person', async () => {
  const { mac, devbox, sync } = await linkedDevices()
  const externalId = 'ag_abcdefghijkl'
  const external = accountOf(`person+${externalId}`)
  await mac.board.profile(you, { name: 'Jordan' })

  const registered = await mac.board.profile(external, { name: 'T3 Backend', external: true })
  sync()

  expect(registered).toEqual({ name: 'T3 Backend' })
  // Person's name is untouched
  const byPerson = await mac.board.post(you, 'dev', 'ping @T3 Backend')
  expect(byPerson.author.name).toBe('Jordan')
  // Addressable by name before its first post: mention, task assignment, DM, accountsList
  const assigned = await mac.board.tasksCreate(you, 'dev', { text: 'check parser', for: 'T3 Backend' })
  expect(assigned.task.task?.['for']).toBe(`person+${externalId}`)
  const dm = await mac.board.openDirect(you, { agent: 'T3 Backend' })
  expect(dm.path).toBe(`dm/${externalId}`)
  const listed = await mac.board.accountsList(you)
  expect(listed.find((each) => each.id === `person+${externalId}`)).toMatchObject({ id: `person+${externalId}`, kind: 'agent', name: 'T3 Backend' })

  // Posts show its registered name on both devices, and renaming works without repeating external: true
  const first = await mac.board.post(external, 'dev', 'hello from t3')
  expect(first.author).toEqual({ kind: 'agent', handle: externalId.slice(0, 8), name: 'T3 Backend', avatar: null })
  sync()
  expect((await devbox.board.thread(you, first.id)).message.author.name).toBe('T3 Backend')

  await mac.board.profile(external, { name: 'T3 API' })
  expect((await mac.board.thread(you, first.id)).message.author.name).toBe('T3 API')
  expect((await mac.board.thread(you, byPerson.id)).message.author.name).toBe('Jordan')

  // Only an agent can be registered as external
  await expect(mac.board.profile(you, { name: 'Jordan', external: true })).rejects.toThrow('external:')
})

test('wakes for an external agent go to woke instead of sessions.wake, while managed agents still use sessions.wake', async () => {
  const externalWakes: Wake[] = []
  const told: BoardEvent[] = []
  const { board, wakes } = await boardOn({ woke: (wake) => externalWakes.push(wake), told: (event) => told.push(event) })
  const externalId = 'ag_mnopqrstuvwx'
  const external = accountOf(`person+${externalId}`)
  await board.profile(external, { name: 'T3 Worker', external: true })

  expect(told.some((event) => event.type === 'label.changed' && event.payload['kind'] === 'name' && event.payload['id'] === 't3 worker' && event.payload['label'] === externalId)).toBe(true)

  const thread = await board.post(external, 'dev', 'ready for work')
  await board.reply(you, thread.id, 'please check the logs')
  await board.post(you, 'dev', `hi @[person+${worker}]`)

  expect(externalWakes.map((wake) => wake.session)).toEqual([externalId])
  expect(wakes.map((wake) => wake.session)).toEqual([worker])
})

test('cmod board profile --external --as person+ag_... and cmod board wakes --json stream external wakes over cmod serve', async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const externalId = 'ag_abcdefghijkl'
  const externalAccount = `person+${externalId}`
  const reg = await cmodWith(home, {}, 'board', 'profile', '--name', 'T3 CLI', '--external', '--as', externalAccount)
  expect(reg.stderr).toBe('')
  expect(reg.stdout.trim()).toBe('named T3 CLI')

  const wakesProc = startCmodWith(home, {}, 'board', 'wakes', '--json')
  await new Promise((resolve) => setTimeout(resolve, 250))
  const posted = await cmodWith(home, {}, 'board', 'post', 'dev', 'hello from external', '--as', externalAccount, '--json')
  expect(posted.stderr).toBe('')
  const message = JSON.parse(posted.stdout) as BoardMessage
  expect(message.author.name).toBe('T3 CLI')

  const replied = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: worker }, 'board', 'reply', message.id, `@[person+${externalId}] ping`)
  expect(replied.stderr).toBe('')

  const wakeLine = await wakesProc.firstLine()
  const wake = JSON.parse(wakeLine) as Wake
  expect(wake.session).toBe(externalId)
  expect(wake.text).toContain('<board-event>')
  expect(wake.text).toContain('ping')

  wakesProc.child.kill()
  await wakesProc.child.exited
  serving.child.kill()
  await serving.child.exited
})

test('external wakes persist until acked and fire when mentions arrive via sync from another device', async () => {
  const { mac, devbox, sync } = await linkedDevices()
  const externalId = 'ag_zxcvbnm23456'
  const external = accountOf(`person+${externalId}`)
  await mac.board.profile(external, { name: 'T3 Synced', external: true })
  sync()

  // Post on devbox mentioning the external agent and sync to mac
  const post = await devbox.board.post(you, 'dev', `@[person+${externalId}] please check from devbox`)
  sync()
  await new Promise((resolve) => setTimeout(resolve, 20))

  const pending = await mac.board.pendingWakes(you, externalId)
  expect(pending.length).toBe(1)
  expect(pending[0]?.session).toBe(externalId)
  expect(pending[0]?.post).toBe(post.id)
  expect(pending[0]?.key).toBeDefined()

  await mac.board.ackWake(you, pending[0]!.key!)
  expect(await mac.board.pendingWakes(you, externalId)).toEqual([])
})

test('a post that mentions two external agents wakes each of them, and acking one keeps the wake of the other', async () => {
  const externalWakes: Wake[] = []
  const { board } = await boardOn({ woke: (wake) => externalWakes.push(wake) })
  const [first, second] = ['ag_aaaaaaaaaaaa', 'ag_bbbbbbbbbbbb']
  await board.profile(accountOf(`person+${first}`), { name: 'T3 A', external: true })
  await board.profile(accountOf(`person+${second}`), { name: 'T3 B', external: true })

  await board.post(you, 'dev', `@[person+${first}] and @[person+${second}] please look`)

  expect(externalWakes.map((wake) => wake.session).sort()).toEqual([first, second])
  expect(new Set(externalWakes.map((wake) => wake.key)).size).toBe(2)
  const pendingFirst = await board.pendingWakes(you, first)
  const pendingSecond = await board.pendingWakes(you, second)
  expect(pendingFirst.length).toBe(1)
  expect(pendingSecond.length).toBe(1)
  await board.ackWake(you, pendingFirst[0]!.key!)
  expect(await board.pendingWakes(you, first)).toEqual([])
  expect((await board.pendingWakes(you, second)).length).toBe(1)
})

test("a person's look is the avatar of every post and event of theirs and is listed in the labels, a picture must be a stored file, and an agent's look stays in its own file", async () => {
  const { board } = await boardOn()
  const before = await board.post(you, 'dev', 'no look yet')
  expect(before.author.avatar).toBeNull()
  expect((await board.labels(you)).looks).toEqual({})

  const look = { color: 'blue', icon: 'star' }
  const set = await board.profile(you, { look })
  const after = await board.post(you, 'dev', 'with a look')
  expect(set.look).toEqual(look)
  expect(after.author.name).toBe(before.author.name)
  expect(after.author.avatar).toEqual(look)
  expect((await board.thread(you, before.id)).message.author.avatar).toEqual(look)
  expect((await board.labels(you)).looks).toEqual({ person: look })

  const file = await board.upload(you, { data: Buffer.from('face').toString('base64'), name: 'me.png' })
  await board.profile(you, { name: 'Jo', look: { picture: file.id } })
  expect((await board.post(you, 'dev', 'with a picture')).author.avatar).toEqual({ picture: file.id })
  expect((await board.post(you, 'dev', 'named')).author.name).toBe('Jo')
  expect((await board.labels(you)).looks).toEqual({ person: { picture: file.id } })

  await expect(board.profile(you, { look: { picture: 'nothing-f00' } })).rejects.toThrow('attachment')
  await expect(board.profile(you, { look: { color: 'x'.repeat(65) } })).rejects.toThrow('color:')
  await expect(board.profile(you, { look: { hue: 'red' } })).rejects.toThrow('hue:')

  const external = accountOf('person+ag_mnopqrstuvwx')
  await board.profile(external, { name: 'T3 Worker', external: true })
  await expect(board.profile(external, { look })).rejects.toThrow('look:')
  expect((await board.post(external, 'dev', 'agent')).author.avatar).toBeNull()

  await board.profile(you, { look: null })
  expect((await board.post(you, 'dev', 'cleared')).author.avatar).toBeNull()
  expect((await board.labels(you)).looks).toEqual({})
})
