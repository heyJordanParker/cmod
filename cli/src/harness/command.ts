import { provide } from '@cmodjs/core/src/mod.js'
import { claudeCodeHarness, type JsonValue } from '@cmodjs/core/src/records.js'
import { connect } from '@cmodjs/core/src/rpc.js'
import { cancellable, harnessInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import type { HarnessCapabilities, HarnessChange, HarnessRunning, LaunchIntent, LaunchSpec } from '@cmodjs/core/src/session/session.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { NativeId } from '@cmodjs/core/src/ids.js'
import { whenParentEnds } from '../process.js'
import { agentType, capabilities, detach, exportSession, followClaudeCode, fork, importIndexed, launch, list, openFromLastCompaction, readExports, stop, trustFolder } from './claude-code.js'
import * as fake from './fake.js'

export const summary = "Run a harness adapter, which provides cmod/Harness for cmod serve."

export const help = `Usage: cmod harness claude-code
       cmod harness claude-code detach -- <claude arguments>
       cmod harness fake
       cmod harness fake run <session>

cmod serve starts one adapter for each name in CMOD_HARNESSES, a comma-separated
list that is claude-code by default, at its own start and again 1 second after
it exits, as dockerd starts each runtime it was given with --add-runtime. An
adapter connects to cmod serve as the cmod program harness-<name>, provides
cmod/Harness for its harness, and tells a Change for each session whose record
or transcript changed. It exits once cmod serve, its parent, exits.

claude-code runs Claude Code. detach runs claude --bg with the arguments, and
prints the id of the session Claude Code started as its last line, for a launch
with isBackground.

fake is the harness cmod's own tests script: it keeps each session as
harness-fake/<session>.json in the cmod store, and run <session> writes that
file for its own process and deletes it on SIGTERM.`

type Adapter = {
  readonly capabilities: () => HarnessCapabilities
  readonly launch: (intent: LaunchIntent) => Promise<LaunchSpec>
  readonly fork: (source: string, options?: { readonly at?: string }) => Promise<string> | Promise<never>
  readonly stop: (native: string) => Promise<{ readonly isStopped: boolean }>
  readonly list: () => HarnessRunning[]
  readonly exportSession: (native: string, to: { readonly path: string; readonly since?: string }, signal?: AbortSignal) => Promise<{ readonly cursor: string }> | { readonly cursor: string }
  readonly importSession: (from: { readonly paths: readonly string[]; readonly cwd?: string; readonly native?: string; readonly title?: string }) => Promise<{ readonly native: string }> | { readonly native: string }
  readonly readExports: (exports: readonly string[], part: string, options?: Readonly<Record<string, unknown>>) => unknown
  readonly follow: (tell: (change: HarnessChange) => void, report: (error: unknown) => void) => { close(): void }
  readonly agentType: (name: string, cwd: string) => Promise<Readonly<Record<string, JsonValue>> | null>
}

const adapters: Readonly<Record<string, Adapter>> = {
  [claudeCodeHarness]: {
    capabilities: () => capabilities,
    launch: async (intent) => {
      const spec = launch(intent)
      await trustFolder(spec.cwd)
      if (intent.kind === 'resume') await openFromLastCompaction(NativeId.parse(intent.native), intent.cwd)
      return spec
    },
    fork: (source, options) => fork(NativeId.parse(source), options ?? {}),
    stop: (native) => stop(NativeId.parse(native)),
    list,
    exportSession: (native, to, signal) => exportSession(NativeId.parse(native), to, undefined, signal),
    importSession: importIndexed,
    readExports: (exports, part, options) => readExports(exports, part, options ?? {}),
    follow: followClaudeCode,
    agentType,
  },
  [fake.fakeHarness]: {
    capabilities: () => fake.capabilities,
    launch: async (intent) => fake.launch(intent),
    fork: () => fake.fork(),
    stop: (native) => fake.stop(NativeId.parse(native)),
    list: fake.list,
    exportSession: (native, to, signal) => fake.exportSession(NativeId.parse(native), to, signal),
    importSession: (from) => fake.importSession(from),
    readExports: (exports, part) => fake.readExports(exports, part),
    follow: fake.followFake,
    agentType: async () => null,
  },
}

export async function run(argv: string[]): Promise<number> {
  const [name, verb, ...rest] = argv
  const adapter = name === undefined ? undefined : adapters[name]
  if (name === undefined || adapter === undefined) throw new Error(`cmod harness runs ${Object.keys(adapters).join(' or ')}, not ${name ?? 'nothing'}.\n\n${help}`)
  if (name === claudeCodeHarness && verb === 'detach') {
    process.stdout.write(`${await detach(rest[0] === '--' ? rest.slice(1) : rest, process.cwd())}\n`)
    return 0
  }
  if (name === fake.fakeHarness && verb === 'run') {
    const [native] = rest
    if (native === undefined || rest.length > 1) throw new Error(`cmod harness ${name} run takes one session id.\n\n${help}`)
    return fake.runFake(NativeId.parse(native))
  }
  if (verb !== undefined) throw new Error(`cmod harness ${name} takes ${name === claudeCodeHarness ? 'detach' : 'run'} or nothing, not ${verb}.\n\n${help}`)
  const report = (error: unknown) => void process.stderr.write(`cmod harness ${name}: ${messageOf(error)}\n`)
  whenParentEnds(() => process.exit(0))
  await connect()
  let provided: ReturnType<typeof provide<'cmod/Harness'>> | undefined
  adapter.follow((change) => provided?.tell('Change', change), report)
  provided = provide(harnessInterface, {
    capabilities: adapter.capabilities,
    launch: async (intent) => {
      const spec = await adapter.launch(intent)
      return { ...spec, args: [...spec.args], env: { ...spec.env } }
    },
    fork: (source, options) => adapter.fork(source, options),
    stop: adapter.stop,
    list: adapter.list,
    exportSession: cancellable(adapter.exportSession),
    importSession: adapter.importSession,
    readExports: (exports, part, options) => adapter.readExports(exports, part, options ?? {}),
    agentType: async (name, cwd) => {
      const found = await adapter.agentType(name, cwd)
      return found === null ? null : { ...found }
    },
  })
  await new Promise(() => undefined)
  return 0
}
