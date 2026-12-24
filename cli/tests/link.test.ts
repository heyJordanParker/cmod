import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { chmod, lstat, mkdir, readdir, readFile, readlink, realpath, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { cmod, deleteTemporaryHomes, fourStepInstall, servedAdapter, spawned, spawningTestLimitMs, temporaryHome, writeFiles, writeLinked } from './cmod.js'
import { claudeAnswering, cmodPluginListed } from './fake-programs.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const settings = `{
  // a comment the person wrote
  "model": "opus",
  "env": {
    "FOO": "1"
  },
  "permissions": { "allow": ["Bash(ls)"] }
}
`

async function linkedHome(text: string): Promise<{ home: string; checkout: string; target: string; link: string }> {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'demo')
  const target = join(home, 'shared', 'settings.json')
  const link = join(home, '.claude', 'settings.json')
  await writeFiles(home, { 'shared/settings.json': text, 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })
  await mkdir(join(home, '.claude'))
  await symlink(target, link)
  return { home, checkout, target, link }
}

const published = { id: 'demo@market', version: '0.1.0', scope: 'user', enabled: true, installPath: '/demo' }

const claudeWithPublished = (installPath: string) => claudeAnswering([...cmodPluginListed, { ...published, installPath }]).replace(
  '  "plugin "*) exit 1 ;;',
  '  "plugin disable demo@market "*"--json"|"plugin enable demo@market "*"--json") echo \'{"outcome":"ok"}\' ;;\n  "plugin "*) exit 1 ;;',
)

const linkedMarketplace = (home: string) => join(home, 'Developer', '.claude-plugin', 'marketplace.json')

test("link lists the checkout in a marketplace in its parent folder beside the cmod plugin, excludes that file from the parent's git, installs it from there, and turns the published copy off, and unlink undoes each", async () => {
  const { home, checkout, target, link } = await linkedHome(settings)
  await writeFiles(home, { 'bin/claude': claudeWithPublished(join(home, 'cache/demo/0.1.0')), 'cache/demo/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })
  expect(await spawned(['git', 'init', '--quiet', join(home, 'Developer')]).exited).toBe(0)
  const excludes = join(home, 'Developer', '.git', 'info', 'exclude')
  const excludedBefore = await readFile(excludes, 'utf8')

  const linked = await cmod(home, 'link', checkout)

  expect(linked.exitCode).toBe(0)
  expect(linked.stdout).toContain('✔ Linked ~/Developer/demo as demo@Developer-linked')
  expect(JSON.parse(await readFile(linkedMarketplace(home), 'utf8'))).toEqual({
    name: 'Developer-linked',
    owner: { name: 'cmod link' },
    plugins: [
      { name: 'demo', source: './demo', description: 'demo' },
      { name: 'cmod', description: 'Claude Mod Manager: runs the uninstall step of each mod Claude Code removes', source: { source: 'url', url: 'https://github.com/heyJordanParker/cmod.git', ref: 'release' } },
    ],
  })
  expect(await readFile(excludes, 'utf8')).toBe(`${excludedBefore}/.claude-plugin/marketplace.json\n/.claude/settings.local.json\n`)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain(`plugin marketplace add ${join(home, 'Developer')} --scope local\nplugin list --json\nplugin install demo@Developer-linked --scope local --json\nplugin list --json\nplugin disable demo@market --scope local --json\n`)
  expect(JSON.parse(await readFile(join(home, '.local/share/cmod/links.json'), 'utf8'))).toEqual({ marketplaces: { 'Developer-linked': join(home, 'Developer') }, turnedOff: { demo: ['demo@market'] } })
  expect(await readFile(target, 'utf8')).toBe(settings)
  expect((await lstat(link)).isSymbolicLink()).toBe(true)
  await writeFiles(home, { 'claude-calls': '', 'Developer/demo/.claude/settings.local.json': '{\n  "enabledPlugins": {\n    "demo@Developer-linked": true,\n    "demo@market": false,\n    "other@market": true\n  }\n}\n' })

  const unlinked = await cmod(home, 'unlink', checkout)

  expect(unlinked.exitCode).toBe(0)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain('plugin uninstall demo@Developer-linked --scope local --json\nplugin list --json\nplugin marketplace remove Developer-linked\n')
  expect(JSON.parse(await readFile(join(checkout, '.claude/settings.local.json'), 'utf8'))).toEqual({ enabledPlugins: { 'demo@Developer-linked': true, 'other@market': true } })
  expect(existsSync(join(home, 'Developer', '.claude-plugin'))).toBe(false)
  expect(await readFile(join(home, 'Developer', '.claude', 'settings.local.json'), 'utf8')).toBe('{\n  "extraKnownMarketplaces": {}\n}\n')
  expect(await readFile(excludes, 'utf8')).toBe(`${excludedBefore}/.claude/settings.local.json\n`)
  expect(existsSync(join(home, '.local/share/cmod/links.json'))).toBe(false)
  expect(await readFile(target, 'utf8')).toBe(settings)
})

test('link installs the checkout and turns the published copy off only for the folder of the checkout, so every other session runs the release', async () => {
  const { home, checkout } = await linkedHome(settings)
  const claude = claudeWithPublished(join(home, 'cache/demo/0.1.0'))
  const logged = claude.replace('\n', '\ncase "$1" in plugin) case "$2" in install|disable|uninstall) echo "$* in $(pwd -P)" >> "$HOME/claude-folders" ;; esac ;; esac\n')
  await writeFiles(home, { 'bin/claude': logged, 'cache/demo/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })

  const linked = await cmod(home, 'link', checkout)
  const folders = (await readFile(join(home, 'claude-folders'), 'utf8')).trim().split('\n').filter((line) => line.includes('demo@'))

  expect(linked.exitCode).toBe(0)
  const real = await realpath(checkout)
  expect(folders).toEqual([`plugin install demo@Developer-linked --scope local --json in ${real}`, `plugin disable demo@market --scope local --json in ${real}`])
})

test('linking a checkout an older cmod installed for every session installs the checkout for its folder first, so the mod never leaves the machine and its uninstall step never runs, then uninstalls that copy and turns the published copy back on', async () => {
  const { home, checkout } = await linkedHome(settings)
  const claude = claudeAnswering([...cmodPluginListed, { ...published, installPath: join(home, 'cache/demo/0.1.0') }, { id: 'demo@Developer-linked', version: '0.1.0', scope: 'user', enabled: true, installPath: checkout }]).replace(
    '  "plugin "*) exit 1 ;;',
    '  "plugin disable demo@market "*"--json"|"plugin enable demo@market "*"--json") echo \'{"outcome":"ok"}\' ;;\n  "plugin "*) exit 1 ;;',
  )
  await writeFiles(home, { 'bin/claude': claude, 'cache/demo/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }), '.local/share/cmod/links.json': JSON.stringify({ marketplaces: { 'Developer-linked': join(home, 'Developer') }, turnedOff: { demo: ['demo@market'] } }) })

  const linked = await cmod(home, 'link', checkout)

  expect(linked.exitCode).toBe(0)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain('plugin install demo@Developer-linked --scope local --json\nplugin uninstall demo@Developer-linked --scope user --json\nplugin enable demo@market --json\n')
})

async function publishedAt(home: string, repository: string): Promise<void> {
  const bare = join(home, 'remote.git')
  const work = join(home, 'work')
  await writeFiles(work, { 'README.md': 'release\n' })
  const git = (...args: string[]) => spawned(['git', '-C', work, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { stdout: 'ignore', stderr: 'ignore' }).exited
  await spawned(['git', 'init', '-q', '--bare', bare]).exited
  await git('init', '-q')
  await git('add', '.')
  await git('commit', '-q', '-m', 'release')
  await git('push', '-q', bare, 'HEAD:refs/heads/release')
  await writeFiles(home, { '.gitconfig': `[url "${bare}"]\n\tinsteadOf = https://github.com/${repository}.git\n` })
}

const unpublished = () => claudeAnswering(cmodPluginListed)

const releasing = (home: string) =>
  claudeAnswering(cmodPluginListed, 'exit 1', [...cmodPluginListed, { id: 'demo@demo', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'cache/demo/0.1.0') }])
    .replace("grep -q '^plugin update '", "grep -q '^plugin install demo@demo '")
    .replace('  "plugin "*) exit 1 ;;', '  "plugin install demo@demo --json"|"plugin disable demo@demo "*"--json") echo \'{"outcome":"ok"}\' ;;\n  "plugin "*) exit 1 ;;')

test('link installs the published release for every session when the mod has one and no copy is installed, and turns it off for the checkout alone', async () => {
  const { home, checkout } = await linkedHome('{}\n')
  await writeFiles(home, { 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', repository: 'https://github.com/owner/demo' }), 'bin/claude': releasing(home) })
  await publishedAt(home, 'owner/demo')

  const linked = await cmod(home, 'link', checkout)

  expect([linked.stderr, linked.exitCode]).toEqual(['', 0])
  const calls = await readFile(join(home, 'claude-calls'), 'utf8')
  expect(calls).toContain('plugin install demo@Developer-linked --scope local --json\n')
  expect(calls).toContain('plugin marketplace add owner/demo\n')
  expect(calls).toContain('plugin install demo@demo --json\n')
  expect(calls).toContain('plugin install demo@demo --json\nplugin list --json\nplugin disable demo@demo --scope local --json\n')
  expect(calls).not.toContain('plugin install demo@Developer-linked --scope user')
  expect(linked.stdout).toContain('every other session keeps the installed release')
})

test('link keeps the checkout on for every session and says so when the mod publishes no release and no copy is installed', async () => {
  const { home, checkout } = await linkedHome('{}\n')
  await writeFiles(home, { 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', repository: 'https://github.com/owner/demo' }), 'bin/claude': unpublished() })

  const linked = await cmod(home, 'link', checkout)

  expect(linked.exitCode).toBe(0)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain('plugin install demo@Developer-linked --scope local --json\nplugin list --json\nplugin install demo@Developer-linked --scope user --json\n')
  expect(linked.stdout).toContain('demo publishes no release for other sessions to run, so every Claude Code session loads it from ~/Developer/demo.')
})

test('cmod update updates a copy a checkout turned on for its own folder in that folder, so the sessions working there leave the build they linked', async () => {
  const home = await temporaryHome()
  const app = join(home, 'app')
  const copy = (scope: string, version: string, projectPath?: string) => ({ id: 'demo@Developer-linked', version, scope, ...(projectPath === undefined ? {} : { projectPath }), enabled: true, installPath: join(home, 'cache', version) })
  await writeFiles(home, { 'app/.keep': '', 'bin/claude': claudeAnswering([copy('user', '1.0.0'), copy('local', '1.0.0', app)], 'exit 1', [copy('user', '1.1.0'), copy('local', '1.1.0', app)]) })

  const result = await cmod(home, 'update', 'demo')

  expect([result.exitCode, result.stderr]).toEqual([0, ''])
  expect((await readFile(join(home, 'claude-calls'), 'utf8')).split('\n').filter((line) => line.startsWith('plugin update'))).toEqual(['plugin update demo@Developer-linked --scope user --json', 'plugin update demo@Developer-linked --scope local --json'])
})

test("unlink sets up the installed copy cmod link turned off, so the mod keeps its data and its uninstall step never runs", async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer/demo')
  const copy = join(home, 'cache/demo/0.1.0')
  const modFiles = {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', cmod: { install: './setup/install.sh', uninstall: './setup/uninstall.sh' } }),
    'setup/install.sh': fourStepInstall,
    'setup/uninstall.sh': '#!/bin/sh\necho "uninstalled from $CMOD_PLUGIN_ROOT" >> "$HOME/uninstalls"\n',
  }
  await writeFiles(checkout, modFiles)
  await writeFiles(copy, modFiles)
  await writeFiles(home, { 'bin/claude': claudeWithPublished(copy) })
  const data = join(home, '.local/share/cmod/data/demo')
  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)
  await writeFiles(data, { token: 'joined' })

  const unlinked = await cmod(home, 'unlink', checkout)

  expect(unlinked.exitCode).toBe(0)
  expect(unlinked.stdout).toContain('✔ demo 0.1.0 is ready')
  expect(await readFile(join(data, 'runs'), 'utf8')).toBe(`ran in ${checkout} at 0.1.0\nran in ${copy} at 0.1.0\n`)
  expect(await readFile(join(data, 'token'), 'utf8')).toBe('joined')
  expect(JSON.parse(await readFile(join(home, '.local/share/cmod/records/demo.json'), 'utf8')).root).toBe(copy)
  expect(existsSync(join(home, 'uninstalls'))).toBe(false)
})

test("link keeps the installed copy's program beside the checkout's build, and unlink runs that program again with no download and deletes the build", async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer/hello-mod')
  const copy = join(home, 'cache/hello-mod/0.2.0')
  const modFiles = {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0', repository: 'http://127.0.0.1:9/owner/hello-mod' }),
    'package.json': JSON.stringify({ name: 'hello-mod', cmod: { program: 'hello', install: './setup/install.sh' } }),
    'setup/install.sh': '#!/bin/sh\necho "ran in $CMOD_PLUGIN_ROOT" >> "$CMOD_DATA/runs"\n',
  }
  const build = `mkdir -p dist && printf '#!/bin/sh\\necho hello from the checkout\\n' > dist/hello-${process.platform}-${process.arch}`
  await writeFiles(copy, modFiles)
  await writeFiles(checkout, { ...modFiles, 'cli/package.json': JSON.stringify({ name: 'hello', cmod: { build, output: 'dist' } }) })
  await writeFiles(home, {
    'bin/claude': claudeAnswering([...cmodPluginListed, { ...published, id: 'hello-mod@market', installPath: copy }]).replace(
      '  "plugin "*) exit 1 ;;',
      '  "plugin disable hello-mod@market "*"--json"|"plugin enable hello-mod@market "*"--json") echo \'{"outcome":"ok"}\' ;;\n  "plugin "*) exit 1 ;;',
    ),
    '.local/share/cmod/bin/hello/0.2.0/hello': '#!/bin/sh\necho hello from the release\n',
  })
  await chmod(join(home, '.local/share/cmod/bin/hello/0.2.0/hello'), 0o755)
  const programs = join(home, '.local/share/cmod/programs/hello')
  const released = join(home, '.local/share/cmod/bin/hello/0.2.0/hello')
  const built = `${released}.linked`
  const outputOf = async () => new Response(spawned([programs], { stdout: 'pipe' }).stdout).text()
  expect((await cmod(home, 'setup', copy)).exitCode).toBe(0)

  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)
  expect(await readlink(programs)).toBe(built)
  expect(await outputOf()).toBe('hello from the checkout\n')
  expect(await readFile(released, 'utf8')).toBe('#!/bin/sh\necho hello from the release\n')

  const unlinked = await cmod(home, 'unlink', checkout)

  expect(unlinked.exitCode).toBe(0)
  expect(unlinked.stdout).not.toContain('Downloading')
  expect(await readlink(programs)).toBe(released)
  expect(await outputOf()).toBe('hello from the release\n')
  expect(existsSync(built)).toBe(false)
  expect(await readFile(join(home, '.local/share/cmod/data/hello-mod/runs'), 'utf8')).toBe(`ran in ${copy}\nran in ${checkout}\nran in ${copy}\n`)
})

test("link declares its marketplace in the parent folder's .claude/settings.local.json, so the settings.json other computers share holds no path of this one, and unlink takes the declaration out", async () => {
  const shared = '{\n  "model": "opus",\n  "enabledPlugins": {\n    "other@market": true\n  }\n}\n'
  const { home, checkout, target } = await linkedHome(shared)
  const parent = join(home, 'Developer')
  const local = join(parent, '.claude', 'settings.local.json')

  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)

  expect(await readFile(target, 'utf8')).toBe(shared)
  expect(JSON.parse(await readFile(local, 'utf8'))).toEqual({ extraKnownMarketplaces: { 'Developer-linked': { source: { source: 'directory', path: parent } } } })
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain(`plugin marketplace add ${parent} --scope local\n`)

  expect((await cmod(home, 'unlink', checkout)).exitCode).toBe(0)

  expect(await readFile(target, 'utf8')).toBe(shared)
  expect(JSON.parse(await readFile(local, 'utf8'))).toEqual({ extraKnownMarketplaces: {} })
})

test('two checkouts in one folder share its marketplace, and unlinking one keeps the other listed', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'Developer/other/.claude-plugin/plugin.json': JSON.stringify({ name: 'other', version: '0.1.0' }),
  })

  expect((await cmod(home, 'link', join(home, 'Developer/demo'))).exitCode).toBe(0)
  expect((await cmod(home, 'link', join(home, 'Developer/other'))).exitCode).toBe(0)
  expect((await cmod(home, 'unlink', join(home, 'Developer/demo'))).exitCode).toBe(0)

  const listed = JSON.parse(await readFile(linkedMarketplace(home), 'utf8')) as { plugins: { name: string; source: unknown }[] }
  expect(listed.plugins.map((plugin) => [plugin.name, plugin.source])).toEqual([
    ['other', './other'],
    ['cmod', { source: 'url', url: 'https://github.com/heyJordanParker/cmod.git', ref: 'release' }],
  ])
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain('plugin uninstall demo@Developer-linked --scope local --json\nplugin marketplace update Developer-linked\n')
  expect((await cmod(home, 'unlink', join(home, 'Developer/demo'))).stderr).toBe('cmod unlink: ~/Developer/demo is not linked. cmod link links it.\n')
})

test('cmod update and cmod list name a linked install by its checkout, not the copy Claude Code keeps, and update leaves it to the saved files', async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer/demo')
  const installed = { id: 'demo@Developer-linked', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'cache/demo') }
  await writeFiles(home, { 'bin/claude': claudeAnswering([...cmodPluginListed, installed]), 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })
  await writeLinked(home, checkout)

  const updated = await cmod(home, 'update', 'demo')
  await servedAdapter(home)
  const listed = await cmod(home, 'list', '--json')

  expect(updated.exitCode).toBe(0)
  expect(updated.stdout).toBe(`– demo@Developer-linked is linked from ${checkout}, so saving its files updates it.\n`)
  expect(JSON.parse(listed.stdout)).toEqual([
    { name: 'cmod@cmod', version: '0.1.0', state: '/cmod is missing: run claude plugin update cmod@cmod', unsatisfied: [] },
    { name: 'demo@Developer-linked', version: '0.1.0', state: `linked from ${checkout}, enabled`, unsatisfied: [], folder: checkout },
  ])
})

test('cmod list --json names the folder each plugin runs from, and for each mod the folder its mod.dataFolder names', async () => {
  const home = await temporaryHome()
  const store = join(home, '.local/share/cmod')
  const published = join(home, 'cache/other/0.1.0')
  const checkout = join(home, 'Developer/demo')
  const plain = join(home, 'cache/plain/1.0.0')
  const modPackage = (name: string) => JSON.stringify({ name, cmod: { install: './setup/install.sh' } })
  await writeFiles(home, {
    'bin/claude': claudeAnswering([
      ...cmodPluginListed,
      { id: 'other@market', version: '0.1.0', scope: 'user', enabled: true, installPath: published },
      { id: 'demo@Developer-linked', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'cache/demo') },
      { id: 'plain@market', version: '1.0.0', scope: 'user', enabled: true, installPath: plain },
    ]),
    'cache/other/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'other', version: '0.1.0' }),
    'cache/other/0.1.0/package.json': modPackage('other'),
    'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'Developer/demo/package.json': modPackage('demo'),
    'cache/plain/1.0.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'plain', version: '1.0.0' }),
    '.local/share/cmod/records/gone.json': JSON.stringify({ name: 'gone', version: '0.2.0', root: join(home, 'cache/gone'), installedAt: '2026-10-30T10:00:00.000Z', scriptsSha256: '', uninstall: null, program: null, keys: {} }),
  })
  await writeLinked(home, checkout)

  await servedAdapter(home)
  const listed = await cmod(home, 'list', '--json')

  expect(listed.exitCode).toBe(0)
  expect(JSON.parse(listed.stdout)).toEqual([
    { name: 'cmod@cmod', version: '0.1.0', state: '/cmod is missing: run claude plugin update cmod@cmod', unsatisfied: [] },
    { name: 'other@market', version: '0.1.0', state: `not set up: run cmod setup ${published}`, unsatisfied: [], folder: published, dataFolder: join(store, 'data/other') },
    { name: 'demo@Developer-linked', version: '0.1.0', state: `linked from ${checkout}, not set up: run cmod setup ${checkout}`, unsatisfied: [], folder: checkout, dataFolder: join(store, 'data/demo') },
    { name: 'plain@market', version: '1.0.0', state: 'enabled', unsatisfied: [], folder: plain },
    { name: 'gone', version: '0.2.0', state: 'removed: run cmod teardown gone', unsatisfied: [], dataFolder: join(store, 'data/gone') },
  ])
})

test('cmod enable of a linked mod refuses, so it never turns on the published copy cmod link turned off', async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer/demo')
  const listed = [{ ...published, enabled: false }, { id: 'demo@Developer-linked', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'cache/demo') }]
  await writeFiles(home, { 'bin/claude': claudeAnswering(listed), 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })
  await writeLinked(home, checkout)
  await servedAdapter(home)

  const enabled = await cmod(home, 'enable', 'demo')

  expect(enabled.exitCode).toBe(1)
  expect(enabled.stderr).toBe(`cmod enable: demo@Developer-linked is linked from ${checkout}, so Claude Code loads it in the sessions that work in its folder. cmod unlink stops loading it.\n`)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toBe('plugin list --json\n')
})

test('link refuses a folder whose marketplace.json cmod did not write, and leaves that file as it was', async () => {
  const home = await temporaryHome()
  const release = JSON.stringify({ name: 'other', owner: { name: 'owner' }, plugins: [] })
  await writeFiles(home, { 'Developer/.claude-plugin/marketplace.json': release, 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })

  const linked = await cmod(home, 'link', join(home, 'Developer/demo'))

  expect(linked.exitCode).toBe(1)
  expect(linked.stderr).toBe('cmod link: ~/Developer/.claude-plugin/marketplace.json is a marketplace cmod did not write, so cmod cannot list demo beside it. Move ~/Developer/demo into a folder with no .claude-plugin/marketplace.json, then run cmod link again.\n')
  expect(await readFile(join(home, 'Developer/.claude-plugin/marketplace.json'), 'utf8')).toBe(release)
})

test('link keeps the checkout\'s own committed marketplace.json as it was', async () => {
  const home = await temporaryHome()
  const release = JSON.stringify({ name: 'demo', owner: { name: 'owner' }, plugins: [{ name: 'demo', source: { source: 'archive', url: 'https://example.com/demo.zip' } }] })
  await writeFiles(home, { 'Developer/demo/.claude-plugin/marketplace.json': release, 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })

  expect((await cmod(home, 'link', join(home, 'Developer/demo'))).exitCode).toBe(0)
  expect(await readFile(join(home, 'Developer/demo/.claude-plugin/marketplace.json'), 'utf8')).toBe(release)
  expect(existsSync(linkedMarketplace(home))).toBe(true)
})

test('cmod setup links each folder an older cmod put in CLAUDE_CODE_PLUGIN_DIRS as a marketplace, takes it out of the list, and keeps a folder it cannot link with its error', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    '.claude/settings.json': JSON.stringify({ env: { FOO: '1', CLAUDE_CODE_PLUGIN_DIRS: '~/Developer/demo:~/Developer/missing', CLAUDE_CODE_PLUGIN_DIR_WATCH: 'false' } }),
    'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
  })

  const setUp = await cmod(home, 'setup', join(home, 'Developer/demo'))

  expect(setUp.exitCode).toBe(0)
  expect(JSON.parse(await readFile(join(home, '.claude/settings.json'), 'utf8'))).toEqual({ env: { FOO: '1', CLAUDE_CODE_PLUGIN_DIRS: '~/Developer/missing', CLAUDE_CODE_PLUGIN_DIR_WATCH: 'false' } })
  expect(setUp.stderr).toBe(`cmod kept ~/Developer/missing in CLAUDE_CODE_PLUGIN_DIRS, because linking it as a marketplace failed: ${join(home, 'Developer/missing')} does not exist.\n`)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain(`plugin marketplace add ${join(home, 'Developer')} --scope local\nplugin list --json\nplugin install demo@Developer-linked --scope local --json\n`)
  expect(JSON.parse(await readFile(linkedMarketplace(home), 'utf8')).plugins[0]).toEqual({ name: 'demo', source: './demo', description: 'demo' })
})

test('link builds the program cli/ declares into the store and points ~/.local/bin at it, and unlink removes both', async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'hello-mod')
  const build = `mkdir -p dist && printf '#!/bin/sh\\necho hello from the build\\n' > dist/hello-${process.platform}-${process.arch}`
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.3.0' }),
    'cli/package.json': JSON.stringify({ name: 'hello', cmod: { build, output: 'dist' } }),
  })
  const entry = join(home, '.local/bin/hello')
  const target = join(home, '.local/share/cmod/bin/hello/0.3.0/hello.linked')

  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)
  expect(await readlink(entry)).toBe(target)
  expect(await new Response(spawned([entry], { stdout: 'pipe' }).stdout).text()).toBe('hello from the build\n')

  expect((await cmod(home, 'unlink', checkout)).exitCode).toBe(0)
  expect(existsSync(entry)).toBe(false)
  expect(existsSync(join(home, '.local/share/cmod/bin/hello'))).toBe(false)
})

test('link asks the build for this machine alone in CMOD_MACHINES', async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'hello-mod')
  const build = 'mkdir -p dist && echo "$CMOD_MACHINES" > "$HOME/machines" && for machine in $CMOD_MACHINES; do printf "#!/bin/sh\\necho hello\\n" > dist/hello-$machine; done'
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.3.0' }),
    'cli/package.json': JSON.stringify({ name: 'hello', cmod: { build, output: 'dist' } }),
  })

  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)
  expect(await readFile(join(home, 'machines'), 'utf8')).toBe(`${process.platform}-${process.arch}\n`)
  expect(await readdir(join(checkout, 'cli/dist'))).toEqual([`hello-${process.platform}-${process.arch}`])
})

test("two builds of one checkout take turns, so one never clears the other's output", async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'hello-mod')
  const build = 'echo start >> "$HOME/builds" && rm -rf dist && mkdir dist && sleep 1 && for machine in $CMOD_MACHINES; do printf "#!/bin/sh\\necho hello\\n" > dist/hello-$machine; done && echo end >> "$HOME/builds"'
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.3.0' }),
    'cli/package.json': JSON.stringify({ name: 'hello', cmod: { build, output: 'dist' } }),
  })

  const linked = await Promise.all([cmod(home, 'link', checkout), cmod(home, 'link', checkout)])

  expect(linked.map((each) => each.exitCode)).toEqual([0, 0])
  expect(await readFile(join(home, 'builds'), 'utf8')).toBe('start\nend\nstart\nend\n')
})

test('link names a Rust program by its one [[bin]], not by its package', async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'demo')
  const build = `mkdir -p dist && printf '#!/bin/sh\\necho greeted by cargo\\n' > dist/demo-binary-${process.platform}-${process.arch}`
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.3.0' }),
    'cli/Cargo.toml': `[package]\nname = "demo-crate"\nversion = "0.3.0"\n\n[package.metadata.cmod]\nbuild = "${build.replaceAll('\\', '\\\\')}"\noutput = "dist"\n\n[[bin]]\nname = "demo-binary"\npath = "src/main.rs"\n`,
  })

  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)
  expect(await new Response(spawned([join(home, '.local/bin/demo-binary')], { stdout: 'pipe' }).stdout).text()).toBe('greeted by cargo\n')
  expect(existsSync(join(home, '.local/bin/demo-crate'))).toBe(false)
})

test("a build runs in the person's login shell, so it finds a tool only their profile puts on PATH, as cmod serve's service PATH lacks ~/.bun/bin", async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'hello-mod')
  const profile = 'export PATH="$HOME/.toolchain/bin:$PATH"\n'
  await writeFiles(home, { '.zprofile': profile, '.bash_profile': profile, '.profile': profile, '.config/fish/config.fish': 'set -x PATH $HOME/.toolchain/bin $PATH\n' })
  await writeFiles(home, { '.toolchain/bin/hello-build': `#!/bin/sh\nmkdir -p dist && printf '#!/bin/sh\\necho built by the profile toolchain\\n' > dist/hello-${process.platform}-${process.arch}\n` })
  await chmod(join(home, '.toolchain/bin/hello-build'), 0o755)
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.3.0' }),
    'cli/package.json': JSON.stringify({ name: 'hello', cmod: { build: 'hello-build', output: 'dist' } }),
  })

  const result = await cmod(home, 'link', checkout)

  expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({ exitCode: 0, stderr: '' })
  expect(await new Response(spawned([join(home, '.local/bin/hello')], { stdout: 'pipe' }).stdout).text()).toBe('built by the profile toolchain\n')
})

test('a failed build shows one sentence that ends with one period', async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'hello-mod')
  const build = 'echo "make: no rule for dist?" >&2; exit 2'
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.3.0' }),
    'cli/package.json': JSON.stringify({ name: 'hello', cmod: { build, output: 'dist' } }),
  })

  const result = await cmod(home, 'link', checkout)

  expect(result.exitCode).toBe(1)
  expect(result.stdout).toContain('✘ Could not build hello\n')
  expect(result.stderr).toBe(`cmod link: Building hello with "${build}" exited 2: make: no rule for dist. Fix the build in ~/Developer/hello-mod/cli, then save a file there or run the command again.\n`)
})

test("a failed build reports the compiler's error that make's summary line follows, in its last five lines of output", async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'hello-mod')
  const lines = ['compiling 1', 'compiling 2', 'compiling 3', '# example.com/demo', './main.go:12:9: undefined: value', 'make: *** [dist/demo] Error 1']
  const build = `${lines.map((line) => `echo '${line}' >&2`).join('; ')}; exit 2`
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.3.0' }),
    'cli/package.json': JSON.stringify({ name: 'hello', cmod: { build, output: 'dist' } }),
  })

  const result = await cmod(home, 'link', checkout)

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toBe(`cmod link: Building hello with "${build}" exited 2: ${lines.slice(1).join('\n')}. Fix the build in ~/Developer/hello-mod/cli, then save a file there or run the command again.\n`)
})

test('link installs the cmod plugin through Claude Code when claude plugin list lacks it', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': claudeAnswering([]), 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })

  const linked = await cmod(home, 'link', join(home, 'Developer/demo'))

  expect(linked.exitCode).toBe(0)
  expect(linked.stdout).toContain('✔ Installed cmod@cmod')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toStartWith('plugin list --json\nplugin marketplace list --json\nplugin marketplace add heyJordanParker/cmod\nplugin install cmod@cmod --json\nplugin marketplace list --json\n')
})

test('link installs a listed cmod plugin again, so one Claude Code pulled in as a dependency stays installed on its own', async () => {
  const home = await temporaryHome()
  const dependency = [{ id: 'cmod@hello-market', version: '0.1.0', scope: 'user', enabled: true, installPath: '/cmod' }]
  await writeFiles(home, { 'bin/claude': claudeAnswering(dependency), 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })

  const linked = await cmod(home, 'link', join(home, 'Developer/demo'))

  expect(linked.exitCode).toBe(0)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toStartWith('plugin list --json\nplugin install cmod@hello-market --json\nplugin marketplace list --json\n')
})

test('link installs no cmod plugin when a linked cmod checkout provides it', async () => {
  const home = await temporaryHome()
  const checkout = [{ id: 'cmod@inline', version: '0.1.0', scope: 'session', enabled: true, installPath: join(home, 'Developer/cmod') }]
  await writeFiles(home, {
    'bin/claude': claudeAnswering(checkout),
    'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
  })

  const linked = await cmod(home, 'link', join(home, 'Developer/demo'))

  expect(linked.exitCode).toBe(0)
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toStartWith('plugin list --json\nplugin marketplace list --json\n')
})

const claudeConfiguring = claudeAnswering(cmodPluginListed).replace('  "plugin "*) exit 1 ;;', '  "plugin configure demo@Developer-linked --values-stdin --json") cat > "$HOME/configured" ;;\n  "plugin "*) exit 1 ;;')

test('link --option sets each option through claude plugin configure', async () => {
  const home = await temporaryHome()
  const userConfig = { branch: { type: 'string', title: 'Branch', description: '' }, interval: { type: 'number', title: 'Interval', description: '' } }
  await writeFiles(home, { 'bin/claude': claudeConfiguring, 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', userConfig }) })

  const linked = await cmod(home, 'link', join(home, 'Developer/demo'), '--option', 'branch=main', '--option', 'interval=30')

  expect(linked.exitCode).toBe(0)
  expect(linked.stdout).toContain('✔ Set branch, interval for demo@Developer-linked')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).toContain('plugin configure demo@Developer-linked --values-stdin --json\n')
  expect(JSON.parse(await readFile(join(home, 'configured'), 'utf8'))).toEqual({ branch: 'main', interval: '30' })
})

test('link --option names the options a mod has when the key is not one of them', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': claudeConfiguring, 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', userConfig: { branch: { type: 'string', title: 'Branch', description: '' } } }) })

  const linked = await cmod(home, 'link', join(home, 'Developer/demo'), '--option', 'brnach=main')

  expect(linked.exitCode).toBe(1)
  expect(`${linked.stdout}${linked.stderr}`).toContain('demo@Developer-linked has no option brnach. Its options are: branch.')
  expect(existsSync(join(home, 'configured'))).toBe(false)
})

const claudeBeforeCmodIsLinked = claudeAnswering([]).replace('  "plugin marketplace add "*)', "  \"plugin marketplace add heyJordanParker/cmod\") echo 'Repository not found' >&2; exit 1 ;;\n  \"plugin marketplace add \"*)")

test('cmod link of a mod before cmod is linked lists nothing', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': claudeBeforeCmodIsLinked, 'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }) })

  const linked = await cmod(home, 'link', join(home, 'Developer/demo'))

  expect(linked.exitCode).toBe(1)
  expect(linked.stderr).toContain('plugin marketplace add heyJordanParker/cmod')
  expect(linked.stderr).toEndWith('Link the cmod checkout first: cmod link <checkout>\n')
  expect(existsSync(linkedMarketplace(home))).toBe(false)
  expect(existsSync(join(home, '.local/share/cmod/links.json'))).toBe(false)
})

test('cmod link of the cmod checkout lists it in place of the cmod plugin from GitHub, and a mod linked after it installs no other cmod', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'bin/claude': claudeBeforeCmodIsLinked.replace(/  "plugin list --json"\) .* ;;/,`  "plugin list --json") grep -q Developer-linked "$HOME/.claude/plugins/known_marketplaces.json" 2>/dev/null && echo '[{"id":"cmod@Developer-linked","version":"0.1.0","scope":"user","enabled":true,"installPath":"/cache"}]' || echo '[]' ;;`),
    'Developer/cmod/.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '0.1.0' }),
    'Developer/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
  })

  expect((await cmod(home, 'link', join(home, 'Developer/cmod'))).exitCode).toBe(0)
  expect(JSON.parse(await readFile(linkedMarketplace(home), 'utf8')).plugins).toEqual([{ name: 'cmod', source: './cmod', description: 'cmod' }])
  expect((await cmod(home, 'link', join(home, 'Developer/demo'))).exitCode).toBe(0)
  expect(JSON.parse(await readFile(linkedMarketplace(home), 'utf8')).plugins.map((plugin: { source: unknown }) => plugin.source)).toEqual(['./cmod', './demo'])
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('heyJordanParker/cmod')
})

test('link installs a repacked file: tarball dependency, not the copy already in node_modules', async () => {
  const home = await temporaryHome()
  const checkout = join(home, 'Developer', 'demo')
  const tarball = join(home, 'tiny', 'tiny-1.0.0.tgz')
  const pack = async (text: string) => {
    await writeFiles(home, { 'tiny/package.json': JSON.stringify({ name: 'tiny', version: '1.0.0' }), 'tiny/index.js': text })
    expect(await spawned([process.execPath, 'pm', 'pack', '--quiet'], { cwd: join(home, 'tiny'), stdout: 'ignore' }).exited).toBe(0)
  }
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', private: true, dependencies: { tiny: `file:${tarball}` } }),
  })

  await pack('export const pack = 1\n')
  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)
  await pack('export const pack = 2\n')
  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)

  expect(await readFile(join(checkout, 'node_modules/tiny/index.js'), 'utf8')).toBe('export const pack = 2\n')
})

const loggingFolders = (claude: string) => claude.replace('\n', '\ncase "$1" in plugin) case "$2" in install|disable|uninstall) echo "$* in $(pwd -P)" >> "$HOME/claude-folders" ;; esac ;; esac\n')

async function providerAndDependent(published: boolean) {
  const home = await temporaryHome()
  const provider = join(home, 'Developer', 'prov')
  const dependent = join(home, 'Developer', 'dep')
  await writeFiles(home, {
    'Developer/prov/.claude-plugin/plugin.json': JSON.stringify({ name: 'prov', version: '0.1.0' }),
    'Developer/dep/.claude-plugin/plugin.json': JSON.stringify({ name: 'dep', version: '0.1.0', repository: 'https://github.com/owner/dep', dependencies: [{ name: 'prov' }] }),
  })
  await writeLinked(home, dependent)
  const listed = [...cmodPluginListed, { id: 'dep@Developer-linked', version: '0.1.0', scope: 'user', enabled: true, installPath: dependent }]
  const claude = claudeAnswering(listed, 'exit 1', [...listed, { id: 'dep@dep', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'cache/dep/0.1.0') }])
    .replace("grep -q '^plugin update '", "grep -q '^plugin install dep@dep '")
    .replace('  "plugin "*) exit 1 ;;', '  "plugin install dep@dep --json"|"plugin disable dep@dep "*"--json") echo \'{"outcome":"ok"}\' ;;\n  "plugin "*) exit 1 ;;')
  await writeFiles(home, { 'bin/claude': loggingFolders(claude), 'cache/dep/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'dep', version: '0.1.0' }) })
  if (published) await publishedAt(home, 'owner/dep')
  return { home, provider, dependent }
}

test("link of a provider moves each linked mod that depends on it to its release for every session, and gives that mod's folder the provider, so no session loses a mod", async () => {
  const { home, provider, dependent } = await providerAndDependent(true)

  const linked = await cmod(home, 'link', provider)

  expect([linked.stderr, linked.exitCode]).toEqual(['', 0])
  const calls = await readFile(join(home, 'claude-calls'), 'utf8')
  expect(calls).toContain('plugin install dep@dep --json\n')
  expect(calls).toContain('plugin uninstall dep@Developer-linked --scope user --json\n')
  expect(calls).toContain('plugin disable dep@dep --scope local --json\n')
  const folders = await readFile(join(home, 'claude-folders'), 'utf8')
  expect(folders).toContain(`plugin install dep@Developer-linked --scope local --json in ${await realpath(dependent)}`)
  expect(folders).toContain(`plugin install prov@Developer-linked --scope local --json in ${await realpath(dependent)}`)
  expect(folders).toContain(`plugin install prov@Developer-linked --scope local --json in ${await realpath(provider)}`)
})

test('link of a provider refuses, naming the dependent, when a linked mod that depends on it publishes no release, and changes nothing', async () => {
  const { home, provider } = await providerAndDependent(false)
  await writeFiles(home, { 'bin/claude': loggingFolders(claudeAnswering([...cmodPluginListed, { id: 'dep@Developer-linked', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'Developer/dep') }])) })

  const linked = await cmod(home, 'link', provider)

  expect(linked.exitCode).not.toBe(0)
  expect(linked.stderr).toContain('dep depends on prov and every Claude Code session loads it from ~/Developer/dep, and dep publishes no release')
  expect(await readFile(join(home, 'claude-calls'), 'utf8')).not.toContain('plugin install prov@')
})

test("unlink of a provider unlinks each linked mod that depends on it, and unlink of the dependent takes the provider out of the dependent's folder", async () => {
  const { home, provider, dependent } = await providerAndDependent(true)
  expect((await cmod(home, 'link', provider)).exitCode).toBe(0)
  await writeFiles(home, { 'claude-calls': '', 'claude-folders': '', 'bin/claude': loggingFolders(claudeAnswering([...cmodPluginListed, { id: 'prov@Developer-linked', version: '0.1.0', scope: 'local', projectPath: dependent, enabled: true, installPath: provider }, { id: 'dep@Developer-linked', version: '0.1.0', scope: 'local', projectPath: dependent, enabled: true, installPath: dependent }])) })

  const unlinked = await cmod(home, 'unlink', provider)

  expect([unlinked.stderr, unlinked.exitCode]).toEqual(['', 0])
  const folders = await readFile(join(home, 'claude-folders'), 'utf8')
  expect(folders).toContain(`plugin uninstall prov@Developer-linked --scope local --json in ${await realpath(dependent)}`)
  expect(folders).toContain(`plugin uninstall dep@Developer-linked --scope local --json in ${await realpath(dependent)}`)
  expect(folders).toContain(`plugin uninstall prov@Developer-linked --scope local --json in ${await realpath(provider)}`)
})
