import type { Mod } from '../node_modules/@cmodjs/core/mod.js'
import { BlockQuote, Heading, List, Paragraph, Table } from '../node_modules/@cmodjs/core/ui/markdown.js'
import { Box, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { fromMarkdown, gfm, gfmFromMarkdown } from '../node_modules/@cmodjs/core/vendor-markdown.js'

type Node = { readonly type: string; readonly value?: string; readonly url?: string; readonly ordered?: boolean | null; readonly start?: number | null; readonly children?: readonly Node[] }

type Look = { readonly bold?: true; readonly italic?: true; readonly underline?: true; readonly strikethrough?: true; readonly dimColor?: true; readonly color?: string; readonly backgroundColor?: string }

type Tag = 'mark' | 'kbd' | 'ins' | 'del' | 'small'

const tagged = /<(mark|kbd|ins|del|small)\b[^>]*>/i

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

function plainOf(node: Node): string {
  if (node.type === 'html') return ''
  if (node.value !== undefined) return node.value
  return (node.children ?? []).map(plainOf).join('')
}

function runsOf(nodes: readonly Node[], look: Look = {}): JSX.Element[] {
  const runs: JSX.Element[] = []
  for (let at = 0; at < nodes.length; at += 1) {
    const node = nodes[at] as Node
    const open = node.type === 'html' ? openTag.exec(node.value ?? '') : null
    if (open !== null) {
      const tag = (open[1] ?? '').toLowerCase() as Tag
      const end = nodes.findIndex((each, index) => index > at && each.type === 'html' && closeTag.exec(each.value ?? '')?.[1]?.toLowerCase() === tag)
      if (end !== -1) {
        const inside = nodes.slice(at + 1, end)
        const label = inside.map(plainOf).join('')
        const padded = tag === 'mark' || tag === 'kbd'
        runs.push(Text({ ...look, ...looksOf(tag, label, open[2] ?? ''), children: padded ? ` ${label.trim().replaceAll(' ', ' ')} ` : runsOf(inside, look) }))
        at = end
        continue
      }
    }
    if (node.type === 'text' || node.type === 'html') runs.push(Text({ ...look, children: node.value ?? '' }))
    else if (node.type === 'break') runs.push(Text({ children: '\n' }))
    else if (node.type === 'inlineCode') runs.push(Text({ ...look, color: 'permission', children: node.value ?? '' }))
    else if (node.type === 'strong') runs.push(...runsOf(node.children ?? [], { ...look, bold: true }))
    else if (node.type === 'emphasis') runs.push(...runsOf(node.children ?? [], { ...look, italic: true }))
    else if (node.type === 'delete') runs.push(...runsOf(node.children ?? [], { ...look, strikethrough: true }))
    else if (node.type === 'link') runs.push(...runsOf(node.children ?? [], { ...look, underline: true, color: 'suggestion' }))
    else runs.push(...runsOf(node.children ?? [], look))
  }
  return runs
}

function parsed(source: string): readonly Node[] {
  return (fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }) as unknown as Node).children ?? []
}

function hasTag(source: string): boolean {
  return source.split(/(`+[^`]*?`+)/).some((part, index) => index % 2 === 0 && tagged.test(part))
}

export function asMarkdown(source: string): string {
  return source
    .split(/(`+[^`]*?`+)/)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replace(/<mark\b[^>]*>([\s\S]*?)<\/mark\s*>/gi, '**$1**')
            .replace(/<kbd\b[^>]*>([\s\S]*?)<\/kbd\s*>/gi, '`$1`')
            .replace(/<del\b[^>]*>([\s\S]*?)<\/del\s*>/gi, '~~$1~~')
            .replace(/<(ins|small)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, '$2'),
    )
    .join('')
}

function paragraphOf(node: Node): JSX.Element {
  return Text({ wrap: 'wrap', children: runsOf(node.children ?? []) })
}

function itemsOf(list: Node, depth: number): JSX.Element[] {
  return (list.children ?? []).flatMap((item, index) => {
    const marker = list.ordered === true ? `${(list.start ?? 1) + index}. ` : '• '
    const [first, ...rest] = item.children ?? []
    const head = Box({ paddingLeft: depth * 2, children: [Text({ children: marker }), first === undefined ? Text({ children: '' }) : paragraphOf(first)] })
    return [head, ...rest.flatMap((child) => (child.type === 'list' ? itemsOf(child, depth + 1) : [Box({ paddingLeft: depth * 2 + marker.length, children: paragraphOf(child) })]))]
  })
}

export function emphasis<State extends object>(mod: Mod<State>): void {
  mod.styles.add({
    kind: Paragraph,
    render: (_current, { source, Default }) => {
      if (!hasTag(source)) return Default({})
      const [paragraph] = parsed(source)
      return paragraph === undefined ? Text({ children: '' }) : paragraphOf(paragraph)
    },
  })
  mod.styles.add({
    kind: List,
    render: (_current, { source, Default }) => {
      if (!hasTag(source)) return Default({})
      const [list] = parsed(source)
      return Box({ flexDirection: 'column', children: list === undefined ? [] : itemsOf(list, 0) })
    },
  })
  mod.styles.add({ kind: Heading, render: (_current, { source, Default }) => Default(hasTag(source) ? { source: asMarkdown(source) } : {}) })
  mod.styles.add({ kind: Table, render: (_current, { source, Default }) => Default(hasTag(source) ? { source: asMarkdown(source) } : {}) })
  mod.styles.add({ kind: BlockQuote, render: (_current, { source, Default }) => Default(hasTag(source) ? { source: asMarkdown(source) } : {}) })
}
