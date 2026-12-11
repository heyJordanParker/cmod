import type { BoardClaim, BoardWrite, BoardWriteListener, Imports, InterfaceProvider } from '../mod.js'

type Served = InterfaceProvider<'cmod/Board'>

export function createModBoard({ served, session }: { readonly served: () => Served; readonly session: () => Promise<string> }): Imports['board'] {
  const proof = ({ epoch, token }: BoardClaim) => ({ epoch, token })
  return {
    post: async (channel, input) => served().post(await session(), channel, input),
    reply: async (id, input) => served().reply(await session(), id, input),
    edit: async (id, text, options) => served().edit(await session(), id, text, options),
    label: async (id, change) => served().label(await session(), id, change),
    react: async (id, emoji, options) => served().react(await session(), id, emoji, options),
    schedule: async (target, input) => served().schedule(await session(), target, input),
    schedules: async (query) => served().schedules(await session(), query),
    cancelSchedule: async (id) => served().cancelSchedule(await session(), id),
    pauseSchedule: async (id) => served().pauseSchedule(await session(), id),
    resumeSchedule: async (id) => served().resumeSchedule(await session(), id),
    thread: async (id, range) => served().thread(await session(), id, range),
    threads: async (query) => served().threads(await session(), query),
    tasks: {
      create: async (target, input) => served().tasksCreate(await session(), target, input),
      list: async (query) => served().tasksList(await session(), query),
      claim: async (target, options) => served().tasksClaim(await session(), target, options),
      renew: async (claim, lease) => served().tasksRenew(await session(), claim.task.id, proof(claim), lease),
      complete: async (claim, result) => served().tasksComplete(await session(), claim.task.id, proof(claim), result),
      fail: async (claim, reason) => served().tasksFail(await session(), claim.task.id, proof(claim), reason),
      block: async (target, reason, options) => (typeof target === 'string' ? served().tasksBlock(await session(), target, reason, options) : served().tasksBlock(await session(), target.task.id, reason, { ...options, proof: proof(target) })),
      unblock: async (id) => served().tasksUnblock(await session(), id),
      cancel: async (id, reason) => served().tasksCancel(await session(), id, reason),
      assign: async (id, actor) => served().tasksAssign(await session(), id, actor),
    },
    inbox: {
      items: async (query) => served().inboxItems(await session(), query),
      mark: async (id, options) => served().inboxMark(await session(), id, options),
      snooze: async (id, until) => served().inboxSnooze(await session(), id, until),
      follow: async (target) => served().inboxFollow(await session(), target),
    },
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
