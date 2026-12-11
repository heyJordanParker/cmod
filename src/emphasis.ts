import type { Mod } from '../node_modules/@cmodjs/core/mod.js'
import { Paragraph, Table } from '../node_modules/@cmodjs/core/ui/markdown.js'
import { Progress } from '../node_modules/@cmodjs/core/ui/components.js'
import { Box, drawnIn, Link, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { fromMarkdown, gfm, gfmFromMarkdown } from '../node_modules/@cmodjs/core/vendor-markdown.js'
import { iconNamed } from './icons.js'

export type Node = { readonly type: string; readonly value?: string; readonly url?: string; readonly ordered?: boolean | null; readonly start?: number | null; readonly checked?: boolean | null; readonly align?: readonly (string | null)[]; readonly children?: readonly Node[]; readonly position?: { readonly start: { readonly offset?: number; readonly column: number }; readonly end: { readonly offset?: number } } }

export type Look = { readonly bold?: true; readonly italic?: true; readonly underline?: true; readonly strikethrough?: true; readonly dimColor?: true; readonly color?: string; readonly backgroundColor?: string }

export type Segment = { readonly text: string; readonly look: Look; readonly element?: JSX.Element }

type Tag = 'ins' | 'del' | 'small'

type Inside = { readonly isBare?: true; readonly isPlain?: true }

const tagged = /<(mark|kbd|ins|del|small|progress|icon)\b[^>]*>/i

const iconTag = /^<icon\b([^>]*?)\/?>$/i

const iconClose = /^<\/icon\s*>$/i

const iconName = /\bname\s*=\s*["']([^"']*)["']/i

export function cellsOf(text: string): number {
  return [...text].length
}

const skillMention = /(?<=^|[\s(])\/([\w:-]*\w)(?=$|[\s.,;:!?)\]}'"])/g

let commandNames: ReadonlySet<string> = new Set()

export function setCommands(names: readonly string[]): void {
  commandNames = new Set(names.map((name) => name.replace(/^\//, '')))
}

const progressTag = /^<progress\b([^>]*?)\/?>$/i

const progressClose = /^<\/progress\s*>$/i

export const progressCells = 24

const progressTones = { success: 'success', warning: 'warning', danger: 'critical', info: 'info' } as const

const openTag = /^<(mark|kbd|ins|del|small)\b([^>]*)>$/i

const closeTag = /^<\/(mark|kbd|ins|del|small)\s*>$/i

const toneColors = { success: 'success', warning: 'warning', danger: 'error', info: 'suggestion' } as const

type Tone = keyof typeof toneColors

const toneWords: Readonly<Record<Tone, readonly string[]>> = {
  danger: ['failed', 'failing', 'fail', 'error', 'blocked', 'broken', 'unsafe', 'rejected', 'down', 'costs money', 'destructive', 'irreversible'],
  warning: ['needs you', 'decision', 'unverified', 'partial', 'skipped', 'in progress', 'pending', 'waiting', 'at risk', 'review', 'todo', 'stale', 'draft'],
  success: ['done', 'passed', 'pass', 'fixed', 'verified', 'observed', 'shipped', 'live', 'ready', 'merged', 'approved', 'safe', 'healthy', 'complete', 'completed', 'ok'],
  info: [],
}

const nbsp = ' '

const wordIcons: Readonly<Record<string, string>> = {
  failed: 'x', failing: 'x', fail: 'x', error: 'x', rejected: 'x', blocked: 'ban', broken: 'chain-broken', unsafe: 'shield', down: 'arrow-down', 'costs money': 'dollar', destructive: 'trash', irreversible: 'lock',
  'needs you': 'user', decision: 'branch', unverified: 'question', partial: 'adjust', skipped: 'forward', 'in progress': 'spinner', pending: 'clock', waiting: 'clock', 'at risk': 'warning', review: 'eye', todo: 'tasks', stale: 'history', draft: 'pencil-square-o',
  done: 'check', passed: 'check', pass: 'check', fixed: 'wrench', verified: 'check', observed: 'eye', shipped: 'rocket', live: 'rocket', ready: 'check', merged: 'branch', approved: 'thumbs-up', safe: 'shield', healthy: 'heart', complete: 'check', completed: 'check', ok: 'check',
  inferred: 'lightbulb',
}

const knownWords = Object.keys(wordIcons).sort((a, b) => b.length - a.length)

export const codeChip: Look = { color: 'permission', backgroundColor: 'userMessageBackground' }

function wordIconOf(label: string): string | undefined {
  const word = label.replace(/\s+/g, ' ').trim().toLowerCase()
  const known = knownWords.find((each) => word === each || (word.startsWith(each) && /[ :]/.test(word.charAt(each.length))))
  return known === undefined ? undefined : iconNamed(wordIcons[known])
}

export function toneOf(label: string, attributes = ''): Tone {
  const named = /\bclass\s*=\s*["']?(success|warning|danger|info)\b/i.exec(attributes)?.[1]?.toLowerCase()
  if (named !== undefined) return named as Tone
  const word = label.replace(/\s+/g, ' ').trim().toLowerCase()
  for (const tone of ['danger', 'warning', 'success'] as const) if (toneWords[tone].some((known) => word === known || (word.startsWith(known) && /[ :]/.test(word.charAt(known.length))))) return tone
  return 'info'
}

function looksOf(tag: Tag): Look {
  if (tag === 'ins') return { color: 'success' }
  if (tag === 'del') return { color: 'error', strikethrough: true }
  return { dimColor: true }
}

export function plainOf(node: Node): string {
  if (node.type === 'html') return ''
  if (node.value !== undefined) return node.value
  return (node.children ?? []).map(plainOf).join('')
}

function numberOf(attributes: string, name: string): number | undefined {
  const found = new RegExp(`\\b${name}\\s*=\\s*["']?([\\d.]+)`, 'i').exec(attributes)?.[1]
  return found === undefined ? undefined : Number(found)
}

function progressOf(attributes: string): JSX.Element {
  const value = numberOf(attributes, 'value') ?? 0
  const max = numberOf(attributes, 'max') ?? 1
  const named = /\bclass\s*=\s*["']?(success|warning|danger|info)\b/i.exec(attributes)?.[1]?.toLowerCase() as keyof typeof progressTones | undefined
  const percent = max > 0 ? Math.min(Math.max((value / max) * 100, 0), 100) : 0
  return Progress({ value: percent, width: progressCells, ...(named === undefined ? {} : { tone: progressTones[named] }) })
}

const chip = (text: string) => `${nbsp}${text.trim().replaceAll(' ', nbsp)}${nbsp}`

function unbroken(segments: readonly Segment[]): Segment[] {
  return segments.map((segment, index) => {
    if (segment.element !== undefined || segment.look.backgroundColor !== undefined) return segment
    const trimmed = index === 0 ? segment.text.trimStart() : segment.text
    return { ...segment, text: (index === segments.length - 1 ? trimmed.trimEnd() : trimmed).replaceAll(' ', nbsp) }
  })
}

function framed(nodes: readonly Node[], look: Look, frame: Look): Segment[] {
  return unbroken(segmentsOf(nodes, look, { isBare: true })).map((segment) => (segment.look.backgroundColor === undefined ? { ...segment, look: { ...segment.look, ...frame } } : segment))
}

function badgeOf(inside: readonly Node[], attributes: string, look: Look): Segment[] {
  const label = inside.map(plainOf).join('')
  const color = toneColors[toneOf(label, attributes)]
  const frame: Look = { bold: true, color: 'inverseText', backgroundColor: color }
  const first = inside[0]
  const hasOwnIcon = first?.type === 'html' && iconTag.test(first.value ?? '')
  const wordIcon = drawnIn().hasNerdFont && !hasOwnIcon ? wordIconOf(label) : undefined
  const body = [...(wordIcon === undefined ? [] : [{ text: `${wordIcon}${nbsp}`, look: frame }]), ...framed(inside, look, frame)]
  if (drawnIn().hasNerdFont) return [{ text: '', look: { color } }, ...body, { text: '', look: { color } }]
  return [{ text: nbsp, look: frame }, ...body, { text: nbsp, look: frame }]
}

function keyOf(inside: readonly Node[], look: Look): Segment[] {
  const frame: Look = { bold: true, backgroundColor: 'subtle' }
  return [{ text: nbsp, look: { ...look, ...frame } }, ...framed(inside, look, frame), { text: nbsp, look: { ...look, ...frame } }]
}

function mentionsOf(text: string, look: Look): Segment[] {
  const segments: Segment[] = []
  let from = 0
  for (const mention of text.matchAll(skillMention)) {
    if (!commandNames.has(mention[1] ?? '')) continue
    if (mention.index > from) segments.push({ text: text.slice(from, mention.index), look })
    segments.push({ text: mention[0], look: { ...look, color: 'permission' } })
    from = mention.index + mention[0].length
  }
  return from === 0 ? [{ text, look }] : [...segments, ...(from < text.length ? [{ text: text.slice(from), look }] : [])]
}

export function mentionsSkill(node: Node): boolean {
  if (node.type === 'text') return [...(node.value ?? '').matchAll(skillMention)].some((mention) => commandNames.has(mention[1] ?? ''))
  if (node.type === 'link' || node.type === 'inlineCode' || node.type === 'code') return false
  return (node.children ?? []).some(mentionsSkill)
}

export function segmentsOf(nodes: readonly Node[], look: Look = {}, inner: Inside = {}): Segment[] {
  const segments: Segment[] = []
  for (let at = 0; at < nodes.length; at += 1) {
    const node = nodes[at] as Node
    const progress = node.type === 'html' ? progressTag.exec(node.value ?? '') : null
    if (progress !== null) {
      segments.push({ text: ' '.repeat(progressCells), look, element: progressOf(progress[1] ?? '') })
      const close = nodes.findIndex((each, index) => index > at && each.type === 'html' && progressClose.test(each.value ?? ''))
      if (close !== -1 && nodes.slice(at + 1, close).every((each) => plainOf(each).trim() === '')) at = close
      continue
    }
    const open = node.type === 'html' ? openTag.exec(node.value ?? '') : null
    if (open !== null) {
      const tag = (open[1] ?? '').toLowerCase() as Tag | 'mark' | 'kbd'
      const end = nodes.findIndex((each, index) => index > at && each.type === 'html' && closeTag.exec(each.value ?? '')?.[1]?.toLowerCase() === tag)
      if (end !== -1) {
        const inside = nodes.slice(at + 1, end)
        if (tag === 'mark') segments.push(...badgeOf(inside, open[2] ?? '', look))
        else if (tag === 'kbd') segments.push(...keyOf(inside, look))
        else segments.push(...segmentsOf(inside, { ...look, ...looksOf(tag) }, inner))
        at = end
        continue
      }
    }
    const icon = node.type === 'html' ? iconTag.exec(node.value ?? '') : null
    const glyph = icon === null ? undefined : iconNamed(iconName.exec(icon[1] ?? '')?.[1])
    if (glyph !== undefined) {
      segments.push({ text: glyph, look })
      if (nodes[at + 1]?.type === 'html' && iconClose.test(nodes[at + 1]?.value ?? '')) at += 1
    } else if (node.type === 'text' && inner.isPlain !== true) segments.push(...mentionsOf(node.value ?? '', look))
    else if (node.type === 'text' || node.type === 'html') segments.push({ text: node.value ?? '', look })
    else if (node.type === 'break') segments.push({ text: '\n', look })
    else if (node.type === 'inlineCode') segments.push({ text: chip(node.value ?? ''), look: { ...look, ...codeChip } })
    else if (node.type === 'strong') segments.push(...segmentsOf(node.children ?? [], { ...look, bold: true }, inner))
    else if (node.type === 'emphasis') segments.push(...segmentsOf(node.children ?? [], { ...look, italic: true }, inner))
    else if (node.type === 'delete') segments.push(...segmentsOf(node.children ?? [], { ...look, strikethrough: true }, inner))
    else if (node.type === 'link' && inner.isBare === true) segments.push(...segmentsOf(node.children ?? [], look, inner))
    else if (node.type === 'link') segments.push({ text: (node.children ?? []).map(plainOf).join(''), look, element: Link({ href: node.url ?? '', children: runsOf(segmentsOf(node.children ?? [], { ...look, color: 'suggestion' }, { isPlain: true })) }) })
    else segments.push(...segmentsOf(node.children ?? [], look, inner))
  }
  return segments
}

export function runsOf(segments: readonly Segment[]): JSX.Element[] {
  return segments.map(({ text, look, element }) => element ?? Text({ ...look, children: text }))
}

export function parsed(source: string): readonly Node[] {
  return (fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }) as unknown as Node).children ?? []
}

export function hasTag(source: string): boolean {
  return source.split(/(`+[^`]*?`+)/).some((part, index) => index % 2 === 0 && tagged.test(part))
}

export function asMarkdown(source: string): string {
  const spans: string[] = []
  return source
    .replace(/`+[^`]*?`+/g, (span) => `\uE000${spans.push(span) - 1}\uE000`)
    .replace(/<mark\b[^>]*>([\s\S]*?)<\/mark\s*>/gi, '**$1**')
    .replace(/<kbd\b[^>]*>([\s\S]*?)<\/kbd\s*>/gi, '`$1`')
    .replace(/<del\b[^>]*>([\s\S]*?)<\/del\s*>/gi, '~~$1~~')
    .replace(/<(ins|small)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, '$2')
    .replace(/<progress\b([^>]*?)\/?>(?:\s*<\/progress\s*>)?/gi, (_tag, attributes: string) => `${numberOf(attributes, 'value') ?? 0}/${numberOf(attributes, 'max') ?? 1}`)
    .replace(/<icon\b([^>]*?)\/?>(?:\s*<\/icon\s*>)?/gi, (tag, attributes: string) => iconNamed(iconName.exec(attributes)?.[1]) ?? tag)
    .replace(/\uE000(\d+)\uE000/g, (_placeholder, index: string) => spans[Number(index)] ?? '')
}

export function paragraphOf(node: Node, look: Look = {}): JSX.Element {
  return Text({ wrap: 'wrap', children: runsOf(segmentsOf(node.children ?? [], look)) })
}

const holds = (node: Node, type: string): boolean => node.type === type || (node.children ?? []).some((child) => holds(child, type))

const cellsIn = (text: readonly Segment[]): number => text.reduce((sum, { text: each, element }) => sum + (element === undefined ? cellsOf(each) : progressCells), 0)

function tableOf(table: Node, columns: number): JSX.Element | undefined {
  const rows = (table.children ?? []).map((row) => (row.children ?? []).map((cell) => segmentsOf(cell.children ?? [])))
  const count = Math.max(...rows.map((row) => row.length))
  const widths = Array.from({ length: count }, (_, column) => Math.max(...rows.map((row) => cellsIn(row[column] ?? []))))
  if (1 + widths.reduce((sum, width) => sum + width + 3, 0) > columns) return undefined
  const border = (left: string, middle: string, right: string) => Text({ children: `${left}${widths.map((width) => '\u2500'.repeat(width + 2)).join(middle)}${right}` })
  const line = (row: readonly (readonly Segment[])[], isHeader: boolean) =>
    Text({
      children: [
        '\u2502',
        ...widths.flatMap((width, column) => {
          const cell = row[column] ?? []
          const spare = width - cellsIn(cell)
          const align = table.align?.[column]
          const before = isHeader || align === 'center' ? Math.floor(spare / 2) : align === 'right' ? spare : 0
          return [' '.repeat(before + 1), ...runsOf(cell), `${' '.repeat(spare - before)} \u2502`]
        }),
      ],
    })
  const [header = [], ...body] = rows
  return Box({ flexDirection: 'column', children: [border('\u250C', '\u252C', '\u2510'), line(header, true), ...body.flatMap((row) => [border('\u251C', '\u253C', '\u2524'), line(row, false)]), border('\u2514', '\u2534', '\u2518')] })
}

export function emphasis<State extends object>(mod: Mod<State>): void {
  mod.styles.add({
    kind: Paragraph,
    render: (_current, { source, Default }) => {
      const [paragraph] = parsed(source)
      if (paragraph === undefined) return Default({})
      return hasTag(source) || holds(paragraph, 'inlineCode') || mentionsSkill(paragraph) ? paragraphOf(paragraph) : Default({})
    },
  })
  mod.styles.add({
    kind: Table,
    render: (_current, { source, columns, Default }) => {
      const [table] = parsed(source)
      if (table === undefined || !(hasTag(source) || mentionsSkill(table))) return Default({})
      return tableOf(table, columns) ?? Default({ source: asMarkdown(source) })
    },
  })
}
