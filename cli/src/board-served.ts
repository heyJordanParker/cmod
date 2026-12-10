import type { Board } from '@vercel/board'
import type { Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'

export const profileOf = (session: string) => `session-${session}`

const isBoardError = (error: unknown): error is Error & { readonly status: number; readonly code: string; readonly hint?: string } => error instanceof Error && error.name === 'BoardError' && typeof (error as { status?: unknown }).status === 'number'

const failed = (error: unknown): never => {
  if (isBoardError(error)) throw new RpcError(error.status >= 500 ? rpcCodes.internal : rpcCodes.invalidParams, error.message, { code: error.code, status: error.status, ...(error.hint === undefined ? {} : { hint: error.hint }) })
  throw error
}

type Proof = { readonly epoch: number; readonly token: string }

type Claimed = Awaited<ReturnType<Board['tasks']['claim']>>

const claimOf = (claimed: Claimed | null) => (claimed === null ? null : { task: claimed.task, epoch: claimed.epoch, token: claimed.token, until: claimed.until })


export function serveBoard(current: () => Promise<Board>): Implementation {
  const guarded =
    <Args extends unknown[], Result>(run: (acting: Board, ...args: Args) => Promise<Result>) =>
    async (as: string | null, ...args: Args): Promise<Result> =>
      run((await current()).as(as === null ? null : profileOf(as)), ...args).catch(failed)
  return {
    post: guarded((acting: Board, channel: string, input: Parameters<Board['post']>[1]) => acting.post(channel, input)),
    reply: guarded((acting: Board, id: string, input: Parameters<Board['reply']>[1]) => acting.reply(id, input)),
    edit: guarded((acting: Board, id: string, text: string, options?: { revision?: number }) => acting.edit(id, text, options)),
    label: guarded((acting: Board, id: string, change: Parameters<Board['label']>[1]) => acting.label(id, change)),
    react: guarded((acting: Board, id: string, emoji: string, options?: { remove?: boolean }) => acting.react(id, emoji, options)),
    schedule: guarded((acting: Board, target: Parameters<Board['schedule']>[0], input: Parameters<Board['schedule']>[1]) => acting.schedule(target, input)),
    thread: guarded((acting: Board, id: string, range?: Parameters<Board['thread']>[1]) => acting.thread(id, range)),
    threads: guarded((acting: Board, query?: Parameters<Board['threads']>[0]) => acting.threads(query)),
    tasksCreate: guarded(async (acting: Board, target: string | { re: string }, input?: object) => {
      const created = await (acting.tasks.create as (target: string | { re: string }, input?: object) => ReturnType<Board['tasks']['create']>)(target, input)
      return { task: created.task, ...(created.claim === undefined ? {} : { claim: claimOf(created.claim) }), ...(created.mentions === undefined ? {} : { mentions: created.mentions }) }
    }),
    tasksList: guarded((acting: Board, query?: Parameters<Board['tasks']['list']>[0]) => acting.tasks.list(query)),
    tasksClaim: guarded(async (acting: Board, target: string | Record<string, unknown>, options?: { lease?: number; token?: string }) => {
      const claim = acting.tasks.claim as (target: unknown, options?: unknown) => Promise<Claimed | null>
      return claimOf(await claim(typeof target === 'string' ? target : { ...target, wait: 0 }, options))
    }),
    tasksRenew: guarded(async (acting: Board, id: string, proof: Proof, lease?: number) => claimOf(await acting.tasks.held(id, proof).renew(lease))),
    tasksComplete: guarded((acting: Board, id: string, proof: Proof, result?: string) => acting.tasks.held(id, proof).complete(result)),
    tasksFail: guarded((acting: Board, id: string, proof: Proof, reason: string) => acting.tasks.held(id, proof).fail(reason)),
    tasksBlock: guarded((acting: Board, id: string, reason: string, options?: { kind?: string; proof?: Proof }) => (options?.proof === undefined ? acting.tasks.block(id, reason, options) : acting.tasks.held(id, options.proof).block(reason, options))),
    tasksUnblock: guarded((acting: Board, id: string) => acting.tasks.unblock(id)),
    tasksCancel: guarded((acting: Board, id: string, reason: string) => acting.tasks.cancel(id, reason)),
    tasksAssign: guarded((acting: Board, id: string, actor: string | null) => acting.tasks.assign(id, actor)),
    poll: guarded((acting: Board, query?: Parameters<Board['poll']>[0]) => acting.poll({ ...query, wait: 0 })),
    inboxItems: guarded((acting: Board, query?: Parameters<Board['inbox']['items']>[0]) => acting.inbox.items(query)),
    inboxMark: guarded((acting: Board, id: string, options?: { unread?: boolean }) => acting.inbox.mark(id, options)),
    inboxSnooze: guarded((acting: Board, id: string, until: string | null) => acting.inbox.snooze(id, until)),
    inboxFollow: guarded((acting: Board, target: Parameters<Board['inbox']['follow']>[0]) => acting.inbox.follow(target)),
    request: guarded(async (acting: Board, path: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => {
      const response = await acting.request(path, { ...(init.method === undefined ? {} : { method: init.method }), ...(init.headers === undefined ? {} : { headers: init.headers }), ...(init.body === undefined ? {} : { body: Buffer.from(init.body, 'base64') }) })
      return { status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()).toString('base64') }
    }),
  }
}
