import { board, type Board } from '@vercel/board'
import { local, type LocalBackend } from '@vercel/board/backend-local'
import { join } from 'node:path'
import { profileOf } from './board-served.js'

export type BoardHost = { readonly url: string; readonly token: string }

export type OpenedBoard = { readonly handle: Board; readonly host: BoardHost | undefined; close(): Promise<void> }


export function openBoard({ store, host, wake, report }: { readonly store: string; readonly host: BoardHost | undefined; readonly wake: (session: string, text: string) => Promise<unknown>; readonly report: (error: unknown) => void }): OpenedBoard {
  if (host !== undefined) {
    const saved = { url: process.env['BOARD_URL'], token: process.env['BOARD_TOKEN'] }
    process.env['BOARD_URL'] = host.url
    process.env['BOARD_TOKEN'] = host.token
    try {
      return { handle: board(), host, close: async () => undefined }

    } finally {
      for (const [name, value] of [['BOARD_URL', saved.url], ['BOARD_TOKEN', saved.token]] as const) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
    }
  }
  const backend: LocalBackend = local({ dir: join(store, 'board') })
  const handle = board({
    backend,
    watch: {
      wake: {
        tail: '--label wake',
        run: async ({ event, board: watching }) => {
          if (event.type !== 'message.posted' || event.message === undefined) return
          const { message: root } = await watching.thread(event.message.re ?? event.message.id)
          const session = root.labels['wake']
          if (session === undefined || event.message.by.profile === profileOf(session)) return
          await wake(session, `<board-event>${JSON.stringify(event)}</board-event>`).catch(report)
        },
      },
    },
  })
  return { handle, host: undefined, close: () => backend.close() }
}
