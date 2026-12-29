import { bound } from './runtime/bound.js'
import { firstLine, replyPreview } from './utils/text.js'

export type ReferenceKind = 'agent' | 'person' | 'thread' | 'channel' | 'project' | 'time' | 'artifact'

export type Reference = { readonly kind: ReferenceKind; readonly id: string }

export type FoundReference = Reference & { readonly start: number; readonly end: number }

export type Opened = { readonly href: string } | { readonly isOpened: true }

const written = /@\[person(?:\+([^\]\s]+))?\]|(?<![\w@])[#@](?:channel:(\w[\w-]*(?:\/\w[\w-]*)*)|project:(\w[\w-]*(?:\.\w[\w-]*)*\/\w[\w-]*(?:\.\w[\w-]*)*)|([0-9a-f]{8}(?:-[0-9a-z]+)+)|(th_[0-9a-z]{12}(?:-[0-9a-z]+)?)(?!\w)|time:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?Z)(?!\w))/g

const labelLength = 80

const joiner = /^\s*(?:&|and\b)\s*/

const isOpening = (before: string) => /^(?:[\s,:;&]|and\b)*$/.test(before)

/** A text without the agents and people it is sent to, and without the `&` or `and` that joined a tag to the next tag or to the words after an opening tag. */
const untagged = (text: string): string => {
  const tags = references(text).filter(({ kind }) => kind === 'agent' || kind === 'person')
  let kept = ''
  let at = 0
  for (const { start, end } of tags) {
    kept += text.slice(at, start)
    const joined = joiner.exec(text.slice(end))?.[0]
    const isJoining = joined !== undefined && (isOpening(kept) || text.slice(end + joined.length).startsWith('@['))
    at = isJoining ? end + joined.length : end
  }
  return kept + text.slice(at)
}

const pastedBlock = '<pasted_content(?:\\s[^>]*)?>[\\s\\S]*?(?:</pasted_content>|$)'
const pastedBlocks = new RegExp(pastedBlock, 'g')
const firstPasted = new RegExp(pastedBlock)

/** The first line of the words a sender typed beside a paste, and of the paste itself when nothing else is left. */
export function titleOf(text: string): string {
  const title = replyPreview(untagged(text.replace(pastedBlocks, ''))).replace(/^[\s,:;]+/, '')
  if (title !== '') return title
  const inside = firstPasted.exec(text)?.[0].replace(/^<pasted_content(?:\s[^>]*)?>|<\/pasted_content>$/g, '')
  return firstLine(inside ?? text)
}

export const cutTitle = (title: string): string => title.slice(0, labelLength)

export const threadLabel = (text: string): string => cutTitle(titleOf(text))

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
  if (reference.kind === 'artifact') return (await bound().artifacts.list()).find(({ id }) => id === reference.id)?.title ?? ''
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

export type TimeLabelOptions = { readonly now?: Date; readonly format?: 'relative' | 'clock' }

const monthLength = 30 * 86_400_000

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const weekdayNames = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']

const twoDigits = (value: number) => String(value).padStart(2, '0')

const zonePartsOf = (time: Date) => {
  const [year, month, day] = [time.getFullYear(), time.getMonth(), time.getDate()]
  const dayNumber = Date.UTC(year, month, day) / 86_400_000
  return { year, day, month: monthNames[month] ?? '', weekday: weekdayNames[dayNumber % 7] ?? '', clock: `${twoDigits(time.getHours())}:${twoDigits(time.getMinutes())}`, dayNumber }
}

export function timeLabel(at: string, options: TimeLabelOptions = {}): string {
  const time = new Date(at)
  if (Number.isNaN(time.getTime())) return at
  const now = options.now ?? new Date()
  const apart = time.getTime() - now.getTime()
  const [there, here] = [zonePartsOf(time), zonePartsOf(now)]
  const date = `${there.day} ${there.month}${there.year === here.year ? '' : ` ${there.year}`}`
  const isFar = Math.abs(apart) >= monthLength
  if (options.format === 'clock') {
    const days = there.dayNumber - here.dayNumber
    if (days === 0) return there.clock
    if (days === -1) return `yesterday ${there.clock}`
    if (days === 1) return `tomorrow ${there.clock}`
    return isFar ? `${date} ${there.clock}` : `${there.weekday} ${there.day} ${there.month} ${there.clock}`
  }
  if (isFar) return date
  const seconds = Math.abs(apart) / 1000
  if (seconds < 60) return 'now'
  const [count, unit] = seconds < 3600 ? [Math.floor(seconds / 60), 'm'] : seconds < 86_400 ? [Math.floor(seconds / 3600), 'h'] : [Math.floor(seconds / 86_400), 'd']
  return apart < 0 ? `${count}${unit} ago` : `in ${count}${unit}`
}
