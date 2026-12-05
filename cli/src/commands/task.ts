import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { claudeCodeHarness, dataFolder, storeFolder } from '@cmodjs/core/src/records.js'
import { conversationMethods } from '@cmodjs/core/src/runtime/sessions.js'
import type { TaskData } from '@cmodjs/core/src/session/conversation.js'
import { claudeCodeControlsOf, harnessFieldsOf, labelsOf, startTask, stopSession, writeFork } from '../claude.js'
import { writeAtomically } from '../files.js'
import { withScript } from '../script.js'

export const summary = 'Start a task in a new background Claude Code session, or stop one.'

export const help = `Usage: cmod task start <prompt> --title <title> [--clone [--from <session>] [--at <message>]] [--agent <type>] [--model <model>] [--cwd <folder>] [--label <key>=<value>]... [--harness <id>] [--<field> <value>]... [--json]
       cmod task stop <session> [--json]

Start a task in a new background Claude Code session, for a mod's startTask with
isBackground and its fork with isBackground.

The task belongs to the session this command runs in, which Claude Code names
in CLAUDE_CODE_SESSION_ID. The new session starts fresh on the prompt, or with
--clone on a fork of that session's conversation, or with --from of another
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

The new session gets the starting session as its parent and each --label
key=value as a label, through CMOD_TASK in its --settings env, which its cmod
plugin writes into its transcript at its first start. --harness of another
harness than claude-code hands the task to the sessions provider that runs that
harness, through cmod serve, instead of starting Claude Code. Each flag start
does not know goes to the harness as a field, camelCase from kebab-case. Claude
Code takes effort as --effort, compactAt as CLAUDE_CODE_AUTO_COMPACT_WINDOW in
the same --settings env, agentType as --agent, and model as --model, and
refuses any other field.

stop stops the session with claude stop when Claude Code records it as a
background session, and leaves any other session running. It prints whether it
stopped the session, as {"isStopped": true or false} with --json, for the cmod
plugin's end, which ends any other session with /exit.`

const options = {
  title: { type: 'string' },
  clone: { type: 'boolean', default: false },
  from: { type: 'string' },
  at: { type: 'string' },
  agent: { type: 'string' },
  model: { type: 'string' },
  cwd: { type: 'string' },
  label: { type: 'string', multiple: true },
  harness: { type: 'string' },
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
  const harness = values.harness ?? claudeCodeHarness
  const handed = { ...fields, ...(values.agent === undefined ? {} : { agentType: values.agent }), ...(values.model === undefined ? {} : { model: values.model }) }
  const controls = harness === claudeCodeHarness ? claudeCodeControlsOf(handed, 'cmod task start') : undefined
  if (values.clone && (controls?.agentType !== undefined || controls?.model !== undefined)) throw new Error('cmod task start --clone takes no --agent or --model, because a clone runs as the session it copies.')
  if (values.at !== undefined && !values.clone) throw new Error('cmod task start --at takes --clone, because it names the last message of the fork.')
  if (values.from !== undefined && !values.clone) throw new Error('cmod task start --from takes --clone, because it names the session the fork copies.')
  const session = process.env['CLAUDE_CODE_SESSION_ID']
  if (session === undefined || session === '') throw new Error('cmod task start runs inside Claude Code, which names the session the task belongs to in CLAUDE_CODE_SESSION_ID.')
  const cwd = resolve(values.cwd ?? process.cwd())
  const labels = labelsOf(values.label, 'cmod task start')
  const asked = { title, prompt, cwd, ...(labels === undefined ? {} : { labels }) }
  if (controls === undefined && values.clone) throw new Error(`cmod task start --clone runs Claude Code, so it takes no --harness ${harness}.`)
  const from = values.from ?? session
  const fork = values.clone ? { session: await writeFork(from, cwd, values.at), from } : undefined
  const started = controls !== undefined ? await startTask(session, { ...controls, ...asked, ...(fork === undefined ? {} : { fork }) }) : await withScript('task', cwd, async (script) => (await script.answer(conversationMethods.act, { session, action: 'startTask', input: { ...handed, ...asked, harness, isBackground: true } })) as TaskData)
  await writeAtomically(join(dataFolder(storeFolder(process.env), 'cmod'), 'tasks', session, `${started.id}.json`), JSON.stringify(started))
  process.stdout.write(values.json ? `${JSON.stringify(started)}\n` : `${started.id}  ${started.title}\n`)
  return 0
}

async function stop(session: string, isJson: boolean): Promise<number> {
  const isStopped = await stopSession(session)
  process.stdout.write(isJson ? `${JSON.stringify({ isStopped })}\n` : isStopped ? `Stopped session ${session}.\n` : `Session ${session} runs neither in Claude Code's daemon nor in a herdr-core terminal, so cmod task stop left it running.\n`)
  return 0
}
