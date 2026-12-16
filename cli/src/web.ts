import { randomBytes } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import type { Server } from 'bun'
import { cmodPluginName, coreVersion, isObject, type LogLevel } from '@cmodjs/core/src/records.js'
import { computerPlace, computerViewsInterface, findSession, listeningOf, mailLineOf, listenMethod, methodName, onMethod, providersInterface, sessionsInterface, showLeaseMs, uiInterface, unlistenMethod, type Heard, type Listening, type ProviderIdentity, type Registering, type SessionsChange, type SessionStatusData } from '@cmodjs/core/src/runtime/interfaces.js'
import type { Peer } from '@cmodjs/core/src/runtime/rpc.js'
import { parse } from 'jsonc-parser'
import { highlighted } from './highlight.js'
import { settingsPath } from './settings.js'
import { htmlOf, type ElementData, type HandlerData } from '@cmodjs/core/src/runtime/web.js'
import type { Message as SessionMessage } from '@cmodjs/core/src/session/context/turn/message/message.js'
import { Command } from '@cmodjs/core/src/session/context/turn/message/command.js'
import { Notice } from '@cmodjs/core/src/session/context/turn/message/notice.js'
import { Prompt } from '@cmodjs/core/src/session/context/turn/message/prompt.js'
import { Mod, Person } from '@cmodjs/core/src/session/context/turn/message/sender.js'
import { Reply } from '@cmodjs/core/src/session/context/turn/message/reply.js'
import { ToolCall } from '@cmodjs/core/src/session/context/turn/message/tool-call.js'
import { ToolResult } from '@cmodjs/core/src/session/context/turn/message/tool-result.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { callSummary, messageOf } from '@cmodjs/core/src/utils/text.js'
import type { Subscription } from '@cmodjs/core/src/utils/subscription.js'
import type { Running } from './running.js'
import type { SessionServer } from './serve.js'
import { appHostPage, appScreen, conversationTab, groupOrder, listColumns, visibleRows, webPage, type AgentRow, type FeedItem, type Group, type On, type PressInput, type QuickEntry, type Screen, type ScreenActions, type UiUnit, type UnitTab } from './web-page.js'
import { SessionId } from '@cmodjs/core/src/ids.js'

const idleSeconds = 30

const redrawMs = 30

const peerFraming = /^(?:Another Claude session sent a message:\n)?<cross-session-message ([^>]*)>\n?([\s\S]*?)\n*(?:<artifact-content-authored-by-others\/>[\s\S]*?)?<\/cross-session-message>/

const peerOf = (text: string): { readonly name: string | undefined; readonly text: string } | undefined => {
  const framed = peerFraming.exec(text)
  return framed === null ? undefined : { name: /(?:^| )from-name="([^"]*)"/.exec(framed[1] ?? '')?.[1], text: (framed[2] ?? '').trim() }
}

const isShownInFocus = (message: SessionMessage) => message.type === Prompt || message.type === Reply || message.type === ToolCall || message.type === ToolResult || message.type === Command

const toolKinds: Readonly<Record<string, { readonly verb: string; readonly noun: string }>> = {
  Bash: { verb: 'ran', noun: 'shell command' },
  Read: { verb: 'read', noun: 'file' },
  Grep: { verb: 'searched for', noun: 'pattern' },
  Glob: { verb: 'searched for', noun: 'pattern' },
}

const otherTool = { verb: 'called', noun: 'tool' }

const callsLabel = (calls: readonly ToolCall[]): string => {
  const counts = new Map<string, { readonly kind: { readonly verb: string; readonly noun: string }; count: number }>()
  for (const call of calls) {
    if (call.name === 'ToolSearch') continue
    const kind = toolKinds[call.name] ?? otherTool
    const key = `${kind.verb} ${kind.noun}`
    const counted = counts.get(key) ?? { kind, count: 0 }
    counted.count += 1
    counts.set(key, counted)
  }
  const label = [...counts.values()].map(({ kind, count }) => `${kind.verb} ${count} ${kind.noun}${count === 1 ? '' : 's'}`).join(', ')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

const optionalDrawing = (drawing: ElementData | undefined) => (drawing === undefined ? {} : { drawing })

const keptStreamMs = 600_000

const keptMessages = 200

const feedMessages = 80

const fewestColumns = 40

const browserSurface = 'browser'

const stoppedRunning = 'Stopped, and a command still runs in its terminal'

const inputKinds: ReadonlySet<unknown> = new Set(['press', 'change', 'submit', 'select', 'link'])

type Units = { readonly views: readonly UiUnit[]; readonly pages: readonly UiUnit[] }

type Entry = Pick<Running, 'session' | 'cwd'> & Partial<Pick<Running, 'title' | 'status' | 'hasBackgroundWork' | 'waitingFor'>>

type Agent = {
  entry: Entry
  summary: SessionData | undefined
  messages: SessionMessage[]
  readonly store?: ProviderIdentity
  readonly computer?: string
  readFeedSoon?: () => void
  readSessionSoon?: () => void
  changes?: { readonly whole: number; readonly status: number }
}

type Watched = { readonly agent: Agent; readonly subscription: Subscription }

type PressHandler = (input: PressInput) => void

type ShownUnit = { readonly session: string; readonly unit: UiUnit }

type Stream = {
  readonly id: string
  send: ((event: string, data: object) => void) | undefined
  columns: number
  cursor: SessionId | undefined
  tab: string
  isIdleOpen: boolean
  isPlaceShown: boolean
  focus: Screen['focus']
  sent: number
  notice: string | undefined
  draw: number
  html: string
  expiry: ReturnType<typeof setTimeout> | undefined
  renewal: ReturnType<typeof setInterval> | undefined
  timer: ReturnType<typeof setTimeout> | undefined
  controls: ReadonlyMap<number, PressHandler>
  readonly numbers: Map<string, number>
  readonly folds: Set<string>
  shown: ShownUnit | undefined
  link: { readonly session: string; readonly tab: string } | undefined
}

type Fetched = { value: unknown; failure: string | undefined; heldFor: number; wanted: number; isFetching: boolean }

export type WebApp = {
  listen(port: number): number
  close(): Promise<void>
  stop(): Promise<void>
}

class Refusal extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const listChanges = { part: ['status', 'running', 'title', 'indexed'] }

const feedChanges = { part: 'messages' }

const unitKey = ({ mod, id }: Pick<UiUnit, 'mod' | 'id'>) => `${mod}/${id}`

export function webApp({ sessions, report }: { readonly sessions: Pick<SessionServer, 'interfaces' | 'providers' | 'call' | 'visits' | 'running' | 'computerViewMods'>; readonly report: (doing: string, error: unknown, level?: LogLevel) => void }): WebApp {
  const agents = new Map<SessionId, Agent>()
  const streams = new Map<string, Stream>()
  const fetched = new Map<string, Fetched>()
  const heardBy = new Map<string, (payload: unknown) => void>()
  const encoder = new TextEncoder()
  const stores = new Map<string, Subscription>()
  const feeds = new Map<SessionId, Watched>()
  const openPages = new Map<SessionId, Set<string>>()
  let visits = new Map<string, string>()
  let registryTimer: ReturnType<typeof setTimeout> | undefined
  let lastNumber = 0
  let lastListener = 0
  let watched: readonly Subscription[] | undefined
  let isHearingUi = false
  const following = new AbortController()
  const appWatchers = new Set<(session: string, uri: string) => void>()

  const oneAtATime = (doing: string, run: () => Promise<void>) => {
    let isRunning = false
    let isDue = false
    const soon = (): void => {
      if (isRunning) {
        isDue = true
        return
      }
      isRunning = true
      void run()
        .catch((error: unknown) => report(doing, error))
        .finally(() => {
          isRunning = false
          if (!isDue) return
          isDue = false
          soon()
        })
    }
    return soon
  }

  const isOwnTailnet = (request: Request, host: string) => {
    const { CMOD_TAILNET_NAME: tailnetName = '', CMOD_TAILNET_LOGIN: tailnetLogin = '' } = process.env
    return tailnetName !== '' && host.replace(/:\d+$/, '') === tailnetName && request.headers.get('tailscale-user-login') === tailnetLogin
  }

  const app: Pick<Peer, 'request' | 'notify'> & { readonly name: string } = {
    name: 'browser app',
    request: () => Promise.reject(new Error('cmod web asks no listener of cmod serve.')),
    notify(method, params) {
      if (method !== onMethod) return
      const { id, payload } = params as Heard
      heardBy.get(id)?.(payload)
    },
  }
  const serve = sessions.interfaces.handler(app)
  const callOwn = async <Result>(name: string, method: string, args: readonly unknown[]): Promise<Result> => (await serve(methodName(name, method), args, following.signal)) as Result
  const callUi = <Result>(method: string, args: readonly unknown[]) => callOwn<Result>(uiInterface, method, args)
  const listen = <Payload>(name: string, event: string, heard: (payload: Payload) => void, matcher?: Listening['matcher'], args: readonly unknown[] = []): Registering => {
    lastListener += 1
    const id = `${name} ${event} ${lastListener}`
    heardBy.set(id, (payload) => heard(payload as Payload))
    const ready = Promise.resolve(serve(listenMethod, { id, ...listeningOf(name, 'on', event, args, matcher) } satisfies Listening, following.signal)).then(
      () => undefined,
      (error: unknown) => report(`hears no ${event} of ${name}`, error),
    )
    return {
      ready,
      remove() {
        if (!heardBy.delete(id)) return
        void Promise.resolve(serve(unlistenMethod, { id }, following.signal)).catch((error: unknown) => report(`kept hearing ${event} of ${name}`, error))
      },
    }
  }
  const hearSessions = (store: ProviderIdentity | undefined, args: readonly unknown[], matcher: Listening['matcher'], heard: (change: SessionsChange) => void, failed: () => void = () => undefined): Registering => {
    if (store === undefined) return listen(sessionsInterface, 'Change', heard, matcher, args)
    const subscription = sessions.providers.hear(listeningOf(sessionsInterface, 'on', 'Change', args, matcher), store, (payload) => heard(payload as SessionsChange)).catch((error: unknown) => {
      report(`hears no change of ${store.device?.name ?? store.mod}'s sessions`, error)
      failed()
      return undefined
    })
    return { ready: subscription.then(() => undefined), remove: () => void subscription.then((each) => each?.remove()) }
  }
  const callSessions = async <Result>(store: ProviderIdentity | undefined, method: string, args: readonly unknown[]): Promise<Result> =>
    (store === undefined ? await callOwn(sessionsInterface, method, args) : await sessions.providers.call({ interface: sessionsInterface, method, args, ...store })) as Result

  const fetchedOf = (key: string, read: () => Promise<unknown>): Fetched => {
    const known = fetched.get(key) ?? { value: undefined, failure: undefined, heldFor: -1, wanted: 0, isFetching: false }
    fetched.set(key, known)
    if (known.isFetching || known.heldFor === known.wanted) return known
    known.isFetching = true
    const asked = known.wanted
    void read()
      .then(
        (value) => {
          known.value = value
          known.failure = undefined
        },
        (error: unknown) => void (known.failure = messageOf(error)),
      )
      .finally(() => {
        known.isFetching = false
        known.heldFor = asked
        redrawAll()
      })
    return known
  }
  const refetch = (prefix: string) => {
    for (const [key, known] of fetched) if (key.startsWith(prefix)) known.wanted += 1
    redrawAll()
  }
  const forget = (session: SessionId) => {
    agents.delete(session)
    for (const key of fetched.keys()) if (key.startsWith(`${session}\n`)) fetched.delete(key)
  }
  const openPagesOf = (session: SessionId) => {
    const open = openPages.get(session) ?? new Set<string>()
    openPages.set(session, open)
    return open
  }

  const unitsOf = (agent: Agent): Units | undefined => {
    if (agent.store !== undefined) return undefined
    const { session } = agent.entry
    const listed = async (): Promise<Units> => {
      const [views, pages] = await Promise.all([callUi<UiUnit[]>('views', [session]), callUi<UiUnit[]>('pages', [session])])
      return { views, pages }
    }
    return fetchedOf(`${session}\nunits`, listed).value as Units | undefined
  }
  const drawnOf = (session: string, unit: UiUnit, columns: number) => {
    const key = `${session}\ndraw\n${unitKey(unit)}\n${columns}`
    if (!fetched.has(key)) {
      const viewed = viewedDrawings()
      for (const each of fetched.keys()) if (each.includes('\ndraw\n') && !viewed.has(each)) fetched.delete(each)
    }
    return fetchedOf(key, () => callUi('draw', [session, { mod: unit.mod, id: unit.id }, { columns, surface: browserSurface }]))
  }
  const viewedDrawings = () =>
    new Set(
      [...streams.values()].flatMap((each) => {
        const [mod = '', id = ''] = each.tab.split('/')
        return each.cursor === undefined || each.tab === conversationTab ? [] : [`${each.cursor}\ndraw\n${mod}/${id}\n${columnsOf(each)}`]
      }),
    )

  const processOfAgent = (agent: Agent) => (agent.summary === undefined ? { status: agent.entry.status ?? 'starting', hasBackgroundWork: agent.entry.hasBackgroundWork === true } : { status: agent.summary.process?.status ?? 'starting', hasBackgroundWork: agent.summary.process?.hasBackgroundWork === true })
  const isWorking = (agent: Agent) => {
    const { status } = processOfAgent(agent)
    return status === 'running' || (status === 'waiting' && agent.summary?.openCall !== undefined)
  }
  const lastTurnOf = (agent: Agent): SessionData['lastTurn'] => (isWorking(agent) ? undefined : agent.summary?.lastTurn)
  const waitOf = (agent: Agent): string | undefined => {
    if (processOfAgent(agent).status !== 'waiting') return undefined
    const waiting = agent.summary?.waitingFor
    if (waiting?.question !== undefined) return `Asks: ${waiting.question}`
    if (waiting?.tool !== undefined) return `Wants to run ${waiting.tool}: ${callSummary(waiting.input ?? {})}`
    const dialog = agent.entry.waitingFor?.dialog ?? waiting?.dialog
    return dialog === 'permission prompt' ? 'Wants permission to run a tool' : dialog === 'input needed' ? 'Asks you a question' : `Waits on ${dialog ?? 'you'} in its terminal`
  }

  const computerRowOf = (agent: Agent, mod: string): AgentRow => {
    const titles = unitsOf(agent)?.views.map(({ title }) => title) ?? []
    return { id: agent.entry.session, title: mod, project: 'program', group: 'computer', reason: titles.length === 0 ? 'Views of this computer' : titles.join(' · '), at: '', isUnread: false }
  }
  const rowOf = (agent: Agent): AgentRow => {
    if (agent.computer !== undefined) return computerRowOf(agent, agent.computer)
    const { entry, summary } = agent
    const wait = waitOf(agent)
    const ended = lastTurnOf(agent)
    const visitedAt = visits.get(entry.session)
    const isUnread = ended !== undefined && (visitedAt === undefined || visitedAt < ended.at)
    const replyLine = summary?.lastTurn?.reply ?? ''
    const current = summary?.openCall
    const isStillRunning = ended?.reason === 'stopped' && processOfAgent(agent).status === 'ready' && processOfAgent(agent).hasBackgroundWork
    const [group, reason]: readonly [Group, string] =
      wait !== undefined
        ? ['needs', wait]
        : ended !== undefined && ended.reason !== 'answered' && isUnread
          ? ['needs', isStillRunning ? stoppedRunning : ended.reason === 'stopped' ? 'Stopped before it answered' : `Failed: ${ended.failure ?? 'the turn ended on an error'}`]
          : isWorking(agent)
            ? ['working', current === undefined ? 'Thinking' : `${current.tool}: ${current.summary}`]
            : ended?.reason === 'answered' && isUnread
              ? ['replied', replyLine]
              : ['idle', isStillRunning ? stoppedRunning : replyLine === '' ? 'No reply yet' : replyLine]
    const at = [summary?.lastAt ?? '', ended?.at ?? ''].reduce((latest, each) => (each > latest ? each : latest), '')
    const project = summary?.project || entry.cwd
    return {
      id: entry.session,
      title: entry.title ?? basename(project),
      ...(summary?.color === undefined ? {} : { color: summary.color }),
      project: basename(project),
      group,
      reason,
      at,
      isUnread: isUnread && (group === 'needs' || group === 'replied'),
    }
  }
  const rows = () =>
    [...agents.values()]
      .map(rowOf)
      .sort((first, second) => groupOrder.indexOf(first.group) - groupOrder.indexOf(second.group) || second.at.localeCompare(first.at))

  const messageDrawing = (stream: Stream, agent: Agent, label: 'markdown' | 'row', id: string, ask: (columns: number) => readonly [string, readonly unknown[]], on: On): ElementData | undefined => {
    if (agent.store !== undefined) return undefined
    const { session } = agent.entry
    const columns = columnsOf(stream)
    const key = `${session}\n${label}\n${id}\n${columns}`
    if (!fetched.has(key)) {
      const shownSessions = new Set([...streams.values()].flatMap((each) => (each.cursor === undefined ? [] : [`${each.cursor}\n${label}\n`])))
      for (const each of fetched.keys()) if (each.includes(`\n${label}\n`) && ![...shownSessions].some((prefix) => each.startsWith(prefix))) fetched.delete(each)
    }
    const [method, args] = ask(columns)
    const drawn = fetchedOf(key, () => callUi(method, args))
    return drawn.failure !== undefined || drawn.value === undefined || drawn.value === null ? undefined : (forwarded(stream, drawn.value, session, on) as ElementData)
  }
  const styledReply = (stream: Stream, agent: Agent, id: string, text: string, on: On) =>
    messageDrawing(stream, agent, 'markdown', id, (columns) => ['markdown', [agent.entry.session, text, { columns, surface: browserSurface, key: `message:${id}` }]], on)
  const styledRow = (stream: Stream, agent: Agent, id: string, kind: 'prompt' | 'notice' | 'commandOutput', props: Readonly<Record<string, unknown>>, on: On) =>
    stream.tab === conversationTab ? messageDrawing(stream, agent, 'row', id, (columns) => ['row', [agent.entry.session, { kind, props }, { columns, surface: browserSurface, key: `row:${id}` }]], on) : undefined

  let settingsRead = ''
  let viewMode: unknown
  const viewModeOf = () => {
    const path = settingsPath()
    const modified = statSync(path, { throwIfNoEntry: false })?.mtimeMs
    const read = `${path}\n${modified}`
    if (read === settingsRead) return viewMode
    settingsRead = read
    const settings: unknown = modified === undefined ? undefined : parse(readFileSync(path, 'utf8'))
    viewMode = isObject(settings) ? settings['viewMode'] : undefined
    return viewMode
  }

  const durationOf = (from: string, to: string) => {
    const seconds = Math.max(Math.round((Date.parse(to) - Date.parse(from)) / 1000), 0)
    const minutes = Math.floor(seconds / 60)
    if (seconds < 60) return `${seconds}s`
    return seconds < 3600 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  }
  const clockOf = (at: string) => {
    const time = new Date(at)
    return `${time.getHours() % 12 || 12}:${String(time.getMinutes()).padStart(2, '0')} ${time.getHours() < 12 ? 'AM' : 'PM'}`
  }
  const outputOf = (output: unknown) => (typeof output === 'string' ? output : JSON.stringify(output)).split('\n').slice(0, 6).join('\n')
  const toggled = (stream: Stream, fold: string, on: On): HandlerData =>
    on(`fold:${fold}`, () => {
      if (!stream.folds.delete(fold)) stream.folds.add(fold)
    })

  const resultRow = (result: ToolResult): FeedItem => ({ id: result.id, kind: 'row', text: outputOf(result.output), ...(result.isError ? { isError: true as const } : {}) })
  const callsOf = (stream: Stream, run: readonly (ToolCall | ToolResult)[], on: On): FeedItem[] => {
    const calls = run.filter((message): message is ToolCall => message.type === ToolCall)
    const label = callsLabel(calls)
    if (label === '') return []
    const results = run.filter((message): message is ToolResult => message.type === ToolResult)
    const fold = `calls:${run[0]?.id}`
    const own = calls.flatMap((call): FeedItem[] => {
      const result = results.find((each) => each.callId === call.callId)
      return [{ id: call.id, kind: 'tool', text: `${call.name}  ${callSummary(call.input)}` }, ...(result === undefined ? [] : [resultRow(result)])]
    })
    const orphans = results.filter((result) => !calls.some((call) => call.callId === result.callId)).map(resultRow)
    return [{ id: fold, kind: 'fold', text: label, onPress: toggled(stream, fold, on), items: stream.folds.has(fold) ? [...own, ...orphans] : [] }]
  }

  const rowsOf = (stream: Stream, agent: Agent, messages: readonly SessionMessage[], on: On, isFocus: boolean): FeedItem[] => {
    const items: FeedItem[] = []
    let run: (ToolCall | ToolResult)[] = []
    const flush = () => {
      if (run.length > 0) items.push(...callsOf(stream, run, on))
      run = []
    }
    for (const message of messages) {
      if (message.type === ToolCall || message.type === ToolResult) {
        run.push(message)
        continue
      }
      flush()
      if (message.type === Prompt) {
        const origin = message.from.type === Mod ? { kind: 'plugin', name: message.from.name } : message.from.type === 'session' ? { kind: 'peer' } : { kind: 'human' }
        if (isFocus && message.from.type === Mod) items.push({ id: `${message.id}:from`, kind: 'row', text: `› Prompt from the ${message.from.name} plugin` })
        const peer = message.from.type === 'session' ? peerOf(message.text) : undefined
        const name = peer?.name ?? message.from.name
        const text = peer?.text ?? (message.from.type === Mod && message.from.name === cmodPluginName ? mailLineOf(message.text) : undefined) ?? message.text
        const from = message.from.type === 'session' && name !== undefined ? { from: { name } } : {}
        items.push({ id: message.id, kind: 'prompt', text, ...optionalDrawing(styledRow(stream, agent, message.id, 'prompt', { text, origin, ...from, isExpanded: false }, on)) })
      } else if (message.type === Reply) {
        items.push({ id: message.id, kind: 'reply', text: message.text, ...optionalDrawing(stream.tab === conversationTab ? styledReply(stream, agent, message.id, message.text, on) : undefined) })
      } else if (message.type === Notice) {
        items.push({ id: message.id, kind: 'row', text: `∷ ${message.text}`, ...optionalDrawing(styledRow(stream, agent, message.id, 'notice', { text: message.text }, on)) })
      } else if (message.type === Command) {
        if (message.name !== '') items.push({ id: message.id, kind: 'prompt', text: `${message.name}${message.args === '' ? '' : ` ${message.args}`}` })
        if (message.output !== '') items.push({ id: `${message.id}:output`, kind: 'row', text: message.output, ...optionalDrawing(styledRow(stream, agent, `${message.id}:output`, 'commandOutput', { text: message.output }, on)) })
      }
    }
    flush()
    return items
  }

  const feedOf = (stream: Stream, agent: Agent, on: On): FeedItem[] => {
    const turns: { readonly id: string | undefined; readonly messages: SessionMessage[] }[] = []
    for (const message of agent.messages.slice(-feedMessages)) {
      const last = turns.at(-1)
      if (last !== undefined && last.id === message.turn) last.messages.push(message)
      else turns.push({ id: message.turn, messages: [message] })
    }
    const isFocus = viewModeOf() === 'focus'
    return turns.flatMap((turn, index): FeedItem[] => {
      const drawn = turn.messages.filter((message) => [Prompt, Reply, ToolCall, ToolResult, Notice, Command].includes(message.type as typeof Prompt))
      const hidden = isFocus && turn.id !== undefined ? turn.messages.filter((message) => !isShownInFocus(message)).length : 0
      const fold = `hidden:${turn.id}`
      const isOpen = stream.folds.has(fold)
      const rows = hidden === 0 || isOpen ? rowsOf(stream, agent, drawn, on, isFocus) : rowsOf(stream, agent, drawn.filter((message) => message.type !== Notice), on, isFocus)
      const first = turn.messages[0]
      const last = turn.messages.at(-1)
      const isEnded = index < turns.length - 1 || !isWorking(agent)
      const ended = turn.id === undefined || !isEnded || first === undefined || last === undefined ? undefined : `✻ Worked for ${durationOf(first.at, last.at)} · done ${clockOf(last.at)}`
      if (hidden === 0) return ended === undefined ? rows : [...rows, { id: `end:${turn.id}`, kind: 'row', text: ended }]
      const count = `${hidden} ${hidden === 1 ? 'message' : 'messages'} hidden`
      return [...rows, { id: fold, kind: 'fold', text: ended === undefined ? count : `${ended} · ${count}`, onPress: toggled(stream, fold, on), items: [] }]
    })
  }

  const tabsOf = (agent: Agent, units: Units | undefined): (UnitTab & { readonly unit: UiUnit })[] => {
    if (units === undefined) return []
    const open = openPages.get(agent.entry.session)
    const pages = units.pages.filter((page) => open?.has(unitKey(page)) === true)
    return [...units.views.map((unit) => ({ key: unitKey(unit), label: unit.title, isClosable: false, unit })), ...pages.map((unit) => ({ key: unitKey(unit), label: unit.title, isClosable: true, unit }))]
  }
  const columnsOf = (stream: Stream) => Math.max(stream.columns - listColumns - 2, fewestColumns)

  const tellShown = (stream: Stream, session: string, units: readonly UiUnit[]) =>
    void callUi('show', [session, `browser:${stream.id}`, units.map(({ mod, id }) => ({ mod, id }))]).catch((error: unknown) => report(`kept what ${session} shows in the browser`, error))
  const shownKey = (shown: ShownUnit | undefined) => (shown === undefined ? '' : `${shown.session}\n${unitKey(shown.unit)}`)
  const showIn = (stream: Stream, next: ShownUnit | undefined) => {
    const was = stream.shown
    if (shownKey(was) === shownKey(next)) return
    stream.shown = next
    clearInterval(stream.renewal)
    stream.renewal = undefined
    if (was !== undefined && was.session !== next?.session) tellShown(stream, was.session, [])
    if (next === undefined) return
    tellShown(stream, next.session, [next.unit])
    stream.renewal = setInterval(() => tellShown(stream, next.session, [next.unit]), showLeaseMs / 2)
  }

  const appDrawing = (session: string, label: string, { uri }: AppRef, { mod, id }: UiUnit): ElementData => {
    const read = fetchedOf(`${session}\nresource\n${uri}`, () => callUi('readResource', [session, uri]))
    if (read.failure !== undefined) return { $cmodElement: 'Text', props: { color: 'error', children: `${label} could not load its app: ${read.failure}` } }
    if (resourceText(read.value) === undefined) return { $cmodElement: 'Text', props: { dimColor: true, children: `Loading ${label}…` } }
    return { $cmodElement: 'App', props: { key: `app:${session}:${uri}`, src: appPath(session, mod, id) } }
  }
  const forwarded = (stream: Stream, tree: unknown, session: string, on: On): unknown => {
    if (Array.isArray(tree)) return tree.map((each: unknown) => forwarded(stream, each, session, on))
    if (!isObject(tree)) return tree
    const handler = tree['$cmodHandler']
    if (typeof handler === 'number') return on(`unit:${session}:${handler}`, (input) => pressUnit(stream, session, handler, input))
    return Object.fromEntries(Object.entries(tree).map(([key, each]) => [key, forwarded(stream, each, session, on)]))
  }
  const pressUnit = (stream: Stream, session: string, handler: number, input: PressInput) =>
    void callUi('press', [session, handler, pressOf(input)]).catch((error: unknown) => {
      stream.notice = `That control did not run: ${messageOf(error)}`
      redrawSoon(stream)
    })

  let visitWrites = Promise.resolve()
  const visit = (session: SessionId, at: string) => {
    visits.set(session, at)
    visitWrites = visitWrites.then(async () => void (await sessions.call(session, 'visit', at))).catch((error: unknown) => report(`kept the visit of ${session} only in memory`, error))
  }

  const act = (stream: Stream, agent: Agent, action: 'send' | 'abort', input: object) =>
    void callSessions(agent.store, action, [agent.entry.session, input, { project: agent.entry.cwd }]).catch((error: unknown) => {
      stream.notice = `${action === 'send' ? 'The prompt did not reach' : 'Stop did not reach'} ${agent.entry.title ?? agent.entry.session}: ${messageOf(error)}`
      redrawSoon(stream)
    })

  const actionsOf = (stream: Stream): ScreenActions => {
    const at = () => (stream.cursor === undefined ? undefined : agents.get(stream.cursor))
    const ended = () => {
      const agent = at()
      return agent === undefined ? undefined : lastTurnOf(agent)
    }
    const showUnit = (agent: Agent, key: string, isOpen: boolean) => {
      const [mod = '', id = ''] = key.split('/')
      void callUi(isOpen ? 'open' : 'close', [agent.entry.session, { mod, id }]).catch((error: unknown) => {
        stream.notice = `${isOpen ? 'That page did not open' : 'That page did not close'} in ${agent.entry.title ?? agent.entry.session}: ${messageOf(error)}`
        redrawSoon(stream)
      })
    }
    const move = (by: number) => {
      const shown = visibleRows({ rows: rows(), ...(stream.cursor === undefined ? {} : { cursor: stream.cursor }), isIdleOpen: stream.isIdleOpen })
      const index = shown.findIndex((row) => row.id === stream.cursor)
      const next = shown[Math.min(Math.max(index + by, 0), shown.length - 1)]
      if (next !== undefined && next.id !== stream.cursor) {
        stream.cursor = SessionId.parse(next.id)
        stream.tab = conversationTab
      }
      stream.focus = 'row'
      stream.notice = undefined
    }
    return {
      move,
      open(given) {
        const session = SessionId.parse(given)
        stream.cursor = session
        stream.isPlaceShown = true
        stream.focus = 'prompt'
        stream.notice = undefined
        const agent = agents.get(session)
        const last = agent === undefined ? undefined : lastTurnOf(agent)
        if (last?.reason !== 'answered') return
        visit(session, new Date().toISOString())
      },
      done() {
        const last = ended()
        if (stream.cursor === undefined || last === undefined) return
        visit(stream.cursor, new Date().toISOString())
        move(1)
      },
      unread() {
        const last = ended()
        if (stream.cursor === undefined || last === undefined) return
        visit(stream.cursor, new Date(Date.parse(last.at) - 1).toISOString())
      },
      toggleIdle() {
        stream.isIdleOpen = !stream.isIdleOpen
      },
      showTab(tab) {
        stream.tab = tab
      },
      closeTab(tab) {
        const agent = at()
        if (agent === undefined || openPages.get(agent.entry.session)?.delete(tab) !== true) return
        if (stream.tab === tab) stream.tab = conversationTab
        showUnit(agent, tab, false)
      },
      openPage(page) {
        const agent = at()
        if (agent === undefined) return
        openPagesOf(agent.entry.session).add(unitKey(page))
        stream.tab = unitKey(page)
        showUnit(agent, unitKey(page), true)
      },
      prompt(text) {
        const agent = at()
        if (agent === undefined || text.trim() === '') return
        act(stream, agent, 'send', { type: Prompt, text, as: Person })
        stream.sent += 1
        stream.focus = 'prompt'
        stream.notice = undefined
      },
      stop() {
        const agent = at()
        if (agent !== undefined) act(stream, agent, 'abort', {})
      },
      showList() {
        stream.isPlaceShown = false
        stream.focus = 'row'
      },
      jump(place, tab) {
        if (!agents.has(SessionId.parse(place))) return
        stream.cursor = SessionId.parse(place)
        stream.tab = tab
        stream.isPlaceShown = true
        stream.focus = 'row'
        stream.notice = undefined
      },
    }
  }

  const quickOf = (listed: readonly AgentRow[]): QuickEntry[] =>
    listed.flatMap((row) => {
      const agent = agents.get(SessionId.parse(row.id))
      if (agent === undefined) return []
      const views = (unitsOf(agent)?.views ?? []).map((unit) => ({ place: row.id, tab: unitKey(unit), label: `${row.title} › ${unit.title}` }))
      return agent.computer === undefined ? [{ place: row.id, tab: conversationTab, label: `${row.title}  ${row.project}` }, ...views] : views
    })
  const screenOf = (stream: Stream, on: On): Screen => {
    const listed = rows()
    const quick = quickOf(listed)
    const linked = stream.link === undefined ? undefined : agents.get(stream.link.session as SessionId)
    if (stream.link !== undefined && linked !== undefined) {
      stream.cursor = linked.entry.session
      stream.tab = stream.link.tab
      if (unitsOf(linked) !== undefined) stream.link = undefined
    }
    if (stream.cursor === undefined || !agents.has(stream.cursor)) stream.cursor = listed[0] === undefined ? undefined : SessionId.parse(listed[0].id)
    const agent = stream.cursor === undefined ? undefined : agents.get(stream.cursor)
    if (agent === undefined) {
      showIn(stream, undefined)
      return { rows: listed, quick, tab: stream.tab, isIdleOpen: stream.isIdleOpen, isPlaceShown: false, focus: stream.focus, sent: stream.sent, ...(stream.notice === undefined ? {} : { notice: stream.notice }) }
    }
    const row = listed.find((each) => each.id === agent.entry.session) ?? rowOf(agent)
    const units = unitsOf(agent)
    const tabs = tabsOf(agent, units)
    const shown = tabs.find((tab) => tab.key === stream.tab) ?? (agent.computer === undefined ? undefined : tabs[0])
    stream.tab = shown?.key ?? conversationTab
    showIn(stream, shown === undefined ? undefined : { session: agent.entry.session, unit: shown.unit })
    const drawn =shown === undefined ? undefined : drawnOf(agent.entry.session, shown.unit, columnsOf(stream))
    const drawing = drawn === undefined ? undefined : drawn.failure !== undefined ? ({ $cmodElement: 'Text', props: { color: 'error', children: `${shown?.label ?? 'It'} could not draw: ${drawn.failure}` } } satisfies ElementData) : drawn.value === undefined || drawn.value === null ? undefined : isApp(drawn.value) && shown !== undefined ? appDrawing(agent.entry.session, shown.label, drawn.value.app, shown.unit) : (forwarded(stream, drawn.value, agent.entry.session, on) as ElementData)
    const wait = waitOf(agent)
    const contextPercent = agent.summary?.contextPercent
    return {
      rows: listed,
      quick,
      cursor: agent.entry.session,
      tab: stream.tab,
      isIdleOpen: stream.isIdleOpen,
      isPlaceShown: stream.isPlaceShown,
      focus: stream.focus,
      sent: stream.sent,
      ...(stream.notice === undefined ? {} : { notice: stream.notice }),
      open: {
        row,
        model: agent.summary?.model ?? '',
        ...(contextPercent === undefined ? {} : { contextPercent }),
        isWorking: isWorking(agent),
        ...(wait === undefined || row.group !== 'needs' ? {} : { waiting: row.reason }),
        ...(row.reason === stoppedRunning ? { state: stoppedRunning } : {}),
        feed: feedOf(stream, agent, on),
        tabs: tabs.map(({ key, label, isClosable }) => ({ key, label, isClosable })),
        pages: units?.pages.filter((each) => openPages.get(agent.entry.session)?.has(unitKey(each)) !== true) ?? [],
        ...(drawing === undefined ? {} : { page: drawing }),
        ...(agent.computer === undefined ? {} : { isComputer: true as const }),
      },
    }
  }

  const render = (stream: Stream) => {
    stream.timer = undefined
    if (stream.send === undefined) return
    const controls = new Map<number, PressHandler>()
    const used = new Set<string>()
    const on: On = (token, run): HandlerData => {
      const number = stream.numbers.get(token) ?? (lastNumber += 1)
      stream.numbers.set(token, number)
      used.add(token)
      controls.set(number, run)
      return { $cmodHandler: number }
    }
    const html = htmlOf(appScreen(screenOf(stream, on), actionsOf(stream), on), highlighted)
    stream.controls = controls
    for (const token of stream.numbers.keys()) if (!used.has(token)) stream.numbers.delete(token)
    watchFeeds()
    if (stream.focus === 'prompt') {
      stream.focus = 'row'
      redrawSoon(stream)
    }
    if (html === stream.html) return
    stream.draw += 1
    stream.html = html
    stream.send('screen', { draw: stream.draw, html })
  }
  const redrawSoon = (stream: Stream) => {
    stream.timer ??= setTimeout(() => render(stream), redrawMs)
  }
  const redrawAll = () => {
    for (const stream of streams.values()) redrawSoon(stream)
  }

  const press = (body: unknown) => {
    if (!isObject(body)) throw new Refusal(400, 'A press is a JSON object.')
    const { stream: id, handler, key, kind, value, href } = body
    const stream = typeof id === 'string' ? streams.get(id) : undefined
    if (stream === undefined) throw new Refusal(410, 'This page lost its place in cmod web. Reload it.')
    if (typeof handler !== 'number' || typeof key !== 'string' || !inputKinds.has(kind)) throw new Refusal(400, 'A press is { stream, handler, key, kind }.')
    const run = stream.controls.get(handler)
    if (run === undefined) throw new Refusal(409, `${key === '' ? 'That control' : key} is no longer on the screen, so nothing ran.`)
    run({ kind: kind as string, key, ...(typeof value === 'string' ? { value } : {}), ...(typeof href === 'string' ? { href } : {}) })
    redrawSoon(stream)
  }

  const shownIn = (session: SessionId, key: string, isOpen: boolean) => {
    if (isOpen) openPagesOf(session).add(key)
    else openPages.get(session)?.delete(key)
    for (const stream of streams.values()) if (stream.cursor === session && (isOpen || stream.tab === key)) stream.tab = isOpen ? key : conversationTab
    redrawAll()
  }

  const readFeed = async (agent: Agent) => {
    const { session, cwd: project } = agent.entry
    const after = agent.messages.at(-1)?.id
    const messages = await callSessions<SessionMessage[]>(agent.store, 'read', [session, 'messages', { project, ...(after === undefined ? {} : { after }), last: feedMessages }])
    if (feeds.get(session)?.agent !== agent) return
    const held = new Set(agent.messages.map((message) => message.id))
    agent.messages = [...agent.messages, ...messages.filter((message) => message.task === undefined && !held.has(message.id))].slice(-keptMessages)
    redrawAll()
  }
  const dropFeed = (session: SessionId, { agent, subscription }: Watched) => {
    subscription.remove()
    agent.messages = []
    feeds.delete(session)
  }
  const watchFeeds = () => {
    if (watched === undefined) return
    const shown = new Set([...streams.values()].flatMap((each) => (each.send === undefined || each.cursor === undefined ? [] : [each.cursor])))
    for (const [session, feed] of feeds) if (!shown.has(session) || agents.get(session) !== feed.agent) dropFeed(session, feed)
    for (const session of shown) {
      const agent = agents.get(session)
      if (agent === undefined || agent.computer !== undefined || feeds.has(session)) continue
      const readFeedSoon = (agent.readFeedSoon ??= oneAtATime(`shows no new messages of ${session}`, () => readFeed(agent)))
      const subscription = hearSessions(agent.store, [session], feedChanges, readFeedSoon)
      feeds.set(session, { agent, subscription })
      void subscription.ready.then(readFeedSoon)
    }
  }

  const readSession = async (agent: Agent) => {
    const { session } = agent.entry
    const changes = agent.changes
    const summary = await findSession((method, args) => callSessions(agent.store, method, args), session, { running: true })
    if (agents.get(session) !== agent) return
    if (agent.store === undefined) agent.summary = newestOf(agent, summary, changes)
    else if (summary?.isRunning === true) {
      agent.summary = summary
      agent.entry = storedEntry(summary)
    } else forget(session)
    redrawAll()
  }
  const readSessionSoon = (agent: Agent) => (agent.readSessionSoon ??= oneAtATime(`kept the status of ${agent.entry.session} it read last`, () => readSession(agent)))()

  const guarded = (doing: string, run: () => void) => () => {
    try {
      run()
    } catch (error) {
      report(doing, error)
    }
  }

  const summarizeSoon = oneAtATime('kept the models, colors, projects, and statuses it read last', async () => {
    const changes = new Map([...agents.values()].map((agent) => [agent, agent.changes]))
    const listed = new Map((await callOwn<SessionData[]>(sessionsInterface, 'sessions', [{ everyProject: true, running: true }])).map((summary) => [summary.id, summary]))
    for (const agent of agents.values()) if (agent.store === undefined && agent.computer === undefined) agent.summary = newestOf(agent, listed.get(agent.entry.session), changes.get(agent))
    redrawAll()
  })

  const readRegistry = guarded('kept the sessions it listed last', () => {
    registryTimer = undefined
    const entries = sessions.running()
    const running = new Set<string>(entries.map((entry) => entry.session))
    let isChanged = false
    for (const [id, agent] of agents) {
      if (running.has(id) || agent.store !== undefined || agent.computer !== undefined) continue
      forget(id)
      isChanged = true
    }
    for (const session of openPages.keys()) if (!running.has(session)) openPages.delete(session)
    for (const entry of entries) {
      const known = agents.get(entry.session)
      if (known?.store !== undefined) {
        forget(entry.session)
      } else if (known !== undefined) {
        known.entry = entry
        continue
      }
      agents.set(entry.session, { entry, summary: undefined, messages: [] })
      isChanged = true
    }
    if (isChanged) summarizeSoon()
    redrawAll()
  })
  const readRegistrySoon = () => {
    registryTimer ??= setTimeout(readRegistry, 0)
  }

  const storeKey = ({ mod, program, device }: ProviderIdentity) => `${device?.id ?? ''}\n${mod}\n${program ?? ''}`
  const isOn = (agent: Agent | undefined, key: string) => agent?.store !== undefined && storeKey(agent.store) === key
  const readStore = async (store: ProviderIdentity) => {
    const listed = await callSessions<SessionData[]>(store, 'sessions', [{ everyProject: true, running: true }])
    const key = storeKey(store)
    const ids = new Set(listed.map(({ id }) => id))
    for (const [id, agent] of agents) if (isOn(agent, key) && !ids.has(id)) forget(id)
    for (const summary of listed) {
      const known = agents.get(summary.id)
      if (known === undefined) agents.set(summary.id, { entry: storedEntry(summary), summary, messages: [], store })
      else if (isOn(known, key)) {
        known.summary = summary
        known.entry = storedEntry(summary)
      }
    }
    redrawAll()
  }
  const followStore = (store: ProviderIdentity, failed: () => void): Subscription => {
    const key = storeKey(store)
    const relist = oneAtATime(`kept the sessions ${store.device?.name ?? store.mod} listed last`, () => readStore(store))
    const subscription = hearSessions(
      store,
      [],
      listChanges,
      ({ session, part }) => {
        const agent = agents.get(session)
        if (agent === undefined) {
          if (part === 'running') relist()
        } else if (isOn(agent, key)) readSessionSoon(agent)
      },
      failed,
    )
    void subscription.ready.then(relist)
    return subscription
  }
  const followStoresSoon = oneAtATime('kept the sessions providers it listed last', async () => {
    const listed = await sessions.providers.list(sessionsInterface)
    if (watched === undefined) return
    const keys = new Set(listed.map(storeKey))
    for (const [key, subscription] of stores) {
      if (keys.has(key)) continue
      subscription.remove()
      stores.delete(key)
    }
    for (const [id, agent] of agents) if (agent.store !== undefined && !keys.has(storeKey(agent.store))) forget(id)
    for (const store of listed) {
      const key = storeKey(store)
      if (stores.has(key)) continue
      const followed: Subscription = followStore(store, () => {
        if (stores.get(key) === followed) stores.delete(key)
      })
      stores.set(key, followed)
    }
    redrawAll()
  })

  const changedHere = ({ session, part, data, status }: SessionsChange) => {
    readRegistrySoon()
    const agent = agents.get(session)
    if (part === 'running' || agent === undefined || agent.store !== undefined || agent.computer !== undefined) return
    const { whole, status: statuses } = agent.changes ?? { whole: 0, status: 0 }
    if (data !== undefined) agent.summary = data
    else if (status !== undefined && agent.summary !== undefined) agent.summary = { ...withoutStatus(agent.summary), ...status }
    else return readSessionSoon(agent)
    agent.changes = data === undefined ? { whole, status: statuses + 1 } : { whole: whole + 1, status: statuses }
    redrawAll()
  }
  const followComputersSoon = oneAtATime('kept the computer views it listed last', async () => {
    const mods = new Set(await sessions.computerViewMods())
    if (watched === undefined) return
    for (const [id, agent] of agents) if (agent.computer !== undefined && !mods.has(agent.computer)) forget(id)
    for (const mod of mods) {
      const session = SessionId.parse(`${computerPlace}${mod}`)
      if (!agents.has(session)) agents.set(session, { entry: { session, cwd: '', title: mod }, summary: undefined, messages: [], computer: mod })
    }
    redrawAll()
  })
  const startWatching = () => {
    if (watched !== undefined) return
    const local = hearSessions(undefined, [], listChanges, changedHere)
    const providers = listen(providersInterface, 'Change', followStoresSoon, { interface: sessionsInterface })
    const computers = listen(providersInterface, 'Change', followComputersSoon, { interface: computerViewsInterface })
    watched = [local, providers, computers]
    void computers.ready.then(followComputersSoon)
    void local.ready.then(() => {
      readRegistry()
      summarizeSoon()
    })
    void providers.ready.then(followStoresSoon)
  }
  const stopWatching = () => {
    for (const each of [...(watched ?? []), ...stores.values()]) each.remove()
    for (const [session, feed] of feeds) dropFeed(session, feed)
    for (const [id, agent] of agents) if (agent.store !== undefined || agent.computer !== undefined) forget(id)
    watched = undefined
    stores.clear()
  }

  const stream = (request: Request, url: URL, server: Server<undefined>): Response => {
    const id = url.searchParams.get('stream') ?? ''
    if (!/^[\w-]{1,64}$/.test(id)) throw new Refusal(400, 'A stream names itself with ?stream=<id>.')
    const columns = Math.max(Math.floor(Number(url.searchParams.get('columns'))) || 0, listColumns + fewestColumns)
    const known = streams.get(id)
    const linkedSession = url.searchParams.get('session')
    const linkedTab = url.searchParams.get('view')
    const opened: Stream = known ?? { id, send: undefined, columns, cursor: undefined, tab: conversationTab, isIdleOpen: false, isPlaceShown: false, focus: 'row', sent: 0, notice: undefined, draw: 0, html: '', expiry: undefined, renewal: undefined, timer: undefined, controls: new Map(), numbers: new Map(), folds: new Set(), shown: undefined, link: undefined }
    if (known === undefined && linkedSession !== null && linkedTab !== null) opened.link = { session: linkedSession, tab: linkedTab }
    clearTimeout(opened.expiry)
    opened.expiry = undefined
    opened.columns = columns
    opened.html = ''
    streams.set(id, opened)
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        opened.send = (event: string, data: object) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        startWatching()
        render(opened)
      },
      cancel() {
        opened.send = undefined
        showIn(opened, undefined)
        opened.expiry = setTimeout(() => streams.delete(id), keptStreamMs).unref()
        if ([...streams.values()].some((each) => each.send !== undefined)) watchFeeds()
        else stopWatching()
      },
    })
    server.timeout(request, 0)
    return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } })
  }

  const appUriOf = async (session: string, mod: string, id: string): Promise<string> => {
    const drawn = await callUi('draw', [session, { mod, id }, { columns: 80, surface: browserSurface }])
    if (!isApp(drawn)) throw new Refusal(404, `${mod}/${id} of ${session} is not an app.`)
    return drawn.app.uri
  }
  const appHeaders = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }
  const rpcFailure = (id: unknown, code: number, message: string) => Response.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

  const callAppTool = async (session: string, mod: string, text: string): Promise<Response> => {
    const body: unknown = text.startsWith('{') ? JSON.parse(text) : undefined
    const request = isObject(body) ? body : {}
    const params = isObject(request['params']) ? request['params'] : {}
    const name = params['name']
    const input = params['arguments'] ?? {}
    if (request['method'] !== 'tools/call' || typeof name !== 'string' || !/^[\w-]{1,128}$/.test(name) || !isObject(input)) return rpcFailure(request['id'], -32602, 'tools/call takes { name, arguments } with a tool name of letters, digits, _, and -.')
    const agent = agents.get(session as SessionId)
    if (agent === undefined) return rpcFailure(request['id'], -32602, `${session} is not a session cmod web knows.`)
    const tool = `mcp__${mod}__${name}`
    try {
      const result = await callSessions<{ readonly output?: unknown; readonly isError?: boolean }>(agent.store, 'callTool', [session, { name: tool, input }, { project: agent.entry.cwd }])
      const text = typeof result.output === 'string' ? result.output : JSON.stringify(result.output ?? null)
      return Response.json({ jsonrpc: '2.0', id: request['id'] ?? null, result: { content: [{ type: 'text', text }], isError: result.isError === true } })
    } catch (error) {
      return rpcFailure(request['id'], -32000, `${tool} failed: ${messageOf(error)}`)
    }
  }

  const appRoute = async (request: Request, server: Server<undefined>, session: string, mod: string, id: string, rest: string): Promise<Response> => {
    const uri = await appUriOf(session, mod, id)
    const base = appPath(session, mod, id)
    if (rest === '/tools/call') {
      if (request.method !== 'POST') throw new Refusal(404, `cmod web has no ${request.method} ${base}${rest}.`)
      const body = await request.text()
      return callAppTool(session, mod, body)
    }
    if (request.method !== 'GET') throw new Refusal(404, `cmod web has no ${request.method} ${base}${rest}.`)
    if (rest === '/document') {
      if (request.headers.get('sec-fetch-dest') !== 'iframe') throw new Refusal(403, 'cmod web gives an app its document only to the iframe of its host page.')
      const read = await callUi('readResource', [session, uri])
      const text = resourceText(read)
      if (text === undefined) throw new Refusal(404, `${uri} has no text.`)
      return new Response(text, { headers: { ...appHeaders, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': appPolicy } })
    }
    if (rest === '/events') {
      server.timeout(request, 0)
      let watching: ((changed: string, at: string) => void) | undefined
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            watching = (changed, at) => {
              if (changed === session && at === uri) controller.enqueue(encoder.encode('event: updated\ndata: {}\n\n'))
            }
            appWatchers.add(watching)
            controller.enqueue(encoder.encode(': open\n\n'))
          },
          cancel() {
            if (watching !== undefined) appWatchers.delete(watching)
          },
        }),
        { headers: { ...appHeaders, 'content-type': 'text/event-stream' } },
      )
    }
    const nonce = randomBytes(16).toString('base64')
    return new Response(appHostPage(nonce, { base, uri, version: coreVersion }), {
      headers: { ...appHeaders, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'self'; frame-ancestors 'self'` },
    })
  }

  const route = async (request: Request, url: URL, server: Server<undefined>): Promise<Response> => {
    if (request.method === 'GET' && url.pathname === '/') {
      const nonce = randomBytes(16).toString('base64')
      return new Response(webPage(nonce), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
          'referrer-policy': 'no-referrer',
        },
      })
    }
    if (request.method === 'GET' && url.pathname === '/api/stream') return stream(request, url, server)
    if (request.method === 'POST' && url.pathname === '/api/press') {
      press(await request.json())
      return Response.json({})
    }
    const appMatch = /^\/apps\/([^/]+)\/([^/]+)\/([^/]+)(\/document|\/events|\/tools\/call)?$/.exec(url.pathname)
    if (appMatch !== null) return await appRoute(request, server, decodeURIComponent(appMatch[1] ?? ''), decodeURIComponent(appMatch[2] ?? ''), decodeURIComponent(appMatch[3] ?? ''), appMatch[4] ?? '')
    throw new Refusal(404, `cmod web has no ${request.method} ${url.pathname}.`)
  }

  const page = (at: number) =>
    Bun.serve({
      hostname: '127.0.0.1',
      port: at,
      reusePort: false,
      idleTimeout: idleSeconds,
      async fetch(request, server) {
        const host = request.headers.get('host') ?? ''
        const origin = request.headers.get('origin')
        const isTailnet = isOwnTailnet(request, host)
        const own = `${isTailnet ? 'https' : 'http'}://${host}`
        if (!isTailnet && host !== `127.0.0.1:${server.port}` && host !== `localhost:${server.port}`) return Response.json({ error: 'cmod web answers only 127.0.0.1, localhost, and you on your tailnet.' }, { status: 421 })
        const url = new URL(request.url)
        if (url.pathname.startsWith('/rpc')) return Response.json({ error: "cmod web takes a session's calls only on cmod serve's socket." }, { status: 403 })
        if (origin !== null ? origin !== own : request.method !== 'GET') return Response.json({ error: `cmod web takes a change only from its own page, and this came from ${origin ?? 'no page'}.` }, { status: 403 })
        try {
          return await route(request, url, server)
        } catch (error) {
          if (error instanceof Refusal) return Response.json({ error: error.message }, { status: error.status })
          return Response.json({ error: messageOf(error) }, { status: 500 })
        }
      },
    })
  let server: Server<undefined> | undefined

  void sessions.visits().then(
    (saved) => {
      visits = new Map(Object.entries(saved))
      redrawAll()
    },
    (error: unknown) => report('starts with no visits', error),
  )
  const close = async () => {
    const was = server
    server = undefined
    await was?.stop(true)
  }
  return {
    listen(port) {
      if (!isHearingUi) {
        isHearingUi = true
        listen(uiInterface, 'Change', (change: { readonly session: string; readonly part: string; readonly uri?: string }) => {
          refetch(change.part === 'resources' ? `${change.session}\nresource\n${change.uri ?? ''}` : `${change.session}\nunits`)
          if (change.part === 'resources') for (const each of appWatchers) each(change.session, change.uri ?? '')
        })
        listen(uiInterface, 'Redraw', ({ session, mod, id }: { readonly session: string; readonly mod: string; readonly id: string }) => refetch(`${session}\ndraw\n${mod}/${id}\n`))
        listen(uiInterface, 'Open', ({ session, mod, id }: { readonly session: string; readonly mod: string; readonly id: string }) => shownIn(SessionId.parse(session), `${mod}/${id}`, true))
        listen(uiInterface, 'Close', ({ session, mod, id }: { readonly session: string; readonly mod: string; readonly id: string }) => shownIn(SessionId.parse(session), `${mod}/${id}`, false))
        listen(uiInterface, 'Notify', ({ session, title, text }: { readonly session: string; readonly title: string; readonly text: string }) => {
          for (const each of streams.values()) each.send?.('notify', { place: session, title, text })
        })
      }
      if (server !== undefined) return server.port ?? port
      try {
        server = page(port)
      } catch (error) {
        if (port === 0 || (error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
        server = page(0)
      }
      return server.port ?? port
    },
    close,
    async stop() {
      for (const each of streams.values()) {
        clearInterval(each.renewal)
        clearTimeout(each.expiry)
      }
      clearTimeout(registryTimer)
      stopWatching()
      following.abort()
      sessions.interfaces.closed(app)
      await close()
      await visitWrites
    },
  }
}

const appPolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self'"

const appPath = (session: string, mod: string, id: string) => `/apps/${[session, mod, id].map((part) => encodeURIComponent(part).replace(/%3A/g, ':')).join('/')}`

const resourceText = (value: unknown): string | undefined => {
  const text = isObject(value) && Array.isArray(value['contents']) && isObject(value['contents'][0]) ? value['contents'][0]['text'] : undefined
  return typeof text === 'string' ? text : undefined
}

type AppRef = { readonly uri: string; readonly fallback: string }

const isApp = (value: unknown): value is { readonly app: AppRef } => isObject(value) && isObject(value['app']) && typeof value['app']['uri'] === 'string'

function pressOf({ kind, key, value, href }: PressInput): object {
  const at = { surface: browserSurface, key }
  if (kind === 'change' || kind === 'submit') return { ...at, kind, value: value ?? '' }
  if (kind === 'select') return { ...at, value: value ?? '' }
  if (kind === 'link') return { ...at, link: { href: href ?? '' } }
  return at
}

const statusKeys: ReadonlySet<string> = new Set(['process', 'waitingFor', 'contextPercent', 'lastTurn', 'openCall'] satisfies (keyof SessionStatusData)[])

function withoutStatus(summary: SessionData): SessionData {
  return Object.fromEntries(Object.entries(summary).filter(([key]) => !statusKeys.has(key))) as SessionData
}

function newestOf({ summary, changes }: Agent, read: SessionData | undefined, before: Agent['changes']): SessionData | undefined {
  if (summary === undefined || read === undefined || changes === before) return read
  if ((changes?.whole ?? 0) !== (before?.whole ?? 0)) return summary
  return { ...withoutStatus(read), ...Object.fromEntries(Object.entries(summary).filter(([key]) => statusKeys.has(key))) }
}

function storedEntry(summary: SessionData): Entry {
  return { session: summary.id, cwd: summary.cwd, title: summary.title }
}
