import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { NativeId } from '@cmodjs/core/src/ids.js'
import { claudeCodeHarness } from '@cmodjs/core/src/records.js'
import { relinkPluginFolders } from '../../src/claude.js'
import { provideHarness } from '../../src/harness/command.js'
import { bindKeys, changePlugin, changeSettings, configRoot, configurePlugin, hotkeys, link, linkRules, plugins, test, types, unlink, validate } from './plugins.js'
import { keepLogin } from './trial.js'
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
  fork: (source, options) => fork(NativeId.parse(source), options ?? {}),
  end: ({ id }) => end(NativeId.parse(id)),
  list: (...asked: Parameters<typeof list>) => (appendFileSync(join(process.env['HOME'] ?? '', 'list-calls'), 'x'), list(...asked)),
  exportSession: (native, to, signal) => exportSession(NativeId.parse(native), to, undefined, signal),
  importSession: importIndexed,
  translate,
  readExports: (exports, part, options) => readExports(exports, part, options ?? {}),
  follow: followClaudeCode,
  plugins: { plugins: (folder) => plugins(folder ?? undefined), changePlugin, configurePlugin, link, unlink, validate, test, types, changeSettings, hotkeys, bindKeys, linkRules, configRoot },
})
