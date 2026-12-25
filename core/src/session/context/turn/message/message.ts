import { MessageId, type SessionId, type SubagentId } from '../../../../ids.js'
import { cmodPluginName, isObject, mailLinePattern, mailTag, sessionMetadataOf } from '../../../../records.js'
import { Subagent } from '../../../subagent.js'
import { AttachedFile, attachedPathOf, attachmentTypeOf } from './attached-file.js'
import { Command } from './command.js'
import { InstructionFile, isRulePath } from './instruction-file.js'
import { modNote, modNoteBlock, modNotesIn, Note } from './note.js'
import { Notice } from './notice.js'
import { Prompt, type Image } from './prompt.js'
import { Reply } from './reply.js'
import { Mod, Person, senderOf, type Sender } from './sender.js'
import { Skill } from './skill.js'
import { ToolCall, type CallFiles } from './tool-call.js'
import { ToolResult } from './tool-result.js'

export const Message = 'message'

const pluginNote = 'plugin_note'

const queuedCommand = 'queued_command'

const stopHookFeedback = 'Stop hook feedback'

const mailBlocks = new RegExp(`<${mailTag} [^]*</${mailTag}>`)

export type MessageType = typeof Prompt | typeof Command | typeof Note | typeof Reply | typeof ToolCall | typeof ToolResult | typeof Skill | typeof InstructionFile | typeof AttachedFile | typeof Notice

export type MessageOf<Type extends MessageType> = {
  readonly id: MessageId
  readonly type: Type
  readonly at: string
  readonly session: SessionId
  readonly context: number
  readonly turn?: MessageId
  readonly task?: SubagentId
  readonly agentType?: string
  readonly near?: readonly string[]
}

export type Message = Prompt | Command | Note | Reply | ToolCall | ToolResult | Skill | InstructionFile | AttachedFile | Notice

export type Placed = 'session' | 'context' | 'turn' | 'task' | 'agentType'

export type Unplaced<M extends Message = Message> = M extends Message ? Omit<M, Placed> : never

export type Row = {
  readonly id: MessageId
  readonly at: string
  readonly type: 'user' | 'assistant' | 'attachment' | 'system'
  readonly name?: string
  readonly isMeta: boolean
  readonly isSummary: boolean
  readonly content: readonly unknown[]
  readonly origin?: unknown
  readonly source?: string
  readonly cwd?: string
  readonly path?: string
  readonly model?: string
  readonly entrypoint?: string
}

export const messageTypes: readonly MessageType[] = [Prompt, Command, Note, Reply, ToolCall, ToolResult, Skill, InstructionFile, AttachedFile, Notice]

export const skillPrefix = 'Base directory for this skill:'

const rowTypes: readonly string[] = ['user', 'assistant', 'attachment', 'system']

const queuedPeerFraming = /^<cross-session-message [^>]*?\bfrom-name="([^"]*)"/

export function isQueuedPeer(message: Pick<Prompt, 'from' | 'text'>): boolean {
  return message.from.type === 'session' && queuedPeerFraming.test(message.text)
}

const interruption = /^\[Request interrupted by user( for tool use)?\]$/

export function isInterruption(text: string): boolean {
  return interruption.test(text)
}

const memoryPath = /^Contents of (.+?)(?: \([^)\n]*\))?:\r?$/m

export function instructionPathOf(text: string): string {
  return memoryPath.exec(text)?.[1] ?? ''
}

export function rowOfLine(row: Readonly<Record<string, unknown>>): Row | undefined {
  const { uuid, timestamp, type } = row
  if (!MessageId.is(uuid) || typeof timestamp !== 'string' || typeof type !== 'string' || !rowTypes.includes(type)) return undefined
  const message = isObject(row['message']) ? row['message'] : {}
  const attachment = isObject(row['attachment']) ? row['attachment'] : {}
  const name = type === 'attachment' ? attachment['type'] : row['subtype']
  const content = type === 'attachment' ? attachedContentOf(attachment) : type === 'system' ? row['content'] : message['content']
  const path = attachment['path'] ?? attachment['filename']
  const origin = row['origin'] ?? (name === pluginNote && typeof attachment['plugin'] === 'string' ? { kind: 'plugin', name: attachment['plugin'] } : undefined)
  return {
    id: uuid,
    at: timestamp,
    type: type as Row['type'],
    ...(typeof name === 'string' ? { name } : {}),
    isMeta: row['isMeta'] === true,
    isSummary: row['isCompactSummary'] === true,
    content: blocksOf(content),
    ...(origin === undefined ? {} : { origin }),
    ...(typeof row['rowSource'] === 'string' ? { source: row['rowSource'] } : {}),
    ...(typeof row['cwd'] === 'string' ? { cwd: row['cwd'] } : {}),
    ...(typeof path === 'string' ? { path } : {}),
    ...(typeof message['model'] === 'string' ? { model: message['model'] } : {}),
    ...(typeof row['entrypoint'] === 'string' ? { entrypoint: row['entrypoint'] } : {}),
  }
}

function attachedContentOf(attachment: Readonly<Record<string, unknown>>): unknown {
  if (attachment['type'] === 'edited_text_file') return attachment['snippet']
  if (attachment['type'] === queuedCommand) return attachment['prompt']
  if (attachment['type'] === pluginNote && Array.isArray(attachment['content'])) return attachment['content'].map((entry: unknown) => (typeof entry === 'string' ? { type: 'text', text: entry } : entry))
  const file = isObject(attachment['content']) ? attachment['content']['file'] : undefined
  return attachment['type'] === 'file' && isObject(file) ? file['content'] : attachment['content']
}

export function rowOfAppend(append: { readonly uuid: string; readonly door: string; readonly origin: unknown; readonly message: { readonly type: Row['type']; readonly name?: string; readonly isMeta?: true; readonly content: readonly unknown[] } }, at: string, cwd: string): Row {
  const { message, origin } = append
  const text = textOf(message.content)
  const note = message.name === queuedCommand && isObject(origin) && origin['kind'] === 'task-notification' ? /<task-notification>[\s\S]*<\/task-notification>/.exec(text)?.[0] : undefined
  const path = message.type === 'attachment' ? (attachmentTypeOf(message.name) !== undefined ? attachedPathOf(text) : instructionPathOf(text)) || undefined : undefined
  const model = isObject(origin) && origin['kind'] === 'model' && typeof origin['model'] === 'string' ? origin['model'] : undefined
  return {
    id: MessageId.parse(append.uuid),
    at,
    type: message.type,
    ...(message.name === undefined ? {} : { name: message.name }),
    isMeta: message.isMeta === true,
    isSummary: append.door === 'compaction',
    content: note === undefined ? message.content : [{ type: 'text', text: note }],
    origin,
    cwd,
    ...(path === undefined ? {} : { path }),
    ...(model === undefined ? {} : { model }),
  }
}

export function saidIn(row: Row): readonly string[] {
  if (row.type === 'user') return row.isSummary ? [] : [textOf(row.content)]
  if (row.type !== 'attachment') return []
  if (row.name === queuedCommand) return [textOf(row.content)]
  return row.name === 'hook_additional_context' ? row.content.map((entry) => (typeof entry === 'string' ? entry : textOf([entry]))) : []
}

export function isNoteRow(row: Row): boolean {
  return row.name === pluginNote
}

export const noFiles: CallFiles = { read: [], changed: [] }

export function messagesOf(row: Row, isInTask: boolean): Unplaced[] {
  const found = unplacedOf(row, isInTask)
  return found.length === 1 ? found : found.map((message, index) => ({ ...message, id: MessageId.parse(`${row.id}:${index}`) }))
}

function unplacedOf(row: Row, isInTask: boolean): Unplaced[] {
  const base = { id: row.id, at: row.at }
  const text = textOf(row.content).trim()
  const notesFrom = (each: readonly { readonly mod: string; readonly text: string }[]): Unplaced[] => each.map((note) => ({ ...base, type: Note, text: note.text, from: { type: Mod, name: note.mod } }))
  if (row.type === 'system' && row.name === 'local_command') return commandsOf(base, text)
  if (row.type === 'system') return row.name === 'turn_duration' || row.name === 'compact_boundary' || text === '' || sessionMetadataOf(text) !== undefined ? [] : [{ ...base, type: Notice, text }]
  if (row.type === 'attachment' && row.name === 'hook_additional_context') {
    return row.content.flatMap((entry): Unplaced[] => {
      const added = typeof entry === 'string' ? entry : textOf([entry])
      return added.startsWith(`<${mailTag} `) ? [{ ...base, type: Prompt, text: added, from: { type: Mod, name: cmodPluginName }, images: [] }] : notesFrom(modNotesIn(added))
    })
  }
  if (row.type === 'attachment' && row.name === pluginNote) return text === '' ? [] : appendedOf(row, text, senderOf(row.origin, isInTask))
  if (row.type === 'attachment' && row.name === 'nested_memory') return [{ ...base, type: InstructionFile, path: row.path ?? '', text, isRule: isRulePath(row.path ?? '') }]
  if (row.type === 'attachment' && row.name !== queuedCommand) {
    const attachmentType = attachmentTypeOf(row.name)
    return attachmentType === undefined ? [] : [{ ...base, type: AttachedFile, path: row.path ?? '', attachmentType, text }]
  }
  if (isModNotesRow(row)) return notesFrom(modNotesIn(text))
  if (row.type === 'assistant') {
    return row.content.filter(isObject).flatMap((block): Unplaced[] => {
      if (block['type'] === 'text' && typeof block['text'] === 'string' && block['text'].trim() !== '') return [{ ...base, type: Reply, text: block['text'].trim() }]
      if (block['type'] !== 'tool_use' || typeof block['id'] !== 'string' || typeof block['name'] !== 'string') return []
      return [{ ...base, type: ToolCall, callId: block['id'], name: block['name'], input: isObject(block['input']) ? block['input'] : {}, cwd: row.cwd ?? '', files: noFiles }]
    })
  }
  if (row.isSummary) return []
  const results = row.content.filter(isToolResultBlock)
  if (results.length > 0) return results.map((block) => ({ ...base, type: ToolResult, callId: block['tool_use_id'] as string, name: '', input: {}, cwd: row.cwd ?? '', files: noFiles, output: textOf(block['content']), images: Array.isArray(block['content']) ? imagesOf(block['content']) : [], loadedTools: loadedToolsOf(block['content']), isError: block['is_error'] === true }))
  if (text === '') return []
  if (text.startsWith(skillPrefix)) return [{ ...base, type: Skill, name: basename(text.slice(skillPrefix.length).split('\n')[0]?.trim() ?? ''), text }]
  if (text.startsWith('<task-notification')) {
    const fed = tagOf(text, 'summary') === stopHookFeedback ? mailBlocks.exec(text)?.[0] : undefined
    if (fed !== undefined) return [{ ...base, type: Prompt, text: fed, from: { type: Mod, name: cmodPluginName }, images: [] }]
    const result = resultOf(text)
    const task = tagOf(text, 'task-id')
    const openedBy = tagOf(text, 'tool-use-id')
    return [{ ...base, type: Note, text: tagOf(text, 'summary') ?? text, from: { type: Subagent, ...(task === undefined ? {} : { id: task }), ...(openedBy === undefined ? {} : { openedBy }) }, ...(result === undefined ? {} : { result }) }]
  }
  if (interruption.test(text)) return []
  const sender = senderOf(row.origin, isInTask)
  const from: Sender = sender.type === Mod && text.startsWith(`<${mailTag} `) ? { type: Mod, name: cmodPluginName } : sender
  const queuedPeer = from.type === Person ? queuedPeerFraming.exec(text)?.[1] : undefined
  if (queuedPeer !== undefined) return [{ ...base, type: Prompt, text, from: { type: 'session', name: queuedPeer }, images: imagesOf(row.content) }]
  if (row.type === 'user' && from.type === 'session') return [{ ...base, type: Prompt, text, from, images: imagesOf(row.content) }]
  if (row.isMeta) return appendedOf(row, text, from)
  const local = row.type === 'user' && from.type !== Mod ? commandOf(text) : undefined
  if (local !== undefined && (row.source === 'local' || local.name === '')) return [{ ...base, type: Command, ...local }]
  const prompt = promptText(text)
  const isPluginCommand = from.type === Mod && tagOf(text, 'command-name') !== undefined
  const isMailLine = from.type === Mod && mailLinePattern.test(text)
  return prompt === undefined || isPluginCommand || isMailLine ? [] : [{ ...base, type: Prompt, text: prompt, from, images: imagesOf(row.content) }]
}

function commandOf(text: string): { readonly name: string; readonly args: string; readonly output: string } | undefined {
  const name = tagOf(text, 'command-name')
  if (name !== undefined) return { name, args: tagOf(text, 'command-args') ?? '', output: '' }
  const output = tagOf(text, 'local-command-stdout') ?? tagOf(text, 'local-command-stderr')
  return output === undefined || output === '' ? undefined : { name: '', args: '', output }
}

function commandsOf(base: { readonly id: MessageId; readonly at: string }, text: string): Unplaced[] {
  const command = commandOf(text)
  return command === undefined ? [] : [{ ...base, type: Command, ...command }]
}

function resultOf(text: string): string | undefined {
  return /<result>([\s\S]*)<\/result>/.exec(text)?.[1]?.trim()
}

function loadedToolsOf(content: unknown): string[] {
  if (!Array.isArray(content)) return []
  return content.flatMap((block) => (isObject(block) && block['type'] === 'tool_reference' && typeof block['tool_name'] === 'string' ? [block['tool_name']] : []))
}

function imagesOf(content: readonly unknown[]): Image[] {
  return content.filter(isObject).flatMap((block): Image[] => {
    const source = block['type'] === 'image' && isObject(block['source']) ? block['source'] : undefined
    if (source === undefined) return []
    if (source['type'] === 'base64' && typeof source['media_type'] === 'string' && typeof source['data'] === 'string') return [{ mediaType: source['media_type'], data: source['data'] }]
    return typeof source['path'] === 'string' ? [{ path: source['path'] }] : []
  })
}

function appendedOf(row: Row, text: string, from: Sender): Unplaced[] {
  const base = { id: row.id, at: row.at }
  if (from.type === Mod && text.startsWith(`<${mailTag} `)) return [{ ...base, type: Prompt, text, from: { type: Mod, name: cmodPluginName }, images: [] }]
  const notes = modNotesIn(text)
  return notes.length > 0 && text.replace(modNoteBlock, '').trim() === '' ? notes.map((note) => ({ ...base, type: Note, text: note.text, from: { type: Mod, name: note.mod } })) : [{ ...base, type: Note, text, from }]
}

function isModNotesRow(row: Row): boolean {
  const text = textOf(row.content)
  return (row.type === 'user' || row.name === queuedCommand) && !row.content.some(isToolResultBlock) && modNotesIn(text).length > 0 && text.replace(modNoteBlock, '').trim() === ''
}

function withNoteTexts(entries: readonly unknown[], texts: ReadonlyMap<number, string>): unknown[] {
  let index = -1
  const replaced = (text: string) =>
    text.replace(modNoteBlock, (whole, mod: string) => {
      index += 1
      const changed = texts.get(index)
      if (changed === undefined) return whole
      return changed === '' ? '' : modNote(mod, changed)
    })
  return entries.map((entry) => {
    if (typeof entry === 'string') return replaced(entry)
    return isObject(entry) && entry['type'] === 'text' && typeof entry['text'] === 'string' ? { ...entry, text: replaced(entry['text']) } : entry
  })
}

export function withTexts(row: Row, texts: ReadonlyMap<number, string>): readonly unknown[] {
  if (row.type === 'attachment' && row.name === 'hook_additional_context') return withNoteTexts(row.content, texts)
  if (isModNotesRow(row)) return keepingMedia(row.content, withNoteTexts([textOf(row.content)], texts)[0] as string)
  if (row.type === 'assistant') {
    let index = -1
    return row.content.map((block) => {
      if (!isObject(block)) return block
      const isText = block['type'] === 'text' && typeof block['text'] === 'string' && block['text'].trim() !== ''
      const isCall = block['type'] === 'tool_use' && typeof block['id'] === 'string' && typeof block['name'] === 'string'
      if (!isText && !isCall) return block
      index += 1
      const text = texts.get(index)
      return isText && text !== undefined ? { ...block, text } : block
    })
  }
  if (row.type === 'user' && row.content.some(isToolResultBlock)) {
    let index = -1
    return row.content.map((block) => {
      if (!isToolResultBlock(block)) return block
      index += 1
      const text = texts.get(index)
      if (text === undefined) return block
      return { ...block, content: Array.isArray(block['content']) ? keepingMedia(block['content'], text) : text }
    })
  }
  const text = texts.get(0)
  if (text === undefined) return row.content
  const whole = textOf(row.content)
  if (whole.trim().startsWith('<task-notification') && tagOf(whole, 'summary') !== undefined) return keepingMedia(row.content, whole.replace(/<summary>[\s\S]*?<\/summary>/, () => `<summary>${text}</summary>`))
  return keepingMedia(row.content, text)
}

function keepingMedia(content: readonly unknown[], text: string): unknown[] {
  return [{ type: 'text', text }, ...content.filter((block) => !isObject(block) || block['type'] !== 'text')]
}

function isToolResultBlock(block: unknown): block is Readonly<Record<string, unknown>> {
  return isObject(block) && block['type'] === 'tool_result' && typeof block['tool_use_id'] === 'string'
}

export function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.flatMap((block) => (isObject(block) && block['type'] === 'text' && typeof block['text'] === 'string' ? [block['text']] : [])).join('\n')
}

export function tagOf(text: string, tag: string): string | undefined {
  return new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)?.[1]?.trim()
}

const toolValueChars = 1024

export function searchText(message: Unplaced): string {
  if (message.type === ToolCall) return [message.name, ...stringsIn(message.input).map((value) => value.slice(0, toolValueChars))].join('\n')
  if (message.type === ToolResult) return ''
  if (message.type === InstructionFile) return `${message.path}\n${message.text}`
  if (message.type === AttachedFile) return message.path
  if (message.type === Command) return `${message.name} ${message.args}\n${message.output}`.trim()
  return message.text
}

function blocksOf(content: unknown): readonly unknown[] {
  if (Array.isArray(content)) return content
  return typeof content === 'string' && content !== '' ? [{ type: 'text', text: content }] : []
}

function promptText(text: string): string | undefined {
  if (text.startsWith('<local-command-') || text.startsWith('<bash-stdout') || text.startsWith('<bash-stderr')) return undefined
  const command = tagOf(text, 'command-name')
  if (command === undefined) return text
  const args = tagOf(text, 'command-args') ?? ''
  return args === '' ? command : `${command} ${args}`
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(stringsIn)
  return isObject(value) ? Object.values(value).flatMap(stringsIn) : []
}
