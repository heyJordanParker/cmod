import { refuse } from './views.js'

export type Cron = { readonly text: string; readonly minutes: ReadonlySet<number>; readonly hours: ReadonlySet<number>; readonly days: ReadonlySet<number>; readonly months: ReadonlySet<number>; readonly weekdays: ReadonlySet<number>; readonly anyDay: boolean; readonly anyWeekday: boolean }

const fields = [
  { name: 'minute', low: 0, high: 59 },
  { name: 'hour', low: 0, high: 23 },
  { name: 'day of month', low: 1, high: 31 },
  { name: 'month', low: 1, high: 12 },
  { name: 'day of week', low: 0, high: 7 },
] as const

const macros: Readonly<Record<string, string>> = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' }

function valuesOf(part: string, field: (typeof fields)[number]): Set<number> {
  const out = new Set<number>()
  for (const item of part.split(',')) {
    const [range, stepText] = item.split('/')
    const step = stepText === undefined ? 1 : Number(stepText)
    if (!Number.isInteger(step) || step < 1) return refuse('invalid_request', 400, `cron: ${item} has no whole step in its ${field.name}`)
    const [lowText, highText] = (range ?? '').split('-')
    const low = range === '*' ? field.low : Number(lowText)
    const high = range === '*' ? field.high : highText === undefined ? (stepText === undefined ? low : field.high) : Number(highText)
    if (!Number.isInteger(low) || !Number.isInteger(high) || low < field.low || high > field.high || low > high) return refuse('invalid_request', 400, `cron: ${item} isn't a ${field.name} from ${field.low} to ${field.high}`)
    for (let value = low; value <= high; value += step) out.add(field.name === 'day of week' && value === 7 ? 0 : value)
  }
  return out
}

export function parseCron(text: string): Cron {
  const expanded = macros[text.trim()] ?? text.trim()
  const parts = expanded.split(/\s+/)
  if (parts.length !== 5) return refuse('invalid_request', 400, `cron: ${text} isn't a cron of five fields, such as "0 9 * * 1-5" for 9:00 on weekdays`)
  const [minutes, hours, days, months, weekdays] = parts.map((part, index) => valuesOf(part, fields[index] as (typeof fields)[number])) as [Set<number>, Set<number>, Set<number>, Set<number>, Set<number>]
  return { text, minutes, hours, days, months, weekdays, anyDay: parts[2] === '*', anyWeekday: parts[4] === '*' }
}

const dayMatches = (cron: Cron, date: Date) => {
  const onDay = cron.days.has(date.getDate())
  const onWeekday = cron.weekdays.has(date.getDay())
  if (cron.anyDay || cron.anyWeekday) return onDay && onWeekday
  return onDay || onWeekday
}

export function nextCron(cron: Cron, after: number, limit: number): number | null {
  const date = new Date(after)
  date.setSeconds(0, 0)
  date.setMinutes(date.getMinutes() + 1)
  while (date.getTime() <= limit) {
    if (!cron.months.has(date.getMonth() + 1)) {
      date.setMonth(date.getMonth() + 1, 1)
      date.setHours(0, 0, 0, 0)
    } else if (!dayMatches(cron, date)) {
      date.setDate(date.getDate() + 1)
      date.setHours(0, 0, 0, 0)
    } else if (!cron.hours.has(date.getHours())) {
      date.setHours(date.getHours() + 1, 0, 0, 0)
    } else if (!cron.minutes.has(date.getMinutes())) {
      date.setMinutes(date.getMinutes() + 1, 0, 0)
    } else return date.getTime()
  }
  return null
}
