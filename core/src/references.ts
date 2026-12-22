import { bound } from './runtime/bound.js'
import { firstLine, replyPreview } from './utils/text.js'

export type ReferenceKind = 'agent' | 'person' | 'thread' | 'channel' | 'project' | 'time'

export type Reference = { readonly kind: ReferenceKind; readonly id: string }

export type FoundReference = Reference & { readonly start: number; readonly end: number }

export type Opened = { readonly href: string } | { readonly isOpened: true }

const written = /@\[person(?:\+([^\]\s]+))?\]|(?<!\w)#(?:channel:(\w[\w-]*(?:\/\w[\w-]*)*)|project:(\w[\w-]*(?:\.\w[\w-]*)*\/\w[\w-]*(?:\.\w[\w-]*)*)|([0-9a-f]{8}(?:-[0-9a-z]+)+)|(th_[0-9a-z]{12}(?:-[0-9a-z]+)?)(?!\w)|time:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?Z)(?!\w))/g

const labelLength = 80

export function threadLabel(text: string): string {
  const untagged = references(text).reduceRight((left, { kind, start, end }) => (kind === 'agent' || kind === 'person' ? `${left.slice(0, start)}${left.slice(end)}` : left), text)
  const title = replyPreview(untagged).replace(/^[\s,:;]+/, '')
  return (title === '' ? firstLine(text) : title).slice(0, labelLength)
}

const isTime = (id: string): boolean => {
  const at = new Date(id)
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 16) === id.slice(0, 16)
}

export function references(text: string): FoundReference[] {
  return [...text.matchAll(written)].flatMap((match): FoundReference[] => {
    const [whole, agent, channel, project, thread, board, time] = match
    const start = match.index
    const end = start + whole.length
    if (agent !== undefined) return [{ kind: 'agent', id: agent, start, end }]
    if (channel !== undefined) return [{ kind: 'channel', id: channel, start, end }]
    if (project !== undefined) return [{ kind: 'project', id: project, start, end }]
    if (time !== undefined) return isTime(time) ? [{ kind: 'time', id: time, start, end }] : []
    const post = thread ?? board
    return [post === undefined ? { kind: 'person', id: 'person', start, end } : { kind: 'thread', id: post, start, end }]
  })
}

export const fallbackOf = (reference: Reference) => (reference.kind === 'agent' ? reference.id.slice(0, 8) : reference.id)

async function labelOf(reference: Reference): Promise<string> {
  if (reference.kind === 'agent') return (await bound().sessions.get(reference.id as never)).title
  if (reference.kind === 'thread') return threadLabel((await bound().board.thread(reference.id)).message.text)
  return reference.id
}

export function describe(found: readonly Reference[]): Promise<string[]> {
  return Promise.all(found.map(async (reference) => (await labelOf(reference).catch((error: unknown) => (error instanceof Error ? '' : Promise.reject(error)))) || fallbackOf(reference)))
}

export async function open(reference: Reference): Promise<Opened | undefined> {
  for (const provider of await bound().providers('cmod/Opener')) {
    if (!(await provider.kinds()).includes(reference.kind)) continue
    const opened = await provider.open(reference)
    if (opened !== null) return opened
  }
  return undefined
}
