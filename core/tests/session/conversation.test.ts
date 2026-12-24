import { expect, test } from 'bun:test'
import { ContextEnd, ContextStart } from '../../src/session/context/context.js'
import { deviceNote, type Device } from '../../src/session/context/turn/device.js'
import { AttachedFile, attachedPathOf } from '../../src/session/context/turn/message/attached-file.js'
import { Command } from '../../src/session/context/turn/message/command.js'
import { InstructionFile } from '../../src/session/context/turn/message/instruction-file.js'
import { instructionPathOf, Message, rowOfAppend, rowOfLine, withTexts, type Row } from '../../src/session/context/turn/message/message.js'
import { Note } from '../../src/session/context/turn/message/note.js'
import { Notice } from '../../src/session/context/turn/message/notice.js'
import { Prompt } from '../../src/session/context/turn/message/prompt.js'
import { Reply } from '../../src/session/context/turn/message/reply.js'
import { Channel, Engine, Person, Schedule } from '../../src/session/context/turn/message/sender.js'
import { Skill } from '../../src/session/context/turn/message/skill.js'
import { ToolCall } from '../../src/session/context/turn/message/tool-call.js'
import { ToolResult } from '../../src/session/context/turn/message/tool-result.js'
import { TurnEnd, TurnStart } from '../../src/session/context/turn/turn.js'
import { claudeCodeHarness, sessionMetadataOf, sessionMetadataText, type SessionMetadata } from '../../src/records.js'
import { AgentId, DeviceId, MessageId, SessionId } from '../../src/ids.js'
import { createConversation, emptyConversation, metadataOf, type SessionChange } from '../../src/session/conversation.js'
import { GoalChange } from '../../src/session/conversation.js'
import { SubagentEnd, SubagentStart } from '../../src/session/subagent.js'

let seconds = 0

const s1 = SessionId.parse('s1')

const p1 = SessionId.parse('p1')

const agent = AgentId.parse

function line(fields: Readonly<Record<string, unknown>>): Row {
  seconds += 1
  const row = rowOfLine({ uuid: `row-${seconds}`, timestamp: `2026-10-13T10:00:${String(seconds).padStart(2, '0')}.000Z`, ...fields })
  if (row === undefined) throw new Error(`not a transcript row: ${JSON.stringify(fields)}`)
  return row
}

const typed = (text: string, origin?: unknown) => line({ type: 'user', message: { role: 'user', content: text }, ...(origin === undefined ? {} : { origin }) })

const said = (...content: readonly unknown[]) => line({ type: 'assistant', message: { role: 'assistant', model: 'claude-test', content } })

const answered = (callId: string, text: string) => line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: callId, content: text }] } })

const turnEnded = () => line({ type: 'system', subtype: 'turn_duration', content: '' })

const kinds = (changes: readonly SessionChange[]) => changes.map((change) => (change.type === Message ? change.message.type : change.type))

test('a prompt opens the first context and a turn, sets the goal, and is placed in its own turn', () => {
  const conversation = createConversation(emptyConversation(s1))

  const changes = conversation.add(typed('Rename the tree pane'))
  const prompt = changes.find((change) => change.type === Message)

  expect(kinds(changes)).toEqual([ContextStart, TurnStart, GoalChange, Prompt])
  expect(prompt?.type === Message && prompt.message).toMatchObject({ type: Prompt, text: 'Rename the tree pane', from: { type: Person }, session: 's1', context: 1, turn: prompt?.type === Message ? prompt.message.id : '' })
})

test("every message names the agent type of the agent it belongs to: a task's agent's, and the session's own once it runs as an agent", () => {
  const conversation = createConversation(emptyConversation(s1))
  const before = conversation.add(typed('Plan the release'))
  conversation.changeAgentType('release-captain')
  conversation.add(said({ type: 'text', text: 'Planning.' }))
  conversation.startSubagent({ id: agent('a1'), title: 'Explore the code', agentType: 'Explore', openedBy: 'toolu_1', openedAt: '2026-10-13T10:00:00.000Z' })
  conversation.startSubagent({ id: agent('a2'), title: 'Try a fork', forkedFrom: s1, openedBy: 'toolu_2', openedAt: '2026-10-13T10:00:00.000Z' })

  const main = conversation.add(typed('Ship it'))
  const explored = conversation.add(typed('Find the tree pane'), agent('a1'))
  const forked = conversation.add(typed('Try it another way'), agent('a2'))
  const agentTypes = (changes: readonly SessionChange[]) => changes.flatMap((change) => (change.type === Message ? [change.message.agentType] : change.type === TurnStart ? [change.turn.prompt.agentType] : []))

  expect(agentTypes(before)).toEqual([undefined, undefined])
  expect(agentTypes(main)).toEqual(['release-captain', 'release-captain'])
  expect(agentTypes(explored)).toEqual(['Explore', 'Explore'])
  expect(agentTypes(forked)).toEqual([undefined, undefined])
  expect(createConversation(conversation.state).state.agentType).toBe('release-captain')
})

test("Claude's text and tool calls in one row become a Reply and a ToolCall, each with its own id", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Read the tree'))

  const row = said({ type: 'text', text: 'Reading it.' }, { type: 'tool_use', id: 'toolu_1', name: 'Read', input: { file_path: '/work/tree.ts' } })
  const messages = conversation.add(row).flatMap((change) => (change.type === Message ? [change.message] : []))

  expect(messages.map((message) => [message.type, message.id])).toEqual([
    [Reply, MessageId.parse(`${row.id}:0`)],
    [ToolCall, MessageId.parse(`${row.id}:1`)],
  ])
  expect(messages[1]).toMatchObject({ name: 'Read', callId: 'toolu_1', input: { file_path: '/work/tree.ts' } })
})

test('a tool result becomes a ToolResult, and the turn ends at turn_duration with its closing time', () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Read the tree'))
  conversation.add(said({ type: 'tool_use', id: 'toolu_1', name: 'Read', input: {} }))

  const result = conversation.add(answered('toolu_1', 'export function Tree() {}'))
  const end = turnEnded()
  const ended = conversation.add(end)

  expect(result.map((change) => change.type === Message && change.message)).toEqual([expect.objectContaining({ type: ToolResult, callId: 'toolu_1', name: 'Read', output: 'export function Tree() {}', isError: false })])
  expect(kinds(ended)).toEqual([TurnEnd])
  expect(ended[0]?.type === TurnEnd && ended[0].turn.closedAt).toBe(end.at)
})

test('a compact boundary ends the context and opens the next, and the summary row adds no message', () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Rename the tree pane'))

  const compacted = conversation.add(line({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted' }))
  const summary = conversation.add(line({ type: 'user', isCompactSummary: true, message: { role: 'user', content: 'This session is being continued.' } }))

  expect(compacted.map((change) => [change.type, 'context' in change ? change.context.number : 0])).toEqual([
    [ContextEnd, 1],
    [ContextStart, 2],
  ])
  expect(summary).toEqual([])
})

test("a mod's compaction summary, the user row right after a compact boundary with no compaction mark, opens no turn and adds no message", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Rename the tree pane'))
  conversation.add(line({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted' }))

  const summary = conversation.add(line({ type: 'user', message: { role: 'user', content: '<chat>\n0+131072|user: rename the tree pane' } }))
  const next = conversation.add(typed('Now rename the list pane'))

  expect(summary).toEqual([])
  expect(kinds(next)).toContain(TurnStart)
})

test('each origin names its sender', () => {
  const conversation = createConversation(emptyConversation(s1))
  const senderOf = (row: Row) => conversation.add(row).flatMap((change) => (change.type === Message && 'from' in change.message ? [change.message.from] : []))

  expect(senderOf(typed('from the keyboard', { kind: 'human' }))).toEqual([{ type: Person }])
  expect(senderOf(typed('from a mod', { kind: 'plugin', name: 'other' }))).toEqual([{ type: 'mod', name: 'other' }])
  expect(senderOf(typed('from a mod as the person', { kind: 'plugin', name: 'other', asUser: true }))).toEqual([{ type: 'mod', name: 'other', as: Person }])
  expect(senderOf(typed('on a schedule', { kind: 'scheduled-trigger' }))).toEqual([{ type: Schedule }])
  expect(senderOf(typed('from Slack', { kind: 'channel', server: 'slack' }))).toEqual([{ type: Channel, name: 'slack' }])
  expect(senderOf(typed('from another session', { kind: 'peer' }))).toEqual([{ type: 'session' }])
  expect(senderOf(typed('keep going', { kind: 'auto-continuation' }))).toEqual([{ type: Engine }])
})


test('a meta row is a Note, a skill row a Skill, a nested CLAUDE.md an InstructionFile, and a system line a Notice', () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Start'))
  const messageOf = (row: Row) => conversation.add(row).flatMap((change) => (change.type === Message ? [change.message] : []))[0]

  expect(messageOf(line({ type: 'user', isMeta: true, origin: { kind: 'plugin', name: 'demo' }, message: { role: 'user', content: 'CI failed on main.' } }))).toMatchObject({ type: Note, text: 'CI failed on main.', from: { type: 'mod', name: 'demo' } })
  expect(messageOf(line({ type: 'user', isMeta: true, message: { role: 'user', content: 'Base directory for this skill: /skills/review\n\nReview the diff.' } }))).toMatchObject({ type: Skill, name: 'review' })
  expect(messageOf(line({ type: 'attachment', attachment: { type: 'nested_memory', path: '/work/src/CLAUDE.md', content: 'Use tabs.' } }))).toMatchObject({ type: InstructionFile, path: '/work/src/CLAUDE.md', text: 'Use tabs.', isRule: false })
  expect(messageOf(line({ type: 'system', subtype: 'informational', content: 'Model switched to haiku.' }))).toMatchObject({ type: Notice, text: 'Model switched to haiku.' })
})

test('a file Claude Code attaches by itself is an AttachedFile: its contents, a reference without them, or a change', () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Start'))
  const messageOf = (row: Row) => conversation.add(row).flatMap((change) => (change.type === Message ? [change.message] : []))[0]

  expect(messageOf(line({ type: 'attachment', attachment: { type: 'file', filename: '/work/src/total.ts', content: { type: 'text', file: { filePath: '/work/src/total.ts', content: 'export const total = 0\n' } } } }))).toMatchObject({ type: AttachedFile, path: '/work/src/total.ts', attachmentType: 'contents', text: 'export const total = 0' })
  expect(messageOf(line({ type: 'attachment', attachment: { type: 'compact_file_reference', filename: '/work/big.log', displayPath: 'big.log' } }))).toMatchObject({ type: AttachedFile, path: '/work/big.log', attachmentType: 'reference', text: '' })
  expect(messageOf(line({ type: 'attachment', attachment: { type: 'edited_text_file', filename: '/work/src/total.ts', snippet: '1\texport const total = 1' } }))).toMatchObject({ type: AttachedFile, path: '/work/src/total.ts', attachmentType: 'change', text: '1\texport const total = 1' })
})

test('a file Claude Code attaches as the session runs is an AttachedFile with the path its text names', () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Start'))
  const text = 'Called the Read tool with the following input: {"file_path":"/work/src/total.ts"}\nResult of calling the Read tool: 1\texport const total = 0'
  const row = rowOfAppend({ uuid: 'a1', door: 'attachment', origin: { kind: 'engine' }, message: { type: 'attachment', name: 'file', content: [{ type: 'text', text }] } }, '2026-10-22T10:00:00Z', '/work')

  expect(conversation.add(row).flatMap((change) => (change.type === Message ? [change.message] : []))).toMatchObject([{ type: AttachedFile, path: '/work/src/total.ts', attachmentType: 'contents', text }])
})

test('a file Claude Code attaches names its path in the text Claude reads', () => {
  expect(attachedPathOf('Called the Read tool with the following input: {"file_path":"/work/src/total.ts"}\nResult of calling the Read tool: …')).toBe('/work/src/total.ts')
  expect(attachedPathOf('Note: /work/big.log was read before the last conversation was summarized, but the contents are too large to include.')).toBe('/work/big.log')
  expect(attachedPathOf('Note: /work/src/total.ts changed on disk since you last read it.')).toBe('/work/src/total.ts')
  expect(attachedPathOf('Called the Read tool with the following input: {"file_path":"/work/a \\"b\\".ts","offset":2}\nResult of calling the Read tool: …')).toBe('/work/a "b".ts')
  expect(attachedPathOf('Called the Read tool with the following input: {"file_path":"/work/a.ts", broken\nResult of calling the Read tool: …')).toBe('/work/a.ts')
  expect(attachedPathOf('Called the Read tool with the following input: {broken\nResult of calling the Read tool: …')).toBe('')
})

test('an instruction file Claude Code adds as it runs names its path, with or without the kind of file after it', () => {
  expect(instructionPathOf('Contents of /work/src/cart/CLAUDE.md:\n\nUse tabs.')).toBe('/work/src/cart/CLAUDE.md')
  expect(instructionPathOf('Contents of /work/rules/code.md (project instructions, checked into the codebase):\n\nUse tabs.')).toBe('/work/rules/code.md')
  expect(instructionPathOf('<system-reminder>\nContents of /work/src/CLAUDE.md:\n\nUse tabs.')).toBe('/work/src/CLAUDE.md')
  expect(instructionPathOf('Contents of /Users/me/Dropbox (Personal)/app/CLAUDE.md (project instructions, checked into the codebase):\n\nUse tabs.')).toBe('/Users/me/Dropbox (Personal)/app/CLAUDE.md')
})

test('a slash command reads as the command a person typed once the next row arrives, and its local output adds no Prompt', () => {
  const conversation = createConversation(emptyConversation(s1))
  const textOf = (row: Row) => conversation.add(row).flatMap((change) => (change.type === Message && change.message.type === Prompt ? [change.message.text] : []))

  expect(textOf(typed('<command-name>/review</command-name>\n<command-args>12</command-args>'))).toEqual([])
  expect(textOf(typed('<local-command-stdout>Reviewed.</local-command-stdout>'))).toEqual(['/review 12'])
  expect(textOf(typed('<local-command-stdout>Done.</local-command-stdout>'))).toEqual([])
})

test('a slash command a plugin ran adds no prompt, so mods never hear it as one', () => {
  const conversation = createConversation(emptyConversation(s1))

  expect(conversation.add(typed('<command-name>/reload-plugins</command-name>', { kind: 'plugin', name: 'cmod' })).filter((change) => change.type === Message)).toEqual([])
})

test('the row Claude Code writes when the person stops a turn adds no prompt, and ends that turn as stopped', () => {
  for (const row of ['[Request interrupted by user]', '[Request interrupted by user for tool use]']) {
    const conversation = createConversation(emptyConversation(s1))
    conversation.add(typed('Run the suite'))

    const stopped = conversation.add(typed(row))

    expect(stopped).toMatchObject([{ type: TurnEnd, turn: { reason: 'stopped', closedAt: expect.any(String) } }])
  }
})

test('a task opened by an Agent call keeps its own messages and ends at the call result', () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Find the pane'))
  conversation.add(said({ type: 'tool_use', id: 'toolu_9', name: 'Agent', input: { prompt: 'find the pane' } }))

  const started = conversation.startSubagent({ id: agent('agent-3'), title: 'find the pane', agentType: 'explorer', openedBy: 'toolu_9', openedAt: '2026-10-13T10:01:00.000Z' })
  const inTask = conversation.add(said({ type: 'text', text: 'Found it in tree.ts.' }), agent('agent-3'))
  const ended = conversation.add(answered('toolu_9', 'found it'))

  expect(kinds(started)).toEqual([SubagentStart])
  expect(inTask.map((change) => change.type === Message && [change.message.task, change.message.turn, change.message.context])).toEqual([[agent('agent-3'), undefined, 1]])
  expect(kinds(ended)).toEqual([ToolResult, SubagentEnd])
})

test('a task launched in the background ends at its task notification, not at the launch result', () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Find the pane'))
  conversation.add(said({ type: 'tool_use', id: 'toolu_9', name: 'Agent', input: { prompt: 'find the pane' } }))
  conversation.startSubagent({ id: agent('agent-3'), title: 'find the pane', agentType: 'explorer', openedBy: 'toolu_9', openedAt: '2026-10-13T10:01:00.000Z' })

  const launched = conversation.add(answered('toolu_9', 'Async agent launched successfully.'))
  const notified = conversation.add(line({ type: 'user', isMeta: true, message: { role: 'user', content: '<task-notification><tool-use-id>toolu_9</tool-use-id><summary>Found the pane.</summary></task-notification>' } }))

  expect(kinds(launched)).toEqual([ToolResult])
  expect(kinds(notified)).toEqual([Note, SubagentEnd])
  expect(notified[0]?.type === Message && notified[0].message).toMatchObject({ text: 'Found the pane.', from: { type: 'task' } })
})

test("a rewritten task notification keeps the envelope that ends the task, with the new summary", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Find the pane'))
  conversation.add(said({ type: 'tool_use', id: 'toolu_9', name: 'Agent', input: { prompt: 'find the pane' } }))
  conversation.startSubagent({ id: agent('agent-3'), title: 'find the pane', agentType: 'explorer', openedBy: 'toolu_9', openedAt: '2026-10-13T10:01:00.000Z' })
  conversation.add(answered('toolu_9', 'Async agent launched successfully.'))
  const original = line({ type: 'user', isMeta: true, message: { role: 'user', content: '<task-notification><tool-use-id>toolu_9</tool-use-id><summary>Found the pane.</summary></task-notification>' } })

  const notified = conversation.add({ ...original, content: withTexts(original, new Map([[0, 'Found it in tree.ts.']])) })

  expect(kinds(notified)).toEqual([Note, SubagentEnd])
  expect(notified[0]?.type === Message && notified[0].message).toMatchObject({ text: 'Found it in tree.ts.', from: { type: 'task' } })
})

test("each mod's note in a hook's row is a Note from that mod, and another plugin's untagged context is none", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Read the docs'))
  const row = line({ type: 'attachment', attachment: { type: 'hook_additional_context', hookName: 'PostToolUse', content: ['<demo_mod>\nsrc/CLAUDE.md is held.\n</demo_mod>\n\n<other_mod>\nRead only.\n</other_mod>', 'from another plugin'] } })

  const notes = conversation.add(row)

  expect(notes.map((change) => change.type === Message && change.message)).toMatchObject([
    { type: Note, text: 'src/CLAUDE.md is held.', from: { type: 'mod', name: 'demo' } },
    { type: Note, text: 'Read only.', from: { type: 'mod', name: 'other' } },
  ])
  expect(withTexts(row, new Map([[1, 'Read and write.']]))).toEqual(['<demo_mod>\nsrc/CLAUDE.md is held.\n</demo_mod>\n\n<other_mod>\nRead and write.\n</other_mod>', 'from another plugin'])
})

test("mail that a hook of a turn's end handed over, as Claude Code writes its feedback, reads back as one Prompt from cmod", () => {
  const conversation = createConversation(emptyConversation(s1))
  const mail = '<cmod-message id="7">\nThe report.\n</cmod-message>\n<cmod-message id="8">\nThe second.\n</cmod-message>'
  const content = `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${mail}\n\n</system-reminder>`

  const fed = conversation.add(line({ type: 'user', origin: { kind: 'task-notification' }, message: { role: 'user', content } }))

  expect(fed.flatMap((change) => (change.type === Message ? [change.message] : []))).toMatchObject([{ type: Prompt, text: mail, from: { type: 'mod', name: 'cmod' } }])
})

test("mail the cmod plugin appended beside its one-line prompt reads back as one Prompt, the whole message from cmod", () => {
  const conversation = createConversation(emptyConversation(s1))
  const mail = '<cmod-message from="52e137af-0000-4000-8000-000000000001" title="Site worker" reply="cmod sessions send 52e137af --reply-to 8068">\nThe report.\nIts third line.\n</cmod-message>'

  const submitted = conversation.add(line({ type: 'user', origin: { kind: 'plugin', name: 'cmod' }, message: { role: 'user', content: 'The cmod plugin sent a message:\nMessage 8068 from Site worker (52e137af)\n\nThis is how Claude Code surfaces a prompt a plugin submits between turns.' } }))
  const note = conversation.add(line({ type: 'attachment', attachment: { type: 'plugin_note', plugin: 'cmod', content: [{ type: 'text', text: mail }] } }))

  expect(submitted.filter((change) => change.type === Message)).toEqual([])
  expect(note.flatMap((change) => (change.type === Message ? [change.message] : []))).toMatchObject([{ type: Prompt, text: mail, from: { type: 'mod', name: 'cmod' } }])
})

test("mail Claude Code held until the turn ended reads back once, as the Prompt its released row holds as plain strings", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Reply READY'))
  const mail = '<cmod-message id="15949">\n<board-event>{"type":"message.posted"}</board-event>\n</cmod-message>'
  const messagesOf = (row: Row) => conversation.add(row).flatMap((change) => (change.type === Message ? [change.message] : []))

  const held = messagesOf(line({ type: 'attachment', attachment: { type: 'plugin_note', plugin: 'cmod', rowUuid: 'released-1', content: [], heldContent: [mail] } }))
  const released = messagesOf(line({ type: 'attachment', attachment: { type: 'plugin_note', plugin: 'cmod', rowUuid: 'released-1', content: [mail], sentAs: 'beside', heldContent: [] } }))

  expect(held).toEqual([])
  expect(released).toMatchObject([{ type: Prompt, text: mail, from: { type: 'mod', name: 'cmod' } }])
})

test("a prompt typed while Claude works reads as the person's Prompt at the queued row's time, whether its words are a string or blocks", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Run the suite'))

  const queued = line({ type: 'attachment', attachment: { type: 'queued_command', prompt: 'Also fix the tree pane', commandMode: 'prompt' } })
  const blocks = line({ type: 'attachment', attachment: { type: 'queued_command', prompt: [{ type: 'text', text: 'And the footer' }] } })
  const empty = line({ type: 'attachment', attachment: { type: 'queued_command', prompt: '' } })
  const messagesOf = (row: Row) => conversation.add(row).flatMap((change) => (change.type === Message ? [change.message] : []))

  expect(messagesOf(queued)).toMatchObject([{ type: Prompt, id: queued.id, at: queued.at, text: 'Also fix the tree pane', from: { type: Person } }])
  expect(messagesOf(blocks)).toMatchObject([{ type: Prompt, at: blocks.at, text: 'And the footer', from: { type: Person } }])
  expect(messagesOf(empty)).toEqual([])
})

test("a task notification queued while Claude works reads as the Note a task-notification user row does", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Run the suite'))
  const notification = '<task-notification>\n<summary>Background task finished</summary>\n</task-notification>'

  const queued = conversation.add(line({ type: 'attachment', attachment: { type: 'queued_command', prompt: notification } })).flatMap((change) => (change.type === Message ? [change.message] : []))

  expect(queued).toMatchObject([{ type: Note, text: 'Background task finished' }])
})

test("a plugin's appended note reads back as a Note from the mod its tag names", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Ship it'))

  const noted = conversation.add(line({ type: 'attachment', attachment: { type: 'plugin_note', plugin: 'rulebook', content: [{ type: 'text', text: '<rulebook_mod>\n- Never write em dashes.\n</rulebook_mod>' }] } }))

  expect(noted.flatMap((change) => (change.type === Message ? [change.message] : []))).toMatchObject([{ type: Note, text: '- Never write em dashes.', from: { type: 'mod', name: 'rulebook' } }])
})

test("a hook's row as the running session appends it gives the same Notes, and a note cleared to '' leaves no tag", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Read the docs'))
  const text = '<system-reminder>\nPostToolUse:Bash hook additional context: <alpha_mod>\nAlpha note\n</alpha_mod>\n<Beta.Tools_mod>\nBeta note\n</Beta.Tools_mod>\n</system-reminder>'
  const row = rowOfAppend({ uuid: 'h1', door: 'hook-context', origin: undefined, message: { type: 'attachment', name: 'hook_additional_context', content: [{ type: 'text', text }] } }, '2026-10-18T10:00:00.000Z', '/work')

  expect(conversation.add(row).map((change) => change.type === Message && change.message)).toMatchObject([
    { type: Note, text: 'Alpha note', from: { type: 'mod', name: 'alpha' } },
    { type: Note, text: 'Beta note', from: { type: 'mod', name: 'Beta.Tools' } },
  ])
  expect(withTexts(row, new Map([[0, '']]))).toEqual([{ type: 'text', text: '<system-reminder>\nPostToolUse:Bash hook additional context: \n<Beta.Tools_mod>\nBeta note\n</Beta.Tools_mod>\n</system-reminder>' }])
})

test("a compaction's note is a Note from its mod, though the compaction wrote it as a user message", () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Go on'))

  const noted = conversation.add(line({ type: 'user', isCompactSummary: true, message: { role: 'user', content: '<demo_mod>\nDocs held: none.\n</demo_mod>' } }))

  expect(noted.map((change) => change.type === Message && change.message)).toMatchObject([{ type: Note, text: 'Docs held: none.', from: { type: 'mod', name: 'demo' } }])
})

test('clearing every text block of a reply clears each one, not only the first', () => {
  const row = line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'secret one' }, { type: 'text', text: 'secret two' }] } })

  expect(withTexts(row, new Map([[0, ''], [1, '']]))).toEqual([{ type: 'text', text: '' }, { type: 'text', text: '' }])
})

test("rewriting a tool result's text keeps its images", () => {
  const image = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0' } }
  const row = line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'Screenshot' }, image] }] } })

  expect(withTexts(row, new Map([[0, 'Cleaned screenshot']]))).toEqual([{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'Cleaned screenshot' }, image] }])
})

test('every task a workflow call started ends when the call returns, and a notification ends only the task it names', () => {
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Review the change'))
  conversation.add(said({ type: 'tool_use', id: 'workflow-call', name: 'Agent', input: { prompt: 'review' } }))
  for (const id of ['worker-1', 'worker-2']) conversation.startSubagent({ id: agent(id), title: id, agentType: 'reviewer', openedBy: 'workflow-call', openedAt: '2026-10-13T10:01:00.000Z' })
  conversation.add(said({ type: 'tool_use', id: 'async-call', name: 'Agent', input: { prompt: 'watch' } }))
  for (const id of ['watcher-1', 'watcher-2']) conversation.startSubagent({ id: agent(id), title: id, agentType: 'watcher', openedBy: 'async-call', openedAt: '2026-10-13T10:01:00.000Z' })
  conversation.add(answered('async-call', 'Async agent launched successfully.'))

  const returned = conversation.add(answered('workflow-call', 'Both reviews are done.'))
  const notified = conversation.add(line({ type: 'user', isMeta: true, message: { role: 'user', content: '<task-notification><task-id>watcher-2</task-id><tool-use-id>async-call</tool-use-id><summary>Done.</summary></task-notification>' } }))

  expect(returned.flatMap((change) => (change.type === SubagentEnd ? [change.task.id] : []))).toEqual([agent('worker-1'), agent('worker-2')])
  expect(notified.flatMap((change) => (change.type === SubagentEnd ? [change.task.id] : []))).toEqual([agent('watcher-2')])
})

test("an async task ends only at a notification whose status ends it, found by its task id when the call is gone, and a TaskStop ends it as killed", () => {
  const notification = (task: string, status: string, call?: string) => line({ type: 'user', isMeta: true, message: { role: 'user', content: `<task-notification><task-id>${task}</task-id>${call === undefined ? '' : `<tool-use-id>${call}</tool-use-id>`}<status>${status}</status><summary>Agent "${task}" ${status}</summary></task-notification>` } })
  const endedIn = (changes: readonly SessionChange[]) => changes.flatMap((change) => (change.type === SubagentEnd ? [[change.task.id, change.task.status]] : []))
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(typed('Run the lanes'))
  for (const id of ['laws', 'speed', 'engine']) {
    conversation.add(said({ type: 'tool_use', id: `call-${id}`, name: 'Agent', input: { prompt: id, run_in_background: true } }))
    conversation.startSubagent({ id: agent(id), title: id, agentType: 'claude', openedBy: `call-${id}`, openedAt: '2026-10-13T10:01:00.000Z' })
    conversation.add(answered(`call-${id}`, 'Async agent launched successfully.'))
  }

  const waiting = conversation.add(notification('laws', 'waiting', 'call-laws'))
  const finished = conversation.add(notification('laws', 'completed'))
  const failed = conversation.add(notification('speed', 'failed', 'call-speed'))
  conversation.add(said({ type: 'tool_use', id: 'stop-1', name: 'TaskStop', input: { task_id: 'engine' } }))
  const stopped = conversation.add(answered('stop-1', 'Stopped engine.'))

  expect([endedIn(waiting), endedIn(finished), endedIn(failed), endedIn(stopped)]).toEqual([[], [[agent('laws'), 'completed']], [[agent('speed'), 'failed']], [[agent('engine'), 'killed']]])
})

test('a conversation restarted from its saved state keeps its open turn, goal, and tasks', () => {
  const first = createConversation(emptyConversation(s1))
  first.add(typed('Find the pane'))
  first.add(said({ type: 'tool_use', id: 'toolu_9', name: 'Agent', input: { prompt: 'find the pane' } }))
  first.startSubagent({ id: agent('agent-3'), title: 'find the pane', agentType: 'explorer', openedBy: 'toolu_9', openedAt: '2026-10-13T10:01:00.000Z' })

  const restarted = createConversation(first.state)
  const ended = restarted.add(answered('toolu_9', 'found it'))

  expect(restarted.state.goal).toBe('Find the pane')
  expect(kinds(ended)).toEqual([ToolResult, SubagentEnd])
  expect(ended[0]?.type === Message && ended[0].message.turn).toBe(first.state.turn?.prompt.id)
})

test("a task's device note leaves the session's device alone, so the main turns after it keep the device of the main transcript, and the task's turns the device it started on", () => {
  const mac: Device = { id: DeviceId.parse('a'.repeat(32)), name: 'mac', os: 'darwin', arch: 'arm64' }
  const linux: Device = { id: DeviceId.parse('b'.repeat(32)), name: 'linux', os: 'linux', arch: 'x64' }
  const noted = (device: Device) => line({ type: 'attachment', attachment: { type: 'hook_additional_context', hookName: 'SessionStart', content: [`<cmod_mod>\n${deviceNote(device, '2026-10-13T10:00:00.000Z')}\n</cmod_mod>`] } })
  const deviceOfTurn = (changes: readonly SessionChange[]) => changes.flatMap((change) => (change.type === TurnStart ? [change.turn.device?.name] : []))
  const conversation = createConversation(emptyConversation(s1))
  conversation.add(noted(mac))
  conversation.add(typed('Plan it'))
  conversation.add(said({ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { prompt: 'explore' } }))
  conversation.startSubagent({ id: agent('agent-1'), title: 'Explore', agentType: 'explorer', openedBy: 'toolu_1', openedAt: '2026-10-13T10:00:03.000Z' })
  conversation.add(noted(linux))
  const built = conversation.add(typed('Build it'))

  const explored = conversation.add(typed('explore'), agent('agent-1'))
  conversation.add(noted(mac), agent('agent-1'))
  const shipped = conversation.add(typed('Ship it'))

  expect([...deviceOfTurn(built), ...deviceOfTurn(explored), ...deviceOfTurn(shipped)]).toEqual(['linux', 'mac', 'linux'])
  expect(conversation.state.device).toEqual(linux)
})

test("a session's newest metadata row names its harness, parent, headless run, and metadata, and no metadata row is a message", () => {
  const conversation = createConversation(emptyConversation(s1))
  const described = (metadata: SessionMetadata) => line({ type: 'system', content: [{ type: 'text', text: sessionMetadataText(metadata) }] })

  const first = conversation.add(described({ harness: claudeCodeHarness, parent: p1, isHeadless: true, metadata: { anyhost: { effort: 'high' } } }))
  conversation.add(line({ type: 'user', entrypoint: 'cli', message: { role: 'user', content: 'Upgrade the dependencies' } }))
  const second = conversation.add(described({ harness: claudeCodeHarness, parent: p1, isHeadless: true, metadata: { anyhost: { effort: 'xhigh' }, oneclaude: { account: 'a@b.c' } } }))

  expect(metadataOf(createConversation(conversation.state).state)).toEqual({ harness: claudeCodeHarness, parent: p1, isHeadless: true, metadata: { anyhost: { effort: 'xhigh' }, oneclaude: { account: 'a@b.c' } } })
  expect([...kinds(first), ...kinds(second)]).toEqual([ContextStart])
})

test('a metadata row written before 10.0.0, which holds labels and no metadata, reads as no metadata', () => {
  expect(sessionMetadataOf('<cmod_session_metadata>{"harness":"claude-code","isHeadless":false,"labels":{}}</cmod_session_metadata>')).toEqual({ harness: claudeCodeHarness, isHeadless: false, metadata: {} })
})

test('a session with no metadata row is a Claude Code session with no parent or metadata, headless when Claude Code recorded a -p or SDK run', () => {
  const run = (entrypoint: string) => {
    const conversation = createConversation(emptyConversation(s1))
    conversation.add(line({ type: 'user', entrypoint, message: { role: 'user', content: 'Summarize the logs' } }))
    return metadataOf(conversation.state)
  }

  expect(run('cli')).toEqual({ harness: claudeCodeHarness, isHeadless: false, metadata: {} })
  expect(run('sdk-cli')).toEqual({ harness: claudeCodeHarness, isHeadless: true, metadata: {} })
  expect(run('sdk-ts')).toEqual({ harness: claudeCodeHarness, isHeadless: true, metadata: {} })
  expect(metadataOf(emptyConversation(s1))).toEqual({ harness: claudeCodeHarness, isHeadless: false, metadata: {} })
})

test("a message another session sends opens a turn as a Prompt from that session, as Claude Code opens one for it, and the turn ends at turn_duration", () => {
  const conversation = createConversation(emptyConversation(s1))
  const text = 'Another Claude session sent a message:\n<cross-session-message from="uds:/tmp/cc-socks/41.sock">\n<cmod-message id="7">\nReply with ok.\n</cmod-message>\n</cross-session-message>'

  const opened = conversation.add(line({ type: 'user', isMeta: true, origin: { kind: 'peer-send-message' }, message: { role: 'user', content: text } }))
  const ended = conversation.add(turnEnded())

  expect(kinds(opened)).toEqual([ContextStart, TurnStart, GoalChange, Prompt])
  expect(opened.find((change) => change.type === Message)).toMatchObject({ message: { type: Prompt, text, from: { type: 'session' } } })
  expect(kinds(ended)).toEqual([TurnEnd])
})

test("a message from another session that Claude Code queued mid-turn reads as that session's prompt inside the running turn", () => {
  const conversation = createConversation(emptyConversation(s1))
  const text = '<cross-session-message from="uds:/tmp/cc-socks/58420.sock" from-name="pair poster" from-mode="bypass">\n<board-event>{"kind":"post"}</board-event>\n</cross-session-message>'
  const opened = conversation.add(typed('Run ls'))
  const turn = opened.find((change) => change.type === Message)?.message.id

  const queued = conversation.add(line({ type: 'user', message: { role: 'user', content: text } }))
  const ended = conversation.add(turnEnded())

  expect(kinds(queued)).toEqual([Prompt])
  expect(queued.find((change) => change.type === Message)).toMatchObject({ message: { type: Prompt, text, from: { type: 'session', name: 'pair poster' }, turn } })
  expect(kinds(ended)).toEqual([TurnEnd])
})

test('a prompt with a pasted image holds the image beside its text', () => {
  const conversation = createConversation(emptyConversation(s1))
  const pasted = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } }

  const opened = conversation.add(line({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: "[Image #3] I'm getting popups." }, pasted] } }))

  expect(opened.find((change) => change.type === Message)).toMatchObject({ message: { type: Prompt, text: "[Image #3] I'm getting popups.", images: [{ mediaType: 'image/png', data: 'iVBORw0KGgo=' }] } })
})

test('a tool result holds each image Claude read and each tool a ToolSearch loaded, beside its text', () => {
  const conversation = createConversation(emptyConversation(s1))
  const screenshot = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } }
  conversation.add(typed('Load the dent tools and look at the screenshot'))
  conversation.add(said({ type: 'tool_use', id: 'toolu_search', name: 'ToolSearch', input: { query: 'select:mcp__dent__schema,mcp__dent__actions' } }, { type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: '/work/shot.png' } }))

  const searched = conversation.add(line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_search', content: [{ type: 'tool_reference', tool_name: 'mcp__dent__schema' }, { type: 'tool_reference', tool_name: 'mcp__dent__actions' }] }] } }))
  const read = conversation.add(line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_read', content: [screenshot] }] } }))

  expect(searched.find((change) => change.type === Message)).toMatchObject({ message: { type: ToolResult, name: 'ToolSearch', output: '', images: [], loadedTools: ['mcp__dent__schema', 'mcp__dent__actions'] } })
  expect(read.find((change) => change.type === Message)).toMatchObject({ message: { type: ToolResult, name: 'Read', output: '', images: [{ mediaType: 'image/png', data: 'iVBORw0KGgo=' }], loadedTools: [] } })
})

test('a local command and its output read as Commands, and open no turn', () => {
  const conversation = createConversation(emptyConversation(s1))

  const ran = conversation.add(line({ type: 'system', subtype: 'local_command', content: '<command-name>/context</command-name>\n            <command-message>context</command-message>\n            <command-args></command-args>' }))
  const answered = conversation.add(line({ type: 'system', subtype: 'local_command', content: '<local-command-stdout> Context usage\n48.8k/400k tokens (12%)</local-command-stdout>' }))
  const effort = conversation.add(line({ type: 'user', rowSource: 'local', message: { role: 'user', content: '<command-name>/effort</command-name>\n            <command-message>effort</command-message>\n            <command-args>high</command-args>' } }))

  expect(ran.find((change) => change.type === Message)).toMatchObject({ message: { type: Command, name: '/context', args: '', output: '' } })
  expect(answered.find((change) => change.type === Message)).toMatchObject({ message: { type: Command, name: '', args: '', output: 'Context usage\n48.8k/400k tokens (12%)' } })
  expect(effort.find((change) => change.type === Message)).toMatchObject({ message: { type: Command, name: '/effort', args: 'high' } })
  expect([ran, answered, effort].flat().some((change) => change.type === TurnStart)).toBe(false)
})

test('a typed /context that Claude Code ran itself reads as one Command, with no Prompt and no turn', () => {
  const conversation = createConversation(emptyConversation(s1))
  const invocation = '<command-name>/context</command-name>\n            <command-message>context</command-message>\n            <command-args></command-args>'

  const typedRow = conversation.add(line({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: invocation } }))
  const interrupted = conversation.add(line({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }))
  const ran = conversation.add(line({ type: 'system', subtype: 'local_command', content: invocation }))
  const answered = conversation.add(line({ type: 'system', subtype: 'local_command', content: '<local-command-stdout>Context usage</local-command-stdout>' }))

  const changes = [typedRow, interrupted, ran, answered].flat()
  expect(changes.flatMap((change) => (change.type === Message ? [change.message.type] : []))).toEqual([Command, Command])
  expect(changes.some((change) => change.type === TurnStart || change.type === GoalChange)).toBe(false)
})

test('a typed command that no local_command row follows still opens its turn as a Prompt, after the next row', () => {
  const conversation = createConversation(emptyConversation(s1))

  const held = conversation.add(typed('<command-name>/review</command-name>\n<command-args>12</command-args>', { kind: 'human' }))
  const resumed = createConversation(conversation.state)
  const answered = resumed.add(said({ type: 'text', text: 'Reviewing.' }))

  expect(held.some((change) => change.type === Message)).toBe(false)
  expect(kinds(answered).filter((kind) => kind === Prompt || kind === Reply)).toEqual([Prompt, Reply])
  expect(answered.find((change) => change.type === Message)).toMatchObject({ message: { type: Prompt, text: '/review 12' } })
  expect(kinds(answered)).toContain(TurnStart)
})

test("a task notification's result stays whole beside its summary, from the task its id names", () => {
  const conversation = createConversation(emptyConversation(s1))
  const result = '**Findings.**\n\n## 1. Prices\n\n| id | Source |\n|---|---|\n| `unit_amount` | Stripe |'

  const notified = conversation.add(line({ type: 'user', isMeta: true, message: { role: 'user', content: `<task-notification>\n<task-id>a178bd40030a9f4cd</task-id>\n<status>completed</status>\n<summary>Agent "Map price capture" finished</summary>\n<note>It may notify more than once.</note>\n<result>${result}</result>\n</task-notification>` } }))

  expect(notified.find((change) => change.type === Message)).toMatchObject({ message: { type: Note, text: 'Agent "Map price capture" finished', result, from: { type: 'task', id: 'a178bd40030a9f4cd' } } })
})
