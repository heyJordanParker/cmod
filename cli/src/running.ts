import { sessionOfNative, type SessionId } from '@cmodjs/core/src/ids.js'
import type { HarnessRunning } from '@cmodjs/core/src/session/session.js'

export type Running = HarnessRunning & { readonly session: SessionId }

export function runningOf(listed: readonly HarnessRunning[]): Running[] {
  return listed.map((each) => ({ ...each, session: sessionOfNative(each.native) }))
}

export function isIn(running: Pick<Running, 'cwd'>, project: string): boolean {
  return running.cwd === project || running.cwd.startsWith(`${project}/`)
}
