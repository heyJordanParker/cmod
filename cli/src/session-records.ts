import { agentIdPattern, type SessionId } from '@cmodjs/core/src/ids.js'
import type { ChosenSettings, JsonValue } from '@cmodjs/core/src/records.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import type { SessionEnd, SessionStartWire } from '@cmodjs/core/src/session/session.js'
import type { SessionDevice } from '@cmodjs/core/src/runtime/interfaces.js'
import { created, next, type RecordEvent, type RecordProcess, type RecordState, type RecordStop } from '@cmodjs/core/src/session/record.js'
import { ConflictError } from '@cmodjs/core/src/store.js'
import type { BoardDecider, BoardListener } from '@cmodjs/core/src/runtime/board-calls.js'
import type { Database } from './database.js'

export const sessionsDatabase = 'sessions'

export type SessionStarted = { readonly by?: SessionId; readonly parent?: SessionId; readonly task?: string; readonly openedBy?: string }

const parentsRecorded = 'parents-recorded'
const agentsRecorded = 'agents-recorded'
const recordedAtOnce = 200

export type SessionRecord = {
  readonly device?: SessionDevice
  readonly agent?: string
  readonly agentType?: string
  readonly profile?: string
  readonly harness?: string
  readonly cwd?: string
  readonly root?: string
  readonly state?: RecordState
  readonly openedAt?: string
  readonly listedAt?: string
  readonly restartOwedAt?: string
  /** `starter` is the session whose end keeps this release, which also waits for background work. */
  readonly releaseOnceIdle?: SessionEnd & { readonly starter?: SessionId }
  readonly data?: SessionData
  readonly start?: SessionStartWire
  readonly chosen?: ChosenSettings
  readonly started?: SessionStarted
  readonly boardListeners?: readonly BoardListener[]
  readonly boardDeciders?: readonly BoardDecider[]
}

export type Launch = { readonly session: SessionId; readonly openedAt: string; readonly harness: string; readonly cwd: string; readonly pid?: number; readonly terminal?: string; readonly isExitKept?: true; readonly listedAt?: string; readonly started?: SessionData }

export type ProgramExit = { readonly code?: number; readonly isClosedByPerson?: true; readonly isUnstarted?: true }

export type SessionRecords = ReturnType<typeof sessionRecords>

const without = <Key extends keyof SessionRecord>(record: SessionRecord, ...keys: readonly Key[]): SessionRecord => Object.fromEntries(Object.entries(record).filter(([key]) => !(keys as readonly string[]).includes(key)))

const defined = <Value extends object>(value: Value): Partial<Value> => Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined)) as Partial<Value>

const launchOfRecord = (session: SessionId, { openedAt, harness, cwd, state, listedAt, data }: SessionRecord): Launch | undefined => {
  if (openedAt === undefined || harness === undefined) return undefined
  const { pid, terminal, isExitKept } = state?.process ?? {}
  return { session, openedAt, harness, cwd: cwd ?? '', ...defined({ pid, terminal, isExitKept, listedAt, started: data }) }
}

const hasNothingToEnd = (record: SessionRecord) => record.openedAt === undefined && record.state?.process === undefined

const awaitsRestart = (record: SessionRecord) => record.restartOwedAt !== undefined && record.openedAt === undefined && record.state?.stop === undefined

export function sessionRecords(database: Database, here: SessionDevice | undefined) {
  const records = new Map<SessionId, SessionRecord>(database.all().map(({ id, body }) => [id as SessionId, body as SessionRecord]))
  let taken: (session: SessionId, held: SessionRecord) => void = () => undefined
  const stopHearing = database.onChange(({ document }) => {
    const session = document.id as SessionId
    const held = records.get(session)
    if (document.isDeleted) return void records.delete(session)
    const record = document.body as SessionRecord
    records.set(session, record)
    if (held?.device !== undefined && held.device.id === here?.id && record.device !== undefined && record.device.id !== here.id) taken(session, held)
  })
  const recordOf = (session: SessionId): SessionRecord => records.get(session) ?? {}
  const change = (session: SessionId, edit: (record: SessionRecord) => SessionRecord): SessionRecord => {
    for (;;) {
      const found = database.get(session)
      const before = (found?.body ?? {}) as SessionRecord
      const after = edit(before)
      if (after === before) return before
      try {
        database.put({ id: session, body: after as unknown as JsonValue, base: found?.revision ?? null })
        return after
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error
      }
    }
  }
  const stateAfter = (record: SessionRecord, event: RecordEvent): RecordState => next(record.state ?? created, event)
  const isHome = (record: SessionRecord) => record.device === undefined || record.device.id === here?.id
  const launchOf = (session: SessionId) => {
    const record = recordOf(session)
    return isHome(record) ? launchOfRecord(session, record) : undefined
  }

  const processOf = (session: SessionId): RecordProcess | undefined => {
    const record = recordOf(session)
    return isHome(record) ? record.state?.process : undefined
  }
  const unowed = (record: SessionRecord): SessionRecord => (record.openedAt === undefined && record.state?.status === 'restarting' && record.state.process === undefined ? { ...record, state: stateAfter(record, { type: 'exit', at: Date.now(), isUnstarted: true }) } : record)
  const deviceHere = here === undefined ? {} : { device: { id: here.id, name: here.name } }

  return {
    ranOn: (session: SessionId): SessionDevice | undefined => recordOf(session).device,
    onTaken(listener: (session: SessionId, held: SessionRecord) => void): void {
      taken = listener
    },
    retake(session: SessionId, held: SessionRecord): void {
      change(session, (record) => ({ ...record, ...held }))
    },
    rootOf(session: SessionId): string | undefined {
      const record = recordOf(session)
      return isHome(record) ? record.root : undefined
    },
    ran(session: SessionId, device: SessionDevice, root: string): void {
      const found = recordOf(session)
      if (found.device?.id !== device.id || found.root !== root) change(session, (record) => ({ ...record, device: { id: device.id, name: device.name }, root }))
    },
    agentElsewhere(session: SessionId): string | undefined {
      const record = recordOf(session)
      return isHome(record) ? undefined : record.agent
    },
    newestElsewhere(agent: string): SessionId | undefined {
      const [newest] = [...records].filter(([, record]) => record.agent === agent).toSorted(([first, one], [second, other]) => (other.state?.startedAt ?? 0) - (one.state?.startedAt ?? 0) || first.localeCompare(second))
      return newest === undefined || isHome(newest[1]) ? undefined : newest[0]
    },
    keepAgent(session: SessionId, agent: string): void {
      const found = recordOf(session)
      if (here !== undefined && found.device?.id === here.id && found.agent !== agent) change(session, (record) => ({ ...record, agent }))
    },
    async recordAgents(held: readonly (readonly [SessionId, string])[]): Promise<void> {
      if (here === undefined || database.getLocal(agentsRecorded) === true) return
      const unrecorded = held.filter(([session]) => recordOf(session).device?.id === here.id && recordOf(session).agent === undefined)
      for (let at = 0; at < unrecorded.length; at += recordedAtOnce) {
        database.putAll(
          unrecorded.slice(at, at + recordedAtOnce).map(([session, agent]) => {
            const kept = database.get(session)
            return { id: session, body: { ...(kept?.body as SessionRecord), agent } as unknown as JsonValue, base: kept?.revision ?? null }
          }),
        )
        await new Promise((resolve) => setImmediate(resolve))
      }
      database.putLocal(agentsRecorded, true)
    },
    profileOf: (session: SessionId): string | undefined => recordOf(session).profile,
    keepProfile(session: SessionId, profile: string): void {
      if (recordOf(session).profile !== profile) change(session, (record) => ({ ...record, profile }))
    },
    profiles: (): readonly string[] => [...new Set([...records.values()].flatMap((record) => (record.profile !== undefined && isHome(record) ? [record.profile] : [])))],
    agentTypeOf: (session: SessionId): string | undefined => recordOf(session).agentType,
    chooseAgentType(session: SessionId, agentType: string): void {
      if (recordOf(session).agentType !== agentType) change(session, (record) => ({ ...record, agentType }))
    },
    stateOf: (session: SessionId): RecordState | undefined => recordOf(session).state,
    happened: (session: SessionId, event: RecordEvent): RecordState => {
      const record = change(session, (before) => ({ ...before, state: stateAfter(before, event) }))
      return record.state ?? created
    },
    launchOf,
    processOf,
    unlaunched: (): readonly Launch[] => [...records].flatMap(([session, record]) => {
      const pid = record.state?.process?.pid
      return !isHome(record) || record.openedAt !== undefined || pid === undefined ? [] : [{ session, openedAt: new Date(record.state?.startedAt ?? 0).toISOString(), harness: record.harness ?? '', cwd: record.cwd ?? '', pid }]
    }),
    follow(session: SessionId, seen: RecordProcess & { readonly pid: number }, { harness, cwd }: { readonly harness: string; readonly cwd: string }): void {
      change(session, (record) => {
        const state = record.state ?? created
        if (state.process?.pid === seen.pid) return { ...record, state: { ...state, process: { ...state.process, ...seen } } }
        const at = Date.now()
        const { process: _gone, end: _end, ...rest } = state
        const opened = new Date(at).toISOString()
        return { ...without(record, 'openedAt', 'listedAt', 'restartOwedAt'), ...deviceHere, harness, cwd, state: { ...rest, status: 'running', process: seen, startedAt: at }, ...(seen.terminal === undefined ? {} : { openedAt: opened, listedAt: opened }) }
      })
    },
    endUnowed(): void {
      for (const [session, record] of records) if (isHome(record) && record.restartOwedAt === undefined && unowed(record) !== record) change(session, unowed)
    },
    launches: (): readonly Launch[] => [...records.keys()].flatMap((session) => launchOf(session) ?? []),
    claimLaunch(session: SessionId, { harness, cwd }: { readonly harness: string; readonly cwd: string }, isLive: (found: Launch) => boolean, data?: SessionData, start?: SessionStartWire, started?: SessionStarted): boolean {
      let isClaimed = false
      change(session, (record) => {
        const found = isHome(record) ? launchOfRecord(session, record) : undefined
        isClaimed = found === undefined || !isLive(found)
        if (!isClaimed) return record
        const at = Date.now()
        const settled = hasNothingToEnd(record) ? record : { ...record, state: stateAfter(record, { type: 'exit', at }) }
        return { ...without(settled, 'listedAt', 'restartOwedAt', 'data', 'start'), ...deviceHere, harness, cwd, openedAt: new Date(at).toISOString(), state: stateAfter(settled, { type: 'start', at }), ...(data === undefined ? {} : { data }), ...(start === undefined ? {} : { start }), ...(started === undefined ? {} : { started: { ...defined(started), ...record.started } }) }
      })
      return isClaimed
    },
    launched(session: SessionId, { listedAt, ...seen }: RecordProcess & { readonly listedAt?: string }): void {
      change(session, (record) => {
        if (record.openedAt === undefined) return record
        const process = { ...record.state?.process, ...defined(seen) }
        const state = Object.keys(process).length === 0 ? (record.state ?? created) : { ...stateAfter(record, { type: 'started', process, at: Date.now() }), process }
        return { ...record, state, ...defined({ listedAt }) }
      })
    },
    stopAsked: (session: SessionId, stop: RecordStop): void => void change(session, (record) => (record.state === undefined ? record : { ...record, state: stateAfter(record, { type: 'stop', at: Date.now(), ...stop }) })),
    endLaunch(session: SessionId, { openedAt, ...exit }: { readonly openedAt?: string } & ProgramExit = {}): RecordState | undefined {
      let state: RecordState | undefined
      change(session, (record) => {
        state = undefined
        if (hasNothingToEnd(record) || (openedAt !== undefined && record.openedAt !== openedAt)) return record
        const at = Date.now()
        state = stateAfter(record, { type: 'exit', at, ...exit })
        return { ...without(record, 'openedAt', 'listedAt', 'restartOwedAt'), state, ...(state.status === 'restarting' ? { restartOwedAt: new Date(at).toISOString() } : {}) }
      })
      return state
    },
    restartsOwed: (): readonly SessionId[] => [...records].flatMap(([session, record]) => (isHome(record) && awaitsRestart(record) ? [session] : [])),
    owesRestart: (session: SessionId): boolean => isHome(recordOf(session)) && awaitsRestart(recordOf(session)),
    dropRestart: (session: SessionId): void => void change(session, (record) => (record.restartOwedAt === undefined ? record : unowed(without(record, 'restartOwedAt')))),
    releaseOf: (session: SessionId): SessionRecord['releaseOnceIdle'] => recordOf(session).releaseOnceIdle,
    releasesOwed: (): readonly (readonly [SessionId, SessionEnd])[] => [...records].flatMap(([session, record]) => (isHome(record) && record.releaseOnceIdle !== undefined ? [[session, record.releaseOnceIdle] as const] : [])),
    keepRelease: (session: SessionId, releaseOnceIdle: NonNullable<SessionRecord['releaseOnceIdle']>): void => void change(session, (record) => ({ ...record, releaseOnceIdle })),
    dropRelease: (session: SessionId): void => void change(session, (record) => (record.releaseOnceIdle === undefined ? record : without(record, 'releaseOnceIdle'))),
    boardListenersOf: (session: SessionId): readonly BoardListener[] => recordOf(session).boardListeners ?? [],
    keepBoardListeners: (session: SessionId, boardListeners: readonly BoardListener[]): void => void change(session, (record) => ({ ...record, boardListeners })),
    boardDecidersOf: (session: SessionId): readonly BoardDecider[] => recordOf(session).boardDeciders ?? [],
    keepBoardDeciders: (session: SessionId, boardDeciders: readonly BoardDecider[]): void => void change(session, (record) => ({ ...record, boardDeciders })),
    startedOf: (session: SessionId): SessionData | undefined => recordOf(session).data,
    askedStartOf: (session: SessionId): SessionStartWire | undefined => recordOf(session).start,
    chosenOf: (session: SessionId): ChosenSettings | undefined => recordOf(session).chosen,
    chosen: (): readonly (readonly [SessionId, ChosenSettings])[] => [...records].flatMap(([session, { chosen }]) => (chosen === undefined ? [] : [[session, chosen] as const])),
    choose: (session: SessionId, settings: ChosenSettings): void => void change(session, (record) => ({ ...record, chosen: { ...record.chosen, ...defined(settings) } })),
    forgetChosen: (session: SessionId): void => void change(session, (record) => (record.chosen === undefined ? record : without(record, 'chosen'))),
    startOf: (session: SessionId): SessionStarted => recordOf(session).started ?? {},
    keepStart: (session: SessionId, started: SessionStarted): void => void change(session, (record) => ({ ...record, started: { ...record.started, ...defined(started) } })),
    dropParent: (session: SessionId): void =>
      void change(session, (record) => {
        if (record.started?.parent === undefined) return record
        const { parent: _cleared, ...started } = record.started
        return { ...record, started }
      }),
    parented: (): readonly SessionId[] => [...records].flatMap(([session, record]) => (record.started?.parent === undefined ? [] : [session])),
    async recordParents(found: () => Promise<ReadonlyMap<SessionId, SessionId>>): Promise<void> {
      if (database.getLocal(parentsRecorded) === true) return
      const inStarter = [...records].flatMap(([session, record]) => {
        const by = record.started?.by
        return by !== undefined && (records.has(by) || agentIdPattern.test(by)) ? [[session, by] as const] : []
      })
      const inData = [...records].flatMap(([session, record]) => {
        const { parent } = (record.data ?? {}) as { readonly parent?: SessionId }
        return parent === undefined ? [] : [[session, parent] as const]
      })
      const unrecorded = [...new Map([...inStarter, ...inData, ...(await found())])].filter(([session]) => isHome(recordOf(session)) && recordOf(session).started?.parent === undefined)
      for (let at = 0; at < unrecorded.length; at += recordedAtOnce) {
        database.putAll(
          unrecorded.slice(at, at + recordedAtOnce).map(([session, parent]) => {
            const kept = database.get(session)
            const { data, ...record } = (kept?.body ?? {}) as SessionRecord
            const { parent: _moved, ...unnamed } = (data ?? {}) as SessionData
            const body = { ...record, ...(data === undefined ? {} : { data: unnamed }), started: { parent, ...record.started } }
            return { id: session, body: body as unknown as JsonValue, base: kept?.revision ?? null }
          }),
        )
        await new Promise((resolve) => setImmediate(resolve))
      }
      database.putLocal(parentsRecorded, true)
    },
    merge: (session: SessionId, kept: SessionRecord): void => void change(session, (record) => ({ ...(here === undefined || kept.openedAt === undefined ? {} : { device: { id: here.id, name: here.name } }), ...kept, ...record })),
    forget(session: SessionId): void {
      const found = database.get(session)
      if (found !== null) database.put({ id: session, body: {}, base: found.revision, isDeleted: true })
    },
    close: stopHearing,
  }
}
