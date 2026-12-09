import type { Nodes, RootContent } from 'mdast'
import { fromMarkdown, gfm, gfmFromMarkdown, toString } from '../vendor-markdown.js'
import type { KindProps } from './styles.js'

type BlockText = { readonly text: string; readonly source: string }

type BlockFields = {
  heading: { readonly depth: 1 | 2 | 3 | 4 | 5 | 6 }
  code: { readonly lang: string | undefined; readonly meta: string | undefined; readonly value: string }
  list: { readonly ordered: boolean; readonly start: number | undefined; readonly spread: boolean }
  table: { readonly align: readonly ('left' | 'right' | 'center' | null)[] }
  html: { readonly value: string }
  details: { readonly summary: string; readonly body: string; readonly isOpen: boolean }
}

export type BlockProps<Type extends string> = Type extends keyof BlockFields ? BlockText & BlockFields[Type] : BlockText

export type MarkdownPiece<Render> = { readonly text: string } | { readonly render: Render; readonly props: BlockText }

export type MarkdownReader = <Render>(text: string, renderOf: (type: string) => Render | undefined, replyId?: string) => readonly MarkdownPiece<Render>[]

export type Block<Type extends string = string> = {
  readonly name: string
  readonly markdown: Type
  createReader(): MarkdownReader
}

function blockKind<const Type extends string>(name: string, markdown: Type): Block<Type> {
  return { name, markdown, createReader }
}

export const Heading = blockKind('Heading', 'heading')
export const Paragraph = blockKind('Paragraph', 'paragraph')
export const CodeBlock = blockKind('CodeBlock', 'code')
export const BlockQuote = blockKind('BlockQuote', 'blockquote')
export const List = blockKind('List', 'list')
export const Table = blockKind('Table', 'table')
export const ThematicBreak = blockKind('ThematicBreak', 'thematicBreak')
export const HtmlBlock = blockKind('HtmlBlock', 'html')
export const Details = blockKind('Details', 'details')

type Parsed = {
  readonly type: string
  readonly start: number
  readonly end: number
  readonly isClosed: boolean
  readonly canSpanBlankLines: boolean
  readonly hasDefinition: boolean
  readonly props: BlockText
}

type Reply = { readonly id: string; readonly text: string; readonly blocks: readonly Parsed[] }

const keptReplies = 64

const extensions = [gfm()]

const mdastExtensions = [gfmFromMarkdown()]

const lineByLine: ReadonlySet<string> = new Set(['list', 'listItem', 'blockquote', 'table', 'tableRow'])

const definitions: ReadonlySet<string> = new Set(['definition', 'footnoteDefinition'])

const blankLine = /\n[^\S\n]*\n/

const fence = /^ {0,3}(`{3}|~{3})/

const detailsOpen = /^<details\b([^>]*)>/i

const detailsTags = /<(\/?)details\b/gi

const detailsSummary = /^\s*<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i

const detailsEnd = /<\/details\s*>\s*$/i

export function createReader(): MarkdownReader {
  const replies: Reply[] = []

  const remember = (reply: Reply) => {
    replies.push(reply)
    if (replies.length > keptReplies) replies.shift()
  }

  const blocksOf = (text: string, replyId: string | undefined) => {
    if (replyId === undefined) return { blocks: parsed(text, 0), isGrowing: false }
    const earlier = replies.filter((reply) => reply.id === replyId && text.startsWith(reply.text)).sort((a, b) => b.text.length - a.text.length)[0]
    if (earlier !== undefined) replies.splice(replies.indexOf(earlier), 1)
    if (earlier?.text === text) {
      replies.push(earlier)
      return { blocks: earlier.blocks, isGrowing: false }
    }
    const blocks = earlier === undefined ? parsed(text, 0) : grown(earlier, text)
    remember({ id: replyId, text, blocks })
    return { blocks, isGrowing: earlier !== undefined }
  }

  return <Render>(text: string, renderOf: (type: string) => Render | undefined, replyId?: string) => {
    const { blocks, isGrowing } = blocksOf(text, replyId)
    const extendable = isGrowing ? firstExtendable(blocks, text) : blocks.length
    const pieces: MarkdownPiece<Render>[] = []
    let run: { start: number; end: number } | undefined
    const endRun = () => {
      if (run !== undefined) pieces.push({ text: text.slice(run.start, run.end) })
      run = undefined
    }
    blocks.forEach((block, index) => {
      const render = renderOf(block.type)
      if (render !== undefined && index < extendable) {
        endRun()
        pieces.push({ render, props: block.props })
        return
      }
      run = { start: run?.start ?? block.start, end: block.end }
    })
    endRun()
    return pieces
  }
}

function grown(earlier: Reply, text: string): Parsed[] {
  if (earlier.blocks.some((block) => block.hasDefinition)) return parsed(text, 0)
  const extendable = firstExtendable(earlier.blocks, earlier.text)
  const from = text.lastIndexOf('\n', (earlier.blocks[extendable]?.start ?? 0) - 1) + 1
  const blocks = [...earlier.blocks.slice(0, extendable), ...parsed(text.slice(from), from)]
  return blocks.some((block) => block.hasDefinition) ? parsed(text, 0) : blocks
}

function firstExtendable(blocks: readonly Parsed[], text: string): number {
  return blocks.findLastIndex((block, index) => isFinished(block, blocks[index + 1], text)) + 1
}

function isFinished(block: Parsed, below: Parsed | undefined, text: string): boolean {
  if (below === undefined) return false
  if (block.isClosed) return true
  if (!blankLine.test(text.slice(block.end, below.start))) return false
  return !block.canSpanBlankLines || text.includes('\n', below.start)
}

function parsed(text: string, offset: number): Parsed[] {
  const nodes = fromMarkdown(text, { extensions, mdastExtensions }).children
  const blocks: Parsed[] = []
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index] as RootContent
    const closing = detailsClosing(nodes, index)
    const last = nodes[closing ?? nodes.length - 1] as RootContent
    const isDetails = closing !== undefined || isDetailsOpening(node)
    const start = node.position?.start.offset ?? 0
    const end = isDetails ? (last.position?.end.offset ?? text.length) : (node.position?.end.offset ?? text.length)
    const source = text.slice(start, end)
    if (isDetails) {
      blocks.push({ type: 'details', start: offset + start, end: offset + end, isClosed: closing !== undefined, canSpanBlankLines: false, hasDefinition: nodes.slice(index, (closing ?? nodes.length - 1) + 1).some(containsDefinition), props: detailsProps(source) })
      index = closing ?? nodes.length
      continue
    }
    const isFenced = node.type === 'code' && fence.test(source)
    blocks.push({
      type: node.type,
      start: offset + start,
      end: offset + end,
      isClosed: node.type === 'heading' || node.type === 'thematicBreak' || isFenced,
      canSpanBlankLines: node.type === 'list' || (node.type === 'code' && !isFenced),
      hasDefinition: containsDefinition(node),
      props: propsOf(node, source),
    })
  }
  return blocks
}

function isDetailsOpening(node: RootContent): boolean {
  return node.type === 'html' && detailsOpen.test(node.value)
}

function detailsClosing(nodes: readonly RootContent[], from: number): number | undefined {
  if (!isDetailsOpening(nodes[from] as RootContent)) return undefined
  let depth = 0
  for (let index = from; index < nodes.length; index++) {
    const node = nodes[index] as RootContent
    if (node.type !== 'html') continue
    for (const tag of node.value.matchAll(detailsTags)) depth += tag[1] === '/' ? -1 : 1
    if (depth <= 0) return index
  }
  return undefined
}

function detailsProps(source: string): BlockProps<'details'> {
  const [open = '', attributes = ''] = detailsOpen.exec(source) ?? []
  const rest = source.slice(open.length)
  const summary = detailsSummary.exec(rest)
  const body = rest.slice(summary?.[0].length ?? 0).replace(detailsEnd, '').trim()
  return { text: body, source, summary: summary?.[1]?.trim() ?? '', body, isOpen: /\bopen\b/i.test(attributes) }
}

function containsDefinition(node: Nodes): boolean {
  return definitions.has(node.type) || ('children' in node && node.children.some(containsDefinition))
}

function propsOf(node: RootContent, source: string): BlockProps<RootContent['type']> {
  const block = { text: plainText(node), source }
  if (node.type === 'heading') return { ...block, depth: node.depth }
  if (node.type === 'code') return { ...block, lang: node.lang ?? undefined, meta: node.meta ?? undefined, value: node.value }
  if (node.type === 'list') return { ...block, ordered: node.ordered === true, start: node.start ?? undefined, spread: node.spread === true }
  if (node.type === 'table') return { ...block, align: node.align ?? [] }
  if (node.type === 'html') return { ...block, value: node.value }
  return block
}

function plainText(node: Nodes): string {
  if (!('children' in node) || !lineByLine.has(node.type)) return toString(node)
  return node.children.map(plainText).join(node.type === 'tableRow' ? '\t' : '\n')
}

export function markdownBlocks<K extends Block>(text: string, kind: K): KindProps<K>[] {
  const blocks = parsed(text, 0).filter((block) => block.type === kind.markdown)
  return blocks.map((block) => block.props) as unknown as KindProps<K>[]
}

export function closedDetails(text: string): readonly { readonly start: number; readonly end: number; readonly summary: string; readonly body: string; readonly isOpen: boolean }[] {
  return parsed(text, 0)
    .filter((block) => block.type === 'details' && block.isClosed)
    .map(({ start, end, props }) => ({ start, end, ...(props as BlockProps<'details'>) }))
}
