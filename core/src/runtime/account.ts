import type { ActingAccount } from '../mod.js'
import { isObject } from '../records.js'

const ofSession = 'person+'

export const cmodAccount: ActingAccount = { account: 'app+cmod' }

export const sessionAccount = (session: string): ActingAccount => ({ account: `${ofSession}${session}` })

export function sessionOfCaller(as: unknown): unknown {
  if (!isObject(as)) return as
  const { account, session } = as
  return typeof account === 'string' && account.startsWith(ofSession) ? account.slice(ofSession.length) : (session ?? as)
}
