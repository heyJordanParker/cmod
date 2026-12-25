import type { ElementTable, MarkdownProps, PaneOpenArgs, RenderElement, RenderSurface } from '../ui/types.js'
import type { EventInput } from '../harness.js'
import { heldFor } from './holds.js'
import type { ActingAccount, Mod, ModAsk, Surface, Turn } from '../mod.js'
import { browserCommand, isObject } from '../records.js'
import { Person } from '../session/context/turn/message/sender.js'
import { TurnEnd, type Area, type Widget, type WidgetContext, type WidgetInit } from '../ui/areas.js'
import { Box, drawKeyed, drawnAs, drawsFocusable, drawWith, elementData, elementOf, Markdown, personPressed, plainTerminal, Text, type DrawnIn, type Handler } from '../ui/elements.js'
import type { Block, MarkdownPiece, MarkdownReader } from '../ui/markdown.js'
import { resourceHost, type AppRef, type Resource, type ResourceInit } from '../ui/resources.js'
import { checkPane, checkPart, sizeKeys, type OpenOptions, type Pane, type PaneInit, type ScrollOptions, type ScrollTarget, type View, type ViewInit } from '../ui/panes.js'
import { componentOf, nameOf, type Kind, type Style, type StyledAt, type StyleInit } from '../ui/styles.js'
import type { Subscription } from '../utils/subscription.js'
import { messageOf } from '../utils/text.js'
import type { ModSession } from '../harness.js'
import { styleInterface } from './interfaces.js'
import { cmodPluginName, isStillInstalling } from './dependencies.js'
import type { Redraw } from './redraw.js'
import type { Router } from './router.js'
import { readsOf } from './state.js'
import type { Failure } from './toaster.js'

export const partMethods = {
  list: 'cmod:parts',
  draw: 'cmod:draw',
  press: 'cmod:press',
  shown: 'cmod:shown',
  changed: 'cmod:partsChanged',
  stylers: 'cmod:markdownStylers',
  readResource: 'cmod:readResource',
  asked: 'cmod:asked',
} as const

export const stalePress = 'that button drew before the last redraw. Press the one it shows now.'

export type ViewPlace = 'sidebar' | 'settings'

export type WidgetDeclaration = { readonly id: string; readonly title: string; readonly areas: readonly Area[]; readonly place?: NonNullable<WidgetInit['place']> }

export type ViewDeclaration = { readonly id: string; readonly title: string; readonly place: ViewPlace; readonly app?: AppRef }

export type PageDeclaration = { readonly id: string; readonly title: string; readonly app?: AppRef }

export type PartDeclaration = PageDeclaration & { readonly place?: ViewPlace }

export type DrawnRow = 'prompt' | 'notice' | 'commandOutput'

const drawnRows: readonly string[] = ['prompt', 'notice', 'commandOutput']

export type PartList = { readonly widgets: readonly WidgetDeclaration[]; readonly pages: readonly PartDeclaration[]; readonly provides?: readonly string[]; readonly rows?: readonly DrawnRow[]; readonly hearsAsks?: true }

export type PartDraw =
  | { readonly widget: string; readonly area: Area; readonly columns: number; readonly surface: Surface; readonly turn?: Turn }
  | { readonly page: string; readonly params: unknown; readonly columns: number; readonly isFocused: boolean; readonly surface: Surface }
  | ({ readonly markdown: string } & StyledAt)
  | ({ readonly row: DrawnRow; readonly props: Readonly<Record<string, unknown>> } & StyledAt)

export type BorrowedMarkdown = (mod: string, cached: string, input: { readonly markdown: string } & StyledAt, scope: string) => RenderElement | undefined

const unmeasuredColumns = 80

export function viewportColumns(e: EventInput<'ui.render'>): number {
  return e.viewport?.columns ?? unmeasuredColumns
}

export function styledAt(e: EventInput<'ui.render'>, columns = viewportColumns(e)): StyledAt {
  return { surface: e.surface, columns: Math.max(columns, 0) }
}

export async function openLink(claude: ModSession, href: string, surface: RenderSurface): Promise<'opened' | 'copied'> {
  if (surface === 'terminal') {
    const [browser, sshConnection, display, waylandDisplay] = await Promise.all([claude.env.browser(), claude.env.sshConnection(), claude.env.display(), claude.env.waylandDisplay()])
    const os = browser || sshConnection ? '' : (await claude.process.run(['uname', '-s'])).stdout.trim().toLowerCase()
    const command = browserCommand({ os, browser, sshConnection, display, waylandDisplay }, href)
    if (command !== undefined && (await claude.process.run(command)).exitCode === 0) return 'opened'
  }
  const copied = await claude.ui.copy({ text: href, surface })
  if (!copied.isCopied) throw new Error(`cmod could not open ${href} or copy it: ${copied.reason}`)
  return 'copied'
}

export type PartPress = { readonly draw: number; readonly handler: number; readonly args: readonly unknown[] }

export type DrawnTree = { readonly draw: number; readonly tree: unknown }

export type DrawnPart = DrawnTree | { readonly draw: number; readonly app: AppRef }

export type PartRequest =
  | { readonly open: string; readonly params?: unknown; readonly focus?: true }
  | { readonly close: string }
  | { readonly scroll: string; readonly to: ScrollTarget; readonly block?: ScrollOptions['block'] }
  | { readonly focus: string; readonly key: string }
  | { readonly settings: true; readonly tab?: SettingsTab }

export type SettingsTab = 'changelog' | 'permissions'

export type PartsUpdate = { readonly parts?: PartList; readonly redraw?: true; readonly changed?: readonly string[]; readonly isPaced?: true; readonly resources?: readonly string[]; readonly requests?: readonly PartRequest[]; readonly isAsked?: true; readonly isStart?: true }

export type ShownParts = { readonly open: readonly { readonly id: string; readonly params: unknown }[]; readonly shown: string | null; readonly isFocused: boolean; readonly inApps?: readonly string[]; readonly isActive?: boolean; readonly isVisible?: boolean }


type PaneSize = Pick<PaneOpenArgs, 'columns' | 'rows'>

const bullet = '⏺'

function paneSize<State extends object>(pane: PaneInit<State, never>, state: State): PaneSize {
  const size: { columns?: number; rows?: number } = {}
  for (const key of sizeKeys) {
    const wanted = pane[key]
    const value = typeof wanted === 'function' ? wanted(state) : wanted
    if (value === undefined) continue
    if (!Number.isInteger(value) || value <= 0) throw new Error(`the pane "${pane.id}" gets ${key} ${value} from its state. Return a whole number above 0, or undefined for Claude Code's default.`)
    size[key] = value
  }
  return size
}

function times(count: number): string {
  return count === 1 ? '1 time' : `${count} times`
}

function pieceProps(props: object, given: object, isFirst: boolean): object {
  const merged = { ...props, ...given }
  return isFirst || !('isFirstOfReply' in merged) ? merged : { ...merged, isFirstOfReply: false }
}

function laterKeys(key: string | undefined): () => string | undefined {
  let used = 0
  return () => (key === undefined ? undefined : `${key}:${(used += 1)}`)
}

export function inheriting(props: MarkdownProps, draw: (drawn: MarkdownProps) => RenderElement, laterKey = laterKeys(props.key)): (left: MarkdownProps) => RenderElement {
  const { dimColor, onLinkPress, pressableLinks } = props
  const inherited = { ...(dimColor === undefined ? {} : { dimColor }), ...(onLinkPress === undefined ? {} : { onLinkPress }), ...(pressableLinks === undefined ? {} : { pressableLinks }) }
  let isKeyTaken = false
  const keyOf = (left: MarkdownProps) => {
    if (left.key !== undefined) return left.key
    if (isKeyTaken) return laterKey()
    isKeyTaken = true
    return props.key
  }
  return (left) => {
    const key = keyOf(left)
    return draw({ ...inherited, ...(key === undefined ? {} : { key }), ...left })
  }
}

function threw(error: unknown): string {
  return `threw, so Claude Code draws its own: ${messageOf(error)}`
}

type DrawnPiece = { readonly drawing: RenderElement; readonly isClaudesRow: boolean }

type SentDrawing = { readonly draws: readonly number[]; readonly tree: string; readonly render: () => RenderElement | undefined }

async function drawComponent<Given extends object>(
  table: ElementTable,
  draw: (Default: (props: Given & { readonly children?: unknown }) => RenderElement) => RenderElement,
  drawDefault: (given: Given, isClaudesRow: boolean) => Promise<RenderElement>,
  markdown: ((props: MarkdownProps) => RenderElement) | undefined,
  source?: string,
): Promise<DrawnPiece | { readonly failure: string } | undefined> {
  const calls: { readonly given: Given; readonly drawing: RenderElement }[] = []
  let first: RenderElement
  try {
    first = drawWith(
      table,
      () =>
        draw(({ children, ...props }) => {
          const drawing = table.Box({})
          calls.push({ given: props as Given, drawing })
          return drawing
        }),
      markdown,
    )
  } catch (error) {
    return { failure: threw(error) }
  }
  if (calls.length === 0) return { drawing: first, isClaudesRow: false }
  const [only] = calls
  if (source !== undefined && calls.length === 1 && only?.drawing === first && Object.entries(only.given).every(([key, value]) => key === 'source' && value === source)) return undefined
  const whole = calls.findIndex((call) => call.drawing === first)
  const pieces = await Promise.all(calls.map(({ given }, index) => drawDefault(given, index === whole)))
  let used = 0
  let second: RenderElement
  try {
    second = drawWith(table, () => draw(() => pieces[used++] ?? Box({})), markdown)
  } catch (error) {
    return { failure: threw(error) }
  }
  if (used !== pieces.length) return { failure: `used Default ${times(pieces.length)}, then ${times(used)}, so Claude Code draws its own. A render must draw the same for the same props.` }
  return { drawing: second, isClaudesRow: whole >= 0 }
}

function drawPieces(pieces: readonly DrawnPiece[], place: 'pane' | 'opensReply' | 'inReply'): RenderElement {
  const spaced = pieces.map(({ drawing, isClaudesRow }, index) => ((index > 0 || place === 'inReply') && !isClaudesRow ? Box({ marginTop: 1, flexDirection: 'column', children: drawing }) : drawing))
  const column = (drawings: readonly RenderElement[]) => Box({ flexDirection: 'column', children: drawings })
  const [opening, ...rest] = spaced
  if (place !== 'opensReply' || opening === undefined) return column(spaced)
  if (pieces[0]?.isClaudesRow !== true) return Box({ children: [Box({ minWidth: 2, children: Text({ color: 'text', children: bullet }) }), Box({ flexDirection: 'column', flexGrow: 1, children: spaced })] })
  return column([opening, Box({ paddingLeft: 2, children: column(rest) })])
}

export function merged(updates: readonly PartsUpdate[]): PartsUpdate {
  const parts = updates.findLast((update) => update.parts !== undefined)?.parts
  const requests = updates.flatMap((update) => update.requests ?? [])
  const isRedrawn = updates.some((update) => update.redraw === true)
  const changed = [...new Set(updates.flatMap((update) => update.changed ?? []))]
  const resources = [...new Set(updates.flatMap((update) => update.resources ?? []))]
  const isStart = updates.some((update) => update.isStart === true)
  const isPaced = isRedrawn && updates.every((update) => update.redraw !== true || update.isPaced === true)
  return { ...(parts === undefined ? {} : { parts }), ...(isRedrawn ? { redraw: true } : {}), ...(isPaced ? { isPaced: true as const } : {}), ...(changed.length === 0 ? {} : { changed }), ...(resources.length === 0 ? {} : { resources }), ...(requests.length === 0 ? {} : { requests }), ...(isStart ? { isStart } : {}) }
}

type MarkdownRender = {
  readonly Component: (props: object) => RenderElement
  readonly log: (failure: string) => void
}

type AddedPane<State extends object> = { readonly init: PaneInit<State, unknown>; params: unknown }

type AddedPart<State extends object> = { readonly init: ViewInit<State, unknown>; readonly kind: 'view' | 'page'; readonly place: ViewPlace | undefined; params: unknown }

export type UiOptions<State extends object> = {
  readonly name: string
  readonly claude: ModSession
  readonly router: Router
  readonly report: (failure: Failure) => void
  readonly announce: (feature: string) => void
  readonly mod: () => Mod<State>
  readonly borrowed: BorrowedMarkdown
  readonly nextDraw: () => number
  readonly provided: () => readonly string[]
  readonly drawnIn: () => DrawnIn
  readonly rest: Pick<Redraw, 'hold'>
}

export type UiArea<State extends object> = {
  readonly panes: Mod<State>['panes']
  readonly views: Mod<State>['views']
  readonly pages: Mod<State>['pages']
  readonly resources: Mod<State>['resources']
  readonly settings: Mod<State>['settings']
  readonly widgets: Mod<State>['widgets']
  readonly styles: Mod<State>['styles']
  asked<Value>(run: () => Value | Promise<Value>): Promise<Value>
  leavePress(): Promise<void>
  acting(): ActingAccount | undefined
  answerInput<Answer>(run: () => Promise<Answer>, passInput: () => Promise<unknown>): Promise<Answer>
  answer(method: string, input: unknown, caller: string): Promise<{ readonly value: unknown }> | undefined
  markdownIn(table: ElementTable, at: StyledAt): ((props: MarkdownProps) => RenderElement) | undefined
  markdownDrawing(text: string, at: StyledAt): RenderElement
  rowDrawing(input: { readonly row: DrawnRow; readonly props: Readonly<Record<string, unknown>> } & StyledAt): Promise<(() => RenderElement | undefined) | undefined>
  keepReplies(held: (text: string) => Promise<unknown>, isAnyKept: () => Promise<boolean>): void
  restyled(stylers: readonly string[]): void
  drawsOnScreen(): Promise<boolean>
  relisted(): Promise<void>
  onAsk(listener: (asked: ModAsk) => unknown): Subscription
  hearsAsks(): boolean
  heard(asks: readonly ModAsk[]): void
  started(): void
  changed(key?: string): void
  told(): Promise<void>
  restorePanes(): Promise<void>
}

export const keptDrawInputs = 200

const tellGapMs = 100

declare global {
  interface ErrorConstructor {
    stackTraceLimit: number
  }
}

async function agentPressed(run: () => unknown): Promise<unknown> {
  return await run()
}

export function createUi<State extends object>({ name, claude, router, report, announce, mod, borrowed, nextDraw, provided, drawnIn, rest }: UiOptions<State>): UiArea<State> {
  const panes = new Map<string, AddedPane<State>>()
  const paneLogs = new Map<string, (failure: string) => void>()
  const openPanes = new Set<string>()
  const paneStates = new Map<string, { readonly isShown: boolean; readonly isFocused: boolean }>()
  const syncPanes = async () => {
    const listed = new Map((await claude.ui.panes()).map((open) => [open.id, open]))
    for (const id of panes.keys()) {
      const open = listed.get(id)
      if (open?.isPlaced === true) openPanes.add(id)
      else openPanes.delete(id)
      if (open === undefined) paneStates.delete(id)
      else paneStates.set(id, { isShown: open.isShown, isFocused: open.isFocused })
    }
  }
  const readPanes = () => syncPanes().catch((error: unknown) => claude.ui.warn('panes:read', `${name} keeps its panes' open, shown, and focused state from before: ${messageOf(error)}`))
  const requestedSizes = new Map<string, PaneSize>()
  const styles = new Set<string>()
  const styleReads = new Set<string>()
  const paneReads = new Set<string>()
  const markdownRenders = new Map<string, MarkdownRender>()
  const rowRenders = new Map<string, (props: object) => RenderElement>()
  const heldReplies = new Map<(text: string) => Promise<unknown>, () => Promise<boolean>>()
  let read: MarkdownReader | undefined
  let stylers: readonly string[] = []
  let stylersSeen = 0
  let isRouted = false
  let isResizeQueued = false
  const widgets = new Map<string, WidgetInit<State>>()
  const parts = new Map<string, AddedPart<State>>()
  const askListeners = new Set<(asked: ModAsk) => unknown>()
  let shownParts: ShownParts = { open: [], shown: null, isFocused: false }
  const draws = new Map<number, { readonly id: string; readonly handlers: readonly Handler[] }>()
  const latestDraws = new Map<string, Map<string, SentDrawing>>()
  const failedDraws = new Set<string>()
  let beforeStart: PartsUpdate[] | undefined = []
  let askedDepth = 0
  const askedCalls = new Set<Promise<void>>()
  let unheldRequests = 0
  let collected: PartsUpdate[] | undefined
  let collecting = 0
  const pressers: string[] = []
  let handOff: (() => void) | undefined
  let pressLeft: Promise<void> | undefined
  let queued: PartsUpdate[] | undefined
  let isCooling = false
  let queuedWaiters: (() => void)[] = []

  const partList = (): PartList => {
    const provides = [...provided(), ...(markdownRenders.size > 0 ? [styleInterface] : [])]
    const rows = [...new Set([...rowRenders.keys(), ...(heldReplies.size > 0 ? ['commandOutput'] : [])])] as DrawnRow[]
    return {
      widgets: [...widgets.values()].map(({ id, title, areas: listed, place }) => ({ id, title, areas: listed, ...(place === undefined ? {} : { place }) })),
      pages: [...parts.values()].map(({ init, place }) => ({ id: init.id, title: init.title, ...(place === undefined ? {} : { place }), ...(init.app === undefined ? {} : { app: { uri: init.app, fallback: init.fallback } }) })),
      ...(provides.length === 0 ? {} : { provides }),
      ...(rows.length === 0 ? {} : { rows }),
      ...(askListeners.size === 0 ? {} : { hearsAsks: true }),
    }
  }

  const heard = (asks: readonly ModAsk[]) => {
    if (asks.length === 0) return
    claude.clock.after(0, () => {
      for (const asked of asks) for (const listener of askListeners) void Promise.resolve().then(() => listener(asked)).catch((error: unknown) => report({ id: 'ask', message: 'Its onAsk listener failed', error }))
    })
  }

  const hear = (listed: unknown, isRestyled: boolean) => {
    if (!Array.isArray(listed)) return
    const heard = listed.filter((styler): styler is string => typeof styler === 'string' && styler !== name)
    if (!isRestyled && heard.join('\0') === stylers.join('\0')) return
    stylers = heard
    stylersSeen += 1
    if (name === cmodPluginName || panes.size > 0) claude.ui.invalidate('ui.render')
  }

  const treeOf = (render: () => RenderElement | undefined, handlers: Handler[]) => {
    const drawn = render()
    return drawn === undefined ? null : elementData(drawn, (run) => handlers.push(run) - 1)
  }

  const isDrawingChanged = (key: string, inputs: ReadonlyMap<string, SentDrawing>) => {
    const unchanged: (readonly [SentDrawing, Handler[]])[] = []
    for (const sent of inputs.values()) {
      const handlers: Handler[] = []
      try {
        if (JSON.stringify(treeOf(sent.render, handlers)) !== sent.tree) return true
      } catch (error) {
        claude.ui.warn(`drawing:${key}`, `${name}: the ${key} drawing threw, so the cmod plugin asks for it again: ${messageOf(error)}`)
        return true
      }
      unchanged.push([sent, handlers])
    }
    for (const [sent, handlers] of unchanged) {
      const latest = sent.draws.at(-1)
      if (latest !== undefined && draws.has(latest)) draws.set(latest, { id: key, handlers })
    }
    return false
  }

  const changedParts = () => [...latestDraws].filter(([key, inputs]) => key !== 'markdown' && !key.startsWith('row:') && isDrawingChanged(key, inputs)).map(([key]) => key.slice(key.indexOf(':') + 1))

  const withChangedParts = ({ redraw, ...update }: PartsUpdate): PartsUpdate => {
    if (redraw !== true) return update
    const changed = changedParts()
    return changed.length === 0 ? update : { ...update, redraw, changed }
  }

  const tell = async (needed: PartsUpdate, isAsked: boolean) => {
    if (Object.keys(needed).length === 0) return
    const input = { ...needed, ...(isAsked ? { isAsked: true as const } : {}) }
    return claude.cmod.call({ to: cmodPluginName, method: partMethods.changed, input }).then(
      (answer) => {
        if (isAsked && input.requests !== undefined && !(isObject(answer) && answer['isHeld'] === true)) unheldRequests += 1
        if (isObject(answer) && name !== cmodPluginName) hear(answer['stylers'], false)
      },
      (error: unknown) => {
        if (isStillInstalling(cmodPluginName, error)) return
        claude.ui.warn('parts:tell', `${name}: the cmod plugin did not hear about its widgets, views, and pages: ${messageOf(error)}`)
      },
    )
  }

  const tellQueued = async () => {
    const needed = withChangedParts(merged(queued ?? []))
    const waiting = queuedWaiters
    queued = undefined
    queuedWaiters = []
    if (needed.changed !== undefined) {
      isCooling = true
      claude.clock.after(tellGapMs, () => {
        isCooling = false
        if (queued !== undefined) void tellQueued()
      })
    }
    try {
      await tell(needed, false)
    } finally {
      for (const resolve of waiting) resolve()
    }
  }

  let startWaiters: (() => void)[] = []
  const send = (update: PartsUpdate): Promise<void> | undefined => {
    if (collected !== undefined) return void collected.push(update)
    if (beforeStart !== undefined) return void beforeStart.push(update)
    if (askedDepth === 0) {
      const told = new Promise<void>((resolve) => queuedWaiters.push(resolve))
      if (queued !== undefined) queued.push(update)
      else {
        queued = [update]
        if (!isCooling) void Promise.resolve().then(tellQueued)
      }
      return told
    }
    const told = tell(withChangedParts(update), true).finally(() => askedCalls.delete(told))
    askedCalls.add(told)
    return told
  }

  const asked = async <Value>(run: () => Value | Promise<Value>): Promise<Value> => {
    askedDepth += 1
    try {
      const value = await personPressed(run)
      while (askedCalls.size > 0) await Promise.allSettled(askedCalls)
      return value
    } finally {
      askedDepth -= 1
    }
  }

  const collect = async (run: () => unknown): Promise<PartsUpdate> => {
    collecting += 1
    collected ??= []
    const handedOff = new Promise<void>((resolve) => (handOff = resolve))
    try {
      await Promise.race([run(), handedOff])
    } finally {
      collecting -= 1
      handOff = undefined
    }
    const mine = collected
    collected = collecting === 0 ? undefined : []
    return withChangedParts(merged(mine))
  }

  const logOnce = (what: string) => {
    let hasLogged = false
    return (failure: string) => {
      if (!hasLogged) report({ id: `draw:${what}`, message: `The ${what} failed`, description: failure })
      hasLogged = true
    }
  }

  const renderOf = (type: string) => markdownRenders.get(type)

  const drawnBlock = (piece: MarkdownPiece<MarkdownRender>, at: StyledAt, drawClaudes: (part: MarkdownProps) => RenderElement, keyPrefix: string, nestedIn?: { readonly table: ElementTable; readonly markdown: (props: MarkdownProps) => RenderElement }): RenderElement => {
    if ('text' in piece) return drawClaudes({ text: piece.text })
    const { render, props: block } = piece
    const draw = () => drawKeyed(keyPrefix, () => render.Component({ ...block, ...at, Default: ({ source = block.source }: { readonly source?: string }) => drawClaudes({ text: source }) }))
    try {
      return nestedIn === undefined ? draw() : drawWith(nestedIn.table, draw, nestedIn.markdown)
    } catch (error) {
      render.log(threw(error))
      return drawClaudes({ text: block.source })
    }
  }

  const othersFrom =
    (table: ElementTable, at: StyledAt, from: number, unkeyedScope: () => string) =>
    (props: MarkdownProps, laterKey = laterKeys(props.key)): RenderElement => {
      if (from >= stylers.length) return table.Markdown(props)
      const scope = props.key ?? unkeyedScope()
      for (const [index, styler] of stylers.entries()) {
        if (index < from) continue
        const cached = `${stylersSeen}\u0000${at.surface}\u0000${at.columns}\u0000${props.text}`
        const next = othersFrom(table, at, index + 1, unkeyedScope)
        const drawn = drawWith(table, () => borrowed(styler, cached, { markdown: props.text, ...at }, scope), inheriting(props, (part) => next(part, laterKey), laterKey))
        if (drawn !== undefined) return drawn
      }
      return table.Markdown(props)
    }

  const markdownIn = (table: ElementTable, at: StyledAt) => {
    const reader = read
    let unkeyed = 0
    const unkeyedScope = () => String(unkeyed++)
    const others = othersFrom(table, at, 0, unkeyedScope)
    if (reader === undefined) return stylers.length === 0 ? undefined : others
    const styled = (props: MarkdownProps): RenderElement => {
      const pieces = reader(props.text, renderOf)
      if (pieces.every((piece) => 'text' in piece)) return others(props)
      const scope = props.key ?? unkeyedScope()
      const laterKey = laterKeys(props.key)
      const drawClaudes = inheriting(props, (part) => others(part, laterKey), laterKey)
      const drawings = pieces.map((piece, index) => drawnBlock(piece, at, drawClaudes, `${scope}:${index}:`, { table, markdown: inheriting(props, styled, laterKey) }))
      return drawPieces(drawings.map((drawing) => ({ drawing, isClaudesRow: false })), 'pane')
    }
    return styled
  }

  const markdownDrawing = (text: string, at: StyledAt): RenderElement => {
    const pieces = read === undefined ? [] : read(text, renderOf)
    if (pieces.every((piece) => 'text' in piece)) return Markdown({ text })
    return drawnAs(at.surface === 'terminal' ? drawnIn() : plainTerminal, () => drawPieces(pieces.map((piece, index) => ({ drawing: drawnBlock(piece, at, Markdown, `${index}:`), isClaudesRow: false })), 'pane'))
  }

  const routeMarkdown = (createReader: () => MarkdownReader) => {
    if (read !== undefined) return
    const reader = createReader()
    read = reader
    router.add('ui.render', async (e, next) => {
      if (e.component !== 'AssistantMessage') return next(e)
      const pieces = reader(e.props.text, renderOf, e.requestId)
      if (pieces.every((piece) => 'text' in piece)) return next(e)
      const table = claude.ui.resolve(e)
      const nested = markdownIn(table, styledAt(e))
      const drawClaudes = (text: string, isFirst: boolean) => next({ ...e, props: pieceProps(e.props, { text }, isFirst) } as typeof e)
      const drawn = await Promise.all(
        pieces.map(async (piece, index): Promise<DrawnPiece | undefined> => {
          if ('text' in piece) return undefined
          const { render, props: block } = piece
          const component = await drawComponent<{ readonly source?: string }>(
            table,
            (Default) => drawKeyed(`${index}:`, () => render.Component({ ...block, ...styledAt(e), id: e.requestId, Default })),
            ({ source = block.source }, isClaudesRow) => drawClaudes(source, index === 0 && isClaudesRow),
            nested,
            block.source,
          )
          if (component === undefined) return undefined
          if (!('failure' in component)) return component
          render.log(component.failure)
          return undefined
        }),
      )
      const runs: { readonly start: number; end: number; readonly isFirst: boolean }[] = []
      const placed: (DrawnPiece | (typeof runs)[number])[] = []
      pieces.forEach((piece, index) => {
        const own = drawn[index]
        if (own !== undefined) return void placed.push(own)
        const last = runs.at(-1)
        if (last !== undefined && placed.at(-1) === last) return void (last.end = piece.end)
        const run = { start: piece.start, end: piece.end, isFirst: index === 0 }
        runs.push(run)
        placed.push(run)
      })
      const claudes = await Promise.all(runs.map((run) => drawClaudes(e.props.text.slice(run.start, run.end), run.isFirst)))
      const ordered = placed.map((each): DrawnPiece => ('drawing' in each ? each : { drawing: claudes[runs.indexOf(each)] as RenderElement, isClaudesRow: true }))
      return drawWith(table, () => drawPieces(ordered, e.props.isFirstOfReply ? 'opensReply' : 'inReply'))
    })
  }

  const openAt = (pane: PaneInit<State, never>, size: PaneSize, focus?: true) => {
    requestedSizes.set(pane.id, size)
    const { id, title, closeOnEscape, holdToasts } = pane
    return claude.ui.open({ id, title, ...size, ...(closeOnEscape === true ? { closeOnEscape } : {}), ...(holdToasts === true ? { holdToasts } : {}), ...(focus === true ? { focus } : {}) })
  }

  const resize = async (pane: PaneInit<State, never>) => {
    try {
      const size = paneSize(pane, mod().state)
      const requested = requestedSizes.get(pane.id)
      if (requested?.columns === size.columns && requested?.rows === size.rows) return
      await openAt(pane, size)
    } catch (error) {
      claude.ui.warn(`pane:resize:${pane.id}`, `${name}: the ${pane.title} pane kept its size: ${messageOf(error)}`)
    }
  }

  const handle = async (pane: PaneInit<State, never>, handler: string, run: () => unknown) => {
    try {
      await run()
    } catch (error) {
      report({ id: `pane:${pane.id}:${handler}`, message: `The ${pane.title} pane's ${handler} threw`, error })
    }
  }

  const routePanes = () => {
    if (isRouted) return
    isRouted = true
    router.add('ui.render', (e, next) => {
      const added = panes.get(e.requestId)
      if (added === undefined || e.component !== 'Pane') return next(e)
      const { init } = added
      openPanes.add(init.id)
      paneStates.set(init.id, { isShown: true, isFocused: e.props.isFocused })
      void readPanes()
      const table = claude.ui.resolve(e)
      try {
        const [drawn, reads] = readsOf(() => drawWith(table, () => init.render(mod(), { ...e.props, surface: e.surface, params: added.params }), markdownIn(table, styledAt(e, e.props.bodyColumns))))
        for (const read of reads) paneReads.add(read)
        return drawn
      } catch (error) {
        paneLogs.get(init.id)?.(`threw: ${messageOf(error)}`)
        return drawWith(table, () => Text({ color: 'error', children: `The ${init.title} pane could not draw: ${messageOf(error)}` }))
      }
    })
    router.add('ui.scroll', async (e, next) => {
      const init = panes.get(e.requestId)?.init
      const moved = await next(e)
      if (init?.onScroll === undefined || e.component !== 'Pane' || moved.deny !== undefined) return moved
      await handle(init, 'onScroll', () => init.onScroll?.(mod(), e))
      return moved
    })
    router.add('ui.close', async (e, next) => {
      openPanes.delete(e.id)
      paneStates.delete(e.id)
      const closed = await next(e)
      await readPanes()
      const init = panes.get(e.id)?.init
      if (init?.onClose !== undefined) await handle(init, 'onClose', () => init.onClose?.(mod(), e))
      return closed
    })
  }

  const scrollIn = (id: string, target: ScrollTarget, options?: ScrollOptions) =>
    claude.ui.scroll({ to: target, in: id, ...(options?.block === undefined ? {} : { block: options.block }) }).then(({ deny }) => {
      if (deny !== undefined) throw new Error(`${name}: Claude Code did not scroll ${id}: ${deny}`)
    })

  const addPane = <Params>(init: PaneInit<State, Params>): Pane<Params> => {
    checkPane(name, init, panes.has(init.id) ? 'pane' : undefined)
    const added: AddedPane<State> = { init, params: undefined }
    panes.set(init.id, added)
    paneLogs.set(init.id, logOnce(`${init.title} pane`))
    announce(`the ${init.title} pane`)
    routePanes()
    const sized = init as unknown as PaneInit<State, never>
    const pane: Pane<Params> = {
      id: init.id,
      get isOpen() {
        return openPanes.has(init.id)
      },
      get isShown() {
        return paneStates.get(init.id)?.isShown ?? false
      },
      get isFocused() {
        return paneStates.get(init.id)?.isFocused ?? false
      },
      get params() {
        return added.params as Params | undefined
      },
      async open(...[options]: [OpenOptions<Params>?]) {
        if (options !== undefined && 'params' in options) added.params = options.params
        const { isPlaced } = await openAt(sized, paneSize(sized, mod().state), options?.focus)
        if (isPlaced) openPanes.add(init.id)
        await syncPanes()
        claude.ui.invalidate('ui.render')
      },
      async close() {
        await claude.ui.close({ id: init.id })
        openPanes.delete(init.id)
        paneStates.delete(init.id)
        await syncPanes()
      },
      toggle: (options) => (openPanes.has(init.id) ? pane.close() : (pane.open as (options?: OpenOptions<Params>) => Promise<void>)(options as OpenOptions<Params>)),
      scrollTo: (target, options) => scrollIn(init.id, target, options),
      async focus(key) {
        const { deny } = await claude.ui.focus({ requestId: init.id, key })
        if (deny !== undefined) throw new Error(`${name}: Claude Code did not focus "${key}" in the ${init.title} pane: ${deny}`)
      },
      remove() {
        if (panes.get(init.id) !== added) return
        panes.delete(init.id)
        paneLogs.delete(init.id)
        if (openPanes.has(init.id)) void claude.ui.close({ id: init.id }).catch((error: unknown) => claude.ui.warn(`pane:close:${init.id}`, `${name}: the ${init.title} pane stayed open: ${messageOf(error)}`))
        openPanes.delete(init.id)
        paneStates.delete(init.id)
      },
    }
    return pane
  }

  const openEntry = (id: string) => shownParts.open.find((each) => each.id === id)

  const takenBy = (id: string) => (widgets.has(id) ? 'widget' : parts.get(id)?.kind)

  const addPart = <Params>(kind: AddedPart<State>['kind'], init: ViewInit<State, Params>, place?: ViewPlace): View<Params> => {
    checkPart(name, kind, init.id, init.title, takenBy(init.id))
    const added: AddedPart<State> = { init, kind, place, params: undefined }
    const key = `${kind}:${init.id}`
    let requested: readonly [since: ShownParts, isOpen: boolean] | undefined
    parts.set(init.id, added)
    announce(place === 'settings' ? `the ${init.title} view in Settings` : `the ${init.title} ${kind}`)
    void send({ parts: partList() })
    const part: View<Params> = {
      id: init.id,
      get isOpen() {
        if (requested?.[0] === shownParts) return requested[1]
        return place === 'settings' ? shownParts.shown === init.id : openEntry(init.id) !== undefined
      },
      get isShown() {
        return [shownParts.shown, ...(shownParts.inApps ?? [])].includes(init.id)
      },
      get isFocused() {
        return shownParts.shown === init.id && shownParts.isFocused
      },
      get params() {
        return (openEntry(init.id)?.params ?? added.params) as Params | undefined
      },
      async open(...[options]: [OpenOptions<Params>?]) {
        if (options !== undefined && 'params' in options) added.params = options.params
        requested = [shownParts, true]
        await send({ requests: [{ open: init.id, ...(added.params === undefined ? {} : { params: added.params }), ...(options?.focus === true ? { focus: true } : {}) }] })
      },
      toggle: (options) => (part.isOpen ? part.close() : (part.open as (options?: OpenOptions<Params>) => Promise<void>)(options as OpenOptions<Params>)),
      close: async () => {
        requested = [shownParts, false]
        await send({ requests: [{ close: init.id }] })
      },
      scrollTo: async (target, options) => {
        await send({ requests: [{ scroll: init.id, to: target, ...(options?.block === undefined ? {} : { block: options.block }) }] })
      },
      focus: async (focused) => {
        const latest = [...(latestDraws.get(key)?.values() ?? [])].at(-1)
        if (latest === undefined || !drawsFocusable(treeOf(latest.render, []), focused)) throw new Error(`${name}: the ${init.title} ${kind} draws no Button, Input, or Select with the key "${focused}".`)
        await send({ requests: [{ focus: init.id, key: focused }] })
      },
      remove() {
        if (parts.get(init.id) !== added) return
        parts.delete(init.id)
        forgetDraws(key)
        void send({ parts: partList(), requests: [{ close: init.id }] })
      },
    }
    return part
  }

  const resources = new Map<string, ResourceInit>()

  const addResource = (init: ResourceInit): Resource => {
    if (!init.uri.startsWith(`ui://${name}/`)) throw new Error(`mod.resources.add takes a ui://${name}/ uri of this mod, got ${init.uri}.`)
    if (resources.has(init.uri)) throw new Error(`${name}: the resource ${init.uri} is already added. Add each uri once.`)
    resources.set(init.uri, init)
    return {
      changed() {
        if (resources.get(init.uri) === init) void send({ resources: [init.uri] })
      },
      dispose() {
        if (resources.get(init.uri) === init) resources.delete(init.uri)
      },
    }
  }

  const addWidget = (init: WidgetInit<State>): Widget => {
    checkPart(name, 'widget', init.id, init.title, takenBy(init.id))
    widgets.set(init.id, init)
    announce(`the ${init.title} widget`)
    void send({ parts: partList() })
    return {
      id: init.id,
      remove() {
        if (widgets.get(init.id) !== init) return
        widgets.delete(init.id)
        forgetDraws(`widget:${init.id}`)
        void send({ parts: partList() })
      },
    }
  }

  const addStyle = <K extends Kind>({ kind, render }: StyleInit<K, State>): Style => {
    const markdown: Block | undefined = typeof kind === 'string' ? undefined : kind
    const component = componentOf(kind)
    if (markdown === undefined && component === undefined) throw new Error(`${name}: ${String(kind)} is not a kind styles.add draws, such as ToolCall or CodeBlock.`)
    const feature = `the style of ${nameOf(kind)}`
    if (styles.has(feature)) throw new Error(`${name}: ${feature} is already added. Add one style per kind.`)
    styles.add(feature)
    announce(feature)
    const Component = (props: object) => {
      const [drawn, reads] = readsOf(() => render(mod(), props as never))
      for (const read of reads) styleReads.add(read)
      return drawn
    }
    const stop = (subscription?: Subscription) => () => {
      subscription?.remove()
      if (markdown !== undefined && markdownRenders.delete(markdown.markdown)) void send({ parts: partList() })
      if (typeof kind === 'string' && drawnRows.includes(kind) && rowRenders.delete(kind)) void send({ parts: partList() })
      styles.delete(feature)
      claude.ui.invalidate('ui.render')
    }
    if (markdown !== undefined) {
      markdownRenders.set(markdown.markdown, { Component, log: logOnce(`${nameOf(kind)} style`) })
      routeMarkdown(markdown.createReader)
      void send({ parts: partList() })
      return { kind, remove: stop() }
    }
    const log = logOnce(`${nameOf(kind)} style`)
    if (typeof kind === 'string' && drawnRows.includes(kind)) {
      rowRenders.set(kind, Component)
      void send({ parts: partList() })
    }
    const drawing = router.add('ui.render', async (e, next) => {
      if (e.component !== component) return next(e)
      const table = claude.ui.resolve(e)
      const drawn = await drawComponent(
        table,
        (Default) => Component({ ...e.props, ...styledAt(e), id: e.requestId, Default }),
        (given, isClaudesRow) => next({ ...e, props: pieceProps(e.props, given, isClaudesRow) } as typeof e),
        markdownIn(table, styledAt(e)),
      )
      if (drawn === undefined) return next(e)
      if ('failure' in drawn) {
        log(drawn.failure)
        return next(e)
      }
      if (e.component !== 'AssistantMessage') return drawn.drawing
      return drawWith(table, () => drawPieces([drawn], e.props.isFirstOfReply ? 'opensReply' : 'inReply'))
    })
    return { kind, remove: stop(drawing) }
  }

  const forgetDraws = (key: string) => {
    for (const kept of latestDraws.get(key)?.values() ?? []) for (const draw of kept.draws) draws.delete(draw)
    latestDraws.delete(key)
  }

  const drawPart = (key: string, title: string, input: PartDraw, render: () => RenderElement | undefined, drawFailure: (error: unknown) => RenderElement | undefined = () => undefined): DrawnPart => {
    let handlers: Handler[] = []
    let tree: unknown
    try {
      tree = treeOf(render, handlers)
      failedDraws.delete(key)
    } catch (error) {
      if (!failedDraws.has(key)) report({ id: key, message: `The ${title} could not draw`, error })
      failedDraws.add(key)
      handlers = []
      tree = treeOf(() => drawFailure(error), handlers)
    }
    const number = nextDraw()
    const inputs = latestDraws.get(key) ?? new Map<string, SentDrawing>()
    latestDraws.set(key, inputs)
    const drawnFor = JSON.stringify('turn' in input ? { ...input, turn: input.turn.prompt.id } : input)
    const earlier = inputs.get(drawnFor)?.draws ?? []
    const kept = [...earlier, number].slice(-2)
    for (const draw of earlier) if (!kept.includes(draw)) draws.delete(draw)
    inputs.delete(drawnFor)
    inputs.set(drawnFor, { draws: kept, tree: JSON.stringify(tree), render })
    const [oldest] = inputs
    if (inputs.size > keptDrawInputs && oldest !== undefined) {
      for (const draw of oldest[1].draws) draws.delete(draw)
      inputs.delete(oldest[0])
    }
    draws.set(number, { id: key, handlers })
    return { draw: number, tree }
  }

  const rowDrawing = async ({ row, props, surface, columns }: { readonly row: DrawnRow; readonly props: Readonly<Record<string, unknown>> } & StyledAt): Promise<(() => RenderElement | undefined) | undefined> => {
    if (row === 'commandOutput' && typeof props['text'] === 'string') {
      for (const held of heldReplies.keys()) {
        const data = await held(props['text'])
        if (data !== undefined) return () => elementOf(data, `${name}/command:`, () => undefined) as RenderElement
      }
    }
    const Component = rowRenders.get(row)
    return Component === undefined ? undefined : () => Component({ ...props, surface, columns, id: '', Default: () => undefined })
  }

  const drawRow = async (input: Extract<PartDraw, { readonly row: DrawnRow }>): Promise<DrawnPart | null> => {
    const render = await rowDrawing(input)
    return render === undefined ? null : drawPart(`row:${input.row}`, `${input.row} style`, input, render)
  }

  const refuseApp = (): never => {
    throw new Error("An app shows only its own mod's ui:// resources.")
  }

  const appDraws = new Map<string, number>()

  const drawnApp = (app: AppRef, key: string): DrawnPart => {
    const number = appDraws.get(key) ?? nextDraw()
    appDraws.set(key, number)
    return { draw: number, app }
  }

  const draw = (input: Exclude<PartDraw, { readonly row: DrawnRow }>): DrawnPart | null => {
    if ('markdown' in input) return drawPart('markdown', 'markdown style', input, () => markdownDrawing(input.markdown, { surface: input.surface, columns: input.columns }))
    if ('page' in input) {
      const { page, ...props } = input
      const added = parts.get(page)
      if (added === undefined) throw new Error(`${name} has no view or page ${page}.`)
      const title = `${added.init.title} ${added.kind}`
      const { init } = added
      if (init.app !== undefined && resourceHost(init.app) === name) return drawnApp({ uri: init.app, fallback: init.fallback }, `${added.kind}:${page}`)
      const render = init.app === undefined ? () => init.render(mod(), props) : refuseApp
      return drawPart(`${added.kind}:${page}`, title, input, render, (error) => Text({ color: 'error', children: `The ${title} could not draw: ${messageOf(error)}` }))
    }
    const { widget: id, turn, ...given } = input
    const widget = widgets.get(id)
    if (widget === undefined || !widget.areas.includes(given.area)) return null
    const context = (given.area === TurnEnd && turn !== undefined ? { ...given, turn } : given) as WidgetContext
    return drawPart(`widget:${id}`, `${widget.title} widget`, input, () => widget.render(mod(), context))
  }

  const press = async ({ draw: drawn, handler, args }: PartPress, caller: string): Promise<PartsUpdate | null> => {
    const known = draws.get(drawn)
    const run = known?.handlers[handler]
    if (known === undefined || run === undefined) throw new Error(`${name}: ${stalePress}`)
    if (caller !== cmodPluginName && known.id !== 'markdown') throw new Error(`${name}: ${caller} pressed a button only the cmod plugin draws.`)
    const pressed = async () => {
      const last = args.at(-1)
      const presser = isObject(last) && typeof last['account'] === 'string' ? last['account'] : Person
      pressers.push(presser)
      try {
        await (presser === Person ? personPressed : agentPressed)(() => run(...args))
      } catch (error) {
        report({ id: known.id, message: 'Its button failed', error, isCritical: true })
      } finally {
        pressers.splice(pressers.lastIndexOf(presser), 1)
      }
    }
    if (caller === cmodPluginName) return collect(pressed)
    await pressed()
    return null
  }

  return {
    panes: { add: addPane },
    views: { add: (init) => addPart('view', init, 'sidebar') },
    pages: { add: (init) => addPart('page', init) },
    resources: { add: addResource },
    settings: {
      add: (init) => addPart('view', init, 'settings'),
      open: async () => {
        await send({ requests: [{ settings: true }] })
      },
    },
    widgets: { add: addWidget },
    styles: { add: addStyle },
    asked,
    async leavePress() {
      if (handOff !== undefined) {
        const release = handOff
        handOff = undefined
        pressLeft = new Promise<void>((resolve) => claude.clock.after(0, () => resolve((pressLeft = undefined))))
        release()
      }
      await pressLeft
    },
    acting() {
      let running = [...new Set(askedDepth > 0 ? [...pressers, Person] : pressers)]
      if (running.length > 1) {
        const limit = Error.stackTraceLimit
        Error.stackTraceLimit = Infinity
        const { stack = '' } = new Error()
        Error.stackTraceLimit = limit
        running = stack.includes(agentPressed.name) ? running.filter((actor) => actor !== Person) : stack.includes(personPressed.name) ? [Person] : []
      }
      const [actor, another] = running
      if (!actor || another) return undefined
      return { account: actor, ...(actor === Person && { by: 'press' as const }) }
    },
    async answerInput(run, passInput) {
      const before = unheldRequests
      const answer = await asked(run)
      if (unheldRequests > before) await passInput()
      return answer
    },
    answer(method, input, caller) {
      const isMarkdown = method === partMethods.draw && isObject(input) && typeof input['markdown'] === 'string'
      if (caller !== cmodPluginName && !isMarkdown && method !== partMethods.press) return undefined
      if (method === partMethods.list) return Promise.resolve({ value: partList() })
      if (method === partMethods.draw) {
        const asked = input as PartDraw
        if ('row' in asked) return drawRow(asked).then((value) => ({ value }))
        const drawn = 'widget' in asked ? `the ${asked.widget} widget` : 'page' in asked ? `the ${asked.page} page` : 'a markdown style'
        return Promise.resolve().then(() => ({ value: heldFor(claude.ui, name, `drawing ${drawn}`, () => draw(asked)) }))
      }
      if (method === partMethods.press) return press(input as PartPress, caller).then((value) => ({ value }))
      if (method === partMethods.shown) {
        shownParts = input as ShownParts
        return Promise.resolve({ value: null })
      }
      if (method === partMethods.readResource) {
        const uri = isObject(input) ? input['uri'] : undefined
        const resource = typeof uri === 'string' ? resources.get(uri) : undefined
        if (typeof uri !== 'string' || resource === undefined) return Promise.reject(new Error(`${name} has no resource ${String(uri)}.`))
        return Promise.resolve()
          .then(() => resource.read(uri))
          .then((value) => ({ value }))
      }
      if (method === partMethods.asked) {
        heard([input as ModAsk])
        return Promise.resolve({ value: null })
      }
      if (method === partMethods.stylers) {
        hear(input, true)
        return Promise.resolve({ value: null })
      }
      return undefined
    },
    markdownIn,
    markdownDrawing,
    rowDrawing,
    keepReplies(held, isAnyKept) {
      heldReplies.set(held, isAnyKept)
      void send({ parts: partList() })
    },
    restyled: (stylers) => hear(stylers, true),
    drawsOnScreen: async () => name === cmodPluginName || styles.size > 0 || panes.size > 0 || (await Promise.all([...heldReplies.values()].map((isAnyKept) => isAnyKept()))).includes(true),
    told: async () => {
      if (queued === undefined) return
      isCooling = false
      await tellQueued()
    },
    relisted() {
      const isStarting = beforeStart !== undefined
      const told = send({ parts: partList() })
      return isStarting ? new Promise<void>((resolve) => startWaiters.push(resolve)) : (told ?? Promise.resolve())
    },
  onAsk(listener) {
      askListeners.add(listener)
      if (askListeners.size === 1) void send({ parts: partList() })
      return {
        remove: () => {
          if (askListeners.delete(listener) && askListeners.size === 0) void send({ parts: partList() })
        },
      }
    },
    hearsAsks: () => askListeners.size > 0,
    heard,
    started() {
      const held = merged(beforeStart ?? [])
      beforeStart = undefined
      const waiting = startWaiters
      startWaiters = []
      void Promise.resolve(send({ ...held, parts: partList(), isStart: true })).finally(() => {
        for (const resolve of waiting) resolve()
      })
    },
    changed(key) {
      if (widgets.size > 0 || parts.size > 0) rest.hold('parts:redraw', (wasHeld) => void send({ redraw: true, ...(wasHeld ? { isPaced: true as const } : {}) }))
      const isDrawnFrom = key === undefined ? openPanes.size > 0 || styles.size > 0 : (openPanes.size > 0 && paneReads.has(key)) || (styles.size > 0 && styleReads.has(key))
      if (isDrawnFrom) claude.ui.invalidate('ui.render')
      if (openPanes.size === 0 || isResizeQueued) return
      isResizeQueued = true
      void Promise.resolve().then(() => {
        isResizeQueued = false
        for (const { init } of panes.values()) {
          if (openPanes.has(init.id)) void resize(init)
        }
      })
    },
    async restorePanes() {
      if (panes.size > 0) await syncPanes()
    },
  }
}
