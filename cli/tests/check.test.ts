import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { version as cmodVersion } from '../package.json'
import { captured, cmod, cmodOnPath, cmodWith, deleteTemporaryHomes, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'
import { runChecks } from '../src/commands/check.js'
import type { Plugin } from '../src/plugin.js'
import { claudeAnswering, cmodPluginListed } from './fake-programs.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

test('cmod check ends each writing step before any reading step starts, starts the reading steps together, and prints each step once it is done', async () => {
  const events: string[] = []
  const lines: string[] = []
  let started = 0
  const bothStarted = Promise.withResolvers<void>()
  const reading = (heading: string) => ({ heading, run: async () => (events.push(`start ${heading}`), (started += 1) === 2 && bothStarted.resolve(), await bothStarted.promise, events.push(`end ${heading}`), { status: 'pass' as const, text: `${heading} done` }) })
  const writing = (heading: string) => ({ heading, writes: true as const, run: async () => (events.push(`start ${heading}`), await Promise.resolve(), events.push(`end ${heading}`), { status: 'pass' as const, text: `${heading} done` }) })
  const progress = { step: (heading: string) => void lines.push(heading), update: () => {}, log: () => {}, succeed: (text: string) => void lines.push(`✔ ${text}`), skip: () => {}, fail: () => {}, note: () => {} }

  const counts = await runChecks({ root: '/demo' } as Plugin, progress, [reading('layout'), writing('version'), reading('release'), writing('types')], async () => {})

  expect(events).toEqual(['start version', 'end version', 'start types', 'end types', 'start layout', 'start release', 'end layout', 'end release'])
  expect(lines).toEqual(['version', '✔ version done', 'types', '✔ types done', 'layout', '✔ layout done', 'release', '✔ release done'])
  expect(counts).toEqual({ pass: 4, fail: 0, skip: 0 })
})

test("cmod check passes a validator that answers after Claude Code's limit stops it once, and fails one that never answers as not finished, never as a refusal", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const unfinished = `echo "file: Not validated: couldn't finish within the time or memory limit"; exit 1`
  const validator = (answer: string) => `#!/bin/sh\ncase "$*" in\n  "plugin validate "*)\n    ${answer} ;;\nesac\nexec "$HOME/bin/claude-real" "$@"\n`
  const answersAfter = (tries: number) => validator(`count="$HOME/validates-$(printf %s "$3" | cksum | cut -d ' ' -f 1)"\n    n=$(cat "$count" 2>/dev/null || echo 0); echo $((n+1)) > "$count"\n    if [ "$n" -lt ${tries} ]; then ${unfinished}; fi`)
  await writeFiles(home, { 'bin/claude-real': claudeAnswering(cmodPluginListed), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, { '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }), 'package.json': JSON.stringify({ name: 'demo', files: ['src'] }), 'src/count.ts': 'export const count = 1\n' })

  await writeFiles(home, { 'bin/claude': answersAfter(3) })
  const slow = await cmod(home, 'check', root)
  await writeFiles(home, { 'bin/claude': validator(unfinished) })
  const never = await cmod(home, 'check', root)

  expect(slow.stdout).toContain('✔ Built the release as cmod publish builds it, and claude plugin validate --strict passed on it\n')
  expect(slow.stdout).toContain('✔ Claude Code loads the checkout as cmod link and claude --plugin-dir load it\n')
  expect(slow.exitCode).toBe(0)
  expect(never.stdout).toContain('✘ claude plugin validate did not finish in 10 tries')
  expect(never.stdout).not.toContain('refuses to load')
  expect(never.exitCode).toBe(1)
})

test("cmod check writes Claude Code's types in a fresh clone before the steps that read them, and gives every test file the mod's preload", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const writeTypes = 'mkdir -p "$4/.claude-plugin/types" && echo "{}" > "$4/.claude-plugin/types/tsconfig.json"'
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, writeTypes),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    '.local/share/cmod/tools/tsc/7.0.2/node_modules/.bin/tsc': 'process.exit(0)\n',
  })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'tsconfig.json': '{}\n',
    'bunfig.toml': '[test]\npreload = ["./setup.ts"]\n',
    'setup.ts': "(globalThis as { preloaded?: boolean }).preloaded = true\n",
    'one.test.ts': "import { expect, test } from 'bun:test'\ntest('one', () => expect((globalThis as { preloaded?: boolean }).preloaded).toBe(true))\n",
    'two.test.ts': "import { expect, test } from 'bun:test'\ntest('two', () => expect((globalThis as { preloaded?: boolean }).preloaded).toBe(true))\n",
  })

  const result = await cmod(home, 'check', root)
  const calls = (await readFile(join(home, 'claude-calls'), 'utf8')).split('\n')

  expect(result.stdout).toContain('✔ bun test passed: 2 pass, 0 fail\n')
  expect(calls.findIndex((call) => call.endsWith('-p ok'))).toBeLessThan(calls.findIndex((call) => call.startsWith('plugin validate')))
  expect(calls.findIndex((call) => call.endsWith('-p ok'))).toBeGreaterThanOrEqual(0)
})

test('cmod check refuses an install command that names no script', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', cmod: { install: 'npm run setup', uninstall: './setup/uninstall.sh' } }),
    'setup/uninstall.sh': '#!/bin/sh\necho "uninstalled"\n',
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain(
    'Checking the steps…\n✘ The steps have a problem\n    fix: package.json "cmod.install" runs "npm run setup", which names no script file in the mod, so cmod cannot tell when what it runs changes. Put the commands in a script, such as ./setup/install.sh.\n',
  )
  expect(result.exitCode).toBe(1)
})

test("cmod check takes a self-contained types file that names a session by its id, the only form Claude Code's validator loads", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', types: './types/index.d.ts' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'types/index.d.ts': "declare module 'claude-code' {\n  interface CmodInterfaces {\n    'demo/Machines': { methods: { move(session: string): void } }\n  }\n}\nexport {}\n",
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).not.toContain('an id where cmod passes the primitive')
})

test('cmod check has Claude Code write .claude-plugin/types/ for a fresh clone, beside a cmod plugin, with a config of its own and no reachable model, then type-checks', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const writeTypes = 'env > "$HOME/claude-env"; cat "$2/.claude-plugin/plugin.json" > "$HOME/cmod-plugin"; cat "$2/types/index.d.ts" > "$HOME/cmod-types"; mkdir -p "$4/.claude-plugin/types" && echo "{}" > "$4/.claude-plugin/types/tsconfig.json"'
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, writeTypes),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    '.local/share/cmod/tools/tsc/7.0.2/node_modules/.bin/tsc': 'process.exit(0)\n',
  })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'tsconfig.json': '{}\n',
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('✔ tsc 7.0.2 found no type errors with tsconfig.json\n')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain(`--plugin-dir ${root} -p ok\n`)
  expect(JSON.parse(await readFile(join(home, 'cmod-plugin'), 'utf8'))).toEqual({ name: 'cmod', version: cmodVersion, types: './types/index.d.ts' })
  expect(await readFile(join(home, 'cmod-types'), 'utf8')).toBe(await readFile(join(import.meta.dir, '..', '..', 'types', 'index.d.ts'), 'utf8'))
  const env = await readFile(join(home, 'claude-env'), 'utf8')
  expect(env).toContain('ANTHROPIC_BASE_URL=http://127.0.0.1:9\n')
  expect(env).toMatch(/^CLAUDE_CONFIG_DIR=.*cmod-claude-/m)
})

test('cmod check type-checks a mod that depends on a second plugin beside a stand-in that holds only its types, and fails naming a plugin this computer does not have', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const helper = join(home, 'helper')
  const writeTypes = 'if [ -f "$4/types/index.d.ts" ]; then cp -R "$4" "$HOME/stand-in"; mkdir -p "$6/.claude-plugin/types" && echo "{}" > "$6/.claude-plugin/types/tsconfig.json"; fi'
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, writeTypes),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    '.local/share/cmod/tools/tsc/7.0.2/node_modules/.bin/tsc': 'process.exit(0)\n',
    '.claude/plugins/installed_plugins.json': JSON.stringify({ plugins: { 'helper@helper': [{ installPath: helper }] } }),
  })
  await writeFiles(helper, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'helper', version: '0.3.0', types: './types/index.d.ts', dependencies: ['cmod'] }),
    'types/index.d.ts': 'export type Helper = string\n',
    'hooks/register.ts': 'export const register = () => {}\n',
  })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', dependencies: ['cmod', { name: 'helper', version: '>=0.3.0' }] }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'tsconfig.json': '{}\n',
  })

  const checked = await cmod(home, 'check', root)
  await rm(join(root, '.claude-plugin/types'), { recursive: true })
  await rm(join(home, '.claude/plugins/installed_plugins.json'))
  const missing = await cmod(home, 'check', root)

  expect(checked.stdout).toContain('✔ tsc 7.0.2 found no type errors with tsconfig.json\n')
  expect(JSON.parse(await readFile(join(home, 'stand-in/.claude-plugin/plugin.json'), 'utf8'))).toEqual({ name: 'helper', version: '0.3.0', types: './types/index.d.ts' })
  expect(existsSync(join(home, 'stand-in/hooks'))).toBe(false)
  expect(missing.stdout).toContain('✘ demo depends on helper, which this computer does not have.\n    fix: Install helper with cmod install <owner/repo>, then run the command again.\n')
  expect(missing.exitCode).toBe(1)
})

test('cmod check keeps the cmod types Claude Code links beside a fresh clone once the scratch cmod plugin it loaded is gone', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const writeTypes = 'mkdir -p "$4/.claude-plugin/types/cmod" && ln -s "$(cd "$2" && pwd -P)/types/index.d.ts" "$4/.claude-plugin/types/cmod/index.d.ts" && echo "{}" > "$4/.claude-plugin/types/tsconfig.json"'
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, writeTypes),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    '.local/share/cmod/tools/tsc/7.0.2/node_modules/.bin/tsc': 'process.exit(0)\n',
  })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'tsconfig.json': '{}\n',
  })

  await mkdir(join(home, 'tmp'), { recursive: true })
  await symlink(join(home, 'tmp'), join(home, 'linked-tmp'))

  await cmodWith(home, { TMPDIR: join(home, 'linked-tmp') }, 'check', root)

  expect(await readFile(join(root, '.claude-plugin/types/cmod/index.d.ts'), 'utf8')).toBe(await readFile(join(import.meta.dir, '..', '..', 'types', 'index.d.ts'), 'utf8'))
})

test('cmod check has Claude Code write .claude-plugin/types/ again when a link in it leads into a home cmod try deleted', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const writeTypes = 'mkdir -p "$4/.claude-plugin/types" && echo "{}" > "$4/.claude-plugin/types/tsconfig.json"'
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, writeTypes),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    '.local/share/cmod/tools/tsc/7.0.2/node_modules/.bin/tsc': 'process.exit(0)\n',
  })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    '.claude-plugin/types/tsconfig.json': JSON.stringify({ compilerOptions: { types: ['cmod'] } }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'tsconfig.json': '{}\n',
  })
  await mkdir(join(root, '.claude-plugin/types/cmod'))
  await symlink(join(home, 'cmod-try-home-gone/.claude/plugins/cache/cmod/cmod/0.1.12/types/index.d.ts'), join(root, '.claude-plugin/types/cmod/index.d.ts'))

  const result = await cmod(home, 'check', root)

  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain(`--plugin-dir ${root} -p ok\n`)
  expect(existsSync(join(root, '.claude-plugin/types/cmod'))).toBe(false)
  expect(await readFile(join(root, '.claude-plugin/types/tsconfig.json'), 'utf8')).toBe('{}\n')
  expect(result.stdout).toContain('✔ tsc 7.0.2 found no type errors with tsconfig.json\n')
})

const declaringCore = {
  'node_modules/@cmodjs/core/register.js': "let registered\nexport const registerMod = (addHook, definition) => {\n  addHook('classic.Setup', () => undefined).catch(() => undefined)\n  registered = definition\n}\nexport const registeredMod = () => registered\n",
  'node_modules/@cmodjs/core/options.js': 'export const userConfigOf = (options) => Object.fromEntries(Object.entries(options).map(([key, option]) => [key, { type: "string", title: option.title, description: "" }]))\n',
  'hooks/hooks.json': JSON.stringify({ modules: ['./register.ts'] }),
  'hooks/register.ts': "import { registerMod } from '../node_modules/@cmodjs/core/register.js'\nexport function register(addHook, options) {\n  registerMod(addHook, { name: 'demo', options: { branch: { title: 'Branch' } }, hotkeys: { runs: { title: 'Show the runs', default: 'ctrl+r' } }, setup() {} }, options)\n}\n",
}

test('cmod check writes the version plugin.json holds into package.json once, keeping the file as it was written, and refuses two versions that differ', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
    'package.json': '{\n  "name": "demo",\n  "private": true\n}\n',
  })

  const first = await cmod(home, 'check', root)
  const written = await readFile(join(root, 'package.json'), 'utf8')
  const second = await cmod(home, 'check', root)
  await writeFiles(root, { '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.3.0' }) })
  const differing = await cmod(home, 'check', root)

  expect(first.stdout).toContain('Checking the version…\n✔ Wrote the version 0.2.0\n')
  expect(written).toBe('{\n  "name": "demo",\n  "private": true,\n  "version": "0.2.0"\n}\n')
  expect(second.stdout).toContain('Checking the version…\n✔ package.json holds the version 0.2.0\n')
  expect(differing.stdout).toContain('Checking the version…\n✘ package.json is at 0.2.0, and plugin.json is at 0.3.0\n    fix: Set "version" in .claude-plugin/plugin.json to 0.2.0, or raise it in package.json.\n')
})

test('cmod check writes the options defineMod declares into plugin.json userConfig and its hotkeys into package.json, keeping each file as it was written', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, { ...declaringCore, '.claude-plugin/plugin.json': '{\n    "name": "demo",\n    "version": "0.1.0"\n}\n', 'package.json': '{\n  "name": "demo"\n}\n' })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain(
    'Writing the options and hotkeys…\n✔ Wrote the option defineMod declares into plugin.json userConfig: branch\n    Wrote the hotkey defineMod declares into package.json "cmod.hotkeys": runs\n',
  )
  expect(await readFile(join(root, '.claude-plugin/plugin.json'), 'utf8')).toBe(
    '{\n    "name": "demo",\n    "version": "0.1.0",\n    "userConfig": {\n        "branch": {\n            "type": "string",\n            "title": "Branch",\n            "description": ""\n        }\n    }\n}\n',
  )
  expect(JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))).toEqual({ name: 'demo', version: '0.1.0', cmod: { hotkeys: { runs: { title: 'Show the runs', default: 'ctrl+r' } } } })

  const again = await cmod(home, 'check', root)

  expect(again.stdout).toContain('✔ plugin.json userConfig holds the option defineMod declares: branch\n    package.json "cmod.hotkeys" holds the hotkey defineMod declares: runs\n')
})

const cmodAt = (version: string, id = 'cmod@cmod', scope = 'user', installPath = '/cmod') => ({ id, version, scope, enabled: true, installPath })

const bootstrapOf = (version: string) => `#!/bin/sh\necho "progress 2 2 cmod ${version} is installed"\n`

test('cmod check writes the cmod dependency as >= the @cmodjs/core the mod installed when that core names no oldest cmod, keeping the rest of the entry', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { 'bin/claude': claudeAnswering([cmodAt('4.2.0')]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '4.2.0' }),
    'node_modules/@cmodjs/core/records.js': "export const coreVersion = '4.2.0'\n",
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', dependencies: [{ name: 'cmod', marketplace: 'cmod', version: '^4.0.0' }, 'other'] }),
    'package.json': JSON.stringify({ name: 'demo' }),
  })

  const result = await cmod(home, 'check', root)
  const again = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ Wrote the cmod dependency ">=4.2.0", the oldest cmod the @cmodjs/core 4.2.0 this mod bundles runs on, so every newer cmod runs it\n')
  expect(JSON.parse(await readFile(join(root, '.claude-plugin/plugin.json'), 'utf8')).dependencies).toEqual([{ name: 'cmod', marketplace: 'cmod', version: '>=4.2.0' }, 'other'])
  expect(again.stdout).toContain('✔ plugin.json holds the cmod dependency ">=4.2.0"')
})

test("cmod check writes the cmod dependency as >= the oldest cmod the mod's @cmodjs/core names, not its own version", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { 'bin/claude': claudeAnswering([cmodAt('5.1.0')]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '5.1.0' }),
    'node_modules/@cmodjs/core/records.js': "export const coreVersion = '5.1.0'\nexport const oldestCmodVersion = '5.0.0'\n",
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', dependencies: [{ name: 'cmod', version: '>=4.3.4' }] }),
    'package.json': JSON.stringify({ name: 'demo' }),
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ Wrote the cmod dependency ">=5.0.0", the oldest cmod the @cmodjs/core 5.1.0 this mod bundles runs on, so every newer cmod runs it\n')
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=5.0.0' }])
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('plugin update')
})

const core560 = {
  'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '5.6.0' }),
  'node_modules/@cmodjs/core/records.js': "export const coreVersion = '5.6.0'\nexport const oldestCmodVersion = '5.4.0'\n",
  'package.json': JSON.stringify({ name: 'demo' }),
}

test('cmod check keeps a minimum cmod the author wrote above the oldest cmod the bundled @cmodjs/core runs on', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { 'bin/claude': claudeAnswering([cmodAt('5.6.0')]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, { ...core560, '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', dependencies: [{ name: 'cmod', version: '>=5.6.0' }] }) })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ plugin.json holds the cmod dependency ">=5.6.0", the minimum the mod names, above cmod 5.4.0, the oldest cmod the @cmodjs/core 5.6.0 this mod bundles runs on\n')
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=5.6.0' }])
})

test('cmod check raises a minimum cmod the author wrote below the oldest cmod the bundled @cmodjs/core runs on', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { 'bin/claude': claudeAnswering([cmodAt('5.6.0')]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, { ...core560, '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', dependencies: [{ name: 'cmod', version: '>=5.0.0' }] }) })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ Wrote the cmod dependency ">=5.4.0", the oldest cmod the @cmodjs/core 5.6.0 this mod bundles runs on, so every newer cmod runs it\n')
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=5.4.0' }])
})

test('cmod check keeps the cmod range of a mod on @cmodjs/core 3, which cmod 4 does not run', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '3.1.0' }),
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', dependencies: [{ name: 'cmod', version: '^3.1.0' }] }),
    'package.json': JSON.stringify({ name: 'demo' }),
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n– No @cmodjs/core 4 or later in node_modules, so the mod keeps its own cmod range\n')
  expect(JSON.parse(await readFile(join(root, '.claude-plugin/plugin.json'), 'utf8')).dependencies).toEqual([{ name: 'cmod', version: '^3.1.0' }])
})

test('cmod check adds the cmod dependency to a plugin.json that names none', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { 'bin/claude': claudeAnswering([cmodAt('4.0.0')]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '4.0.0' }),
    'node_modules/@cmodjs/core/records.js': '',
    '.claude-plugin/plugin.json': '{\n  "name": "demo",\n  "version": "0.1.0"\n}\n',
    'package.json': JSON.stringify({ name: 'demo' }),
  })

  await cmod(home, 'check', root)

  expect(JSON.parse(await readFile(join(root, '.claude-plugin/plugin.json'), 'utf8')).dependencies).toEqual([{ name: 'cmod', version: '>=4.0.0' }])
})

const newerCoreMod = {
  'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '4.3.3' }),
  'node_modules/@cmodjs/core/records.js': '',
  '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', dependencies: [{ name: 'cmod', version: '>=4.3.2' }] }),
  'package.json': JSON.stringify({ name: 'demo' }),
}

const dependenciesOf = async (root: string): Promise<unknown> => JSON.parse(await readFile(join(root, '.claude-plugin/plugin.json'), 'utf8')).dependencies

test('cmod check updates each older cmod plugin through Claude Code before it writes a cmod dependency that cmod would not meet', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const linkedMarketplaceCopy = 'cmod@Developer-linked'
  await writeFiles(home, {
    'bin/claude': claudeAnswering([cmodAt('4.3.2'), cmodAt('4.3.2', linkedMarketplaceCopy)], 'exit 1', [cmodAt('4.3.3', 'cmod@cmod', 'user', join(home, 'cmod')), cmodAt('4.3.3', linkedMarketplaceCopy, 'user', join(home, 'cmod'))]),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    'cmod/setup/bootstrap.sh': bootstrapOf('4.3.3'),
  })
  await writeFiles(root, newerCoreMod)

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain(
    'Pinning the cmod plugin…\nUpdating cmod@cmod…\n✔ Updated cmod@cmod through Claude Code\nUpdating cmod@Developer-linked…\n✔ Updated cmod@Developer-linked through Claude Code\nDownloading the cmod program…\n✔ cmod 4.3.3 is installed\n✔ Updated cmod to 4.3.3 through Claude Code, so it runs the @cmodjs/core this mod bundles\n    Wrote the cmod dependency ">=4.3.3", the oldest cmod the @cmodjs/core 4.3.3 this mod bundles runs on, so every newer cmod runs it\n',
  )
  expect((await readFile(join(home, 'claude-calls'), 'utf8')).replaceAll('plugin list --json\n', '')).toStartWith('plugin update cmod@cmod --scope user --json\nplugin update cmod@Developer-linked --scope user --json\nplugin validate ')
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=4.3.3' }])
})

test('cmod check fails and keeps the cmod dependency when Claude Code can install no cmod as new as the @cmodjs/core the mod bundles', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { 'bin/claude': claudeAnswering([cmodAt('4.3.2', 'cmod@cmod', 'user', join(home, 'cmod'))]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n', 'cmod/setup/bootstrap.sh': bootstrapOf('4.3.2') })
  await writeFiles(root, newerCoreMod)

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain(
    'Pinning the cmod plugin…\nUpdating cmod@cmod…\n✔ Updated cmod@cmod through Claude Code\nDownloading the cmod program…\n✔ cmod 4.3.2 is installed\n✘ @cmodjs/core 4.3.3 needs cmod 4.3.3, and the newest cmod Claude Code can install here is 4.3.2\n    fix: Install @cmodjs/core 4.3.2 with bun add @cmodjs/core@4.3.2, then run cmod check again.\n',
  )
  expect(result.exitCode).toBe(1)
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=4.3.2' }])
})

test("cmod check counts only the copies of cmod that load in the mod's folder, so an older copy installed for another project holds back no release", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const elsewhere = { ...cmodAt('4.3.2', 'cmod@cmod', 'local', join(home, 'old-cmod')), projectPath: join(home, 'probe') }
  const here = { ...cmodAt('4.3.2', 'cmod@cmod', 'local', join(home, 'old-cmod')), projectPath: root }
  await writeFiles(home, { 'bin/claude': claudeAnswering([cmodAt('4.3.3', 'cmod@cmod', 'user', join(home, 'cmod')), elsewhere]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n', 'cmod/setup/bootstrap.sh': bootstrapOf('4.3.3') })
  await writeFiles(root, newerCoreMod)

  const passed = await cmod(home, 'check', root)
  await writeFiles(home, { 'bin/claude': claudeAnswering([here, cmodAt('4.3.3', 'cmod@cmod', 'user', join(home, 'cmod'))]) })
  const failed = await cmod(home, 'check', root)

  expect(passed.stdout).toContain('Wrote the cmod dependency ">=4.3.3"')
  expect(failed.stdout).toContain('✘ @cmodjs/core 4.3.3 needs cmod 4.3.3, and the newest cmod Claude Code can install here is 4.3.2')
})

test("cmod check asks for no update where a folder's older cmod is listed after a newer one, as Claude Code loads the first that covers the folder", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const here = { ...cmodAt('4.3.2', 'cmod@cmod', 'local', join(home, 'old-cmod')), projectPath: root }
  await writeFiles(home, { 'bin/claude': claudeAnswering([cmodAt('4.3.3', 'cmod@cmod', 'user', join(home, 'cmod')), here]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, newerCoreMod)

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ Wrote the cmod dependency ">=4.3.3"')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('plugin update')
})

async function worktreeOfRepository(home: string): Promise<{ readonly repository: string; readonly worktree: string }> {
  const repository = join(home, 'repository')
  const worktree = join(home, 'demo')
  for (const args of [['init', '-q', repository], ['-C', repository, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '--allow-empty', '-m', 'start'], ['-C', repository, 'worktree', 'add', '-q', worktree]]) expect((await captured(['git', ...args])).exitCode).toBe(0)
  return { repository, worktree }
}

test("cmod check asks for no update in a worktree whose older cmod is listed after its repository's newer one", async () => {
  const home = await temporaryHome()
  const { repository, worktree } = await worktreeOfRepository(home)
  const listed = [{ ...cmodAt('4.3.3', 'cmod@cmod', 'local', join(home, 'cmod')), projectPath: repository }, { ...cmodAt('4.3.2', 'cmod@cmod', 'local', join(home, 'old-cmod')), projectPath: worktree }]
  await writeFiles(home, { 'bin/claude': claudeAnswering(listed), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(worktree, newerCoreMod)

  const result = await cmod(home, 'check', worktree)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ Wrote the cmod dependency ">=4.3.3"')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('plugin update')
})

test("cmod check updates an older cmod installed for a repository where it is listed first, also for a mod in that repository's worktree", async () => {
  const home = await temporaryHome()
  const { repository, worktree: root } = await worktreeOfRepository(home)
  const installed = (version: string) => [{ ...cmodAt(version, 'cmod@cmod', 'local', join(home, 'cmod')), projectPath: repository }, cmodAt('4.3.3', 'cmod@cmod', 'user', join(home, 'cmod'))]
  await writeFiles(home, {
    'bin/claude': claudeAnswering(installed('4.3.2'), 'exit 1', installed('4.3.3')),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    'cmod/setup/bootstrap.sh': bootstrapOf('4.3.3'),
  })
  await writeFiles(root, newerCoreMod)

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('✔ Updated cmod to 4.3.3 through Claude Code')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain('plugin update cmod@cmod --scope local --json\n')
})

test("cmod check updates the person's cmod once, and no copy a folder never loads, where both are too old", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const installed = (version: string) => [cmodAt(version, 'cmod@cmod', 'user', join(home, 'cmod')), { ...cmodAt('4.3.2', 'cmod@cmod', 'local', join(home, 'old-cmod')), projectPath: root }]
  await writeFiles(home, {
    'bin/claude': claudeAnswering(installed('4.3.2'), 'exit 1', installed('4.3.3')),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    'cmod/setup/bootstrap.sh': bootstrapOf('4.3.3'),
  })
  await writeFiles(root, newerCoreMod)

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('✔ Updated cmod to 4.3.3 through Claude Code')
  expect((await readFile(join(home, 'claude-calls'), 'utf8')).split('\n').filter((line) => line.startsWith('plugin update'))).toEqual(['plugin update cmod@cmod --scope user --json'])
})

test('cmod check writes the cmod dependency without an update on a machine where Claude Code has no cmod plugin installed', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { 'bin/claude': claudeAnswering([{ id: 'other@market', version: '1.0.0', scope: 'user', enabled: true, installPath: '/other' }]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, newerCoreMod)

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ Wrote the cmod dependency ">=4.3.3", the oldest cmod the @cmodjs/core 4.3.3 this mod bundles runs on, so every newer cmod runs it\n')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('plugin update')
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=4.3.3' }])
})

test('cmod check compares a cmod installed from git by the version its plugin.json holds, as Claude Code does, not by the commit claude plugin list adds to it', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const copy = join(home, '.claude/plugins/cache/Developer-linked/cmod/4.3.3-8b9188b04241')
  await writeFiles(home, {
    'bin/claude': claudeAnswering([{ ...cmodAt('4.3.3-8b9188b04241', 'cmod@Developer-linked'), installPath: copy }]),
    '.claude/plugins/cache/Developer-linked/cmod/4.3.3-8b9188b04241/.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '4.3.3' }),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
  })
  await writeFiles(root, newerCoreMod)

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ Wrote the cmod dependency ">=4.3.3", the oldest cmod the @cmodjs/core 4.3.3 this mod bundles runs on, so every newer cmod runs it\n')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('plugin update')
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=4.3.3' }])
})

test('cmod check fails and keeps the cmod dependency when a cmod linked from a checkout is older than the @cmodjs/core the mod bundles, because cmod update cannot update a checkout', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const checkout = join(home, 'Developer/cmod')
  await writeFiles(home, { 'bin/claude': claudeAnswering([{ ...cmodAt('4.3.2', 'cmod@inline', 'session'), installPath: checkout }]), '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, newerCoreMod)

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain(`Pinning the cmod plugin…\n✘ cmod is linked from ${checkout}, at 4.3.2\n    fix: Pull it to 4.3.3 or newer, then run cmod check again.\n`)
  expect(result.exitCode).toBe(1)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('plugin update')
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=4.3.2' }])
})

test('cmod check on a machine without Claude Code writes the cmod dependency, fails the release validation with its fix, and runs every later check', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, newerCoreMod)
  await rm(join(home, '.local/share/cmod/records/cmod-claude-code.json'))
  await mkdir(join(home, 'only-git'))
  await symlink(Bun.which('git') as string, join(home, 'only-git/git'))

  const startedAt = performance.now()
  const result = await cmodOnPath(home, join(home, 'only-git'), 'check', root)

  // With no adapter installed, no wait can bring one, so the check names the missing harness at once.
  expect(performance.now() - startedAt).toBeLessThan(10_000)
  expect(result.stdout).toContain('Pinning the cmod plugin…\n✔ Wrote the cmod dependency ">=4.3.3"')
  expect(result.stdout).toContain('Building and validating the release…\n✘ Building and validating the release could not run\n    fix: No harness is set up here. Install its cmod adapter with the harness\'s own plugin command.\n')
  expect(result.stdout).toContain('Checking the plugin name…\n')
  expect(result.exitCode).toBe(1)
  expect(await dependenciesOf(root)).toEqual([{ name: 'cmod', version: '>=4.3.3' }])
})

test('cmod check names each machine package.json "os" and "cpu" allow that a cmod download line has no build for, and passes a line for an Intel Mac', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const sha = 'a'.repeat(64)
  const downloads = (...machines: string[]) => `#!/bin/sh\ncmod download trash \\\n  ${machines.map((machine) => `${machine} https://example.com/trash-${machine}.zip ${sha}`).join(' \\\n  ')}\n`
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', cmod: { install: './setup/install.sh' } }),
    'setup/install.sh': downloads('darwin-arm64'),
  })

  const missing = await cmod(home, 'check', root)

  expect(missing.stdout).toContain(
    'Checking the machines…\n✘ The install step misses a download the mod needs on macOS on arm64 and Linux\n    fix: trash has no download for linux-arm64, trash has no download for linux-x64. Add a <machine> <url> <sha256> line for each, or list only the machines it downloads for in the "os" and "cpu" keys of package.json.\n',
  )

  await writeFiles(root, { 'setup/install.sh': downloads('darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64') })

  expect((await cmod(home, 'check', root)).stdout).toContain('Checking the machines…\n✔ demo runs on macOS on arm64 and Linux, and the install step downloads a program for each\n')

  await writeFiles(root, { 'package.json': JSON.stringify({ name: 'demo', os: ['darwin', 'win32'], cmod: { install: './setup/install.sh' } }) })

  expect((await cmod(home, 'check', root)).stdout).toContain(
    '✘ package.json "os" and "cpu" list win32, which cmod does not run mods on\n    fix: cmod runs mods on "darwin" on "arm64", and on "linux" on "arm64" and "x64". List only those in the "os" and "cpu" keys of package.json.\n',
  )
})

test('cmod check adds "approve": true to package.json "cmod" only for a mod that allows or asks on the permission check', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const approvesNone = "Checking the permission check hooks…\n– The mod approves none of Claude's tool calls\n"
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', cmod: { install: './setup/install.sh' } }),
    'setup/install.sh': '#!/bin/sh\n',
  })

  expect((await cmod(home, 'check', root)).stdout).toContain(approvesNone)

  await writeFiles(root, {
    'hooks/register.ts': 'export function register(addHook, options) {\n  registerMod(addHook, demo, options)\n  registerPermissionCheck(addHook)\n}\n',
    'src/mod.ts': 'sessions.current.onPermissionCheck((check) => mod.log(check.name))\n',
  })

  expect((await cmod(home, 'check', root)).stdout).toContain(approvesNone)

  await writeFiles(root, { 'src/mod.ts': "sessions.current.beforePermissionCheck(() => ({ refuse: 'No deploys.' }))\n" })

  expect((await cmod(home, 'check', root)).stdout).toContain(approvesNone)

  await writeFiles(root, { 'src/mod.ts': "sessions.current.beforePermissionCheck(() => ({ ask: 'Check first.' }))\n" })

  const added = await cmod(home, 'check', root)
  const again = await cmod(home, 'check', root)

  expect(added.stdout).toContain(
    "Checking the permission check hooks…\n✔ Added \"approve\": true to package.json \"cmod\", because the mod allows or asks on Claude Code's permission check\n    The mod approves Claude's tool calls, so its release keeps its allow and ask answers\n    Anthropic's plugin directory does not list a mod that approves Claude's tool calls\n",
  )
  expect(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).cmod).toEqual({ install: './setup/install.sh', approve: true })
  expect(again.stdout).toContain("Checking the permission check hooks…\n✔ The mod approves Claude's tool calls, so its release keeps its allow and ask answers\n")
})

test('cmod check fails a mod on @cmodjs/core 5.0.0 or later that still declares "permissions", and passes one on @cmodjs/core 4', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '5.0.0' }),
    'node_modules/@cmodjs/core/records.js': "export const oldestCmodVersion = '5.0.0'\n",
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', cmod: { permissions: { network: ['api.github.com'], approve: true } } }),
  })

  const refused = await cmod(home, 'check', root)

  expect(refused.stdout).toContain(
    'Checking the permission check hooks…\n✘ package.json "cmod" still declares "permissions", which @cmodjs/core 5.0.0 no longer has\n    fix: Delete "permissions" from package.json "cmod", and write "approve": true there if the mod approves tool calls.\n',
  )
  expect(refused.exitCode).toBe(1)

  await writeFiles(root, { 'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '4.3.4' }), 'node_modules/@cmodjs/core/records.js': '' })

  expect((await cmod(home, 'check', root)).stdout).toContain("Checking the permission check hooks…\n✔ The mod approves Claude's tool calls, so its release keeps its allow and ask answers\n")
})

test('cmod check fails a mod whose source hears permissions when register.ts does not call registerPermissionCheck', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'hooks/register.ts': 'export function register(addHook, options) {\n  registerMod(addHook, demo, options)\n}\n',
    'src/mod.ts': "sessions.current.beforePermissionCheck(() => ({ ask: 'Check first.' }))\n",
    'src/targets.ts': "import type { Call } from '../node_modules/@cmodjs/core/jobs/permissions.js'\n",
  })

  expect((await cmod(home, 'check', root)).stdout).toContain(
    "Checking the permission check hooks…\n✘ src/mod.ts hears Claude Code's permission check, and hooks/register.ts does not call registerPermissionCheck\n    fix: Add registerPermissionCheck(addHook) after registerMod in hooks/register.ts, then run cmod check again.\n",
  )

  await writeFiles(root, { 'src/mod.ts': "import { prompt } from '../node_modules/@cmodjs/core/jobs/prompt.js'\n" })

  expect((await cmod(home, 'check', root)).stdout).toContain("Checking the permission check hooks…\n– The mod approves none of Claude's tool calls\n")

  await writeFiles(root, {
    'src/mod.ts': "// sessions.current.onPermissionCheck((check) => mod.log(check.name))\n/* import { readFileSync } from 'node:fs' */\nimport type { Stats } from 'node:fs'\nexport type Size = Stats['size']\n",
    'src/view.js': 'export const view = () => <b>hi</b>\n',
  })
  const commented = (await cmod(home, 'check', root)).stdout

  expect(commented).toContain("Checking the permission check hooks…\n– The mod approves none of Claude's tool calls\n")
  expect(commented).toContain('Checking imports…\n✔ Imports reach only the mod and its packages\n')
})

test('cmod check names the line of a metadata block it cannot read', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'skills/commit/SKILL.md': '---\nname: commit\nmetadata: build\n---\n',
    'agents/reviewer.md': '---\nname: reviewer\nmetadata: { demo.mode: review }\n---\n',
  })

  const shown = await cmod(home, 'check', root)

  expect(shown.stdout).toContain('Reading the metadata…\n✘ 1 file with metadata cmod cannot read\n    fix: skills/commit/SKILL.md line 3: metadata holds a single value. Write a map of each mod\'s name to its value, such as metadata: { mymod: { key: value } }.')
})

test('cmod check reads the metadata only of the files the mod releases, so a test fixture with frontmatter that is not YAML passes', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', files: ['skills'] }),
    'skills/commit/SKILL.md': '---\nname: commit\nmetadata: { demo: { mode: build } }\n---\n',
    'engine/tests/fixture.md': '---\ntitle: @frontmatter.md\n---\n',
  })

  const shown = await cmod(home, 'check', root)

  expect(shown.stdout).toContain('Reading the metadata…\n✔ cmod reads the metadata of 1 file')
})

test('cmod check type-checks tests/ with tests/tsconfig.json beside the root config', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, {
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    '.local/share/cmod/tools/tsc/7.0.2/node_modules/.bin/tsc': "require('node:fs').appendFileSync(`${process.env.HOME}/tsc-calls`, `${process.argv.slice(2).join(' ')}\\n`)\nprocess.exit(process.argv.includes(`${process.env.HOME}/demo/tests/tsconfig.json`) ? 2 : 0)\n",
  })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    '.claude-plugin/types/tsconfig.json': '{}\n',
    'package.json': JSON.stringify({ name: 'demo' }),
    'tsconfig.json': '{}\n',
    'tests/tsconfig.json': '{}\n',
  })

  const result = await cmod(home, 'check', root)

  expect(await readFile(join(home, 'tsc-calls'), 'utf8')).toBe(`-p ${root}/tsconfig.json --noEmit\n-p ${root}/tests/tsconfig.json --noEmit\n`)
  expect(result.stdout).toContain('✘ tsc 7.0.2 found type errors:\n      tests/tsconfig.json:\n')
  expect(result.exitCode).toBe(1)
})

test('cmod check bundles the hooks module as cmod publish does, and names each reason a bundle fails', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'hooks/hooks.json': JSON.stringify({ modules: ['./register.ts'] }),
    'hooks/register.ts': "import { missing } from './gone.js'\nimport { lost } from 'not-installed-anywhere'\nexport const register = () => [missing, lost]\n",
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Building and validating the release…\n✘ Bundling hooks/./register.ts failed: ')
  expect(result.stdout).toContain('Could not resolve: "./gone.js"')
  expect(result.stdout).toContain('Could not resolve: "not-installed-anywhere"')
  expect(result.stdout).not.toContain('Bundle failed')
})

test('cmod check validates the release cmod publish builds, so a path plugin.json names that "files" leaves out fails with the validator\'s own error', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', types: './types/index.d.ts' }),
    'package.json': JSON.stringify({ name: 'demo', files: ['src'] }),
    'src/count.ts': 'export const count = 1\n',
    'types/index.d.ts': 'export type Count = number\n',
  })

  const leftOut = await cmod(home, 'check', root)

  expect(leftOut.stdout).toContain('Building and validating the release…\n✘ The release cmod publish would build fails claude plugin validate --strict:\n')
  expect(leftOut.stdout).toContain('      ✘ Found 1 error:\n      \n        ❯ types: Path not found: ./types/index.d.ts. The runtime loader will report this as a load failure.\n')
  expect(leftOut.exitCode).toBe(1)

  await writeFiles(root, { 'package.json': JSON.stringify({ name: 'demo', files: ['src', 'types'] }) })
  const listed = await cmod(home, 'check', root)

  expect(listed.stdout).toContain('Building and validating the release…\n✔ Built the release as cmod publish builds it, and claude plugin validate --strict passed on it\n')
  expect(listed.exitCode).toBe(0)
})

test('cmod check fails a checkout Claude Code refuses to load as cmod link loads it, with Claude Code\'s reason, though its release passes', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', skills: './skills' }),
    'package.json': JSON.stringify({ name: 'demo', files: ['src'] }),
    'src/count.ts': 'export const count = 1\n',
  })

  const checked = await cmod(home, 'check', root)

  expect(checked.stdout).toContain('Loading the checkout…\n✘ Claude Code refuses to load this checkout, which cmod link and claude --plugin-dir load as it is:\n      skills: Path not found: ./skills. The runtime loader will report this as a load failure.\n')
  expect(checked.exitCode).toBe(1)
})

test('cmod check fails a "files" entry that matches no file in the mod', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', files: ['src', 'skills'] }),
    'src/count.ts': 'export const count = 1\n',
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain(
    'Building and validating the release…\n✘ package.json "files" lists skills, which matches no file in the mod. Add the file or remove it from "files", then run the command again.\n    fix: Fix each error, then run cmod check again.\n',
  )
  expect(result.exitCode).toBe(1)
})

test('cmod check runs only the tests under the folder bunfig.toml names as the test root, as bun test does', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'bunfig.toml': '[test]\nroot = "tests"\n',
    'tests/mod.test.ts': "import { expect, test } from 'bun:test'\ntest('the mod', () => expect(1).toBe(1))\n",
    'lint/rule.test.ts': "throw new Error('this test runs on Node, never bun test')\n",
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('✔ bun test passed: 1 pass, 0 fail')
  expect(result.stdout).not.toContain('runs on Node')
})

test('cmod check reads the imports of a script a Skill runs, whose first line is a shebang', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'skills/status/scripts/live-status.mjs': "#!/usr/bin/env node\nimport { readFileSync } from 'node:fs'\nconsole.log(readFileSync('a'))\n",
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Checking imports…\n✔ Imports reach only the mod and its packages\n')
})

test("cmod check refuses a mod file that imports claude-code, and keeps a provider's types file that adds to its module", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'src/components/count.tsx': "import type { RenderElement } from 'claude-code'\nexport const count = (): RenderElement => undefined as never\n",
    'types/index.d.ts': "declare module 'claude-code' {\n  interface CmodDependencies { demo: { count(): number } }\n}\nexport {}\n",
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain(
    "Checking imports…\n✘ 1 problem with the mod's imports\n    fix: src/components/count.tsx imports claude-code: import each type from @cmodjs/core instead. A component returns JSX.Element and takes JSX.Children with no import, element props such as BoxProps and Color come from ui/elements.js, and the rest from mod.js\n",
  )
})

test("cmod check lets the files of a mod's claude-code/ folder, its Claude Code binding, import claude-code", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', files: ['claude-code', 'src'] }),
    'src/greet.ts': "export const greet = (): string => 'hello'\n",
    'claude-code/register.ts': "import type { Register } from 'claude-code'\nexport type Bound = Register\n",
    'claude-code/testing/claude-code.ts': "import type { RenderElement } from 'claude-code'\nexport type Drawn = RenderElement\n",
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Checking imports…\n✔ Imports reach only the mod and its packages\n')
})

test('cmod check reads the imports of only the files the release ships, so a library its "files" list leaves out may import claude-code', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', files: ['src'] }),
    'src/greet.ts': "export const greet = (): string => 'hello'\n",
    'core/src/claude.ts': "import type { RenderElement } from 'claude-code'\nexport type Drawn = RenderElement\n",
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('Checking imports…\n✔ Imports reach only the mod and its packages\n')
})

test('cmod check skips only the root cli/ folder, so a src/cli/ file is still checked for imports a mod cannot use', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    'src/cli/args.ts': "import { argv } from 'node:process'\nexport const args = argv\n",
    'cli/main.ts': "import { readFileSync } from 'node:fs'\nexport const read = readFileSync\n",
  })

  const result = await cmod(home, 'check', root)

  expect(result.stdout).toContain('src/cli/args.ts imports node:process')
  expect(result.stdout).not.toContain('cli/main.ts imports')
})

test('cmod check skips a file git ignores, which no release holds, and checks the same file once git keeps it', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, { '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n' })
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo' }),
    '.gitignore': 'docs/agents/\n',
    'cli/src/main.ts': 'export const main = () => 0\n',
    'docs/agents/x.ts': "import { main } from '../../cli/src/main.ts'\nexport const run = main\n",
  })
  expect((await captured(['git', 'init', '-q', root])).exitCode).toBe(0)

  const ignored = await cmod(home, 'check', root)

  expect(ignored.stdout).toContain('Checking imports…\n✔ Imports reach only the mod and its packages\n')

  await writeFiles(root, { '.gitignore': '' })
  const kept = await cmod(home, 'check', root)

  expect(kept.stdout).toContain("Checking imports…\n✘ 1 problem with the mod's imports\n    fix: docs/agents/x.ts imports ../../cli/src/main.ts from cli/, which the release leaves out: move the shared code into src/\n")
})
