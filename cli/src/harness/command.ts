import { provide, type SessionWire } from '@cmodjs/core/src/mod.js'
import { connect } from '@cmodjs/core/src/rpc.js'
import { cancellable, harnessInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import type { HarnessCapabilities, HarnessChange, HarnessQuestion, HarnessRunning, LaunchIntent, LaunchSpec } from '@cmodjs/core/src/session/session.js'
import type { Attributes, Request } from '@cmodjs/core/src/telemetry.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { NativeId } from '@cmodjs/core/src/ids.js'
import { whenParentEnds } from '../process.js'
import * as fake from './fake.js'

export const summary = "Run a harness adapter, which provides cmod/Harness for cmod serve."

export const help = `Usage: cmod harness fake
       cmod harness fake run <session>

cmod serve runs the program of each mod whose package.json names a harness with
cmod.harness, from its setup until its removal, and again 1 second after it
exits, as dockerd starts each runtime it was given with --add-runtime. While no
mod names one, it runs the installed program cmod-claude-code. CMOD_HARNESSES,
a comma-separated list, replaces both: it runs fake below, and the installed
program cmod-<name> for every other name. An adapter
connects to cmod serve as the cmod program harness-<name>, provides cmod/Harness
for its harness, and tells a Change for each session whose record or transcript
changed. It exits once cmod serve, its parent, exits.

fake is the harness cmod's own tests script: it keeps each session as
harness-fake/<session>.json in the cmod store, and run <session> writes that
file for its own process and deletes it on SIGTERM. A screen that is JSON
asks that JSON as its question.`

export type Adapter = {
  readonly capabilities: () => HarnessCapabilities
  readonly launch: (intent: LaunchIntent) => Promise<LaunchSpec>
  readonly fork: (source: string, options?: { readonly at?: string }) => Promise<string> | Promise<never>
  readonly end: (session: Pick<SessionWire, 'id'>) => Promise<{ readonly isEnded: boolean }>
  readonly list: () => HarnessRunning[]
  readonly question?: (screen: string) => HarnessQuestion | null
  readonly exportSession: (native: string, to: { readonly path: string; readonly since?: string; readonly isAll?: boolean }, signal?: AbortSignal) => Promise<{ readonly cursor: string }> | { readonly cursor: string }
  readonly importSession: (from: { readonly paths: readonly string[]; readonly cwd?: string; readonly native?: string; readonly title?: string }) => Promise<{ readonly native: string }> | { readonly native: string }
  readonly translate: (record: Attributes) => Request | null
  readonly readExports: (exports: readonly string[], part: string, options?: Readonly<Record<string, unknown>>) => unknown
  readonly follow: (tell: (change: HarnessChange) => void, report: (error: unknown) => void) => { close(): void }
  readonly plugins?: Partial<Pick<HarnessMethods, PluginMethodName>>
}

type HarnessMethods = Parameters<typeof provide<'cmod/Harness'>>[1]

const pluginMethodNames = ['plugins', 'changePlugin', 'configurePlugin', 'link', 'unlink', 'validate', 'test', 'types', 'pluginFiles', 'releaseFiles', 'changeSettings', 'hotkeys', 'bindKeys', 'linkRules', 'configRoot'] as const

type PluginMethodName = (typeof pluginMethodNames)[number]

const adapters: Readonly<Record<string, Adapter>> = {
  [fake.fakeHarness]: {
    capabilities: () => fake.capabilities,
    launch: async (intent) => fake.launch(intent),
    fork: () => fake.fork(),
    end: ({ id }) => fake.end(NativeId.parse(id)),
    list: fake.list,
    question: fake.question,
    exportSession: (native, to, signal) => fake.exportSession(NativeId.parse(native), to, signal),
    importSession: (from) => fake.importSession(from),
    translate: () => null,
    readExports: (exports, part) => fake.readExports(exports, part),
    follow: fake.followFake,
  },
}

export async function run(argv: string[]): Promise<number> {
  const [name, verb, ...rest] = argv
  const adapter = name === undefined ? undefined : adapters[name]
  if (name === undefined || adapter === undefined) throw new Error(`cmod harness runs ${Object.keys(adapters).join(' or ')}, not ${name ?? 'nothing'}.\n\n${help}`)
  if (name === fake.fakeHarness && verb === 'run') {
    const [native] = rest
    if (native === undefined || rest.length > 1) throw new Error(`cmod harness ${name} run takes one session id.\n\n${help}`)
    return fake.runFake(NativeId.parse(native))
  }
  if (verb !== undefined) throw new Error(`cmod harness ${name} takes run or nothing, not ${verb}.\n\n${help}`)
  return provideHarness(name, adapter)
}

export async function provideHarness(name: string, adapter: Adapter): Promise<never> {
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
    end: adapter.end,
    list: adapter.list,
    ...(adapter.question === undefined ? {} : { question: adapter.question }),
    exportSession: cancellable(adapter.exportSession),
    importSession: adapter.importSession,
    translate: adapter.translate,
    readExports: (exports, part, options) => adapter.readExports(exports, part, options ?? {}),
    ...adapter.plugins,
  })
  return new Promise<never>(() => undefined)
}
