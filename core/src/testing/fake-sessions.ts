import { MailId, MessageId, mintAgentId, noSession, unsavedMail, ProcessId, Sequence, SessionId, SubagentId, unsavedTask } from '../ids.js'
import { claudeCodeHarness, holdsMetadata, isObject, runningSettings, updateOf, withMetadataEntry, type Metadata, type SessionMetadata } from '../records.js'
import { AttachedFile, attachmentNameOf, type AttachmentType } from '../session/context/turn/message/attached-file.js'
import { InstructionFile } from '../session/context/turn/message/instruction-file.js'
import { Message, messagesOf, noFiles, searchText, skillPrefix, type Row } from '../session/context/turn/message/message.js'
import { Note } from '../session/context/turn/message/note.js'
import { Notice } from '../session/context/turn/message/notice.js'
import { Prompt } from '../session/context/turn/message/prompt.js'
import { Reply } from '../session/context/turn/message/reply.js'
import { Mod, Person, Schedule, type Sender } from '../session/context/turn/message/sender.js'
import { taskContext, withContext } from '../runtime/mail-context.js'
import { Send, Session, type Mail, type SessionProcess } from '../session/session.js'
import { Subagent, SubagentStart } from '../session/subagent.js'
import { Skill } from '../session/context/turn/message/skill.js'
import { ToolCall } from '../session/context/turn/message/tool-call.js'
import { ToolResult } from '../session/context/turn/message/tool-result.js'
import { createConversation, emptyConversation, placedMessage, searchLimit, tasksWithAgents, type ContextData, type Conversation, type SessionChange, type SessionData, type TaskData, type TurnData, type TurnEnding } from '../session/conversation.js'
import type { Decide, Place } from '../runtime/before.js'
import type { ModSession } from '../harness.js'
import { testDevice } from '../claude-code/testing/fake-claude.js'
import { conversationMethods, isHeardBy, resultOf, type Listened, type SessionColor, type ToldMetadata } from '../runtime/sessions.js'
import { receivedMatcher } from '../utils/matcher.js'
import { firstLine, messageOf } from '../utils/text.js'

export type MessageDraft =
  | { readonly type: typeof Prompt; readonly text: string; readonly from?: Sender }
  | { readonly type: typeof Note; readonly text: string; readonly from?: Sender }
  | { readonly type: typeof Reply; readonly text: string }
  | { readonly type: typeof ToolCall; readonly name: string; readonly input?: Readonly<Record<string, unknown>>; readonly callId?: string }
  | { readonly type: typeof ToolResult; readonly callId: string; readonly output: string; readonly isError?: boolean }
  | { readonly type: typeof Skill; readonly name: string; readonly text: string }
  | { readonly type: typeof InstructionFile; readonly path: string; readonly text: string }
  | { readonly type: typeof AttachedFile; readonly path: string; readonly attachmentType: AttachmentType; readonly text: string }
  | { readonly type: typeof Notice; readonly text: string }

export type FakeSession = Partial<Omit<SessionData, 'id' | 'parent' | 'forkedFrom'>> & {
  readonly id: string
  readonly parent?: string
  readonly forkedFrom?: string
  readonly messages?: readonly MessageDraft[]
}

type Kept = {
  data: SessionData
  readonly conversation: Conversation
  readonly messages: Message[]
  readonly turns: Map<string, TurnData>
  readonly contexts: Map<number, ContextData>
  readonly tasks: Map<string, TaskData>
}

const testEpoch = 'test'

type Heard = { readonly event: Listened['event']; readonly matcher: unknown }

export type StartedSubagent = { readonly title: string; readonly agentType?: string; readonly model?: string; readonly openedBy?: string; readonly parent?: SubagentId; readonly isBackground?: true; readonly forkedFrom?: SessionId; readonly metadata?: Metadata; readonly id?: SessionId }


export type FakeSessions = {
  answer(caller: string, method: string, input: unknown): unknown
  add(draft: MessageDraft, task?: SubagentId): Message[]
  draft(draft: MessageDraft, task?: SubagentId): Message
  place(): Place
  wants(mod: string, event: string): boolean
  endTurn(ending?: TurnEnding, task?: SubagentId): void
  compact(): void
  startSubagent(subagent: StartedSubagent): SubagentId
  start(id: string): void
  color(): SessionColor
  metadata(): ToldMetadata
  process(): SessionData['process']
  recolor(color: string | undefined): SessionColor
  lastTurn(): TurnData | undefined
  readonly sent: { readonly session: SessionId; readonly task?: SubagentId; readonly type: string; readonly text: string; readonly as?: string; readonly from?: SessionId }[]
  readonly ended: { readonly session: SessionId; readonly message?: string }[]
  readonly held: { readonly mod: string; readonly id: string }[]
  keepMail(mail: Omit<Mail, 'id'> & { readonly id?: MailId }): Mail
  nextMailId(): MailId
}

export function fakeSessions({ project, cwd, given, push, changed, callTool, listAgents, decide, invalidateOffers }: { readonly project: () => string; readonly cwd: () => string; readonly given: readonly FakeSession[]; readonly push: (mod: string, session: SessionId, change: SessionChange) => void; readonly changed: (session: SessionId, part: 'running' | 'title' | 'metadata') => void; readonly callTool: ModSession['agent']['call']; readonly listAgents: ModSession['agent']['list']; readonly decide: Decide; readonly invalidateOffers: (agentIds: readonly string[], breakPromptCache: boolean) => void }): FakeSessions {
  const kept = new Map<string, Kept>()
  const mailed: Mail[] = []
  const ended: FakeSessions['ended'] = []
  const held: FakeSessions['held'] = []
  const heard = new Map<string, Map<string, readonly Heard[]>>()
  const watches = new Map<string, Map<string, readonly string[]>>()
  const sent: FakeSessions['sent'] = []
  let current = noSession
  let clock = Date.parse('2026-01-01T00:00:00.000Z')
  let ids = 0
  const now = () => new Date((clock += 1000)).toISOString()
  const nextMailId = () => MailId.parse(mailed.length + 1)
  const keepMail = (mail: Omit<Mail, 'id'> & { readonly id?: MailId }): Mail => {
    const kept: Mail = { ...mail, id: mail.id ?? nextMailId() }
    mailed.push(kept)
    return kept
  }

  const keep = (data: Omit<SessionData, keyof SessionMetadata> & Partial<SessionMetadata>): Kept => {
    const session: Kept = { data: { device: { id: testDevice.id, name: testDevice.name }, harness: claudeCodeHarness, isHeadless: false, metadata: {}, ...data }, conversation: createConversation(emptyConversation(data.id)), messages: [], turns: new Map(), contexts: new Map(), tasks: new Map() }
    kept.set(data.id, session)
    return session
  }

  const record = (session: Kept, changes: readonly SessionChange[]) => {
    for (const change of changes) {
      if (change.type === Message) session.messages.push(change.message)
      if ('turn' in change) session.turns.set(change.turn.prompt.id, change.turn)
      if ('context' in change) session.contexts.set(change.context.number, change.context)
      if ('task' in change) session.tasks.set(change.task.id, change.task)
      session.data = { ...session.data, lastAt: change.type === Message ? change.message.at : session.data.lastAt, ...(session.data.title === '' && change.type === Message && change.message.type === Prompt && change.message.from.type === Person ? { title: firstLine(change.message.text) } : {}) }
      for (const [mod, sessions] of heard) {
        if ((sessions.get(session.data.id) ?? []).some(({ event, matcher }) => isHeardBy(event, matcher, change))) push(mod, session.data.id, change)
      }
    }
  }

  const add = (session: Kept, draft: MessageDraft, task?: SubagentId) => {
    const before = session.messages.length
    record(session, session.conversation.add(rowOf(draft, `message-${(ids += 1)}`, now(), cwd()), task))
    return session.messages.slice(before)
  }

  const openTask = (session: Kept, { title, agentType, model, openedBy = '', parent, isBackground, forkedFrom, metadata = {}, id }: StartedSubagent): TaskData => {
    const owner = forkedFrom !== undefined ? { forkedFrom } : isBackground === true ? (agentType === undefined ? {} : { agentType }) : { agentType: agentType ?? 'general-purpose' }
    const data: TaskData = { id: id ?? SessionId.parse(`task-${(ids += 1)}`), title, ...owner, openedBy, openedAt: now(), ...(model === undefined ? {} : { model }), ...(parent === undefined ? {} : { parent }), ...(isBackground === true ? { isBackground } : {}) }
    if (isBackground === true) keep({ id: SessionId.parse(data.id), title, project: session.data.project, cwd: session.data.cwd, model: model ?? session.data.model, parent: session.data.id, metadata, startedAt: data.openedAt, lastAt: data.openedAt, isRunning: true, ...owner })
    record(session, session.conversation.startSubagent(data))
    return data
  }

  for (const each of given) {
    const { id, parent, forkedFrom, ...rest } = each
    const session = keep({ title: '', project: project(), cwd: project(), model: 'test-model', startedAt: now(), lastAt: '', isRunning: false, ...rest, id: SessionId.parse(id), ...(parent === undefined ? {} : { parent: SessionId.parse(parent) }), ...(forkedFrom === undefined ? {} : { forkedFrom: SessionId.parse(forkedFrom) }) })
    for (const draft of each.messages ?? []) add(session, draft)
  }

  const sessionOf = (id: string) => {
    const session = kept.get(id)
    if (session === undefined) throw new Error(`No Claude Code transcript is named ${id}.jsonl. Give it to testMod as { sessions: [{ id: '${id}' }] }.`)
    return session
  }

  const currentSession = () => sessionOf(current)

  const startBackground = async (session: Kept, caller: string, title: string, fresh: Pick<TaskData, 'agentType' | 'model' | 'forkedFrom'>, metadata: unknown, id?: SessionId): Promise<TaskData> => {
    const asked: TaskData = { id: unsavedTask, title, ...fresh, openedBy: '', openedAt: now(), isBackground: true }
    const answer = wantsBefore(caller, SubagentStart) ? await decide(SubagentStart, { type: SubagentStart, task: { ...asked, context: session.conversation.state.context } }) : undefined
    if (answer?.refuse !== undefined) throw new Error(`a beforeSubagentStart listener refused the subagent: ${answer.refuse}`)
    const owner = fresh.forkedFrom === undefined ? (answer?.owner ?? {}) : {}
    const chosen = { ...(owner.agentType === undefined ? {} : { agentType: owner.agentType }), ...(owner.model === undefined ? {} : { model: owner.model }) }
    return openTask(session, { ...fresh, ...chosen, title: answer?.title ?? title, isBackground: true, ...(isObject(metadata) ? { metadata: metadata as Metadata } : {}), ...(id === undefined ? {} : { id }) })
  }

  const colorOf = ({ data: { id, color } }: Kept): SessionColor => ({ session: id, ...(color === undefined ? {} : { color }) })

  const metadataOf = ({ data: { id, harness, parent, forkedFrom, isHeadless, metadata } }: Kept): ToldMetadata => ({ session: id, harness, ...(parent === undefined ? {} : { parent }), ...(forkedFrom === undefined ? {} : { forkedFrom }), isHeadless, metadata })

  const place = (): Place => {
    const { session, agentType, context, contextOpenedAt, turn, tasks, taskTurns, openCalls } = currentSession().conversation.state
    return { session, agentType, context, contextOpenedAt, ...(turn === undefined ? {} : { turn }), tasks, taskTurns, ...(openCalls === undefined ? {} : { openCalls }) }
  }

  const wantsBefore = (mod: string, event: string) => (watches.get(mod)?.get(current) ?? []).includes(event)

  const taskOf = (session: Kept, id: string) => {
    const task = session.tasks.get(id)
    if (task === undefined) throw new Error(`Session ${session.data.id} has no subagent ${id}. Start it with tested.startSubagent.`)
    return task
  }

  const turnsOf = (session: Kept, task: unknown) => [...session.turns.values()].filter((turn) => turn.prompt.task === (typeof task === 'string' ? task : undefined))

  const isUnder = (session: Kept | undefined, task: SubagentId, ancestor: string) => {
    for (let at: string | undefined = task, steps = 0; at !== undefined && steps < 64; at = session?.tasks.get(at)?.parent, steps += 1) if (at === ancestor) return true
    return false
  }

  const lastOf = <Item>(items: readonly Item[], last: unknown): Item[] => (typeof last === 'number' ? items.slice(-last) : [...items])

  const isInScope = (session: Kept, request: Readonly<Record<string, unknown>>) =>
    (request['everyProject'] === true || (request['everyProject'] === undefined && request['running'] === true && request['project'] === undefined) || session.data.project === (typeof request['project'] === 'string' ? request['project'] : project())) &&
    (request['device'] === undefined || session.data.device?.name === request['device'] || session.data.device?.id === request['device']) &&
    session.data.lastAt >= (typeof request['since'] === 'string' ? request['since'] : '') &&
    (request['running'] !== true || session.data.isRunning) &&
    (request['parent'] === undefined || session.data.parent === request['parent']) &&
    holdsMetadata(session.data.metadata, isObject(request['metadata']) ? (request['metadata'] as Metadata) : {})

  const methods: Readonly<Record<string, (request: Readonly<Record<string, unknown>>, caller: string) => unknown>> = {
    [conversationMethods.sessions]: (request) =>
      [...kept.values()]
        .filter((session) => isInScope(session, request))
        .map((session) => session.data)
        .toSorted((first, second) => second.lastAt.localeCompare(first.lastAt)),
    [conversationMethods.session]: (request) => sessionOf(String(request['session'])).data,
    [conversationMethods.subscribeSession](request) {
      const session = sessionOf(String(request['session']))
      const after = request['after']
      if (Sequence.is(after) && Sequence.epochOf(after) === testEpoch) return { sequence: after, changes: [] }
      return { sequence: Sequence.of(testEpoch, 0), changes: [], snapshot: session.data }
    },
    [conversationMethods.harnesses]: () => [claudeCodeHarness],
    [conversationMethods.hold](request, caller) {
      const at = held.findIndex((each) => each.mod === caller && each.id === request['id'])
      if (at !== -1) held.splice(at, 1)
      if (request['isHeld'] === true) held.push({ mod: caller, id: String(request['id']) })
      return null
    },
    async [conversationMethods.start](request, caller) {
      if (!['id', 'title', 'prompt', 'parent'].every((field) => request[field] === undefined || typeof request[field] === 'string')) throw new Error('cmod/Sessions.start takes a task whose id, title, prompt, and parent are text when it gives them.')
      const title = typeof request['title'] === 'string' ? request['title'] : ''
      if (request['asAgent'] !== undefined && (request['asAgent'] !== true || request['parent'] === undefined)) throw new Error('cmod/Sessions.start takes asAgent: true only with the parent whose agent the session joins.')
      if (current !== noSession && request['parent'] === current && request['asAgent'] !== true) {
        const fork = isObject(request['fork']) ? request['fork'] : undefined
        const { agentType, model } = request
        const fresh = { ...(typeof agentType === 'string' ? { agentType } : {}), ...(typeof model === 'string' ? { model } : {}), ...(fork === undefined ? {} : { forkedFrom: SessionId.parse(fork['source']) }) }
        return sessionOf((await startBackground(currentSession(), caller, title, fresh, request['metadata'], typeof request['id'] === 'string' ? SessionId.parse(request['id']) : undefined)).id).data
      }
      const at = now()
      const cwd = typeof request['cwd'] === 'string' ? request['cwd'] : project()
      const agentOfParent = () => {
        const parent = sessionOf(String(request['parent']))
        if (parent.data.agent === undefined) parent.data = { ...parent.data, agent: mintAgentId() }
        return { agent: parent.data.agent as string }
      }
      const joined = request['asAgent'] === true ? agentOfParent() : {}
      const started = keep({ id: SessionId.parse(typeof request['id'] === 'string' ? request['id'] : `started-${(ids += 1)}`), title, project: cwd, cwd, model: typeof request['model'] === 'string' ? request['model'] : '', metadata: isObject(request['metadata']) ? (request['metadata'] as Metadata) : {}, startedAt: at, lastAt: at, isRunning: true, ...(typeof request['agentType'] === 'string' ? { agentType: request['agentType'] } : {}), ...(isObject(request['fork']) ? { forkedFrom: SessionId.parse(request['fork']['source']) } : {}), ...(request['asAgent'] === true ? { parent: SessionId.parse(String(request['parent'])) } : {}), ...joined })
      return started.data
    },
    [conversationMethods.search](request) {
      const words = wordsOf(String(request['text']))
      if (words.length === 0) throw new Error('cmod sessions search takes at least one word to find.')
      const inRecord = (message: Message) => {
        const session = kept.get(message.session)
        const task = request['task']
        if (request['session'] !== undefined && message.session !== request['session']) return false
        if (request['isAgent'] === true && message.task !== task) return false
        if (typeof task === 'string' && (message.task === undefined || !isUnder(session, message.task, task))) return false
        return (request['turn'] === undefined || message.turn === request['turn']) && (request['context'] === undefined || message.context === request['context'])
      }
      const found = [...kept.values()]
        .filter((session) => request['session'] !== undefined || isInScope(session, request))
        .flatMap((session) => session.messages)
        .filter((message) => inRecord(message) && words.every((word) => wordsOf(searchText(message)).includes(word)))
        .toSorted((first, second) => second.at.localeCompare(first.at))
      const before = isObject(request['before']) ? request['before'] : undefined
      const start = before === undefined ? 0 : found.findIndex((message) => message.session === before['session'] && message.id === before['id']) + 1
      return found.slice(start, start + searchLimit)
    },
    [conversationMethods.messages](request) {
      const session = sessionOf(String(request['session']))
      const fits = session.messages.filter((message) => message.task === request['task'] && (request['turn'] === undefined || message.turn === request['turn']))
      const after = typeof request['after'] === 'string' ? fits.findIndex((message) => message.id === request['after']) + 1 : 0
      return lastOf(fits.slice(after), request['last'])
    },
    [conversationMethods.turns]: (request) => lastOf(turnsOf(sessionOf(String(request['session'])), request['task']).filter((turn) => request['context'] === undefined || turn.context === request['context']), request['last']),
    [conversationMethods.contexts](request) {
      const session = sessionOf(String(request['session']))
      if (typeof request['task'] !== 'string') return [...session.contexts.values()]
      const task = taskOf(session, request['task'])
      return [{ number: session.conversation.state.tasks[task.id]?.context ?? 1, openedAt: task.openedAt, ...(task.closedAt === undefined ? {} : { closedAt: task.closedAt }) }]
    },
    async [conversationMethods.tasks](request) {
      const session = String(request['session'])
      const tasks = [...sessionOf(session).tasks.values()].filter((task) => request['all'] === true || task.parent === request['task'])
      return session === current ? tasksWithAgents(tasks, await listAgents()) : tasks
    },
    [conversationMethods.watchBefore](request, caller) {
      const targets = watches.get(caller) ?? new Map<string, readonly string[]>()
      targets.set(String(request['session']), (Array.isArray(request['subscriptions']) ? (request['subscriptions'] as readonly Listened[]) : []).map(({ event }) => event))
      watches.set(caller, targets)
      return null
    },
    [conversationMethods.invalidateOffers](request) {
      const open = Object.values(currentSession().conversation.state.tasks).filter((task) => task.closedAt === undefined)
      invalidateOffers(open.map((task) => task.id), request['breakPromptCache'] === true)
      return null
    },
    async [conversationMethods.act](request, caller) {
      const session = sessionOf(String(request['session']))
      const action = String(request['action'])
      const input = isObject(request['input']) ? request['input'] : {}
      const task = SubagentId.is(request['task']) ? request['task'] : undefined
      if (action === 'visit') {
        session.data = { ...session.data, visitedAt: typeof request['input'] === 'string' ? request['input'] : now() }
        return null
      }
      if (action === 'delete') {
        if (session.data.isRunning) throw new Error(`session ${session.data.id} runs, so it stays. End it first.`)
        kept.delete(session.data.id)
        return null
      }
      const isLive = task === undefined ? session.data.isRunning : session.data.isRunning && taskOf(session, task).closedAt === undefined
      if (action === 'usage') return { model: task === undefined ? session.data.model : (taskOf(session, task).model ?? session.data.model), contextWindow: {} }
      if (action === 'surfaces') return isLive ? ['terminal'] : []
      if (action === 'commands' && isLive) return []
      if (action === 'update') {
        const { metadata, pinned, resting, ...settings } = updateOf(input)
        const running = runningSettings.filter((setting) => settings[setting] !== undefined)
        if (!session.data.isRunning && running.length > 0) throw new Error(`${session.data.id} is not running, so its ${running.join(' and ')} changes when it runs again. Resume it, then update it.`)
        session.data = { ...session.data, ...(pinned === undefined ? {} : { pinned }), ...(resting === undefined ? {} : { resting }), ...(settings.title === undefined ? {} : { title: settings.title }), ...(settings.color === undefined ? {} : { color: settings.color }), ...(settings.model === undefined ? {} : { model: settings.model }), ...(metadata === undefined ? {} : { metadata: withMetadataEntry(session.data.metadata, caller, metadata) }) }
        if (settings.title !== undefined) changed(session.data.id, 'title')
        if (metadata !== undefined) changed(session.data.id, 'metadata')
        return metadata === undefined ? null : metadataOf(session)
      }
      if (action === 'open') {
        session.data = { ...session.data, isRunning: true }
        changed(session.data.id, 'running')
        return { id: ProcessId.of(1, session.data.startedAt), pid: 1, startedAt: session.data.startedAt, status: 'ready', jobs: [], hasBackgroundWork: false, runner: { kind: 'detached' }, isOwned: true } satisfies SessionProcess
      }
      if (!isLive) throw new Error(`session ${task ?? session.data.id} has ended`)
      if (action === 'abort') {
        const open = task === undefined ? session.conversation.state.turn : session.conversation.state.taskTurns[task]
        if (open?.prompt.id !== input['turn']) throw new Error(`turn ${String(input['turn'])} has ended, so there is nothing to stop.`)
        return null
      }
      if (action === 'end') {
        const message = typeof input['message'] === 'string' ? input['message'] : undefined
        session.data = { ...session.data, isRunning: false, end: { reason: 'end', at: now(), by: caller, ...(message === undefined ? {} : { message }), exitCode: null, signal: null } }
        ended.push({ session: session.data.id, ...(message === undefined ? {} : { message }) })
        changed(session.data.id, 'running')
        return { ends: 'now' }
      }
      if (action === 'release') {
        session.data = { ...session.data, isRunning: false }
        changed(session.data.id, 'running')
        return null
      }
      if (action === 'reload' || action === 'restart') return { runs: 'now' }
      if (action === 'send') {
        const author = isObject(input['from']) ? SessionId.parse(input['from']['session']) : input['as'] === Session ? current : undefined
        sent.push({ session: session.data.id, ...(task === undefined ? {} : { task }), type: String(input['type']), text: String(input['text']), ...(input['as'] === Person ? { as: Person } : {}), ...(author === undefined ? {} : { from: author }) })
        if (task !== undefined) return null
        const written: Omit<Mail, 'id'> = { session: session.data.id, to: session.data.id, ...(author === undefined ? {} : { from: author }), type: input['type'] === Note ? Note : Prompt, ...withContext({ text: String(input['text']), ...(typeof input['task'] === 'string' ? { context: taskContext(input['task']) } : {}) }), asUser: input['as'] === Person, sentAt: now(), via: [] }
        const answer = author === current && wantsBefore(caller, Send) ? await decide(Send, { type: Send, mail: { ...written, id: unsavedMail } }) : undefined
        if (answer?.refuse !== undefined) throw new Error(`a beforeSend listener of session ${current} refused the mail: ${answer.refuse}`)
        const from = answer?.from !== undefined && answer.from !== author ? { from: answer.from, sender: current } : {}
        const { id } = keepMail({ ...written, ...from, ...(answer?.text === undefined ? {} : { text: answer.text }), ...(answer?.type === undefined ? {} : { type: answer.type }) })
        return { id, state: 'queued' }
      }
      const text = (key: string) => (typeof input[key] === 'string' ? input[key] : undefined)
      const title = text('title') ?? ''
      if (action === 'startTask' || action === 'fork' || action === 'startBackgroundTask' || action === 'clone' || action === 'forkSession') {
        if (title.trim() === '') throw new Error('a task needs a title.')
        const isClone = action === 'clone' || action === 'forkSession' || (action === 'fork' && input['isBackground'] === true)
        const isBackground = isClone || action === 'startBackgroundTask'
        const forkedFrom = action === 'forkSession' ? SessionId.parse(text('source')) : isClone || action === 'fork' ? session.data.id : undefined
        const agentType = forkedFrom === undefined ? text('agentType') : undefined
        const model = forkedFrom === undefined ? text('model') : undefined
        const fresh = { ...(agentType === undefined ? {} : { agentType }), ...(model === undefined ? {} : { model }), ...(forkedFrom === undefined ? {} : { forkedFrom }) }
        if (!isBackground) return openTask(session, { title, ...fresh })
        if (input['name'] !== undefined) throw new Error('a background task takes no name.')
        return startBackground(session, caller, title, fresh, input['metadata'])
      }
      if (action !== 'callTool') throw new Error(`the test kit answers no ${action} for a session.`)
      if (session.data.id === current) return resultOf(place(), { name: String(input['name']), input: input['input'] as Readonly<Record<string, unknown>>, cwd: project() }, await callTool({ tool: String(input['name']), input: input['input'] as Record<string, unknown> }))
      return { id: '', type: ToolResult, at: now(), session: session.data.id, context: session.conversation.state.context, callId: '', name: '', input: {}, cwd: project(), files: noFiles, output: '', images: [], loadedTools: [], isError: false }
    },
    [conversationMethods.mail](request) {
      const session = String(request['session'])
      const read = mailed.filter((mail) => [mail.session, mail.to, mail.from, mail.sender].includes(SessionId.parse(session)) && (request['id'] === undefined || mail.id === request['id']))
      return typeof request['last'] === 'number' ? read.slice(-request['last']) : read
    },
    [conversationMethods.subscribe](request, caller) {
      const list = Array.isArray(request['subscriptions']) ? (request['subscriptions'] as readonly Listened[]) : []
      const sessions = heard.get(caller) ?? new Map<string, readonly Heard[]>()
      sessions.set(String(request['session']), list.map(({ event, matcher }) => ({ event, matcher: matcher === undefined ? undefined : receivedMatcher(matcher) })))
      heard.set(caller, sessions)
      return null
    },
  }

  return {
    keepMail,
    nextMailId,
    answer(caller, method, input) {
      const run = methods[method]
      if (run === undefined) return undefined
      try {
        return { value: run(isObject(input) ? input : {}, caller) }
      } catch (error) {
        return { deny: messageOf(error) }
      }
    },
    add(draft, task) {
      const session = currentSession()
      return task !== undefined && session.tasks.get(task)?.isBackground === true ? add(sessionOf(task), draft) : add(session, draft, task)
    },
    draft(draft, task) {
      const where = place()
      const [unplaced] = messagesOf(rowOf(draft, `message-${(ids += 1)}`, now(), cwd()), task !== undefined)
      if (unplaced === undefined) throw new Error(`A ${draft.type} draft makes no message.`)
      return placedMessage(where, unplaced, task)
    },
    place,
    wants: wantsBefore,
    endTurn(ending = {}, task) {
      const session = currentSession()
      const background = task === undefined ? undefined : session.tasks.get(task)
      if (background?.isBackground !== true) {
        record(session, session.conversation.endTurn(now(), { reason: 'answered', ...ending }, task))
        return
      }
      const owner = sessionOf(background.id)
      record(owner, owner.conversation.endTurn(now(), { reason: 'answered', ...ending }))
      record(session, session.conversation.endSubagent(background, now()))
    },
    compact() {
      const session = currentSession()
      record(session, session.conversation.add({ id: MessageId.parse(`compact-${(ids += 1)}`), at: now(), type: 'system', name: 'compact_boundary', isMeta: false, isSummary: false, content: [] }))
      record(session, session.conversation.add({ id: MessageId.parse(`compact-${(ids += 1)}`), at: now(), type: 'user', isMeta: false, isSummary: true, content: [{ type: 'text', text: 'This session is being continued from a previous conversation.' }] }))
    },
    startSubagent: (subagent) => openTask(currentSession(), subagent).id,
    start(id) {
      current = SessionId.parse(id)
      const session = kept.get(id) ?? keep({ id: current, title: '', project: project(), cwd: project(), model: 'test-model', startedAt: now(), lastAt: now(), isRunning: true })
      session.data = { ...session.data, isRunning: true }
      if (session.conversation.state.context === 0) record(session, session.conversation.startContext(now()))
    },
    color: () => colorOf(currentSession()),
    metadata: () => metadataOf(currentSession()),
    process: () => currentSession().data.process,
    recolor(color) {
      const session = currentSession()
      const { color: _color, ...data } = session.data
      session.data = color === undefined ? data : { ...data, color }
      return colorOf(session)
    },
    lastTurn: () => [...currentSession().turns.values()].filter((turn) => turn.prompt.task === undefined).at(-1),
    sent,
    ended,
    held,
  }
}

function rowOf(draft: MessageDraft, id: string, at: string, cwd: string): Row {
  const base = { id: MessageId.parse(id), at, isMeta: false, isSummary: false }
  const text = (value: string) => [{ type: 'text', text: value }]
  const origin = (from: Sender | undefined) => (from === undefined || from.type === Person ? { kind: 'human' } : from.type === Mod ? { kind: 'plugin', name: from.name, ...(from.as === Person ? { asUser: true } : {}) } : from.type === 'session' ? { kind: 'peer' } : from.type === Subagent ? { kind: 'task-notification' } : { kind: from.type === Schedule ? 'scheduled-trigger' : from.type, ...(from.name === undefined ? {} : { server: from.name }) })
  if (draft.type === Prompt) return { ...base, type: 'user', content: text(draft.text), origin: origin(draft.from) }
  if (draft.type === Note) return { ...base, type: 'user', isMeta: true, content: text(draft.text), origin: origin(draft.from ?? { type: Mod, name: 'test' }) }
  if (draft.type === Reply) return { ...base, type: 'assistant', content: text(draft.text) }
  if (draft.type === ToolCall) return { ...base, type: 'assistant', content: [{ type: 'tool_use', id: draft.callId ?? `toolu_${id}`, name: draft.name, input: draft.input ?? {} }], cwd }
  if (draft.type === ToolResult) return { ...base, type: 'user', content: [{ type: 'tool_result', tool_use_id: draft.callId, content: draft.output, ...(draft.isError === true ? { is_error: true } : {}) }] }
  if (draft.type === Skill) return { ...base, type: 'user', isMeta: true, content: text(`${skillPrefix} /skills/${draft.name}\n\n${draft.text}`) }
  if (draft.type === InstructionFile) return { ...base, type: 'attachment', name: 'nested_memory', content: text(draft.text), path: draft.path }
  if (draft.type === AttachedFile) return { ...base, type: 'attachment', name: attachmentNameOf(draft.attachmentType), content: text(draft.text), path: draft.path }
  return { ...base, type: 'system', name: 'informational', content: text(draft.text) }
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}
