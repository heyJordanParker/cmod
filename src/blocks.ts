import type { Mod } from '../node_modules/@cmodjs/core/mod.js'
import { BlockQuote, Heading, HtmlBlock, List, ThematicBreak } from '../node_modules/@cmodjs/core/ui/markdown.js'
import { Box, drawnIn, Markdown, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { asMarkdown, hasTag, paragraphOf, parsed, plainOf, runsOf, segmentsOf, type Look, type Node, type Segment } from './emphasis.js'

const header = /^\s*<header\b([^>]*)>([\s\S]*?)<\/header\s*>\s*$/i

const bannerColors: Readonly<Record<string, string>> = { saddlebrown: '#8b4513', maroon: '#800000', darkolivegreen: '#556b2f', darkslategray: '#2f4f4f', midnightblue: '#191970', indigo: '#4b0082', dimgray: '#696969' }

const bannerBackground = /\bbackground(?:-color)?\s*:\s*([a-z]+)/i

type CalloutType = { readonly icon: string; readonly color: string; readonly title: string }

const calloutTypes: Readonly<Record<string, CalloutType>> = {
  note: { icon: 'ℹ', color: 'suggestion', title: 'Note' },
  tip: { icon: '✓', color: 'success', title: 'Tip' },
  important: { icon: '◆', color: 'merged', title: 'Important' },
  warning: { icon: '⚠', color: 'warning', title: 'Warning' },
  caution: { icon: '✕', color: 'error', title: 'Caution' },
}

const citeOpen = /^<cite\b[^>]*>$/i

const citeClose = /^<\/cite\s*>$/i

const quoteBar: Segment = { text: '▌ ', look: { color: 'claude' } }

const calloutHead = /^\[!([A-Za-z][\w-]*)\][+-]?(?:[ \t]+(.*))?$/

export function cellsOf(text: string): number {
  return [...text].length
}

function rule(character: string, columns: number, color: string): JSX.Element {
  return Box({ flexGrow: 1, height: 1, overflow: 'hidden', children: Text({ color, children: character.repeat(Math.max(columns, 1)) }) })
}

export function wrapSegments(segments: readonly Segment[], columns: number): Segment[][] {
  const lines: Segment[][] = [[]]
  let used = 0
  const append = (text: string, look: Look) => {
    const line = lines[lines.length - 1] as Segment[]
    const last = line.at(-1)
    if (last?.look === look) line[line.length - 1] = { text: last.text + text, look }
    else line.push({ text, look })
    used += cellsOf(text)
  }
  const breakLine = () => {
    const line = lines[lines.length - 1] as Segment[]
    const last = line.at(-1)
    if (last !== undefined) line[line.length - 1] = { ...last, text: last.text.trimEnd() }
    lines.push([])
    used = 0
  }
  for (const { text, look, element } of segments) {
    if (element !== undefined) {
      if (used > 0 && used + cellsOf(text) > columns) breakLine()
      ;(lines[lines.length - 1] as Segment[]).push({ text, look, element })
      used += cellsOf(text)
      continue
    }
    for (const part of text.replace(/\s*\n\s*/g, ' ').split(/( +)/)) {
      if (part === '') continue
      if (part.trim() === '') {
        if (used > 0) append(part, look)
        continue
      }
      if (used > 0 && used + cellsOf(part) > columns) breakLine()
      append(part, look)
    }
  }
  return lines.filter((line, index) => line.length > 0 || index === 0)
}

function headingOf(source: string, depth: number, columns: number): JSX.Element {
  const [node] = parsed(source)
  const children = node?.children ?? []
  const title = Text({ wrap: 'wrap', children: runsOf(segmentsOf(children, { bold: true })) })
  if (depth === 1) return Box({ flexDirection: 'column', children: [rule('━', columns, 'claude'), title, rule('━', columns, 'claude')] })
  if (depth === 2) return Box({ flexDirection: 'column', children: [title, rule('━', columns, 'claude')] })
  if (depth === 3) return Box({ columnGap: 1, children: [Box({ flexShrink: 0, children: title }), rule('─', columns, 'claude')] })
  return Text({ wrap: 'wrap', children: runsOf(segmentsOf(children, { bold: true, italic: true, underline: true })) })
}

function markerOf(list: Node, item: Node, index: number): Segment {
  if (list.ordered === true) return { text: `${(list.start ?? 1) + index}. `, look: {} }
  const hasNerdFont = drawnIn().hasNerdFont
  if (item.checked === true) return { text: hasNerdFont ? '\u{F0133}  ' : '☑ ', look: { color: 'success' } }
  if (item.checked === false) return { text: hasNerdFont ? '\u{F0130}  ' : '☐ ', look: {} }
  return { text: hasNerdFont ? '\u{F0374}  ' : '– ', look: {} }
}

function itemsOf(list: Node, depth: number): JSX.Element[] {
  return (list.children ?? []).flatMap((item, index) => {
    const marker = markerOf(list, item, index)
    const look: Look = item.checked === true ? { color: 'inactive', strikethrough: true } : {}
    const indent = depth * 2 + cellsOf(marker.text)
    const [first, ...rest] = item.children ?? []
    const head = Box({ paddingLeft: depth * 2, children: [Text({ ...marker.look, children: marker.text }), first === undefined ? Text({ children: '' }) : paragraphOf(first, look)] })
    return [head, ...rest.flatMap((child) => (child.type === 'list' ? itemsOf(child, depth + 1) : [Box({ paddingLeft: indent, children: paragraphOf(child, look) })]))]
  })
}

function calloutOf(source: string): JSX.Element | undefined {
  const [first = '', ...rest] = source.split('\n').map((line) => line.replace(/^ {0,3}> ?/, ''))
  const head = calloutHead.exec(first.trim())
  if (head === null) return undefined
  const name = (head[1] ?? '').toLowerCase()
  const type = calloutTypes[name] ?? { ...(calloutTypes['note'] as CalloutType), title: `${name.charAt(0).toUpperCase()}${name.slice(1)}` }
  const { color } = type
  const body = rest.join('\n').trim()
  const title = head[2]?.trim() ?? ''
  return Box({
    borderStyle: 'round',
    borderColor: color,
    paddingX: 1,
    flexDirection: 'column',
    children: [Text({ color, bold: true, children: `${type.icon} ${title === '' ? type.title : title}` }), ...(body === '' ? [] : [Markdown({ text: body })])],
  })
}

type Quote = { readonly paragraphs: readonly (readonly Node[])[]; readonly cite: string | undefined }

function quoteOf(paragraphs: readonly Node[]): Quote {
  const nodes = paragraphs.map((paragraph) => paragraph.children ?? [])
  const last = nodes.at(-1) ?? []
  const open = last.findLastIndex((node) => node.type === 'html' && citeOpen.test(node.value ?? ''))
  const close = last.findIndex((node, index) => index > open && node.type === 'html' && citeClose.test(node.value ?? ''))
  if (open === -1 || close === -1 || last.slice(close + 1).some((node) => plainOf(node).trim() !== '')) return { paragraphs: nodes, cite: undefined }
  const cite = last.slice(open + 1, close).map(plainOf).join('').trim()
  const said = last.slice(0, open)
  const kept = said.some((node) => plainOf(node).trim() !== '') ? [...nodes.slice(0, -1), said] : nodes.slice(0, -1)
  return { paragraphs: kept, cite }
}

function quoteRows({ paragraphs, cite }: Quote, columns: number): JSX.Element[] {
  const room = columns - cellsOf(quoteBar.text)
  const rows = paragraphs.flatMap((nodes, index) => {
    const lines = wrapSegments(segmentsOf(nodes, { italic: true }), room)
    return [...(index === 0 ? [] : [[]]), ...lines]
  })
  const citeLines = cite === undefined ? [] : wrapSegments([{ text: cite, look: { color: 'inactive' } }], room)
  return [...rows, ...citeLines].map((line) => Text({ children: runsOf([quoteBar, ...line]) }))
}

export function blocks<State extends object>(mod: Mod<State>): void {
  mod.styles.add({ kind: Heading, render: (_current, { source, depth, columns }) => headingOf(source, depth, columns) })
  mod.styles.add({ kind: ThematicBreak, render: (_current, { columns }) => rule('─', columns, 'inactive') })
  mod.styles.add({
    kind: HtmlBlock,
    render: (_current, { value, Default }) => {
      const banner = header.exec(value)
      if (banner === null) return Default({})
      const [line] = parsed(banner[2] ?? '')
      const named = bannerBackground.exec(banner[1] ?? '')?.[1]?.toLowerCase() ?? ''
      return Box({ backgroundColor: bannerColors[named] ?? (bannerColors['saddlebrown'] as string), paddingX: 2, paddingY: 1, children: Text({ wrap: 'wrap', children: runsOf(segmentsOf(line?.children ?? [], { bold: true })) }) })
    },
  })
  mod.styles.add({
    kind: List,
    render: (_current, { source }) => {
      const [list] = parsed(source)
      return Box({ flexDirection: 'column', children: list === undefined ? [] : itemsOf(list, 0) })
    },
  })
  mod.styles.add({
    kind: BlockQuote,
    render: (_current, { source, columns, Default }) => {
      const callout = calloutOf(source)
      if (callout !== undefined) return callout
      const children = parsed(source)[0]?.children ?? []
      if (children.length === 0 || children.some((child) => child.type !== 'paragraph')) return Default(hasTag(source) ? { source: asMarkdown(source) } : {})
      return Box({ flexDirection: 'column', children: quoteRows(quoteOf(children), columns) })
    },
  })
}
