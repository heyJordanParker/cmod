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

export type TimeLabelOptions = { readonly now?: Date; readonly format?: 'relative' | 'clock' }

const monthLength = 30 * 86_400_000

const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const weekdayNames = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']

const zonePartsOf = (time: Date) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).formatToParts(time).map((part) => [part.type, part.value]))
  const [year, month, day] = [Number(parts['year']), Number(parts['month']), Number(parts['day'])]
  const dayNumber = Date.UTC(year, month - 1, day) / 86_400_000
  return { year, day, month: monthNames[month - 1] ?? '', weekday: weekdayNames[dayNumber % 7] ?? '', clock: `${parts['hour']}:${parts['minute']}`, dayNumber }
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
