import type { RenderComponent, RenderElement } from '../ui/types.js'
import type { ModAsk, Surface } from '../mod.js'
import { finishStepsMethod, isObject } from '../records.js'
import type { TurnData } from '../session/conversation.js'
import { Dashboard, TurnEnd, type Area } from '../ui/areas.js'
import { appPlaceholder, Box, elementData, elementOf, Markdown, markdownText, Text, withMarkdownDrawn, type Handler, type MarkdownProps } from '../ui/elements.js'
import { resourceHost, type AppRef } from '../ui/resources.js'
import type { StyledAt } from '../ui/styles.js'
import { listed, messageOf } from '../utils/text.js'
import type { ModSession, Timer } from '../harness.js'
import { closeStepMethod, cmodPluginName, drawStepMethod, isNotInstalled, isStillInstalling, isUnanswered, modFinishStepsMethod, needsReloadMethod, openStepsMethod, pressStepMethod } from './dependencies.js'
import { installView } from './installer.js'
import { insideData, refusal } from './drawing-rules.js'
import { styleInterface, uiParts, type Implementation } from './interfaces.js'
import type { Router } from './router.js'
import { partMethods, stalePress, type DrawnPart, type DrawnRow, type UiArea, type PageDeclaration, type PartPress, type PartRequest, type PartsUpdate, type ShownParts, type ViewDeclaration, type WidgetDeclaration } from './ui.js'
import { areaComponents, widgetsOf, type Widgets } from './widgets.js'

export type DrawnParts = {
  fill(mod: string, cached: string, input: Readonly<Record<string, unknown>>, name: string): Promise<boolean> | undefined
  element(mod: string, cached: string, keyPrefix: string, name: string, reportId: string): RenderElement | null | undefined
  failure(mod: string, cached: string): string | undefined
  emptyReason(mod: string, cached: string): EmptyReason
  app(mod: string, cached: string): AppRef | undefined
  forget(mod: string, ids?: readonly string[]): void
  refill(mod: string): Promise<Redraw>
}

export type EmptyReason = { readonly kind: 'waiting' | 'installing' | 'null' | 'failed' } | { readonly kind: 'refused'; readonly rule: string }

type Drawn = { readonly data: DrawnPart | null; readonly failure?: string; readonly refusal?: string; readonly isInstalling?: true; readonly generation: number }

function componentOf(input: Readonly<Record<string, unknown>>): RenderComponent {
  if (input['turn'] !== undefined) return 'TurnDuration'
  const area = input['area']
  return typeof area === 'string' && area in areaComponents ? areaComponents[area as Area] : 'Pane'
}

function componentsOf(inputs: readonly Readonly<Record<string, unknown>>[]): RenderComponent[] {
  return [...new Set(inputs.map(componentOf))]
}

function partOf(input: Readonly<Record<string, unknown>>): string | undefined {
  const id = input['widget'] ?? input['page']
  return typeof id === 'string' ? id : undefined
}

const layoutInputs = new Set(['columns', 'isFocused', 'surface'])

function shownAs(mod: string, input: Readonly<Record<string, unknown>>): string {
  const part = Object.entries(input)
    .filter(([key]) => !layoutInputs.has(key))
    .map(([key, value]) => [key, key === 'turn' && isObject(value) && isObject(value['prompt']) ? value['prompt']['id'] : value])
  return `${mod}\u0000${JSON.stringify(part)}`
}

const keptDrawings = 200

const treeOf = (data: DrawnPart | null | undefined) => (data === null || data === undefined ? undefined : 'tree' in data ? data.tree : data.app)

export type Redraw = 'everything' | readonly RenderComponent[]

const refilledParts = 20

function remember<Value>(kept: Map<string, Value>, key: string, value: Value): void {
  kept.delete(key)
  kept.set(key, value)
  const [oldest] = kept.keys()
  if (kept.size > keptDrawings && oldest !== undefined) kept.delete(oldest)
}

export function drawnParts({ claude, report, press }: { readonly claude: ModSession; readonly report: (id: string, message: string, error: unknown) => void; readonly press: (mod: string, press: PartPress) => void }): DrawnParts {
  const drawn = new Map<string, Drawn>()
  const drawing = new Map<string, Promise<boolean>>()
  const shownBy = new Map<string, string>()
  const lastGood = new Map<string, DrawnPart>()
  const generations = new Map<string, number>()
  let forgotten = 0
  const keyOf = (mod: string, cached: string) => `${mod}\u0000${cached}`
  const generationOf = (mod: string, part: string | undefined) => Math.max(generations.get(mod) ?? 0, part === undefined ? 0 : (generations.get(keyOf(mod, part)) ?? 0))
  const toldRefusals = new Set<string>()
  const asked = new Map<string, { readonly mod: string; readonly cached: string; readonly input: Readonly<Record<string, unknown>>; readonly name: string }>()
  const unanswered = new Set<string>()

  const draw = (mod: string, cached: string, input: Readonly<Record<string, unknown>>, name: string, isRefill: boolean): Promise<boolean> | undefined => {
    const key = keyOf(mod, cached)
    const part = partOf(input)
    const shown = shownAs(mod, input)
    remember(shownBy, key, shown)
    remember(asked, key, { mod, cached, input, name })
    const generation = generationOf(mod, part)
    if (drawn.get(key)?.generation === generation) return undefined
    const keep = (data: DrawnPart | null, failure?: string, isInstalling = false): boolean => {
      const before = drawn.get(key)
      const isChanged = before === undefined || before.failure !== failure || JSON.stringify(treeOf(before.data)) !== JSON.stringify(treeOf(data))
      const rule = data === null || !('tree' in data) ? undefined : refusal(data.tree, insideData)
      const told = `${mod}\u0000${part ?? ''}\u0000${rule}`
      if (rule !== undefined && !toldRefusals.has(told)) {
        toldRefusals.add(told)
        report(`refused:${mod}/${part ?? 'markdown'}`, `${name} drew what Claude Code refuses`, new Error(rule))
      }
      remember(drawn, key, { data, ...(failure === undefined ? {} : { failure }), ...(rule === undefined ? {} : { refusal: rule }), ...(isInstalling ? { isInstalling: true as const } : {}), generation })
      if (data !== null && rule === undefined) remember(lastGood, shown, data)
      if (generationOf(mod, part) !== generation) claude.ui.invalidate('ui.render')
      return isChanged
    }
    const pending =
      drawing.get(key) ??
      claude.cmod
        .call({ to: mod, method: partMethods.draw, input })
        .then(
          (data) => (unanswered.delete(key), keep((data ?? null) as DrawnPart | null)),
          (error: unknown) => {
            if (isStillInstalling(mod, error)) return keep(drawn.get(key)?.data ?? null, undefined, true)
            if (isRefill && isUnanswered(error)) return true
            if (!isUnanswered(error)) {
              report(`draw:${mod}`, `${name} drew nothing`, error)
              return keep(drawn.get(key)?.data ?? null, messageOf(error))
            }
            if (!unanswered.has(key)) report(`draw:${mod}`, `${name} drew nothing`, error)
            unanswered.add(key)
            return false
          },
        )
        .finally(() => drawing.delete(key))
    drawing.set(key, pending)
    return pending
  }

  const fill: DrawnParts['fill'] = (mod, cached, input, name) => draw(mod, cached, input, name, false)

  return {
    fill,
    element(mod, cached, keyPrefix, name, reportId) {
      const key = keyOf(mod, cached)
      const entry = drawn.get(key)
      const shown = shownBy.get(key) ?? ''
      if (entry !== undefined) remember(drawn, key, entry)
      const data = entry !== undefined && entry.data !== null && entry.refusal === undefined ? entry.data : lastGood.get(shown)
      if (data === undefined || !('tree' in data)) return undefined
      remember(lastGood, shown, data)
      if (data.tree === null) return null
      try {
        return elementOf(data.tree, keyPrefix, (handler, args) => press(mod, { draw: data.draw, handler, args })) as RenderElement
      } catch (error) {
        report(reportId, `${name} could not draw`, error)
        return undefined
      }
    },
    app(mod, cached) {
      const data = drawn.get(keyOf(mod, cached))?.data
      return data !== null && data !== undefined && 'app' in data ? data.app : undefined
    },
    failure(mod, cached) {
      return drawn.get(keyOf(mod, cached))?.failure
    },
    emptyReason(mod, cached) {
      const key = keyOf(mod, cached)
      const entry = drawn.get(key)
      if (entry === undefined) return { kind: unanswered.has(key) ? 'failed' : 'waiting' }
      if (entry.failure !== undefined) return { kind: 'failed' }
      if (entry.refusal !== undefined) return { kind: 'refused', rule: entry.refusal }
      if (entry.isInstalling === true && entry.data === null) return { kind: 'installing' }
      return treeOf(entry.data) === null ? { kind: 'null' } : { kind: 'waiting' }
    },
    forget(mod, ids) {
      forgotten += 1
      for (const key of ids?.map((id) => keyOf(mod, id)) ?? [mod]) generations.set(key, forgotten)
    },
    async refill(mod) {
      const stale = [...asked].filter(([key, each]) => each.mod === mod && drawn.get(key)?.generation !== generationOf(mod, partOf(each.input))).map(([, each]) => each)
      if (stale.length === 0) return []
      if (stale.some(({ input }) => 'markdown' in input)) return 'everything'
      if (stale.some(({ input }) => input['turn'] !== undefined) || stale.length > refilledParts) return componentsOf(stale.map(({ input }) => input))
      await new Promise<void>((resolve) => claude.clock.after(0, resolve))
      const changes = await Promise.all(stale.map(({ cached, input, name }) => draw(mod, cached, input, name, true) ?? false))
      return componentsOf(stale.filter((_, index) => changes[index] === true).map(({ input }) => input))
    },
  }
}

const askedWaitMs = 1000

const activeMs = 30_000

const keptUiDraws = 2

export type ModParts = { readonly mod: string; readonly widgets: readonly WidgetDeclaration[]; readonly views: readonly ViewDeclaration[]; readonly pages: readonly PageDeclaration[]; readonly rows: readonly DrawnRow[] }

export type PartApply = (mod: string, requests: readonly PartRequest[]) => Promise<{ readonly isPlaced: boolean }>

type UiPart = { readonly mod: string; readonly id: string }

type UiHandler = UiPart & { readonly component: RenderComponent; readonly run: Handler }

export type UiEvent = { readonly Change: { readonly part: 'widgets' | 'views' | 'pages' } | { readonly part: 'resources'; readonly uri: string }; readonly Redraw: UiPart; readonly Open: UiPart & { readonly isAsked?: true }; readonly Close: UiPart }

const settingsView = 'settings'

export type UiTell = <Event extends keyof UiEvent>(event: Event, payload: UiEvent[Event]) => void

export type UiPress = { readonly surface: Surface; readonly key?: string; readonly value?: string; readonly kind?: 'change' | 'submit'; readonly link?: { readonly href: string }; readonly account?: string }

export type Parts = {
  declared(): readonly ModParts[]
  providers(name: string): readonly string[]
  stylers(): readonly string[]
  element(mod: string, id: string, params: unknown, columns: number, isFocused: boolean, surface: Surface): RenderElement | undefined
  press(mod: string, press: PartPress): Promise<void>
  update(mod: string, update: PartsUpdate): boolean
  isDrawnByHost(mod: string, id: string): boolean
  isShown(): boolean
  touch(): void
  revealed(mod: string, id: string): boolean
  tell(mod: string, shown: ShownParts): void
  steps(method: string, input: unknown, caller: string): Promise<unknown> | undefined
  needsReload(mods: readonly string[]): void
  apply(listener: PartApply): void
  browse(listener: (mod: string, id: string) => string | undefined): void
  onStart(listener: (mod: string) => void): void
  onDeclare(listener: (mod: string) => void): void
  turnClosed(turn: TurnData): void
  readonly ui: Implementation
}

export function providedBy(listing: unknown): readonly string[] {
  if (!isObject(listing)) return []
  const named = Array.isArray(listing['provides']) ? listing['provides'].filter((each): each is string => typeof each === 'string') : []
  return listing['stylesMarkdown'] === true && !named.includes(styleInterface) ? [...named, styleInterface] : named
}

const listedIn = (input: unknown, field: string) => (isObject(input) && Array.isArray(input[field]) ? (input[field] as unknown[]).filter(isObject) : [])

const isNamed = (each: Readonly<Record<string, unknown>>): each is Readonly<Record<string, unknown>> & { readonly id: string; readonly title: string } => typeof each['id'] === 'string' && typeof each['title'] === 'string'

function appOf(each: Readonly<Record<string, unknown>>): { readonly app?: AppRef } {
  const app = each['app']
  return isObject(app) && typeof app['uri'] === 'string' && typeof app['fallback'] === 'string' ? { app: { uri: app['uri'], fallback: app['fallback'] } } : {}
}

export function viewsOf(input: unknown): ViewDeclaration[] {
  return listedIn(input, 'pages').flatMap((each) => (isNamed(each) && (each['place'] === 'sidebar' || each['place'] === 'settings') ? [{ id: each.id, title: each.title, place: each['place'], ...appOf(each) }] : []))
}

export function pagesOf(input: unknown): PageDeclaration[] {
  return listedIn(input, 'pages').flatMap((each) => (isNamed(each) && each['place'] === undefined ? [{ id: each.id, title: each.title, ...appOf(each) }] : []))
}

function rowsOf(listing: unknown): DrawnRow[] {
  return isObject(listing) && Array.isArray(listing['rows']) ? listing['rows'].filter((each): each is DrawnRow => each === 'prompt' || each === 'notice' || each === 'commandOutput') : []
}

function partsOf(mod: string, listing: unknown): ModParts {
  return { mod, widgets: widgetsOf(listing), views: viewsOf(listing), pages: pagesOf(listing), rows: rowsOf(listing) }
}

export function serveParts({
  claude,
  router,
  report,
  tellRefusedPress,
  widgets,
  parts,
  tellStylers,
  tellUi,
  tellProviders = () => undefined,
  tellPace = () => undefined,
  markdownDrawing,
  rowDrawing,
}: {
  readonly claude: ModSession
  readonly router: Router
  readonly report: (id: string, message: string, error: unknown) => void
  readonly tellRefusedPress: (mod: string, error: unknown) => void
  readonly widgets: Pick<Widgets, 'update'>
  readonly parts: DrawnParts
  readonly tellStylers: (stylers: readonly string[]) => void
  readonly tellUi: UiTell
  readonly tellProviders?: (names: readonly string[]) => void
  readonly tellPace?: (pace: { readonly isActive: boolean; readonly isOpen: boolean; readonly isVisible: boolean }) => void
  readonly markdownDrawing?: (text: string, at: StyledAt) => RenderElement
  readonly rowDrawing?: UiArea<object>['rowDrawing']
}): Parts {
  const declared = new Map<string, ModParts>()
  const provided = new Map<string, Set<string>>()
  const providersOf = (name: string) => [...(provided.get(name) ?? [])]
  const shownBy = new Map<string, ShownParts>()
  let inApps = new Map<string, readonly string[]>()
  let isHosted = false
  let hostDraws: ReadonlySet<string> | undefined
  let isShown = false
  let canSee = true
  let isTouched = true
  let isActive = true
  let resting: Timer | undefined
  const nothingShown: ShownParts = { open: [], shown: null, isFocused: false }
  const shownTo = (mod: string, shown: ShownParts): ShownParts => ({ ...shown, inApps: inApps.get(mod) ?? [], isActive, isVisible: canSee })
  const tellShown = (mod: string) => {
    void claude.cmod.call({ to: mod, method: partMethods.shown, input: plain(shownTo(mod, shownBy.get(mod) ?? nothingShown)) }).catch((error: unknown) => claude.ui.warn(`pages:shown:${mod}`, `cmod: ${mod} did not hear which of its views and pages show: ${messageOf(error)}`))
  }
  let wasTold = { isActive: true, isVisible: true }
  const settleActive = () => {
    isActive = canSee && isTouched
    tellPace({ isActive, isVisible: canSee, isOpen: [...inApps.values()].some((ids) => ids.length > 0) })
    const was = wasTold
    wasTold = { isActive, isVisible: canSee }
    if (was.isActive !== isActive || was.isVisible !== canSee) for (const mod of declared.keys()) tellShown(mod)
  }
  const touch = () => {
    isTouched = true
    resting?.cancel()
    resting = claude.clock.after(activeMs, () => {
      isTouched = false
      settleActive()
    })
    settleActive()
  }
  touch()
  const asking = new Map<string, Promise<void>>()
  const pressing = new Set<Promise<void>>()
  let waiting: { readonly mod: string; readonly requests: readonly PartRequest[] }[] = []
  let inputDepth = 0
  let applyTo: PartApply = async () => ({ isPlaced: false })
  let browsesTo: (mod: string, id: string) => string | undefined = () => undefined
  let started: (mod: string) => void = () => undefined
  let declaredChanged: (mod: string) => void = () => undefined

  const run = (mod: string, requests: readonly PartRequest[]) =>
    applyTo(mod, requests).catch((error: unknown) => report(`pages:${mod}`, `Could not show the view or page ${mod} asked for`, error))

  const takeWaiting = async () => {
    const taken = waiting
    waiting = []
    for (const { mod, requests } of taken) await run(mod, requests)
  }

  const settle = async (earlier: ReadonlySet<Promise<void>>) => {
    const own = () => [...pressing].filter((pending) => !earlier.has(pending))
    for (let pending = own(); pending.length > 0; pending = own()) await Promise.allSettled(pending)
    await takeWaiting()
  }

  const wrapped = async <Answer>(next: () => Promise<Answer>): Promise<Answer> => {
    inputDepth += 1
    const earlier = new Set(pressing)
    try {
      const answer = await next()
      await settle(earlier)
      return answer
    } finally {
      inputDepth -= 1
    }
  }

  router.add('command.run', (e, next) => wrapped(async () => (waiting.length > 0 ? {} : next(e))))
  router.add('ui.press', (e, next) => wrapped(() => next(e)))

  const declare = (mod: string, listing: unknown) => {
    if (isObject(listing) && listing['hearsAsks'] === true) askListeners.add(mod)
    else askListeners.delete(mod)
    const before = declared.get(mod)
    const after = partsOf(mod, listing)
    declared.set(mod, after)
    const changedParts = uiParts.filter((part) => JSON.stringify(before?.[part] ?? []) !== JSON.stringify(after[part]))
    for (const part of changedParts) tellUi('Change', { part })
    if (before === undefined || changedParts.length > 0) declaredChanged(mod)
    if (before === undefined && !isActive) tellShown(mod)
  }

  const ask = (mod: string) => {
    const pending =
      asking.get(mod) ??
      claude.cmod
        .call({ to: mod, method: partMethods.list, input: null })
        .then(
          (listing) => declare(mod, listing),
          (error: unknown) => {
            if (!isNotInstalled(mod, error) && !isStillInstalling(mod, error)) claude.ui.warn(`pages:list:${mod}`, `cmod: ${mod} did not list its views and pages: ${messageOf(error)}`)
          },
        )
        .finally(() => asking.delete(mod))
    asking.set(mod, pending)
    return pending
  }

  const provide = (mod: string, names: readonly string[]) => {
    const wasStyler = provided.get(styleInterface)?.has(mod) === true
    const left = [...provided].filter(([name, mods]) => !names.includes(name) && mods.delete(mod)).map(([name]) => name)
    const arrived = names.filter((name) => provided.get(name)?.has(mod) !== true)
    for (const name of names) provided.set(name, (provided.get(name) ?? new Set<string>()).add(mod))
    if (left.length + arrived.length > 0) tellProviders([...left, ...arrived])
    if (wasStyler || names.includes(styleInterface)) restyle(mod)
  }

  const restyle = (mod: string) => {
    parts.forget(mod)
    const listed = providersOf(styleInterface)
    tellStylers(listed)
    for (const told of declared.keys()) {
      if (told === cmodPluginName || told === mod) continue
      void claude.cmod.call({ to: told, method: partMethods.stylers, input: listed }).catch((error: unknown) => {
        if (!isStillInstalling(told, error)) claude.ui.warn(`pages:stylers:${told}`, `cmod: ${told} did not hear which mods style markdown: ${messageOf(error)}`)
      })
    }
  }

  const idsOf = (mod: string) => {
    const known = declared.get(mod)
    return [...(known?.widgets ?? []), ...(known?.views ?? []), ...(known?.pages ?? [])].map(({ id }) => id)
  }

  const isShownByApps = (mod: string, id: string) => {
    const known = declared.get(mod)
    return known?.views.some((each) => each.id === id && each.place === 'sidebar') === true || known?.pages.some((each) => each.id === id) === true
  }

  const tellRequested = (mod: string, requests: readonly PartRequest[], isAsked: boolean) => {
    const asked = isAsked ? { isAsked: true as const } : {}
    for (const request of requests) {
      const isInSettings = 'settings' in request || ('open' in request && declared.get(mod)?.views.some((each) => each.id === request.open && each.place === 'settings') === true)
      if ('open' in request && isShownByApps(mod, request.open)) tellUi('Open', { mod, id: request.open, ...asked })
      if (isInSettings && isShownByApps(cmodPluginName, settingsView)) tellUi('Open', { mod: cmodPluginName, id: settingsView, ...asked })
      if ('close' in request && isShownByApps(mod, request.close)) tellUi('Close', { mod, id: request.close })
    }
  }

  // An app that hosts the session draws only the parts it names. A cmod serve that names none says nothing, so the host draws every one, as before.
  const isDrawnByHost = (mod: string, id: string) => isHosted && (hostDraws === undefined || hostDraws.has(`${mod}/${id}`))

  const revealed = (mod: string, id: string) => {
    if (!isDrawnByHost(mod, id) || !isShownByApps(mod, id)) return false
    tellUi('Open', { mod, id, isAsked: true })
    return true
  }

  const openSteps = new Set<string>()
  let needingReload: ReadonlySet<string> = new Set()
  const askListeners = new Set<string>()
  const heldAsks = new Map<string, ModAsk[]>()
  const stepAsk = (mod: string, is: 'opened' | 'changed' | 'closed'): ModAsk => ({ mod, asks: 'step', is })
  const showsStep = (shown: ShownParts) => shown.open.some((each) => each.id === installView)

  const asksOf = (mod: string, { requests = [], changed }: PartsUpdate): readonly ModAsk[] => {
    const asks = requests.flatMap((request): ModAsk[] => {
      if ('settings' in request) return [{ mod, asks: 'settings' }]
      if ('open' in request && request.open === installView) {
        openSteps.add(mod)
        return [stepAsk(mod, 'opened')]
      }
      return 'close' in request && request.close === installView && openSteps.delete(mod) ? [stepAsk(mod, 'closed')] : []
    })
    const isRedrawn = changed?.includes(installView) === true && openSteps.has(mod) && !asks.some((each) => each.asks === 'step')
    return isRedrawn ? [...asks, stepAsk(mod, 'changed')] : asks
  }

  const tellAsk = (listener: string, asked: ModAsk) =>
    claude.cmod.call({ to: listener, method: partMethods.asked, input: asked }).catch((error: unknown) => {
      if (isNotInstalled(listener, error)) askListeners.delete(listener)
      else if (!isStillInstalling(listener, error)) claude.ui.warn(`asks:${listener}`, `cmod: ${listener} did not hear what ${asked.mod} asked: ${messageOf(error)}`)
    })

  const tellAsks = (asks: readonly ModAsk[]) => {
    if (asks.length === 0) return
    for (const held of heldAsks.values()) held.push(...asks)
    for (const listener of askListeners) if (!heldAsks.has(listener)) claude.clock.after(0, () => asks.forEach((asked) => void tellAsk(listener, asked)))
  }

  const answeringAsks = async (caller: string, run: () => Promise<unknown>) => {
    const asks: ModAsk[] = []
    heldAsks.set(caller, asks)
    try {
      await run()
    } finally {
      heldAsks.delete(caller)
    }
    return asks
  }

  const closeStep = async (mod: string) => {
    if (!openSteps.has(mod)) return
    const shown = shownBy.get(mod) ?? nothingShown
    const others = shown.open.filter((each) => each.id !== installView)
    for (const open of [[...others, { id: installView, params: undefined }], others]) await claude.cmod.call({ to: mod, method: partMethods.shown, input: plain(shownTo(mod, { ...shown, open })) })
    update(mod, { requests: [{ close: installView }] })
  }

  const finishSteps = async (mod: string) => {
    if (mod === cmodPluginName) return
    const opened = await claude.cmod.call({ to: mod, method: finishStepsMethod, input: null })
    if (isObject(opened)) update(mod, opened)
  }

  const steps: Parts['steps'] = (method, input, caller) => {
    const { name, props, press: pressed, hearsAsks } = (isObject(input) ? input : {}) as { readonly name: string; readonly props?: Readonly<Record<string, unknown>>; readonly press: PartPress; readonly hearsAsks?: boolean }
    if (method === openStepsMethod || method === needsReloadMethod) {
      if (hearsAsks === true) askListeners.add(caller)
      return Promise.resolve([...(method === openStepsMethod ? openSteps : needingReload)])
    }
    if (method === drawStepMethod) return claude.cmod.call({ to: name, method: partMethods.draw, input: { ...props, page: installView } })
    if (method === pressStepMethod) return answeringAsks(caller, () => press(name, pressed))
    if (method === modFinishStepsMethod) return answeringAsks(caller, () => finishSteps(name))
    if (method === closeStepMethod) return answeringAsks(caller, () => closeStep(name))
    return undefined
  }

  const update = (mod: string, listed: PartsUpdate): boolean => {
    const { parts: listing, redraw, changed, isPaced, resources, requests, isAsked, isStart } = listed
    if (isStart === true) started(mod)
    tellAsks(asksOf(mod, listed))
    if (requests !== undefined && requests.length > 0) touch()
    for (const uri of resources ?? []) tellUi('Change', { part: 'resources', uri })
    if (listing !== undefined) declare(mod, listing)
    if (listing !== undefined) provide(mod, providedBy(listing))
    const isWhole = redraw === true && changed === undefined
    const redrawn = [...new Set([...(changed ?? []), ...(requests ?? []).flatMap((request) => ('open' in request ? [request.open] : []))])]
    if (listing !== undefined || isWhole || redrawn.length > 0) widgets.update(mod, { ...(listing === undefined ? {} : { parts: listing }), ...(isWhole ? { redraw: true } : {}), ...(isPaced === true ? { isPaced: true as const } : {}), ...(redrawn.length === 0 ? {} : { changed: redrawn }) })
    for (const id of isWhole ? idsOf(mod) : (changed ?? [])) tellUi('Redraw', { mod, id })
    if (requests === undefined || requests.length === 0) return false
    tellRequested(mod, requests, isAsked === true)
    if (isAsked !== true) return (void run(mod, requests), false)
    waiting.push({ mod, requests })
    if (inputDepth > 0) return true
    claude.clock.after(askedWaitMs, () => void takeWaiting())
    return false
  }

  const requested = (mod: string, request: PartRequest) => {
    if (isHosted) tellRequested(mod, [request], false)
    return applyTo(mod, [request])
  }

  const press = (mod: string, input: PartPress) => {
    touch()
    const pending = claude.cmod
      .call({ to: mod, method: partMethods.press, input })
      .then(
        (answer) => void update(mod, (isObject(answer) ? answer : {}) as PartsUpdate),
        (error: unknown) => {
          parts.forget(mod)
          claude.ui.invalidate('ui.render')
          tellRefusedPress(mod, error)
        },
      )
      .finally(() => pressing.delete(pending))
    pressing.add(pending)
    if (inputDepth === 0) void pending.then(takeWaiting)
    return pending
  }

  const plain = <Data,>(data: Data): Data => JSON.parse(JSON.stringify(data)) as Data

  const titleOf = (mod: string, id: string) => {
    const known = declared.get(mod)
    return [...(known?.views ?? []), ...(known?.pages ?? [])].find((each) => each.id === id)?.title ?? id
  }

  const nameOf = (mod: string, id: string) => `The ${id} ${declared.get(mod)?.pages.some((each) => each.id === id) === true ? 'page' : 'view'} of ${mod}`

  const element = (mod: string, id: string, params: unknown, columns: number, isFocused: boolean, surface: Surface) => {
    if (!declared.has(mod)) void ask(mod)
    const cached = `${id}\u0000${JSON.stringify(params ?? null)}\u0000${columns}\u0000${isFocused}\u0000${surface}`
    const name = nameOf(mod, id)
    void parts.fill(mod, cached, { page: id, params: plain(params ?? null), columns, isFocused, surface }, name)?.then((isChanged) => isChanged && claude.ui.invalidate('ui.render'))
    const failure = parts.failure(mod, cached)
    const app = parts.app(mod, cached)
    if (app !== undefined) return appPlaceholder({ title: titleOf(mod, id), fallback: app.fallback, href: browsesTo(mod, id) })
    return parts.element(mod, cached, `${mod}/${id}:`, name, `page:${mod}/${id}`) ?? (failure === undefined ? undefined : Text({ color: 'error', children: `${name} could not draw: ${failure}` }))
  }

  const pressable = new Map<number, UiHandler>()
  const uiDraws = new Map<string, readonly (readonly number[])[]>()
  let lastHandler = 0

  const numbered = (part: UiPart, component: RenderComponent, drawn: RenderElement) => {
    const numbers: number[] = []
    const tree = elementData(drawn, (run) => {
      lastHandler += 1
      pressable.set(lastHandler, { ...part, component, run })
      numbers.push(lastHandler)
      return lastHandler
    })
    const key = `${part.mod}/${part.id}`
    const earlier = uiDraws.get(key) ?? []
    const kept = [...earlier, numbers].slice(-keptUiDraws)
    for (const draw of earlier) if (!kept.includes(draw)) for (const handler of draw) pressable.delete(handler)
    uiDraws.set(key, kept)
    return tree
  }

  const viewOrPage = ({ mod, id }: UiPart) => {
    const known = declared.get(mod)
    return known?.views.find((each) => each.id === id) ?? known?.pages.find((each) => each.id === id)
  }

  let closedTurn: TurnData | undefined

  const drawnPart = async (part: UiPart, columns: number, surface: Surface, shownIn: Area | undefined): Promise<{ readonly cached: string; readonly name: string; readonly keyPrefix: string; readonly component: RenderComponent } | undefined> => {
    const { mod, id } = part
    if (viewOrPage(part) !== undefined) {
      const params = shownBy.get(mod)?.open.find((each) => each.id === id)?.params ?? null
      const cached = `${id}\u0000${JSON.stringify(params)}\u0000${columns}\u0000true\u0000${surface}`
      const name = nameOf(mod, id)
      await parts.fill(mod, cached, { page: id, params: plain(params), columns, isFocused: true, surface }, name)
      return { cached, name, keyPrefix: `${mod}/${id}:`, component: 'Pane' }
    }
    const widget = declared.get(mod)?.widgets.find((each) => each.id === id)
    if (widget === undefined) throw new Error(`${mod} has no widget, view, or page ${id} in this session.`)
    const name = `The ${widget.title} widget of ${mod}`
    if (shownIn !== undefined && !widget.areas.includes(shownIn)) throw new Error(`${name} draws in ${listed(widget.areas)}, not ${shownIn}.`)
    const area = shownIn ?? (widget.areas.includes(Dashboard) ? Dashboard : (widget.areas[0] ?? Dashboard))
    const turn = area === TurnEnd ? closedTurn : undefined
    if (area === TurnEnd && turn === undefined) return undefined
    const key = `${mod}/${id}`
    const cached = `${key}\u0000${area}\u0000${columns}\u0000${surface}\u0000${turn?.prompt.id ?? ''}`
    await parts.fill(mod, cached, { widget: id, area, columns, surface, ...(turn === undefined ? {} : { turn }) }, name)
    return { cached, name, keyPrefix: `${key}:`, component: areaComponents[area] }
  }

  const drawnByOthers = async (props: MarkdownProps, at: StyledAt, from: number, scope: string): Promise<unknown> => {
    const others = providersOf(styleInterface).filter((each) => each !== cmodPluginName)
    for (const [index, styler] of others.entries()) {
      if (index < from) continue
      const name = `The markdown style of ${styler}`
      const cached = `${others.join(',')}\u0000${at.surface}\u0000${at.columns}\u0000${props.text}`
      await parts.fill(styler, cached, { markdown: props.text, ...at }, name)
      const drawn = parts.element(styler, cached, `${styler}/markdown:${scope}:`, name, `markdown:${styler}`)
      if (drawn !== undefined && drawn !== null) return withMarkdownDrawn(drawn, (inner) => drawnByOthers(inner, at, index + 1, scope))
    }
    return Markdown(props)
  }

  const styled = async (props: MarkdownProps, at: StyledAt, scope: string): Promise<unknown> => {
    const own = markdownDrawing?.(props.text, at)
    if (own === undefined || markdownText(own) === props.text) return drawnByOthers(props, at, 0, scope)
    return withMarkdownDrawn(own, (inner) => (inner.text.length < props.text.length ? styled(inner, at, scope) : drawnByOthers(inner, at, 0, scope)))
  }

  const rowFrom = async (mod: string, input: { readonly row: DrawnRow; readonly props: Readonly<Record<string, unknown>> } & StyledAt, key: string): Promise<RenderElement | undefined> => {
    const name = `The ${input.row} style of ${mod}`
    const cached = `row\u0000${input.row}\u0000${JSON.stringify(input.props)}\u0000${input.columns}\u0000${input.surface}`
    await parts.fill(mod, cached, { row: input.row, props: plain(input.props), columns: input.columns, surface: input.surface }, name)
    const failure = parts.failure(mod, cached)
    if (failure !== undefined) throw new Error(`${name} could not draw: ${failure}`)
    const drawn = parts.element(mod, cached, `${mod}/row:${key}:`, name, `row:${mod}/${input.row}`)
    return drawn === null ? undefined : drawn
  }

  const ui: Implementation = {
    async markdown(_session: string, text: string, { columns, surface, key }: { readonly columns: number; readonly surface: Surface; readonly key: string }) {
      const drawn = (await styled({ text }, { columns, surface }, key)) as RenderElement
      return numbered({ mod: cmodPluginName, id: `markdown:${key}` }, 'Pane', drawn)
    },
    async row(_session: string, { kind, props }: { readonly kind: DrawnRow; readonly props: Readonly<Record<string, unknown>> }, { columns, surface, key }: { readonly columns: number; readonly surface: Surface; readonly key: string }) {
      const input = { row: kind, props, columns, surface }
      const own = await rowDrawing?.(input)
      const mods = [...declared.values()].filter(({ mod, rows }) => mod !== cmodPluginName && rows.includes(kind)).map(({ mod }) => mod)
      let drawn: RenderElement | undefined = own?.()
      for (const mod of mods) {
        if (drawn !== undefined) break
        drawn = await rowFrom(mod, input, key)
      }
      if (drawn === undefined) return null
      let scopes = 0
      const markdowned = (await withMarkdownDrawn(drawn, (inner) => styled(inner, { columns, surface }, inner.key ?? String(scopes++)))) as RenderElement
      return numbered({ mod: cmodPluginName, id: `row:${key}` }, 'Pane', markdowned)
    },
    widgets: () => [...declared.values()].flatMap(({ mod, widgets: listed }) => listed.map(({ id, areas }) => ({ mod, id, areas }))),
    views: () => [...declared.values()].flatMap(({ mod, views }) => views.flatMap(({ id, title, place }) => (place === 'sidebar' ? [{ mod, id, title }] : []))),
    pages: () => [...declared.values()].flatMap(({ mod, pages }) => pages.map(({ id, title }) => ({ mod, id, title }))),
    async draw(_session: string, part: UiPart, { columns, surface, area }: { readonly columns: number; readonly surface: Surface; readonly area?: Area }) {
      const drawing = await drawnPart(part, columns, surface, area)
      if (drawing === undefined) return null
      const { cached, name, keyPrefix, component } = drawing
      const failure = parts.failure(part.mod, cached)
      if (failure !== undefined) throw new Error(`${name} could not draw: ${failure}`)
      const app = parts.app(part.mod, cached)
      if (app !== undefined) return { app }
      const drawn = parts.element(part.mod, cached, keyPrefix, name, `ui:${part.mod}/${part.id}`)
      if (drawn === undefined) return null
      let scopes = 0
      const markdowned = (await withMarkdownDrawn(drawn ?? Box({}), (props) => styled(props, { columns, surface }, props.key ?? String(scopes++)))) as RenderElement
      return numbered(part, component, markdowned)
    },
    async readResource(_session: string, uri: string) {
      const host = resourceHost(uri)
      if (host === undefined) throw new Error(`cmod reads only a ui://<mod>/ resource, and ${uri} is not one.`)
      const answer = await claude.cmod.call({ to: host, method: partMethods.readResource, input: { uri } })
      if (!isObject(answer)) throw new Error(`${host} answered no resource ${uri}.`)
      return answer
    },
    async press(_session: string, handler: number, { surface, key, value, kind, link, account }: UiPress) {
      const known = pressable.get(handler)
      if (known === undefined) throw new Error(`cmod: ${stalePress}`)
      const pressed = { plugin: known.mod, element: key ?? '', component: known.component, requestId: known.id, surface, ...(kind === undefined ? {} : { kind }), ...(value === undefined ? {} : { value }), ...(link === undefined ? {} : { link }), ...(account === undefined ? {} : { account }) }
      await known.run(...(link !== undefined ? [link, pressed] : value !== undefined ? [value, pressed] : [pressed]))
      return null
    },
    async open(_session: string, part: UiPart) {
      if (viewOrPage(part) === undefined) throw new Error(`${part.mod} has no view or page ${part.id} in this session.`)
      return requested(part.mod, { open: part.id })
    },
    async close(_session: string, part: UiPart) {
      await requested(part.mod, { close: part.id })
      return null
    },
    shown(_session: string, listed: readonly UiPart[], hosted?: boolean, visible?: boolean, canSeeIt?: boolean, hostedParts?: readonly UiPart[]) {
      isHosted = hosted === true
      hostDraws = hostedParts === undefined ? undefined : new Set(hostedParts.map((part) => `${part.mod}/${part.id}`))
      isShown = visible === true
      const wasSeen = canSee
      canSee = canSeeIt !== false
      if (canSee && !wasSeen) touch()
      else settleActive()
      const next = new Map<string, string[]>()
      for (const { mod, id } of listed) next.set(mod, [...(next.get(mod) ?? []), id])
      const changed = [...new Set([...inApps.keys(), ...next.keys()])].filter((mod) => JSON.stringify(inApps.get(mod) ?? []) !== JSON.stringify(next.get(mod) ?? []))
      inApps = next
      settleActive()
      for (const mod of changed) tellShown(mod)
      return null
    },
  }

  return {
    declared: () => [...declared.values()],
    providers: providersOf,
    stylers: () => providersOf(styleInterface),
    element,
    press,
    update,
    isDrawnByHost,
    isShown: () => isShown,
    touch,
    revealed,
    tell(mod, shown) {
      const wasShowingStep = showsStep(shownBy.get(mod) ?? nothingShown)
      shownBy.set(mod, shown)
      tellShown(mod)
      if (wasShowingStep && !showsStep(shown) && openSteps.delete(mod)) tellAsks([stepAsk(mod, 'closed')])
    },
    steps,
    needsReload(mods) {
      const before = needingReload
      needingReload = new Set(mods)
      const reloadAsk = (is: 'opened' | 'closed') => (mod: string): ModAsk => ({ mod, asks: 'reload', is })
      tellAsks([...[...needingReload].filter((mod) => !before.has(mod)).map(reloadAsk('opened')), ...[...before].filter((mod) => !needingReload.has(mod)).map(reloadAsk('closed'))])
    },
    apply(listener) {
      applyTo = listener
    },
    browse(listener) {
      browsesTo = listener
    },
    onStart(listener) {
      started = listener
    },
    onDeclare(listener) {
      declaredChanged = listener
    },
    turnClosed(turn) {
      closedTurn = turn
      for (const { mod, widgets: listed } of declared.values()) for (const { id, areas } of listed) if (areas.includes(TurnEnd)) tellUi('Redraw', { mod, id })
    },
    ui,
  }
}
