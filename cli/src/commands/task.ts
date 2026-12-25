import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { sessionAccount } from '@cmodjs/core/src/runtime/account.js'
import { sessionActs, sessionsInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { SessionData, TaskData } from '@cmodjs/core/src/session/conversation.js'
import { givenMetadataOf } from '../metadata.js'
import { harnessFieldsOf } from '../launch.js'
import { startingHere } from '../lookup.js'
import { starterOfThisCommand, withScript, withServe } from '../script.js'
import { SubagentId } from '@cmodjs/core/src/ids.js'

export const summary = 'Start a task in a new background Claude Code session, or stop one.'

export const help = `Usage: cmod task start <prompt> --title <title> [--clone [--from <session>] [--at <message>]] [--agent <type>] [--model <model>] [--cwd <folder>] [--metadata <name>=<json>]... [--harness <id>] [--<field> <value>]... [--json]
       cmod task stop <session> [--json]

Start a subagent in a new background Claude Code session, for the sessions.start
a mod writes with parent.

The subagent belongs to the session this command runs in, which cmod serve finds
as it finds the starter of cmod sessions start. The new session starts fresh on
the prompt, or with --clone on a fork of that session's conversation, or with --from of another
session's, which cmod writes as a new transcript: the whole conversation, or with
--at its first message through the message with that id, and nothing after it.
The copied session is only the fork's source: it gets no mail of the task. --agent and --model pick the agent
definition and model of a fresh session, and --cwd the folder it works in.
When the session this command runs in runs in a herdr-core terminal, the new
session runs in a herdr-core terminal of its own, a sub-agent of that terminal,
as hc run --parent starts one, so Herdr lists it under the session, peeks at
it, keeps it as a tab, and sends it back. It keeps running once its parent
ends. Any other session starts with claude --bg, in Claude Code's own daemon.
Claude Code names the new session with the title. It prints the task, as one
line of JSON with --json, and the cmod plugin of the new session tells the
starting session once it answered.

The new session gets the starting session as its parent and each --metadata
<name>=<json> as its metadata entry <name>, through CMOD_TASK in its --settings
env, which its cmod plugin writes into its transcript at its first start. --harness of another
harness than claude-code hands the task to the sessions provider that runs that
harness, through cmod serve, instead of starting Claude Code. Each flag start
does not know goes to the harness as a field, camelCase from kebab-case. Claude
Code takes effort as --effort, compactAt as CLAUDE_CODE_AUTO_COMPACT_WINDOW in
the same --settings env, agentType as --agent, and model as --model, and
refuses any other field.

stop asks cmod serve to stop the session, which ends it with claude stop when
Claude Code records it as a background session, with herdr-core's terminal.kill
when it runs in a herdr-core terminal, and with SIGTERM to its Claude Code
otherwise, and records the end as end. It prints whether it stopped the session,
as {"isStopped": true or false} with --json, for the cmod plugin's end.`

const options = {
  title: { type: 'string' },
  clone: { type: 'boolean', default: false },
  from: { type: 'string' },
  at: { type: 'string' },
  agent: { type: 'string' },
  model: { type: 'string' },
  cwd: { type: 'string' },
  metadata: { type: 'string', multiple: true },
  harness: { type: 'string' },
  color: { type: 'string' },
  json: { type: 'boolean', default: false },
} as const

export async function run(argv: string[]): Promise<number> {
  const { known, fields } = harnessFieldsOf(argv, options, 'cmod task start')
  const { values, positionals } = parseArgs({ args: known, allowPositionals: true, options })
  const [command, prompt, ...rest] = positionals
  if (command === 'stop' && prompt !== undefined && rest.length === 0) return stop(prompt, values.json)
  if (command !== 'start' || prompt === undefined || prompt.trim() === '' || rest.length > 0) throw new Error(`cmod task takes start <prompt> or stop <session>.\n\n${help}`)
  const title = values.title?.trim() ?? ''
  if (title === '') throw new Error('cmod task start takes --title <title>, the title the task shows.')
  const handed = { ...fields, ...(values.agent === undefined ? {} : { agentType: values.agent }), ...(values.model === undefined ? {} : { model: values.model }) }
  if (values.at !== undefined && !values.clone) throw new Error('cmod task start --at takes --clone, because it names the last message of the fork.')
  if (values.from !== undefined && !values.clone) throw new Error('cmod task start --from takes --clone, because it names the session the fork copies.')
  const cwd = resolve(values.cwd ?? process.cwd())
  const metadata = givenMetadataOf(values.metadata, 'cmod task start')
  const from = values.from === undefined ? undefined : await startingHere(values.from)
  const { opened, fork } = await withScript('task', cwd, async (script) => {
    const session = await starterOfThisCommand(script)
    if (session === undefined) throw new Error('cmod task start runs inside a session, whose task it starts, and cmod serve finds none that started this command.')
    const fork = values.clone ? { source: from ?? session, ...(values.at === undefined ? {} : { at: values.at }) } : undefined
    const asked = { as: sessionAccount(session), ...(values.harness === undefined ? {} : { harness: values.harness }), title, prompt, cwd, ...handed, parent: session, ...(metadata === undefined ? {} : { metadata }), ...(values.color === undefined ? {} : { color: values.color }), ...(fork === undefined ? {} : { fork }) }
    return { opened: await (script.serve(sessionsInterface) as { start(task: unknown): Promise<SessionData> }).start(asked), fork }
  })
  const started: TaskData = { id: SubagentId.parse(opened.id), title: opened.title, ...(values.agent === undefined ? {} : { agentType: values.agent }), ...(values.model === undefined ? {} : { model: values.model }), openedBy: '', openedAt: opened.startedAt, isBackground: true, ...(fork === undefined ? {} : { forkedFrom: fork.source }) }
  process.stdout.write(values.json ? `${JSON.stringify(started)}\n` : `${started.id}  ${started.title}\n`)
  return 0
}

async function stop(given: string, isJson: boolean): Promise<number> {
  const session = await startingHere(given)
  const { isStopped } = await withServe('task', (client) => client.request<{ readonly isStopped: boolean }>(sessionActs.stop, { session, by: 'cmod task stop' }), (called) => Promise.reject(new RpcError(rpcCodes.methodNotFound, `cmod task answers no ${called}.`)))
  process.stdout.write(isJson ? `${JSON.stringify({ isStopped })}\n` : isStopped ? `Stopped session ${session}.\n` : `Session ${session} has no process cmod found, so cmod task stop left it alone.\n`)
  return 0
}
