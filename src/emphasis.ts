import type { Mod } from '../node_modules/@cmodjs/core/mod.js'
import { Paragraph, Table } from '../node_modules/@cmodjs/core/ui/markdown.js'
import { Progress } from '../node_modules/@cmodjs/core/ui/components.js'
import { Link, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { fromMarkdown, gfm, gfmFromMarkdown } from '../node_modules/@cmodjs/core/vendor-markdown.js'

export type Node = { readonly type: string; readonly value?: string; readonly url?: string; readonly ordered?: boolean | null; readonly start?: number | null; readonly checked?: boolean | null; readonly children?: readonly Node[]; readonly position?: { readonly start: { readonly offset?: number; readonly column: number }; readonly end: { readonly offset?: number } } }

export type Look = { readonly bold?: true; readonly italic?: true; readonly underline?: true; readonly strikethrough?: true; readonly dimColor?: true; readonly color?: string; readonly backgroundColor?: string }

export type Segment = { readonly text: string; readonly look: Look; readonly element?: JSX.Element }

type Tag = 'mark' | 'kbd' | 'ins' | 'del' | 'small'

const tagged = /<(mark|kbd|ins|del|small|progress)\b[^>]*>/i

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

export const codeChip: Look = { color: 'permission', backgroundColor: 'userMessageBackground' }

export function toneOf(label: string, attributes = ''): Tone {
  const named = /\bclass\s*=\s*["']?(success|warning|danger|info)\b/i.exec(attributes)?.[1]?.toLowerCase()
  if (named !== undefined) return named as Tone
  const word = label.replace(/\s+/g, ' ').trim().toLowerCase()
  for (const tone of ['danger', 'warning', 'success'] as const) if (toneWords[tone].some((known) => word === known || (word.startsWith(known) && /[ :]/.test(word.charAt(known.length))))) return tone
  return 'info'
}

function looksOf(tag: Tag, label: string, attributes: string): Look {
  if (tag === 'mark') return { bold: true, color: 'inverseText', backgroundColor: toneColors[toneOf(label, attributes)] }
  if (tag === 'kbd') return { bold: true, backgroundColor: 'subtle' }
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

export function segmentsOf(nodes: readonly Node[], look: Look = {}): Segment[] {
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
      const tag = (open[1] ?? '').toLowerCase() as Tag
      const end = nodes.findIndex((each, index) => index > at && each.type === 'html' && closeTag.exec(each.value ?? '')?.[1]?.toLowerCase() === tag)
      if (end !== -1) {
        const inside = nodes.slice(at + 1, end)
        const tagLook = { ...look, ...looksOf(tag, inside.map(plainOf).join(''), open[2] ?? '') }
        if (tag === 'mark' || tag === 'kbd') segments.push({ text: chip(inside.map(plainOf).join('')), look: tagLook })
        else segments.push(...segmentsOf(inside, tagLook))
        at = end
        continue
      }
    }
    if (node.type === 'text' || node.type === 'html') segments.push({ text: node.value ?? '', look })
    else if (node.type === 'break') segments.push({ text: '\n', look })
    else if (node.type === 'inlineCode') segments.push({ text: chip(node.value ?? ''), look: { ...look, ...codeChip } })
    else if (node.type === 'strong') segments.push(...segmentsOf(node.children ?? [], { ...look, bold: true }))
    else if (node.type === 'emphasis') segments.push(...segmentsOf(node.children ?? [], { ...look, italic: true }))
    else if (node.type === 'delete') segments.push(...segmentsOf(node.children ?? [], { ...look, strikethrough: true }))
    else if (node.type === 'link') segments.push({ text: (node.children ?? []).map(plainOf).join(''), look, element: Link({ href: node.url ?? '', children: runsOf(segmentsOf(node.children ?? [], { ...look, color: 'suggestion' })) }) })
    else segments.push(...segmentsOf(node.children ?? [], look))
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
    .replace(/\uE000(\d+)\uE000/g, (_placeholder, index: string) => spans[Number(index)] ?? '')
}

export function paragraphOf(node: Node, look: Look = {}): JSX.Element {
  return Text({ wrap: 'wrap', children: runsOf(segmentsOf(node.children ?? [], look)) })
}

const holds = (node: Node, type: string): boolean => node.type === type || (node.children ?? []).some((child) => holds(child, type))

export function emphasis<State extends object>(mod: Mod<State>): void {
  mod.styles.add({
    kind: Paragraph,
    render: (_current, { source, Default }) => {
      const [paragraph] = parsed(source)
      if (paragraph === undefined) return Default({})
      return hasTag(source) || holds(paragraph, 'inlineCode') ? paragraphOf(paragraph) : Default({})
    },
  })
  mod.styles.add({ kind: Table, render: (_current, { source, Default }) => Default(hasTag(source) ? { source: asMarkdown(source) } : {}) })
}
