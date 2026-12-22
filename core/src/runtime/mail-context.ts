import { boardThreadsOf } from '../records.js'
import { references } from '../references.js'
import type { Mail, MailContext } from '../session/session.js'

const threadOf = (id: string): string => /^th_[0-9a-z]{12}/.exec(id)?.[0] ?? id

export const taskContext = (task: string): MailContext => ({ tasks: [threadOf(task)] })

export function contextOf(text: string): MailContext {
  const named = boardThreadsOf(text) ?? references(text).flatMap(({ kind, id }) => (kind === 'thread' ? [id] : []))
  return { tasks: [...new Set(named.map(threadOf))] }
}

export const withContext = <Draft extends Pick<Mail, 'text'> & { readonly context?: MailContext }>(mail: Draft): Draft & { readonly context: MailContext } => ({ ...mail, context: mail.context ?? contextOf(mail.text) })
