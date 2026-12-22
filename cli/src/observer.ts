import { existsSync, watch, type FSWatcher } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { ifMissing } from './files.js'

export type Stamp = { readonly modifiedMs: number; readonly size: number }

export type Observed = ReadonlyMap<string, (Stamp & { readonly isNew: boolean }) | undefined>

export type ObserverWork = { readonly looks: number; readonly lists: number; readonly files: number }

export type Observer = { look(): Promise<void>; settled(): Promise<void>; work(): ObserverWork; close(): void }

export const busyScanMs = 400

export const quietScanMs = 30_000

export const quietAfterMs = 60_000

export const watchLiveMs = 1000

export const settleMs = 100

export type Observing = {
  readonly folders: () => readonly string[]
  readonly isRecursive: boolean
  readonly shallowFolders?: () => readonly string[]
  readonly list: () => Promise<readonly string[]>
  readonly mayList?: (path: string) => boolean
  readonly onChange: (changed: Observed) => void
  readonly report: (error: unknown) => void
}

export function observe({ folders, isRecursive, shallowFolders = () => [], list, mayList = () => true, onChange, report }: Observing): Observer {
  const watchers = new Map<string, FSWatcher>()
  let stamps: ReadonlyMap<string, Stamp> | undefined
  let listedPaths: readonly string[] = []
  let changedAt = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  let scanning: Promise<void> | undefined
  let due: Promise<void> | undefined
  let isClosed = false
  let isFullDue = true
  let fullAt = 0
  const named = new Set<string>()
  const unsettled = new Map<string, number>()
  let looks = 0
  let lists = 0
  let isWatchingAll = false
  let liveAt: number | undefined

  const hint = () => {
    const wanted = new Map<string, { readonly folder: string; readonly recursive: boolean }>([...shallowFolders().map((folder) => [`shallow:${folder}`, { folder, recursive: false }] as const), ...folders().map((folder) => [`${isRecursive ? 'recursive' : 'shallow'}:${folder}`, { folder, recursive: isRecursive }] as const)])
    for (const [key, watcher] of watchers) {
      if (wanted.has(key)) continue
      watcher.close()
      watchers.delete(key)
    }
    for (const [key, { folder, recursive }] of wanted) {
      if (watchers.has(key) || !existsSync(folder)) continue
      try {
        const watcher = watch(folder, { recursive }, (_event, filename) => void look(filename === null ? undefined : join(folder, String(filename))))
        watcher.on('error', () => {
          watcher.close()
          watchers.delete(key)
        })
        watchers.set(key, watcher)
        liveAt = Date.now() + watchLiveMs
      } catch (error) {
        report(error)
      }
    }
    isWatchingAll = wanted.size > 0 && [...wanted.keys()].every((key) => watchers.has(key))
  }

  const scan = async () => {
    const known = stamps
    const hinted = [...named]
    const isSettling = liveAt !== undefined && Date.now() >= liveAt
    const wasFullDue = isFullDue || isSettling
    isFullDue = false
    if (isSettling) liveAt = undefined
    named.clear()
    looks += 1
    const isKnownFolder = (path: string) => listedPaths.some((each) => each.startsWith(`${path}${sep}`))
    const arrivals = known === undefined ? [] : hinted.filter((path) => !known.has(path) && mayList(path))
    const isGone = async (path: string) => (await stat(path).catch(ifMissing(undefined))) === undefined
    const isFull = wasFullDue || known === undefined || !isWatchingAll || Date.now() - fullAt >= quietScanMs || (await Promise.all(arrivals.map(async (path) => (await isGone(path)) === isKnownFolder(path)))).some(Boolean)
    if (isFull) {
      hint()
      fullAt = Date.now()
      lists += 1
      listedPaths = await list()
    }
    const looked = isFull ? listedPaths : hinted.filter((path) => listedPaths.includes(path))
    const found = new Map(isFull ? [] : known)
    await Promise.all(
      looked.map(async (path) => {
        const info = await stat(path).catch(ifMissing(undefined))
        if (info === undefined) found.delete(path)
        else found.set(path, { modifiedMs: Math.trunc(info.mtimeMs), size: info.size })
      }),
    )
    const before = stamps
    stamps = found
    if (before === undefined) return
    const changed = new Map<string, (Stamp & { readonly isNew: boolean }) | undefined>()
    for (const [path, now] of found) {
      const was = before.get(path)
      if (was?.modifiedMs !== now.modifiedMs || was.size !== now.size) changed.set(path, { ...now, isNew: was === undefined })
    }
    for (const path of before.keys()) if (!found.has(path)) changed.set(path, undefined)
    if (changed.size === 0) return
    changedAt = Date.now()
    onChange(changed)
  }

  const next = () => {
    clearTimeout(timer)
    if (isClosed) return
    const scanMs = !isWatchingAll && Date.now() - changedAt < quietAfterMs ? busyScanMs : quietScanMs
    const [settlesAt] = unsettled.values()
    const dueAts = [liveAt, settlesAt].flatMap((at) => (at === undefined ? [] : [Math.max(at - Date.now(), 0)]))
    timer = setTimeout(() => {
      for (const [path, at] of unsettled) {
        if (at > Date.now()) break
        unsettled.delete(path)
        if (stamps?.has(path) === true) named.add(path)
      }
      void look(null)
    }, Math.min(scanMs, ...dueAts))
  }

  const look = (path?: string | null): Promise<void> => {
    if (path === undefined) isFullDue = true
    else if (path !== null) {
      named.add(path)
      unsettled.delete(path)
      unsettled.set(path, Date.now() + settleMs)
    }
    if (isClosed) return Promise.resolve()
    if (scanning !== undefined)
      return (due ??= scanning.then(() => {
        due = undefined
        return look(null)
      }))
    clearTimeout(timer)
    scanning = scan()
      .catch(report)
      .finally(() => {
        scanning = undefined
        if (due === undefined) next()
      })
    return scanning
  }

  const observer: Observer = {
    look: () => look(),
    settled: async () => {
      while (scanning !== undefined || due !== undefined) await (due ?? scanning)
    },
    work() {
      const done = { looks, lists, files: stamps?.size ?? 0 }
      looks = 0
      lists = 0
      return done
    },
    close() {
      isClosed = true
      clearTimeout(timer)
      for (const watcher of watchers.values()) watcher.close()
      watchers.clear()
    },
  }
  void observer.look()
  return observer
}
