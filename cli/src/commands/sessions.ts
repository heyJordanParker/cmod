import { NoHarness, readHarness, withHarness } from '../harness-client.js'
import { listRows } from '../mods.js'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Message, searchText, type Message as SessionMessage } from '@cmodjs/core/src/session/context/turn/message/message.js'
import { AttachedFile } from '@cmodjs/core/src/session/context/turn/message/attached-file.js'
import { InstructionFile } from '@cmodjs/core/src/session/context/turn/message/instruction-file.js'
import { Command } from '@cmodjs/core/src/session/context/turn/message/command.js'
import { Note } from '@cmodjs/core/src/session/context/turn/message/note.js'
import { Prompt } from '@cmodjs/core/src/session/context/turn/message/prompt.js'
import { Person, type Sender } from '@cmodjs/core/src/session/context/turn/message/sender.js'
import { Reply } from '@cmodjs/core/src/session/context/turn/message/reply.js'
import { Skill } from '@cmodjs/core/src/session/context/turn/message/skill.js'
import { ToolCall } from '@cmodjs/core/src/session/context/turn/message/tool-call.js'
import { ToolResult } from '@cmodjs/core/src/session/context/turn/message/tool-result.js'
import type { ContextData, SessionChange, SessionData, TaskData, TurnData } from '@cmodjs/core/src/session/conversation.js'
import type { CommandInfo } from '@cmodjs/core/src/mod.js'
import type { PlacedChange, ProcessStatus, SendReceipt, SessionProcess, Usage, WaitCondition } from '@cmodjs/core/src/session/session.js'
import { isObject, updateOf, withMetadataEntry } from '@cmodjs/core/src/records.js'
import { callDeadline, deviceWaitMs } from '@cmodjs/core/src/runtime/deadline.js'
import { hearServe } from '@cmodjs/core/src/runtime/bun.js'
import { harnessInterface, isNotHeld, listeningOf, methodName, sessionActs, sessionsInterface, type Mail, type SessionsChange } from '@cmodjs/core/src/runtime/interfaces.js'
import { isConnectionGone, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { agentIdPattern, NativeId, SessionId, SubagentId } from '@cmodjs/core/src/ids.js'
import { conversationMethods } from '@cmodjs/core/src/runtime/sessions.js'
import { messagePages } from '@cmodjs/core/src/runtime/messages.js'
import { openIndex, searchQuery } from '../history.js'
import { harnessSource } from '../harness-source.js'
import { givenMetadataOf, jsonOf, metadataFilterOf, pairOf } from '../metadata.js'
import { harnessFieldsOf, prepareDevelopment, runningOn, type Harness } from '../launch.js'
import { removeDevelopment } from '../program.js'
import { isIn, runningOf, type Running } from '../running.js'
import { attach, sayWaiting, serveRetryMs } from '../attach.js'
import { commandAccount, currentSession, whenParentEnds } from '../process.js'
import { sessionAccount } from '@cmodjs/core/src/runtime/account.js'
import { startingHere } from '../lookup.js'
import { starterOfThisCommand, waitForServe, withScript, withServe, type Script } from '../script.js'
import { storePath, takeLock } from '../store.js'

export const summary = 'Find, read, and drive Claude Code sessions on every device cmod reaches.'


export const help = `Usage: cmod sessions list [--every-project] [--since 2d] [--running] [--device <name>] [--timeout <duration>] [--metadata <name>.<key>=<json>]... [--project <folder>] [--json]
       cmod sessions search <text> [--every-project] [--since 2d] [--running] [--timeout <duration>] [--metadata <name>.<key>=<json>]... [--project <folder>] [--session <id> [--subagent <id>] [--turn <id>] [--context <n>] [--agent]] [--limit <n>] [--before <session>:<id>] [--sessions] [--max-tokens <n>] [--json]
       cmod sessions read messages [<session>] [--subagent <id>] [--turn <id>] [--after <id>] [--last <n>] [--around <id> [-C <n>]] [--json]
       cmod sessions read turns [<session>] [--subagent <id>] [--context <n>] [--last <n>] [--json]
       cmod sessions read contexts [<session>] [--subagent <id>] [--json]
       cmod sessions read subagents [<session>] [--subagent <id> | --nested] [--json]
       cmod sessions read usage [<session>] [--subagent <id>] [--json]
       cmod sessions read state [<session>] [--json]
       cmod sessions read mail [<session>] [--last <n>] [--json]
       cmod sessions read metadata [<session>] [--json]
       cmod sessions read surfaces [<session>] [--json]
       cmod sessions read commands [<session>] [--json]
       cmod sessions read hooks [<session>] [--json]
       cmod sessions read <part> <session> --exports <file>... [the read flags] [--json]
       cmod sessions export <session> --output <file> [--since <cursor>] [--all] [--json]
       cmod sessions import <file>... [--cwd <folder>] [--id <session>] [--title <title>] [--json]
       cmod sessions send <session> <text> [--note] [--reply-to <mail>] [--task <board task>]
       cmod sessions start [<prompt>] [--title <title>] [--id <session>] [--parent <session>] [--task <board task>] [--attach] [--fork <session> [--at <message>] [--device <name>] | [--harness <id>] [--cwd <folder>] [--device <name>]] [--agent-type <type>] [--model <model>] [--effort <level>] [--color <color>] [--metadata <name>=<json>]... [--plugin-dir <folder>]... [--disable-plugins] [--<field> <value>]... [--json] [-- <program arguments>...]
       cmod sessions update [<session>] [--title <title>] [--model <model>] [--effort <level>] [--agent-type <type>] [--color <color>] [--metadata <name>=<json>|null] [--pinned <true|false>] [--resting <true|false>] [--repository-url <url>|''] [--parent '']
       cmod sessions open <session>
       cmod sessions release <session>
       cmod sessions attach <session>
       cmod sessions current [--json]
       cmod sessions harnesses [--json]
       cmod sessions call-tool <session> <tool> <json>
       cmod sessions visit <session> [--at <time>]
       cmod sessions answer <session> <choice, by its number | your own words> [--json]
       cmod sessions stop <session>
       cmod sessions end <session> [--message <text>]
       cmod sessions move <session> --device <name> [--json]
       cmod sessions wait [<session>] [--condition <status>[,<status>]...] [--held <duration>] [--timeout <duration>] [--notify] [--json]
       cmod sessions compact [<session>] [--keep <text>]
       cmod sessions reload [<session>]
       cmod sessions restart [<session>] [--plugin-dir <folder>]...
       cmod sessions delete <session>
       cmod sessions follow [<session>...] [--running] [--json]
       cmod sessions index

${summary}

list, search, read, and every command that acts on a session go through cmod
serve, so they reach the sessions of this computer and of each device a sessions
provider serves, as a mod's sessions import does. A <session> is the id list
prints, or any start of it that no other session shares, as git takes a commit.
A start two sessions share fails and lists both. Inside Claude Code,
CLAUDE_CODE_SESSION_ID names this session, which a command takes when it names
none.

list lists the conversations of the project, newest first: the current
folder's, or --project's, and with --every-project every project's. A project
is a repository: a folder in a Git repository with an origin remote lists every
session of that repository, whatever folder each ran in, and any other folder
lists its own. Each line
names the device the session runs on, and whether it runs or waits on a dialog.
--since keeps those active in the last 30m, 6h, 2d, or 1w, or since a date such
as 2026-10-01, and --running keeps those open in Claude Code now, in every
project unless --project names one. --device <name> asks only that device's
cmod serve, by the name or id cmod device prints, as docker -H asks one daemon,
so a list of this computer's sessions sends nothing to other devices.

update --title, --model, --effort, and --agent-type write into the session's
transcript, so they hold whether it runs, waits for the person, or ended. A
session cmod opened reopens on the same conversation with the new model,
effort, and agent once its turn ends. One running in a terminal you opened
keeps running, and takes them the next time cmod resumes it. A /model or
/effort typed in the session later wins, as the newer choice.

The sessions that the one end names started finish their work, then rest until it
comes back.

update --repository-url sets the repository of a session that has none, from a
remote URL such as git@github.com:owner/name.git. Its folder names the
repository of every other session, so update refuses one that has a repository.
--repository-url '' clears a repository its folder no longer names, and the
folder names the session's repository again.

search prints the 50 messages that best match the text, as cass ranks them:
by BM25, which weighs prompts and replies 3, notes 2, tool calls 1, and any
other message 1.5, the newest first among equals, each with the words around
the match. When 5,000 or more messages of any session hold the words, it prints
the newest matches, prompts and replies before the others. Its words are ANDed,
and OR, NOT, -word, "a phrase", prefix*, and parentheses work. Words that match
fewer than 3 messages together match any of them instead. When the words as typed
fill less than the limit, messages with words near them follow, after an "Also
found:" line that names those words: one wrong, missing, extra, or swapped letter
from 4 letters on, two from 8 on. Each tool input value
is searched in its first 1,024 characters, tool results are not searched, and
earlier cmod sessions searches are left out.
The matches of several devices merge by reciprocal rank fusion. --every-project,
--since, and --running scope it the way they scope list, --limit changes the
50, and --before <session>:<id> starts after the last message of the previous
page. --sessions prints each session with its number of matches instead, and
--max-tokens stops the output at about that many tokens, four characters each. --session searches one conversation, and inside it --subagent searches a subagent
and the subagents it started, --turn one turn, --context one context, and --agent
keeps the main agent's messages, or with --subagent that subagent's own, without the
subagents it started.

read messages prints one conversation's messages in order, each with its id,
which --after, --around, start --at, and search --before take. --subagent reads a
subagent's messages instead, --turn keeps one turn's, --after starts after a message
id, --last keeps that many from the end, and --around keeps one message and the
3 before and after it, or -C <n>. read turns prints the turns, each
opened by a prompt and closed when Claude finishes, --context keeps one
context's, and --last keeps that many from the end. read contexts prints the
contexts, a new one after each compaction. read subagents prints the subagents
the conversation started, with --subagent the subagents that subagent started, and
with --nested every subagent at any depth. read usage prints the model and
the context's tokens as of the last reply. --subagent reads turns, contexts, and
usage of the agent a subagent runs. On read and search, --task is the old name of
--subagent and still works. On start and send, --task is a Board task. read state prints what a running
conversation on this computer resumes from. read mail prints the mail sent to
the session and sent by it, oldest first, each delivered or still queued, and
--last keeps that many from the end.

export writes what a resume of the session reads to --output, as docker export
does, through the harness that runs the session, and prints the cursor of what
it wrote. --all writes every file of the session instead. It never pauses a
running session. With --since <cursor> it writes only the bytes
appended since the export that printed that cursor, the whole of each other file
that changed, and each file that went away as a removal, which import deletes.
import reads the export files in order, as docker import does, through the
harness the files name, puts the session on this computer under this computer's
folders, and indexes it before it answers. --cwd names the folder it ran in
here, and by default that is the exporting computer's folder moved to this
home. --id <session> places the files under that new session id and --title
<title> names it, with no launch. Both read and write files on the computer
whose cmod serve they ask.

read --exports reads the conversation from export files, in order, through an
index of its own that lives only while the command runs, so cmod's own index of
this computer's conversations never lists it. It reads the messages, turns,
contexts, subagents, usage, and state, with the flags the part takes.

Released cmod versions also run cmod sessions read tasks, which is read
subagents, and cmod sessions read goal, which prints the goal a mod set or the
conversation's first prompt, so both still answer. A mod author reads a
session's task through the Board and its subagents with read subagents.

send sends the session a prompt, which it answers as its next turn, or with
--note a note it reads with its next prompt, and prints the message's id and the
start of the id and the title of the session it reached once cmod serve stored
the message, without waiting on the session. Inside Claude Code the mail goes
from this session, and a running session on this computer takes it at its next
tool call, as Claude Code's own message between sessions, which it answers with
SendMessage. Any other session takes it as soon as no turn runs, labelled with
the sender's id, title, and agent and the command that answers it, which
--reply-to <mail> sends. --task <board task> counts the message and the turn it
starts to that Board task, and without it a message counts to the one task its
text names. The receiver sees your session's title and agent on
every message, so never sign it; rename your session to go by another name. read mail shows when a session took it. A session whose cmod
plugin does not reach cmod serve, as when Claude Code turns its mods off after
its hooks worker crashes, gets it once the session is resumed, even after a
restart. A session that ended resumes on the prompt, unless it ran headless, as
claude -p runs one: its mail waits, because cmod wakes no copy of it.

start starts a background session, and prints it, as one line of JSON with
--json. It prints the session once cmod holds its record, while it is still
starting, and cmod serve then copies a fork's conversation and starts its
program. A start that fails after that ends the session, and tells the session
that ran the start why. With --task <board task> cmod serve claims that Board task as the new
session before it launches, renews the claim while the session runs, and once
its run ends completes the task with the session's last reply, or fails it with
the end reason when the session ended without answering. A claim the Board
refuses refuses the start. With --fork <session> it starts on a copy of that
session's conversation, whole or through the message --at names, as claude
--resume --fork-session does, in the folder and harness of the session it
copies, and on the device that holds it. With --device <name> of another
device, the new session is a fresh one there, and its first prompt carries the
source's prompts and replies as text, newest first up to 100,000 bytes, ahead
of your prompt, so the source's device can be off. It runs in the source's
folder and harness unless --cwd and --harness name others. A start belongs to
this session, which hears when the subagent
ends, and the session a fork copies is only its source. Outside Claude Code, a
start with --fork is a session of its own that no session owns, on the
computer that holds the conversation it copies.

move moves a session to --device, as the same session, through the mod that
provides cmod/Move, anyhost: it takes the session's files from its device, or
from a backup when that device is off, and opens the session there.

start runs Claude Code, or with --harness the harness a sessions provider
runs, which cmod sessions harnesses lists. Each flag start does not know goes
to the harness as a field, camelCase from kebab-case, as --reasoning-effort low
goes as reasoningEffort, and the harness refuses a field it does not take. A
start from inside Claude Code makes this session its parent, unless --parent
<session> names another. Outside Claude
Code, a start is a session of its own that no session owns, in --cwd or the
folder the command runs in, and cmod releases its Claude Code once it idles.
There it takes no prompt and no --title for an empty Claude Code that names
itself from the person's first prompt, and --parent <session> makes that
session its parent, which gets every answer as a subagent's owner does. --id
<session> starts it under that id, a UUID for Claude Code, and a start whose id
already runs or has a conversation answers that session and starts nothing, so
a caller that records the id first can retry. --attach
then runs attach on the new session in this terminal, as docker start --attach
does, so a terminal app's claude command opens a session cmod releases when it
idles and opens again on a key. --plugin-dir <folder>, repeatable, loads each
plugin folder in place of its installed copy for that session only, builds its
program into development/<session>/programs in the cmod store, and runs each
program job's copy for that session alone, with nothing installed. cmod serve
deletes those programs once the session has ended, 10 minutes after its last
start at the earliest, and builds them again when it opens. When the
last running session that loaded a folder ends, cmod serve tears down the
mod's record, data, and services that the session's setup made, unless the
mod is installed or linked.
--disable-plugins turns off every installed plugin but cmod and the
--plugin-dir folders for that session only, as code --disable-extensions does.
Arguments after -- go to the harness's program, as docker run passes them to
the container's command, such as -- --debug-file /tmp/probe.log for Claude Code.
A session started by another session's process, through any command, becomes
that session's task: cmod follows the process's parents, then the parent of its
herdr-core terminal, then the session the process carries in its environment,
unless a person typed the command into an interactive shell.
The Claude Code harness trusts the folder a session starts in. Each
--metadata <name>=<json> gives the new session the metadata entry <name>, a
mod's name, holding the JSON value, and a value that is no JSON is taken as a
string. metadata sets the entry <name> of a session to the JSON value, and null
removes it. A session's metadata holds at most 262144 bytes of JSON. list and
search with --metadata <name>.<key>=<json> keep the sessions whose entry <name>
holds that key with an equal value, and --metadata <name>=<json> those whose
whole entry equals the value. list --json and a mod's sessions.list read the
metadata back.

answer answers the question a session waits at, the one Claude Code shows on
its screen, and prints it with the answer. A number presses that choice. Words
decline the question, and reach the session as a message from the session the
command runs in.

stop stops the session's running turn, as Esc does. end ends the session's
Claude Code now between turns or at a question, or once its running turn ends,
and says which, through claude stop for a background session and /exit for any
other, and its conversation stays. With --message <text> the end keeps the text, which list --json
shows as end.message, and once the process ended cmod writes the text to the
terminal it ran in, if that terminal still exists, and says so. A terminal that
closed with the process gets nothing. wait waits, as docker wait does, until the
session's process reaches a status in --condition, which takes starting, ready,
running, waiting, stopped, or error, or ended, that the session runs no process,
separated by commas, ended by default. --held keeps waiting until the condition has
held that long without a break, and --timeout fails once that long passes. Both
take 30s, 5m, 6h, 2d, or 1w. wait prints the session and the status it reached,
or the session with --json, and exits 0. A timeout, or an end it did not wait
for, prints why and exits 1. With --notify, wait returns at once and cmod serve keeps
a one-time subscription that mails the session it runs in, as a note from the waited
session, when the condition is reached, until cmod serve restarts. compact compacts
the conversation once its turn ends, keeping what --keep names.
reload reloads the session's
plugins and skills, and restart runs Claude Code's /restart in it: at once
while no turn runs, or once its running turn ends, and each says which.
Claude Code restarts a session only for a /restart typed at its prompt, so
restart types it in the session's terminal, keeping any draft in the prompt
box to put back once the session is up again, and fails for a session no
terminal runs, as one claude --bg started. restart --plugin-dir <folder> ends
the session and resumes it with each folder loaded, as start --plugin-dir does,
keeping its conversation.
delete deletes a session that ended: its
transcripts, goal, subagents, index rows, and development files.

open prints the Claude Code process that runs the session: its id, status, and
whether cmod opened it. A session that ended resumes first, with its model and
the settings it started with, and cmod then owns the process. release asks cmod
to end the process of a session cmod opened, once it is ready for its next
prompt, no pane shows it, and it holds no unsent text. A prompt sent or typed
before then keeps it. cmod serve also releases a
process it opened by itself once the session has waited idle for the
releaseIdleAfter option of the cmod plugin, 24h unless cmod options set cmod
releaseIdleAfter changes it, never a pinned one, and a resting one after the
releaseRestingAfter option, 5m. update --pinned and --resting take true or false.
A prompt to a released session resumes it.

attach is the program a pane runs for a session's whole life, as tmux attach and
docker attach are. Once a newer cmod is installed, it replaces itself with it in
the same process, so the pane keeps its session. While the session's process runs
in a herdr-core terminal,
it runs hc attach on that terminal, and a session on another device on that
device's machine, which hc machine ls names. Detach with ctrl+\\, and attach then
exits 0 while the process keeps running. A session with no process when attach
starts opens at once and attaches, with no key pressed. Once the process ends
while attach runs, as cmod release ends it, attach draws the session's title, Released or its process status, and
its last reply, and enter opens the session again and attaches to its new
terminal, as does a send or another app's open. q exits 0.

follow prints each message, turn, context, and subagent change of this
computer's sessions named as Claude Code saves them, until stopped. It reads
a session again each time cmod serve tells that its messages changed, and
everything again each time it connects to cmod serve. With --running it
follows every running session of the project too, and each one that starts
later, except the session that runs it.

index indexes every saved conversation on this computer.`


type HookTimes = Readonly<Record<string, { readonly calls: number; readonly ownMs: number; readonly chainMs: number }>>

const parts: readonly string[] = ['messages', 'turns', 'contexts', 'subagents', 'tasks', 'goal', 'usage', 'state', 'mail']

const exportedParts: readonly string[] = ['messages', 'turns', 'contexts', 'subagents', 'tasks', 'goal', 'usage', 'state']

type SessionsServed = {
  export(session: string, to: { readonly path: string; readonly since?: string }): Promise<{ readonly cursor: string }>
  import(from: { readonly paths: readonly string[]; readonly cwd?: string; readonly id?: string; readonly title?: string }, context: object): Promise<{ readonly session: string }>
  read(session: string, part: string, options: Readonly<Record<string, unknown>>): Promise<unknown>
}

const searchedChars = { before: 60, after: 140 }

const charsPerToken = 4

type Values = { readonly [key: string]: string | boolean | readonly string[] | undefined }

const options = {
  'every-project': { type: 'boolean', default: false },
  all: { type: 'boolean', default: false },
  since: { type: 'string' },
  running: { type: 'boolean', default: false },
  project: { type: 'string' },
  session: { type: 'string' },
  task: { type: 'string' },
  subagent: { type: 'string' },
  agent: { type: 'boolean', default: false },
  'agent-type': { type: 'string' },
  nested: { type: 'boolean', default: false },
  turn: { type: 'string' },
  context: { type: 'string' },
  before: { type: 'string' },
  last: { type: 'string' },
  after: { type: 'string' },
  limit: { type: 'string' },
  sessions: { type: 'boolean', default: false },
  'max-tokens': { type: 'string' },
  around: { type: 'string' },
  surrounding: { type: 'string', short: 'C' },
  json: { type: 'boolean', default: false },
  exports: { type: 'string', multiple: true },
  output: { type: 'string' },
  note: { type: 'boolean', default: false },
  'reply-to': { type: 'string' },
  keep: { type: 'string' },
  title: { type: 'string' },
  parent: { type: 'string' },
  id: { type: 'string' },
  attach: { type: 'boolean', default: false },
  fork: { type: 'string' },
  at: { type: 'string' },
  model: { type: 'string' },
  cwd: { type: 'string' },
  device: { type: 'string' },
  metadata: { type: 'string', multiple: true },
  'plugin-dir': { type: 'string', multiple: true },
  'disable-plugins': { type: 'boolean', default: false },
  harness: { type: 'string' },
  effort: { type: 'string' },
  color: { type: 'string' },
  pinned: { type: 'string' },
  resting: { type: 'string' },
  'repository-url': { type: 'string' },
  message: { type: 'string' },
  condition: { type: 'string' },
  held: { type: 'string' },
  notify: { type: 'boolean' },
  timeout: { type: 'string' },
} as const

export async function run(given: string[]): Promise<number> {
  const dash = given.indexOf('--')
  const argv = dash === -1 ? given : given.slice(0, dash)
  const passed = dash === -1 ? undefined : given.slice(dash + 1)
  const { known, fields } = harnessFieldsOf(argv, options, 'cmod sessions start')
  const { values: parsed, positionals } = parseArgs({ args: known, allowPositionals: true, options })
  const [first = ''] = positionals
  const [command = '', ...rest] = first === 'sessions' ? ['list', ...positionals.slice(1)] : parts.includes(first) ? ['read', ...positionals] : positionals
  if (passed !== undefined && command !== 'start') throw new Error(`cmod sessions ${command} takes no arguments after --, which only start passes to the harness's program.`)
  if (command !== 'start' && parsed.subagent !== undefined && parsed.task !== undefined) throw new Error('cmod sessions takes --subagent or --task, not both: --task is the old name of --subagent.')
  const values = command === 'start' || parsed.subagent === undefined ? parsed : { ...parsed, task: parsed.subagent }
  const project = values.project ?? process.cwd()
  const print = (value: unknown, lines: () => string) => process.stdout.write(values.json ? `${JSON.stringify(value)}\n` : lines())
  if (values.exports !== undefined && command !== 'read') throw new Error('cmod sessions takes --exports only with read <part> <session>.')
  if (command === 'follow' && (rest.length > 0 || values['running'] === true)) return withScript('sessions', project, (script) => followHere(script, rest, values, project))
  if (command === 'follow' || command === 'index') return readHere(command, rest, project)
  if (command === 'take' && rest.length === 0) return takeForHook()
  if (command === 'attach') await waitForServe(serveRetryMs, sayWaiting)
  return withScript('sessions', project, (script) => onServe(script, command, rest, values, fields, print, passed))
}

async function takeForHook(): Promise<number> {
  const input: unknown = JSON.parse(await Bun.stdin.text())
  if (!isObject(input) || !SessionId.is(input['session_id'])) throw new Error('cmod sessions take reads the input of a hook on stdin, which names a session_id.')
  const session = input['session_id']
  for (let waitMs = 0; (await waitForServe(serveRetryMs, () => undefined, waitMs)) === undefined; waitMs = callDeadline.ms) {
    try {
      const { text } = await withServe('sessions', (client) => client.request<{ readonly text: string | null }>(sessionActs.take, { session }), () => null)
      if (text === null) return 0
      process.stderr.write(`${text}\n`)
      return 2
    } catch (error) {
      if (!isConnectionGone(error)) throw error
    }
  }
  return 0
}

async function onServe(script: Script, command: string, rest: readonly string[], values: Values, fields: Readonly<Record<string, string>>, print: (value: unknown, lines: () => string) => void, passed: readonly string[] | undefined): Promise<number> {
  const own = command === 'start' ? await starterOfThisCommand(script) : currentSession(process.env)
  const account = commandAccount() ?? (own === undefined ? undefined : sessionAccount(own))
  const actor = account === undefined ? {} : { as: account }
  const act = (session: SessionId, action: string, input: unknown, task?: SubagentId) => script.answer(conversationMethods.act, { session, action, input, ...(task === undefined ? {} : { task }), ...actor })
  const actAs = (caller: string, session: SessionId, action: string, input: unknown) => script.answer(conversationMethods.act, { session, action, input, ...actor }, caller)
  const ask = <Value>(method: string, input: object) => script.answer(method, input) as Promise<Value>
  const flags = (keys: readonly string[]): Readonly<Record<string, unknown>> => Object.fromEntries(keys.flatMap((key) => (values[key] === undefined ? [] : [[key, values[key]]])))
  const resolved = async (given: string): Promise<SessionId> => {
    if (agentIdPattern.test(given)) return (await ask<SessionData>(conversationMethods.session, { session: given })).id
    return startingHere(given, () => ask<SessionData[]>(conversationMethods.sessions, { everyProject: true }), sessionLine)
  }
  const named = async (verb: string) => {
    const session = rest[0] ?? own
    if (session === '') throw new Error(`cmod sessions ${verb} got an empty session id. Leave the id out for the session this command runs in.`)
    if (rest.length > 1 || session === undefined) throw new Error(`cmod sessions ${verb} takes a session id outside Claude Code. cmod sessions list lists them.`)
    return resolved(session)
  }
  const signed = async () => {
    if (own === undefined) return {}
    const sender = await ask<SessionData | undefined>(conversationMethods.session, { session: own })
    return sender === undefined ? {} : { from: { session: own, title: sender.title, ...(sender.agentType === undefined ? {} : { agentType: sender.agentType }) } }
  }
  const givenMetadata = (verb: string) => {
    const metadata = givenMetadataOf(values['metadata'] as readonly string[] | undefined, `cmod sessions ${verb}`)
    return metadata === undefined ? {} : { metadata }
  }
  const metadataFilter = (verb: string) => {
    const metadata = metadataFilterOf(values['metadata'] as readonly string[] | undefined, `cmod sessions ${verb}`)
    return metadata === undefined ? {} : { metadata }
  }
  const task = typeof values['task'] === 'string' ? { task: SubagentId.parse(values['task']) } : {}
  if (command === 'list' && rest.length === 0) {
    const isEveryProject = values['every-project'] === true || values['all'] === true
    const { sessions, skipped } = await ask<{ readonly sessions: SessionData[]; readonly skipped: readonly Skipped[] }>(conversationMethods.sessions, { isReported: true, ...timeoutOf(values['timeout']), ...sinceOf(values['since']), ...(isEveryProject ? { everyProject: true } : {}), ...(values['project'] === undefined ? {} : { project: String(values['project']) }), ...(values['running'] === true ? { running: true } : {}), ...(values['device'] === undefined ? {} : { device: String(values['device']) }), ...metadataFilter('list') })
    print(sessions, () => sessions.map(sessionLine).join(''))
    reportSkipped(skipped, values['timeout'], values['json'] === true)
    return 0
  }
  if (command === 'search' && rest.length === 1) {
    const text = rest[0] as string
    const { words } = searchQuery(text)
    const record: Readonly<Record<string, unknown>> = { ...flags(['task', 'turn']), ...(typeof values['session'] === 'string' ? { session: await resolved(values['session']) } : {}), ...(values['context'] === undefined ? {} : { context: countOf('--context', String(values['context'])) }), ...(values['agent'] === true ? { isAgent: true } : {}) }
    if (record['session'] === undefined && Object.keys(record).length > 0) throw new Error('cmod sessions search takes --task, --turn, --context, and --agent only with --session.')
    const limit = values['limit'] === undefined ? 50 : countOf('--limit', String(values['limit']))
    const { messages: searched, skipped } = await ask<{ readonly messages: SessionMessage[]; readonly skipped: readonly Skipped[] }>(conversationMethods.search, { text, isReported: true, ...timeoutOf(values['timeout']), ...sinceOf(values['since']), ...(values['every-project'] === true || values['all'] === true ? { everyProject: true } : {}), ...(values['running'] === true ? { running: true } : {}), ...metadataFilter('search'), ...(values['before'] === undefined ? {} : { before: cursorOf(String(values['before'])) }), ...record, limit })
    const found = searched
      .filter((message) => !isSearchCall(message))
      .slice(0, limit)
    reportSkipped(skipped, values['timeout'], values['json'] === true)
    const nothing = values['every-project'] === true || values['all'] === true || record['session'] !== undefined ? 'No message matches.\n' : `No message of ${resolve(typeof values['project'] === 'string' ? values['project'] : process.cwd())} matches. --every-project searches all of them.\n`
    const alsoFound = (messages: readonly SessionMessage[]) => {
      const near = [...new Set(messages.flatMap((message) => message.near ?? []))]
      return near.length === 0 ? '' : `Also found: ${near.join(', ')}\n`
    }
    const budget = values['max-tokens'] === undefined ? Number.POSITIVE_INFINITY : countOf('--max-tokens', String(values['max-tokens'])) * charsPerToken
    if (values['sessions'] === true) {
      const bySession = [...new Set(found.map((message) => message.session))].map((session) => {
        const matches = found.filter((message) => message.session === session)
        return { session, matches: matches.length, lastAt: matches.map((message) => message.at).toSorted().at(-1) ?? '' }
      })
      const kept = withinBudget(bySession, budget, (each) => (values['json'] === true ? JSON.stringify(each) : sessionMatchLine(each)))
      print(kept, () => alsoFound(found) + kept.map(sessionMatchLine).join('') || nothing)
      return 0
    }
    const kept = withinBudget(found, budget, (message) => (values['json'] === true ? JSON.stringify(message) : foundLine(message, words)))
    print(kept, () => alsoFound(kept) + kept.map((message) => foundLine(message, words)).join('') || nothing)
    return 0
  }
  if (command === 'export' && rest.length <= 1) {
    const output = values['output']
    if (typeof output !== 'string') throw new Error('cmod sessions export takes --output <file>, where the export is written.')
    const session = await named('export')
    const path = resolve(output)
    const after = typeof values['since'] === 'string' ? { after: { session, path, at: '', cursor: values['since'] } } : {}
    const { cursor } = await withServe('sessions', (client) => client.request<{ readonly cursor: string }>(methodName(sessionsInterface, 'export'), [session, { to: path, ...after, ...(values['all'] === true ? { isAll: true } : {}) }]), (called) => Promise.reject(new RpcError(rpcCodes.methodNotFound, `cmod sessions answers no ${called}.`)))
    print({ session, cursor }, () => `Exported session ${session} to ${path}. Its cursor is ${cursor}.\n`)
    return 0
  }
  if (command === 'import' && rest.length > 0) {
    const { session } = await (script.serve(sessionsInterface) as SessionsServed).import({ paths: rest.map((file) => resolve(file)), ...(typeof values['cwd'] === 'string' ? { cwd: resolve(values['cwd']) } : {}), ...(typeof values['id'] === 'string' ? { id: values['id'] } : {}), ...(typeof values['title'] === 'string' ? { title: values['title'] } : {}) }, actor)
    print({ session }, () => `Imported session ${session}.\n`)
    return 0
  }
  if (command === 'read') {
    const [part, ...ids] = rest
    const session = await (async () => {
      const id = ids[0] ?? own
      if (ids.length > 1 || id === undefined) throw new Error(`cmod sessions read ${part ?? ''} takes a session id outside Claude Code. cmod sessions list lists them.`)
      return resolved(id)
    })()
    const exports = values['exports'] as readonly string[] | undefined
    if (exports !== undefined && !exportedParts.includes(part ?? '')) throw new Error(`cmod sessions read takes --exports only with ${exportedParts.join(', ')}, not ${part ?? 'nothing'}.`)
    const readOf = <Value>(method: string, input: Readonly<Record<string, unknown>>) =>
      exports === undefined ? ask<Value>(method, input) : (script.serve(sessionsInterface) as SessionsServed).read(session, part === 'subagents' ? 'tasks' : (part as string), { ...Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'session' && key !== 'reader')), exports: exports.map((file) => resolve(file)) }) as Promise<Value>
    const lasts = values['last'] === undefined ? {} : { last: countOf('--last', String(values['last'])) }
    const reader = own === undefined ? {} : { reader: own }
    if (part === 'messages') {
      const around = values['around'] === undefined ? {} : { around: String(values['around']), surrounding: values['surrounding'] === undefined ? 3 : countOf('-C', String(values['surrounding'])) }
      const asked = { session, ...task, ...reader, ...flags(['turn', 'after']), ...lasts, ...around }
      const answered = (options: Readonly<Record<string, unknown>>) => readOf<SessionMessage[]>(conversationMethods.messages, options)
      if (exports === undefined && values['last'] === undefined && values['around'] === undefined) {
        await printPages(messagePages(answered, asked), values['json'] === true)
        return 0
      }
      const messages = await answered(asked)
      print(messages, () => messages.map((message) => messageLine(message, false)).join(''))
      return 0
    }
    if (part === 'turns') {
      const turns = await readOf<TurnData[]>(conversationMethods.turns, { session, ...task, ...reader, ...(values['context'] === undefined ? {} : { context: countOf('--context', String(values['context'])) }), ...lasts })
      print(turns, () => turns.map((turn) => `${localTime(turn.openedAt)}  ${turn.closedAt === undefined ? 'open  ' : localTime(turn.closedAt)}  ${firstLine(turn.prompt.text)}\n`).join(''))
      return 0
    }
    if (part === 'contexts') {
      const contexts = await readOf<ContextData[]>(conversationMethods.contexts, { session, ...task })
      print(contexts, () => contexts.map((context) => `${context.number}  ${localTime(context.openedAt, true)}${context.closedAt === undefined ? '' : `  to ${localTime(context.closedAt, true)}`}\n`).join(''))
      return 0
    }
    if (part === 'subagents' || part === 'tasks') {
      const subagents = await readOf<TaskData[]>(conversationMethods.tasks, { session, ...(values['nested'] === true ? { all: true } : task) })
      print(subagents, () => subagents.map(subagentLine).join(''))
      return 0
    }
    if (part === 'goal') {
      const goal = await readOf<{ readonly text: string }>(conversationMethods.goal, { session, ...task })
      print(goal, () => `${goal.text}\n`)
      return 0
    }
    if (part === 'usage') {
      const usage = exports === undefined ? ((await act(session, 'usage', null, task.task)) as Usage) : await readOf<Usage>('usage', { session, ...task })
      print(usage, () => `${usage.model}  ${usage.contextWindow.tokenCount ?? 0} tokens\n`)
      return 0
    }
    if (part === 'state') {
      const state = exports === undefined ? await (script.serve(sessionsInterface) as SessionsServed).read(session, 'state', {}) : await readOf<unknown>('state', { session })
      print(state, () => `${JSON.stringify(state)}\n`)
      return 0
    }
    if (part === 'mail') {
      const mail = await ask<Mail[]>(conversationMethods.mail, { session, ...lasts })
      print(mail, () => mail.map(mailLine).join(''))
      return 0
    }
    if (part === 'surfaces') {
      const surfaces = (await act(session, 'surfaces', null)) as readonly string[]
      print(surfaces, () => surfaces.map((surface) => `${surface}\n`).join(''))
      return 0
    }
    if (part === 'commands') {
      const commands = (await act(session, 'commands', null)) as readonly CommandInfo[]
      print(commands, () => commands.map((command) => `/${command.name}  ${command.description}\n`).join(''))
      return 0
    }
    if (part === 'hooks') {
      const mods = [...new Set((await listRows(await readHarness('cmod sessions', (harness) => harness.plugins()))).map((row) => row.name.split('@')[0] ?? row.name))].filter((name) => name !== 'cmod')
      const hooks = (await act(session, 'hooks', { mods })) as { readonly cmod: HookTimes; readonly mods: Readonly<Record<string, HookTimes>>; readonly unanswered: Readonly<Record<string, string>> }
      if (!isObject(hooks.mods)) throw new Error(`Session ${session} runs a cmod plugin from before 24.2.0, which lists no mods. cmod sessions reload ${session} loads the installed one.`)
      const lines = (name: string, times: HookTimes) => Object.entries(times).map(([event, time]) => ({ name, event, ...time }))
      const rows = [...lines('cmod', hooks.cmod), ...Object.entries(hooks.mods).flatMap(([name, times]) => lines(name, times))].sort((left, right) => right.ownMs + right.chainMs - left.ownMs - left.chainMs)
      for (const [name, message] of Object.entries(hooks.unanswered)) process.stderr.write(`cmod sessions: ${name} gave no hook times: ${message}\n`)
      print(hooks, () => rows.map((row) => `${row.name}  ${row.event}  ${row.calls} calls  ${Math.round(row.ownMs)} ms own  ${Math.round(row.chainMs)} ms after\n`).join(''))
      return 0
    }
    if (part === 'metadata') {
      const { metadata } = await ask<SessionData>(conversationMethods.session, { session })
      print(metadata, () => Object.entries(metadata).map(([name, value]) => `${name}  ${JSON.stringify(value)}\n`).join(''))
      return 0
    }
  }
  if (command === 'send' && rest.length === 2) {
    const [given, text] = rest as [string, string]
    if (text.trim() === '') throw new Error('cmod sessions send takes the text to send.')
    const replyTo = values['reply-to'] === undefined ? {} : { replyTo: countOf('--reply-to', String(values['reply-to'])) }
    const session = await resolved(given)
    const reached = await ask<SessionData | undefined>(conversationMethods.session, { session })
    const from = await signed()
    const type = values['note'] === true ? Note : Prompt
    const receipt = (await act(session, 'send', { type, text, ...from, ...replyTo, ...(typeof values['task'] === 'string' ? { task: values['task'] } : {}) })) as SendReceipt | null
    const arrival = reached === undefined ? undefined : arrivalOf(reached, type, receipt?.isConnected)
    const named = `session ${session.slice(0, 8)}${reached === undefined || reached.title === '' ? '' : ` (${reached.title})`}${reached === undefined ? '' : ` in ${reached.project}`}${reached?.device === undefined ? '' : ` on ${reached.device.name}`}`
    const message = receipt?.id === undefined ? 'the message' : `message ${receipt.id}`
    const receiver = reached === undefined ? {} : { session: { id: reached.id, title: reached.title, project: reached.project, isRunning: reached.isRunning, ...(reached.device === undefined ? {} : { device: reached.device }), ...(reached.process === undefined ? {} : { process: { status: reached.process.status ?? 'starting' } }), ...(reached.waitingFor === undefined ? {} : { waitingFor: reached.waitingFor }) } }
    print({ ...(receipt === null ? {} : { ...(receipt.id === undefined ? {} : { id: receipt.id }), state: receipt.state, ...(receipt.isConnected === undefined ? {} : { isConnected: receipt.isConnected }) }), ...receiver, ...(arrival?.startsTurn === undefined ? {} : { startsTurn: arrival.startsTurn }) }, () => `Sent ${message} to ${named}. ${arrival?.words ?? 'It arrives as soon as the session can take it.'} cmod sessions read mail ${session.slice(0, 8)} shows when it arrives.\n`)
    return 0
  }
  const launches = { ...(passed === undefined ? {} : { args: passed }), ...(values['disable-plugins'] === true ? { disablesInstalledPlugins: true } : {}) }
  if (command === 'start' && values['fork'] !== undefined && (rest.length === 0 || values['attach'] === true)) throw new Error('cmod sessions start --fork takes the prompt the fork starts with, and no --attach. cmod sessions attach <session> shows it once it runs.')
  if (command === 'start' && rest.length === 1 && typeof values['fork'] === 'string') {
    const elsewhere = ['harness', 'cwd'].filter((key) => values[key] !== undefined)
    if (elsewhere.length > 0 && values['device'] === undefined) throw new Error(`cmod sessions start --fork runs the copy in the folder and harness of the session it copies, so it takes --${elsewhere.join(' and --')} only with --device, which starts the fork fresh on that device.`)
    const forkPluginDirs = pluginDirsOf(values)
    if (forkPluginDirs !== undefined && values['device'] !== undefined) throw new Error('cmod sessions start --fork --plugin-dir loads folders of this computer, so it takes no --device.')
    const source = await resolved(values['fork'])
    const fork = { ...fields, ...launches, ...(values['id'] === undefined ? {} : { id: String(values['id']) }), prompt: rest[0] as string, title: titleOf(values, 'start'), isBackground: true, ...flags(['at', 'model', 'effort', 'color', 'device', 'harness']), ...(values['cwd'] === undefined ? {} : { cwd: resolve(String(values['cwd'])) }), ...(values['agent-type'] === undefined ? {} : { agentType: values['agent-type'] }), ...(forkPluginDirs === undefined ? {} : { pluginDirs: forkPluginDirs }), ...givenMetadata('start') }
    const forkedOnDevice = Object.fromEntries(Object.entries(fork).filter(([field]) => field !== 'at'))
    const startForked = (task: Readonly<Record<string, unknown>>) => (script.serve(sessionsInterface) as { start(task: unknown): Promise<TaskData> }).start({ ...actor, ...task, fork: { source, ...(typeof values['at'] === 'string' ? { at: values['at'] } : {}) } })
    const forkHere = async () => {
      const reached = await ask<SessionData | undefined>(conversationMethods.session, { session: source })
      if (reached === undefined) throw new Error(`session ${source} has no conversation on this computer to fork, so run cmod sessions start --fork on the computer that holds it. cmod sessions list names each session's device.`)
      const started = (await startForked({ ...forkedOnDevice, harness: reached.harness, cwd: reached.project, ...(own === undefined ? {} : { parent: own, startedBy: own }) })) as unknown as SessionData
      return { id: started.id, title: started.title, forkedFrom: source, ...(started.model === '' ? {} : { model: started.model }), openedBy: '', openedAt: started.startedAt, isBackground: true }
    }
    const forked = own !== undefined && forkPluginDirs === undefined && Object.keys(launches).length === 0 ? ((await (own === source ? act(source, 'fork', fork) : act(own, 'forkSession', { ...fork, source }))) as TaskData) : values['device'] === undefined ? await forkHere() : await startForked(forkedOnDevice)
    print(forked, () => `${forked.id}  ${forked.title}\n`)
    return 0
  }
  const pluginDirs = pluginDirsOf(values)
  if (command === 'restart' && pluginDirs !== undefined) {
    if (rest.length > 1) throw new Error('cmod sessions restart takes one session.')
    const session = await named('restart')
    const reached = await ask<SessionData | undefined>(conversationMethods.session, { session })
    if (reached === undefined) throw new Error(`cmod sessions restart --plugin-dir loads folders of this computer, and session ${session} has no conversation here, so run it on the computer that holds the session. cmod sessions list names each session's device.`)
    await act(session, 'end', null)
    await (await script.sessions.get(session)).wait({})
    await prepareDevelopment(session, pluginDirs)
    await act(session, 'open', null)
    process.stdout.write(`Session ${session} restarted with ${pluginDirs.join(', ')} loaded.\n`)
    return 0
  }
  if (command === 'start' && (own === undefined || rest.length === 0 || pluginDirs !== undefined || values['task'] !== undefined || values['parent'] !== undefined || Object.keys(launches).length > 0) && rest.length <= 1) {
    if (values['at'] !== undefined) throw new Error('cmod sessions start takes --at only with --fork, which copies the conversation through that message.')
    const title = typeof values['title'] === 'string' ? values['title'].trim() : ''
    const parent = values['parent'] === undefined ? (own === undefined ? {} : { parent: own }) : { parent: await resolved(String(values['parent'])) }
    const task = { ...fields, ...launches, ...(own === undefined ? {} : { startedBy: own }), ...(values['id'] === undefined ? {} : { id: String(values['id']) }), ...(pluginDirs === undefined ? {} : { pluginDirs }), ...(rest[0] === undefined ? {} : { prompt: rest[0] }), ...(title === '' ? {} : { title }), ...(typeof values['task'] === 'string' ? { task: values['task'] } : {}), ...parent, ...(values['agent-type'] === undefined ? {} : { agentType: values['agent-type'] }), ...flags(['model', 'effort', 'device', 'harness', 'color']), ...givenMetadata('start') }
    const started = await (script.serve(sessionsInterface) as { start(task: unknown): Promise<TaskData> }).start({ ...actor, ...task, cwd: resolve(String(values['cwd'] ?? process.cwd())) })
    if (values['attach'] === true) return attach(script.sessions, SessionId.parse(started.id))
    print(started, () => `${started.id}  ${started.title}\n`)
    return 0
  }
  if (command === 'start' && own !== undefined && rest.length === 1) {
    if (values['at'] !== undefined) throw new Error('cmod sessions start takes --at only with --fork, which copies the conversation through that message.')
    if (values['id'] !== undefined) throw new Error('cmod sessions start inside Claude Code starts a task this session owns under an id Claude Code picks, so it takes no --id.')
    if (values['attach'] === true) throw new Error('cmod sessions start --attach runs a pane for the new session, so it runs only outside Claude Code, in the terminal that shows it.')
    const task = { ...fields, prompt: rest[0], title: titleOf(values, 'start'), ...(values['agent-type'] === undefined ? {} : { agentType: values['agent-type'] }), ...flags(['model', 'effort', 'device', 'harness', 'color']), ...givenMetadata('start') }
    const started = (await act(own, 'startBackgroundTask', { ...task, isBackground: true, ...(values['cwd'] === undefined ? {} : { cwd: resolve(String(values['cwd'])) }) })) as TaskData
    print(started, () => `${started.id}  ${started.title}\n`)
    return 0
  }
  if (command === 'current' && rest.length === 0) {
    if (own === undefined) throw new Error('cmod sessions current prints the session that runs it, and this command runs in none. Run it inside a session.')
    if (values['json'] === true) print(await ask<SessionData>(conversationMethods.session, { session: own }), () => '')
    else process.stdout.write(`${own}\n`)
    return 0
  }
  if (command === 'harnesses' && rest.length === 0) {
    const harnesses = await ask<string[]>(conversationMethods.harnesses, {})
    print(harnesses, () => harnesses.map((harness) => `${harness}\n`).join(''))
    return 0
  }
  if (command === 'call-tool' && rest.length === 3) {
    const [given, name, text] = rest as [string, string, string]
    const input = jsonOf(text)
    if (!isObject(input)) throw new Error(`cmod sessions call-tool takes the tool's input as a JSON object, not ${text}.`)
    const result = await act(await resolved(given), 'callTool', { name, input })
    process.stdout.write(`${JSON.stringify(result)}\n`)
    return 0
  }
  if (command === 'visit') {
    const session = await named('visit')
    const at = typeof values['at'] === 'string' ? new Date(values['at']).toISOString() : new Date().toISOString()
    await act(session, 'visit', at)
    process.stdout.write(`Visited session ${session} at ${at}.\n`)
    return 0
  }
  if (command === 'update') {
    const session = await named('update')
    const settings = { ...flags(['title', 'model', 'effort', 'color']), ...(values['agent-type'] === undefined ? {} : { agentType: String(values['agent-type']) }) }
    if (Object.keys(settings).length > 0) updateOf(settings)
    const given = values['metadata'] as readonly string[] | undefined
    if (given !== undefined && given.length > 1) throw new Error('cmod sessions update takes one --metadata <name>=<json>|null, the entry of the mod it names.')
    const [name, text] = given === undefined || given[0] === undefined ? [] : pairOf(given[0], 'cmod sessions update', '--metadata', '<name>=<json>')
    const markOf = (name: 'pinned' | 'resting'): boolean | undefined => {
      const given = values[name]
      if (given === undefined) return undefined
      if (given !== 'true' && given !== 'false') throw new Error(`cmod sessions update --${name} takes true or false.`)
      return given === 'true'
    }
    const marks = { ...(markOf('pinned') === undefined ? {} : { pinned: markOf('pinned') }), ...(markOf('resting') === undefined ? {} : { resting: markOf('resting') }) }
    const repositoryUrl = typeof values['repository-url'] === 'string' ? values['repository-url'] || null : undefined
    if (repositoryUrl !== undefined) updateOf({ repositoryUrl })
    if (values['parent'] !== undefined && values['parent'] !== '') throw new Error("cmod sessions update takes --parent '' only, to clear a session's parent.")
    const parent = values['parent'] === '' ? { parent: null } : {}
    if (Object.keys(settings).length === 0 && name === undefined && Object.keys(marks).length === 0 && repositoryUrl === undefined && values['parent'] === undefined) throw new Error('cmod sessions update needs a change: --title, --model, --effort, --agent-type, --color, --metadata, --pinned, --resting, or --repository-url.')
    const told = Object.keys(settings).length > 0 || Object.keys(marks).length > 0 || repositoryUrl !== undefined || values['parent'] !== undefined ? await act(session, 'update', { ...settings, ...marks, ...parent, ...(repositoryUrl === undefined ? {} : { repositoryUrl }) }) : undefined
    if (name !== undefined && text !== undefined) {
      const value = jsonOf(text)
      withMetadataEntry({}, name, value)
      await actAs(name, session, 'update', { metadata: value })
    }
    const note = isObject(told) && typeof told['note'] === 'string' ? ` ${told['note']}` : ''
    process.stdout.write(`Updated session ${session}.${note}\n`)
    return 0
  }
  if (command === 'answer' && rest.length === 2) {
    const [given, reply] = rest as [string, string]
    if (reply.trim() === '') throw new Error('cmod sessions answer takes a choice by its number, or the words that decline the question.')
    const session = await resolved(given)
    const { question, choices = [] } = (await ask<SessionData>(conversationMethods.session, { session })).waitingFor ?? {}
    if (question === undefined) throw new Error(`Session ${session} shows no question, so cmod pressed no key.`)
    const number = /^\d+$/.test(reply.trim()) ? Number(reply) : undefined
    if (number !== undefined && choices[number - 1] === undefined) throw new Error(`The question of session ${session} has the choices 1 to ${choices.length}, so cmod pressed no key.`)
    const input = number === undefined ? { question, text: reply, ...(await signed()) } : { question, choice: number - 1 }
    await (script.serve(sessionsInterface) as { answer(session: SessionId, input: object, context: object): Promise<null> }).answer(session, input, actor)
    print({ session, question, ...(number === undefined ? { text: reply } : { choice: number, label: choices[number - 1] }) }, () => `Answered session ${session}:\n${question}\n${number === undefined ? `Declined it with: ${reply}` : `Chose ${number}. ${choices[number - 1]}`}\n`)
    return 0
  }
  if (command === 'stop') {
    const session = await named('stop')
    await act(session, 'abort', {})
    process.stdout.write(`Stopped the turn of session ${session}.\n`)
    return 0
  }
  if (command === 'move') {
    const device = values['device']
    if (typeof device !== 'string') throw new Error('cmod sessions move takes --device <name>, the device the session moves to. cmod device lists them.')
    const session = await named('move')
    await act(session, 'move', { to: device })
    print({ session, device }, () => `Moved session ${session} to ${device}.\n`)
    return 0
  }
  if (command === 'end') {
    const session = await named('end')
    const message = typeof values['message'] === 'string' ? values['message'] : undefined
    if (message?.trim() === '') throw new Error('cmod sessions end takes a --message with text.')
    const answer = (await act(session, 'end', message === undefined ? null : { message })) as ({ readonly ends?: 'now' | 'afterTurn'; readonly isMessageShown?: boolean; readonly unreached?: readonly string[] } & Partial<Pick<SessionData, 'isRunning' | 'waitingFor'>> & { readonly status?: ProcessStatus }) | null
    for (const task of answer?.unreached ?? []) process.stderr.write(`cmod sessions end: cmod reached no device that runs task ${task}, so it still runs. cmod sessions end ${task} ends it.\n`)
    if (answer?.isRunning === true) throw new Error(`session ${session} has not ended, because ${answer.waitingFor === undefined ? `it still runs${answer.status === undefined ? '' : `, ${answer.status}`}` : `it waits at ${answer.waitingFor.dialog}`}. cmod terminal screen ${session} shows it.`)
    if (message !== undefined && answer?.isRunning === false) {
      process.stdout.write(answer.isMessageShown === true ? `Ended ${session}. Its terminal shows the message.\n` : `Ended ${session}. Its terminal closed with it, so the message is only in its end.\n`)
      return 0
    }
    process.stdout.write(`Session ${session} ${answer?.isRunning === false ? 'ended' : answer?.ends === 'now' ? 'ends now' : answer?.ends === 'afterTurn' ? 'ends once its turn ends' : 'ends now, or once its turn ends if one runs'}.\n`)
    return 0
  }
  if (command === 'wait') {
    const session = await named('wait')
    const condition = waitConditionOf(values['condition'])
    const heldMs = values['held'] === undefined ? undefined : durationOf('--held', String(values['held']))
    const timeoutMs = values['timeout'] === undefined ? undefined : durationOf('--timeout', String(values['timeout']))
    if (values['notify'] === true) {
      if (own === undefined) throw new Error('wait --notify mails the session it runs in, and this command runs outside Claude Code.')
      const conditions = condition ?? ['ended']
      await (script.serve(sessionsInterface) as { notify(session: string, options: object): Promise<null> }).notify(session, { condition: conditions, session: own })
      print({ session, condition: conditions, notify: own }, () => `cmod serve mails this session when session ${session} reaches ${conditions.join(' or ')}.\n`)
      return 0
    }
    const reached = await (await script.sessions.get(session)).wait({ ...(condition === undefined ? {} : { condition }), ...(heldMs === undefined ? {} : { heldMs }), ...(timeoutMs === undefined ? {} : { timeoutMs }) }).catch((error: unknown) => Promise.reject(new Error(messageOf(error).replace(/^sessions: /, ''))))
    print({ ...reached, goal: undefined }, () => `Session ${session} reached ${reached.isRunning ? (reached.process?.status ?? 'starting') : 'ended'}.\n`)
    return 0
  }
  if (command === 'open') {
    const session = await named('open')
    const opened = (await act(session, 'open', null)) as SessionProcess
    process.stdout.write(`Session ${session} runs as process ${opened.id}, ${opened.status}, ${opened.isOwned ? 'opened by cmod' : 'not opened by cmod, so cmod never releases it'}.\n`)
    return 0
  }
  if (command === 'release') {
    const session = await named('release')
    await act(session, 'release', null)
    process.stdout.write(`Session ${session} releases once it is ready, no pane shows it, and it holds no unsent text. A prompt before then keeps it.\n`)
    return 0
  }
  if (command === 'attach') return attach(script.sessions, await named('attach'))
  if (command === 'compact') {
    const session = await named('compact')
    await act(session, 'compact', values['keep'] === undefined ? {} : { keep: values['keep'] })
    process.stdout.write(`Session ${session} compacts once its turn ends.\n`)
    return 0
  }
  if (command === 'reload' || command === 'restart') {
    const session = await named(command)
    const { runs } = (await act(session, command, null)) as { readonly runs: 'now' | 'afterTurn' | 'atWake' }
    const does = command === 'reload' ? 'reloads its plugins and skills' : 'runs /restart'
    process.stdout.write(runs === 'now' ? `Session ${session} ${does} now.\n` : runs === 'afterTurn' ? `Session ${session} ${does} once its turn ends.\n` : `Session ${session} is asleep and loads the current plugins and skills when it wakes, so ${command === 'reload' ? 'a reload' : '/restart'} runs nothing now.\n`)
    return 0
  }
  if (command === 'delete') {
    const session = await named('delete')
    await act(session, 'delete', null)
    await removeDevelopment(session)
    process.stdout.write(`Deleted session ${session}.\n`)
    return 0
  }
  throw new Error(`cmod sessions takes list, search <text>, read <messages|turns|contexts|subagents|usage|state|mail|metadata|surfaces|commands> [<session>], send <session> <text>, start <prompt>, update [<session>], call-tool <session> <tool> <json>, visit <session>, harnesses, stop, end, wait, compact, reload, restart, or delete <session>, follow <session>, or index.\n\n${help}`)
}

function followServe(sessions: readonly (string | undefined)[], parts: readonly SessionsChange['part'][], told: (change: SessionsChange | undefined) => void): ReturnType<typeof hearServe> {
  return hearServe(
    sessions.map((session) => listeningOf(sessionsInterface, 'on', 'Change', session === undefined ? [] : [session], { part: parts })),
    told,
    (error) => void process.stderr.write(`cmod sessions follow: hears no change from cmod serve: ${messageOf(error)}\n`),
  )
}

async function readHere(command: string, rest: readonly string[], project: string): Promise<number> {
  if (command === 'index' && rest.length === 0) {
    const lock = await takeLock(storePath('history-index.lock'), AbortSignal.abort())
    if (lock === undefined) return 0
    try {
      // The first ask starts cmod serve when none runs, and waits for the adapter an install just started.
      const hasAdapter = await withHarness('sessions', () => Promise.resolve(true)).catch((error: unknown) => (error instanceof NoHarness ? false : Promise.reject(error)))
      if (!hasAdapter) return 0
      await withScript('sessions', project, async (script) => {
        const index = openIndex({ source: harnessSource(async () => (await script.providers(harnessInterface)) as unknown as readonly Harness[], async () => true) })
        try {
          await index.indexSessions()
        } finally {
          await index.close()
        }
        return 0
      })
    } finally {
      await lock[Symbol.asyncDispose]()
    }
    return 0
  }
  throw new Error(`cmod sessions follow takes a session or --running.\n\n${help}`)
}

// A session that started after follow began prints from the first row at or after `since`, with the changes that row made.
type Followed = { cursor: string | null; isCaughtUp: boolean; isInProject: boolean; since: number | undefined; isStarted: boolean; work: Promise<void> }

async function followHere(script: Script, rest: readonly string[], values: Values, project: string): Promise<number> {
  const isEveryRunning = values['running'] === true
  const sessions = await Promise.all(rest.map((each) => startingHere(each)))
  let running: readonly Running[] = []
  const harnesses = async () => (await script.providers(harnessInterface)) as unknown as readonly Harness[]
  const refresh = async () => void (running = runningOf((await Promise.all((await harnesses()).map(runningOn))).flat()))
  await refresh()
  const own = currentSession(process.env)
  const followed = new Map<string, Followed>()
  const pageOf = async (session: SessionId, after: string | null) => {
    for (const harness of await harnesses()) {
      try {
        return await harness.changes(NativeId.parse(session), { after })
      } catch (error) {
        if (!isNotHeld(error)) throw error
      }
    }
    return undefined
  }
  // A session that started after follow began shows only the rows that began with it: each message at or after its start, with the changes that lead up to it.
  const shown = (each: Followed, changes: readonly PlacedChange[]): readonly PlacedChange[] => {
    if (each.since === undefined) return changes
    const kept: PlacedChange[] = []
    let leading: PlacedChange[] = []
    for (const placed of changes) {
      if (placed.change.type !== Message) leading.push(placed)
      else {
        if (Date.parse(placed.change.message.at) >= each.since) kept.push(...leading, placed)
        leading = []
      }
    }
    if (kept.length > 0) each.isStarted = true
    return each.isStarted ? [...kept, ...leading] : kept
  }
  const read = async (session: SessionId, each: Followed) => {
    for (;;) {
      const page = await pageOf(session, each.cursor)
      if (page === undefined) return
      each.cursor = page.cursor
      const cwd = page.session.cwd ?? ''
      each.isInProject = cwd === project || cwd.startsWith(`${project}/`)
      if (each.isCaughtUp) for (const { change } of shown(each, page.changes)) process.stdout.write(values['json'] === true ? `${JSON.stringify({ session, isInProject: each.isInProject, change })}\n` : changeLine(session, change))
      if (page.isLast) break
    }
    each.isCaughtUp = true
  }
  const add = (session: SessionId, isCaughtUp: boolean, since?: number) => {
    if (followed.has(session) || session === own) return
    const each: Followed = { cursor: null, isCaughtUp, isInProject: false, since, isStarted: since === undefined, work: Promise.resolve() }
    followed.set(session, each)
    step(session)
  }
  const step = (session: SessionId | undefined) => {
    for (const [name, each] of followed) {
      if (session !== undefined && session !== name) continue
      each.work = each.work.then(() => read(SessionId.parse(name), each)).then(undefined, (error: unknown) => void process.stderr.write(`cmod sessions follow: ${messageOf(error)}\n`))
    }
  }
  const began = Date.now()
  const atStart = new Set(isEveryRunning ? running.filter((each) => isIn(each, project)).map((each) => each.session) : [])
  for (const session of sessions) add(session, false)
  const look = () => {
    if (isEveryRunning) for (const each of running.filter((one) => isIn(one, project))) add(each.session, !atStart.has(each.session), atStart.has(each.session) ? undefined : Date.parse(each.startedAt) || began)
  }
  look()
  await Promise.all([...followed.values()].map((each) => each.work))
  const serve = followServe(isEveryRunning ? [undefined] : sessions, isEveryRunning ? ['messages', 'running'] : ['messages'], (told) => {
    if (told === undefined || told.part === 'running') void refresh().then(look)
    step(told?.session === undefined ? undefined : SessionId.parse(told.session))
  })
  let stopParentCheck = () => undefined as void
  const stopped = new Promise((resolve) => {
    process.once('SIGINT', resolve)
    process.once('SIGTERM', resolve)
    stopParentCheck = whenParentEnds(() => resolve(undefined))
  })
  process.stderr.write(`Following ${[...sessions, ...(isEveryRunning ? ['every running session of the project'] : [])].join(', ')}. Stop with Ctrl+C.\n`)
  await stopped
  stopParentCheck()
  await serve.close()
  return 0
}

function pluginDirsOf(values: Values): string[] | undefined {
  const given = values['plugin-dir'] as readonly string[] | undefined
  if (given === undefined) return undefined
  return given.map((folder) => {
    const path = resolve(folder)
    if (!existsSync(join(path, '.claude-plugin/plugin.json'))) throw new Error(`--plugin-dir takes a plugin folder, and ${path} holds no .claude-plugin/plugin.json.`)
    return path
  })
}

function titleOf(values: Values, verb: string): string {
  const title = typeof values['title'] === 'string' ? values['title'].trim() : ''
  if (title === '') throw new Error(`cmod sessions ${verb} takes --title <title>, a few words that name the task.`)
  return title
}

function isSearchCall(message: SessionMessage): boolean {
  if (message.type !== ToolCall) return false
  if (message.name.endsWith('search_sessions')) return true
  const command = message.input['command']
  return message.name === 'Bash' && typeof command === 'string' && /\bcmod\s+(sessions|history)\s+search\b/.test(command)
}

function sessionLine(session: SessionData): string {
  const forked = session.forkedFrom === undefined ? '' : `  (forked from ${session.forkedFrom})`
  const doing = session.process === undefined ? (session.activity === 'starting' ? 'starting' : 'running') : session.process.status === 'running' ? 'working' : 'running'
  const state = !session.isRunning ? '' : session.waitingFor !== undefined ? `  waiting for ${session.waitingFor.dialog}` : `  ${doing}`
  const device = session.device === undefined ? '' : `  on ${session.device.name}`
  const roles = (session.roles ?? []).length === 0 ? '' : `  [${(session.roles ?? []).map((role) => role.name).join(', ')}]`
  return `${localTime(session.lastAt, true)}  ${session.id}  ${session.title}${roles}${forked}${state}${device}\n`
}

function arrivalOf(session: SessionData, type: typeof Prompt | typeof Note, isConnected: boolean | undefined): { readonly startsTurn?: boolean; readonly words: string } {
  if (!session.isRunning) return { startsTurn: true, words: 'It ended, so it resumes on the message.' }
  if (isConnected === false) return { startsTurn: false, words: `No cmod plugin in it reaches cmod serve, so the message waits in its mail until one does${type === Note ? '' : ', or until its turn ends while a command runs in its background'}.` }
  if (session.waitingFor !== undefined) return { startsTurn: false, words: `It waits at ${session.waitingFor.dialog}, so the message waits in its mail until that is answered.` }
  const status = session.process?.status
  if (status === 'running') return { startsTurn: false, words: type === Note ? 'It is working, so it reads the note with its next prompt.' : 'It is working, so it reads the message at its next tool call, or once its turn ends.' }
  if (status === 'ready') return type === Note ? { startsTurn: false, words: 'It is idle, so it reads the note with its next prompt.' } : { startsTurn: true, words: 'It is idle, so the message starts a turn now.' }
  return { words: 'It arrives as soon as the session can take it.' }
}

function subagentLine(task: TaskData): string {
  const owner = [task.agentType, task.isBackground === true ? 'background' : undefined, task.forkedFrom === undefined ? undefined : `forked from ${task.forkedFrom}`].filter((part) => part !== undefined).join(', ')
  return `${localTime(task.openedAt)}  ${task.closedAt === undefined ? 'open  ' : localTime(task.closedAt)}  ${task.id}  ${owner}  ${task.title}\n`
}

function localTime(at: string, withDate = false): string {
  const time = new Date(at)
  const pad = (value: number) => String(value).padStart(2, '0')
  const clock = `${pad(time.getHours())}:${pad(time.getMinutes())}`
  return withDate ? `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} ${clock}` : clock
}

function senderWords(from: Sender): string {
  const name = from.name === undefined ? '' : ` ${from.name}`
  return `${from.type}${name}${from.as === Person ? ' as person' : ''}`
}

function mailLine(mail: Mail): string {
  const state = mail.discarded !== undefined ? 'discarded' : (mail.state ?? (mail.deliveredAt !== undefined ? 'taken' : mail.failure !== undefined ? 'failed' : 'queued'))
  const why = mail.failure ?? mail.discarded
  const failure = why === undefined ? '' : `\n  ${why}`
  const sender = mail.sender === undefined ? '' : ` sent by ${mail.sender}`
  const delivered = mail.session === mail.to ? '' : ` delivered to ${mail.session}`
  return `${localTime(mail.sentAt, true)}  ${mail.id}  ${state}  from ${mail.from ?? 'outside a session'}${sender} to ${mail.to}${delivered}  ${mail.type}  ${firstLine(mail.text)}${failure}\n`
}

async function printPages(pages: AsyncIterable<readonly SessionMessage[]>, isJson: boolean): Promise<void> {
  process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') throw error
  })
  const isWritten = (text: string) => new Promise<boolean>((resolve) => process.stdout.write(text, (error) => resolve(error === null || error === undefined)))
  let separator = '['
  for await (const page of pages) {
    if (page.length === 0) continue
    const text = isJson ? `${separator}${page.map((message) => JSON.stringify(message)).join(',')}` : page.map((message) => messageLine(message, false)).join('')
    separator = ','
    if (!(await isWritten(text))) return
  }
  if (isJson) await isWritten(separator === '[' ? '[]\n' : ']\n')
}

function messageLine(message: SessionMessage, withSession: boolean): string {
  const at = withSession ? `${localTime(message.at, true)}  ${message.session}` : localTime(message.at)
  return `${at}  ${message.id}  ${labelOf(message).padEnd(7)}  ${firstLine(lineText(message))}\n`
}

function foundLine(message: SessionMessage, words: readonly string[]): string {
  return `${localTime(message.at, true)}  ${message.session}  ${message.id}  ${labelOf(message).padEnd(7)}  ${snippetOf(searchText(message), [...words, ...(message.near ?? [])])}\n`
}

function sessionMatchLine(found: { readonly session: string; readonly matches: number; readonly lastAt: string }): string {
  return `${localTime(found.lastAt, true)}  ${found.session}  ${found.matches} ${found.matches === 1 ? 'match' : 'matches'}\n`
}

function withinBudget<Item>(items: readonly Item[], budget: number, printed: (item: Item) => string): Item[] {
  let spent = 0
  return items.filter((item) => {
    spent += printed(item).length
    return spent <= budget
  })
}

function snippetOf(text: string, words: readonly string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const lower = flat.toLowerCase()
  const [at, length] = words.map((word) => [lower.indexOf(word.toLowerCase()), word.length] as const).filter(([found]) => found >= 0).toSorted((first, second) => first[0] - second[0])[0] ?? [-1, 0]
  if (at === -1) return firstLine(flat)
  const start = Math.max(0, at - searchedChars.before)
  const end = Math.min(flat.length, at + length + searchedChars.after)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

function labelOf(message: SessionMessage): string {
  if (message.type === Prompt) return senderWords(message.from)
  if (message.type === Note) return `note ${senderWords(message.from)}`
  if (message.type === ToolResult) return message.isError ? '✗' : '→'
  if (message.type === Skill) return `skill ${message.name}`
  if (message.type === Reply || message.type === ToolCall) return 'claude'
  return message.type
}

function lineText(message: SessionMessage): string {
  if (message.type === ToolCall) return `${message.name}  ${JSON.stringify(message.input)}`
  if (message.type === InstructionFile) return message.path
  if (message.type === AttachedFile) return `${message.attachmentType}  ${message.path}`
  if (message.type === Command) return message.name === '' ? message.output : `${message.name} ${message.args}`.trim()
  if (message.type === ToolResult) return typeof message.output === 'string' ? message.output : JSON.stringify(message.output)
  return message.text
}

function changeLine(session: string, change: SessionChange): string {
  if (change.type === Message) return messageLine(change.message, true)
  return `${session}  ${change.type}\n`
}

function firstLine(text: string): string {
  const line = text.split('\n').find((each) => each.trim() !== '')?.trim() ?? ''
  return line.length > 160 ? `${line.slice(0, 159)}…` : line
}

function countOf(flag: string, value: string): number {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1) throw new Error(`${flag} takes a whole number above 0, not ${value}.`)
  return count
}

function cursorOf(value: string): { session: string; id: string } {
  const split = value.indexOf(':')
  const session = value.slice(0, split)
  const id = value.slice(split + 1)
  if (split < 0 || session === '' || id === '') throw new Error(`--before takes <session>:<id>, the last message of the previous page, not ${value}.`)
  return { session, id }
}

const spanUnitMs = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }

function spanOf(value: string): number | undefined {
  const span = /^(\d+)([smhdw])$/.exec(value)
  return span === null ? undefined : spanUnitMs[span[2] as keyof typeof spanUnitMs] * Number(span[1])
}

type Skipped = { readonly device: string; readonly reason: string }

function timeoutOf(value: unknown): { readonly timeoutMs?: number } {
  return value === undefined ? {} : { timeoutMs: durationOf('--timeout', String(value)) }
}

function reportSkipped(skipped: readonly Skipped[], timeout: unknown, isJson: boolean): void {
  if (skipped.length === 0) return
  if (isJson) process.stderr.write(`${JSON.stringify({ skipped })}\n`)
  else for (const { device } of skipped) process.stderr.write(`cmod sessions: ${device} did not answer within ${timeout === undefined ? `${deviceWaitMs / 1000} s` : String(timeout)}, so its sessions are left out.\n`)
}

function durationOf(flag: string, value: string): number {
  const span = spanOf(value)
  if (span === undefined) throw new Error(`${flag} takes 30s, 5m, 6h, 2d, or 1w, not ${value}.`)
  return span
}

const waitConditions: readonly WaitCondition[] = ['starting', 'ready', 'running', 'waiting', 'stopped', 'error', 'ended']

function waitConditionOf(value: unknown): readonly WaitCondition[] | undefined {
  if (value === undefined) return undefined
  const given = String(value).split(',')
  const unknown = given.find((each): boolean => !(waitConditions as readonly string[]).includes(each))
  if (unknown !== undefined) throw new Error(`--condition takes ${waitConditions.join(', ')}, separated by commas, not ${unknown}.`)
  return given as WaitCondition[]
}

export function sinceOf(value: unknown): { readonly since?: string } {
  if (typeof value !== 'string') return {}
  const span = spanOf(value)
  if (span !== undefined) return { since: new Date(Date.now() - span).toISOString() }
  if (Number.isNaN(Date.parse(value))) throw new Error(`--since takes 30m, 6h, 2d, 1w, or a date such as 2026-10-01, not ${value}.`)
  return { since: new Date(value).toISOString() }
}

