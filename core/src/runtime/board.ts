import type { BoardClaim, Imports, InterfaceProvider } from '../mod.js'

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
  }
}
