import type { BoardBlockedBy, BoardClaim, BoardWrite, BoardWriteListener, Imports, InterfaceProvider } from '../mod.js'

type Served = InterfaceProvider<'cmod/Board'>

export function createModBoard({ served, session, isPersonActing }: { readonly served: () => Served; readonly session: () => Promise<string>; readonly isPersonActing: () => boolean }): Imports['board'] {
  const writer = async () => (isPersonActing() ? null : await session())
  const proof = ({ epoch, token }: BoardClaim) => ({ epoch, token })
  return {
    upload: async ({ data, name, type }) => served().upload(await session(), { data: base64Of(data), name, ...(type === undefined ? {} : { type }) }),
    download: async (id) => {
      const { data, ...file } = await served().download(await session(), id)
      return { ...file, data: bytesOf(data) }
    },
    post: async (channel, input) => served().post(await writer(), channel, input),
    reply: async (id, input) => served().reply(await writer(), id, input),
    edit: async (id, text, options) => served().edit(await writer(), id, text, options),
    delete: async (id) => served().delete(await writer(), id),
    versions: async (id) => served().versions(id),
    move: async (id, channel) => served().move(await writer(), id, channel),
    label: async (id, change) => served().label(await writer(), id, change),
    react: async (id, emoji, options) => served().react(await writer(), id, emoji, options),
    schedule: async (target, input) => served().schedule(await session(), target, input),
    schedules: async (query) => served().schedules(await session(), query),
    cancelSchedule: async (id) => served().cancelSchedule(await session(), id),
    pauseSchedule: async (id) => served().pauseSchedule(await session(), id),
    resumeSchedule: async (id) => served().resumeSchedule(await session(), id),
    editSchedule: async (id, changes) => served().editSchedule(await session(), id, changes),
    thread: async (id, range) => served().thread(await session(), id, range),
    threads: async (query) => served().threads(await session(), query),
    typing: async (thread) => served().typing(await writer(), thread),
    channels: async (query) => served().channels(await session(), query),
    createChannel: async (path, options) => served().createChannel(await writer(), path, options),
    renameChannel: async (path, to) => served().renameChannel(await writer(), path, to),
    archiveChannel: async (path) => served().archiveChannel(await writer(), path),
    unarchiveChannel: async (path) => served().unarchiveChannel(await writer(), path),
    deleteChannel: async (path) => served().deleteChannel(await writer(), path),
    tasks: {
      create: async (target, input) => served().tasksCreate(await session(), target, input),
      list: async (query) => served().tasksList(await session(), query),
      claim: async (target, options) => served().tasksClaim(await session(), target, options),
      renew: async (claim, lease) => served().tasksRenew(await session(), claim.task.id, proof(claim), lease),
      release: async (claim) => served().tasksRelease(await session(), claim.task.id, proof(claim)),
      complete: async (claim, result) => served().tasksComplete(await session(), claim.task.id, proof(claim), result),
      fail: async (claim, reason) => served().tasksFail(await session(), claim.task.id, proof(claim), reason),
      block: async (target: string | BoardClaim, given: string | { by: BoardBlockedBy }, options?: { kind?: string; message?: string }) => {
        const id = typeof target === 'string' ? target : target.task.id
        const held = typeof target === 'string' ? {} : { proof: proof(target) }
        return typeof given === 'string' ? served().tasksBlock(await session(), id, given, { ...options, ...held }) : served().tasksBlockedBy(await session(), id, { by: given.by, ...held })
      },
      unblock: async (id, options) => served().tasksUnblock(await session(), id, options),
      cancel: async (id, reason) => served().tasksCancel(await session(), id, reason),
      reopen: async (id, reason) => served().tasksReopen(await session(), id, reason),
      assign: async (id, actor) => served().tasksAssign(await session(), id, actor),
    },
    inbox: {
      items: async (query) => served().inboxItems(await session(), query),
      mark: async (id, options) => served().inboxMark(await session(), id, options),
      markAll: async () => served().inboxMarkAll(await session()),
      catchUp: async (options) => served().inboxCatchUp(await session(), options),
      pause: async (until) => served().inboxPause(await session(), until),
      level: async (channel, level) => served().inboxLevel(await session(), channel, level),
      snooze: async (id, until) => served().inboxSnooze(await session(), id, until),
      done: async (id) => served().inboxDone(await session(), id),
      save: async (id) => served().inboxSave(await session(), id),
      unsave: async (id) => served().inboxUnsave(await session(), id),
      settings: async () => served().inboxSettings(await session()),
      follow: async (target) => served().inboxFollow(await session(), target),
      unfollow: async (id) => served().inboxUnfollow(await session(), id),
    },
    labels: async () => served().labels(await session()),
    poll: async (query) => served().poll(await session(), query),
    onEvent: ((...args: unknown[]) => (served().onEvent as (...given: unknown[]) => unknown)(...args)) as Imports['board']['onEvent'],
    beforePost: ((...args: unknown[]) => {
      const hasMatcher = typeof args[1] === 'function'
      const listener = (hasMatcher ? args[1] : args[0]) as BoardWriteListener
      const own = async (write: BoardWrite, signal: AbortSignal) => (write.session === (await session()) ? listener(write, signal) : undefined)
      return (served().beforePost as (...given: unknown[]) => unknown)(...(hasMatcher ? [args[0], own, args[2]] : [own, args[1]]))
    }) as Imports['board']['beforePost'],
  }
}

function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

function bytesOf(base64: string): Uint8Array {
  const text = atob(base64)
  return Uint8Array.from(text, (character) => character.charCodeAt(0))
}
