import type { EngineInterface, ToolCallArgs } from 'claude-code'
import type { HarnessSession, HarnessUi } from '../harness.js'
import { heldLock } from '../runtime/held.js'
import { readDevice } from '../runtime/device.js'
import { cmodStore } from '../runtime/programs.js'
import { messageOf } from '../utils/text.js'

const lockedRetryMs = [100, 300, 600] as const

const timers = globalThis as unknown as { setTimeout(run: () => void, ms: number): unknown }

async function whenUnlocked(write: () => Promise<void>): Promise<void> {
  for (const waitMs of lockedRetryMs) {
    try {
      return await write()
    } catch (error) {
      if (!messageOf(error).includes(heldLock)) throw error
      await new Promise<void>((resolve) => void timers.setTimeout(resolve, waitMs))
    }
  }
  return write()
}

export type ClaudeCodeSession = {
  readonly session: HarnessSession
  readonly ui: HarnessUi
  bind($: EngineInterface, isInteractive: boolean | undefined): void
}

export function claudeCodeSession(): ClaudeCodeSession {
  let current: EngineInterface | undefined
  let interactive: boolean | undefined
  const $ = new Proxy({} as EngineInterface, {
    get(_target, key) {
      if (current === undefined) throw new Error('The mod has no Claude Code session until session.start.')
      return current[key as keyof EngineInterface]
    },
  })
  const session: HarnessSession = {
    plugin: new Proxy({} as HarnessSession['plugin'], { get: (_target, key) => $.plugin[key as 'name' | 'root'] }),
    process: {
      run: (argv, init) => $.process.run(argv, init),
      spawn: (request) => $.process.spawn(request),
      hookEnv: () => $.process.hookEnv(),
    },
    fs: {
      read: (path) => $.fs.read(path),
      write: (path, text) => $.fs.write(path, text),
      list: (path) => $.fs.list(path),
      exists: (path) => $.fs.exists(path),
      stat: (path, options) => $.fs.stat(path, options),
    },
    http: { fetch: (url, init) => $.http.fetch(url, init as never) },
    settings: { read: (args) => $.settings.read(args) },
    config: { list: () => $.config.list() },
    store: {
      get: (key) => $.store.get(key),
      set: (key, value) => whenUnlocked(() => $.store.set(key, value)),
      delete: (key) => whenUnlocked(() => $.store.delete(key)),
      keys: () => $.store.keys(),
    },
    clock: {
      now: () => $.clock.now(),
      after: (ms, fn) => $.clock.after(ms, fn),
      every: (ms, fn) => $.clock.every(ms, fn),
    },
    session: {
      id: () => $.session.id(),
      root: () => $.session.root(),
      cwd: () => $.session.cwd(),
      model: () => $.session.model(),
      usage: (args) => $.session.usage(args),
      surfaces: () => $.session.surfaces(),
      isInteractive: async () => interactive ?? true,
      version: async () => (await $.session.version()).version,
      info: () => $.session.info(),
      messages: ((args?: object) => (args === undefined ? $.session.messages() : $.session.messages(args as never))) as never,
      append: (args) => $.session.append(args),
      send: (args) => $.session.send(args),
    },
    prompt: { submit: (args) => $.prompt.submit(args), read: () => $.prompt.read(), fill: (args) => $.prompt.fill(args) },
    turn: { abort: (args) => $.turn.abort(args as never) },
    model: { complete: (request, options) => $.model.complete(request as never, options) },
    command: { register: (command) => $.command.register(command), list: () => $.command.list(), run: (args) => $.command.run(args) },
    tool: { register: (tool) => $.tool.register(tool as never), list: () => $.tool.list(), call: (input) => $.tool.call(input as ToolCallArgs) },
    agent: {
      list: () => $.agent.list(),
      spawn: (args) => $.agent.spawn(args),
      call: (args, options) => $.agent.call(args, options),
    },
    env: {
      home: () => $.env.get('HOME'),
      dataHome: () => $.env.get('XDG_DATA_HOME'),
      cacheHome: () => $.env.get('XDG_CACHE_HOME'),
      configHome: () => $.env.get('CLAUDE_CONFIG_DIR'),
      browser: () => $.env.get('BROWSER'),
      sshConnection: () => $.env.get('SSH_CONNECTION'),
      display: () => $.env.get('DISPLAY'),
      waylandDisplay: () => $.env.get('WAYLAND_DISPLAY'),
      terminal: async () => ({ program: await $.env.get('TERM_PROGRAM'), ghostty: await $.env.get('GHOSTTY_RESOURCES_DIR'), wezterm: await $.env.get('WEZTERM_EXECUTABLE'), kitty: await $.env.get('KITTY_WINDOW_ID') }),
    },
    device: { read: async () => readDevice(session, await cmodStore({ ...session, ui })) },
    cmod: { call: (input) => $.cmod.call(input) },
  }
  const ui: HarnessUi = {
    log: (text, options) => $.ui.log(text, options),
    warn: (_id, text) => $.ui.log(text, { to: 'debug' }),
    notice: (toolUseId, text) => $.ui.notice(toolUseId, text),
    toast: (text, options) => $.ui.toast(text, options),
    invalidate: (event, loop) => (loop === undefined ? $.ui.invalidate(event as never) : $.ui.invalidate(event as never, loop)),
    ask: (question, options) => $.ui.ask(question, options),
    open: (pane) => $.ui.open(pane),
    close: (pane) => $.ui.close(pane),
    panes: () => $.ui.panes(),
    scroll: (args) => $.ui.scroll(args),
    copy: (args) => $.ui.copy(args),
    focus: (args) => $.ui.focus(args),
    resolve: (render) => $.ui.resolve(render as never),
  }
  return {
    session,
    ui,
    bind(engine, isInteractive) {
      current = engine
      interactive = isInteractive
    },
  }
}
