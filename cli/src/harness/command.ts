import { provide } from '@cmodjs/core/src/mod.js'
import { claudeCodeHarness } from '@cmodjs/core/src/records.js'
import { connect } from '@cmodjs/core/src/rpc.js'
import { harnessInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { NativeId } from '@cmodjs/core/src/ids.js'
import { whenParentEnds } from '../process.js'
import { capabilities, detach, exportSession, followClaudeCode, fork, importSession, launch, list, snapshot, stop, trustFolder } from './claude-code.js'

export const summary = "Run the claude-code adapter, which provides cmod/Harness for cmod serve."

export const help = `Usage: cmod harness claude-code
       cmod harness claude-code detach -- <claude arguments>

cmod serve starts cmod harness claude-code at its own start and again 1 second
after it exits. It connects to cmod serve as the cmod program harness-claude-code,
provides cmod/Harness for Claude Code, and tells a Change for each session whose
record or transcript changed. It exits once cmod serve, its parent, exits.

detach runs claude --bg with the arguments, and prints the id of the session
Claude Code started as its last line, for a launch with isBackground.`

export async function run(argv: string[]): Promise<number> {
  const [name, verb, ...rest] = argv
  if (name !== claudeCodeHarness) throw new Error(`cmod harness runs ${claudeCodeHarness}, not ${name ?? 'nothing'}.\n\n${help}`)
  if (verb === 'detach') {
    process.stdout.write(`${await detach(rest[0] === '--' ? rest.slice(1) : rest, process.cwd())}\n`)
    return 0
  }
  if (verb !== undefined) throw new Error(`cmod harness ${claudeCodeHarness} takes detach or nothing, not ${verb}.\n\n${help}`)
  const report = (error: unknown) => void process.stderr.write(`cmod harness ${claudeCodeHarness}: ${messageOf(error)}\n`)
  whenParentEnds(() => process.exit(0))
  await connect()
  let provided: ReturnType<typeof provide<'cmod/Harness'>> | undefined
  followClaudeCode((change) => provided?.tell('Change', change), report)
  provided = provide(harnessInterface, {
    capabilities: () => capabilities,
    launch: async (intent) => {
      const spec = launch(intent)
      await trustFolder(spec.cwd)
      return { ...spec, args: [...spec.args], env: { ...spec.env } }
    },
    fork: (source, options) => fork(NativeId.parse(source), options ?? {}),
    stop: (native) => stop(NativeId.parse(native)),
    list,
    exportSession: (native, to) => exportSession(NativeId.parse(native), to),
    importSession: (from) => importSession(from),
    snapshot: (of) => snapshot('native' in of ? { native: NativeId.parse(of.native) } : of) as never,
  })
  await new Promise(() => undefined)
  return 0
}
