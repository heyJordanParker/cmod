import type { Subscription } from '../utils/subscription.js'
import { messageOf } from '../utils/text.js'
import type { ClassicHookInputs, ModSession } from '../harness.js'
import { heldLock } from './held.js'
import { sessionFiles } from './session-files.js'
import type { Failure } from './toaster.js'

type Lifetime = 'memory' | 'session' | 'project' | 'global'

type SavedLifetime = Exclude<Lifetime, 'memory'>

type Groups = Record<Lifetime, Record<string, unknown>>

export type StateOptions = {
  readonly name: string
  readonly initial: object
  readonly session: string
  readonly root: string
  readonly claude: ModSession
  readonly report: (failure: Failure) => void
  readonly changed: (key?: string) => void
  readonly forkParent: () => Promise<string | undefined>
  readonly data: string
  readonly runningSessions: () => Promise<readonly string[]>
}

export type ModState<State extends object> = {
  readonly state: State
  readonly root: string
  changed(): void
  load(): Promise<void>
  moveTo(root: string): Promise<void>
  switchSession(session: string, source: ClassicHookInputs['SessionStart']['source'], transcript: string): Promise<void>
  end(): Promise<void>
}

const lifetimes: readonly Lifetime[] = ['memory', 'session', 'project', 'global']

const keptProjects = 20

const listeners = new WeakMap<object, Set<() => void>>()

export function onStateChange(state: object, listener: () => void): Subscription {
  const own = listeners.get(state) ?? new Set()
  own.add(listener)
  listeners.set(state, own)
  return { remove: () => void own.delete(listener) }
}

export const writebackMs = 5000

const unread = Symbol('unread')

type Seen = { value: unknown }

export function sessionKeyOf(name: string, key: string, session: string): string {
  return `${name}.${key}.sessions.${session}`
}

let reading: Set<string> | undefined

export function readsOf<Result>(run: () => Result): readonly [Result, ReadonlySet<string>] {
  const outer = reading
  const reads = new Set<string>()
  reading = reads
  try {
    return [run(), reads]
  } finally {
    reading = outer
    for (const read of reads) outer?.add(read)
  }
}

export function createState<State extends object>({ name, initial, session, root, claude, report, changed: redraw, forkParent, data, runningSessions }: StateOptions): ModState<State> {
  const changed = (key?: string) => {
    redraw(key)
    for (const listener of listeners.get(state) ?? []) listener()
  }
  const files = sessionFiles(claude, data)
  const declared = declaredGroups(name, initial)
  const hasSession = Object.keys(declared.session).length > 0
  const current = copied(declared)
  let projectRoot = root
  let sessionId = session
  let turn: Promise<unknown> = Promise.resolve()

  const inTurn = <Result>(task: () => Promise<Result>): Promise<Result> => {
    const run = turn.then(task)
    turn = Promise.allSettled([run])
    return run
  }

  const ownersKey = (key: string) => `${name}.${key}.projects.`

  const storeKey = (lifetime: SavedLifetime, key: string, owner: string) => (lifetime === 'global' ? `${name}.${key}` : lifetime === 'project' ? `${ownersKey(key)}${owner}` : sessionKeyOf(name, key, owner))

  const read = (lifetime: 'project' | 'global', key: string, owner: string) => claude.store.get(storeKey(lifetime, key, owner))

  const write = async (lifetime: SavedLifetime, key: string, value: unknown, owner: string, seen: Seen) => {
    if (lifetime === 'session') return files.set(owner, key, value)
    const stored = storeKey(lifetime, key, owner)
    const before = await claude.store.get(stored)
    if (seen.value !== unread && JSON.stringify(before) !== JSON.stringify(seen.value)) return
    seen.value = before
    if (lifetime !== 'project') {
      if (JSON.stringify(before) === JSON.stringify(value)) return
      return claude.store.set(stored, value)
    }
    await claude.store.delete(stored)
    await claude.store.set(stored, value)
    const owners = (await claude.store.keys()).filter((each) => each.startsWith(ownersKey(key)))
    for (const oldest of owners.slice(0, -keptProjects)) await claude.store.delete(oldest)
  }

  const unwritten = new Map<string, { readonly lifetime: SavedLifetime; readonly key: string; readonly value: unknown; readonly owner: string; readonly seen: unknown }>()
  let isWritebackDue = false
  let isEnding = false

  const writeBack = () => {
    isWritebackDue = false
    for (const { lifetime, key, value, owner, seen } of unwritten.values()) void keep(lifetime, key, value, owner, seen)
  }

  const keep = (lifetime: SavedLifetime, key: string, value: unknown, owner: string, seenBefore: unknown) => {
    const stored = storeKey(lifetime, key, owner)
    const seen: Seen = { value: seenBefore }
    return inTurn(() => write(lifetime, key, value, owner, seen)).then(
      () => void unwritten.delete(stored),
      (error: unknown) => {
        const failed = (cause: unknown) => {
          unwritten.delete(stored)
          report({ id: `state:${lifetime}.${key}`, message: `Could not keep state.${lifetime}.${key}`, error: cause })
        }
        if (!messageOf(error).includes(heldLock)) return failed(error)
        if (isEnding) return failed(new Error(`Another Claude Code held the store's lock until this session ended: ${messageOf(error)}`))
        unwritten.set(stored, { lifetime, key, value, owner, seen: unwritten.get(stored)?.seen ?? seen.value })
        if (isWritebackDue) return
        isWritebackDue = true
        claude.clock.after(writebackMs, writeBack)
      },
    )
  }

  const transcriptsKey = `${name}.$transcripts.`
  let recordedSession: string | undefined

  let forgetting: Promise<void> = Promise.resolve()

  const takeOld = async (owner: string, isMoved: boolean, stored?: readonly string[]) => {
    const suffix = `.sessions.${owner}`
    const transcriptKey = `${transcriptsKey}${owner}`
    const keys = (stored ?? (await claude.store.keys())).filter((key) => (key.startsWith(`${name}.`) && key.endsWith(suffix)) || key === transcriptKey).sort((one, other) => Number(one === transcriptKey) - Number(other === transcriptKey))
    const values: Record<string, unknown> = {}
    let transcript: unknown
    for (const key of keys) {
      const value = await claude.store.get(key)
      if (key.startsWith(transcriptsKey)) transcript = value
      else values[key.slice(name.length + 1, -suffix.length)] = value
    }
    if (keys.length === 0) return undefined
    if (isMoved) {
      await files.update(owner, (record) => (record === undefined ? { ...(typeof transcript === 'string' ? { transcript } : {}), values } : undefined))
      forgetting = forgetting.then(async () => {
        for (const key of keys) await claude.store.delete(key).catch(failed)
      })
    }
    return values
  }

  const readSession = async (owner: string) => (await files.read(owner))?.values ?? takeOld(owner, true)

  const failed = (error: unknown) => report({ id: 'state:move', message: 'Could not move old values', error })

  const moveOldSessions = async (current: string) => {
    const stored = await claude.store.keys()
    const owners = stored.flatMap((key) => (key.startsWith(transcriptsKey) && key !== `${transcriptsKey}${current}` ? [key.slice(transcriptsKey.length)] : []))
    if (owners.length === 0) return
    const running = await runningSessions()
    for (const owner of owners.filter((each) => !running.includes(each)).slice(0, 5)) await takeOld(owner, true, stored)
  }

  const loadGroups = async (only: readonly Lifetime[], next: { readonly root: string; readonly session: string }) => {
    const loaded: [Lifetime, string, unknown][] = []
    const saved = only.includes('session') && hasSession ? ((await readSession(next.session)) ?? {}) : {}
    for (const lifetime of only) {
      for (const key of Object.keys(declared[lifetime])) loaded.push([lifetime, key, lifetime === 'memory' ? undefined : lifetime === 'session' ? saved[key] : await read(lifetime, key, next.root)])
    }
    projectRoot = next.root
    sessionId = next.session
    for (const [lifetime, key, saved] of loaded) current[lifetime][key] = saved === undefined ? declared[lifetime][key] : frozen(name, `${lifetime}.${key}`, saved)
    changed()
  }

  const copySession = async (from: string, to: string) => {
    if (!hasSession) return
    const saved = (await files.read(from))?.values ?? (await takeOld(from, false)) ?? {}
    const values = Object.fromEntries(Object.entries(saved).filter(([key, value]) => value !== undefined && Object.hasOwn(declared.session, key)))
    if (Object.keys(values).length > 0) await files.update(to, (record) => (record === undefined ? { values } : undefined))
  }

  const group = (lifetime: Lifetime) =>
    new Proxy(current[lifetime], {
      get(target, key) {
        if (typeof key === 'string') reading?.add(`${lifetime}.${key}`)
        return Reflect.get(target, key)
      },
      set(target, key, value) {
        if (typeof key !== 'string') throw new Error(`${name}: mod.state.${lifetime} keys are text, not ${String(key)}.`)
        if (!Object.hasOwn(declared[lifetime], key)) throw new Error(`${name}: mod.state.${lifetime}.${key} is not declared. Add it to state.${lifetime} in defineMod with its starting value.`)
        if (Object.is(target[key], value)) return true
        target[key] = frozen(name, `${lifetime}.${key}`, value)
        if (lifetime !== 'memory') {
          const owner = lifetime === 'project' ? projectRoot : sessionId
          void keep(lifetime, key, value, owner, unread)
        }
        changed(`${lifetime}.${key}`)
        return true
      },
    })

  const state = Object.freeze(Object.fromEntries(Object.keys(initial).map((lifetime) => [lifetime, group(lifetime as Lifetime)]))) as State

  return {
    state,
    get root() {
      return projectRoot
    },
    changed,
    load: () =>
      inTurn(async () => {
        if (hasSession && (await readSession(sessionId)) === undefined) {
          const parent = await forkParent()
          if (parent !== undefined) await copySession(parent, sessionId)
        }
        return loadGroups(lifetimes, { root: projectRoot, session: sessionId })
      }),
    moveTo: (nextRoot) => inTurn(async () => (nextRoot === projectRoot ? undefined : loadGroups(['project'], { root: nextRoot, session: sessionId }))),
    switchSession: (nextSession, source, transcript) =>
      inTurn(async () => {
        if (nextSession !== sessionId && source === 'fork') await copySession(sessionId, nextSession)
        if (hasSession && nextSession !== recordedSession) {
          if (nextSession !== sessionId) await readSession(nextSession)
          await files.update(nextSession, (record) => ({ transcript, values: record?.values ?? {} }))
          recordedSession = nextSession
          void moveOldSessions(nextSession).catch(failed)
        }
        if (nextSession === sessionId) return
        return loadGroups(['memory', 'session'], { root: projectRoot, session: nextSession })
      }),
    async end() {
      isEnding = true
      await Promise.all([...unwritten.values()].map(({ lifetime, key, value, owner, seen }) => keep(lifetime, key, value, owner, seen)))
      isEnding = false
    },
  }
}

function declaredGroups(name: string, initial: object): Groups {
  const groups: Groups = { memory: {}, session: {}, project: {}, global: {} }
  for (const [lifetime, values] of Object.entries(initial)) {
    if (!isLifetime(lifetime)) throw new Error(`${name}: state.${lifetime} is not a lifetime. Put each value in state.memory, state.session, state.project, or state.global.`)
    if (!isPlainObject(values)) throw new Error(`${name}: state.${lifetime} is not an object of values. Write state: { ${lifetime}: { key: value } }.`)
    for (const [key, value] of Object.entries(values)) groups[lifetime][key] = frozen(name, `${lifetime}.${key}`, value)
  }
  return groups
}

function copied(groups: Groups): Groups {
  return { memory: { ...groups.memory }, session: { ...groups.session }, project: { ...groups.project }, global: { ...groups.global } }
}

function isLifetime(group: string): group is Lifetime {
  return (lifetimes as readonly string[]).includes(group)
}

function frozen(name: string, path: string, value: unknown): unknown {
  const isArray = Array.isArray(value)
  if (!isArray && !isPlainObject(value)) return value
  const copy = isArray ? value.map((item) => frozen(name, path, item)) : Object.fromEntries(Object.entries(value).map(([field, item]) => [field, frozen(name, path, item)]))
  const example = isArray ? `mod.state.${path} = [...mod.state.${path}, item]` : `mod.state.${path} = { ...mod.state.${path}, field: value }`
  const refuse = (): never => {
    throw new Error(`${name}: mod.state.${path} cannot change in place. Assign it a new value, such as ${example}, so the mod redraws and keeps it.`)
  }
  return new Proxy(Object.freeze(copy), { set: refuse, defineProperty: refuse, deleteProperty: refuse })
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
