import type { ElementTable, RenderElement, RenderNode } from 'claude-code'
import { refusal } from '../../runtime/drawing-rules.js'

type Drawn = { readonly type: string; readonly props: Record<string, unknown>; readonly children?: readonly RenderNode[] }

const boxInsides = new WeakMap<object, Drawn>()

const measuredProps = ['width', 'height', 'minWidth', 'minHeight'] as const

function element(type: string) {
  return (props: Record<string, unknown>): RenderElement => {
    const { children, ...rest } = props
    const flat = flatten(children)
    const keyed = type === 'Button' ? { key: rest['label'] ?? flat.map(textOf).join(''), ...rest } : rest
    const drawn: Drawn = { type, props: keyed, ...(flat.length === 0 ? {} : { children: flat }) }
    if (type !== 'Box') return drawn as unknown as RenderElement
    for (const size of measuredProps) {
      const value = rest[size]
      if (typeof value === 'number' && !(Number.isFinite(value) && value >= 0 && value <= 10000)) throw new Error(`Box prop "${size}" must be a finite number between 0 and 10000`)
    }
    const box = Object.freeze({})
    boxInsides.set(box, drawn)
    return box as unknown as RenderElement
  }
}

export const elements: ElementTable = {
  Box: element('Box'),
  Text: element('Text'),
  Button: element('Button'),
  Link: element('Link'),
  Code: element('Code'),
  Markdown: element('Markdown'),
  Input: element('Input'),
  Select: element('Select'),
  Image: element('Image'),
  Svg: element('Svg'),
  Raster: element('Raster'),
  Progress: element('Progress'),
  Client: element('Client'),
}

export function findElement(node: RenderNode, type: string, key: string | ((drawnKey: string) => boolean)): Drawn['props'] | undefined {
  const matches = (drawn: Drawn) => {
    const drawnKey = drawn.props['key']
    if (typeof key !== 'string') return typeof drawnKey === 'string' && key(drawnKey)
    return drawnKey === key || (type === 'Button' && drawn.props['label'] === key)
  }
  for (const drawn of drawnIn(node)) if (drawn.type === type && matches(drawn)) return drawn.props
  return undefined
}

const focusable: ReadonlySet<string> = new Set(['Button', 'Input', 'Select'])

export function focusableKey(node: RenderNode, isTarget: (props: Drawn['props']) => boolean): string | undefined {
  for (const { type, props } of drawnIn(node)) if (focusable.has(type) && typeof props['key'] === 'string' && isTarget(props)) return props['key']
  return undefined
}

export function checkKeys(tree: RenderNode, plugin: string, component: string): void {
  const rule = refusal(tree, (node) => {
    if (typeof node === 'string') return undefined
    const { type, props, children = [] } = insideOf(node as RenderElement)
    return { type, key: props['key'], hover: props['hover'], children }
  })
  if (rule !== undefined) throw new Error(`${plugin}: returned a tree ${component} refuses: ${rule}`)
}

function* drawnIn(node: RenderNode): Generator<Drawn> {
  if (typeof node === 'string') return
  const drawn = insideOf(node)
  yield drawn
  for (const child of drawn.children ?? []) yield* drawnIn(child)
}

export function rowsOf(node: RenderNode, width: number): string[] {
  const drawn = typeof node === 'string' ? undefined : insideOf(node)
  if (drawn?.type === 'Box') return boxRows(drawn, width)
  if (drawn?.type === 'Svg') return []
  return textOf(node)
    .split('\n')
    .flatMap((line) => fitted(line, width, drawn?.props['wrap']))
}

export function textOf(node: RenderNode): string {
  if (typeof node === 'string') return node
  const { type, props, children = [] } = insideOf(node)
  const inner = children.map(textOf).join('')
  if (type === 'Box') return rowsOf(node, Number.POSITIVE_INFINITY).join('\n')
  if (type === 'Button') return buttonText(inner === '' ? String(props['label'] ?? '') : inner, props)
  if (type === 'Link') return inner === '' ? String(props['label'] ?? props['href']) : inner
  if (type === 'Code') return String(props['source'])
  if (type === 'Markdown') return String(props['text'])
  if (type === 'Image') return String(props['alt'])
  if (type === 'Input') return [props['label'], props['value'] ?? props['placeholder']].filter((part) => part !== undefined).join(' ')
  if (type === 'Select') {
    const options = props['options'] as readonly { readonly value: string; readonly label?: string }[]
    const selected = options.find((option) => option.value === props['value']) ?? options[0]
    return [props['label'], selected?.label ?? selected?.value].filter((part) => part !== undefined).join(' ')
  }
  return inner
}

function buttonText(label: string, props: Drawn['props']): string {
  if (props['plain'] !== true) return `[ ${label} ]`
  return props['hotkey'] === undefined ? label : `${String(props['hotkey'])}: ${label}`
}

function insideOf(node: RenderElement): Drawn {
  const drawn = boxInsides.get(node) ?? (node as unknown as Partial<Drawn>)
  return { type: String(drawn.type), props: drawn.props ?? {}, ...(drawn.children === undefined ? {} : { children: drawn.children }) }
}

function flatten(children: unknown): RenderNode[] {
  if (children === undefined || children === null || children === false || children === true) return []
  if (Array.isArray(children)) return children.flatMap(flatten)
  if (typeof children === 'number') return [String(children)]
  return [children as RenderNode]
}

function boxRows({ props, children = [] }: Drawn, width: number): string[] {
  if (props['display'] === 'none') return []
  const size = (key: string) => (typeof props[key] === 'number' ? props[key] : undefined)
  const space = (side: string, axis: string) => (size(`padding${side}`) ?? size(`padding${axis}`) ?? size('padding') ?? 0) + (size(`margin${side}`) ?? size(`margin${axis}`) ?? size('margin') ?? 0)
  const left = space('Left', 'X')
  const right = space('Right', 'X')
  const border = typeof props['borderStyle'] === 'string' ? 1 : 0
  const direction = String(props['flexDirection'] ?? 'row')
  const flowing = children.filter((child) => !isPlaced(child))
  const ordered = direction.endsWith('-reverse') ? [...flowing].reverse() : flowing
  const outer = Math.min(width, size('width') ?? width)
  const inner = outer - left - right - border * 2
  const laidOut = direction.startsWith('column') ? stacked(ordered, inner, size('rowGap') ?? size('gap') ?? 0) : sideBySide(ordered, inner, size('columnGap') ?? size('gap') ?? 0, props['justifyContent'] === 'space-between', props['alignItems'])
  const height = size('height')
  const rows = height === undefined ? laidOut : laidOut.slice(0, height)
  const content = border === 1 && Number.isFinite(inner) ? inner : right === 0 && border === 0 ? 0 : Math.max(widthOf(rows), (size('minWidth') ?? 0) - left - right - border * 2)
  const padded = [...blankRows(space('Top', 'Y')), ...rows.map((row) => `${' '.repeat(left)}${paddedTo(row, content)}${' '.repeat(right)}`), ...blankRows(space('Bottom', 'Y'))]
  const framed = border === 0 ? padded : framedRows(padded, left + content + right, props['borderStyle'])
  return placedOver(
    framed.map((row) => paddedTo(row, size('minWidth') ?? 0)),
    children.filter(isPlaced),
    outer,
  )
}

function isPlaced(node: RenderNode): node is RenderElement {
  if (typeof node === 'string') return false
  const { props } = insideOf(node)
  return props['position'] === 'absolute' && typeof props['top'] === 'number'
}

function framedRows(rows: readonly string[], columns: number, style: unknown): string[] {
  const [topLeft, topRight, bottomLeft, bottomRight] = style === 'round' ? ['╭', '╮', '╰', '╯'] : ['┌', '┐', '└', '┘']
  return [`${topLeft}${'─'.repeat(columns)}${topRight}`, ...rows.map((row) => `│${paddedTo(row, columns)}│`), `${bottomLeft}${'─'.repeat(columns)}${bottomRight}`]
}

function placedOver(rows: readonly string[], placed: readonly RenderElement[], width: number): string[] {
  const drawn = [...rows]
  for (const node of placed) {
    const { props } = insideOf(node)
    const top = Number(props['top'])
    const left = typeof props['left'] === 'number' ? props['left'] : 0
    rowsOf(node, width - left).forEach((line, index) => {
      const row = top + index
      if (row < 0 || row >= drawn.length) return
      const cells = [...paddedTo(drawn[row] ?? '', left)]
      cells.splice(left, [...line].length, ...line)
      drawn[row] = cells.join('')
    })
  }
  return drawn
}

function stacked(children: readonly RenderNode[], width: number, gap: number): string[] {
  const blocks = children.map((child) => rowsOf(child, width)).filter((block) => block.length > 0)
  return blocks.flatMap((block, index) => [...blankRows(index === 0 ? 0 : gap), ...block])
}

function sideBySide(children: readonly RenderNode[], width: number, gap: number, isSpread: boolean, alignItems: unknown): string[] {
  const laid = children
    .map((child) => ({ child, natural: rowsOf(child, Number.POSITIVE_INFINITY), grow: growOf(child) }))
    .filter(({ natural, grow }) => natural.length > 0 || grow > 0)
    .map(({ child, natural, grow }) => ({ child, natural: natural.length > 0 ? natural : [''], grow, canShrink: widthOf(natural) > minWidthOf(child) }))
  const overflow = laid.reduce((sum, { natural }) => sum + widthOf(natural), 0) + gap * Math.max(laid.length - 1, 0) - width
  const total = laid.reduce((sum, { natural, canShrink }) => (canShrink ? sum + widthOf(natural) : sum), 0)
  const shrunk = laid.map(({ child, natural, canShrink }) => (overflow <= 0 || !canShrink || total === 0 ? natural : rowsOf(child, widthOf(natural) - Math.ceil((overflow * widthOf(natural)) / total))))
  const growth = laid.reduce((sum, { grow }) => sum + grow, 0)
  const spare = Number.isFinite(width) ? width - shrunk.reduce((sum, block) => sum + widthOf(block), 0) - gap * Math.max(laid.length - 1, 0) : 0
  const grownTo = laid.map(({ grow }, index) => widthOf(shrunk[index] ?? []) + (spare > 0 && growth > 0 ? Math.floor((spare * grow) / growth) : 0))
  const blocks = laid.map(({ child, grow }, index) => (spare > 0 && grow > 0 ? grownRows(child, grownTo[index] ?? 0) : (shrunk[index] ?? [])))
  const height = Math.max(0, ...blocks.map((block) => block.length))
  const columns = blocks.map(widthOf)
  const spaces = blocks.length - 1
  const free = isSpread && Number.isFinite(width) ? Math.max(width - columns.reduce((sum, each) => sum + each, 0) - gap * spaces, 0) : 0
  const gapAfter = (index: number) => gap + Math.floor(free / spaces) + (index < free % spaces ? 1 : 0)
  const tops = laid.map(({ child }, index) => topOf(alignOf(child, alignItems), height - (blocks[index]?.length ?? 0)))
  return Array.from({ length: height }, (_, row) => blocks.map((block, index) => `${paddedTo(block[row - (tops[index] ?? 0)] ?? '', index === spaces ? 0 : (columns[index] ?? 0))}${index === spaces ? '' : ' '.repeat(gapAfter(index))}`).join(''))
}

function alignOf(node: RenderNode, alignItems: unknown): unknown {
  const alignSelf = typeof node === 'string' ? undefined : insideOf(node).props['alignSelf']
  return alignSelf === undefined || alignSelf === 'auto' ? alignItems : alignSelf
}

function topOf(align: unknown, spare: number): number {
  if (align === 'flex-end') return spare
  if (align === 'center') return Math.floor(spare / 2)
  return 0
}

function grownRows(node: RenderNode, columns: number): string[] {
  const rows = rowsOf(node, columns)
  return (rows.length > 0 ? rows : ['']).map((row) => paddedTo(row, columns))
}

function growOf(node: RenderNode): number {
  if (typeof node === 'string') return 0
  const grow = insideOf(node).props['flexGrow']
  return typeof grow === 'number' ? grow : 0
}

function minWidthOf(node: RenderNode): number {
  if (typeof node === 'string') return 0
  const { props } = insideOf(node)
  if (props['flexShrink'] === 0) return Number.POSITIVE_INFINITY
  return typeof props['minWidth'] === 'number' ? props['minWidth'] : 0
}

function blankRows(count: number): string[] {
  return Array.from({ length: count }, () => '')
}

function fitted(line: string, width: number, wrap: unknown): string[] {
  const cells = [...line]
  if (cells.length <= width) return [line]
  const room = Math.max(width, 1)
  if (wrap === 'truncate' || wrap === 'truncate-end' || wrap === 'end') return [`${cells.slice(0, room - 1).join('')}…`]
  if (wrap === 'truncate-start') return [`…${cells.slice(cells.length - room + 1).join('')}`]
  if (wrap === 'truncate-middle' || wrap === 'middle') {
    const head = Math.ceil((room - 1) / 2)
    return [`${cells.slice(0, head).join('')}…${cells.slice(cells.length - (room - 1 - head)).join('')}`]
  }
  return wrapped(line, room)
}

function wrapped(line: string, width: number): string[] {
  const rows: string[] = []
  let row: string | undefined
  for (const word of line.split(' ')) {
    const joined = row === undefined ? word : `${row} ${word}`
    if ([...joined].length <= width) {
      row = joined
      continue
    }
    if (row !== undefined) rows.push(row)
    let rest = [...word]
    while (rest.length > width) {
      rows.push(rest.slice(0, width).join(''))
      rest = rest.slice(width)
    }
    row = rest.join('')
  }
  return row === undefined ? rows : [...rows, row]
}

function widthOf(rows: readonly string[]): number {
  return Math.max(0, ...rows.map((row) => [...row].length))
}

function paddedTo(text: string, columns: number): string {
  return `${text}${' '.repeat(Math.max(columns - [...text].length, 0))}`
}
