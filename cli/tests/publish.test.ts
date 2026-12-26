import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { version as coreVersion } from '@cmodjs/core/package.json'
import { cmod, deleteTemporaryHomes, keptEarlier, spawned, spawningTestLimitMs, temporaryHome, writeFiles, writeLinked } from './cmod.js'
import { claudeAnswering, cmodPluginListed } from './fake-programs.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const platforms = ['darwin-arm64', 'linux-arm64', 'linux-x64']

const releasedChangelog ='# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-10-13\n\n### Changed\n- Greets by name.\n\n## [0.1.0] - 2026-09-30\n\n- First release.\n'

async function committedMod(home: string, build: string, manifest: Record<string, unknown> = { name: 'hello' }): Promise<string> {
  const root = join(home, 'cmod')
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '0.2.0' }),
    'package.json': JSON.stringify({ name: 'cmod', version: '0.2.0', cmod: { program: 'hello' } }),
    'cli/package.json': JSON.stringify({ ...manifest, cmod: { build, output: 'dist' } }),
    'cli/src/main.ts': 'console.log("hello")\n',
    'CHANGELOG.md': releasedChangelog,
  })
  const git = (...args: string[]) => spawned(['git', '-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { stdout: 'ignore', stderr: 'ignore' }).exited
  await git('init', '-q')
  await git('add', '.')
  await git('commit', '-q', '-m', 'mod')
  await git('remote', 'add', 'origin', 'https://github.com/owner/cmod.git')
  return root
}

test('publish refuses a mod whose cli/ declares a program the root package.json does not name', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0' }),
    'package.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0', cmod: { install: './setup/install.sh' } }),
    'cli/package.json': JSON.stringify({ name: 'hello', cmod: { build: 'true', output: 'dist' } }),
  })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toBe(
    'cmod publish: ~/hello-mod/cli declares the program hello, but ~/hello-mod/package.json does not name it, so installing the mod would not fetch hello. Write "program": "hello" in the "cmod" key of ~/hello-mod/package.json.\n',
  )
})

test('cmod publish refuses a file: dependency', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0' }),
    'package.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0', dependencies: { '@cmodjs/core': 'file:../cmod/core/cmodjs-core-0.1.1.tgz', shared: 'link:shared' } }),
  })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe(
    `cmod publish: ~/hello-mod/package.json depends on @cmodjs/core at file:../cmod/core/cmodjs-core-0.1.1.tgz, shared at link:shared, which exist only on this device, so the published mod would not install. Depend on versions published on npm, such as "@cmodjs/core": "^${coreVersion}", then run cmod publish again.\n`,
  )
  expect(result.exitCode).toBe(1)
})

test('publish --dry-run builds an archive without cli/ and a SHA256SUMS that lists every release file', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, `mkdir -p dist && for platform in ${platforms.join(' ')}; do echo "hello $platform" > dist/hello-$platform; done`)

  const kept = await keptEarlier(home, 'cmod-publish-')

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(0)
  expect(await kept()).toEqual(['cmod-publish-new'])
  const assets = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  expect(assets.map((asset) => basename(asset))).toEqual(['cmod-0.2.0.zip', ...platforms.map((platform) => `hello-${platform}`), 'SHA256SUMS'])
  const archive = assets[0] as string
  const entries = await new Response(spawned(['unzip', '-Z1', archive], { stdout: 'pipe' }).stdout).text()
  expect(entries.split('\n').filter((entry) => entry !== '').sort()).toEqual(['.claude-plugin/', '.claude-plugin/plugin.json', 'CHANGELOG.md', 'package.json'])
  const sums = await readFile(join(dirname(archive), 'SHA256SUMS'), 'utf8')
  const expected = []
  for (const asset of assets.slice(0, -1)) expected.push(`${new Bun.CryptoHasher('sha256').update(await Bun.file(asset).arrayBuffer()).digest('hex')}  ${basename(asset)}`)
  expect(sums).toBe(`${expected.join('\n')}\n`)
  expect(JSON.parse(await readFile(join(dirname(archive), 'marketplace.json'), 'utf8')).plugins[0].source.sha256).toBe(expected[0]?.split('  ')[0])
  expect(await Bun.file(join(root, '.claude-plugin/marketplace.json')).exists()).toBe(false)
})

test('a rebuild of the checkout after publish built its program changes neither SHA256SUMS nor the files publish uploads', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, `mkdir -p dist && for platform in ${platforms.join(' ')}; do echo "hello $platform" > dist/hello-$platform; done`)

  const result = await cmod(home, 'publish', root, '--dry-run')
  await writeFiles(join(root, 'cli/dist'), Object.fromEntries(platforms.map((platform) => [`hello-${platform}`, `rebuilt by cmod watch for ${platform}\n`])))

  expect(result.exitCode).toBe(0)
  const assets = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  const sums = await readFile(assets.at(-1) as string, 'utf8')
  const uploaded = []
  for (const asset of assets.slice(0, -1)) uploaded.push(`${new Bun.CryptoHasher('sha256').update(await Bun.file(asset).arrayBuffer()).digest('hex')}  ${basename(asset)}`)
  expect(sums).toBe(`${uploaded.join('\n')}\n`)
  expect(await Promise.all(assets.slice(1, -1).map((asset) => readFile(asset, 'utf8')))).toEqual(platforms.map((platform) => `hello ${platform}\n`))
})

test('publish uploads the release files before it pushes the marketplace, so no update reaches a release without them', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, `mkdir -p dist && for platform in ${platforms.join(' ')}; do echo "hello $platform" > dist/hello-$platform; done`)
  const remote = join(home, 'remote.git')
  await spawned(['git', 'init', '-q', '--bare', remote]).exited
  await spawned(['git', '-C', root, 'config', `url.${remote}.pushInsteadOf`, 'https://github.com/owner/cmod.git']).exited
  for (const [key, value] of [['protocol.https.allow', 'never'], ['user.name', 'Test'], ['user.email', 'test@example.com']]) await spawned(['git', '-C', root, 'config', key as string, value as string]).exited
  await answerAsGitHub(home, remote, 'main')

  const result = await cmod(home, 'publish', root)

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  expect(await Bun.file(join(home, 'gh-edits')).exists()).toBe(false)
  const atRelease = (await readFile(join(home, 'refs-at-release'), 'utf8')).trim().split('\n')
  const after = (await new Response(spawned(['git', '--git-dir', remote, 'for-each-ref', '--format=%(refname)'], { stdout: 'pipe' }).stdout).text()).trim().split('\n')
  const branch = (await new Response(spawned(['git', '-C', root, 'branch', '--show-current'], { stdout: 'pipe' }).stdout).text()).trim()
  const commitOf = async (ref: string) => (await new Response(spawned(['git', '--git-dir', remote, 'rev-parse', `${ref}^{commit}`], { stdout: 'pipe' }).stdout).text()).trim()
  expect(atRelease).toContain('refs/tags/v0.2.0')
  expect(atRelease).not.toContain('refs/tags/cmod--v0.2.0')
  expect(atRelease).not.toContain('refs/heads/release')
  expect(atRelease).not.toContain(`refs/heads/${branch}`)
  expect(after).toContain('refs/tags/cmod--v0.2.0')
  expect(await commitOf('refs/tags/cmod--v0.2.0')).toBe(await commitOf('refs/heads/release'))
  expect(after).toContain(`refs/heads/${branch}`)
})

test('publish rebases its marketplace commit onto a main that moved while it released, so a push by another agent never fails the release', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, `mkdir -p dist && for platform in ${platforms.join(' ')}; do echo "hello $platform" > dist/hello-$platform; done`)
  const remote = join(home, 'remote.git')
  await spawned(['git', 'init', '-q', '--bare', remote]).exited
  await spawned(['git', '-C', root, 'config', `url.${remote}.pushInsteadOf`, 'https://github.com/owner/cmod.git']).exited
  for (const [key, value] of [['protocol.https.allow', 'never'], ['user.name', 'Test'], ['user.email', 'test@example.com']]) await spawned(['git', '-C', root, 'config', key as string, value as string]).exited
  const branch = (await new Response(spawned(['git', '-C', root, 'branch', '--show-current'], { stdout: 'pipe' }).stdout).text()).trim()
  await spawned(['git', '-C', root, 'push', '-q', remote, `HEAD:refs/heads/${branch}`]).exited
  await writeFiles(home, {
    'bin/gh': `#!/bin/sh
case "$1 $2" in
  "release view") exit 1 ;;
  "release create")
    git -C "${root}" config url.${remote}.insteadOf https://github.com/owner/cmod.git
    git clone -q "${remote}" "${home}/other" && cd "${home}/other" && echo more > other.txt && git add other.txt && git -c user.name=Other -c user.email=other@example.com commit -q -m other && git push -q origin HEAD:refs/heads/${branch} ;;
  "repo view") echo ${branch} ;;
esac
`,
  })

  const result = await cmod(home, 'publish', root)

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  const log = (await new Response(spawned(['git', '--git-dir', remote, 'log', '--format=%s', branch], { stdout: 'pipe' }).stdout).text()).trim().split('\n')
  expect(log).toEqual(['release v0.2.0', 'other', 'mod'])
})

test('a publish GitHub fails to release moves no update to the version, and publishing again releases it', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, `mkdir -p dist && for platform in ${platforms.join(' ')}; do echo "hello $platform" > dist/hello-$platform; done`)
  const remote = join(home, 'remote.git')
  await spawned(['git', 'init', '-q', '--bare', remote]).exited
  await spawned(['git', '-C', root, 'config', `url.${remote}.pushInsteadOf`, 'https://github.com/owner/cmod.git']).exited
  for (const [key, value] of [['protocol.https.allow', 'never'], ['user.name', 'Test'], ['user.email', 'test@example.com']]) await spawned(['git', '-C', root, 'config', key as string, value as string]).exited
  await writeFiles(root, { '.git/info/exclude': 'cli/dist/\n' })
  await writeFiles(home, { 'bin/gh': '#!/bin/sh\n[ "$1 $2" = "release view" ] && exit 1\n[ "$1 $2" = "release create" ] && { echo "HTTP 500" >&2; exit 1; }\n[ "$1 $2" = "repo view" ] && echo main\nexit 0\n' })
  const refsOf = async () => (await new Response(spawned(['git', '--git-dir', remote, 'for-each-ref', '--format=%(refname)'], { stdout: 'pipe' }).stdout).text()).trim().split('\n')

  const failed = await cmod(home, 'publish', root)
  const afterFailure = await refsOf()
  await answerAsGitHub(home, remote, 'main')
  const released = await cmod(home, 'publish', root)

  expect(failed.exitCode).toBe(1)
  expect(afterFailure).not.toContain('refs/tags/cmod--v0.2.0')
  expect(afterFailure).not.toContain('refs/heads/release')
  expect(released.stderr).toBe('')
  expect(released.exitCode).toBe(0)
  expect(await refsOf()).toContain('refs/tags/cmod--v0.2.0')
  expect(await refsOf()).toContain('refs/heads/release')
})

test("a first publish into an empty repository, where GitHub made the release branch the default, makes the mod's branch the default, where Claude Code reads marketplace.json", async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, `mkdir -p dist && for platform in ${platforms.join(' ')}; do echo "hello $platform" > dist/hello-$platform; done`)
  const remote = join(home, 'remote.git')
  await spawned(['git', 'init', '-q', '--bare', remote]).exited
  await spawned(['git', '-C', root, 'config', `url.${remote}.pushInsteadOf`, 'https://github.com/owner/cmod.git']).exited
  for (const [key, value] of [['protocol.https.allow', 'never'], ['user.name', 'Test'], ['user.email', 'test@example.com']]) await spawned(['git', '-C', root, 'config', key as string, value as string]).exited
  await answerAsGitHub(home, remote, 'release')

  const result = await cmod(home, 'publish', root)

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  const branch = (await new Response(spawned(['git', '-C', root, 'branch', '--show-current'], { stdout: 'pipe' }).stdout).text()).trim()
  expect(await readFile(join(home, 'gh-edits'), 'utf8')).toBe(`repo edit owner/cmod --default-branch ${branch}\n`)
})

async function answerAsGitHub(home: string, remote: string, defaultBranch: string): Promise<void> {
  await writeFiles(home, {
    'bin/gh': `#!/bin/sh
case "$1 $2" in
  "release view") exit 1 ;;
  "release create") git --git-dir="${remote}" for-each-ref --format='%(refname)' > "${home}/refs-at-release" ;;
  "repo view") echo ${defaultBranch} ;;
  "repo edit") echo "$*" >> "${home}/gh-edits" ;;
esac
`,
  })
}

test("publish writes the version's CHANGELOG.md section as the release notes, and ships the changelog in the release", async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home)

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain('Its release notes would read:\n\n### Changed\n- Greets by name.\n')
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  expect(await zipText(archive, 'CHANGELOG.md')).toBe(releasedChangelog)
})

test('publish refuses a version the committed CHANGELOG.md has no section for, and names the fix', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, { 'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n- Greets by name.\n' })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toBe('cmod publish: The committed CHANGELOG.md has no "## [0.2.0]" section with notes. Write what changed for the people who use cmod under it, commit it, then run cmod publish again.\n')
})

test("a mod's marketplace lists the cmod plugin from cmod's release branch, so its cmod dependency follows each cmod release", async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, { '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }), 'package.json': JSON.stringify({ name: 'demo', version: '0.2.0' }) })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(0)
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  const listed = JSON.parse(await readFile(join(dirname(archive), 'marketplace.json'), 'utf8')).plugins
  expect(listed[1]).toEqual({ name: 'cmod', description: 'Claude Mod Manager: runs the uninstall step of each mod Claude Code removes', source: { source: 'url', url: 'https://github.com/heyJordanParker/cmod.git', ref: 'release' } })
})

const dependsOnOther = { '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0', dependencies: [{ name: 'other', version: '>=0.9.0' }] }), 'package.json': JSON.stringify({ name: 'demo', version: '0.2.0' }) }

const otherEntry = { name: 'other', description: 'Another mod', source: { source: 'url', url: 'https://github.com/owner/other.git', ref: 'release' } }

const otherManifest = JSON.stringify({ name: 'other', version: '0.9.0', description: 'Another mod', repository: 'https://github.com/owner/other' })

async function installOther(home: string, id: string, installPath: string): Promise<void> {
  await writeFiles(home, { 'bin/claude': claudeAnswering([...cmodPluginListed, { id, version: '0.9.0', scope: 'user', enabled: true, installPath }]) })
}

async function publishedListing(result: { stdout: string }): Promise<unknown[]> {
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  return JSON.parse(await readFile(join(dirname(archive), 'marketplace.json'), 'utf8')).plugins
}

test("a mod's marketplace lists each mod it depends on from the release branch of the GitHub repository its installed copy names, so the dependency resolves in the mod's marketplace", async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, dependsOnOther)
  await writeFiles(home, { 'cache/other/.claude-plugin/plugin.json': otherManifest })
  await installOther(home, 'other@other', join(home, 'cache/other'))

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  const listed = await publishedListing(result)
  expect(listed.map((plugin) => (plugin as { name: string }).name)).toEqual(['demo', 'cmod', 'other'])
  expect(listed[2]).toEqual(otherEntry)
  expect(result.stdout).toContain('Listed other from the release branch of owner/other, so the other dependency resolves in this marketplace and follows each other release\n')
})

test('a dependency installed only as a linked checkout lists from the repository its checkout names', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, dependsOnOther)
  const checkout = join(home, 'Developer/other')
  await writeFiles(checkout, { '.claude-plugin/plugin.json': otherManifest })
  await writeLinked(home, checkout)
  await installOther(home, 'other@Developer-linked', join(home, '.claude/plugins/cache/Developer-linked/other/0.9.0'))

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  expect((await publishedListing(result))[2]).toEqual(otherEntry)
})

test('publish refuses a dependency installed nowhere here before it builds anything, and says to install or link it with its repository', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, dependsOnOther)

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toBe(
    'cmod publish: .claude-plugin/plugin.json depends on other, and no copy installed here names its GitHub repository in .claude-plugin/plugin.json "repository", so demo\'s marketplace cannot list it and Claude Code would leave demo off. Install or link other, with "repository": "https://github.com/<owner>/<repo>" in its plugin.json, then run cmod publish again.\n',
  )
  expect(result.stdout).toBe('')
  expect((await readFile(join(home, 'claude-calls'), 'utf8')).replaceAll('plugin list --json\n', '')).toBe('')
})

const demoRequiring = (range: string) => ({
  '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0', dependencies: [{ name: 'cmod', version: range }] }),
  'package.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
  'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '5.1.0' }),
  'node_modules/@cmodjs/core/records.js': "export const oldestCmodVersion = '5.0.0'\n",
})

test('publish refuses a cmod dependency below the oldest cmod the bundled @cmodjs/core runs on, names cmod check, and leaves plugin.json as it was', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, demoRequiring('>=4.3.4'))
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed.map((copy) => ({ ...copy, version: '6.0.0' }))) })
  const manifest = await readFile(join(root, '.claude-plugin/plugin.json'), 'utf8')

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stdout).toContain('✘ .claude-plugin/plugin.json differs from what cmod check writes\n    fix: Run cmod check, which writes it, commit .claude-plugin/plugin.json, then run the command again.\n')
  expect(result.stderr).toBe('cmod publish: A check of cmod check failed, so demo 0.2.0 was not released. Fix each, commit, then run cmod publish again.\n')
  expect(await readFile(join(root, '.claude-plugin/plugin.json'), 'utf8')).toBe(manifest)
})

test('publish runs no tests, type check, or lint, which the commit already passed in cmod check, and releases the mod', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, { 'tests/greet.test.ts': "import { expect, test } from 'bun:test'\n\ntest('greets', () => expect('hi').toBe('hello'))\n" })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  expect(result.stdout).not.toContain('bun test')
  expect(result.stdout).not.toContain('tsc')
  expect(result.stdout).not.toContain('oxlint')
  expect(result.stdout).toContain('Dry run: v0.2.0 would release these files')
})

test('publish releases a mod whose cmod dependency names a newer minimum than the oldest cmod the bundled @cmodjs/core runs on', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, demoRequiring('>=5.6.0'))
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed.map((copy) => ({ ...copy, version: '6.0.0' }))) })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
})

test('publish of the cmod plugin, which installs @cmodjs/core and depends on no cmod, releases it', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, { '.gitignore': 'node_modules\n', 'node_modules/@cmodjs/core/package.json': JSON.stringify({ name: '@cmodjs/core', version: '4.0.0' }) })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
})

async function committedHooksMod(home: string, files: Record<string, string> = {}): Promise<string> {
  const root = join(home, 'demo')
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '0.2.0' }),
    'package.json': JSON.stringify({ name: 'cmod', version: '0.2.0' }),
    'hooks/hooks.json': JSON.stringify({ description: 'demo hooks module', modules: ['./register.ts'] }),
    'hooks/register.ts': "import { greet } from '../src/greet.js'\n\nexport function register(on) {\n  on('session.start', greet)\n}\n",
    'src/greet.ts': "export async function greet($, e, next) {\n  await $.ui.toast('hello')\n  return next(e)\n}\n",
    '.github/workflows/release.yml': 'name: Release\n',
    '.claude/skills/repack/SKILL.md': '# Repack\n',
    'CHANGELOG.md': releasedChangelog,
    ...files,
  })
  const git = (...args: string[]) => spawned(['git', '-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { stdout: 'ignore', stderr: 'ignore' }).exited
  await git('init', '-q')
  await git('add', '.')
  await git('commit', '-q', '-m', 'mod')
  await git('remote', 'add', 'origin', 'https://github.com/owner/demo.git')
  return root
}

async function zipText(archive: string, entry: string): Promise<string> {
  return new Response(spawned(['unzip', '-p', archive, entry], { stdout: 'pipe' }).stdout).text()
}

test('publish --dry-run bundles the hooks module into one file, and leaves out .github/ and .claude/', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home)

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  const entries = (await new Response(spawned(['unzip', '-Z1', archive], { stdout: 'pipe' }).stdout).text()).split('\n').filter((entry) => entry !== '' && !entry.endsWith('/'))
  expect(entries.sort()).toEqual(['.claude-plugin/plugin.json', 'CHANGELOG.md', 'hooks/hooks.json', 'hooks/register.js', 'hooks/register.ts', 'package.json', 'src/greet.ts'])
  expect(JSON.parse(await zipText(archive, 'hooks/hooks.json'))).toEqual({ description: 'demo hooks module', modules: ['./register.js'] })
  const bundle = await zipText(archive, 'hooks/register.js')
  expect(bundle).not.toContain('import ')
  const tree = join(dirname(archive), 'release')
  const { register } = (await import(join(tree, 'hooks', 'register.js'))) as { register: (on: (event: string, hook: (...args: unknown[]) => Promise<unknown>) => void) => void }
  const hooks: Record<string, (...args: unknown[]) => Promise<unknown>> = {}
  register((event, hook) => void (hooks[event] = hook))
  const toasts: string[] = []
  expect(await hooks['session.start']?.({ ui: { toast: async (text: string) => void toasts.push(text) } }, 'started', async (e: unknown) => `passed ${String(e)}`)).toBe('passed started')
  expect(toasts).toEqual(['hello'])
  expect((await readFile(join(home, 'claude-calls'), 'utf8')).replaceAll('plugin list --json\n', '')).toBe(`plugin validate ${tree}/.claude-plugin/plugin.json --strict\n`)
  expect(result.stdout).toContain(`and ${tree} to its release branch. Nothing was pushed:`)
})

test("publish ships @cmodjs/core's vendored libraries as their own files beside the bundle, as built, so a mod that styles replies stays under Claude Code's 1 MB limit for each hooks file", async () => {
  const home = await temporaryHome()
  const reader = 'export const shout=(n)=>n.toUpperCase();\n'
  const root = await committedHooksMod(home, {
    'node_modules/@cmodjs/core/vendor-markdown.js': reader,
    'node_modules/@cmodjs/core/ui/markdown.js': "import { shout } from '../vendor-markdown.js'\nexport const loud = (text) => shout(text)\n",
    'src/greet.ts': "import { loud } from '../node_modules/@cmodjs/core/ui/markdown.js'\nexport async function greet($, e, next) {\n  await $.ui.toast(loud('hello'))\n  return next(e)\n}\n",
  })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect([result.exitCode, result.stderr]).toEqual([0, ''])
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  const entries = (await new Response(spawned(['unzip', '-Z1', archive], { stdout: 'pipe' }).stdout).text()).split('\n').filter((entry) => entry !== '' && !entry.endsWith('/'))
  expect(entries).toContain('hooks/cmod-vendor-markdown.js')
  expect(await zipText(archive, 'hooks/cmod-vendor-markdown.js')).toBe(reader)
  expect(await zipText(archive, 'hooks/register.js')).toContain('from "./cmod-vendor-markdown.js"')
  const { register } = (await import(join(dirname(archive), 'release', 'hooks', 'register.js'))) as { register: (on: (event: string, hook: (...args: unknown[]) => Promise<unknown>) => void) => void }
  const hooks: Record<string, (...args: unknown[]) => Promise<unknown>> = {}
  register((event, hook) => void (hooks[event] = hook))
  const toasts: string[] = []
  await hooks['session.start']?.({ ui: { toast: async (text: string) => void toasts.push(text) } }, 'started', async (e: unknown) => e)
  expect(toasts).toEqual(['HELLO'])
})

test('publish writes a control character in the bundle as a \\u escape, so a reader sees it', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, { 'src/greet.ts': "export async function greet($, e, next) {\n  await $.ui.toast('delete\u007f')\n  return next(e)\n}\n" })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(0)
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  const bundle = await zipText(archive, 'hooks/register.js')
  expect(bundle).toContain('"delete\\u007f"')
  expect(bundle).not.toContain('\u007f')
})

test('a "files" list in package.json limits the release to its paths, .claude-plugin/, package.json, tsconfig.json, the README, the license, and the changelog', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, {
    'package.json': JSON.stringify({ name: 'cmod', version: '0.2.0', files: ['hooks', 'src'] }),
    'tsconfig.json': JSON.stringify({ compilerOptions: { jsx: 'react', jsxFactory: 'h' } }),
    'README.md': '# Greeter\n',
    LICENSE: 'MIT\n',
    'docs/notes.md': '# Notes\n',
    'tests/greet.test.ts': "test('greets', () => {})\n",
  })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  const entries = (await new Response(spawned(['unzip', '-Z1', archive], { stdout: 'pipe' }).stdout).text()).split('\n').filter((entry) => entry !== '' && !entry.endsWith('/'))
  expect(entries.sort()).toEqual(['.claude-plugin/plugin.json', 'CHANGELOG.md', 'LICENSE', 'README.md', 'hooks/hooks.json', 'hooks/register.js', 'hooks/register.ts', 'package.json', 'src/greet.ts', 'tsconfig.json'])
})

test('a "files" list releases a path it names in cli/, and leaves out the rest of cli/', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, {
    'package.json': JSON.stringify({ name: 'cmod', version: '0.2.0', files: ['hooks', 'src', 'cli/bin/launch'] }),
    'cli/bin/launch': '#!/bin/sh\necho launched\n',
    'cli/src/main.ts': 'console.log("the program")\n',
  })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(0)
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  const entries = (await new Response(spawned(['unzip', '-Z1', archive], { stdout: 'pipe' }).stdout).text()).split('\n').filter((entry) => entry.startsWith('cli/') && !entry.endsWith('/'))
  expect(entries).toEqual(['cli/bin/launch'])
})

test('a "files" list that leaves out the install step still releases its folder, so the mod installs', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, {
    'package.json': JSON.stringify({ name: 'cmod', version: '0.2.0', files: ['hooks', 'src'], cmod: { install: './setup/install.sh' } }),
    'setup/install.sh': '#!/bin/sh\necho installed\n',
  })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  const [archive = ''] = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => line.trim())
  const entries = (await new Response(spawned(['unzip', '-Z1', archive], { stdout: 'pipe' }).stdout).text()).split('\n').filter((entry) => entry !== '' && !entry.endsWith('/'))
  expect(entries).toContain('setup/install.sh')
})

test('publish refuses a plugin.json whose userConfig differs from the options defineMod declares', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, {
    'node_modules/@cmodjs/core/register.js': 'let registered\nexport const registerMod = (_addHook, definition) => { registered = definition }\nexport const registeredMod = () => registered\n',
    'node_modules/@cmodjs/core/options.js': 'export const userConfigOf = (options) => Object.fromEntries(Object.keys(options).map((key) => [key, { type: "string", title: key, description: "" }]))\n',
    'hooks/register.ts': "import { registerMod } from '../node_modules/@cmodjs/core/register.js'\nexport function register(addHook, options) {\n  registerMod(addHook, { name: 'cmod', options: { branch: {} }, setup() {} }, options)\n}\n",
  })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stdout).toContain('✘ .claude-plugin/plugin.json differs from what cmod check writes\n')
  expect(result.stderr).toBe('cmod publish: A check of cmod check failed, so cmod 0.2.0 was not released. Fix each, commit, then run cmod publish again.\n')
})

test('publish refuses a "files" path that matches no file in the mod', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, { 'package.json': JSON.stringify({ name: 'cmod', version: '0.2.0', files: ['hooks', 'skills'] }) })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stdout).toContain('package.json "files" lists skills, which matches no file in the mod. Add the file or remove it from "files", then run the command again.')
  expect(result.stderr).toBe('cmod publish: A check of cmod check failed, so cmod 0.2.0 was not released. Fix each, commit, then run cmod publish again.\n')
})

test('publish prints every line claude plugin validate writes when it refuses the release', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home)
  const lines = ['Validating plugin manifest', '✘ Found 6 errors:', '  ❯ types: Path not found: ./types/index.d.ts', '  ❯ icon: Path not found: ./icon.png', '  ❯ commands: Path not found: ./commands', '  ❯ agents: Path not found: ./agents', '  ❯ skills: Path not found: ./skills', '  ❯ hooks: Path not found: ./hooks.json', '✘ Validation failed']
  await writeFiles(home, { 'bin/claude': `#!/bin/sh\nprintf '%s\\n' ${lines.slice(0, 2).map((line) => `'${line}'`).join(' ')}\nprintf '%s\\n' ${lines.slice(2).map((line) => `'${line}'`).join(' ')} >&2\nexit 1\n` })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toContain(`--strict exited 1:\n${lines.join('\n')}\n`)
})

test("publish releases a mod whose only strict failure is Claude Code's warning that its name reads as one of Anthropic's own, which Claude Code still installs", async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home)
  const warning = `Plugin name "hello" reads as one of Anthropic's own. Name it for what it does.`
  const report = { success: true, manifest: { errors: [], warnings: [{ path: 'name', message: warning, code: null }] }, contents: [{ errors: [], warnings: [{ path: 'plugins[0].name', message: warning, code: null }] }] }
  await writeFiles(home, { 'report.json': JSON.stringify(report), 'strict.txt': `  ❯ name: ${warning}\n✘ Validation failed (--strict treats warnings as errors)\n`, 'bin/claude': '#!/bin/sh\ncase "$*" in\n  *--json) cat "$HOME/report.json" ;;\n  *) cat "$HOME/strict.txt"; exit 1 ;;\nesac\n' })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
})

test('publish stops when claude plugin validate refuses the release', async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home)
  await writeFiles(home, { 'bin/claude': "#!/bin/sh\necho '✘ register is exported as \"register\", which is not a function declared at the top of this file' >&2\nexit 1\n" })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toContain('--strict exited 1:\n✘ register is exported as "register", which is not a function declared at the top of this file')
})

test('publish names the program of a scoped npm package by its one bin command', async () => {
  const home = await temporaryHome()
  const build = `mkdir -p dist && for platform in ${platforms.join(' ')}; do echo "hello $platform" > dist/hello-$platform; done`
  const root = await committedMod(home, build, { name: '@owner/hello-cli', bin: { hello: 'bin/hello' } })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.stderr).toBe('')
  expect(result.exitCode).toBe(0)
  expect(result.stdout).toContain(`/hello-${platforms[0]}\n`)
})

test('publish refuses a build that is not named <program>-<os>-<arch>', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, 'mkdir -p dist && echo hello > dist/hello')

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toBe(`cmod publish: The build of hello wrote hello, which no machine downloads. Name each build <program>-<os>-<arch>: ${platforms.map((platform) => `hello-${platform}`).join(', ')}.\n`)
})

test('publish asks the build for every machine in CMOD_MACHINES, and refuses a release missing one, even when an earlier run left it in the output folder', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, 'mkdir -p dist && echo "$CMOD_MACHINES" > "$HOME/machines" && for machine in darwin-arm64 linux-x64; do echo hello > dist/hello-$machine; done')
  await writeFiles(root, { 'cli/dist/hello-linux-arm64': 'built by an earlier run\n' })
  await spawned(['touch', '-t', '202001010000', join(root, 'cli/dist/hello-linux-arm64')]).exited

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(1)
  expect(await readFile(join(home, 'machines'), 'utf8')).toBe(`${platforms.join(' ')}\n`)
  expect(result.stderr).toBe('cmod publish: The build of hello wrote no hello-linux-arm64, but the mod runs on macOS on arm64 and Linux. Build each machine CMOD_MACHINES names, or list only the machines it builds in the "os" and "cpu" keys of the mod\'s package.json, such as "os": ["darwin"].\n')
})

test('publish leaves out a program that the build still writes for an Intel Mac', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, `mkdir -p dist && for platform in ${platforms.join(' ')} darwin-x64; do echo "hello $platform" > dist/hello-$platform; done`)

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(0)
  const assets = result.stdout.split('\n').filter((line) => line.startsWith('  /')).map((line) => basename(line.trim()))
  expect(assets).toEqual(['cmod-0.2.0.zip', ...platforms.map((platform) => `hello-${platform}`), 'SHA256SUMS'])
})

test('publish builds only the machines the "os" and "cpu" keys of package.json list', async () => {
  const home = await temporaryHome()
  const root = await committedMod(home, 'mkdir -p dist && echo "$CMOD_MACHINES" > "$HOME/machines" && for machine in $CMOD_MACHINES; do echo hello > dist/hello-$machine; done')
  await writeFiles(root, { 'package.json': JSON.stringify({ name: 'cmod', version: '0.2.0', os: ['darwin'], cpu: ['arm64'], cmod: { program: 'hello' } }) })
  await spawned(['git', '-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'macOS on arm64']).exited

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(0)
  expect(await readFile(join(home, 'machines'), 'utf8')).toBe('darwin-arm64\n')
  expect(result.stdout).toContain('Built hello: hello-darwin-arm64\n')
})

test("a mod's marketplace lists what the cmod plugin depends on too, since Claude Code resolves cmod's dependencies in the mod's marketplace", async () => {
  const home = await temporaryHome()
  const root = await committedHooksMod(home, { '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }), 'package.json': JSON.stringify({ name: 'demo', version: '0.2.0' }) })
  await writeFiles(home, {
    'cache/cmod/.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '25.2.2', dependencies: [{ name: 'cmod-claude-code', version: '>=1.0.0' }] }),
    'cache/harness/.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod-claude-code', version: '1.0.0', description: 'Claude Code for cmod', repository: 'https://github.com/owner/cmod-claude-code' }),
    'bin/claude': claudeAnswering([
      { id: 'cmod@cmod', version: '25.2.2', scope: 'user', enabled: true, installPath: join(home, 'cache/cmod') },
      { id: 'cmod-claude-code@cmod-claude-code', version: '1.0.0', scope: 'user', enabled: true, installPath: join(home, 'cache/harness') },
    ]),
  })

  const result = await cmod(home, 'publish', root, '--dry-run')

  expect(result.exitCode).toBe(0)
  const listed = await publishedListing(result)
  expect(listed.map((plugin) => (plugin as { name: string }).name)).toEqual(['demo', 'cmod', 'cmod-claude-code'])
  expect(listed[2]).toEqual({ name: 'cmod-claude-code', description: 'Claude Code for cmod', source: { source: 'url', url: 'https://github.com/owner/cmod-claude-code.git', ref: 'release' } })
})
