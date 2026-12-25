import { appendFileSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { NativeId } from '@cmodjs/core/src/ids.js'
import { providers } from '@cmodjs/core/src/mod.js'
import { storeInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { claudeCodeHarness, storeFolder } from '@cmodjs/core/src/records.js'
import { relinkPluginFolders } from './claude.js'
import { provideHarness } from '../../src/harness/command.js'
import { configRoot as claudeRoot } from './settings.js'
import { bindKeys, changePlugin, changeSettings, configRoot, configurePlugin, hotkeys, link, linkRules, plugins, test, types, unlink, validate } from './plugins.js'
import { keepLogin } from './trial.js'
import { changes, messages, sessions, state } from './reads.js'
import { deleteSession, updateSession } from './session-files.js'
import { capabilities, detach, exportSession, followClaudeCode, fork, importIndexed, launch, list, openFromLastCompaction, readExports, translate, trustFolder, end } from './adapter.js'

const [verb, ...rest] = Bun.argv.slice(2)

if (verb === 'detach') {
  process.stdout.write(`${await detach(rest[0] === '--' ? rest.slice(1) : rest, process.cwd())}\n`)
  process.exit(0)
}

void relinkPluginFolders().catch((error: unknown) => process.stderr.write(`${String(error)}\n`))

await provideHarness(claudeCodeHarness, {
  capabilities: () => capabilities,
  launch: async (intent) => {
    appendFileSync(join(process.env['HOME'] ?? '', 'launches'), `${intent.kind} ${intent.native} ${intent.profile ?? 'usual'}\n`)
    if (intent.instructions !== undefined) appendFileSync(join(process.env['HOME'] ?? '', 'launch-instructions'), intent.instructions)
    const spec = launch(intent)
    const login = intent.trial === undefined ? {} : await keepLogin(intent.trial.settingsFrom.path)
    if (intent.trial === undefined) await trustFolder(spec.cwd)
    if (intent.kind === 'resume') await openFromLastCompaction(NativeId.parse(intent.native), intent.cwd)
    return { ...spec, env: { ...spec.env, ...login } }
  },
  fork: async (source, options) => {
    const refusal = await heldBy('fork-held')
    if (refusal !== '') throw new Error(refusal)
    return fork(NativeId.parse(source), options ?? {})
  },
  end: ({ id }) => end(NativeId.parse(id)),
  list: async (...asked: Parameters<typeof list>) => {
    appendFileSync(join(process.env['HOME'] ?? '', 'list-calls'), 'x')
    await heldBy('list-held')
    return list(...asked)
  },
  exportSession: (native, to, signal) => exportSession(NativeId.parse(native), to, undefined, signal),
  importSession: importIndexed,
  translate,
  readExports: (exports, part, options) => readExports(exports, part, options ?? {}),
  follow: (tell, report) => {
    const followed = followClaudeCode(tell, report)
    const watched = watchPlugins(report)
    return { close: () => (followed.close(), watched.close()) }
  },
  reads: {
    sessions,
    changes: (native, options) => changes(native, options, join(storeFolder(process.env), 'claude-code-reads')),
    messages,
    state,
    update: updateSession,
    delete: deleteSession,
  },
  plugins: { plugins: async (folder) => (await askedForPlugins(), plugins(folder ?? undefined)), changePlugin, configurePlugin, link, unlink, validate, test, types, changeSettings, hotkeys, bindKeys, linkRules, configRoot },
})

async function askedForPlugins(): Promise<void> {
  appendFileSync(join(process.env['HOME'] ?? '', 'plugins-calls'), 'x')
  await heldBy('plugins-held')
}

// A test holds a call by making this file a pipe, and what it writes into the pipe lets the call go on.
async function heldBy(name: string): Promise<string> {
  const held = join(process.env['HOME'] ?? '', name)
  return statSync(held, { throwIfNoEntry: false })?.isFIFO() ? readFile(held, 'utf8') : ''
}

function pluginsFile(): string {
  return join(claudeRoot(), 'plugins', 'installed_plugins.json')
}

// Tells cmod's store of a plugin installed or removed outside cmod, as an adapter does for its harness.
function watchPlugins(report: (error: unknown) => void): { close(): void } {
  const file = pluginsFile()
  const stampOf = () => {
    const found = statSync(file, { throwIfNoEntry: false })
    return found === undefined ? '' : `${found.mtimeMs} ${found.size} ${found.ino}`
  }
  let stamp = stampOf()
  const looking = setInterval(() => {
    const now = stampOf()
    if (now === stamp) return
    stamp = now
    void providers(storeInterface).then(([store]) => store?.changed('plugins'), report)
  }, 200)
  looking.unref()
  return { close: () => clearInterval(looking) }
}
