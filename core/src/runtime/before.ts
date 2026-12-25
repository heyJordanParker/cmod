import type { EventInput, EventAnswer } from '../harness.js'
import type { Subscription } from '../utils/subscription.js'
import { agentOf, AgentId, MessageId, unsavedMessage, unsavedTask, type SessionId, type SubagentId } from '../ids.js'
import { ContextEnd } from '../session/context/context.js'
import { AttachedFile, attachedPathOf, attachmentTypeOf } from '../session/context/turn/message/attached-file.js'
import { InstructionFile, isRulePath } from '../session/context/turn/message/instruction-file.js'
import { instructionPathOf, Message, messagesOf, noFiles, rowOfAppend, withTexts, type Unplaced } from '../session/context/turn/message/message.js'
import { Note, untagged } from '../session/context/turn/message/note.js'
import { Notice } from '../session/context/turn/message/notice.js'
import { Prompt } from '../session/context/turn/message/prompt.js'
import { Reply } from '../session/context/turn/message/reply.js'
import { senderOf } from '../session/context/turn/message/sender.js'
import { Skill } from '../session/context/turn/message/skill.js'
import { ToolCall } from '../session/context/turn/message/tool-call.js'
import { ToolResult } from '../session/context/turn/message/tool-result.js'
import { TurnEnd } from '../session/context/turn/turn.js'
import { ownerOfSpawn, placedMessage, type ContextData, type ConversationState, type RunningTask, type SessionChange, type TurnData } from '../session/conversation.js'
import { Subagent, SubagentStart } from '../session/subagent.js'
import { Mail, Offer, Send, sessionEvents, type BeforeEvent, type RecordEvent } from '../session/session.js'
import type { ModSession } from '../harness.js'
import { messageOf } from '../utils/text.js'
import { cmodPluginName } from './dependencies.js'
import type { Router } from './router.js'
import { toolInputOf } from './tool-calls.js'
import { resolve } from '../vendor.js'

export type Place = Pick<ConversationState, 'session' | 'context' | 'contextOpenedAt' | 'turn' | 'tasks' | 'taskTurns' | 'openCalls'> & { readonly agentType: string | undefined }

export type Decide = (event: BeforeEvent, change: SessionChange) => Promise<Partial<Answers> | undefined>

export type Answers = {
  readonly text: string
  readonly output: unknown
  readonly isError: true
  readonly note: string
  readonly title: string
  readonly refuse: string
  readonly discard: string
  readonly input: Readonly<Record<string, unknown>>
  readonly result: unknown
  readonly prompt: string
  readonly owner: { readonly agentType?: string; readonly model?: string; readonly cwd?: string }
  readonly isAsync: boolean
  readonly summary: string
  readonly session: SessionId
  readonly type: typeof Prompt | typeof Note
  readonly from: SessionId
}

export type BeforeHooks = {
  readonly place: () => Promise<Place>
  readonly wants: (event: BeforeEvent) => Promise<boolean>
  readonly fold: (cancel: AbortSignal) => Decide
  readonly failedBefore: (event: BeforeEvent, change: (where: Place) => SessionChange | undefined, error: Error) => { readonly refuse: string } | undefined
}

const appended: readonly BeforeEvent[] = [Note, Reply, Notice]

type ClassicFields = Readonly<Record<string, unknown>>

const withNote = (below: unknown, note: string | undefined): ClassicFields => {
  const fields = (below ?? {}) as ClassicFields
  return note === undefined ? fields : { ...fields, additionalContext: [...((fields['additionalContext'] as readonly string[] | undefined) ?? []), note] }
}

const withContext = (ran: EventAnswer<'tool.call'>, note: string | undefined): EventAnswer<'tool.call'> =>
  note === undefined || ran.deny !== undefined ? ran : { ...ran, context: [...(ran.context ?? []), note] }

const relayTag =/^(?:<cross-session-message[^>]*>\s*)?<cmod-relay>([\s\S]*)<\/cmod-relay>(?:\s*<\/cross-session-message>[\s\S]*)?$/

export function relayOf(e: EventInput<'session.receive'>): string | undefined {
  const isFromCmod = e.origin.kind === 'peer' && !('teammate' in e.origin) && e.origin.plugin === cmodPluginName
  return isFromCmod ? relayTag.exec(e.text)?.[1] : undefined
}

export type InstalledBefore = Subscription & { invalidateOffers(agentIds: readonly string[], breakPromptCache: boolean): void }

export function installBefore({ claude, router, hooks }: { readonly claude: ModSession; readonly router: Router; readonly hooks: BeforeHooks }): InstalledBefore {
  const { place, wants, fold, failedBefore } = hooks
  const unlisted = new Set<string>()
  const summaries = new Set<string>()
  let compactedHead: Promise<string | undefined> | undefined
  const isSummary = async (text: string) =>
    summaries.has(text) || ((await place()).context > 1 && (await (compactedHead ??= claude.session.messages().then((all) => (all[0]?.role === 'user' ? all[0].text : undefined), (error: unknown) => (claude.ui.warn('summary:read', `cmod: a compaction summary may show as a prompt, because Claude Code did not list the conversation: ${messageOf(error)}`), undefined)))) === text)
  const now = () => new Date().toISOString()
  const asked = async (event: BeforeEvent, change: SessionChange, decide: Decide) => (await decide(event, change)) ?? {}
  const message = (where: Place, unplaced: Unplaced, task: SubagentId | undefined, isInTurn = true, agentType?: string): SessionChange => ({ type: Message, message: placedMessage(where, unplaced, task, isInTurn, agentType ?? (task === undefined ? where.agentType : where.tasks[task]?.agentType)) })
  const submitted = (e: EventInput<'prompt.submit'>) => (where: Place) => message(where, { id: unsavedMessage, at: now(), type: Prompt, text: e.text, from: senderOf(e.origin, false), images: [] }, undefined, false)
  const received = (e: EventInput<'session.receive'>) => (where: Place) => message(where, { id: unsavedMessage, at: now(), type: Prompt, text: e.text, from: { type: 'session' }, images: [] }, agentOf(e.agentId), false)
  const refusedOnFailure = (event: BeforeEvent, change: (where: Place) => SessionChange | undefined, error: Error, next: { readonly called: boolean }) => (next.called ? undefined : failedBefore(event, change, error)?.refuse)
  const toolCalled = (e: EventInput<'tool.call'>, cwd: string) => (where: Place) => message(where, { id: MessageId.parse(e.tool_use_id), at: now(), type: ToolCall, callId: e.tool_use_id, name: e.tool, input: toolInputOf(e), cwd, files: noFiles }, agentOf(e.agentId))
  const cwdOf = async (agentId: string | undefined) => (agentId === undefined ? undefined : agentFolders.get(agentId)) ?? (await claude.session.cwd())
  const startedTask = (e: EventInput<'agent.spawn'>, where: Place): RunningTask => ({ id: unsavedTask, title: e.description, ...ownerOfSpawn(e.subagentType, where.session), model: e.model ?? e.parentModel, openedBy: e.tool_use_id, openedAt: now(), ...(e.parentAgentId === undefined ? {} : { parent: AgentId.parse(e.parentAgentId) }), context: where.context })
  const refusedOffer = async (kind: Offer['kind'], name: string, agentId: string | undefined, signal: AbortSignal): Promise<string | undefined> => {
    if (!(await wants(Offer))) return undefined
    const where = await place()
    const task = agentOf(agentId)
    const agentType = task === undefined ? where.agentType : where.tasks[task]?.agentType
    const offer: Offer = { session: where.session, ...(task === undefined ? {} : { task }), ...(agentType === undefined ? {} : { agentType }), kind, name }
    return (await asked(Offer, { type: Offer, offer }, fold(signal))).refuse
  }
  const withOfferedSkills = async (e: EventInput<'prompt.attachment'>, signal: AbortSignal): Promise<EventInput<'prompt.attachment'>> => {
    if (e.type !== 'skill_listing' || !(await wants(Offer))) return e
    const entries = skillEntriesOf(e.text)
    const refused = await Promise.all(entries.map(({ name }) => (name === undefined ? undefined : refusedOffer('skill', name, e.agentId, signal))))
    return { ...e, text: entries.filter((_entry, index) => refused[index] === undefined).map(({ lines }) => lines.join('\n')).join('\n') }
  }
  const attachmentOf = (e: EventInput<'prompt.attachment'>): { readonly event: BeforeEvent; readonly found: Unplaced } | undefined => {
    if (e.type === 'nested_memory') return { event: InstructionFile, found: { id: unsavedMessage, at: now(), type: InstructionFile, path: instructionPathOf(e.text), text: e.text, isRule: isRulePath(instructionPathOf(e.text)) } }
    const attachmentType = attachmentTypeOf(e.type)
    return attachmentType === undefined ? undefined : { event: AttachedFile, found: { id: unsavedMessage, at: now(), type: AttachedFile, path: attachedPathOf(e.text), attachmentType, text: e.text } }
  }
  const contextClosed = (e: EventInput<'session.compact'>) => (where: Place): SessionChange | undefined => {
    const task = e.agentId === undefined ? undefined : where.tasks[e.agentId]
    return e.agentId !== undefined && task === undefined ? undefined : { type: ContextEnd, context: closingContext(where, task, now()) }
  }
  const turnEnded = (turn: TurnData | undefined, isAfterRefusal = false): SessionChange | undefined => (turn === undefined ? undefined : { type: TurnEnd, turn: { ...turn, closedAt: now(), ...(isAfterRefusal ? { isAfterRefusal } : {}) } })
  const titles = new Map<string, string>()
  const delivered = new Set<string>()
  const spawned = new Map<string, { readonly prompt: string; readonly agentType: string }>()
  const startedBy = new Map<string, string>()
  const startingSpawn = (agentId: string, agentType: string) => {
    const known = startedBy.get(agentId)
    if (known !== undefined) return known
    const waiting = [...spawned].filter(([call, spawn]) => spawn.agentType === agentType && ![...startedBy.values()].includes(call))
    return waiting.length === 1 ? waiting[0]?.[0] : undefined
  }
  const agentFolders = new Map<string, string>()
  const askedAtStop = (change: SessionChange, signal: AbortSignal) =>
    new Promise<Partial<Answers>>((resolve, reject) => {
      if (signal.aborted) return resolve({})
      const cancelled = () => resolve({})
      signal.addEventListener('abort', cancelled, { once: true })
      asked(TurnEnd, change, fold(signal))
        .then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', cancelled))
    })
  const answeredStop = (below: ClassicFields, answer: Partial<Answers>, signal: AbortSignal): ClassicFields => {
    if (signal.aborted) return below
    return answer.refuse === undefined ? withNote(below, answer.note) : { ...below, block: answer.refuse }
  }
  const toolResultHook = (isFailure: boolean) => async (e: Readonly<Record<string, unknown>>, next: ((e: never) => Promise<unknown>) & { readonly signal: AbortSignal }) => {
    if (!(await wants(ToolResult))) return next(e as never)
    const where = await place()
    const name = String(e['tool_name'])
    const callId = String(e['tool_use_id'])
    const input = (typeof e['tool_input'] === 'object' && e['tool_input'] !== null ? e['tool_input'] : {}) as Readonly<Record<string, unknown>>
    const task = typeof e['agent_id'] === 'string' ? AgentId.parse(e['agent_id']) : undefined
    const result = { id: MessageId.parse(callId), at: now(), type: ToolResult, callId, name, input, cwd: String(e['cwd']), files: noFiles, output: isFailure ? e['error'] : e['tool_response'], images: [], loadedTools: [], isError: isFailure } as const
    const answer = await asked(ToolResult, message(where, result, task), fold(next.signal))
    const below = await next(e as never)
    const rewritten = answer.output === undefined || isFailure ? {} : name.startsWith('mcp__') ? { updatedMCPToolOutput: answer.output } : { updatedToolOutput: answer.output }
    const failed = answer.isError === true && !isFailure ? { block: answer.note === undefined ? `${name} failed.` : untagged(answer.note) } : {}
    return { ...withNote(below, answer.isError === true ? undefined : answer.note), ...rewritten, ...failed }
  }
  const added: Subscription[] = [
    router.add('prompt.submit', async (e, next) => {
      if (delivered.delete(e.text) || !(await wants(Prompt))) return next(e)
      const answer = await asked(Prompt, submitted(e)(await place()), fold(next.signal))
      if (answer.refuse !== undefined) return { drop: answer.refuse }
      const text = answer.text ?? e.text
      if (answer.title !== undefined) titles.set(text, answer.title)
      const context = answer.note === undefined ? e.context : [...(e.context ?? []), answer.note]
      const ran = await next({ ...e, text, ...(context === undefined ? {} : { context }) })
      const passed = titles.get(text)
      if (passed !== undefined && ('drop' in ran || ran.text !== text)) {
        titles.delete(text)
        if (!('drop' in ran) && typeof ran.text === 'string') titles.set(ran.text, passed)
      }
      return ran
    }, (e, error, next) => {
      const refusal = refusedOnFailure(Prompt, submitted(e), error, next)
      return refusal === undefined ? undefined : { drop: refusal }
    }),
    router.add('classic.UserPromptSubmit', async (e, next) => {
      const named = titles.get(e.prompt)
      titles.delete(e.prompt)
      const below = await next(e)
      return named === undefined ? below : { ...below, sessionTitle: named }
    }),
    router.add('classic.PostToolUse', toolResultHook(false) as never),
    router.add('classic.PostToolUseFailure', toolResultHook(true) as never),
    router.add('session.receive', async (e, next) => {
      if (!(await wants(Prompt)) || relayOf(e) !== undefined) return next(e)
      const answer = await asked(Prompt, received(e)(await place()), fold(next.signal))
      if (answer.refuse !== undefined) return { consumed: answer.refuse }
      if (e.agentId === undefined) delivered.add(answer.text ?? e.text)
      if (e.agentId === undefined && answer.title !== undefined) titles.set(answer.text ?? e.text, answer.title)
      return next(answer.text === undefined ? e : { ...e, text: answer.text })
    }, (e, error, next) => {
      const refusal = relayOf(e) === undefined ? refusedOnFailure(Prompt, received(e), error, next) : undefined
      return refusal === undefined ? undefined : { consumed: refusal }
    }),
    router.add('skill.prompt', async (e, next) => {
      if (!(await wants(Skill))) return next(e)
      const where = await place()
      const answer = await asked(Skill, message(where, { id: unsavedMessage, at: now(), type: Skill, name: e.skill, text: e.text }, undefined), fold(next.signal))
      return answer.text === undefined ? next(e) : { text: answer.text }
    }),
    router.add('prompt.attachment', async (given, next) => {
      const e = await withOfferedSkills(given, next.signal)
      const attachment = attachmentOf(e)
      if (attachment === undefined || !(await wants(attachment.event))) return next(e)
      const answer = await asked(attachment.event, message(await place(), attachment.found, agentOf(e.agentId)), fold(next.signal))
      if (answer.refuse !== undefined) return { text: null }
      return answer.text === undefined ? next(e) : { text: answer.text }
    }, (e, error, next) => {
      const attachment = attachmentOf(e)
      const refusal = attachment === undefined ? undefined : refusedOnFailure(attachment.event, (where) => message(where, attachment.found, agentOf(e.agentId)), error, next)
      return refusal === undefined ? undefined : { text: null }
    }),
    router.add('session.append', async (e, next) => {
      if (e.door === 'queue') return next(e)
      const wanted = new Set<string>((await Promise.all(appended.map(async (event) => ((await wants(event)) ? [event] : [])))).flat())
      if (wanted.size === 0) return next(e)
      const row = rowOfAppend({ uuid: e.uuid, door: e.door, origin: e.origin, message: e.message }, now(), '')
      const found = messagesOf(row, e.agentId !== undefined)
      if (!found.some((each) => wanted.has(each.type))) return next(e)
      const where = await place()
      const texts = new Map<number, string>()
      const decide = fold(next.signal)
      for (const [part, unplaced] of found.entries()) {
        const event = appended.find((each) => each === unplaced.type)
        if (event === undefined || !wanted.has(event)) continue
        const answer = await asked(event, message(where, unplaced, agentOf(e.agentId)), decide)
        if (answer.text !== undefined) texts.set(part, answer.text)
      }
      return next(texts.size === 0 ? e : { ...e, message: { ...e.message, content: withTexts(row, texts) as typeof e.message.content } })
    }),
    router.add('tool.offer', async (e, next) => {
      if (e.for === 'call') return next(e)
      const answer = (await refusedOffer('tool', e.tool, e.agentId, next.signal)) === undefined ? await next(e) : { isOffered: false }
      return unlisted.has(e.agentId ?? '') ? { ...answer, breakPromptCache: true } : answer
    }, (e, _error, next) => next(e)),
    router.add('turn.complete', async (e, next) => {
      unlisted.delete(e.agentId ?? '')
      return next(e)
    }),
    router.add('agent.offer', async (e, next) => ((await refusedOffer('agentType', e.agent, undefined, next.signal)) === undefined ? next(e) : { isOffered: false }), (e, _error, next) => next(e)),
    router.add('tool.call', async (e, next) => {
      const skill = e.tool === 'Skill' ? toolInputOf(e)['skill'] : undefined
      const skillRefusal = typeof skill === 'string' ? await refusedOffer('skill', skill, e.agentId, next.signal) : undefined
      if (skillRefusal !== undefined) return { deny: skillRefusal }
      const toolRefusal = await refusedOffer('tool', e.tool, e.agentId, next.signal)
      if (toolRefusal !== undefined) return { deny: toolRefusal }
      if (!(await wants(ToolCall))) return next(e)
      const where = await place()
      const answer = await asked(ToolCall, toolCalled(e, await cwdOf(e.agentId))(where), fold(next.signal))
      if (answer.refuse !== undefined) return { deny: answer.refuse }
      if (answer.result !== undefined) return withContext({ result: answer.result }, answer.note)
      if (answer.input === undefined) return withContext(await next(e), answer.note)
      const input = toolInputOf(e)
      const reserved = Object.fromEntries(Object.entries(e).filter(([key]) => !(key in input)))
      return withContext(await next({ ...reserved, ...answer.input } as EventInput<'tool.call'>), answer.note)
    }, async (e, error, next) => {
      const refusal = refusedOnFailure(ToolCall, toolCalled(e, await cwdOf(e.agentId)), error, next)
      return refusal === undefined ? undefined : { deny: refusal }
    }),
    router.add('agent.spawn', async (e, next) => {
      const agentRefusal = await refusedOffer('agentType', e.subagentType, e.parentAgentId, next.signal)
      if (agentRefusal !== undefined) return { deny: agentRefusal }
      spawned.set(e.tool_use_id, { prompt: e.prompt, agentType: e.subagentType })
      const start = async (args: typeof e) => {
        const started = await next(args)
        if (started.agentId === undefined) spawned.delete(e.tool_use_id)
        else if (spawned.has(e.tool_use_id)) startedBy.set(started.agentId, e.tool_use_id)
        const folder = args.isTeammate === true ? undefined : (args.cwd ?? (args.parentAgentId === undefined ? undefined : agentFolders.get(args.parentAgentId)))
        if (started.agentId !== undefined && folder !== undefined) agentFolders.set(started.agentId, resolve(await claude.session.cwd(), folder))
        return started
      }
      if (!(await wants(SubagentStart))) return start(e)
      const task = startedTask(e, await place())
      const answer = await asked(SubagentStart, { type: SubagentStart, task }, fold(next.signal))
      if (answer.refuse !== undefined) {
        spawned.delete(e.tool_use_id)
        return { deny: answer.refuse }
      }
      if (e.workflow !== undefined) return start(e)
      const isFork = task.forkedFrom !== undefined
      const { agentType, model, cwd } = (isFork ? undefined : answer.owner) ?? {}
      const isAsync = isFork ? undefined : answer.isAsync
      const answered = {
        ...e,
        ...(answer.prompt === undefined ? {} : { prompt: answer.prompt }),
        ...(answer.title === undefined ? {} : { description: answer.title }),
        ...(agentType === undefined ? {} : { subagentType: agentType }),
        ...(model === undefined ? {} : { model }),
        ...(cwd === undefined ? {} : { cwd }),
        ...(isAsync === undefined ? {} : { background: isAsync }),
      }
      spawned.set(e.tool_use_id, { prompt: answered.prompt, agentType: answered.subagentType })
      return start(answered)
    }, (e, error, next) => {
      const refusal = refusedOnFailure(SubagentStart, (where) => ({ type: SubagentStart, task: startedTask(e, where) }), error, next)
      if (refusal === undefined) return undefined
      spawned.delete(e.tool_use_id)
      return { deny: refusal }
    }),
    router.add('classic.SubagentStart', async (e, next) => {
      const where = await place()
      const openedBy = where.tasks[e.agent_id]?.openedBy ?? startingSpawn(e.agent_id, e.agent_type)
      const prompt = openedBy === undefined ? undefined : spawned.get(openedBy)?.prompt
      if (openedBy !== undefined) spawned.delete(openedBy)
      startedBy.delete(e.agent_id)
      if (!(await wants(Prompt))) return next(e)
      const open = where.taskTurns[e.agent_id]?.prompt
      const text = open?.text ?? prompt
      if (text === undefined) return next(e)
      const answer = await asked(Prompt, message(where, { id: open?.id ?? unsavedMessage, at: now(), type: Prompt, text, from: open?.from ?? { type: Subagent }, images: open?.images ?? [] }, AgentId.parse(e.agent_id), false, where.tasks[e.agent_id]?.agentType ?? e.agent_type), fold(next.signal))
      return withNote(await next(e), answer.note)
    }),
    router.add('classic.SubagentStop', async (e, next) => {
      const stopped = <Answer extends { readonly block?: string }>(answer: Answer) => {
        if (answer.block === undefined) agentFolders.delete(e.agent_id)
        return answer
      }
      if (next.signal.aborted || !(await wants(TurnEnd))) return stopped(await next(e))
      const change = turnEnded((await place()).taskTurns[e.agent_id], e.stop_hook_active)
      if (change === undefined) return stopped(await next(e))
      const answer = await askedAtStop(change, next.signal)
      return stopped(answeredStop(await next(e), answer, next.signal))
    }, async (e, error, next) => {
      const refusal = refusedOnFailure(TurnEnd, (where) => turnEnded(where.taskTurns[e.agent_id], e.stop_hook_active), error, next)
      return refusal === undefined ? undefined : { ...(await next(e)), block: refusal }
    }),
    router.add('classic.Stop', async (e, next) => {
      if (next.signal.aborted || !(await wants(TurnEnd))) return next(e)
      const change = turnEnded((await place()).turn, e.stop_hook_active)
      if (change === undefined) return next(e)
      const answer = await askedAtStop(change, next.signal)
      return answeredStop(await next(e), answer, next.signal)
    }, async (e, error, next) => {
      const refusal = refusedOnFailure(TurnEnd, (where) => turnEnded(where.turn, e.stop_hook_active), error, next)
      return refusal === undefined ? undefined : { ...(await next(e)), block: refusal }
    }),
    router.add('ui.render', async (e, next) => {
      if (e.component !== 'UserMessage' || e.props.origin.kind !== 'unclassified' || e.props.isExpanded || !(await isSummary(e.props.text))) return next(e)
      return claude.ui.resolve(e).Box({})
    }),
    router.add('session.compact', async (e, next) => {
      if (!(await wants(ContextEnd)) || e.trigger === 'precompute') return next(e)
      const change = contextClosed(e)(await place())
      if (change === undefined) return next(e)
      const answer = await asked(ContextEnd, change, fold(next.signal))
      if (answer.refuse !== undefined) return { skip: answer.refuse }
      if (answer.summary === undefined) return next(e)
      summaries.add(answer.summary)
      return { messages: [{ role: 'user', text: answer.summary, toolUses: [] }] }
    }, (e, error, next) => {
      const refusal = e.trigger === 'precompute' ? undefined : refusedOnFailure(ContextEnd, contextClosed(e), error, next)
      return refusal === undefined ? undefined : { skip: refusal }
    }),
  ]
  return {
    remove: () => added.forEach((each) => each.remove()),
    invalidateOffers: (agentIds, breakPromptCache) => {
      if (breakPromptCache) for (const agentId of ['', ...agentIds]) unlisted.add(agentId)
      claude.ui.invalidate('tool.offer')
      for (const agentId of agentIds) claude.ui.invalidate('tool.offer', { agentId })
    },
  }
}

export function closingContext(where: Place, task: RunningTask | undefined, closedAt: string): ContextData {
  return task === undefined ? { number: where.context, openedAt: where.contextOpenedAt, closedAt } : { number: task.context, openedAt: task.contextOpenedAt ?? task.openedAt, closedAt, task: task.id }
}

export function withAnswer(change: SessionChange, answer: Partial<Answers>): SessionChange {
  if (change.type === Message && answer.output !== undefined && change.message.type === ToolResult) return { ...change, message: { ...change.message, output: answer.output } }
  if (change.type === Message && answer.text !== undefined) return { ...change, message: { ...change.message, text: answer.text } as Message }
  if (change.type === Message && answer.input !== undefined && change.message.type === ToolCall) return { ...change, message: { ...change.message, input: answer.input } }
  if (change.type === Mail || change.type === Send) return { ...change, mail: { ...change.mail, ...(answer.text === undefined ? {} : { text: answer.text }), ...(answer.type === undefined ? {} : { type: answer.type }), ...(answer.from === undefined ? {} : { from: answer.from }) } }
  if (change.type === SubagentStart) {
    const { agentType, model } = answer.owner ?? {}
    return { ...change, task: { ...change.task, ...(answer.title === undefined ? {} : { title: answer.title }), ...(agentType === undefined ? {} : { agentType }), ...(model === undefined ? {} : { model }) } }
  }
  return change
}

export const methodOf = (prefix: 'on' | 'before', event: RecordEvent): string => `${prefix}${Object.entries(sessionEvents).find(([, each]) => each === event)?.[0] ?? event}`

export const beforeAnswerKeys: Readonly<Record<BeforeEvent, readonly (keyof Answers)[]>> = {
  prompt: ['text', 'note', 'title', 'refuse'],
  note: ['text'],
  skill: ['text'],
  instructionFile: ['text', 'refuse'],
  attachedFile: ['text', 'refuse'],
  reply: ['text'],
  toolCall: ['input', 'result', 'refuse', 'note'],
  toolResult: ['output', 'isError', 'note'],
  notice: ['text'],
  taskStart: ['prompt', 'title', 'owner', 'isAsync', 'refuse'],
  turnEnd: ['refuse', 'note'],
  contextEnd: ['refuse', 'summary'],
  mail: ['text', 'type', 'session', 'refuse', 'discard'],
  send: ['text', 'type', 'from', 'refuse'],
  offer: ['refuse'],
}

export function foldBefore(event: BeforeEvent, change: SessionChange, askers: readonly ((change: SessionChange) => Promise<unknown>)[], report: (error: unknown) => void): Promise<Partial<Answers> | undefined> {
  return foldAnswers(methodOf('before', event), beforeAnswerKeys[event], ['refuse', 'discard', 'result', 'session'], change, askers, report, withAnswer)
}

export function takenAnswer(method: string, takes: readonly string[], answer: unknown): unknown {
  if (answer === undefined || answer === null || answer === false) return undefined
  if (typeof answer !== 'object' || Array.isArray(answer)) throw new Error(`it answered ${JSON.stringify(answer)}, but ${method} takes an object or nothing: ${takes.map((key) => `{ ${key} }`).join(', ') || 'no answer'}.`)
  const unread = Object.keys(answer).filter((key) => !takes.includes(key))
  if (unread.length > 0) throw new Error(`it answered ${unread.join(' and ')}, which ${method} does not take. It takes ${takes.map((key) => `{ ${key} }`).join(', ') || 'no answer'}.`)
  return answer
}

export async function foldAnswers<Change, Answer extends object>(method: string, takes: readonly string[], ends: readonly string[], change: Change, askers: readonly ((change: Change) => Promise<unknown>)[], report: (error: unknown) => void, applied: (change: Change, answer: Answer) => Change = (same) => same): Promise<Answer | undefined> {
  let latest = change
  let result: Record<string, unknown> | undefined
  for (const ask of askers) {
    try {
      const answer = takenAnswer(method, takes, await ask(latest))
      if (typeof answer !== 'object' || answer === null) continue
      const given = answer as Record<string, unknown>
      const notes = [result?.['note'], given['note']].filter((note) => typeof note === 'string')
      result = { ...result, ...given, ...(notes.length === 0 ? {} : { note: notes.join('\n\n') }) }
      if (ends.some((key) => given[key] !== undefined)) return result as Answer
      latest = applied(latest, answer as Answer)
    } catch (error) {
      report(error)
    }
  }
  return result as Answer | undefined
}

function skillEntriesOf(text: string): { readonly name?: string; readonly lines: string[] }[] {
  const entries: { name?: string; lines: string[] }[] = [{ lines: [] }]
  for (const line of text.split('\n')) {
    const name = /^- ([^\s:(]+)(?: \([^)]*\))?:/.exec(line)?.[1]
    if (name !== undefined) entries.push({ name, lines: [line] })
    else entries.at(-1)?.lines.push(line)
  }
  return entries.filter(({ name, lines }) => name !== undefined || lines.length > 0)
}
