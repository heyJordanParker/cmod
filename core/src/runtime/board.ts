import type { ActingAccount, BoardBlockedBy, BoardClaim, BoardWrite, BoardWriteListener, Imports, InterfaceProvider, Subscription } from '../mod.js'
import { sessionAccount } from './account.js'
import { checkInterfaceName } from './interfaces.js'

type Served = InterfaceProvider<'cmod/Board'>

export function createModBoard({ served, session, acting }: { readonly served: () => Served; readonly session: () => Promise<string>; readonly acting: () => ActingAccount | undefined }): Imports['board'] {
  const asCaller = async (): Promise<ActingAccount> => {
    return sessionAccount(await session())
  }
  const writer = async () => acting() ?? (await asCaller())
  const proof = ({ epoch, token }: BoardClaim) => ({ epoch, token })
  return {
    upload: async ({ data, name, type }) => served().upload(await asCaller(), { data: base64Of(data), name, ...(type === undefined ? {} : { type }) }),
    download: async (id) => {
      const { data, ...file } = await served().download(await asCaller(), id)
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
    schedule: async (target, input) => served().schedule(await asCaller(), target, input),
    schedules: async (query) => served().schedules(await asCaller(), query),
    cancelSchedule: async (id) => served().cancelSchedule(await asCaller(), id),
    pauseSchedule: async (id) => served().pauseSchedule(await asCaller(), id),
    resumeSchedule: async (id) => served().resumeSchedule(await asCaller(), id),
    editSchedule: async (id, changes) => served().editSchedule(await asCaller(), id, changes),
    thread: async (id, range) => served().thread(await asCaller(), id, range),
    threads: async (query) => served().threads(await asCaller(), query),
    typing: async (thread) => served().typing(await writer(), thread),
    channels: async (query) => served().channels(await asCaller(), query),
    profile: async (change) => served().profile(await writer(), change),
    createChannel: async (path, options) => served().createChannel(await writer(), path, options),
    renameChannel: async (path, to) => served().renameChannel(await writer(), path, to),
    archiveChannel: async (path) => served().archiveChannel(await writer(), path),
    unarchiveChannel: async (path) => served().unarchiveChannel(await writer(), path),
    openDirect: async (direct) => served().openDirect(await writer(), direct),
    deleteChannel: async (path) => served().deleteChannel(await writer(), path),
    tasks: {
      create: async (target, input) => served().tasksCreate(await asCaller(), target, input),
      list: async (query) => served().tasksList(await asCaller(), query),
      claim: async (target, options) => served().tasksClaim(await asCaller(), target, options),
      renew: async (claim, lease) => served().tasksRenew(await asCaller(), claim.task.id, proof(claim), lease),
      release: async (claim) => served().tasksRelease(await asCaller(), claim.task.id, proof(claim)),
      complete: async (target, result) => served().tasksComplete(await asCaller(), typeof target === 'string' ? target : target.task.id, typeof target === 'string' ? undefined : proof(target), result),
      fail: async (claim, reason) => served().tasksFail(await asCaller(), claim.task.id, proof(claim), reason),
      block: async (target: string | BoardClaim, given: string | { by: BoardBlockedBy }, options?: { kind?: string; message?: string }) => {
        const id = typeof target === 'string' ? target : target.task.id
        const held = typeof target === 'string' ? {} : { proof: proof(target) }
        return typeof given === 'string' ? served().tasksBlock(await asCaller(), id, given, { ...options, ...held }) : served().tasksBlockedBy(await asCaller(), id, { by: given.by, ...held })
      },
      unblock: async (id, options) => served().tasksUnblock(await asCaller(), id, options),
      cancel: async (id, reason) => served().tasksCancel(await asCaller(), id, reason),
      reopen: async (id, reason) => served().tasksReopen(await asCaller(), id, reason),
      assign: async (id, actor) => served().tasksAssign(await asCaller(), id, actor),
    },
    inbox: {
      items: async (query) => served().inboxItems(await asCaller(), query),
      mark: async (id, options) => served().inboxMark(await asCaller(), id, options),
      markAll: async () => served().inboxMarkAll(await asCaller()),
      catchUp: async (options) => served().inboxCatchUp(await asCaller(), options),
      pause: async (until) => served().inboxPause(await asCaller(), until),
      level: async (channel, level) => served().inboxLevel(await asCaller(), channel, level),
      snooze: async (id, until) => served().inboxSnooze(await asCaller(), id, until),
      done: async (id) => served().inboxDone(await asCaller(), id),
      save: async (id) => served().inboxSave(await asCaller(), id),
      unsave: async (id) => served().inboxUnsave(await asCaller(), id),
      settings: async () => served().inboxSettings(await asCaller()),
      follow: async (target) => served().inboxFollow(await asCaller(), target),
      unfollow: async (id) => served().inboxUnfollow(await asCaller(), id),
    },
    labels: async () => served().labels(await asCaller()),
    poll: async (query) => served().poll(await asCaller(), query),
    onEvent: ((...args: unknown[]) => (served().onEvent as (...given: unknown[]) => unknown)(...args)) as Imports['board']['onEvent'],
    beforeCall: (matcher, name, options) => {
      checkInterfaceName(name)
      // cmod serve asks the named interface itself, so this listener is called only by a cmod that runs no program for it.
      const unheard = () => {
        throw new Error('This cmod asks no program to decide a Board call. Run cmod update cmod.')
      }
      return (served() as unknown as { readonly beforeCall: (...given: unknown[]) => Subscription }).beforeCall(matcher, unheard, { ...options, decider: name })
    },
    beforePost: ((...args: unknown[]) => {
      const hasMatcher = typeof args[1] === 'function'
      const listener = (hasMatcher ? args[1] : args[0]) as BoardWriteListener
      const own = async (write: BoardWrite, signal: AbortSignal) => (write.session === (await session()) ? listener(write, signal) : undefined)
      return (served().beforePost as (...given: unknown[]) => unknown)(...(hasMatcher ? [args[0], own, args[2]] : [own, args[1]]))
    }) as Imports['board']['beforePost'],
  }
}

export function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

function bytesOf(base64: string): Uint8Array {
  const text = atob(base64)
  return Uint8Array.from(text, (character) => character.charCodeAt(0))
}
