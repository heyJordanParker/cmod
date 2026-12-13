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

export type Fallback = { readonly fallback?: RenderElement | 'drop' }
export type BoxProps = ClaudeBoxProps & Fallback
export type TextProps = ClaudeTextProps & Fallback
export type CodeProps = ClaudeCodeProps & Fallback
export type MarkdownProps = ClaudeMarkdownProps & Fallback
export type InputProps = ClaudeInputProps & Fallback
export type SelectProps = ClaudeSelectProps & Fallback
export type ImageProps = Omit<ClaudeImageProps, 'alt'> & { readonly label: string } & Fallback
export type SvgProps = Omit<ClaudeSvgProps, 'alt'> & { readonly label: string } & Fallback
export type RasterProps = ClaudeRasterProps & { readonly label: string } & Fallback
export type ClientProps = ClaudeClientProps
export type Color = ClaudeColor
export type Press = Omit<UiPressArgument, 'surface'> & { readonly surface: Surface }

export type ButtonProps = Omit<ClaudeButtonProps, 'onPress'> & Fallback & ({ readonly onPress: (press: Press) => void; readonly href?: never } | { readonly href: string; readonly onPress?: never })

type Terminal = Elements['terminal'] & Elements['desktop']

type CompletedTable = Partial<Record<ElementName, (props: object) => RenderElement>>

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
    return bounded(current, built(current, draw()), () => undefined) as Drawn
  } finally {
    drawing = outer
  }
}

function element<Name extends keyof Terminal & ElementName>(name: Name): Terminal[Name] {
  return (props: object) => elementNamed(name, props)
}

const missing = Symbol('kinds the renderer does not draw')

const dropped = Symbol('an element its fallback dropped')

type Missing = { readonly [missing]: readonly string[] }

const isMissing = (value: unknown): value is Missing => typeof value === 'object' && value !== null && missing in value

function missingIn(value: unknown): readonly string[] {
  if (Array.isArray(value)) return value.flatMap(missingIn)
  return isMissing(value) ? value[missing] : []
}

function instead(current: Drawing, kinds: readonly string[], fallback: unknown): RenderElement {
  if (fallback === 'drop') return dropped as unknown as RenderElement
  if (fallback === undefined) return { [missing]: kinds } satisfies Missing as unknown as RenderElement
  return built(current, fallback) as RenderElement
}

const boundary = 'part boundary'

type Boundary = { readonly children: unknown; readonly onMissing: (kinds: readonly string[]) => void }

function bounded(current: Drawing, drawn: unknown, onMissing: Boundary['onMissing']): RenderElement {
  const kinds = missingIn(drawn)
  if (kinds.length === 0 && drawn !== dropped) return drawn as RenderElement
  if (kinds.length > 0) onMissing([...new Set(kinds)])
  return build(current, 'Box', {})
}

export function withinPart(element: RenderElement, onMissing: Boundary['onMissing']): RenderElement {
  return drawing === undefined ? ({ [unbuilt]: { name: boundary, props: { children: element, onMissing } satisfies Boundary } } satisfies Unbuilt as unknown as RenderElement) : bounded(drawing, element, onMissing)
}

function build(current: Drawing, name: string, props: object): RenderElement {
  if (name === boundary) return bounded(current, built(current, (props as Boundary).children), (props as Boundary).onMissing)
  const lower = lowerings.get(name)
  if (lower !== undefined) return lower(props)
  const { fallback, ...rest } = props as { readonly fallback?: unknown }
  const draw = current.table[name as ElementName]
  if (draw === undefined && !(name === 'Markdown' && current.markdown !== undefined)) return instead(current, [name], fallback)
  const ready = 'children' in rest ? { ...rest, children: built(current, rest.children) } : rest
  const kinds = 'children' in ready ? missingIn(ready.children) : []
  if (kinds.length > 0) return instead(current, kinds, fallback)
  if (name === 'Markdown' && current.markdown !== undefined) return current.markdown(ready as MarkdownProps)
  return (draw as (props: object) => RenderElement)(ready)
}

function built(current: Drawing, value: unknown): unknown {
  if (Array.isArray(value)) return value.map((child: unknown) => built(current, child)).filter((child) => child !== dropped)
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
    if (name === boundary) return elementData((props as Boundary).children, numberOf)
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
  const opening = (draw: (props: object) => RenderElement) => (props: Readonly<Record<string, unknown>>) => {
    const { href, ...rest } = props
    if (typeof href !== 'string') return draw(props)
    const { label, children } = rest
    const hasChildren = children !== undefined && !(Array.isArray(children) && children.length === 0)
    if (surface !== 'terminal' && href.startsWith('https:') && link !== undefined) return link({ href, ...(typeof label === 'string' ? { label } : {}), ...(hasChildren ? { children } : {}) })
    return draw({ ...rest, onPress: (press: UiPressArgument) => open(href, press) })
  }
  const named =
    (draw: (props: object) => RenderElement) =>
    ({ label, ...rest }: Readonly<Record<string, unknown>>) =>
      draw({ alt: label, ...rest })
  const resolved = {
    ...table,
    ...(button === undefined ? {} : { Button: opening(button) }),
    ...(image === undefined ? {} : { Image: named(image) }),
    ...(svg === undefined ? {} : { Svg: named(svg) }),
    ...(raster === undefined ? {} : { Raster: ({ label, ...rest }: Readonly<Record<string, unknown>>) => raster(rest) }),
  }
  tableFacts.set(resolved, surface === 'terminal' ? { ...plainTerminal, ...facts } : plainTerminal)
  return resolved
}

export const Box = element('Box') as unknown as ElementConstructor<BoxProps>
export const Text = element('Text') as unknown as ElementConstructor<TextProps>
export const Button = element('Button') as unknown as ElementConstructor<ButtonProps>
export const Link = element('Link')
export const Code = element('Code') as unknown as ElementConstructor<CodeProps>
export const Markdown = element('Markdown') as unknown as ElementConstructor<MarkdownProps>
export const Input = element('Input') as unknown as ElementConstructor<InputProps>
export const Select = element('Select') as unknown as ElementConstructor<SelectProps>
export const Image = element('Image') as unknown as ElementConstructor<ImageProps>
export const Svg = element('Svg') as unknown as ElementConstructor<SvgProps>
export const Raster = element('Raster') as unknown as ElementConstructor<RasterProps>
export const Client = element('Client')

const constructors = { Box, Text, Button, Link, Code, Markdown, Input, Select, Image, Svg, Raster }
