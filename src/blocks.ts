import type { Mod } from '../node_modules/@cmodjs/core/mod.js'
import { BlockQuote, Details, Heading, HtmlBlock, List, ThematicBreak } from '../node_modules/@cmodjs/core/ui/markdown.js'
import { Box, Button, drawnIn, Markdown, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { cellsOf, paragraphOf, parsed, plainOf, runsOf, segmentsOf, type Look, type Node, type Segment } from './emphasis.js'

export type BlocksState = { readonly session: { openedDetails: Readonly<Record<string, boolean>> } }

export const blocksSession: BlocksState['session'] = { openedDetails: {} }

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

const barRows = 999

const calloutHead = /^\[!([A-Za-z][\w-]*)\][+-]?(?:[ \t]+(.*))?$/

function rule(character: string, columns: number, color: string): JSX.Element {
  return Box({ flexGrow: 1, height: 1, overflow: 'hidden', children: Text({ color, children: character.repeat(Math.max(columns, 1)) }) })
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

function markerOf(list: Node, item: Node, index: number, isSubitem: boolean): Segment {
  if (list.ordered === true) return { text: `${(list.start ?? 1) + index}. `, look: {} }
  const hasNerdFont = drawnIn().hasNerdFont
  if (item.checked === true) return { text: hasNerdFont ? '\u{F0133}  ' : '☑ ', look: { color: 'success' } }
  if (item.checked === false) return { text: hasNerdFont ? '\u{F0130}  ' : '☐ ', look: {} }
  if (isSubitem) return { text: '', look: {} }
  return { text: hasNerdFont ? '\u{F0374}  ' : '– ', look: {} }
}

function sourceOf(text: string, node: Node): string {
  const { start, end } = node.position ?? { start: { column: 1 }, end: {} }
  const [first = '', ...rest] = text.slice(start.offset, end.offset).split('\n')
  const indent = new RegExp(`^ {0,${start.column - 1}}`)
  return [first, ...rest.map((line) => line.replace(indent, ''))].join('\n')
}

function blockOf(text: string, node: Node, look: Look): JSX.Element {
  return node.type === 'paragraph' ? paragraphOf(node, look) : Markdown({ text: sourceOf(text, node) })
}

function itemsOf(text: string, list: Node, lead: string, isSubitems: boolean): JSX.Element[] {
  const items = list.children ?? []
  return items.flatMap((item, index) => {
    const isLast = index === items.length - 1
    const marker = markerOf(list, item, index, isSubitems)
    const connector = isSubitems ? `${lead}${isLast ? '└── ' : '├── '}` : lead
    const look: Look = item.checked === true ? { color: 'inactive', strikethrough: true } : {}
    const indent = cellsOf(connector) + cellsOf(marker.text)
    const below = isSubitems ? `${lead}${isLast ? '    ' : '│   '}` : ' '.repeat(indent)
    const [first, ...rest] = item.children ?? []
    const head = Box({ children: [...(connector === '' ? [] : [Box({ flexShrink: 0, children: Text({ color: 'inactive', children: connector }) })]), Box({ flexShrink: 0, children: Text({ ...marker.look, children: marker.text }) }), first === undefined ? Text({ children: '' }) : Box({ flexGrow: 1, flexDirection: 'column', children: blockOf(text, first, look) })] })
    return [head, ...rest.flatMap((child) => (child.type === 'list' ? itemsOf(text, child, below, true) : [Box({ paddingLeft: indent, flexDirection: 'column', children: blockOf(text, child, look) })]))]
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
    children: [Text({ color, bold: true, wrap: 'wrap', children: [`${type.icon} `, ...(title === '' ? [type.title] : runsOf(segmentsOf(parsed(title)[0]?.children ?? [], { color, bold: true })))] }), ...(body === '' ? [] : [Markdown({ text: body })])],
  })
}

function citeOf(node: Node | undefined): { readonly said: Node | undefined; readonly cite: readonly Node[] } | undefined {
  const nodes = node?.type === 'paragraph' ? (node.children ?? []) : []
  const open = nodes.findLastIndex((each) => each.type === 'html' && citeOpen.test(each.value ?? ''))
  const close = nodes.findIndex((each, index) => index > open && each.type === 'html' && citeClose.test(each.value ?? ''))
  if (open === -1 || close === -1 || nodes.slice(close + 1).some((each) => plainOf(each).trim() !== '')) return undefined
  const said = nodes.slice(0, open).map((each, index) => (index === open - 1 && each.value !== undefined ? { ...each, value: each.value.trimEnd() } : each))
  return { said: said.some((each) => plainOf(each).trim() !== '') ? { type: 'paragraph', children: said } : undefined, cite: nodes.slice(open + 1, close) }
}

function quoteOf(source: string): JSX.Element {
  const inner = source
    .split('\n')
    .map((line) => line.replace(/^ {0,3}> ?/, ''))
    .join('\n')
  const nodes = parsed(inner)
  const cited = citeOf(nodes.at(-1))
  const said = cited === undefined ? nodes : [...nodes.slice(0, -1), ...(cited.said === undefined ? [] : [cited.said])]
  const drawn = said.map((node, index) => Box({ flexDirection: 'column', ...(index === 0 ? {} : { marginTop: 1 }), children: blockOf(inner, node, { italic: true }) }))
  const bar = Box({ position: 'absolute', top: 0, bottom: 0, left: 0, width: 1, overflow: 'hidden', children: Text({ color: 'claude', children: Array.from({ length: barRows }, () => '▌').join('\n') }) })
  return Box({ paddingLeft: 2, flexDirection: 'column', children: [bar, ...drawn, ...(cited === undefined ? [] : [Text({ wrap: 'wrap', children: runsOf(segmentsOf(cited.cite, { color: 'inactive' })) })])] })
}

export function blocks<State extends BlocksState>(mod: Mod<State>): void {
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
      return Box({ flexDirection: 'column', children: list === undefined ? [] : itemsOf(source, list, '', false) })
    },
  })
  mod.styles.add({
    kind: BlockQuote,
    render: (_current, { source }) => calloutOf(source) ?? quoteOf(source),
  })
  mod.styles.add({
    kind: Details,
    render: (current, { id, source, summary, body, isOpen }) => {
      const key = `${id ?? ''}\u0000${source}`
      const isShown = current.state.session.openedDetails[key] ?? isOpen
      const [title] = parsed(summary)
      const arrow = isShown ? '▾' : '▸'
      const toggle = Button({
        plain: true,
        key: 'details',
        label: `${arrow} ${plainOf(title ?? { type: 'text', value: summary })}`,
        children: runsOf([{ text: `${arrow} `, look: {} }, ...segmentsOf(title?.children ?? [])]),
        onPress: () => void (current.state.session.openedDetails = { ...current.state.session.openedDetails, [key]: !isShown }),
      })
      return isShown ? Box({ flexDirection: 'column', children: [toggle, Box({ paddingLeft: 2, children: Markdown({ text: body }) })] }) : toggle
    },
  })
}
