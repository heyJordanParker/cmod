import type {
  BoxProps as ClaudeBoxProps,
  ButtonProps as ClaudeButtonProps,
  ClientProps as ClaudeClientProps,
  CodeProps as ClaudeCodeProps,
  Color as ClaudeColor,
  ElementConstructor,
  ElementName,
  ElementTable,
  Elements,
  ImageProps as ClaudeImageProps,
  InputProps as ClaudeInputProps,
  MarkdownProps as ClaudeMarkdownProps,
  RasterProps as ClaudeRasterProps,
  RenderElement,
  RenderSurface,
  SelectProps as ClaudeSelectProps,
  SvgProps as ClaudeSvgProps,
  TextProps as ClaudeTextProps,
  UiPressArgument,
} from 'claude-code'
import type { Surface } from '../mod.js'

export type BoxProps = ClaudeBoxProps
export type TextProps = ClaudeTextProps
export type CodeProps = ClaudeCodeProps
export type MarkdownProps = ClaudeMarkdownProps
export type InputProps = ClaudeInputProps
export type SelectProps = ClaudeSelectProps
export type ImageProps = Omit<ClaudeImageProps, 'alt'> & { readonly label: string }
export type SvgProps = Omit<ClaudeSvgProps, 'alt'> & { readonly label: string }
export type RasterProps = ClaudeRasterProps & { readonly label: string }
export type ClientProps = ClaudeClientProps
export type Color = ClaudeColor
export type Press = Omit<UiPressArgument, 'surface'> & { readonly surface: Surface }

export type ButtonProps = Omit<ClaudeButtonProps, 'onPress'> & ({ readonly onPress: (press: Press) => void; readonly href?: never } | { readonly href: string; readonly onPress?: never })

type Terminal = Elements['terminal'] & Elements['desktop']

type CompletedTable = Record<ElementName, (props: object) => RenderElement>

export type DrawnIn = { readonly hasNerdFont: boolean; readonly theme: string }

type Drawing = { readonly table: CompletedTable; readonly markdown: ((props: MarkdownProps) => RenderElement) | undefined; readonly drawnIn: DrawnIn }

const tableFacts = new WeakMap<ElementTable, DrawnIn>()

const plainTerminal: DrawnIn = { hasNerdFont: false, theme: 'dark' }

let keyedDrawnIn: DrawnIn | undefined

export function drawnIn(): DrawnIn {
  return drawing?.drawnIn ?? keyedDrawnIn ?? plainTerminal
}

const unbuilt = Symbol('an element built outside a render')

type Unbuilt = { readonly [unbuilt]: { readonly name: string; readonly props: object } }

let drawing: Drawing | undefined

const lowerings = new Map<string, (props: object) => RenderElement>()

export function hostComponent<Props extends object, Canonical extends object>(name: string, canonical: (props: Props) => Canonical, lower: (props: Canonical) => JSX.Element): (props: Props) => JSX.Element {
  lowerings.set(name, lower as unknown as (props: object) => RenderElement)
  return (props) => elementNamed(name, canonical(props))
}

function elementNamed(name: string, props: object): RenderElement {
  return drawing === undefined ? ({ [unbuilt]: { name, props } } satisfies Unbuilt as unknown as RenderElement) : build(drawing, name, props)
}

export function drawWith<Drawn>(table: ElementTable, draw: () => Drawn, markdown?: (props: MarkdownProps) => RenderElement): Drawn {
  const outer = drawing
  const current = { table: table as CompletedTable, markdown, drawnIn: tableFacts.get(table) ?? plainTerminal }
  drawing = current
  try {
    return built(current, draw()) as Drawn
  } finally {
    drawing = outer
  }
}

function element<Name extends keyof Terminal & ElementName>(name: Name): Terminal[Name] {
  return (props: object) => elementNamed(name, props)
}

function build(current: Drawing, name: string, props: object): RenderElement {
  const lower = lowerings.get(name)
  if (lower !== undefined) return lower(props)
  const ready = 'children' in props ? { ...props, children: built(current, props.children) } : props
  if (name === 'Markdown' && current.markdown !== undefined) return current.markdown(ready as MarkdownProps)
  return current.table[name as ElementName](ready)
}

function built(current: Drawing, value: unknown): unknown {
  if (Array.isArray(value)) return value.map((child: unknown) => built(current, child))
  if (typeof value !== 'object' || value === null || !(unbuilt in value)) return value
  const { name, props } = (value as Unbuilt)[unbuilt]
  return build(current, name, props)
}

export function drawKeyed<Drawn>(keyPrefix: string, draw: () => Drawn): Drawn {
  const outer = drawing
  const outerDrawnIn = keyedDrawnIn
  keyedDrawnIn = outer?.drawnIn ?? keyedDrawnIn
  drawing = undefined
  try {
    return keyed(draw(), keyPrefix) as Drawn
  } finally {
    drawing = outer
    keyedDrawnIn = outerDrawnIn
  }
}

function keyed(value: unknown, keyPrefix: string): unknown {
  if (Array.isArray(value)) return value.map((each: unknown) => keyed(each, keyPrefix))
  if (typeof value !== 'object' || value === null || !(unbuilt in value)) return value
  const { name, props } = (value as Unbuilt)[unbuilt]
  const prefixed = Object.fromEntries(Object.entries(props).map(([field, each]) => [field, field === 'key' && typeof each === 'string' ? `${keyPrefix}${each}` : keyed(each, keyPrefix)]))
  return { [unbuilt]: { name, props: prefixed } } satisfies Unbuilt
}

const elementKey = '$cmodElement'

const handlerKey = '$cmodHandler'

export type Handler = (...args: unknown[]) => unknown

export async function withMarkdownDrawn(value: unknown, draw: (props: MarkdownProps) => Promise<unknown>): Promise<unknown> {
  if (Array.isArray(value)) return Promise.all(value.map((each: unknown) => withMarkdownDrawn(each, draw)))
  if (typeof value !== 'object' || value === null || !(unbuilt in value)) return value
  const { name, props } = (value as Unbuilt)[unbuilt]
  if (name === 'Markdown') return draw(props as MarkdownProps)
  if (!('children' in props)) return value
  return { [unbuilt]: { name, props: { ...props, children: await withMarkdownDrawn(props.children, draw) } } } satisfies Unbuilt
}

export function markdownText(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !(unbuilt in value)) return undefined
  const { name, props } = (value as Unbuilt)[unbuilt]
  return name === 'Markdown' && 'text' in props && typeof props.text === 'string' ? props.text : undefined
}

export function elementData(value: unknown, numberOf: (run: Handler) => number): unknown {
  if (typeof value === 'function') return { [handlerKey]: numberOf(value as Handler) }
  if (Array.isArray(value)) return value.map((each: unknown) => elementData(each, numberOf))
  if (typeof value !== 'object' || value === null) return value
  if (unbuilt in value) {
    const { name, props } = (value as Unbuilt)[unbuilt]
    if (name === 'Client') throw new Error('Client draws only in panes and styles.')
    return { [elementKey]: name, props: elementData(props, numberOf) }
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) throw new Error('a widget draws only the elements of ui/elements.js and ui/components.js, text, numbers, and plain objects.')
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, elementData(each, numberOf)]))
}

export function elementOf(data: unknown, keyPrefix: string, press: (handler: number, args: readonly unknown[]) => void): unknown {
  if (Array.isArray(data)) return data.map((each: unknown) => elementOf(each, keyPrefix, press))
  if (typeof data !== 'object' || data === null) return data
  const fields = data as Readonly<Record<string, unknown>>
  if (typeof fields[handlerKey] === 'number') {
    const handler = fields[handlerKey]
    return (...args: unknown[]) => press(handler, JSON.parse(JSON.stringify(args)) as unknown[])
  }
  const name = fields[elementKey]
  if (name === undefined) return Object.fromEntries(Object.entries(fields).map(([key, each]) => [key, elementOf(each, keyPrefix, press)]))
  if (typeof name !== 'string' || !(Object.hasOwn(constructors, name) || lowerings.has(name))) throw new Error(`a widget drew ${String(name)}, which is not an element of ui/elements.js or ui/components.js.`)
  const props = elementOf(fields['props'], keyPrefix, press) as Record<string, unknown>
  const keyed = typeof props['key'] === 'string' ? { ...props, key: `${keyPrefix}${props['key']}` } : props
  return Object.hasOwn(constructors, name) ? constructors[name as keyof typeof constructors](keyed as never) : elementNamed(name, keyed)
}

const focusable: ReadonlySet<unknown> = new Set(['Button', 'Input', 'Select'])

export function drawsFocusable(data: unknown, key: string): boolean {
  if (typeof data !== 'object' || data === null) return false
  if (Array.isArray(data)) return data.some((each: unknown) => drawsFocusable(each, key))
  const fields = data as Readonly<Record<string, unknown>>
  const props = fields['props'] as Readonly<Record<string, unknown>> | undefined
  if (focusable.has(fields[elementKey]) && props?.['key'] === key) return true
  return Object.values(fields).some((each) => drawsFocusable(each, key))
}

export function forClaudeCode(table: ElementTable, surface: RenderSurface, open: (href: string, press: UiPressArgument) => void, facts: Partial<DrawnIn> = {}): ElementTable {
  const { Button: button, Link: link, Image: image, Svg: svg, Raster: raster } = table as CompletedTable
  const opening = (props: Readonly<Record<string, unknown>>) => {
    const { href, ...rest } = props
    if (typeof href !== 'string') return button(props)
    const { label, children } = rest
    const hasChildren = children !== undefined && !(Array.isArray(children) && children.length === 0)
    if (surface !== 'terminal' && href.startsWith('https:')) return link({ href, ...(typeof label === 'string' ? { label } : {}), ...(hasChildren ? { children } : {}) })
    return button({ ...rest, onPress: (press: UiPressArgument) => open(href, press) })
  }
  const named =
    (draw: (props: object) => RenderElement) =>
    ({ label, ...rest }: Readonly<Record<string, unknown>>) =>
      draw({ alt: label, ...rest })
  const resolved = { ...table, Button: opening, Image: named(image), Svg: named(svg), Raster: ({ label, ...rest }: Readonly<Record<string, unknown>>) => raster(rest) }
  tableFacts.set(resolved, surface === 'terminal' ? { ...plainTerminal, ...facts } : plainTerminal)
  return resolved
}

export const Box = element('Box')
export const Text = element('Text')
export const Button = element('Button') as unknown as ElementConstructor<ButtonProps>
export const Link = element('Link')
export const Code = element('Code')
export const Markdown = element('Markdown')
export const Input = element('Input')
export const Select = element('Select')
export const Image = element('Image') as unknown as ElementConstructor<ImageProps>
export const Svg = element('Svg') as unknown as ElementConstructor<SvgProps>
export const Raster = element('Raster') as unknown as ElementConstructor<RasterProps>
export const Client = element('Client')

const constructors = { Box, Text, Button, Link, Code, Markdown, Input, Select, Image, Svg, Raster }
