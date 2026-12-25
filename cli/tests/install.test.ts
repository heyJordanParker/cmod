import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, watch } from 'node:fs'
import { chmod, mkdir, readdir, readFile, readlink, rename, rm, stat, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { version as cmodVersion } from '../package.json'
import { indexVersion } from '../src/history.js'
import { shardVersion } from '../src/shards.js'
import { cmod, cmodWith, deleteTemporaryHomes, serveChanges, servedAdapter, environment, servedChanges, spawned, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'
import { claudeAnswering, cmodPluginListed } from './fake-programs.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const claudeCodeLine = 'Plugin is already installed (scope: user) — marked as manually installed — it loads in place from the cache'

const modFiles = (name: string): Record<string, string> => ({
  '.claude-plugin/plugin.json': JSON.stringify({ name, version: '0.1.0' }),
  'package.json': JSON.stringify({ name, private: true, cmod: { install: './setup/install.sh' }, dependencies: { '@cmodjs/core': '^0.1.1' } }),
  'setup/install.sh': '#!/bin/sh\necho ran >> "$CMOD_DATA/runs"\n',
})

const stepFreeFiles = (name: string): Record<string, string> => ({
  '.claude-plugin/plugin.json': JSON.stringify({ name, version: '0.1.0' }),
  'package.json': JSON.stringify({ name, private: true, dependencies: { '@cmodjs/core': '^0.1.1' } }),
})

const plainFiles = (name: string): Record<string, string> => ({ '.claude-plugin/plugin.json': JSON.stringify({ name }) })

async function marketplaceHome(plugins: Record<string, Record<string, string>>): Promise<string> {
  const home = await temporaryHome()
  const market = join(home, 'market')
  const cmodPlugin = JSON.stringify({ id: 'cmod@cmod', version: '0.1.0', scope: 'user', enabled: true, installPath: home })
  const files: Record<string, string> = {
    'market/.claude-plugin/marketplace.json': JSON.stringify({ name: 'market', owner: { name: 'test' }, plugins: [...Object.keys(plugins), 'cmod'].map((name) => ({ name, source: `./${name}` })) }),
    'available/cmod@cmod': cmodPlugin,
    'installed/cmod@cmod': cmodPlugin,
    'cmod-market/.claude-plugin/marketplace.json': JSON.stringify({ name: 'cmod', owner: { name: 'test' }, plugins: [{ name: 'cmod', source: './cmod' }] }),
    'setup/bootstrap.sh': bootstrap,
  }
  for (const [name, pluginFiles] of Object.entries(plugins)) {
    for (const [path, text] of Object.entries(pluginFiles)) files[`market/${name}/${path}`] = text
    files[`available/${name}@market`] = JSON.stringify({ id: `${name}@market`, version: '0.1.0', scope: 'user', enabled: true, installPath: join(market, name) })
  }
  files['bin/claude'] = `#!/bin/sh
echo "$*" >> "$HOME/claude-calls"
case "$*" in
  "plugin list --json")
    separator=''
    printf '['
    for entry in "$HOME"/installed/*@*; do [ -f "$entry" ] && printf '%s%s' "$separator" "$(cat "$entry")" && separator=','; done
    echo ']' ;;
  "plugin marketplace list --json") echo '${JSON.stringify([{ name: 'market', source: 'directory', path: market, repo: 'owner/market', installLocation: market }, { name: 'cmod', source: 'github', repo: 'heyJordanParker/cmod', installLocation: join(home, 'cmod-market') }])}' ;;
  "plugin marketplace add "*) ;;
  "plugin install "*" --json") cp "$HOME/available/$3" "$HOME/installing-$$" && mv "$HOME/installing-$$" "$HOME/installed/$3" && echo '{"outcome":"ok","message":"${claudeCodeLine}"}' ;;
  "plugin uninstall "*" --json") rm "$HOME/installed/$3" && echo '{"outcome":"ok"}' ;;
  "plugin enable "*" --json"|"plugin disable "*" --json") echo '{"command":"'"$2"'","outcome":"ok"}' ;;
  "plugin configure "*" --values-stdin --json") cat > "$HOME/configured-$3" && echo '{"outcome":"ok"}' ;;
  "plugin update "*" --json")
    if [ -e "$HOME/claude-update-hangs" ]; then echo "$$" > "$HOME/claude-update-pid"; echo "$PPID" > "$HOME/claude-update-parent"; exec sleep 30; fi
    if cp "$HOME/available/$3" "$HOME/installing-$$" 2>/dev/null && mv "$HOME/installing-$$" "$HOME/installed/$3"; then echo '{"outcome":"ok"}'; else echo '{"outcome":"error","message":"'"$3"' is in no marketplace Claude Code has"}'; exit 1; fi ;;
  *) exit 1 ;;
esac
`
  await writeFiles(home, files)
  return home
}

async function claudeCalls(home: string): Promise<string> {
  const calls = await readFile(join(home, 'claude-calls'), 'utf8')
  await rm(join(home, 'claude-calls'))
  return calls
}

// What the person's commands changed in Claude Code, with the reads of its plugin list left out, because the adapter reads it as often as it needs.
async function claudeChanges(home: string): Promise<string> {
  return (await claudeCalls(home)).replaceAll('plugin list --json\n', '')
}

const storeOf = (home: string) => join(home, '.local/share/cmod')

function updateStarted(home: string): Promise<void> {
  const isStarted = () => existsSync(join(home, 'claude-update-parent')) && readFileSync(join(home, 'claude-update-parent'), 'utf8').endsWith('\n')
  return new Promise((resolve) => {
    if (isStarted()) return resolve()
    const watcher = watch(home, () => {
      if (!isStarted()) return
      watcher.close()
      resolve()
    })
  })
}

const bootstrap = '#!/bin/sh\necho "$0" >> "$HOME/bootstraps"\necho "progress 1 2 Linking cmod"\necho "progress 2 2 cmod 0.1.0 is installed"\n'

test('install <name> runs the install step of a plugin Claude Code already holds', async () => {
  const home = await temporaryHome()
  const root = join(home, 'cache/demo/0.1.0')
  await writeFiles(home, {
    'bin/claude': claudeAnswering([...cmodPluginListed, { id: 'demo@market', version: '0.1.0', scope: 'user', enabled: true, installPath: root }]),
    'cache/demo/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'cache/demo/0.1.0/package.json': JSON.stringify({ name: 'demo', cmod: { install: './setup/install.sh' } }),
    'cache/demo/0.1.0/setup/install.sh': '#!/bin/sh\necho "progress 1 1 Ran"\necho ran >> "$CMOD_DATA/runs"\n',
  })

  const result = await cmod(home, 'install', 'demo')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ demo 0.1.0 is ready')
  expect(await readFile(join(home, '.local/share/cmod/data/demo/runs'), 'utf8')).toBe('ran\n')
  expect(JSON.parse(await readFile(join(home, '.local/share/cmod/records/demo.json'), 'utf8')).root).toBe(root)
})

test('install <name> names the fix when Claude Code holds no such plugin', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': `#!/bin/sh\necho '[]'\n` })

  const result = await cmod(home, 'install', 'demo@nowhere')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toBe('cmod install: Claude Code holds no plugin named demo@nowhere, and has added no marketplace that demo@nowhere names.\n')
})

test('cmod install <name> of a linked plugin says it is linked, and asks Claude Code to install nothing', async () => {
  const home = await marketplaceHome({})
  const checkout = join(home, 'Developer/linked')
  await writeFiles(home, {
    'Developer/linked/.claude-plugin/plugin.json': JSON.stringify({ name: 'linked' }),
    'installed/linked@inline': JSON.stringify({ id: 'linked@inline', version: '0.1.0', scope: 'session', enabled: true, installPath: checkout }),
  })

  const result = await cmod(home, 'install', 'linked')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toBe(`– linked@inline is linked from ${checkout}, so saving its files updates it.\n`)
  expect((await claudeCalls(home)).replaceAll('plugin list --json\n', '')).toBe('')
})

test('cmod runs the Claude Code that started it, so a claude missing from PATH changes nothing', async () => {
  const home = await marketplaceHome({ 'demo': modFiles('demo') })
  await rename(join(home, 'bin/claude'), join(home, 'claude-code'))

  await servedAdapter(home, { CLAUDE_CODE_EXECPATH: join(home, 'claude-code') })
  const listed = await cmodWith(home, { CLAUDE_CODE_EXECPATH: join(home, 'claude-code') }, 'list')

  expect(listed.exitCode).toBe(0)
  expect((await claudeCalls(home)).replaceAll('plugin list --json\n', '')).toBe('')
})

test('cmod runs the claude on PATH when the Claude Code that started it was updated away', async () => {
  const home = await marketplaceHome({ 'demo': modFiles('demo') })

  await servedAdapter(home, { CLAUDE_CODE_EXECPATH: join(home, 'versions/2.1.301') })
  const listed = await cmodWith(home, { CLAUDE_CODE_EXECPATH: join(home, 'versions/2.1.301') }, 'list')

  expect(listed.exitCode).toBe(0)
  expect((await claudeCalls(home)).replaceAll('plugin list --json\n', '')).toBe('')
})

test('cmod install says nothing about a cmod plugin that is already installed, and turns on one the person turned off', async () => {
  const home = await marketplaceHome({ 'demo': modFiles('demo'), other: modFiles('other') })
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  await claudeCalls(home)

  const again = await cmod(home, 'install', 'other@market')

  expect(again.stdout).not.toContain('cmod@cmod')
  await claudeCalls(home)
  const installed = JSON.parse(await readFile(join(home, 'installed/cmod@cmod'), 'utf8'))
  await writeFiles(home, { 'installed/cmod@cmod': JSON.stringify({ ...installed, enabled: false }) })

  const turnedOn = await cmod(home, 'install', 'demo@market')

  expect(turnedOn.stdout).toContain('✔ Turned cmod@cmod on in Claude Code\n')
  expect(await claudeCalls(home)).toContain('plugin enable cmod@cmod --json\n')
})

// The adapter every test home registers is a mod too, so cmod list prints its row, and its name sets the width of the columns.
const rowsOf = (listed: string) => listed.trimEnd().split('\n').map((line) => line.split(/ {2,}/)).filter(([name]) => name !== 'cmod-claude-code')

test('install <name>@<marketplace> installs that plugin through Claude Code, prints one line per step, and list shows it ready', async () => {
  const home = await marketplaceHome({ 'demo': modFiles('demo') })

  const installed = await cmod(home, 'install', 'demo@market')

  expect(installed.exitCode).toBe(0)
  expect(installed.stdout).toContain('✔ Installed demo@market into Claude Code\n')
  expect(installed.stdout).toContain('✔ demo 0.1.0 is ready\n  Start Claude Code to use demo. A session that is already running loads it once you press Reload in its Plugins changed toast.\n')
  expect(installed.stdout).not.toContain(claudeCodeLine)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain('plugin install demo@market --json\n')

  await servedAdapter(home)
  const listed = await cmod(home, 'list')

  expect(rowsOf(listed.stdout)).toEqual([['NAME', 'VERSION', 'STATE'], ['cmod@cmod', '0.1.0', 'enabled'], ['demo@market', '0.1.0', 'ready']])
})

test('install <path> of a marketplace with several mods names them, and installs the one named after the path', async () => {
  const home = await marketplaceHome({ 'demo': modFiles('demo'), other: modFiles('other') })
  const market = join(home, 'market')

  const asked = await cmod(home, 'install', market)

  expect(asked.exitCode).toBe(1)
  expect(asked.stderr).toBe(`cmod install: ${market} lists several plugins: demo, other. Name the one to install.\n`)

  const chosen = await cmod(home, 'install', market, 'other')

  expect(chosen.exitCode).toBe(0)
  expect(chosen.stdout).toContain('✔ Installed other@market into Claude Code\n')
  expect(chosen.stdout).toContain('✔ other 0.1.0 is ready\n')
})

test('install <path> of a marketplace with more than 10 plugins names the first 10 and counts the rest', async () => {
  const names = Array.from({ length: 12 }, (_, index) => `plugin-${index + 1}`)
  const home = await marketplaceHome(Object.fromEntries(names.map((name) => [name, plainFiles(name)])))
  const market = join(home, 'market')

  const asked = await cmod(home, 'install', market)

  expect(asked.exitCode).toBe(1)
  expect(asked.stderr).toBe(
    `cmod install: ${market} lists several plugins: plugin-1, plugin-2, plugin-3, plugin-4, plugin-5, plugin-6, plugin-7, plugin-8, plugin-9, plugin-10, and 2 more. Name the one to install.\n`,
  )
})

test('cmod install of a plugin with no cmod steps runs only claude plugin install', async () => {
  const home = await marketplaceHome({ plain: plainFiles('plain') })

  const result = await cmod(home, 'install', 'plain@market')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ Installed plain@market into Claude Code\n')
  expect(await claudeChanges(home)).toBe('plugin marketplace list --json\nplugin install plain@market --json\n')
  expect(await readdir(join(storeOf(home), 'records'))).toEqual(['cmod-claude-code.json'])
})

test('cmod install of a plain plugin from owner/repo adds the marketplace and installs it, nothing more', async () => {
  const home = await marketplaceHome({ plain: plainFiles('plain') })

  const result = await cmod(home, 'install', 'owner/market')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ Installed plain@market into Claude Code\n')
  expect(await claudeChanges(home)).toBe('plugin marketplace add owner/market\nplugin marketplace list --json\nplugin install plain@market --json\n')
  expect(await readdir(join(storeOf(home), 'records'))).toEqual(['cmod-claude-code.json'])
})

async function folderMarketHome(): Promise<{ home: string; market: string }> {
  const home = await temporaryHome()
  const copy = join(home, '.claude/plugins/cache/market/demo/0.1.0')
  const claude = claudeAnswering([{ id: 'demo@market', version: '0.1.0', scope: 'user', enabled: true, installPath: copy }]).replace('  "plugin "*) exit 1 ;;', '  "plugin install demo@market --json"|"plugin uninstall demo@market --json") echo \'{"outcome":"ok"}\' ;;\n  "plugin "*) exit 1 ;;')
  const files = modFiles('demo')
  await writeFiles(home, {
    'bin/claude': claude,
    'market/.claude-plugin/marketplace.json': JSON.stringify({ name: 'market', owner: { name: 'test' }, plugins: [{ name: 'demo', source: './demo' }] }),
    ...Object.fromEntries(Object.entries(files).flatMap(([path, text]) => [[`market/demo/${path}`, text], [`.claude/plugins/cache/market/demo/0.1.0/${path}`, text]])),
  })
  return { home, market: join(home, 'market') }
}

test("cmod install of a mod from a folder declares the folder's marketplace in its .claude/settings.local.json, so settings.json holds no path of this computer, and the cmod plugin from GitHub stays declared there", async () => {
  const { home, market } = await folderMarketHome()

  const result = await cmod(home, 'install', market)

  expect(result.exitCode).toBe(0)
  expect(await claudeCalls(home)).toContain(`plugin marketplace add ${market} --scope local\n`)
  expect(JSON.parse(await readFile(join(market, '.claude/settings.local.json'), 'utf8'))).toEqual({ extraKnownMarketplaces: { market: { source: { source: 'directory', path: market } } } })
  expect(JSON.parse(await readFile(join(home, '.claude/settings.json'), 'utf8'))).toEqual({ extraKnownMarketplaces: { cmod: { source: { source: 'github', repo: 'heyJordanParker/cmod' }, autoUpdate: true } } })
})

test("cmod install and cmod remove of a mod from a git checkout leave git status clean, because the folder's .claude/settings.local.json is excluded from git", async () => {
  const { home, market } = await folderMarketHome()
  const git = (...args: string[]) => spawned(['git', '-C', market, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { env: environment(home), stdout: 'pipe', stderr: 'ignore' })
  await git('init', '-q').exited
  await git('add', '.').exited
  await git('commit', '-q', '-m', 'mod').exited
  const status = async () => new Response(git('status', '--porcelain', '--untracked-files=all').stdout).text()

  expect((await cmod(home, 'install', market)).exitCode).toBe(0)
  expect(existsSync(join(market, '.claude/settings.local.json'))).toBe(true)
  expect(await status()).toBe('')
  await servedAdapter(home)

  expect((await cmod(home, 'remove', 'demo')).exitCode).toBe(0)
  expect(await status()).toBe('')
})

test('cmod install <name> of a plain plugin Claude Code already holds installs it through Claude Code, nothing more', async () => {
  const home = await marketplaceHome({ plain: plainFiles('plain') })
  expect((await cmod(home, 'install', 'plain@market')).exitCode).toBe(0)
  await claudeCalls(home)

  const result = await cmod(home, 'install', 'plain')

  expect(result.exitCode).toBe(0)
  expect(await claudeChanges(home)).toBe('plugin install plain@market --json\n')
  expect(await readdir(join(storeOf(home), 'records'))).toEqual(['cmod-claude-code.json'])
})

test('cmod remove of a plain plugin uninstalls it through Claude Code', async () => {
  const home = await marketplaceHome({ plain: plainFiles('plain') })
  expect((await cmod(home, 'install', 'plain@market')).exitCode).toBe(0)
  await claudeCalls(home)
  await servedAdapter(home)

  const result = await cmod(home, 'remove', 'plain')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ Uninstalled plain@market from Claude Code\n')
  expect(await claudeChanges(home)).toBe('plugin uninstall plain@market --json\n')
  expect(await readdir(join(storeOf(home), 'records'))).toEqual(['cmod-claude-code.json'])
})

test("cmod remove of one copy of a mod sets up the copy Claude Code still has, so the mod keeps its data and its uninstall step never runs", async () => {
  const files = {
    ...modFiles('demo'),
    'package.json': JSON.stringify({ name: 'demo', private: true, cmod: { install: './setup/install.sh', uninstall: './setup/uninstall.sh' } }),
    'setup/uninstall.sh': '#!/bin/sh\necho "uninstalled from $CMOD_PLUGIN_ROOT" >> "$HOME/uninstalls"\n',
  }
  const home = await marketplaceHome({ demo: files })
  const other = join(home, 'other/demo')
  await writeFiles(other, files)
  await writeFiles(home, { 'installed/demo@other': JSON.stringify({ id: 'demo@other', version: '0.1.0', scope: 'user', enabled: true, installPath: other }) })
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  const data = join(storeOf(home), 'data/demo')
  await writeFiles(data, { token: 'joined' })
  await servedAdapter(home)

  const result = await cmod(home, 'remove', 'demo@market')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ Uninstalled demo@market from Claude Code\n')
  expect(result.stdout).toContain('✔ demo 0.1.0 is ready')
  expect(await readFile(join(data, 'token'), 'utf8')).toBe('joined')
  expect(JSON.parse(await readFile(join(storeOf(home), 'records/demo.json'), 'utf8')).root).toBe(other)
  expect(existsSync(join(home, 'uninstalls'))).toBe(false)
})

test('cmod remove of the last copy of a mod runs its uninstall step and removes its data', async () => {
  const files = {
    ...modFiles('demo'),
    'package.json': JSON.stringify({ name: 'demo', private: true, cmod: { install: './setup/install.sh', uninstall: './setup/uninstall.sh' } }),
    'setup/uninstall.sh': '#!/bin/sh\necho "uninstalled from $CMOD_PLUGIN_ROOT" >> "$HOME/uninstalls"\n',
  }
  const home = await marketplaceHome({ demo: files })
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  await servedAdapter(home)

  const result = await cmod(home, 'remove', 'demo@market')

  expect(result.exitCode).toBe(0)
  expect(await readFile(join(home, 'uninstalls'), 'utf8')).toBe(`uninstalled from ${join(storeOf(home), 'uninstall/demo/root')}\n`)
  expect(existsSync(join(storeOf(home), 'data/demo'))).toBe(false)
  expect(existsSync(join(storeOf(home), 'records/demo.json'))).toBe(false)
})

test('cmod remove of a name Claude Code does not hold and cmod never set up points at cmod list', async () => {
  const home = await marketplaceHome({})
  await servedAdapter(home)

  const result = await cmod(home, 'remove', 'ghost')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toBe('cmod remove: ghost is neither installed nor set up. cmod list shows every plugin.\n')
})

test('a cmod command that changes the set of mods writes plugins-changed, then the store-changed stamp every session polls', async () => {
  const home = await marketplaceHome({ demo: modFiles('demo') })
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)

  const [marked, stamped] = await Promise.all(['plugins-changed', 'store-changed'].map(async (name) => (await stat(join(storeOf(home), name))).mtimeMs))

  expect(stamped).toBeGreaterThanOrEqual(marked ?? Infinity)
})

test('cmod disable and cmod enable turn a mod off and on through Claude Code, and keep its setup', async () => {
  const home = await marketplaceHome({ demo: modFiles('demo') })
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  await claudeCalls(home)
  await servedAdapter(home)

  const installed = await readFile(join(storeOf(home), 'plugins-changed'), 'utf8')

  const off = await cmod(home, 'disable', 'demo')
  const turnedOff = await readFile(join(storeOf(home), 'plugins-changed'), 'utf8')
  const on = await cmod(home, 'enable', 'demo@market')

  expect(turnedOff).not.toBe(installed)
  expect(await readFile(join(storeOf(home), 'plugins-changed'), 'utf8')).not.toBe(turnedOff)
  expect(off.exitCode).toBe(0)
  expect(off.stdout).toContain('✔ Turned demo@market off in Claude Code and every running session.\n')
  expect(on.stdout).toContain('✔ Turned demo@market on in Claude Code and every running session.\n')
  expect((await claudeCalls(home)).split('\n').filter((line) => line.startsWith('plugin disable') || line.startsWith('plugin enable'))).toEqual(['plugin disable demo@market --json', 'plugin enable demo@market --json'])
  expect(existsSync(join(storeOf(home), 'records/demo.json'))).toBe(true)
})

test('cmod options set sets one declared option through claude plugin configure, and refuses an option the plugin lacks', async () => {
  const files = { ...plainFiles('demo'), '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', userConfig: { branch: { type: 'string', title: 'Branch' } } }) }
  const home = await marketplaceHome({ demo: files })
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  await claudeCalls(home)

  const set = await cmod(home, 'options', 'set', 'demo', 'branch', 'release')
  const missing = await cmod(home, 'options', 'set', 'demo', 'colour', 'red')

  expect(set.stdout).toBe('Set branch for demo.\n')
  expect(JSON.parse(await readFile(join(home, 'configured-demo@market'), 'utf8'))).toEqual({ branch: 'release' })
  expect(missing.exitCode).toBe(1)
  expect(missing.stderr).toBe('cmod options: demo has no option colour. Its options are: branch.\n')
})

test('cmod options set sets an option of a linked mod by the id Claude Code lists it under, as Settings and the first-start questions do', async () => {
  const home = await marketplaceHome({})
  const checkout = join(home, 'Developer/linked')
  await writeFiles(home, {
    'Developer/linked/.claude-plugin/plugin.json': JSON.stringify({ name: 'linked', userConfig: { verbose: { type: 'boolean', title: 'Verbose' } } }),
    'installed/linked@inline': JSON.stringify({ id: 'linked@inline', version: '0.1.0', scope: 'session', enabled: true, installPath: checkout }),
  })

  const set = await cmod(home, 'options', 'set', 'linked', 'verbose', 'true')

  expect(set.stdout).toBe('Set verbose for linked.\n')
  expect(JSON.parse(await readFile(join(home, 'configured-linked@inline'), 'utf8'))).toEqual({ verbose: 'true' })
})

test('cmod disable of a name Claude Code does not hold points at cmod list', async () => {
  const home = await marketplaceHome({})
  await servedAdapter(home)

  const result = await cmod(home, 'disable', 'ghost')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toBe('cmod disable: No installed plugin is named ghost. cmod list shows the installed plugins.\n')
})

test('cmod update <name> of a plain plugin updates it through Claude Code, nothing more', async () => {
  const home = await marketplaceHome({ plain: plainFiles('plain') })
  expect((await cmod(home, 'install', 'plain@market')).exitCode).toBe(0)
  await claudeCalls(home)

  const result = await cmod(home, 'update', 'plain')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ Updated plain@market through Claude Code\n')
  expect(await claudeChanges(home)).toBe('plugin update plain@market --scope user --json\n')
})

test('a cmod serve that stops while it updates a plugin for the mods that need it exits within 5 s of its stop, and stops the update, as a systemd unit in ExecStop starts no new work', async () => {
  const home = await marketplaceHome({})
  const copy = (id: string, version: string) => JSON.stringify({ id, version, scope: 'user', enabled: true, installPath: join(home, id) })
  await writeFiles(home, {
    'claude-update-hangs': '',
    '.claude/plugins/installed_plugins.json': '{}',
    'plain@market/.claude-plugin/plugin.json': JSON.stringify({ name: 'plain', version: '0.1.0' }),
    'plain@other/.claude-plugin/plugin.json': JSON.stringify({ name: 'plain', version: '0.2.0' }),
    'available/plain@market': copy('plain@market', '0.1.0'),
    'installed/plain@market': copy('plain@market', '0.1.0'),
    'available/plain@other': copy('plain@other', '0.2.0'),
    'installed/plain@other': copy('plain@other', '0.2.0'),
  })
  const { serving } = await servedChanges(home)
  await updateStarted(home)

  const stoppedAt = Date.now()
  serving.child.kill('SIGTERM')
  const { exitCode, stderr } = await serving.done

  const updater = Number(readFileSync(join(home, 'claude-update-parent'), 'utf8'))
  const isUpdaterRunning = Bun.spawnSync(['/bin/kill', '-0', String(updater)]).exitCode === 0

  Bun.spawnSync(['/bin/kill', readFileSync(join(home, 'claude-update-pid'), 'utf8').trim()])

  expect([exitCode, Date.now() - stoppedAt < 8000, isUpdaterRunning]).toEqual([0, true, false])
  expect(stderr).not.toContain('did not update plain')
})

test('one cmod serve updates a plugin two marketplaces hold at different versions once, and records for every session which mods stay off, so no session lists the plugins itself', async () => {
  const home = await marketplaceHome({})
  const copy = (id: string, version: string) => JSON.stringify({ id, version, scope: 'user', enabled: true, installPath: join(home, id) })
  await writeFiles(home, {
    'plain@market/.claude-plugin/plugin.json': JSON.stringify({ name: 'plain', version: '0.1.0' }),
    'plain@other/.claude-plugin/plugin.json': JSON.stringify({ name: 'plain', version: '0.2.0' }),
    'available/plain@market': copy('plain@market', '0.1.0'),
    'installed/plain@market': copy('plain@market', '0.1.0'),
    'available/plain@other': copy('plain@other', '0.2.0'),
    'installed/plain@other': copy('plain@other', '0.2.0'),
  })
  await mkdir(join(home, '.claude/plugins'), { recursive: true })
  const serve = await servedChanges(home)
  const offChanged = await serve.listen('cmod/Store', { part: 'pluginsOff' })
  await writeFiles(home, { '.claude/plugins/installed_plugins.json': '{}' })

  expect(await offChanged()).toEqual({ part: 'pluginsOff' })
  expect((await claudeCalls(home)).split('\n').filter((line) => line.startsWith('plugin update'))).toEqual(['plugin update plain@market --scope user --json', 'plugin update plain@other --scope user --json'])
  expect(JSON.parse(await readFile(join(home, '.local/share/cmod/plugins-off.json'), 'utf8'))).toEqual({ reason: '[[],[["plain",["0.1.0","0.2.0"]]]]', off: [] })
})

test('cmod update cmod updates every copy of the cmod plugin, and sets up no hotkeys the cmod plugin binds itself', async () => {
  const home = await marketplaceHome({})
  const copy = (id: string) => JSON.stringify({ id, version: '4.0.0', scope: 'user', enabled: true, installPath: join(home, 'cmod-plugin') })
  await writeFiles(home, {
    'cmod-plugin/.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '4.0.0' }),
    'cmod-plugin/package.json': JSON.stringify({ name: 'cmod', cmod: { hotkeys: { sidebar: { title: 'Show or hide the Sidebar', default: 'ctrl+q' } } } }),
    'cmod-plugin/setup/bootstrap.sh': bootstrap,
    'available/cmod@cmod': copy('cmod@cmod'),
    'installed/cmod@cmod': copy('cmod@cmod'),
    'available/cmod@market': copy('cmod@market'),
    'installed/cmod@market': copy('cmod@market'),
  })

  const result = await cmod(home, 'update', 'cmod')

  expect(result.exitCode).toBe(0)
  expect(await claudeChanges(home)).toBe('plugin update cmod@cmod --scope user --json\nplugin update cmod@market --scope user --json\n')
})

test('cmod update cmod hands the update to the cmod program it just downloaded, once, so that program updates the copies the older one could not reach', async () => {
  const home = await marketplaceHome({})
  const copy = (id: string) => JSON.stringify({ id, version: '4.0.0', scope: 'user', enabled: true, installPath: join(home, 'cmod-plugin') })
  await writeFiles(home, {
    'cmod-plugin/.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '4.0.0' }),
    'cmod-plugin/setup/bootstrap.sh': bootstrap,
    'cmod-plugin/cli/bin/cmod': '#!/bin/sh\necho "$* handed=$CMOD_UPDATE_HANDED" >> "$HOME/handed"\n',
    'available/cmod@cmod': copy('cmod@cmod'),
    'installed/cmod@cmod': copy('cmod@cmod'),
  })
  await chmod(join(home, 'cmod-plugin/cli/bin/cmod'), 0o755)

  const result = await cmod(home, 'update', 'cmod')

  expect([result.exitCode, result.stderr]).toEqual([0, ''])
  expect(await readFile(join(home, 'handed'), 'utf8')).toBe('update cmod handed=1\n')
})

test('cmod update cmod downloads the program of the newest cmod install only, and hands the update to it, when Claude Code leaves another install on an old version', async () => {
  const home = await marketplaceHome({})
  const install = (version: string, folder: string, scope: string, projectPath?: string) => ({ id: 'cmod@cmod', version, scope, ...(projectPath === undefined ? {} : { projectPath }), enabled: true, installPath: join(home, folder) })
  const before = [install('4.0.0', 'new', 'user'), install('3.0.0', 'old', 'project', join(home, 'work'))]
  const after = [install('5.0.0', 'new', 'user'), before[1]!]
  const files: Record<string, string> = { 'work/.keep': '', 'bin/claude': claudeAnswering(before, 'exit 1', after) }
  for (const folder of ['old', 'new']) {
    files[`${folder}/.claude-plugin/plugin.json`] = JSON.stringify({ name: 'cmod', version: folder === 'old' ? '3.0.0' : '5.0.0' })
    files[`${folder}/setup/bootstrap.sh`] = `#!/bin/sh\necho "${folder}" >> "$HOME/bootstraps"\necho "progress 1 1 cmod is installed"\n`
    files[`${folder}/cli/bin/cmod`] = `#!/bin/sh\necho "${folder}" >> "$HOME/handed"\n`
  }
  await writeFiles(home, files)
  await chmod(join(home, 'old/cli/bin/cmod'), 0o755)
  await chmod(join(home, 'new/cli/bin/cmod'), 0o755)

  const result = await cmod(home, 'update', 'cmod')

  expect([result.exitCode, result.stderr]).toEqual([0, ''])
  expect(await readFile(join(home, 'bootstraps'), 'utf8')).toBe('new\n')
  expect(await readFile(join(home, 'handed'), 'utf8')).toBe('new\n')
})

test('cmod update cmod downloads the cmod program of the updated plugin, so cmod serve moves to it without a session start', async () => {
  const home = await marketplaceHome({})

  const result = await cmod(home, 'update', 'cmod')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ cmod 0.1.0 is installed\n')
  expect(await readFile(join(home, 'bootstraps'), 'utf8')).toBe(`${join(home, 'setup/bootstrap.sh')}\n`)
})

test('cmod update cmod keeps the launcher the program link points at, the running version, and the two newest versions, and deletes the older ones', async () => {
  const home = await marketplaceHome({})
  const store = join(home, '.local/share/cmod')
  const program = (version: string) => ({ [`.local/share/cmod/bin/cmod/${version}/cmod`]: '#!/bin/sh\n' })
  await writeFiles(home, { ...program('0.0.1'), ...program('0.0.2'), ...program('0.0.3'), ...program(cmodVersion), '.local/share/cmod/bin/cmod/cmod': '#!/bin/sh\n' })
  await mkdir(join(store, 'programs'), { recursive: true })
  await symlink(join(store, 'bin/cmod/cmod'), join(store, 'programs/cmod'))

  const result = await cmod(home, 'update', 'cmod')

  expect(result.exitCode).toBe(0)
  expect((await readdir(join(store, 'bin/cmod'))).sort()).toEqual(['0.0.3', 'cmod', cmodVersion].sort())
  expect(await stat(await readlink(join(store, 'programs/cmod')))).toBeDefined()
})

test('cmod update cmod exits 1 and names the failure when the cmod program fails to download', async () => {
  const home = await marketplaceHome({})
  await writeFiles(home, { 'setup/bootstrap.sh': '#!/bin/sh\necho "cmod bootstrap: the download of cmod 0.1.0 failed" >&2\nexit 1\n' })

  const result = await cmod(home, 'update', 'cmod')

  expect(result.exitCode).toBe(1)
  expect(result.stdout).toContain('✔ Updated cmod@cmod through Claude Code\n')
  expect(result.stdout).toContain('cmod bootstrap: the download of cmod 0.1.0 failed')
})

test('cmod update updates every plugin Claude Code holds, and checks the setup of the mods only', async () => {
  const home = await marketplaceHome({ plain: plainFiles('plain'), 'demo': modFiles('demo') })
  expect((await cmod(home, 'install', 'plain@market')).exitCode).toBe(0)
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  await claudeCalls(home)

  const result = await cmod(home, 'update')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ demo 0.1.0 is already set up\n')
  expect(result.stdout).not.toContain('plain 0.1.0')
  expect(await claudeChanges(home)).toBe('plugin update cmod@cmod --scope user --json\nplugin update demo@market --scope user --json\nplugin update plain@market --scope user --json\nplugin install cmod@cmod --json\n')
  expect(existsSync(join(storeOf(home), 'records/plain.json'))).toBe(false)
})

test('cmod update of two mods installs the cmod plugin once', async () => {
  const home = await marketplaceHome({ 'demo': modFiles('demo'), other: modFiles('other') })
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  expect((await cmod(home, 'install', 'other@market')).exitCode).toBe(0)
  await claudeCalls(home)

  const result = await cmod(home, 'update')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ demo 0.1.0 is already set up\n')
  expect(result.stdout).toContain('✔ other 0.1.0 is already set up\n')
  expect(await claudeChanges(home)).toBe('plugin update cmod@cmod --scope user --json\nplugin update demo@market --scope user --json\nplugin update other@market --scope user --json\nplugin install cmod@cmod --json\n')
})

test('cmod update updates a plugin installed for the user and for a project in both, from its own folder, and names an install whose folder is gone', async () => {
  const home = await temporaryHome()
  const project = join(home, 'project')
  const install = (version: string, scope: string, projectPath?: string) => ({ id: 'plain@market', version, scope, ...(projectPath === undefined ? {} : { projectPath }), enabled: true, installPath: join(home, `cache/plain/${version}`) })
  const before = [install('1.0.0', 'project', project), install('1.0.0', 'user'), install('1.0.0', 'local', join(home, 'gone'))]
  const after = [install('2.0.0', 'project', project), install('2.0.0', 'user'), before[2]!]
  await writeFiles(home, {
    'project/.keep': '',
    'bin/claude': claudeAnswering(before, 'exit 1', after).replace('echo "$*" >> "$HOME/claude-calls"', 'echo "$*" >> "$HOME/claude-calls"\ncase "$1" in plugin) [ "$2" = update ] && echo "$PWD" >> "$HOME/claude-folders" ;; esac'),
  })

  const result = await cmod(home, 'update', 'plain')

  expect([result.exitCode, result.stderr]).toEqual([0, ''])
  expect(result.stdout).not.toContain('not on PATH')
  expect(result.stdout).toContain(`✔ Updated plain@market through Claude Code\n`)
  expect(result.stdout).toContain(`plain@market is installed for ${join(home, 'gone')}, a folder this computer no longer has`)
  expect((await claudeCalls(home)).split('\n').filter((line) => line.startsWith('plugin update'))).toEqual(['plugin update plain@market --scope project --json', 'plugin update plain@market --scope user --json'])
  const folders = (await readFile(join(home, 'claude-folders'), 'utf8')).trimEnd().split('\n')
  expect(folders[0]).toEndWith('/project')
  expect(folders[1]).not.toEndWith('/project')
})

test("cmod update updates a plugin once where each folder's copy is listed after the person's, as Claude Code loads none of them", async () => {
  const home = await temporaryHome()
  const install = (version: string, scope: string, projectPath?: string) => ({ id: 'plain@market', version, scope, ...(projectPath === undefined ? {} : { projectPath }), enabled: true, installPath: join(home, `cache/plain/${version}`) })
  const folderCopies = ['1.0.0', '1.0.0', '3.0.0'].map((version, at) => install(version, 'local', join(home, `project-${at}`)))
  await writeFiles(home, {
    'project-0/.keep': '',
    'project-1/.keep': '',
    'project-2/.keep': '',
    'bin/claude': claudeAnswering([install('1.0.0', 'user'), ...folderCopies], 'exit 1', [install('2.0.0', 'user'), ...folderCopies]),
  })

  const result = await cmod(home, 'update', 'plain')

  expect([result.exitCode, result.stderr]).toEqual([0, ''])
  expect((await claudeCalls(home)).split('\n').filter((line) => line.startsWith('plugin update'))).toEqual(['plugin update plain@market --scope user --json'])
  expect(result.stdout).toContain(`plain@market for ${join(home, 'project-0')} keeps 1.0.0, because Claude Code loads the copy installed for every project there`)
})

test('cmod update with no name updates the mods after a plugin whose update fails, and exits 1', async () => {
  const home = await marketplaceHome({ archived: plainFiles('archived'), 'demo': modFiles('demo') })
  expect((await cmod(home, 'install', 'archived@market')).exitCode).toBe(0)
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  await rm(join(home, 'available/archived@market'))
  await claudeCalls(home)

  const result = await cmod(home, 'update')

  expect(result.exitCode).toBe(1)
  expect(result.stdout).toContain('✘ claude plugin update archived@market failed: archived@market is in no marketplace Claude Code has\n')
  expect(result.stdout).toContain('✔ Updated demo@market through Claude Code\n')
  expect(result.stdout).toContain('✔ demo 0.1.0 is already set up\n')
  expect(await claudeChanges(home)).toBe('plugin update archived@market --scope user --json\nplugin update cmod@cmod --scope user --json\nplugin update demo@market --scope user --json\nplugin install cmod@cmod --json\n')
})

test('cmod update of a plugin whose new version adds steps installs the cmod plugin and sets it up', async () => {
  const home = await marketplaceHome({ demo: plainFiles('demo') })
  expect((await cmod(home, 'install', 'demo@market')).exitCode).toBe(0)
  await rm(join(home, 'installed/cmod@cmod'))
  await writeFiles(home, {
    'market/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
    'market/demo/package.json': JSON.stringify({ name: 'demo', private: true, cmod: { install: './setup/install.sh' } }),
    'market/demo/setup/install.sh': '#!/bin/sh\necho ran >> "$CMOD_DATA/runs"\n',
    'available/demo@market': JSON.stringify({ id: 'demo@market', version: '0.2.0', scope: 'user', enabled: true, installPath: join(home, 'market/demo') }),
  })
  await claudeCalls(home)

  const result = await cmod(home, 'update', 'demo')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ Installed cmod@cmod into Claude Code\n')
  expect(result.stdout).toContain('✔ demo 0.2.0 is ready\n  Start Claude Code to use demo. In a session that is already open, run /reload-plugins once, so it loads the cmod plugin and demo.\n')
  expect(await readFile(join(storeOf(home), 'data/demo/runs'), 'utf8')).toBe('ran\n')
  expect(await claudeChanges(home)).toBe('plugin update demo@market --scope user --json\nplugin marketplace add heyJordanParker/cmod\nplugin marketplace list --json\nplugin install cmod@cmod --json\n')
})

test('installing the cmod plugin turns on its updates, unless the person chose', async () => {
  const cmodMarket = { cmod: { source: { source: 'github', repo: 'heyJordanParker/cmod' }, installLocation: '/market/cmod' } }
  const home = await marketplaceHome({ demo: modFiles('demo') })
  await rm(join(home, 'installed/cmod@cmod'))
  await writeFiles(home, { '.claude/plugins/known_marketplaces.json': JSON.stringify(cmodMarket) })

  const result = await cmod(home, 'install', 'demo@market')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ cmod now updates automatically from the cmod marketplace. Turn it off in /plugin, Marketplaces.\n')
  expect(JSON.parse(await readFile(join(home, '.claude/settings.json'), 'utf8')).extraKnownMarketplaces).toEqual({ cmod: { source: { source: 'github', repo: 'heyJordanParker/cmod' }, autoUpdate: true } })

  const chosen = await marketplaceHome({})
  await writeFiles(chosen, { '.claude/plugins/known_marketplaces.json': JSON.stringify({ cmod: { ...cmodMarket.cmod, autoUpdate: false } }) })

  const kept = await cmod(chosen, 'update', 'cmod')

  expect(kept.exitCode).toBe(0)
  expect(kept.stdout).not.toContain('updates automatically')
  expect(existsSync(join(chosen, '.claude/settings.json'))).toBe(false)
})

test('cmod update cmod turns on the updates of the cmod marketplace', async () => {
  const home = await marketplaceHome({})
  await writeFiles(home, { '.claude/plugins/known_marketplaces.json': JSON.stringify({ cmod: { source: { source: 'github', repo: 'heyJordanParker/cmod' } } }) })

  const result = await cmod(home, 'update', 'cmod')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('✔ cmod now updates automatically from the cmod marketplace.')
  expect(JSON.parse(await readFile(join(home, '.claude/settings.json'), 'utf8')).extraKnownMarketplaces.cmod.autoUpdate).toBe(true)
})

test('cmod update with no name skips linked plugins', async () => {
  const home = await marketplaceHome({ plain: plainFiles('plain') })
  const checkout = join(home, 'Developer/linked')
  await writeFiles(home, {
    'Developer/linked/.claude-plugin/plugin.json': JSON.stringify({ name: 'linked' }),
    'installed/linked@inline': JSON.stringify({ id: 'linked@inline', version: '0.1.0', scope: 'session', enabled: true, installPath: checkout }),
  })
  expect((await cmod(home, 'install', 'plain@market')).exitCode).toBe(0)
  await claudeCalls(home)
  const linkedLine = `– linked@inline is linked from ${checkout}, so saving its files updates it.\n`

  const all = await cmod(home, 'update')

  expect(all.exitCode).toBe(0)
  expect(all.stdout).toContain(linkedLine)
  expect(await claudeChanges(home)).toBe('plugin update cmod@cmod --scope user --json\nplugin update plain@market --scope user --json\n')

  const named = await cmod(home, 'update', 'linked')

  expect(named.exitCode).toBe(0)
  expect(named.stdout).toBe(linkedLine)
  expect((await claudeCalls(home)).replaceAll('plugin list --json\n', '')).toBe('')
})

test('cmod list shows a plugin with no cmod steps as Claude Code holds it', async () => {
  const home = await marketplaceHome({ 'demo': stepFreeFiles('demo'), plain: plainFiles('plain') })
  await writeFiles(home, {
    'installed/demo@market': JSON.stringify({ id: 'demo@market', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'market/demo') }),
    'installed/plain@market': JSON.stringify({ id: 'plain@market', version: '2.0.0', scope: 'user', enabled: false, installPath: join(home, 'market/plain'), errors: ['hooks/hooks.json is not valid'] }),
  })

  await servedAdapter(home)
  const listed = await cmod(home, 'list')

  expect(listed.exitCode).toBe(0)
  expect(rowsOf(listed.stdout)).toEqual([['NAME', 'VERSION', 'STATE'], ['cmod@cmod', '0.1.0', 'enabled'], ['demo@market', '0.1.0', 'enabled'], ['plain@market', '2.0.0', 'disabled: hooks/hooks.json is not valid']])
  expect(await readdir(join(storeOf(home), 'records'))).toEqual(['cmod-claude-code.json'])
})

test('cmod list shows a plugin built into Claude Code as built in, and cmod update leaves it to Claude Code\'s own updates', async () => {
  const home = await marketplaceHome({ plain: plainFiles('plain') })
  await writeFiles(home, {
    'installed/plain@market': JSON.stringify({ id: 'plain@market', version: '2.0.0', scope: 'user', enabled: true, installPath: join(home, 'market/plain') }),
    'installed/cc-plugin-verbs@builtin': JSON.stringify({ id: 'cc-plugin-verbs@builtin', version: 'unknown', scope: 'user', enabled: true, displayName: 'Verbs' }),
    'installed/cc-plugin-privacy@builtin': JSON.stringify({ id: 'cc-plugin-privacy@builtin', version: 'unknown', scope: 'user', enabled: false, displayName: 'Privacy' }),
  })

  await servedAdapter(home)
  const listed = await cmod(home, 'list')
  const json = await cmod(home, 'list', '--json')
  await claudeCalls(home)
  const updated = await cmod(home, 'update')

  expect(listed.stdout).toContain('cc-plugin-privacy@builtin           built into Claude Code, disabled\ncc-plugin-verbs@builtin             built into Claude Code\n')
  expect(JSON.parse(json.stdout)).toContainEqual(expect.objectContaining({ name: 'cc-plugin-verbs@builtin', version: '', state: 'built into Claude Code', unsatisfied: [] }))
  expect(updated.exitCode).toBe(0)
  expect(updated.stdout).toContain('✔ Updated plain@market through Claude Code\n')
  expect(updated.stdout).not.toContain('@builtin')
  expect(await claudeCalls(home)).not.toContain('@builtin')
})

test('cmod list says why Claude Code turned a mod off, and --json names each dependency it needs newer', async () => {
  const home = await marketplaceHome({ 'demo': stepFreeFiles('demo') })
  const unmet = 'Requires "cmod@market" >=4.0.3, installed 4.0.2'
  await writeFiles(home, {
    'installed/demo@market': JSON.stringify({ id: 'demo@market', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'market/demo'), errors: [unmet], errorDetails: [{ type: 'dependency-version-unsatisfied', plugin: 'demo', dependency: 'cmod@market' }] }),
  })

  await servedAdapter(home)
  const listed = await cmod(home, 'list')
  const json = await cmod(home, 'list', '--json')

  expect(listed.stderr).toBe('')
  expect(json.stderr).toBe('')
  expect(rowsOf(listed.stdout)).toContainEqual(['demo@market', '0.1.0', `Claude Code turned it off: ${unmet}`])
  expect(JSON.parse(json.stdout)).toContainEqual(expect.objectContaining({ name: 'demo@market', version: '0.1.0', state: `Claude Code turned it off: ${unmet}`, unsatisfied: ['cmod@market'], folder: join(home, 'market/demo') }))
})

test('cmod list shows the cmod plugin ready when the cmod program is its version or newer, with no record', async () => {
  const home = await marketplaceHome({})
  const cmodPluginAt = (version: string) => ({
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version }),
    'package.json': JSON.stringify({ name: 'cmod', private: true, cmod: { program: 'cmod' } }),
  })
  await writeFiles(join(home, 'plugins/cmod'), cmodPluginAt(cmodVersion))
  await writeFiles(home, { 'installed/cmod@cmod': JSON.stringify({ id: 'cmod@cmod', version: cmodVersion, scope: 'user', enabled: true, installPath: join(home, 'plugins/cmod') }) })

  await servedAdapter(home)
  const current = await cmod(home, 'list')

  expect(rowsOf(current.stdout)).toEqual([['NAME', 'VERSION', 'STATE'], ['cmod@cmod', cmodVersion, 'ready']])

  await writeFiles(join(home, 'plugins/cmod'), cmodPluginAt('0.0.1'))
  await serveChanges(home).tell('cmod/Store', 'changed', ['plugins'])

  const ahead = await cmod(home, 'list')

  expect(rowsOf(ahead.stdout)).toEqual([['NAME', 'VERSION', 'STATE'], ['cmod@cmod', '0.0.1', 'ready']])

  await writeFiles(join(home, 'plugins/cmod'), cmodPluginAt('99.0.0'))
  await serveChanges(home).tell('cmod/Store', 'changed', ['plugins'])

  const behind = await cmod(home, 'list')

  expect(rowsOf(behind.stdout)).toEqual([['NAME', 'VERSION', 'STATE'], ['cmod@cmod', '99.0.0', `the cmod program is ${cmodVersion}: start a Claude Code session to fetch 99.0.0`]])
  expect(await readdir(join(storeOf(home), 'records'))).toEqual(['cmod-claude-code.json'])
})

async function pinnableHome(): Promise<{ home: string; env: Record<string, string>; releases: string }> {
  const home = await temporaryHome()
  const copy = join(home, 'cache/demo/1.2.0')
  const work = join(home, 'work')
  const git = (...args: string[]) => spawned(['git', '-C', work, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { stdout: 'ignore', stderr: 'ignore' }).exited
  await writeFiles(home, {
    'cache/demo/1.2.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '1.2.0', repository: 'https://github.com/owner/demo' }),
    'cache/pinned/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '1.0.0', repository: 'https://github.com/owner/demo' }),
    'claude-uninstalled': 'demo@cmod-releases\n',
    'bin/claude': claudeAnswering([
      ...cmodPluginListed,
      { id: 'demo@market', version: '1.2.0', scope: 'user', enabled: true, installPath: copy },
      { id: 'demo@cmod-releases', version: '1.0.0', scope: 'user', enabled: true, installPath: join(home, 'cache/pinned') },
    ]).replace('  "plugin "*) exit 1 ;;', '  "plugin disable demo@market --json"|"plugin enable demo@market --json") echo \'{"outcome":"ok"}\' ;;\n  "plugin "*) exit 1 ;;'),
  })
  expect(await spawned(['git', 'init', '-q', work]).exited).toBe(0)
  expect(await git('commit', '-q', '--allow-empty', '-m', 'release')).toBe(0)
  for (const tag of ['demo--v1.0.0', 'demo--v1.1.0', 'other--v9.9.9']) expect(await git('tag', tag)).toBe(0)
  const env = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${work}.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/owner/demo.git' }
  return { home, env, releases: join(home, '.local/share/cmod/releases') }
}

const releasesFile = (releases: string) => join(releases, '.claude-plugin/marketplace.json')

const demoEntry = (version: string) => ({ name: 'demo', description: 'demo', source: { source: 'url', url: 'https://github.com/owner/demo.git', ref: `demo--v${version}` } })

test('cmod install <mod>@<version> lists that release in the cmod-releases marketplace, installs it from there, and turns the other copy off', async () => {
  const { home, env, releases } = await pinnableHome()

  const installed = await cmodWith(home, env, 'install', 'demo@1.0.0')

  expect(installed.stderr).toBe('')
  expect(installed.exitCode).toBe(0)
  expect(installed.stdout).toContain('✔ Installed demo@cmod-releases into Claude Code')
  expect(JSON.parse(await readFile(releasesFile(releases), 'utf8')).plugins.filter((plugin: { name: string }) => plugin.name === 'demo')).toEqual([demoEntry('1.0.0')])
  const calls = await readFile(join(home, 'claude-calls'), 'utf8')
  expect(calls).toContain(`plugin marketplace add ${releases} --scope local\n`)
  expect(calls).toContain('plugin install demo@cmod-releases --json\n')
  expect(calls).toContain('plugin disable demo@market --json\n')
  expect(JSON.parse(await readFile(join(home, '.local/share/cmod/links.json'), 'utf8'))).toEqual({ marketplaces: {}, turnedOff: {}, releases: { demo: ['demo@market'] } })
})

test('cmod install <mod>@<version> while another release is pinned replaces the entry, updates the marketplace, and updates the pinned copy', async () => {
  const { home, env, releases } = await pinnableHome()
  expect((await cmodWith(home, env, 'install', 'demo@1.0.0')).exitCode).toBe(0)
  await writeFiles(home, { 'claude-calls': '' })

  const replaced = await cmodWith(home, env, 'install', 'demo@1.1.0')

  expect(replaced.stderr).toBe('')
  expect(replaced.exitCode).toBe(0)
  expect(JSON.parse(await readFile(releasesFile(releases), 'utf8')).plugins.filter((plugin: { name: string }) => plugin.name === 'demo')).toEqual([demoEntry('1.1.0')])
  const calls = await readFile(join(home, 'claude-calls'), 'utf8')
  expect(calls).toContain('plugin marketplace update cmod-releases\n')
  expect(calls).toContain('plugin update demo@cmod-releases --json\n')
  expect(calls).not.toContain('plugin install demo@cmod-releases')
})

test('cmod update <mod> uninstalls the pinned release, removes the cmod-releases marketplace, turns the recorded copy back on, and updates it', async () => {
  const { home, env, releases } = await pinnableHome()
  expect((await cmodWith(home, env, 'install', 'demo@1.0.0')).exitCode).toBe(0)
  await writeFiles(home, { 'claude-calls': '' })

  const updated = await cmodWith(home, env, 'update', 'demo')

  expect(updated.stderr).toBe('')
  expect(updated.exitCode).toBe(0)
  const calls = await readFile(join(home, 'claude-calls'), 'utf8')
  expect(calls).toContain('plugin uninstall demo@cmod-releases --json\n')
  expect(calls).toContain('plugin marketplace remove cmod-releases\n')
  expect(calls).toContain('plugin enable demo@market --json\n')
  expect(calls).toContain('plugin update demo@market --scope user --json\n')
  const steps = ['plugin uninstall demo@cmod-releases --json', 'plugin marketplace remove cmod-releases', 'plugin enable demo@market --json', 'plugin update demo@market --scope user --json']
  const reached = calls.split('\n').reduce((done, line) => (line === steps[done] ? done + 1 : done), 0)
  expect(reached).toBe(steps.length)
  expect(existsSync(releases)).toBe(false)
  expect(existsSync(join(home, '.local/share/cmod/links.json'))).toBe(false)
})

test('two cmod update <mod> started together both end on the mod\'s own copy, as when cmod serve updates it beside a person\'s command', async () => {
  const { home, env, releases } = await pinnableHome()
  expect((await cmodWith(home, env, 'install', 'demo@1.0.0')).exitCode).toBe(0)

  const updated = await Promise.all([cmodWith(home, env, 'update', 'demo'), cmodWith(home, env, 'update', 'demo')])

  expect(updated.map(({ exitCode, stderr }) => [exitCode, stderr])).toEqual([[0, ''], [0, '']])
  expect(existsSync(releases)).toBe(false)
})

test('cmod install <mod>@<version> of a version with no tag fails naming the versions the repository does tag, and installs nothing', async () => {
  const { home, env, releases } = await pinnableHome()

  const installed = await cmodWith(home, env, 'install', 'demo@9.9.9')

  expect(installed.exitCode).toBe(1)
  expect(installed.stderr).toContain('https://github.com/owner/demo.git has no tag demo--v9.9.9. It has the versions 1.0.0, 1.1.0.')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('plugin install')
  expect(existsSync(releases)).toBe(false)
})

test('cmod install <mod>@<version> of a mod with no repository says so and names the fix', async () => {
  const { home, env } = await pinnableHome()
  await writeFiles(home, { 'cache/demo/1.2.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '1.2.0' }) })

  const installed = await cmodWith(home, env, 'install', 'demo@1.0.0')

  expect(installed.exitCode).toBe(1)
  expect(installed.stderr).toContain('demo names no GitHub repository in its .claude-plugin/plugin.json')
  expect(installed.stderr).toContain('"repository"')
})

test('cmod install <mod>@<marketplace> still names a marketplace, because only digits and dots after the last @ are a version', async () => {
  const { home, env } = await pinnableHome()

  const installed = await cmodWith(home, env, 'install', 'demo@claude-modes')

  expect(installed.exitCode).toBe(1)
  expect(installed.stderr).toContain('Claude Code holds no plugin named demo@claude-modes')
})

const releasedCmod = (version: string, history: number) => `#!/bin/sh
case "$1" in
  --version) echo ${version} ;;
  index-version) echo '{"history":${history},"shards":${shardVersion}}' ;;
  *) echo "cmod ${version} ran $*" ;;
esac
`

function serveCmodRelease(version: string, history = indexVersion) {
  const build = `cmod-${process.platform}-${process.arch}`
  const program = releasedCmod(version, history)
  const files: Record<string, string> = { [`/v${version}/${build}`]: program, [`/v${version}/SHA256SUMS`]: `${new Bun.CryptoHasher('sha256').update(program).digest('hex')}  ${build}\n` }
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request) => {
      const file = files[new URL(request.url).pathname]
      return file === undefined ? new Response('Not Found', { status: 404 }) : new Response(file)
    },
  })
  return { env: { CMOD_DIST_SERVER: server.url.origin }, [Symbol.dispose]: () => server.stop(true) }
}

async function homeWithNewerCmod(): Promise<{ home: string; runs: () => string; held: string }> {
  const home = await marketplaceHome({})
  const bin = join(storeOf(home), 'bin/cmod')
  await writeFiles(bin, { [`${cmodVersion}/cmod`]: releasedCmod(cmodVersion, indexVersion), cmod: await readFile(join(import.meta.dir, '..', 'bin', 'cmod'), 'utf8') })
  for (const path of [`${cmodVersion}/cmod`, 'cmod']) await chmod(join(bin, path), 0o755)
  await mkdir(join(storeOf(home), 'programs'), { recursive: true })
  await symlink(join(bin, 'cmod'), join(storeOf(home), 'programs/cmod'))
  const runs = () => Bun.spawnSync([join(storeOf(home), 'programs/cmod'), '--version'], { env: { HOME: home, PATH: '/usr/bin:/bin' } }).stdout.toString().trim()
  return { home, runs, held: join(bin, 'held') }
}

test('cmod install cmod@<version> downloads that version and holds the computer on it, though a newer cmod is in the store, until cmod update cmod', async () => {
  const { home, runs } = await homeWithNewerCmod()
  using release = serveCmodRelease('34.2.0')

  const held = await cmodWith(home, release.env, 'install', 'cmod@34.2.0')

  expect(held.stdout).toContain('✔ cmod 34.2.0 runs on this computer until cmod update cmod.\n')
  expect([held.exitCode, runs()]).toEqual([0, '34.2.0'])
  const upd = await cmod(home, 'update', 'cmod')
  expect(upd.exitCode).toBe(0)
  expect(runs()).toBe(cmodVersion)
})

test('cmod install cmod@<version> of a version that cannot be held, or that cannot read the conversation index, changes nothing and names why', async () => {
  const { home, runs, held } = await homeWithNewerCmod()
  using release = serveCmodRelease('34.2.0', indexVersion - 1)

  const tooOld = await cmodWith(home, release.env, 'install', 'cmod@34.0.0')
  const olderIndex = await cmodWith(home, release.env, 'install', 'cmod@34.2.0')

  expect([tooOld.exitCode, tooOld.stderr]).toEqual([1, expect.stringContaining('cmod 34.0.0 ends itself when it sees a newer cmod, so this computer cannot run it. The oldest version it can go back to is 34.2.0.')])
  expect([olderIndex.exitCode, `${olderIndex.stdout}${olderIndex.stderr}`]).toEqual([1, expect.stringContaining(`cmod 34.2.0 reads conversation index version ${indexVersion - 1}, and cmod ${cmodVersion} writes version ${indexVersion}`)])
  expect([existsSync(held), runs()]).toEqual([false, cmodVersion])
})

test('cmod serve updates no cmod on a computer that holds one, because an update would end the hold, and updates the other plugins', async () => {
  const home = await marketplaceHome({})
  const copy = (id: string, version: string) => JSON.stringify({ id, version, scope: 'user', enabled: true, installPath: join(home, id) })
  await writeFiles(home, {
    ...Object.fromEntries(['cmod@other', 'plain@market', 'plain@other'].flatMap((id) => {
      const [name, market] = id.split('@') as [string, string]
      const version = market === 'other' ? '0.2.0' : '0.1.0'
      return [
        [`${id}/.claude-plugin/plugin.json`, JSON.stringify({ name, version })],
        [`available/${id}`, copy(id, version)],
        [`installed/${id}`, copy(id, version)],
      ]
    })),
    '.local/share/cmod/bin/cmod/held': '34.2.0\n',
  })
  await mkdir(join(home, '.claude/plugins'), { recursive: true })
  const serve = await servedChanges(home)
  const offChanged = await serve.listen('cmod/Store', { part: 'pluginsOff' })
  await writeFiles(home, { '.claude/plugins/installed_plugins.json': '{}' })

  expect(await offChanged()).toEqual({ part: 'pluginsOff' })
  expect((await claudeCalls(home)).split('\n').filter((line) => line.startsWith('plugin update'))).toEqual(['plugin update plain@market --scope user --json', 'plugin update plain@other --scope user --json'])
  expect(existsSync(join(storeOf(home), 'bin/cmod/held'))).toBe(true)
})
