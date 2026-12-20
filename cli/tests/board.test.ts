import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import type { BoardAttachment, BoardChannel, BoardChannels, BoardClaim, BoardEvent, BoardEvents, BoardWrite, BoardInboxPage, BoardLabels, BoardMessage, BoardScheduleView, BoardTasks, BoardThread, BoardThreads } from '@cmodjs/core/src/mod.js'
import { aliasOfRoot } from '../src/board/aliases.js'
import { claimFile } from '../src/board/claims.js'
import { nextCron, parseCron } from '../src/board/cron.js'
import { RpcUnreached } from '@cmodjs/core/src/runtime/rpc.js'
import { deviceRestMs, deviceWaitMs, openBoard, readBoard, type BoardPeer, type BoardSessions } from '../src/board/route.js'
import type { Wake } from '../src/board/wake.js'
import { retriedAfterDeadline } from '../src/board/retry.js'
import { ifMissing } from '../src/files.js'
import { storeFolder } from '@cmodjs/core/src/records.js'
import { cmod, cmodWith, deleteTemporaryHomes, spawningTestLimitMs, startCmodWith, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)

const folders: string[] = []

afterAll(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
  await deleteTemporaryHomes()
})

const device = '6649fe3715ce42ba91d9ea8ff5b8f67f'
const worker = '11111111-2222-4333-8444-555555555555'
const lead = '99999999-8888-4777-8666-555555555555'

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
  tasksComplete(as: string | null, id: string, proof: unknown, result?: string): Promise<BoardMessage>
  tasksBlock(as: string | null, id: string, reason: string, options?: { readonly kind?: string; readonly message?: string }): Promise<BoardMessage>
  tasksAssign(as: string | null, id: string, actor: string): Promise<BoardMessage>
  tasksCancel(as: string | null, id: string, reason: string): Promise<BoardMessage>
  tasksReopen(as: string | null, id: string, reason: string): Promise<BoardMessage>
  inboxItems(as: string | null, query?: unknown): Promise<BoardInboxPage>
  inboxMark(as: string | null, id: string, options?: unknown): Promise<unknown>
  inboxDone(as: string | null, id: string): Promise<unknown>
  inboxSave(as: string | null, id: string): Promise<BoardInboxPage['items'][number]>
  inboxUnsave(as: string | null, id: string): Promise<unknown>
  inboxSettings(as: string | null): Promise<{ readonly paused: string | null; readonly levels: Readonly<Record<string, string>> }>
  react(as: string | null, id: string, emoji: string, options?: unknown): Promise<unknown>
  inboxUnfollow(as: string | null, id: string): Promise<unknown>
  inboxFollow(as: string | null, target: string | { readonly channel?: string; readonly id?: string }): Promise<unknown>
  inboxRestoreFollows(as: string | null): Promise<{ readonly restored: number }>
  inboxMarkAll(as: string | null): Promise<{ readonly marked: number }>
  inboxLevel(as: string | null, channel: string, level: string): Promise<{ readonly channel: string; readonly level: string }>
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
  createChannel(as: string | null, path: string, options?: unknown): Promise<{ channel: BoardChannel; created: boolean }>
  renameChannel(as: string | null, path: string, to: string): Promise<BoardChannel>
  archiveChannel(as: string | null, path: string): Promise<BoardChannel>
  unarchiveChannel(as: string | null, path: string): Promise<BoardChannel>
  deleteChannel(as: string | null, path: string): Promise<{ ok: true }>
}

async function boardOn(options: { readonly store?: string; readonly device?: string; readonly clock?: ReturnType<typeof fakeClock>; readonly sessions?: Partial<BoardSessions>; readonly run?: (command: string, folder: string) => Promise<{ exit: number; output: string }>; readonly peers?: () => Promise<readonly BoardPeer[]>; readonly changed?: () => void; readonly told?: (event: BoardEvent) => void; readonly ask?: (write: BoardWrite) => Promise<readonly unknown[]>; readonly report?: (error: unknown) => void } = {}) {
  const store = options.store ?? (await mkdtemp(join(tmpdir(), 'cmod-board-')))
  if (options.store === undefined) folders.push(store)
  const clock = options.clock ?? fakeClock()
  const wakes: Wake[] = []
  const served = openBoard({
    store,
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
    ...(options.changed === undefined ? {} : { changed: options.changed }),
    ...(options.told === undefined ? {} : { told: options.told }),
    ...(options.ask === undefined ? {} : { ask: options.ask }),
  })
  await served.opened
  return { board: served.implementation as unknown as Board, served, store, clock, wakes }
}

const devboxDevice = '0a1b2c3d4e5f40718293a4b5c6d7e8f9'

async function linkedDevices(holds: { readonly mac?: (session: string) => boolean; readonly devbox?: (session: string) => boolean } = {}, devboxStore?: string, macSessions: Partial<BoardSessions> = {}) {
  const clock = fakeClock()
  const reached: { devbox: boolean | 'silent' | 'refused' } = { devbox: true }
  const calls = { devbox: 0 }
  const requests: { devbox: (readonly [unknown, unknown])[] } = { devbox: [] }
  const asked = Promise.withResolvers<void>()
  const boards: { mac?: Awaited<ReturnType<typeof boardOn>>; devbox?: Awaited<ReturnType<typeof boardOn>> } = {}
  const peerOf = (name: 'mac' | 'devbox', key: string): BoardPeer => ({
    key,
    name,
    isDevice: true,
    call: async (method, args, signal) => {
      if (name === 'devbox') calls.devbox += 1
      if (name === 'devbox') requests.devbox.push(method === 'local' ? [args[0], (args[1] as readonly unknown[])[1]] : [method, args[1]])
      if (name === 'devbox' && reached.devbox === 'refused') throw new Error('anyhost carries at most 2 cmod messages a second from each machine, so this message did not go.')
      if (name === 'devbox' && reached.devbox === 'silent') {
        asked.resolve()
        return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }))
      }
      if (name === 'devbox' && !reached.devbox) throw new RpcUnreached('The cmod serve of devbox has not linked yet.')
      const served = boards[name]?.served.implementation as unknown as Record<string, (...args: readonly unknown[]) => unknown> | undefined
      return served?.[method]?.(...args)
    },
  })
  const told: { mac: BoardEvent[]; devbox: BoardEvent[] } = { mac: [], devbox: [] }
  const toldWaits: { readonly text: string; readonly resolve: () => void }[] = []
  const toldMac = (text: string) => new Promise<void>((resolve) => (told.mac.some((event) => event.message?.text === text) ? resolve() : void toldWaits.push({ text, resolve })))
  const tellMac = (event: BoardEvent) => {
    told.mac.push(event)
    for (const each of toldWaits.filter((wait) => wait.text === event.message?.text)) each.resolve()
  }
  boards.mac = await boardOn({ clock, sessions: { holds: async (session) => holds.mac?.(session) ?? true, ...macSessions }, peers: async () => [peerOf('devbox', '0a1b2c3d')], changed: () => boards.devbox?.served.heard('6649fe37'), told: tellMac })
  boards.devbox = await boardOn({ clock, device: devboxDevice, ...(devboxStore === undefined ? {} : { store: devboxStore }), sessions: { holds: async (session) => holds.devbox?.(session) ?? true }, peers: async () => [peerOf('mac', '6649fe37')], changed: () => boards.mac?.served.heard('0a1b2c3d'), told: (event) => told.devbox.push(event) })
  boards.mac.served.heard('0a1b2c3d')
  boards.devbox.served.heard('6649fe37')
  return { mac: boards.mac, devbox: boards.devbox, clock, reached, calls, requests, told, toldMac, asked: asked.promise }
}

const repliesOf = async (board: Board, id: string) => (await board.thread(null, id)).replies.map((reply) => reply.text)

test('a post and its replies read back as one thread, each by the session that wrote it', async () => {
  const { board } = await boardOn()
  const root = await board.post(worker, 'dev', { text: 'checkout times out', labels: { kind: 'bug' } })
  const reply = await board.reply(lead, root.id, 'on it')

  const thread = await board.thread(null, reply.id)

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

  const thread = await board.thread(null, post.id)

  expect(thread.message.references).toEqual([
    { kind: 'thread', id: target.id, start: text.indexOf(`#${target.id}`), end: text.indexOf(`#${target.id}`) + target.id.length + 1, label: 'Checkout times out' },
    { kind: 'thread', id: answer.id, start: text.indexOf(`#${answer.id}`), end: text.indexOf(`#${answer.id}`) + answer.id.length + 1, label: 'Checkout times out' },
    { kind: 'agent', id: lead, start: text.indexOf('@[person+'), end: text.length, label: 'Lead' },
  ])
  expect(target.references).toEqual([])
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
  expect((await board.thread(null, reply.id)).message.id).toBe(first.id)
})

test('a thread made before th_ ids shows as a th_ id, and its old id and its th_ id both read and take a reply', async () => {
  const first = await boardOn()
  const made = await first.board.post(worker, 'dev', 'checkout times out')
  await first.board.reply(lead, made.id, 'on it')
  const text = (await readFile(join(first.store, 'board', 'dev', `${made.id}.jsonl`), 'utf8')).replaceAll(`${made.id}-`, '6649fe37-').replaceAll(made.id, '6649fe37-1')
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-old-'))
  folders.push(store)
  await mkdir(join(store, 'board', 'dev'), { recursive: true })
  await writeFile(join(store, 'board', 'dev', '6649fe37-1.jsonl'), text)
  const { board } = await boardOn({ store })
  const alias = aliasOfRoot('6649fe37-1')

  const byOld = await board.thread(null, '6649fe37-1')
  await board.reply(lead, '6649fe37-1', 'by the old id')
  await board.reply(lead, alias, 'by the th_ id')

  expect(byOld.message.id).toBe(alias)
  expect(byOld.replies.map((reply) => reply.re)).toEqual([alias])
  expect((await board.thread(null, alias)).replies.map((reply) => reply.text)).toEqual(['on it', 'by the old id', 'by the th_ id'])
  expect((await board.threads(null, { channel: 'dev' })).threads.map((each) => each.message.id)).toEqual([alias])
})

test("a device that is off past a thread's lease hands the thread to the device that writes to it, and takes it back through that device when it returns", async () => {
  const { mac, devbox, clock, reached } = await linkedDevices()
  const there = await devbox.board.post(worker, 'dev', 'the devbox build is red')
  await mac.board.reply(lead, there.id, 'looking')
  await mac.board.threads(null, { channel: 'dev' })
  reached.devbox = false

  const early = await mac.board.reply(lead, there.id, 'still there?').catch((error: unknown) => (error as Error).message)
  await clock.advance(61_000)
  const taken = await mac.board.reply(lead, there.id, 'taking it')
  reached.devbox = true
  mac.served.heard('0a1b2c3d')
  devbox.served.heard('6649fe37')
  await devbox.board.threads(null, { channel: 'dev' })
  await devbox.board.reply(worker, there.id, 'back')

  expect(early).toContain('offline')
  expect(taken.re).toBe(there.id)
  expect(await repliesOf(mac.board, there.id)).toEqual(['looking', 'taking it', 'back'])
  expect(await repliesOf(devbox.board, there.id)).toEqual(['looking', 'taking it', 'back'])
  expect(await readdir(join(mac.store, 'board', 'dev'))).toEqual([`${there.id}.jsonl`])
})

test("a thread in a session's log on a device that is off past its lease is taken by the device that writes to it", async () => {
  const made = await boardOn()
  const root = await made.board.post(worker, 'dev', 'checkout times out')
  await made.board.reply(lead, root.id, 'on it')
  const text = (await readFile(join(made.store, 'board', 'dev', `${root.id}.jsonl`), 'utf8')).replaceAll(`${root.id}-`, `${lead}-`).replaceAll(root.id, `${lead}-1`)
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-session-'))
  folders.push(store)
  await mkdir(join(store, 'sessions', lead, 'threads'), { recursive: true })
  await writeFile(join(store, 'sessions', lead, 'threads', `${lead}-1.jsonl`), text)
  const { mac, devbox, clock, reached } = await linkedDevices({ mac: () => false, devbox: () => true }, store)
  await devbox.served.openSession(lead)
  await mac.board.threads(null, { channel: 'dev' })
  reached.devbox = false

  await expect(mac.board.reply(lead, `${lead}-1`, 'still there?')).rejects.toThrow('offline')
  await clock.advance(61_000)
  await mac.board.reply(lead, `${lead}-1`, 'taking it')

  expect(await repliesOf(mac.board, `${lead}-1`)).toEqual(['on it', 'taking it'])
})

test("a post that names a thread stored under an old id by its th_ id labels the reference with that thread's first line", async () => {
  const first = await boardOn()
  const made = await first.board.post(worker, 'dev', 'Checkout times out\nit takes 40 s')
  const text = (await readFile(join(first.store, 'board', 'dev', `${made.id}.jsonl`), 'utf8')).replaceAll(`${made.id}-`, '6649fe37-').replaceAll(made.id, '6649fe37-1')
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
  const text = (await readFile(join(first.store, 'board', 'dev', `${made.id}.jsonl`), 'utf8')).replaceAll(`${made.id}-`, '6649fe37-').replaceAll(made.id, '6649fe37-1')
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
  expect((await board.labels(null)).threads).toEqual({ [alias]: 'Checkout is slow', '6649fe37-1': 'Checkout is slow' })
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

test("a device reads an agent record another device keeps, so its actors for that agent's old session forms read as the agent", async () => {
  const { mac, devbox } = await linkedDevices({}, undefined, { ...asAgent, agentRecords: () => [[worker, agent, 1]] })
  await mac.board.post(lead, 'dev', 'the mac knows the agent')

  await devbox.board.threads(null, { channel: 'dev' })
  const written = await devbox.board.post(worker, 'dev', 'the devbox writes as the session')

  expect(written.by.actor).toBe(`person+${agent}`)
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
  const idsFor = async (named: string, state?: string) => (await board.tasksList(null, { for: named, ...(state === undefined ? {} : { state }) })).tasks.map((each) => each.id)

  expect([(await idsFor(worker)).toSorted(), (await idsFor(forked)).toSorted(), (await idsFor(agent)).toSorted()]).toEqual(Array.from({ length: 3 }, () => [assigned.task.id, claimed.task.id].toSorted()))
  expect(await idsFor(worker, 'claimed')).toEqual([claimed.task.id])
})

test('delete turns one message into a tombstone for its author or the person, refuses another session, and leaves the rest of the thread', async () => {
  const { board } = await boardOn()
  const root = await board.post(lead, 'dev', 'root')
  const mine = await board.reply(lead, root.id, 'a wrong reply')
  const other = await board.reply(worker, root.id, 'a right reply')
  const third = await board.reply(worker, root.id, 'a reply the person removes')
  const view = async () => (await board.thread(null, root.id)).replies.map((reply) => [reply.id, reply.text, reply.deleted])

  await expect(board.delete(worker, mine.id)).rejects.toMatchObject({ data: { code: 'forbidden' } })
  await board.delete(lead, mine.id)
  await board.delete(null, third.id)
  await board.delete(null, third.id)

  expect(await view()).toEqual([[mine.id, '', true], [other.id, 'a right reply', false], [third.id, '', true]])
  await expect(board.delete(lead, `${root.id}-zzz`)).rejects.toThrow('No device holds thread')
})

test('move refiles one thread whole in another channel, with its replies, labels, and task, and the new channel keeps it after a restart', async () => {
  const first = await boardOn()
  const { board, store } = first
  const { task } = await board.tasksCreate(lead, 'dev', { text: 'wrong channel', labels: { step: 'fix' } })
  const reply = await board.reply(worker, task.id, 'a reply')
  const stays = await board.post(lead, 'dev', 'stays in dev')

  const moved = await board.move(lead, reply.id, 'ops')
  await board.reply(worker, task.id, 'a reply after the move')
  const listed = async (named: Board, channel: string) => (await named.threads(null, { channel })).threads.map((each) => each.message.id)

  expect(moved.id).toBe(task.id)
  expect([await listed(board, 'ops'), await listed(board, 'dev')]).toEqual([[task.id], [stays.id]])
  const thread = await board.thread(null, task.id)
  expect([thread.message.channel, thread.message.labels['step'], thread.message.task?.['state'], ...thread.replies.map((each) => each.channel)]).toEqual(['ops', 'fix', 'ready', 'ops', 'ops'])
  await expect(board.move(lead, task.id, 'ops')).resolves.toMatchObject({ channel: 'ops' })

  const again = await boardOn({ store })
  expect([await listed(again.board, 'ops'), (await again.board.thread(null, task.id)).replies.map((each) => each.text)]).toEqual([[task.id], ['a reply', 'a reply after the move']])
})

test('a file uploaded to the Board posts by its id or as uploaded, reads back on the message with the name, type, and size the Board stored, and downloads whole', async () => {
  const { board } = await boardOn()
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3])
  const shot = await board.upload(worker, { data: Buffer.from(png).toString('base64'), name: '../shots/after.png' })
  const log = await board.upload(worker, { data: Buffer.from('ran 12 tests\n').toString('base64'), name: 'playwright.log', type: 'text/plain; charset=utf-8' })

  const root = await board.post(worker, 'dev', { text: 'fixed, see after', attachments: [shot.id] })
  const reply = await board.reply(lead, root.id, { text: 'and the log', attachments: [log] })
  const thread = await board.thread(null, root.id)
  const downloaded = await board.download(lead, shot.id)

  expect(shot).toEqual({ id: expect.stringMatching(/^6649fe37-f[0-9a-f]{32}$/), name: 'after.png', type: 'image/png', size: 12 })
  expect(log).toMatchObject({ name: 'playwright.log', type: 'text/plain', size: 13 })
  expect(thread.message.attachments).toEqual([shot])
  expect(thread.replies.map((each) => each.attachments)).toEqual([[log]])
  expect(reply.attachments).toEqual([log])
  expect({ ...downloaded, data: [...Buffer.from(downloaded.data, 'base64')] }).toEqual({ ...shot, data: [...png] })
})

test('the Board refuses a post that names a file it never stored, more than 10 files, a file over 4 MB, and a name that starts with a dot', async () => {
  const { board } = await boardOn()
  const file = await board.upload(worker, { data: 'aGk=', name: 'hi.txt' })

  await expect(board.post(worker, 'dev', { text: 'see', attachments: ['6649fe37-f00000000000000000000000000000000'] })).rejects.toThrow('attachment not found: 6649fe37-f00000000000000000000000000000000')
  await expect(board.post(worker, 'dev', { text: 'see', attachments: ['not-an-attachment'] })).rejects.toThrow('attachment not found: not-an-attachment')
  await expect(board.post(worker, 'dev', { text: 'see', attachments: Array.from({ length: 11 }, () => file.id) })).rejects.toThrow('a message carries at most 10 files')
  await expect(board.upload(worker, { data: Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64'), name: 'big.bin' })).rejects.toThrow('a file is at most 4 MB')
  await expect(board.upload(worker, { data: 'aGk=', name: '.npmrc' })).rejects.toThrow("attachment names can't start with a dot")
  expect((await board.threads(null, { channel: 'dev' })).threads).toEqual([])
})

test('the Board keeps every thread across a restart of cmod serve', async () => {
  const first = await boardOn()
  const root = await first.board.post(null, 'dev', 'deploys are green again')
  await first.board.reply(worker, root.id, 'confirmed')

  const again = await boardOn({ store: first.store })

  expect(await repliesOf(again.board, root.id)).toEqual(['confirmed'])
  expect((await again.board.post(null, 'dev', 'next')).id).toMatch(/^th_[a-z2-7]{12}$/)
})

test("the Board drops the local.db that cmod 19's Board left in its folder, and keeps every thread", async () => {
  const first = await boardOn()
  await first.board.post(worker, 'dev', 'kept')
  await writeFile(join(first.store, 'board', 'local.db'), 'cmod 19')

  const again = await boardOn({ store: first.store })

  expect(await readdir(join(first.store, 'board'))).not.toContain('local.db')
  expect((await again.board.threads(null, { channel: 'dev' })).threads.map((each) => each.message.text)).toEqual(['kept'])
})

test('a post with an idempotency key posts once, however often it is sent', async () => {
  const { board } = await boardOn()
  const first = await board.post(worker, 'dev', { text: 'once', id: 'deploy-7' })
  const second = await board.post(worker, 'dev', { text: 'once', id: 'deploy-7' })

  expect(second.id).toBe(first.id)
  expect((await board.threads(null, { channel: 'dev' })).threads).toHaveLength(1)
})

test('a label with an if precondition is refused once another writer changed it', async () => {
  const { board } = await boardOn()
  const root = await board.post(null, 'dev', 'take me')
  await board.label(worker, root.id, { set: { owner: 'worker' }, if: { owner: null } })

  await expect(board.label(lead, root.id, { set: { owner: 'lead' }, if: { owner: null } })).rejects.toThrow('owner is set')
  expect((await board.thread(null, root.id)).message.labels).toEqual({ owner: 'worker' })
})

test('threads read only the ones whose root carries a label', async () => {
  const { board } = await boardOn()
  const bug = await board.post(null, 'dev', 'flaky test')
  await board.post(null, 'dev', 'unrelated')
  await board.label(null, bug.id, { set: { kind: 'bug' } })

  expect((await board.threads(null, { channel: 'dev', label: 'kind=bug' })).threads.map((each) => each.message.id)).toEqual([bug.id])
})

test('a label filter that starts with ! or holds != reads the threads that lack the label or any of its values, and a task claim reads it the same way', async () => {
  const { board } = await boardOn()
  const open = await board.post(null, 'dev', { text: 'flaky test', labels: { status: 'open', kind: 'bug' } })
  const answered = await board.post(null, 'dev', { text: 'renamed flag', labels: { status: 'answered' } })
  const plain = await board.post(null, 'dev', 'unrelated')
  const ids = async (label: string | string[]) => (await board.threads(null, { channel: 'dev', label })).threads.map((each) => each.message.id).sort()
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123', labels: { step: 'fix' } })

  expect({
    lacking: await ids('!kind'),
    notOpen: await ids('status!=open'),
    neither: await ids('status!=open|answered'),
    both: await ids(['status', '!kind']),
    claimed: (await board.tasksClaim(worker, { channel: 'work', label: ['!blocked', 'step!=review'] }))?.task.id,
  }).toEqual({ lacking: [answered.id, plain.id].sort(), notOpen: [answered.id, plain.id].sort(), neither: [plain.id], both: [answered.id], claimed: task.id })
  await expect(board.threads(null, { label: '!kind=bug' })).rejects.toThrow('label filters look like key, key=value, key=a|b, !key, or key!=a|b')
  expect(open.labels).toEqual({ status: 'open', kind: 'bug' })
})

const statusEventsOf = (told: readonly BoardEvent[]) => told.filter((event) => event.type === 'thread.status').map((event) => [event.payload['actor'], event.payload['status']])

test('a session that takes in a post shows as thinking in that thread from its delivery, and its reply there clears it', async () => {
  const told: BoardEvent[] = []
  const { board, served, wakes, clock } = await boardOn({ told: (event) => void told.push(event) })
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  const before = await board.thread(lead, root.id)
  served.intake(worker, (wakes[0] as Wake & { readonly post: string }).post)
  const during = await board.thread(lead, root.id)
  await board.reply(worker, root.id, 'looking')
  const after = await board.thread(lead, root.id)

  expect([(wakes[0] as Wake & { readonly post: string }).post, before.statuses, during.statuses, after.statuses]).toEqual([root.id, [], [{ actor: `person+${worker}`, status: 'thinking', since: new Date(clock.now()).toISOString() }], []])
  expect(statusEventsOf(told)).toEqual([[`person+${worker}`, 'thinking'], [`person+${worker}`, null]])
})

test("a session's turn ending clears its status with no reply, and a post it takes in mid-turn shows as thinking the moment it is delivered", async () => {
  const { board, served, wakes } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  served.intake(worker, (wakes[0] as Wake & { readonly post: string }).post)
  served.turnEnded(worker)
  const ended = (await board.thread(lead, root.id)).statuses
  const reply = await board.reply(lead, root.id, 'and this too')
  served.intake(worker, (wakes[1] as Wake & { readonly post: string }).post)

  expect([ended, (await board.thread(lead, root.id)).statuses.map((status) => status.actor), reply.re]).toEqual([[], [`person+${worker}`], root.id])
})

test("a status stays while the session's turn keeps reporting and clears two minutes after it went silent", async () => {
  const told: BoardEvent[] = []
  const { board, served, wakes, clock } = await boardOn({ told: (event) => void told.push(event) })
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  served.intake(worker, (wakes[0] as Wake & { readonly post: string }).post)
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
  for (const session of [worker, lead, 'third']) served.intake(session, first)
  const listed = (await board.threads(lead, { channel: 'work' })).threads

  expect(Object.fromEntries(listed.map(({ message, statuses }) => [message.id, statuses.map((status) => status.actor).sort()]))).toEqual({ [root.id]: [`person+${worker}`, `person+${lead}`, 'person+third'], [other.id]: [] })
})

test('typing tells every subscriber a person types in the thread and writes nothing', async () => {
  const told: BoardEvent[] = []
  const { board } = await boardOn({ told: (event) => void told.push(event) })
  const root = await board.post(lead, 'work', { text: 'review the fix' })
  const written = (await board.poll(null, { all: true })).events.length
  await board.typing(null, root.id)

  expect([told.filter((event) => event.type === 'user.typing').map((event) => event.payload), (await board.poll(null, { all: true })).events.length]).toEqual([[{ thread: root.id, actor: 'person' }], written])
})

test("a post in a thread labeled wake=<session> wakes that session, except its own posts", async () => {
  const { board, wakes } = await boardOn()
  const root = await board.post(lead, 'work', { text: 'review the fix', labels: { wake: worker } })
  await board.reply(worker, root.id, 'looking')
  await board.reply(lead, root.id, 'thanks')
  await board.reply(null, root.id, 'ship it')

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

  expect(wakes.map((wake) => Object.keys(wake).sort())).toEqual([['post', 'session', 'text'], ['post', 'session', 'text']])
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

  for (let read = 0; read < 5; read += 1) await board.thread(null, root.id)
  const withinHalfMinute = asked.filter((session) => session === worker).length
  await clock.advance(31_000)
  await board.thread(null, root.id)

  expect([withinHalfMinute, asked.filter((session) => session === worker).length]).toEqual([0, 1])
})

test('cmod board takes the start of a session id in a wake label, as cmod sessions does, and labels the thread with the whole id', async () => {
  const home = await temporaryHome()
  const id = '7e57ab1e-0000-4000-8000-000000000003'
  await writeFiles(home, { [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/${id}.jsonl`]: '' })
  const serving = startCmodWith(home, { PATH: `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin` }, 'serve')
  await serving.firstLine()

  const posted = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: lead }, 'board', 'post', 'work', 'review the fix', '--label', `wake=${id.slice(0, 8)}`, '--json')
  serving.child.kill()
  await serving.child.exited

  expect([posted.stderr, (JSON.parse(posted.stdout) as BoardMessage).labels]).toEqual(['', { wake: id }])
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

test("a claim renews itself while its holder's session runs, and lapses once the session stops, as a Kubernetes Lease holder renews while alive", async () => {
  const clock = fakeClock()
  let isRunning = true
  const { board } = await boardOn({ clock, sessions: { runs: async (session: string) => session === worker && isRunning } })
  const { task } = await board.tasksCreate(lead, 'work', { text: 'fix CVE-123' })
  const made = (await board.tasksCreate(worker, 'work', { text: 'migrate the schema', claim: true, lease: 30 })) as unknown as { readonly task: { readonly id: string } }
  await board.tasksClaim(worker, task.id, { lease: 30 })

  await clock.advance(200_000)
  const whileRunning = await Promise.all([task.id, made.task.id].map((id) => board.tasksClaim(lead, id).catch((error: { readonly data?: { readonly code?: string } }) => error.data?.code)))
  isRunning = false
  await clock.advance(31_000)

  expect(whileRunning).toEqual(['task_claimed', 'task_claimed'])
  expect(await board.tasksClaim(lead, task.id)).toMatchObject({ task: { id: task.id } })
  expect(await board.tasksClaim(lead, made.task.id)).toMatchObject({ task: { id: made.task.id } })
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

  expect((await board.thread(null, review.id)).message.task).toMatchObject({ state: 'ready' })
  expect(await board.tasksClaim(worker, { channel: 'work' })).toMatchObject({ task: { id: review.id } })
})

test('an event the Board makes by itself, such as a task turning ready, names the Board as its actor, so every event a feed reads has one', async () => {
  const { board } = await boardOn()
  const { task: fix } = await board.tasksCreate(lead, 'work', 'fix it')
  await board.tasksCreate(lead, 'work', { text: 'review it', needs: [fix.id] })
  const claim = (await board.tasksClaim(worker, fix.id)) as BoardClaim
  await board.tasksComplete(worker, fix.id, { epoch: claim.epoch, token: claim.token }, 'fixed in a1b2c3')

  const { events } = await board.poll(null, { last: 100 })

  expect(events.find((event) => event.type === 'task.ready')?.actor).toEqual({ id: 'board', kind: 'system', handle: 'board', name: 'Board', avatar: null })
  expect(events.filter((event) => typeof (event.actor as unknown) !== 'object').map((event) => event.type)).toEqual([])
})

test('poll with last n answers the last n events in order, however large n is, so a client counts a day of events', async () => {
  const { board } = await boardOn()
  for (let each = 0; each < 130; each++) await board.post(lead, 'work', `post ${each}`)

  const { events } = await board.poll(null, { last: 130 })

  expect(events.length).toBe(130)
  expect(events.map((event) => event.createdAt)).toEqual(events.map((event) => event.createdAt).toSorted())
})

test('an at-word whose reader cmod cannot name reaches no one, and the post still reaches every session it mentions', async () => {
  const reported: unknown[] = []
  const { board } = await boardOn({ report: (error) => void reported.push(error), sessions: { titleOf: (session) => (session === 'broken' ? ((): never => { throw new Error('"broken" is no session') })() : session === worker ? 'Fix the login bug' : undefined) } })
  await board.inboxFollow('broken', { channel: 'dev' })

  const root = await board.post(lead, 'dev', `@ghost and @[person+${worker}] please look`)

  expect((await board.inboxItems(worker, { unread: true })).items).toMatchObject([{ thread: root.id, reasons: expect.arrayContaining(['mention']) }])
  expect(reported).toHaveLength(1)
})

test('a name that is no actor never becomes a reader, so a file of one in the inbox stays unread and untouched, and a mention of one writes none', async () => {
  const store = await mkdtemp(join(tmpdir(), 'cmod-board-'))
  folders.push(store)
  const file = join(store, 'inbox', 'person+d7522ce2 copium.jsonl')
  await mkdir(join(store, 'inbox'), { recursive: true })
  await writeFile(file, '{"type":"channel.level","channel":"dev","level":"all","at":"2026-12-17T10:26:09.555Z"}\n')
  const { board } = await boardOn({ store })

  await board.post(lead, 'dev', `@[person+Not.An+Actor] look, @[person+${worker}]`)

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

test('a mention shows that reply and follows nothing, a post follows nothing, and only the reader own follow brings every later post, for any session as for a person', async () => {
  const { board } = await boardOn()
  await board.post(lead, 'dev', 'warm-up')
  const root = await board.post(lead, 'dev', 'a thread of the lead')
  const unread = async (as: string) => (await board.inboxItems(as, { unread: true })).items.map((each) => [each['reasons'], each['unread']])

  await board.reply(lead, root.id, `@[person+${worker}] look at this`)
  const mentioned = await unread(worker)
  await board.inboxMark(worker, root.id)
  await board.reply(worker, root.id, 'on it')
  await board.reply(lead, root.id, 'later one')
  const afterPosting = [await unread(worker), await unread(lead)]
  await board.inboxFollow(worker, root.id)
  await board.reply(lead, root.id, 'another one')

  expect(mentioned).toEqual([[['mention'], 1]])
  expect(afterPosting).toEqual([[], []])
  expect(await unread(worker)).toEqual([[['mention', 'thread'], 1]])
})

test('the first start of a Board removes every follow a post or a mention made, keeps the follows a reader asked for, writes the removed ones to a file first, and restore-follows puts them back', async () => {
  const first = await boardOn()
  await first.board.post(lead, 'dev', 'warm-up')
  const roots = [await first.board.post(lead, 'dev', 'one'), await first.board.post(lead, 'dev', 'two'), await first.board.post(lead, 'dev', 'three')]
  const at = '2026-12-11T09:00:00.000Z'
  const lines = [
    { type: 'thread.followed', thread: roots[0]?.id, by: 'posted', at },
    { type: 'thread.followed', thread: roots[1]?.id, by: 'mentioned', at },
    { type: 'thread.followed', thread: roots[2]?.id, by: 'asked', at },
  ]
  await mkdir(join(first.store, 'inbox'), { recursive: true })
  await writeFile(join(first.store, 'inbox', `person+${worker}.jsonl`), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
  const { board, store } = await boardOn({ store: first.store })
  const heard = async () => {
    for (const root of roots) await board.reply(lead, root.id, 'later')
    const threads = (await board.inboxItems(worker, { unread: true })).items.map((each) => each['thread'])
    for (const thread of threads) await board.inboxMark(worker, String(thread))
    return roots.map((root) => threads.includes(root.id))
  }

  const afterStart = await heard()
  const saved = (await readFile(join(store, 'removed-follows.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
  const restored = await board.inboxRestoreFollows(null)
  const afterRestore = await heard()

  expect(afterStart).toEqual([false, false, true])
  expect(saved.map((each) => [each['actor'], each['thread'], each['by']])).toEqual([
    [`person+${worker}`, roots[0]?.id, 'posted'],
    [`person+${worker}`, roots[1]?.id, 'mentioned'],
  ])
  expect(restored).toEqual({ restored: 2 })
  expect(afterRestore).toEqual([true, true, true])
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

  await board.inboxPause(worker, new Date(clock.now() + 3_600_000).toISOString())
  await board.post(lead, 'dev', `@[person+${worker}] fourth`)
  await board.inboxPause(worker, null)
  await clock.advance(3_700_000)
  expect(wakes).toHaveLength(3)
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

  const { labelChanges } = (await board.thread(null, root.id)) as unknown as { readonly labelChanges: readonly Record<string, unknown>[] }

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

  expect((await board.thread(null, root.id)).replies.map((reply) => [reply.text, (reply as BoardMessage & { schedule?: unknown }).schedule])).toEqual([
    ['tick', { id: made.id, n: 0 }],
    ['tick', { id: made.id, n: 1 }],
  ])
  expect(await board.schedules(null)).toMatchObject([{ id: made.id, sent: 2, state: 'pending' }])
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
  expect((await board.thread(null, root.id)).replies.map((reply) => reply.text)).toEqual(['tick', 'tock', 'tock'])
  const again = await boardOn({ clock, store })
  expect(await again.board.schedules(null)).toMatchObject([{ id: made.id, text: 'tock', every: 3_600_000, sent: 3 }])
})

test('editing a schedule refuses what a new one refuses, and a schedule that finished', async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const root = await board.post(lead, 'work', 'loop')
  const made = await board.schedule(lead, { re: root.id }, { text: 'tick', in: '5m' })
  const messageOf = (run: Promise<unknown>) => run.then(() => 'accepted', (error: unknown) => (error as Error).message)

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

test("a session's schedule waits while it is unknown whether this computer holds the session, and sends here again once the session comes back", async () => {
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
  const whileAway = (await board.schedules(null)).length
  held = true
  await served.openSession(lead)
  await clock.advance(0)

  expect(whileUnknown).toEqual([])
  expect(onceHeld).toEqual(['tick'])
  expect(whileAway).toBe(0)
  expect(await repliesOf(board, root.id)).toEqual(['tick', 'tick'])
})

test("a session's threads and schedules that arrive in its folder are read once the session runs here", async () => {
  const clock = fakeClock()
  let held = false
  const before = await boardOn({ clock, sessions: { holds: async () => !held } })
  const root = await before.board.post(lead, 'work', { text: 'loop', labels: { wake: lead } })
  await before.board.reply(lead, root.id, 'first pass done')
  await before.board.schedule(lead, { re: root.id }, { text: 'tick', every: '30m' })
  const copy = await mkdtemp(join(tmpdir(), 'cmod-board-copy-'))
  folders.push(copy)
  await cp(before.store, copy, { recursive: true })
  const after = await boardOn({ clock, store: copy, sessions: { holds: async () => held } })

  held = true
  await after.served.openSession(lead)
  await clock.advance(30 * 60_000)

  expect(await repliesOf(after.board, root.id)).toEqual(['first pass done', 'tick'])
  expect(await readFile(join(before.store, 'board', 'work', `${root.id}.jsonl`), 'utf8')).not.toContain('tick')
})

test('a cron schedule names its next send, such as 9:00 on the next weekday', () => {
  const friday = new Date(2026, 11, 11, 10, 0).getTime()

  expect(new Date(nextCron(parseCron('0 9 * * 1-5'), friday, friday + 7 * 86_400_000) as number)).toEqual(new Date(2026, 11, 14, 9, 0))
  expect(() => parseCron('0 9 * *')).toThrow("isn't a cron of five fields")
})

test("a thread another device holds reads, takes replies, and lists from this device by its id, beside this device's own threads", async () => {
  const { mac, devbox } = await linkedDevices()
  const there = await devbox.board.post(worker, 'dev', 'the devbox build is red')
  const here = await mac.board.post(lead, 'dev', 'the mac build is green')

  await mac.board.reply(lead, there.id, 'looking')
  await mac.board.label(null, there.id, { set: { status: 'triaged' } })

  expect(there.id).toMatch(/^th_[a-z2-7]{12}$/)
  expect(await repliesOf(devbox.board, there.id)).toEqual(['looking'])
  expect((await devbox.board.thread(null, there.id)).message.labels).toEqual({ status: 'triaged' })
  expect((await mac.board.threads(null, { channel: 'dev' })).threads.map((each) => each.message.id).sort()).toEqual([there.id, here.id].sort())
  expect((await devbox.board.threads(null, { channel: 'dev' })).threads.map((each) => each.message.id).sort()).toEqual([there.id, here.id].sort())
})

test("a reply on another device's thread carries a file this device stored, and that device downloads it from here", async () => {
  const { mac, devbox } = await linkedDevices()
  const there = await devbox.board.post(worker, 'dev', 'the devbox build is red')
  const log = await mac.board.upload(lead, { data: Buffer.from('red on step 3').toString('base64'), name: 'build.log' })

  await mac.board.reply(lead, there.id, { text: 'here is my log', attachments: [log.id] })
  const [reply] = (await devbox.board.thread(null, there.id)).replies

  expect(reply?.attachments).toEqual([log])
  expect(Buffer.from((await devbox.board.download(worker, log.id)).data, 'base64').toString()).toBe('red on step 3')
})

test('a thread labeled wake for a session is written in the device log that holds the session, and the session folder keeps no log of it', async () => {
  const { mac, devbox } = await linkedDevices({ mac: (session) => session !== worker, devbox: (session) => session === worker })

  const thread = await mac.board.post(lead, 'dev', { text: 'take the login bug', labels: { wake: worker } })

  expect(await readdir(join(devbox.store, 'board', 'dev'))).toEqual([`${thread.id}.jsonl`])
  expect(await readdir(join(devbox.store, 'sessions')).catch(ifMissing([]))).toEqual([])
  expect(devbox.wakes.map((wake) => wake.session)).toEqual([worker])
})

test('a thread for a session lives on the device that holds the session, and its posts wake the session there', async () => {
  const { mac, devbox } = await linkedDevices({ mac: (session) => session !== worker, devbox: (session) => session === worker })

  const thread = await mac.board.post(lead, 'dev', { text: 'take the login bug', labels: { wake: worker } })

  expect(thread.id).toMatch(/^th_[a-z2-7]{12}$/)
  expect(devbox.wakes.map((wake) => wake.session)).toEqual([worker])
  expect(mac.wakes).toEqual([])
  expect(await repliesOf(mac.board, thread.id)).toEqual([])
})

test("a wait on this device's events returns as soon as another device's Board changes", async () => {
  const { mac, devbox, clock } = await linkedDevices()
  const start = await mac.board.poll(null, {})

  const waiting = mac.board.poll(null, { after: start.cursor, wait: 20 })
  await devbox.board.post(worker, 'dev', 'deployed')
  const heard = await waiting

  expect(heard.events.map((event) => event.message?.text)).toEqual(['deployed'])
  expect(clock.now()).toBe(Date.parse('2026-12-11T09:00:00Z'))
  expect((await mac.board.poll(null, { after: heard.cursor })).events).toEqual([])
})

test("a Board read with a device's link silent answers that device's threads from this device's copy, and names the device unreached as of the copy's last event", async () => {
  const { mac, devbox, reached, clock, asked } = await linkedDevices()
  const there = await devbox.board.post(worker, 'dev', 'held on the devbox')
  await mac.board.post(lead, 'dev', 'held on the mac')
  await mac.board.threads(null, { channel: 'dev' })
  reached.devbox = 'silent'

  await clock.advance(60_000)
  await devbox.board.post(worker, 'dev', 'posted while the link is silent')
  await asked
  await clock.advance(deviceWaitMs)
  const listed = await mac.board.threads(null, { channel: 'dev' })

  expect({ threads: listed.threads.map((each) => each.message.text).sort(), unreached: listed.unreached }).toEqual({ threads: ['held on the devbox', 'held on the mac'], unreached: [{ device: 'devbox', asOf: there.createdAt }] })
})

test("a post on another device reaches this device's copy through that device's Change, and the next read shows it with no call to that device", async () => {
  const { mac, devbox, calls, toldMac } = await linkedDevices()
  await devbox.board.post(worker, 'dev', 'held on the devbox')
  await mac.board.threads(null, { channel: 'dev' })

  await devbox.board.post(worker, 'dev', 'new on the devbox')
  await toldMac('new on the devbox')
  const before = calls.devbox
  const listed = await mac.board.threads(null, { channel: 'dev' })

  expect({ threads: listed.threads.map((each) => each.message.text).sort(), calls: calls.devbox - before }).toEqual({ threads: ['held on the devbox', 'new on the devbox'], calls: 0 })
})

test("the first read of another device fills this device's copy of its whole Board with one poll of its stored entries", async () => {
  const { mac, devbox, requests, toldMac } = await linkedDevices()
  for (let each = 0; each < 250; each += 1) await devbox.board.post(worker, 'dev', `post ${each}`)
  await toldMac('post 249')
  requests.devbox.length = 0

  const listed = await mac.board.threads(null, { channel: 'dev', limit: 500 })

  expect({ threads: listed.threads.length, requests: requests.devbox }).toEqual({ threads: 250, requests: [['poll', { entries: true }]] })
})

test('a device that does not answer leaves its threads out of lists, named as unreached, and refuses a write to them by name', async () => {
  const { mac, devbox, reached } = await linkedDevices()
  const there = await devbox.board.post(worker, 'dev', 'held on the devbox')
  await mac.board.post(lead, 'dev', 'held on the mac')
  reached.devbox = false

  const listed = await mac.board.threads(null, { channel: 'dev' })
  const refused = await mac.board.reply(lead, there.id, 'still there?').catch((error: unknown) => (error as Error).message)

  expect(listed.threads.map((each) => each.message.text)).toEqual(['held on the mac'])
  expect(listed.unreached).toEqual([{ device: 'devbox', asOf: null }])
  expect(refused).toBe(`devbox is offline, so ${there.id} takes no reply until it returns.`)
})

test('a device whose call fails leaves its threads out of lists, named as unreached, and no list asks it again until deviceRestMs passed', async () => {
  const { mac, devbox, reached, calls, clock } = await linkedDevices()
  await devbox.board.post(worker, 'dev', 'held on the devbox')
  await mac.board.post(lead, 'dev', 'held on the mac')
  reached.devbox = 'refused'
  const before = calls.devbox

  const first = await mac.board.threads(null, { channel: 'dev' })
  const asked = calls.devbox - before
  const resting = await mac.board.threads(null, { channel: 'dev' })
  const restingCalls = calls.devbox - before - asked
  reached.devbox = true
  await clock.advance(deviceRestMs)
  const back = await mac.board.threads(null, { channel: 'dev' })

  expect({ first: first.unreached, asked, resting: resting.unreached, restingCalls, back: back.threads.map((each) => each.message.text).sort() }).toEqual({ first: [{ device: 'devbox', asOf: null }], asked: 1, resting: [{ device: 'devbox', asOf: null }], restingCalls: 0, back: ['held on the devbox', 'held on the mac'] })
})

test('a device whose answer does not come within deviceWaitMs leaves its threads and tasks out of lists, named as unreached', async () => {
  const { mac, devbox, reached, clock, asked } = await linkedDevices()
  await devbox.board.post(worker, 'dev', 'held on the devbox')
  await mac.board.post(lead, 'dev', 'held on the mac')
  reached.devbox = 'silent'

  const listing = mac.board.threads(null, { channel: 'dev' })
  await asked
  await clock.advance(deviceWaitMs)
  const listed = await listing

  expect(listed.threads.map((each) => each.message.text)).toEqual(['held on the mac'])
  expect(listed.unreached).toEqual([{ device: 'devbox', asOf: null }])
})

test('a mod Board that never answers leaves channels and threads answering with this computer\'s rows within deviceWaitMs', async () => {
  const clock = fakeClock()
  const asked = Promise.withResolvers<void>()
  const silent: BoardPeer = { key: 'mirror:', name: 'mirror', isDevice: false, call: (_method, _args, signal) => (asked.resolve(), new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))) }
  const { board } = await boardOn({ clock, peers: async () => [silent] })
  await board.post(lead, 'dev', 'held here')

  const listing = Promise.all([board.channels(null), board.threads(null, { channel: 'dev' })])
  await asked.promise
  await clock.advance(deviceWaitMs)
  const [channels, threads] = await listing

  expect({ channels: channels.channels.map((each) => each.path), threads: threads.threads.map((each) => each.message.text) }).toEqual({ channels: ['dev'], threads: ['held here'] })
})

test("a post and a task on a mod's own channel go to the mod that provides it, and a channel no mod provides is refused by name", async () => {
  const called: { readonly method: string; readonly args: readonly unknown[] }[] = []
  const inbox: BoardPeer = { key: 'inbox:', name: 'inbox', isDevice: false, call: async (method, args) => (called.push({ method, args }), { id: 'inbox:7', channel: args[1] }) }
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

test("a claim from this device takes a ready task another device holds, and the claim's proof completes it there", async () => {
  const { mac, devbox } = await linkedDevices()
  const { task } = await devbox.board.tasksCreate(lead, 'work', 'migrate the schema')

  const claim = await mac.board.tasksClaim(worker, { channel: 'work' })
  if (claim === null) throw new Error('the mac claimed nothing')
  await mac.board.tasksComplete(worker, claim.task.id, { epoch: claim.epoch, token: claim.token }, 'migrated')

  expect(claim.task.id).toBe(task.id)
  expect((await devbox.board.thread(null, task.id)).message.task).toMatchObject({ state: 'completed', result: 'migrated' })
})

test("a person's inbox lists the mentions every device holds, newest first", async () => {
  const { mac, devbox, clock } = await linkedDevices()
  await mac.board.post(worker, 'dev', 'first @person')
  await clock.advance(60_000)
  await devbox.board.post(worker, 'dev', 'second @person')

  const inbox = await mac.board.inboxItems(null, {})

  expect(inbox.items.map((item) => (item['last'] as BoardMessage).text)).toEqual(['second @person', 'first @person'])
})

test("a session's post, reply, and edit take the text and labels a beforePost listener gives, and a person's post asks nothing", async () => {
  const asked: BoardWrite[] = []
  const { board } = await boardOn({ ask: async (write) => (asked.push(write), [{ text: `${write.text} [checked]`, labels: { checked: 'yes' } }]) })

  const root = await board.post(worker, 'dev', { text: 'deploy failed', labels: { kind: 'bug' } })
  const reply = await board.reply(worker, root.id, 'retrying')
  await board.edit(worker, reply.id, 'retried')
  const personal = await board.post(null, 'dev', 'by hand')

  const thread = await board.thread(null, root.id)
  expect(thread.message).toMatchObject({ text: 'deploy failed [checked]', labels: { kind: 'bug', checked: 'yes' } })
  expect(thread.replies.map((each) => each.text)).toEqual(['retried [checked]'])
  expect(personal.text).toBe('by hand')
  expect(asked.map(({ action, target, session }) => `${action} ${target} ${session}`)).toEqual([`post dev ${worker}`, `reply ${root.id} ${worker}`, `edit ${reply.id} ${worker}`])
})

test('a beforePost refusal stops the post and says why', async () => {
  const { board } = await boardOn({ ask: async () => [{ refuse: 'no deploy talk on Fridays' }] })

  const refused = await board.post(worker, 'dev', 'deploying now').catch((error: unknown) => (error as Error).message)

  expect(refused).toBe('A beforePost listener refused the post: no deploy talk on Fridays')
  expect((await board.threads(null, { channel: 'dev' })).threads).toEqual([])
})

test("every Board event of this device and of each device it reaches is told on this device once, in order", async () => {
  const { mac, devbox, told } = await linkedDevices()

  const here = await mac.board.post(lead, 'dev', 'on the mac')
  const there = await devbox.board.post(worker, 'dev', 'on the devbox')
  await devbox.board.reply(lead, here.id, 'seen from the devbox')
  await mac.board.post(lead, 'dev', 'flush')

  expect(told.mac.filter((event) => event.type !== 'label.changed').map((event) => `${event.type} ${event.message?.text ?? ''}`)).toEqual(['message.posted on the mac', 'message.posted on the devbox', 'message.posted seen from the devbox', 'message.posted flush'])
  expect(told.devbox.map((event) => event.message?.id)).toContain(there.id)
})

test('labels answers every thread, channel, agent and project of this computer and of each device it reaches, so a client holds every reference label from its start', async () => {
  const { mac, devbox } = await linkedDevices({}, undefined, { projects: async () => ['parkerlabs/cmod'] })
  const here = await mac.board.post(lead, 'dev', 'Login loops\nit never ends')
  const there = await devbox.board.post(worker, 'ops', 'Deploy stuck\nsince noon')

  const labels = await mac.board.labels(null)

  expect(labels).toEqual({
    threads: { [here.id]: 'Login loops', [there.id]: 'Deploy stuck' },
    messages: {},
    agents: { [lead]: 'Lead', [worker]: 'Fix the login bug' },
    channels: { dev: 'dev', ops: 'ops' },
    projects: { 'parkerlabs/cmod': 'parkerlabs/cmod' },
  })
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

  await board.createChannel(null, 'ideas')
  await board.renameChannel(null, 'ideas', 'plans')
  await board.deleteChannel(null, 'plans')

  expect(told.filter((event) => event.type === 'label.changed').map((event) => event.payload)).toEqual([
    { kind: 'channel', id: 'ideas', label: 'ideas' },
    { kind: 'channel', id: 'ideas', label: null },
    { kind: 'channel', id: 'plans', label: 'plans' },
    { kind: 'channel', id: 'plans', label: null },
  ])
})

test("a root post that lands from another device tells label.changed here, with its channel and its author", async () => {
  const { devbox, told, toldMac } = await linkedDevices()

  const there = await devbox.board.post(worker, 'ops', 'Deploy stuck\nsince noon')
  await toldMac('Deploy stuck\nsince noon')

  expect(told.mac.filter((event) => event.type === 'label.changed').map((event) => event.payload)).toEqual([
    { kind: 'thread', id: there.id, label: 'Deploy stuck' },
    { kind: 'channel', id: 'ops', label: 'ops' },
    { kind: 'agent', id: worker, label: 'Fix the login bug' },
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

  const read = await readBoard({ store: copy, device, now: clock.now })

  expect(await read.threads(null, {})).toEqual(await board.threads(null, {}))
  expect(await read.thread(null, root.id, {})).toEqual(await board.thread(null, root.id))
  expect(await read.thread(null, woken.id, {})).toEqual(await board.thread(null, woken.id))
  expect(await read.tasksList(null, {})).toEqual(await board.tasksList(null, {}))
  expect((await read.tasksList(null, {})).tasks.map((each) => each.id)).toEqual([task.id])
  expect(await read.inboxItems(null, {})).toEqual(await board.inboxItems(null, {}))
  expect((await read.inboxItems(null, {})).items).toHaveLength(1)
  expect(await read.schedules(null, {})).toEqual(await board.schedules(null, {}))
  expect(await read.schedules(null, {})).toHaveLength(1)
  expect(await filesOf(copy)).toEqual(kept)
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

  expect((await read.thread(null, root.id, {})).replies).toEqual([])
  expect(await read.schedules(null, {})).toMatchObject([{ sent: 0, state: 'pending' }])
  expect(await filesOf(copy)).toEqual(kept)
})

test('cmod board tasks lists each blocked task with who it waits on and why, as a person reads the listing', async () => {
  const { board, store } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  const home = await temporaryHome()

  const listed = await cmod(home, 'board', 'tasks', '--store', store, '--device', device, '--state', 'blocked')

  expect([listed.exitCode, listed.stderr, listed.stdout]).toEqual([0, '', `#${task.id}  blocked   work  ship the release · jordan: which npm scope to publish under\n`])
})

test('cmod board tasks <channel> lists that channel\'s open tasks, as its help shows', async () => {
  const { board, store } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.tasksCreate(lead, 'home', 'water the plants')
  const home = await temporaryHome()

  const listed = await cmod(home, 'board', 'tasks', 'work', '--store', store, '--device', device)

  expect([listed.exitCode, listed.stderr, listed.stdout]).toEqual([0, '', `#${task.id}  ready     work  ship the release\n`])
})

test("cmod board --store takes every query field of a read as --cli-input-json, and a flag overrides the same field", async () => {
  const { board, store } = await boardOn()
  await board.tasksCreate(lead, 'work', 'migrate the schema')
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  const home = await temporaryHome()

  const latest = await cmod(home, 'board', 'tasks', '--store', store, '--device', device, '--json', '--cli-input-json', '{"latest":true,"limit":5}', '--limit', '1')
  const refused = await cmod(home, 'board', 'tasks', '--store', store, '--device', device, '--cli-input-json', '[1]')

  expect([latest.exitCode, latest.stderr]).toEqual([0, ''])
  expect((JSON.parse(latest.stdout) as BoardTasks).tasks.map((each) => each.id)).toEqual([task.id])
  expect(refused.stderr).toBe('cmod board: --cli-input-json takes a JSON object of the query\'s fields, such as {"latest":true}, got: [1]\n')
})

const inboxRule = [{ channels: [], labels: ['task.blocked=jordan'] }]

test('channels lists each channel by path with its last activity, counts, and a query channel with its rules', async () => {
  const { board, clock } = await boardOn()
  const root = await board.post(worker, 'dev', 'checkout times out')
  await clock.advance(1000)
  await board.reply(lead, root.id, 'on it')
  await board.post(lead, 'work', 'ship it')
  await board.createChannel(lead, 'view', { rules: [{ channels: ['dev'], labels: [] }] })
  const active = Date.parse('2026-12-11T09:00:01Z')

  expect((await board.channels(null)).channels).toEqual([
    { path: 'dev', lastIndex: active, messages: 2, threads: 1 },
    { path: 'view', rules: [{ channels: ['dev'], labels: [] }], lastIndex: active },
    { path: 'work', lastIndex: active, messages: 1, threads: 1 },
  ])
  expect((await board.channels(null, { prefix: 'w' })).channels.map((each) => each.path)).toEqual(['work'])
})

test('createChannel makes an empty channel once, and refuses a query channel on a taken path with 409 channel_exists', async () => {
  const { board } = await boardOn()

  const made = await board.createChannel(lead, 'ops')
  const again = await board.createChannel(lead, 'ops')
  await board.post(lead, 'dev', 'hello')
  const posted = await board.createChannel(lead, 'dev')

  expect([made, again.created, posted.created]).toEqual([{ channel: { path: 'ops', messages: 0, threads: 0 }, created: true }, false, false])
  expect((await board.channels(null)).channels.map((each) => each.path)).toEqual(['dev', 'ops'])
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

  expect((await board.thread(null, root.id)).message.channel).toBe('platform')
  expect((await board.thread(null, other.id)).message.channel).toBe('platform')
  expect((await board.threads(null, { channel: 'platform' })).threads).toHaveLength(2)
  expect((await board.threads(null, { channel: 'platform-view' })).threads).toHaveLength(2)
  expect((await board.channels(null)).channels.map((each) => each.path)).toEqual(['platform', 'platform-view'])
})

test('a rename survives a restart of the Board, and a path already taken is refused', async () => {
  const first = await boardOn()
  const root = await first.board.post(worker, 'dev', 'checkout times out')
  await first.board.post(worker, 'work', 'taken')
  await first.board.renameChannel(lead, 'dev', 'platform')
  await first.board.reply(lead, root.id, 'after the rename')

  const second = await boardOn({ store: first.store })

  expect((await second.board.thread(null, root.id)).message.channel).toBe('platform')
  expect((await second.board.thread(null, root.id)).replies).toHaveLength(1)
  await expect(second.board.renameChannel(lead, 'platform', 'work')).rejects.toMatchObject({ data: { code: 'channel_exists', status: 409 } })
  await expect(second.board.renameChannel(lead, 'missing', 'x')).rejects.toMatchObject({ data: { code: 'channel_not_found', status: 404 } })
})

test('archiving hides a channel from channels and keeps its threads, and unarchiving lists it again', async () => {
  const { board } = await boardOn()
  const root = await board.post(worker, 'boardtest', 'probe')

  await board.archiveChannel(lead, 'boardtest')

  expect((await board.channels(null)).channels).toEqual([])
  expect((await board.threads(null, { channel: 'boardtest' })).threads.map((each) => each.message.id)).toEqual([root.id])
  await board.unarchiveChannel(lead, 'boardtest')
  expect((await board.channels(null)).channels.map((each) => each.path)).toEqual(['boardtest'])
})

test("a channel an older cmod made under a path today's refuses, such as a thread id with #, lists and can be renamed, archived, and deleted by that path", async () => {
  const first = await boardOn()
  const root = await first.board.post(worker, 'dev', 'posted under a thread id')
  await first.served.close()
  const stray = '#d784a290-3900-4af1-9c53-adf42b208f67-d'
  const file = join(first.store, 'board', 'dev', `${root.id}.jsonl`)
  await writeFiles(first.store, { [join('board', stray, `${root.id}.jsonl`)]: (await readFile(file, 'utf8')).replaceAll('"channel":"dev"', `"channel":"${stray}"`) })
  await rm(join(first.store, 'board', 'dev'), { recursive: true })
  const { board } = await boardOn({ store: first.store })

  await board.archiveChannel(lead, stray)

  expect((await board.channels(null)).channels).toEqual([])
  await board.unarchiveChannel(lead, stray)
  await board.renameChannel(lead, stray, 'moved')
  expect((await board.channels(null)).channels.map((each) => each.path)).toEqual(['moved'])
  await board.deleteChannel(lead, 'moved')
  expect((await board.channels(null)).channels).toEqual([])
})

test('deleting a posted channel tombstones every message in it, and the channel is gone after a restart', async () => {
  const { board, store } = await boardOn()
  const root = await board.post(worker, 'scratch', { text: 'probe', labels: { kind: 'bug' } })
  const reply = await board.reply(lead, root.id, 'noted')
  const kept = await board.post(worker, 'dev', 'stays')

  await board.deleteChannel(lead, 'scratch')

  const restarted = (await boardOn({ store })).board
  for (const read of [board, restarted]) {
    expect((await read.thread(null, root.id)).message).toMatchObject({ deleted: true, text: '', labels: {} })
    expect((await read.thread(null, root.id)).replies[0]).toMatchObject({ id: reply.id, deleted: true, text: '' })
    expect((await read.channels(null)).channels.map((each) => each.path)).toEqual(['dev'])
    expect((await read.threads(null, {})).threads.map((each) => each.message.id)).toEqual([kept.id])
  }
})

test('deleting a query channel removes only the channel, and every thread it showed still reads in its own channel', async () => {
  const { board } = await boardOn()
  const dev = await board.post(worker, 'dev', 'checkout times out')
  const work = await board.post(lead, 'work', 'ship it')
  await board.createChannel(lead, 'view', { rules: [{ channels: [], labels: [] }] })
  expect((await board.threads(null, { channel: 'view' })).threads.map((each) => each.message.id).sort()).toEqual([dev.id, work.id].sort())

  await board.deleteChannel(lead, 'view')

  expect((await board.channels(null)).channels.map((each) => each.path)).toEqual(['dev', 'work'])
  expect((await board.thread(null, dev.id)).message).toMatchObject({ channel: 'dev', deleted: false, text: 'checkout times out' })
  expect((await board.thread(null, work.id)).message).toMatchObject({ channel: 'work', deleted: false, text: 'ship it' })
  expect((await board.threads(null, { channel: 'dev' })).threads).toHaveLength(1)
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

  const found = await board.threads(null, { channel: 'inbox' })
  const asVercel = await board.threads(null, { label: 'board.task=blocked' })
  const words = await board.threads(null, { label: ['task.state=blocked', 'task.blocked=ops', '!task.for'] })

  expect(found.threads.map((each) => each.message.id)).toEqual([task.id])
  expect(asVercel.threads).toHaveLength(2)
  expect(words.threads.map((each) => each.message.id)).toEqual([other.task.id])
  expect((await board.channels(null)).channels.find((each) => each.path === 'inbox')).toMatchObject({ rules: inboxRule })
})

test('a reply by the person a task is blocked on leaves it ready and out of the task.blocked=jordan list, and a reply by a session leaves it blocked', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  const blockedOnJordan = async () => (await board.threads(null, { label: 'task.blocked=jordan' })).threads.map((each) => each.message.id)

  await board.reply(lead, task.id, 'I wonder too.')
  expect(await blockedOnJordan()).toEqual([task.id])
  await board.reply(null, task.id, '@cmodjs')

  expect((await board.thread(null, task.id)).message.task).toMatchObject({ state: 'ready', blocked: null })
  expect(await blockedOnJordan()).toEqual([])
})

test("a task blocked with kind jordan posts its question as a reply that mentions the person, so it reaches his inbox as that mention and no other item", async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  const other = await board.tasksCreate(lead, 'work', 'migrate the schema')

  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  await board.tasksBlock(lead, other.task.id, 'waiting on ops', { kind: 'ops' })

  const listed = await board.inboxItems(null, { unread: true })
  const replies = (await board.thread(null, task.id)).replies
  expect(listed.items.map((each) => each['id'])).toEqual([task.id])
  expect(listed.items[0]).toMatchObject({ reasons: ['mention'], unread: 1, unreadTask: null })
  expect(replies.map((reply) => [reply.text, reply.by.profile])).toEqual([['@[person] which npm scope to publish under', lead]])
  expect((await board.thread(null, other.task.id)).replies).toEqual([])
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
  const items = (await board.inboxItems(null, {})).items

  const question = (await board.thread(null, task.id)).replies.find((reply) => reply.text.startsWith('@[person] '))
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

test('inbox done moves an item to the cleared list, newest first, and the next post in its thread takes it back', async () => {
  const clock = fakeClock()
  const { board } = await boardOn({ clock })
  const first = await board.post(lead, 'dev', `@[person+${worker}] first`)
  const second = await board.post(lead, 'dev', `@[person+${worker}] second`)
  await board.inboxDone(worker, first.id)
  await clock.advance(1000)
  await board.inboxDone(worker, second.id)

  const cleared = await board.inboxItems(worker, { cleared: true })
  await board.reply(lead, first.id, 'one more')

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
  expect(await board.inboxSettings(worker)).toEqual({ paused: null, levels: {} })
  const until = new Date(clock.now() + 3_600_000).toISOString()
  await board.inboxPause(worker, until)
  await board.inboxLevel(worker, 'dev', 'mute')
  await board.inboxLevel(worker, 'ops/', 'all')
  await board.inboxLevel(worker, 'www', 'mentions')

  expect(await board.inboxSettings(worker)).toEqual({ paused: until, levels: { dev: 'mute', 'ops/': 'all', www: 'mentions' } })
  await clock.advance(2 * 3_600_000)
  expect((await board.inboxSettings(worker)).paused).toBeNull()
})

test('inbox done removes an item until the next post in its thread, and read, unread, and snooze keep their meanings', async () => {
  const { board } = await boardOn()
  const { task } = await board.tasksCreate(lead, 'work', 'ship the release')
  await board.tasksBlock(lead, task.id, 'which npm scope to publish under', { kind: 'jordan' })
  const listed = async () => (await board.inboxItems(null, {})).items.map((each) => each['id'])

  await board.inboxMark(null, task.id)
  expect(await listed()).toEqual([task.id])
  await board.inboxDone(null, task.id)
  expect(await listed()).toEqual([])
  await board.reply(lead, task.id, 'any answer yet?')

  expect(await listed()).toEqual([task.id])
  await expect(board.inboxDone(null, 'missing-thread')).rejects.toMatchObject({ data: { code: 'message_not_found' } })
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
  expect((await board.thread(null, root.id)).replies).toHaveLength(1)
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
  const read = await board.thread(null, root.id)

  expect(asked).toBe(2)
  expect(read.replies.map((reply) => reply.id)).toEqual([answered.id])
  await expect(retriedAfterDeadline(async () => Promise.reject(new Error('refused')))).rejects.toThrow('refused')
})

test('cmod board --board scratch writes to its own store and nothing to the default Board', async () => {
  const home = await temporaryHome()

  const posted = await cmod(home, 'board', 'post', 'probe', 'hello', '--board', 'scratch', '--json')
  const read = await cmod(home, 'board', 'read', 'probe', '--board', 'scratch')
  const store = storeFolder({ HOME: home })

  expect([posted.exitCode, posted.stderr, read.exitCode, read.stderr]).toEqual([0, '', 0, ''])
  expect(read.stdout).toContain('hello')
  expect(Object.keys(await filesOf(join(store, 'boards', 'scratch', 'board'))).length).toBe(1)
  expect(await readdir(join(store, 'board')).catch(ifMissing('none'))).toBe('none')
})
