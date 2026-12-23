import { postsIn } from './asks.js'
import { person } from './identity.js'
import type { Log, Message } from './record.js'
import type { ThreadStatus } from './status.js'

export type HeldMail = { readonly session: string; readonly state: string; readonly at: string }

// A session comes to rest when a turn ends with no mail waiting for it, and `restedAt` is the last time it did. `hasMail` says that mail waits for it now.
export type Turn = { readonly isOpen: boolean; readonly hasMail: boolean; readonly restedAt: number }

export type Lookups = {
  readonly mailsOf: (post: string) => readonly HeldMail[]
  readonly turnOf: (session: string) => Turn | undefined
  readonly actorOf: (session: string) => string
  readonly mentioned: (message: Message, known: readonly string[]) => ReadonlySet<string>
  readonly doneAt: (actor: string, thread: string) => string | undefined
  readonly canon: (actor: string) => string
}

const earliest = (left: string | undefined, right: string): string => (left === undefined || right < left ? right : left)

// A post of a person waits for each agent that was asked, has it, and has not answered it, as the queue and the thread say.
export function waitingOf(log: Log, root: Message, look: Lookups): ThreadStatus[] {
  const posts = postsIn(log, root).filter((post) => !post.deleted)
  const rows = new Map<string, string>()
  for (const [index, post] of posts.entries()) {
    if (post.by.actor !== person) continue
    const had = new Map<string, string>()
    for (const mail of look.mailsOf(post.id)) {
      const turn = look.turnOf(mail.session)
      if (turn === undefined) continue
      const isBusy = (turn.isOpen || turn.hasMail) && turn.restedAt <= Date.parse(mail.at)
      if (mail.state === 'held' || (mail.state === 'starting' && turn.isOpen) || (mail.state === 'taken' && isBusy)) {
        const actor = look.canon(look.actorOf(mail.session))
        had.set(actor, earliest(had.get(actor), mail.at))
      }
    }
    if (had.size === 0) continue
    const before = posts.slice(0, index)
    const known = [...new Set(posts.map((each) => each.by.actor))]
    const tagged = [...look.mentioned(post, known)].map(look.canon).filter((actor) => actor !== person && actor.startsWith('person+'))
    const asked = [...had].filter(([actor]) => (tagged.length > 0 ? tagged.includes(actor) : post === root || root.task?.for === actor || before.some((each) => look.canon(each.by.actor) === actor)))
    const answered = (actor: string, since: string) =>
      posts.some((each) => look.canon(each.by.actor) === actor && each.createdAt > since) || (root.reacts ?? []).some((react) => react.emoji !== 'eyes' && look.canon(react.by) === actor && react.at > since) || (look.doneAt(actor, root.id) ?? '') > since
    const ended = asked.map(([actor, since]) => answered(actor, since))
    const shown = tagged.length > 0 ? asked.filter((_, at) => !ended[at]) : ended.some(Boolean) ? [] : asked
    for (const [actor, since] of shown) rows.set(actor, earliest(rows.get(actor), since))
  }
  return [...rows].map(([actor, since]) => ({ actor, status: 'thinking' as const, since }))
}
