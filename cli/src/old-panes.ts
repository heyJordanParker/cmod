import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { storeFolder } from '@cmodjs/core/src/records.js'
import { cmodArgv } from './process.js'

const answerMs = 3000

const oldPaneSocket = (session: string): string => join(storeFolder(process.env), 'supervisors', `${session}.sock`)

export const hasOldPane = (session: string): boolean => existsSync(oldPaneSocket(session))

// A pane a cmod before 33.12 opened waits in `cmod sessions run` for the program to run. It gets attach, so it keeps its place in Herdr.
export async function attachOldPane(session: string, cwd: string): Promise<void> {
  if (!hasOldPane(session)) return
  const done = Promise.withResolvers<void>()
  const timer = setTimeout(() => done.resolve(), answerMs)
  let left = Buffer.from(`${JSON.stringify({ argv: [...cmodArgv(), 'sessions', 'attach', session], cwd, env: {} })}\n`)
  const write = (to: { write: (data: Uint8Array) => number }) => void (left = left.subarray(Math.max(0, to.write(left))))
  const handlers = { open: write, drain: write, data: () => done.resolve(), close: () => done.resolve(), error: () => done.resolve() }
  const socket = await Bun.connect({ unix: oldPaneSocket(session), socket: handlers }).catch((error: unknown) => {
    if (error instanceof Error && ['ENOENT', 'ECONNREFUSED'].includes((error as { code?: string }).code ?? '')) return undefined
    throw error
  })
  if (socket !== undefined) await done.promise
  clearTimeout(timer)
  socket?.end()
}
