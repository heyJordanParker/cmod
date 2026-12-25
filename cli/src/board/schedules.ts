import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SessionId } from '@cmodjs/core/src/ids.js'
import type { BoardMessage } from '@cmodjs/core/src/mod.js'
import { nextCron, parseCron, type Cron } from './cron.js'
import { attachmentsOf, type LocalBoard } from './engine.js'
import { listLineFiles, readLines } from './files.js'
import type { Streamed } from './stream.js'
import { byOf } from './identity.js'
import { holderKey, holderOf, type Holder } from './ids.js'
import type { Attachment, By, Labels } from './record.js'
import { refuse, type Author } from './views.js'

const minEveryMs = 60_000
const aheadMs = 366 * 24 * 3_600_000
const hopMs = 5 * 24 * 3_600_000
const runOutputMax = 20_000
const runLimitMs = 10 * 60_000
const scheduleApp = 'app+schedule'

type Canceled = { readonly by: By | null; readonly reason: 'canceled' | 'thread_deleted' }

export type Schedule = {
  readonly id: string
  readonly holder: Holder
  readonly channel: string
  readonly re: string | null
  text: string | null
  readonly run: string | null
  readonly folder: string | null
  readonly labels: Labels
  readonly noSync: boolean
  readonly attachments?: readonly Attachment[]
  readonly first: string
  every: number | null
  cron: string | null
  readonly until: string | null
  readonly times: number | null
  readonly by: By
  readonly createdAt: string
  sent: number
  next: string | null
  last: string | null
  paused: boolean
  canceled: Canceled | null
  skipped: number
}

type Created = Omit<Schedule, 'id' | 'holder' | 'sent' | 'next' | 'last' | 'paused' | 'canceled' | 'skipped' | 'createdAt'>

type Line =
  | { readonly type: 'schedule.created'; readonly payload: Created }
  | { readonly type: 'schedule.fired'; readonly payload: { readonly n: number; readonly message: string; readonly next: string | null; readonly exit: number | null; readonly log: string | null } }
  | { readonly type: 'schedule.skipped'; readonly payload: { readonly n: number; readonly reason: string; readonly next: string | null } }
  | { readonly type: 'schedule.paused'; readonly payload: { readonly by: By } }
  | { readonly type: 'schedule.resumed'; readonly payload: { readonly by: By; readonly next: string | null } }
  | { readonly type: 'schedule.canceled'; readonly payload: Canceled }
  | { readonly type: 'schedule.edited'; readonly payload: { readonly by: By; readonly text?: string; readonly every?: number | null; readonly cron?: string | null; readonly next?: string } }

export type Stored = Line & { readonly schedule: number; readonly at: string }

export type ScheduleView = Omit<Schedule, 'holder' | 'attachments'> & { readonly attachments: Attachment[]; readonly state: 'pending' | 'paused' | 'done' | 'canceled'; readonly author: Author }

export type Ran = { readonly exit: number; readonly output: string }

export type SchedulerOptions = {
  readonly store: string
  readonly board: LocalBoard
  readonly now: () => number
  readonly after: (ms: number, run: () => unknown) => void
  readonly authorOf: (actor: string) => Author
  readonly holds: (session: string) => Promise<boolean | 'unknown'>
  readonly forbids: (session: string, last: string) => Promise<string | null>
  readonly run: (command: string, folder: string, limitMs: number, session?: string) => Promise<Ran>
  readonly onFail: (schedule: string, error: unknown) => void
}

const durationOf = (value: unknown, field: string): number | undefined => {
  if (value === undefined) return undefined
  const match = typeof value === 'string' ? /^(\d+(?:\.\d+)?)(s|m|h|d)$/.exec(value) : null
  if (match === null) return refuse('invalid_request', 400, `${field}: a duration is a number and s, m, h, or d, such as 30m or 1.5h`)
  return Number(match[1]) * { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as 's' | 'm' | 'h' | 'd']
}

const timeOf = (value: unknown, field: string): number | undefined => {
  if (value === undefined) return undefined
  const ms = typeof value === 'string' && /T.*(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? Date.parse(value) : Number.NaN
  if (Number.isNaN(ms)) return refuse('invalid_request', 400, `${field}: a time is ISO 8601 with its offset, such as 2026-12-12T09:00:00Z`)
  return ms
}

export function scheduleIdOf(holder: Holder, index: number) {
  return `${holderKey(holder)}-s${index}`
}

export type Scheduler = ReturnType<typeof createScheduler>

export function createScheduler(options: SchedulerOptions) {
  const { store, board, now, authorOf } = options
  let isClosed = false
  const running = new Set<Promise<void>>()
  const after = (ms: number, run: () => unknown) => options.after(ms, () => (isClosed ? undefined : run()))
  const schedules = new Map<string, Schedule>()
  const crons = new Map<string, Cron>()
  const counts = new Map<string, number>()
  const firing = new Set<string>()
  const awaiting = new Set<string>()
  const { stream } = board
  const isOwn = (holder: Holder) => holder.kind !== 'device' || holder.device === board.deviceKey
  const iso = (ms: number) => new Date(ms).toISOString()
  const sessionOf = (schedule: Schedule) => (schedule.holder.kind === 'session' ? schedule.holder.session : null)

  const view = (schedule: Schedule): ScheduleView => ({
    id: schedule.id,
    channel: schedule.channel,
    re: schedule.re,
    text: schedule.text,
    run: schedule.run,
    folder: schedule.folder,
    labels: schedule.labels,
    noSync: schedule.noSync,
    attachments: (schedule.attachments ?? []).map((file) => ({ ...file })),
    first: schedule.first,
    every: schedule.every,
    cron: schedule.cron,
    until: schedule.until,
    times: schedule.times,
    by: schedule.by,
    createdAt: schedule.createdAt,
    sent: schedule.sent,
    skipped: schedule.skipped,
    next: schedule.next,
    last: schedule.last,
    paused: schedule.paused,
    canceled: schedule.canceled,
    state: schedule.canceled !== null ? 'canceled' : schedule.next === null ? 'done' : schedule.paused ? 'paused' : 'pending',
    author: authorOf(schedule.by.actor),
  })

  const slotAfter = (schedule: Schedule, at: number, from: number): number | null => {
    const limit = schedule.until === null ? now() + aheadMs : Date.parse(schedule.until)
    const cron = crons.get(schedule.id)
    if (cron !== undefined) return nextCron(cron, Math.max(at, from), limit)
    if (schedule.every === null) return null
    const next = at + schedule.every * Math.max(1, Math.floor((from - at) / schedule.every) + 1)
    return next > limit ? null : next
  }

  const nextAfter = (schedule: Schedule, n: number, at: number): string | null => {
    if (schedule.times !== null && n + 1 >= schedule.times) return null
    const next = slotAfter(schedule, at, now())
    return next === null ? null : iso(next)
  }

  const fold = (schedule: Schedule, line: Line) => {
    switch (line.type) {
      case 'schedule.fired':
        schedule.sent = line.payload.n + 1
        schedule.last = line.payload.message
        schedule.next = line.payload.next
        return
      case 'schedule.skipped':
        schedule.sent = line.payload.n + 1
        schedule.skipped += 1
        schedule.next = line.payload.next
        return
      case 'schedule.paused':
        schedule.paused = true
        return
      case 'schedule.resumed':
        schedule.paused = false
        schedule.next = line.payload.next
        return
      case 'schedule.canceled':
        schedule.canceled = line.payload
        schedule.next = null
        return
      case 'schedule.edited':
        if (line.payload.text !== undefined) schedule.text = line.payload.text
        if (line.payload.every !== undefined) schedule.every = line.payload.every
        if (line.payload.cron !== undefined) {
          schedule.cron = line.payload.cron
          if (line.payload.cron === null) crons.delete(schedule.id)
          else crons.set(schedule.id, parseCron(line.payload.cron))
        }
        if (line.payload.next !== undefined) schedule.next = line.payload.next
        return
      case 'schedule.created':
        return
    }
  }

  const append = async (holder: Holder, lines: readonly Stored[]) => {
    stream.append('s', lines.map((line) => ({ ...line, holder: holderKey(holder) })))
  }

  const reload = () => {
    schedules.clear()
    crons.clear()
    counts.clear()
    const byHolder = new Map<string, Stored[]>()
    for (const { entry } of stream.read<Stored & { readonly holder: string }>('s/')) {
      const { holder, ...line } = entry
      byHolder.set(holder, [...(byHolder.get(holder) ?? []), line])
    }
    for (const [key, lines] of byHolder) {
      const holder = holderOf(`${key}-0`)
      take(holder, lines)
      if (isOwn(holder)) caught(holder, now())
    }
  }

  const record = async (schedule: Schedule, line: Line) => {
    fold(schedule, line)
    await append(schedule.holder, [{ ...line, schedule: Number(schedule.id.slice(schedule.id.lastIndexOf('-s') + 2)), at: iso(now()) }])
  }

  const arm = (schedule: Schedule) => {
    if (schedule.next === null || schedule.paused || schedule.canceled !== null) return
    const due = Date.parse(schedule.next)
    const n = schedule.sent
    after(Math.min(Math.max(due - now(), 0), hopMs), () => {
      if (schedule.sent !== n || schedule.next === null || schedule.paused || schedule.canceled !== null) return
      if (Date.parse(schedule.next) - now() > 1000) return arm(schedule)
      return fire(schedule).catch((error: unknown) => options.onFail(schedule.id, error))
    })
  }

  const skip = async (schedule: Schedule, reason: string) => {
    const n = schedule.sent
    await record(schedule, { type: 'schedule.skipped', payload: { n, reason, next: nextAfter(schedule, n, Date.parse(schedule.next as string)) } })
    arm(schedule)
  }

  const ran = async (schedule: Schedule, n: number): Promise<{ readonly text: string; readonly exit: number; readonly log: string; readonly isSilent: boolean }> => {
    const limit = schedule.every ?? (crons.has(schedule.id) ? Math.max(slotAfter(schedule, now(), now()) ?? now() + runLimitMs, now() + minEveryMs) - now() : runLimitMs)
    const result = await options.run(schedule.run as string, schedule.folder as string, limit, sessionOf(schedule) ?? undefined)
    const log = join(store, 'schedules', schedule.id, `${n}.log`)
    await mkdir(join(store, 'schedules', schedule.id), { recursive: true })
    await writeFile(log, result.output)
    const trimmed = result.output.length > runOutputMax ? `${result.output.slice(0, runOutputMax)}\n… the whole output is in ${log}` : result.output
    const isSilent = trimmed.trim() === ''
    const text = isSilent ? `\`${schedule.run as string}\` printed nothing and exited ${result.exit}.` : result.exit === 0 ? trimmed : `${trimmed}\n\n\`${schedule.run as string}\` exited ${result.exit}.`
    return { text, exit: result.exit, log, isSilent: isSilent && result.exit === 0 }
  }

  const fire = async (schedule: Schedule): Promise<void> => {
    const run = fireOnce(schedule)
    running.add(run)
    try {
      await run
    } finally {
      running.delete(run)
    }
  }

  const fireOnce = async (schedule: Schedule) => {
    if (schedules.get(schedule.id) !== schedule || firing.has(schedule.id) || !isOwn(schedule.holder)) return
    firing.add(schedule.id)
    try {
      const session = sessionOf(schedule)
      if (session !== null) {
        const held = await options.holds(session)
        if (held === 'unknown') {
          after(minEveryMs, () => fire(schedule).catch((error: unknown) => options.onFail(schedule.id, error)))
          return
        }
        if (!held) {
          awaiting.add(schedule.id)
          return
        }
        if (schedule.last !== null) {
          const forbidden = await options.forbids(session, schedule.last)
          if (forbidden !== null) return await skip(schedule, forbidden)
        }
      }
      if (schedule.re !== null && board.logFor(schedule.re)?.messages.has(schedule.re) !== true) return await record(schedule, { type: 'schedule.canceled', payload: { by: null, reason: 'thread_deleted' } })
      const n = schedule.sent
      const output = schedule.run === null ? { text: schedule.text as string, exit: null, log: null, isSilent: false } : await ran(schedule, n)
      if (output.isSilent) return await skip(schedule, 'its command printed nothing')
      const by = schedule.run === null ? schedule.by : byOf(scheduleApp)
      const acting = { by, author: authorOf(by.actor) }
      const target = schedule.re === null ? { channel: schedule.channel } : { re: schedule.re }
      const text = schedule.run === null ? output.text : await board.settle(schedule.holder, output.text, false)
      const posted: BoardMessage = await board.send(acting, target, { text, labels: schedule.labels, noSync: schedule.noSync, key: `${schedule.id}:${n}`, attachments: schedule.attachments ?? [] }, { id: schedule.id, n })
      await record(schedule, { type: 'schedule.fired', payload: { n, message: posted.id, next: nextAfter(schedule, n, Date.parse(schedule.next as string)), exit: output.exit, log: output.log } })
      arm(schedule)
    } finally {
      firing.delete(schedule.id)
    }
  }

  const caught = (holder: Holder, at: number) => {
    for (const schedule of schedules.values()) {
      if (holderKey(schedule.holder) !== holderKey(holder) || schedule.next === null || schedule.paused || schedule.canceled !== null) continue
      const due = Date.parse(schedule.next)
      const period = schedule.every ?? (crons.has(schedule.id) ? (slotAfter(schedule, due, due) ?? Number.POSITIVE_INFINITY) - due : Number.POSITIVE_INFINITY)
      if (due < at - period) schedule.next = iso(slotAfter(schedule, due, at - period) ?? due)
      arm(schedule)
    }
  }

  const take = (holder: Holder, lines: readonly Stored[]) => {
    for (const line of lines) {
      const id = scheduleIdOf(holder, line.schedule)
      if (line.type === 'schedule.created') {
        const created = line.payload
        schedules.set(id, { ...created, id, holder, createdAt: line.at, sent: 0, next: created.first, last: null, paused: false, canceled: null, skipped: 0 })
        if (created.cron !== null) crons.set(id, parseCron(created.cron))
        counts.set(holderKey(holder), Math.max(counts.get(holderKey(holder)) ?? 0, line.schedule + 1))
        continue
      }
      const schedule = schedules.get(id)
      if (schedule !== undefined) fold(schedule, line)
    }
  }

  const owned = (id: string, as: string | null): Schedule => {
    const schedule = schedules.get(id) ?? refuse('schedule_not_found', 404, `schedule not found: ${id}`)
    const by = byOf(as)
    if (schedule.by.principal !== by.principal) return refuse('forbidden', 403, 'only who made a schedule can change it')
    return schedule
  }

  return {
    async close(): Promise<void> {
      isClosed = true
      await Promise.allSettled(running)
    },

    async open(): Promise<void> {
      if (!stream.has('s/')) {
        const files = [join(store, 'board', 'schedules.jsonl'), ...(await listLineFiles(join(store, 'sessions'))).filter((file) => file.endsWith('/schedules.jsonl')).map((file) => join(store, 'sessions', file))]
        for (const file of files) {
          const session = file.startsWith(join(store, 'sessions')) ? file.split('/').at(-2) : undefined
          const holder: Holder = session === undefined ? { kind: 'device', device: board.deviceKey } : { kind: 'session', session }
          await append(holder, (await readLines(file)) as Stored[])
        }
      }
      reload()
    },

    sessionHere(session: string): void {
      for (const id of awaiting) {
        const schedule = schedules.get(id)
        if (schedule === undefined || sessionOf(schedule) !== session) continue
        awaiting.delete(id)
        arm(schedule)
      }
    },

    arrived(documents: readonly Streamed<Stored & { readonly holder: string }>[]): void {
      for (const { entry } of documents) {
        const { holder: key, ...line } = entry
        const holder = holderOf(`${key}-0`)
        take(holder, [line])
        const schedule = schedules.get(scheduleIdOf(holder, line.schedule))
        if (schedule !== undefined && isOwn(holder)) arm(schedule)
      }
    },

    async schedule(as: string | null, target: string | { readonly re: string }, input: Readonly<Record<string, unknown>>, folder: string | null): Promise<ScheduleView> {
      const by = byOf(as)
      const hasChannel = typeof target === 'string'
      const re = typeof target === 'string' ? null : target.re
      const text = input['text'] === undefined ? null : typeof input['text'] === 'string' && input['text'].trim() !== '' ? input['text'] : refuse('invalid_request', 400, 'text: message text is empty')
      const run = input['run'] === undefined ? null : typeof input['run'] === 'string' && input['run'].trim() !== '' ? input['run'] : refuse('invalid_request', 400, 'run: give the command a fire runs')
      if ((text === null) === (run === null)) return refuse('invalid_request', 400, 'a schedule sends `text`, or the output of a command it `run`s: give one')
      if (text !== null && text.length > 10_000) return refuse('text_too_long', 400, 'text: a message is at most 10,000 characters')
      const inMs = durationOf(input['in'], 'in')
      const at = timeOf(input['at'], 'at')
      const every = durationOf(input['every'], 'every')
      const cronText = input['cron'] === undefined ? undefined : typeof input['cron'] === 'string' ? input['cron'] : refuse('invalid_request', 400, 'cron: a cron is text, such as "0 9 * * 1-5"')
      const until = timeOf(input['until'], 'until')
      const forMs = durationOf(input['for'], 'for')
      const times = input['times'] === undefined ? undefined : typeof input['times'] === 'number' && Number.isInteger(input['times']) && input['times'] > 0 ? input['times'] : refuse('invalid_request', 400, 'times: times is a whole number above 0')
      if (inMs === undefined && at === undefined && every === undefined && cronText === undefined) return refuse('invalid_request', 400, 'say when: `in`, `at`, `every`, or `cron`')
      if (inMs !== undefined && at !== undefined) return refuse('invalid_request', 400, '`in` and `at` contradict each other')
      if (cronText !== undefined && (inMs !== undefined || every !== undefined)) return refuse('invalid_request', 400, '`cron` says every time it sends: it takes no `in` or `every`')
      if ([until, forMs, times].filter((each) => each !== undefined).length > 1) return refuse('invalid_request', 400, 'pick one stop: `until`, `for`, or `times`')
      if (every === undefined && cronText === undefined && (until !== undefined || forMs !== undefined || times !== undefined)) return refuse('invalid_request', 400, '`until`, `for`, and `times` stop a repeat: add `every` or `cron`')
      if (every !== undefined && every < minEveryMs) return refuse('invalid_request', 400, '`every` is at least 1m')
      if (every !== undefined && every > aheadMs) return refuse('invalid_request', 400, '`every` is at most a year')
      const cron = cronText === undefined ? undefined : parseCron(cronText)
      const start = now()
      const first = at ?? (cron === undefined ? start + (inMs ?? every ?? 0) : nextCron(cron, start, start + aheadMs))
      if (first === null) return refuse('invalid_request', 400, `cron: ${cronText ?? ''} sends nothing within a year`)
      if (first < start - 60_000) return refuse('invalid_request', 400, '`at` is in the past')
      const stop = until ?? (forMs === undefined ? null : first + forMs)
      if (stop !== null && stop < first) return refuse('invalid_request', 400, 'the schedule stops before its first send')
      if (first > start + aheadMs || (stop !== null && stop > start + aheadMs)) return refuse('invalid_request', 400, 'a schedule reaches at most a year out: its first send and its stop')
      const labels = (input['labels'] ?? {}) as Labels
      if (Object.keys(labels).some((key) => key.startsWith('board.'))) return refuse('reserved_label', 400, 'labels under board. are the board\'s own')
      const root = re === null ? null : (board.logFor(re)?.messages.get(re) ?? refuse('message_not_found', 404, `message not found: #${re}`))
      const thread = root === null ? null : (root.re ?? root.id)
      const woken = root?.labels['wake']
      const holder: Holder = woken !== undefined ? { kind: 'session', session: woken } : thread !== null ? (board.homeOf(thread) ?? holderOf(thread)) : labels['wake'] !== undefined ? { kind: 'session', session: labels['wake'] } : { kind: 'device', device: board.deviceKey }
      if (holder.kind === 'provider') return refuse('invalid_request', 400, `${holderKey(holder)} schedules its own sends`)
      if (run !== null) {
        if (folder === null) return refuse('invalid_request', 400, 'run: a command runs in a folder: give `folder`')
        if (holder.kind === 'session' && (await options.holds(holder.session)) !== true) return refuse('not_held', 409, `a run schedule is made on the device where session ${holder.session} runs`)
      }
      const created: Created = { channel: root?.channel ?? (hasChannel ? target : ''), re: thread, text: text === null ? null : await board.settle(holder, text), run, folder: run === null ? null : folder, labels, noSync: input['noSync'] === true, ...(attachmentsOf(input['attachments']).length === 0 ? {} : { attachments: attachmentsOf(input['attachments']) }), first: iso(first), every: every ?? null, cron: cronText ?? null, until: stop === null ? null : iso(stop), times: times ?? null, by }
      const index = counts.get(holderKey(holder)) ?? 0
      counts.set(holderKey(holder), index + 1)
      const id = scheduleIdOf(holder, index)
      const schedule: Schedule = { ...created, id, holder, createdAt: iso(start), sent: 0, next: created.first, last: null, paused: false, canceled: null, skipped: 0 }
      schedules.set(id, schedule)
      if (cron !== undefined) crons.set(id, cron)
      await append(holder, [{ type: 'schedule.created', payload: created, schedule: index, at: schedule.createdAt }])
      arm(schedule)
      return view(schedule)
    },

    schedules(query: Readonly<Record<string, unknown>> = {}): ScheduleView[] {
      const thread = typeof query['re'] === 'string' ? query['re'] : undefined
      const root = thread === undefined ? undefined : board.logFor(thread)?.messages.get(thread)
      return [...schedules.values()]
        .filter((schedule) => (query['all'] === true || (schedule.canceled === null && schedule.next !== null)) && (typeof query['channel'] !== 'string' || schedule.channel === query['channel']) && (thread === undefined || schedule.re === (root?.re ?? root?.id ?? thread)))
        .sort((left, right) => (left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1 : 0))
        .map(view)
    },

    async cancelSchedule(as: string | null, id: string): Promise<{ schedule: ScheduleView; canceled: boolean }> {
      const schedule = owned(id, as)
      if (schedule.canceled !== null || schedule.next === null) return { schedule: view(schedule), canceled: false }
      await record(schedule, { type: 'schedule.canceled', payload: { by: byOf(as), reason: 'canceled' } })
      return { schedule: view(schedule), canceled: true }
    },

    async editSchedule(as: string | null, id: string, input: Readonly<Record<string, unknown>>): Promise<ScheduleView> {
      const schedule = owned(id, as)
      if (schedule.canceled !== null || schedule.next === null) return refuse('schedule_finished', 409, `${id} is ${view(schedule).state}`)
      const text = input['text'] === undefined ? undefined : typeof input['text'] === 'string' && input['text'].trim() !== '' ? input['text'] : refuse('invalid_request', 400, 'text: message text is empty')
      if (text !== undefined && schedule.run !== null) return refuse('invalid_request', 400, `${id} runs a command and sends no text`)
      if (text !== undefined && text.length > 10_000) return refuse('text_too_long', 400, 'text: a message is at most 10,000 characters')
      const inMs = durationOf(input['in'], 'in')
      const at = timeOf(input['at'], 'at')
      const every = durationOf(input['every'], 'every')
      const cronText = input['cron'] === undefined ? undefined : typeof input['cron'] === 'string' ? input['cron'] : refuse('invalid_request', 400, 'cron: a cron is text, such as "0 9 * * 1-5"')
      if (text === undefined && inMs === undefined && at === undefined && every === undefined && cronText === undefined) return refuse('invalid_request', 400, 'say what to change: `text`, `in`, `at`, `every`, or `cron`')
      if (inMs !== undefined && at !== undefined) return refuse('invalid_request', 400, '`in` and `at` contradict each other')
      if (cronText !== undefined && (inMs !== undefined || every !== undefined)) return refuse('invalid_request', 400, '`cron` says every time it sends: it takes no `in` or `every`')
      if (every !== undefined && every < minEveryMs) return refuse('invalid_request', 400, '`every` is at least 1m')
      if (every !== undefined && every > aheadMs) return refuse('invalid_request', 400, '`every` is at most a year')
      const cron = cronText === undefined ? undefined : parseCron(cronText)
      const start = now()
      const moved = inMs !== undefined || at !== undefined || every !== undefined || cron !== undefined
      const next = !moved ? undefined : at ?? (inMs !== undefined ? start + inMs : cron !== undefined ? nextCron(cron, start, start + aheadMs) : start + (every as number))
      if (next === null) return refuse('invalid_request', 400, `cron: ${cronText ?? ''} sends nothing within a year`)
      if (next !== undefined && next < start - 60_000) return refuse('invalid_request', 400, '`at` is in the past')
      if (next !== undefined && next > start + aheadMs) return refuse('invalid_request', 400, 'a schedule reaches at most a year out')
      if (next !== undefined && schedule.until !== null && next > Date.parse(schedule.until)) return refuse('invalid_request', 400, 'the schedule stops before that send')
      await record(schedule, {
        type: 'schedule.edited',
        payload: {
          by: byOf(as),
          ...(text === undefined ? {} : { text: await board.settle(schedule.holder, text) }),
          ...(every === undefined ? (cronText === undefined ? {} : { every: null }) : { every, cron: null }),
          ...(cronText === undefined ? {} : { cron: cronText }),
          ...(next === undefined ? {} : { next: iso(next) }),
        },
      })
      arm(schedule)
      return view(schedule)
    },

    async pauseSchedule(as: string | null, id: string): Promise<ScheduleView> {
      const schedule = owned(id, as)
      if (schedule.canceled !== null || schedule.next === null) return refuse('schedule_finished', 409, `${id} is ${view(schedule).state}`)
      if (!schedule.paused) await record(schedule, { type: 'schedule.paused', payload: { by: byOf(as) } })
      return view(schedule)
    },

    async resumeSchedule(as: string | null, id: string): Promise<ScheduleView> {
      const schedule = owned(id, as)
      if (schedule.canceled !== null || schedule.next === null) return refuse('schedule_finished', 409, `${id} is ${view(schedule).state}`)
      if (!schedule.paused) return view(schedule)
      const due = Date.parse(schedule.next)
      const next = due >= now() ? due : slotAfter(schedule, due, now())
      await record(schedule, { type: 'schedule.resumed', payload: { by: byOf(as), next: next === null ? null : iso(next) } })
      arm(schedule)
      return view(schedule)
    },
  }
}

export const sessionShells = new Map<number, SessionId>()

export async function runInShell(command: string, folder: string, limitMs: number, session?: string): Promise<Ran> {
  const { CLAUDE_CODE_SESSION_ID: _, CMOD_AS: __, ...env } = process.env
  const child = Bun.spawn([process.env['SHELL'] ?? '/bin/sh', '-lc', command], { cwd: folder, env: session === undefined ? { ...env, CMOD_AS: scheduleApp } : { ...env, CLAUDE_CODE_SESSION_ID: session }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  if (session !== undefined && SessionId.is(session)) sessionShells.set(child.pid, session)
  const timer = setTimeout(() => child.kill('SIGKILL'), limitMs)
  const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  clearTimeout(timer)
  sessionShells.delete(child.pid)
  return { exit, output: stderr === '' ? stdout : `${stdout}${stdout.endsWith('\n') || stdout === '' ? '' : '\n'}${stderr}` }
}
