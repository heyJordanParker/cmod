import { version } from '../package.json'
import { messageOf } from '@cmodjs/core/src/utils/text.js'

type Command = { summary: string; help: string; run(argv: string[]): Promise<number> }

const commands: Record<string, () => Promise<Command>> = {
  install: () => import('./commands/install.js'),
  list: () => import('./commands/list.js'),
  update: () => import('./commands/update.js'),
  remove: () => import('./commands/remove.js'),
  enable: () => import('./commands/enable.js'),
  disable: () => import('./commands/disable.js'),
  try: () => import('./commands/try.js'),
  new: () => import('./commands/new.js'),
  link: () => import('./commands/link.js'),
  unlink: () => import('./commands/unlink.js'),
  check: () => import('./commands/check.js'),
  publish: () => import('./commands/publish.js'),
  setup: () => import('./commands/setup.js'),
  teardown: () => import('./commands/teardown.js'),
  options: () => import('./commands/options.js'),
  hotkeys: () => import('./commands/hotkeys.js'),
  preferences: () => import('./commands/preferences.js'),
  secrets: () => import('./commands/secrets.js'),
  data: () => import('./commands/data.js'),
  settings: () => import('./commands/settings.js'),
  rules: () => import('./commands/rules.js'),
  device: () => import('./commands/device.js'),
  roles: () => import('./commands/roles.js'),
  sessions: () => import('./commands/sessions.js'),
  terminal: () => import('./commands/terminal.js'),
  workspace: () => import('./commands/workspace.js'),
  ui: () => import('./commands/ui.js'),
  log: () => import('./commands/log.js'),
  task: () => import('./commands/task.js'),
  board: () => import('./commands/board.js'),
  artifacts: () => import('./commands/artifacts.js'),
  telemetry: () => import('./commands/telemetry.js'),
  watch: () => import('./commands/watch.js'),
  serve: () => import('./commands/serve.js'),
  run: () => import('./commands/run.js'),
  program: () => import('./commands/program.js'),
  download: () => import('./commands/download.js'),
}

const hiddenCommands: Record<string, () => Promise<Command>> = {
  harness: () => import('./harness/command.js'),
  'index-version': () => import('./index-version.js'),
}

const renamedCommands: Readonly<Record<string, readonly string[]>> = { option: ['options', 'set'], secret: ['secrets'], history: ['sessions'], hotkey: ['hotkeys', 'set'] }

const changesRules: readonly string[] = ['install', 'update', 'remove', 'enable', 'disable', 'link', 'unlink', 'setup', 'teardown']

const changesPlugins: readonly string[] = ['install', 'update', 'remove', 'enable', 'disable', 'link', 'unlink', 'try']

const changesMods: readonly string[] = ['setup', 'teardown', 'hotkeys']

async function overview(): Promise<string> {
  const lines = await Promise.all(Object.entries(commands).map(async ([name, load]) => `  ${name.padEnd(12)}${(await load()).summary}`))
  return `Usage: cmod <command> [arguments]

Claude Mod Manager installs, builds, checks, and publishes Claude Code mods.

${lines.join('\n')}

Run cmod <command> --help for a command's arguments. cmod --version prints the version.`
}

const [called, ...calledArgv] = process.argv.slice(2)
const [name, ...argv] = called !== undefined && Object.hasOwn(renamedCommands, called) ? [...(renamedCommands[called] as readonly string[]), ...calledArgv] : process.argv.slice(2)
const ownArguments = argv.includes('--') ? argv.slice(0, argv.indexOf('--')) : argv

if (process.env['CMOD_INSTALLED_VERSION'] !== undefined) {
  delete process.env['CMOD_INSTALLED_VERSION']
  const { markStoreChanged } = await import('./store.js')
  const { stopOlderUnreadyHolders } = await import('./program.js')
  await markStoreChanged('plugins')
  await stopOlderUnreadyHolders(version)
}

if (name === '--version' || name === '-v') {
  process.stdout.write(`${version}\n`)
} else if (name === undefined || name === '--help' || name === '-h' || name === 'help') {
  process.stdout.write(`${await overview()}\n`)
} else if (!Object.hasOwn(commands, name) && !Object.hasOwn(hiddenCommands, name)) {
  process.stderr.write(`cmod: "${name}" is not a command.\n\n${await overview()}\n`)
  process.exitCode = 1
} else {
  const command = await ((commands[name] ?? hiddenCommands[name]) as () => Promise<Command>)()
  if (ownArguments.includes('--help') || ownArguments.includes('-h')) {
    process.stdout.write(`${command.help}\n`)
  } else {
    try {
      process.exitCode = await command.run(argv)
      if (process.exitCode === 0 && changesRules.includes(name) && (await import('./adapters.js')).isAdapterInstalled() && (await (await import('./store.js')).replacingCmod()) === undefined) {
        const { syncRules } = await import('./harness-client.js')
        const { placed, removed } = await syncRules(process.cwd())
        if (!changesPlugins.includes(name) && placed.length + removed.length > 0) await (await import('./store.js')).markStoreChanged('plugins')
      }
    } catch (error) {
      const { interruptProgress } = await import('./progress.js')
      interruptProgress()
      process.stderr.write(`cmod ${called}: ${messageOf(error)}\n`)
      process.exitCode = 1
    } finally {
      if (changesPlugins.includes(name)) {
        const { markPluginsChanged } = await import('./store.js')
        await markPluginsChanged()
      }
      if (changesMods.includes(name)) await (await import('./store.js')).markStoreChanged('mods')
    }
  }
}
