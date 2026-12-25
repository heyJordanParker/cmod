import { DeviceId } from '../../ids.js'
import type { Timer } from '../../harness.js'
import type { AgentInfo } from '../../ui/types.js'
import { isObject } from '../../records.js'
import type { ModSession } from '../../harness.js'
import { cmodPluginName } from '../../runtime/dependencies.js'
import type { Device } from '../../session/context/turn/device.js'
import { interfaceMethods } from '../../runtime/interfaces.js'
import { conversationMethods } from '../../runtime/sessions.js'
import { partMethods, type PartRequest } from '../../runtime/ui.js'
import { untagged } from '../../session/context/turn/message/note.js'
import { elements } from './fake-elements.js'
import { ranged, fakeFiles } from '../../testing/fake-files.js'
import type { FileSystem } from '../../runtime/files.js'
import { fakeHome, fakeServe, programSockets, type FakeServe, type ServeClock } from '../../testing/fake-serve.js'
import { harnessSessionInterface, type HarnessAct, type Implementation, type SessionComputer } from '../../runtime/interfaces.js'
import { abortedWith, ownDispatch } from '../../testing/dispatch.js'

export type TestCall = {
  readonly call: string
  readonly args: readonly unknown[]
}

export type Fakes = {
  process: { run?: ModSession['process']['run']; spawn?: ModSession['process']['spawn']; hookEnv?: ModSession['process']['hookEnv'] }
  fs: { read?: (path: string) => Promise<string>; write?: ModSession['fs']['write']; rename?: ModSession['fs']['rename']; list?: ModSession['fs']['list']; exists?: ModSession['fs']['exists']; stat?: ModSession['fs']['stat'] }
  http: { fetch?: ModSession['http']['fetch']; stream?: ModSession['http']['stream'] }
  settings: { read?: ModSession['settings']['read'] }
  config: { list?: ModSession['config']['list'] }
  command: { list?: ModSession['command']['list']; run?: ModSession['command']['run'] }
  ui: { ask?: ModSession['ui']['ask']; open?: ModSession['ui']['open']; openPart?: (request: Extract<PartRequest, { readonly open: string }>) => Promise<{ readonly isHeld: boolean }>; scroll?: ModSession['ui']['scroll']; copy?: ModSession['ui']['copy']; focus?: ModSession['ui']['focus'] }
  session: { messages?: ModSession['session']['messages']; append?: ModSession['session']['append']; send?: ModSession['session']['send']; surfaces?: ModSession['session']['surfaces']; isInteractive?: ModSession['session']['isInteractive']; usage?: ModSession['session']['usage']; info?: ModSession['session']['info'] }
  prompt: { submit?: ModSession['prompt']['submit']; read?: ModSession['prompt']['read']; fill?: ModSession['prompt']['fill'] }
  model: { complete?: ModSession['model']['complete'] }
  agent: { list?: ModSession['agent']['list']; spawn?: ModSession['agent']['spawn'] }
  clock: { now?: ModSession['clock']['now']; after?: ModSession['clock']['after']; every?: ModSession['clock']['every'] }
  cmod: { call?: ModSession['cmod']['call'] }
  tool: { list?: ModSession['tool']['list']; call?: ModSession['tool']['call'] }
  device: { read?: ModSession['device']['read'] }
  serve: Partial<SessionComputer>
  harness: Partial<Record<HarnessAct, (...args: readonly unknown[]) => Promise<unknown>>>
}

export const testDevice: Device = { id: DeviceId.parse('5f0e8c2a9b7d4e31a6c4d2b0e8f71a93'), name: 'test-computer', os: 'linux', arch: 'x64' }

export function fakeAgent(agent: Pick<AgentInfo, 'id' | 'type' | 'description' | 'status'> & Partial<AgentInfo>): AgentInfo {
  return { kind: 'local_agent', taskStatus: 'running', label: agent.description, startTime: 0, cwd: '/work', tokenCount: 0, tokenSamples: [], hasRow: true, ...agent }
}

export type ShownSchedule = { readonly id: string; readonly cron: string; readonly prompt: string }

export type Shown = {
  readonly notes: string[]
  readonly prompts: string[]
  readonly logs: string[]
  readonly debug: string[]
  readonly openPanes: Set<string>
  readonly commands: string[]
  readonly tools: string[]
  readonly schedules: ShownSchedule[]
}

export type FakeClaude = {
  readonly claude: ModSession
  readonly calls: TestCall[]
  readonly fakes: Fakes
  readonly shown: Shown
  readonly store: Map<string, unknown>
  readonly serve: FakeServe
  settle(): Promise<void>
  headlessTurnEnds(): Promise<void>
  placePane(id: string): void
  isInOwnToolCall(): boolean
}

declare const process: { getBuiltinModule(name: 'node:util'): { readonly types: { isProxy(value: unknown): boolean } } }

const { types } = process.getBuiltinModule('node:util')

export function calledAnswer(caller: string, answer: { readonly value?: unknown; readonly deny?: string | undefined }): unknown {
  if (isObject(answer) && typeof answer['deny'] === 'string') throw new Error(`${caller}: $.cmod.call: ${answer['deny']}`)
  return isObject(answer) ? answer['value'] : undefined
}

export function uncloneableIn(value: unknown, path: string): string | undefined {
  if (types.isProxy(value) || typeof value === 'function' || typeof value === 'symbol') return path
  if (Array.isArray(value)) return value.map((item, index) => uncloneableIn(item, `${path}[${index}]`)).find((found) => found !== undefined)
  if (!isObject(value) || Object.getPrototypeOf(value) !== Object.prototype) return undefined
  return Object.entries(value).map(([field, item]) => uncloneableIn(item, `${path}.${field}`)).find((found) => found !== undefined)
}

export const harnessMod = 'cmod-claude-code'

function fakeHarness({ claude, calls, fakes }: Pick<FakeClaude, 'claude' | 'calls' | 'fakes'>) {
  return async (act: HarnessAct, args: readonly unknown[]): Promise<unknown> => {
    calls.push({ call: `harness.${act}`, args })
    const faked = fakes.harness[act]
    if (faked !== undefined) return (await faked(...args)) ?? null
    if (act === 'abort') return null
    if (act === 'compact') {
      const { keep } = (args[0] ?? {}) as { readonly keep?: string }
      await claude.command.run({ command: 'compact', ...(keep === undefined ? {} : { args: keep }) })
      return null
    }
    if (act === 'reload') {
      for (const command of ['reload-skills', 'reload-plugins']) await claude.command.run({ command })
      return null
    }
    const [{ name }, input] = args as [{ readonly name: string }, Readonly<Record<string, unknown>>]
    const answered = await claude.agent.call({ tool: name, input })
    if (answered.deny !== undefined || answered.isError === true) throw new Error(String(answered.deny ?? answered.result ?? answered.text))
    return answered.result ?? answered.text
  }
}

export function fakeClaude(plugin: { readonly name: string; readonly root: string }, served: { readonly board?: Implementation; readonly mods?: Implementation; readonly clock?: ServeClock } = {}): FakeClaude {
  const calls: TestCall[] = []
  const fakes: Fakes = { process: {}, fs: {}, http: {}, settings: {}, config: {}, command: {}, ui: {}, session: {}, prompt: {}, model: {}, agent: {}, clock: {}, cmod: {}, tool: {}, device: {}, serve: {}, harness: {} }
  const emptyDisk = fakeFiles({})
  const shown: Shown = { notes: [], prompts: [], logs: [], debug: [], openPanes: new Set(), commands: [], tools: [], schedules: [] }
  const unplacedPanes = new Set<string>()
  let focusedPane: string | undefined
  const store = new Map<string, unknown>()
  const disk: FileSystem = {
    read: (path) => (fakes.fs.read ?? emptyDisk.read)(path),
    write: (path, text) => (fakes.fs.write ?? emptyDisk.write)(path, text),
    list: (path) => (fakes.fs.list ?? emptyDisk.list)(path),
    stat: (path, options) => (fakes.fs.stat ?? emptyDisk.stat)(path, options),
  }
  const serve = fakeServe(() => fakes.serve, {
    ...served,
    files: disk,
    filesEvery: (ms, run) => (fakes.clock.every ?? idleInterval)(ms, run),
    device: async () => {
      const { id, name } = await (fakes.device.read ?? (async () => testDevice))()
      return { id, name }
    },
  })

  const faked = <Args extends readonly unknown[], Result>(call: string, answer: () => ((...args: Args) => Result) | undefined) => {
    return (...args: Args): Result => {
      calls.push({ call, args })
      const fake = answer()
      if (fake === undefined) {
        throw new Error(`${call}(${args.map((arg) => JSON.stringify(arg)).join(', ')}) has no fake answer. Set fakes.${call} on the tested mod.`)
      }
      return fake(...args)
    }
  }
  const rejected = <Args extends readonly unknown[], Result>(call: string, answer: () => ((...args: Args) => Promise<Result>) | undefined) => {
    const run = faked(call, answer)
    return async (...args: Args): Promise<Result> => await run(...args)
  }

  const callMod = rejected('cmod.call', () => fakes.cmod.call ?? cmodTakesParts)
  const cmodCall: ModSession['cmod']['call'] = async (input) => {
    const { interface: named, method, args } = (isObject(input.input) ? input.input : {}) as { readonly interface?: string; readonly method?: HarnessAct; readonly args?: readonly unknown[] }
    if (input.to !== harnessMod || !input.method.startsWith('cmod:')) return callMod(input)
    if (named !== harnessSessionInterface || method === undefined) return null
    return fakeHarness({ claude, calls, fakes })(method, args ?? [])
  }
  const toolCall = rejected('tool.call', () => fakes.tool.call ?? scheduleTools) as ModSession['tool']['call']
  let ownToolCalls = 0
  const fetchFake = rejected('http.fetch', () => fakes.http.fetch)
  const spawnFake = faked('process.spawn', () => fakes.process.spawn)
  const openFetches = new Set<Promise<unknown>>()

  const httpAnswer: ModSession['http']['fetch'] = async (url, init) => {
    if (fakes.http.fetch === undefined && (init?.socketPath?.endsWith('/serve.sock') === true || init?.socketPath?.startsWith(programSockets) === true)) {
      const answer = await serve.fetch(url, init)
      const bytes = new TextEncoder().encode(answer.text).length
      if (bytes > fetchBodyLimit) throw new Error(`$.http.fetch: ${url} refused: body of ${bytes} bytes is over the ${fetchBodyLimit}-byte limit`)
      return answer
    }
    return fetchFake(url, init)
  }

  const clonedAsClaudeCodeDoes = <Args,>(args: Args): Args => {
    try {
      return structuredClone(args)
    } catch (error) {
      throw new Error(`interface.call: arguments are not plain data: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const cmodTakesParts: ModSession['cmod']['call'] = async (input) => {
    if (input.to === cmodPluginName && (input.method === partMethods.changed || input.method === conversationMethods.currentSession || input.method === interfaceMethods.started)) return null
    throw new Error(`cmod.call(${JSON.stringify(input)}) has no fake answer. Set fakes.cmod.call on the tested mod.`)
  }

  const appendNote: ModSession['session']['append'] = async ({ message }) => {
    shown.notes.push(untagged(message.content.map((block) => (typeof block['text'] === 'string' ? block['text'] : '')).join('')))
    return { message, uuid: `note-${shown.notes.length}` }
  }
  let box = { text: '', cursor: 0 }
  const readBox: ModSession['prompt']['read'] = async () => ({ ...box })
  const fillBox: ModSession['prompt']['fill'] = async ({ text, mode = 'replace' }) => {
    const filled = mode === 'append' ? box.text + text : mode === 'insert' ? box.text.slice(0, box.cursor) + text + box.text.slice(box.cursor) : text
    box = { text: filled, cursor: mode === 'insert' ? box.cursor + text.length : filled.length }
    return { isFilled: true }
  }
  const submitPrompt: ModSession['prompt']['submit'] = async ({ text }) => {
    shown.prompts.push(text)
    return { text, origin: { kind: 'plugin', name: plugin.name } } as unknown as Awaited<ReturnType<ModSession['prompt']['submit']>>
  }
  let scheduled = 0
  const scheduleTools = async (input: Record<string, unknown>): Promise<unknown> => {
    if (input['tool'] === 'CronCreate') {
      const created = { id: `cron-${(scheduled += 1)}`, cron: String(input['cron']), prompt: String(input['prompt']) }
      shown.schedules.push(created)
      return { result: { id: created.id, humanSchedule: created.cron, recurring: input['recurring'] !== false } }
    }
    if (input['tool'] === 'CronDelete') {
      const at = shown.schedules.findIndex((created) => created.id === input['id'])
      if (at === -1) return { result: { id: input['id'] }, text: `No job ${String(input['id'])}`, isError: true }
      shown.schedules.splice(at, 1)
      return { result: { id: input['id'] }, text: `Cancelled job ${String(input['id'])}.` }
    }
    if (input['tool'] === 'CronList') return { result: { jobs: shown.schedules.map(({ id, cron, prompt }) => ({ id, cron, humanSchedule: cron, prompt })) } }
    throw new Error(`tool.call(${JSON.stringify(input)}) has no fake answer. Set fakes.tool.call on the tested mod.`)
  }

  const claude: ModSession = {
    plugin,
    ui: {
      log: (text, options) => {
        const lines = options?.to === 'debug' ? shown.debug : shown.logs
        lines.push(text)
      },
      warn: (_id, text) => void shown.debug.push(text),
      notice: () => undefined,
      toast: (...args) => void calls.push({ call: 'ui.toast', args }),
      invalidate: (event, loop) => void calls.push({ call: 'ui.invalidate', args: loop === undefined ? [event] : [event, loop] }),
      ask: rejected('ui.ask', () => fakes.ui.ask),
      open: async (pane) => {
        calls.push({ call: 'ui.open', args: [pane] })
        const answer = fakes.ui.open === undefined ? { isPlaced: true as const } : await fakes.ui.open(pane)
        if (answer.isPlaced) {
          shown.openPanes.delete(pane.id)
          shown.openPanes.add(pane.id)
          unplacedPanes.delete(pane.id)
          if (pane.focus === true) focusedPane = pane.id
        } else if (!shown.openPanes.has(pane.id)) {
          unplacedPanes.add(pane.id)
        }
        return answer
      },
      close: async (pane) => {
        calls.push({ call: 'ui.close', args: [pane] })
        shown.openPanes.delete(pane.id)
        unplacedPanes.delete(pane.id)
        if (focusedPane === pane.id) focusedPane = undefined
      },
      panes: async () => [
        ...[...shown.openPanes].map((id) => ({ id, title: id, isShown: id === [...shown.openPanes].at(-1), isFocused: id === focusedPane, isPlaced: true })),
        ...[...unplacedPanes].map((id) => ({ id, title: id, isShown: false, isFocused: false, isPlaced: false })),
      ],
      scroll: rejected('ui.scroll', () => fakes.ui.scroll ?? (async () => ({}))),
      copy: rejected('ui.copy', () => fakes.ui.copy ?? (async () => ({ isCopied: true as const }))),
      focus: rejected('ui.focus', () => fakes.ui.focus ?? (async () => ({}))),
      resolve: () => elements,
    },
    process: {
      run: rejected('process.run', () => fakes.process.run),
      spawn: (request) => (isServeHolder(request.argv) ? servedHolder(request.argv[0] ?? '') : spawnFake(request)),
      hookEnv: rejected('process.hookEnv', () => fakes.process.hookEnv ?? (async () => ({}))),
    },
    fs: {
      read: rejected('fs.read', () => ranged(fakes.fs.read ?? emptyDisk.read)) as ModSession['fs']['read'],
      write: rejected('fs.write', () => fakes.fs.write ?? emptyDisk.write),
      rename: rejected('fs.rename', () => fakes.fs.rename ?? emptyDisk.rename),
      list: rejected('fs.list', () => fakes.fs.list ?? emptyDisk.list),
      exists: rejected('fs.exists', () => fakes.fs.exists ?? emptyDisk.exists),
      stat: rejected('fs.stat', () => fakes.fs.stat ?? emptyDisk.stat),
    },
    http: {
      fetch: (url, init) => {
        const answer = abortedWith(
          () => httpAnswer(url, init),
          (event) => ({ status: 0, text: `HooksError: ${event}: superseded` }) as Awaited<ReturnType<ModSession['http']['fetch']>>,
        )
        openFetches.add(answer)
        const closed = () => void openFetches.delete(answer)
        answer.then(closed, closed)
        return answer
      },
      stream: async function* (url, init, options) {
        if (fakes.http.stream !== undefined) return yield* fakes.http.stream(url, init, options)
        const cancelled = new Promise<never>((_, reject) => options?.signal?.addEventListener('abort', () => reject(new Error(`$.http.stream(${url}): This operation was aborted`)), { once: true }))
        const answer = await Promise.race([httpAnswer(url, init), cancelled])
        if (answer.text !== '') yield { text: answer.text }
        return { ...answer, text: '' }
      },
    },
    settings: { read: rejected('settings.read', () => fakes.settings.read ?? (async () => ({}))) },
    config: {
      list: rejected('config.list', () => fakes.config.list ?? (async () => [])),
    },
    agent: {
      list: rejected('agent.list', () => fakes.agent.list),
      spawn: rejected('agent.spawn', () => fakes.agent.spawn),
      call: (args) => (calls.push({ call: 'agent.call', args: [args] }), toolCall({ ...args.input, tool: args.tool })),
    },
    store: {
      get: async (key) => (calls.push({ call: 'store.get', args: [key] }), store.get(key)),
      set: async (key, value) => {
        store.set(key, JSON.parse(JSON.stringify(value)))
      },
      delete: async (key) => {
        store.delete(key)
      },
      keys: async () => [...store.keys()],
    },
    clock: {
      now: () => (fakes.clock.now === undefined ? Promise.resolve(Date.now()) : fakes.clock.now()),
      after: faked('clock.after', () => fakes.clock.after ?? realTimer),
      every: faked('clock.every', () => fakes.clock.every ?? idleInterval),
    },
    session: {
      id: async () => 'test-session',
      root: async () => plugin.root,
      cwd: async () => plugin.root,
      model: async () => 'test-model',
      usage: (args) => fakes.session.usage?.(args) ??Promise.resolve({ startedAt: Date.parse('2026-01-01T00:00:00.000Z'), context: { window: 200000 }, rateLimits: [], cost: { usd: 0 } }),
      surfaces: () => fakes.session.surfaces?.() ?? Promise.resolve(['terminal']),
      isInteractive: () => fakes.session.isInteractive?.() ?? Promise.resolve(true),
      version: async () => '2.1.317',
      info: () => fakes.session.info?.() ?? Promise.resolve({ transcriptPath: '/test/transcripts/test-session.jsonl' }),
      messages: rejected('session.messages', () => fakes.session.messages as ((args?: unknown) => Promise<unknown>) | undefined) as ModSession['session']['messages'],
      append: rejected('session.append', () => fakes.session.append ?? appendNote),
      send: rejected('session.send', () => fakes.session.send ?? (async () => ({ isDelivered: true as const }))),
    },
    prompt: { submit: rejected('prompt.submit', () => fakes.prompt.submit ?? submitPrompt), read: rejected('prompt.read', () => fakes.prompt.read ?? readBox), fill: rejected('prompt.fill', () => fakes.prompt.fill ?? fillBox) },
    turn: { abort: rejected('turn.abort', () => async () => undefined) },
    model: { complete: rejected('model.complete', () => fakes.model.complete) },
    command: {
      register: async (command) => {
        shown.commands.push(command.name)
        return { command: command.name }
      },
      list: rejected('command.list', () => fakes.command.list ?? (async () => shown.commands.map((name) => ({ name, description: '', source: 'plugin' as const, plugin: plugin.name })))),
      run: rejected('command.run', () => fakes.command.run ?? (async () => ({}))),
    },
    tool: {
      register: async (tool) => {
        calls.push({ call: 'tool.register', args: [tool] })
        shown.tools.push(tool.name)
        return { tool: `mcp__${plugin.name}__${tool.name}` }
      },
      list: rejected('tool.list', () => fakes.tool.list ?? (async () => shown.tools.map((name) => ({ name: `mcp__${plugin.name}__${name}`, description: '', mcp: true })))),
      call: (async (args: never) => {
        ownToolCalls += 1
        try {
          return await toolCall(args)
        } finally {
          ownToolCalls -= 1
        }
      }),
    },
    env: {
      home: async () => fakeHome,
      dataHome: async () => undefined,
      cacheHome: async () => undefined,
      configHome: async () => undefined,
      browser: async () => undefined,
      sshConnection: async () => undefined,
      display: async () => undefined,
      waylandDisplay: async () => undefined,
      terminal: async () => ({}),
    },
    device: { read: rejected('device.read', () => fakes.device.read ?? (async () => testDevice)) },
    cmod: { call: async (args) => cmodCall(clonedAsClaudeCodeDoes(args)) },
  }

  const settle = async () => {
    let seen: number
    do {
      seen = calls.length + serve.requests
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    } while (calls.length + serve.requests !== seen)
  }

  const headlessTurnEnds = async () => void (await Promise.allSettled(openFetches))

  const placePane = (id: string) => {
    if (unplacedPanes.delete(id)) shown.openPanes.add(id)
  }

  return { claude, calls, fakes, shown, store, serve, settle, headlessTurnEnds, placePane, isInOwnToolCall: () => ownToolCalls > 0 }
}

const fetchBodyLimit = 4_194_304

declare function setTimeout(fn: () => void, ms: number): { unref(): void }
declare function clearTimeout(timeout: unknown): void

function isServeHolder(argv: readonly string[]): boolean {
  return argv[1] === 'program' && argv[2] === cmodPluginName && !argv.includes('--development') && argv.at(-2) === cmodPluginName && argv.at(-1) === 'serve'
}

function servedHolder(program: string): ReturnType<ModSession['process']['spawn']> {
  const store = program.slice(0, program.lastIndexOf('/programs/'))
  return (async function* () {
    yield { stream: 'stdout' as const, text: `unix:${store}/serve.sock\n` }
    await new Promise<never>(() => undefined)
    return { code: 0, signal: null }
  })() as never
}

function realTimer(ms: number, fn: () => void): Timer {
  const timeout = setTimeout(() => ownDispatch(fn), ms)
  timeout.unref()
  return { cancel: () => clearTimeout(timeout) }
}

function idleInterval(): Timer {
  return { cancel: () => undefined }
}
