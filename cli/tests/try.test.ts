import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, realpathSync } from 'node:fs'
import { chmod, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { readText } from '../src/files.js'
import { cmod, cmodExecutable, cmodInTerminal, cmodOfStep, cmodWith, deleteTemporaryHomes, spawningTestLimitMs, startCmod, temporaryHome, writeFiles } from './cmod.js'
import { claudeAnswering, cmodPluginListed } from './fake-programs.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

async function waitForTeardown(home: string): Promise<void> {
  for (let waited = 0; waited < 10_000 && !(existsSync(join(home, 'uninstalls')) && leftovers(home).length === 0); waited += 100) await Bun.sleep(100)
}

function leftovers(home: string): string[] {
  const store = join(home, '.local/share/cmod')
  const paths = [
    join(home, '.local/bin/hello'),
    join(store, 'bin/hello'),
    join(store, 'data/hello-mod'),
    join(store, 'records/hello-mod.json'),
    join(store, 'records/hello-mod.json.lock'),
    join(store, 'uninstall/hello-mod'),
  ]
  return paths.filter((path) => existsSync(path)).map((path) => path.slice(home.length + 1))
}

// The adapter starts a session under an id of its own, which `claude --session-id` takes.
const withoutSessionId = (text: string) => text.replace(/--session-id \S+ /g, '')

async function approvals(home: string): Promise<unknown> {
  return JSON.parse((await readText(join(home, '.local/share/cmod/consent.json'))) ?? '{}')
}

const helloMod = {
  '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0' }),
  'package.json': JSON.stringify({ name: 'hello-mod', cmod: { program: 'hello', install: './setup/install.sh', uninstall: './setup/uninstall.sh' } }),
  'setup/install.sh': '#!/bin/sh\necho ran >> "$CMOD_DATA/runs"\n',
  'setup/uninstall.sh': '#!/bin/sh\necho uninstalled >> "$HOME/uninstalls"\n',
}

const sessionListingSetup = `for path in .local/share/cmod/records/hello-mod.json .local/share/cmod/data/hello-mod/runs .local/bin/hello; do
  test -e "$HOME/$path" && echo "$path" >> "$HOME/during"
done`

const buildingHello = 'mkdir -p dist && for each in $CMOD_MACHINES; do printf \'#!/bin/sh\\necho built hello\\n\' > dist/hello-$each; done; echo "$HOME" > built-home'

test("cmod try builds a checkout's program with your own home, and the session runs it", async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, `hello > "${home}/session-ran"`) })
  await writeFiles(root, { ...helloMod, 'cli/package.json': JSON.stringify({ name: 'hello', bin: { hello: 'dist/hello' }, cmod: { build: buildingHello, output: 'dist' } }) })

  const result = await cmod(home, 'try', root)

  expect(result.exitCode).toBe(0)
  expect(await readFile(join(home, 'session-ran'), 'utf8')).toBe('built hello\n')
  expect(await readFile(join(root, 'cli/built-home'), 'utf8')).toBe(`${home}\n`)
})

test("cmod try removes the program it built when the mod's install step fails", async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, 'echo "claude $*"') })
  await writeFiles(root, { ...helloMod, 'setup/install.sh': '#!/bin/sh\nexit 3\n', 'cli/package.json': JSON.stringify({ name: 'hello', bin: { hello: 'dist/hello' }, cmod: { build: buildingHello, output: 'dist' } }) })

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(1)
  expect([existsSync(join(home, '.local/bin/hello')), existsSync(join(home, '.local/share/cmod/bin/hello'))]).toEqual([false, false])
})

test('try prints each step for a mod with no steps, and passes the arguments after -- to claude', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, 'echo "claude $*"'),
    'demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
  })

  const result = await cmod(home, 'try', '--home', '~', root, '--', '-p', 'hello')

  expect(result.exitCode).toBe(0)
  expect(withoutSessionId(result.stdout)).toBe(
    [
      'Installing packages for demo…',
      '✔ demo has no packages to install',
      'Installing demo…',
      '✔ demo 0.1.0 is ready',
      `claude --plugin-dir ${root} -p hello`,
      'Uninstalling demo…',
      '✔ Removed what cmod set up for demo',
      '',
    ].join('\n'),
  )
})

test("cmod try places the mod's rules before the session starts, so the first turn has them, and takes them out after", async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, `readlink "$HOME/.claude/rules/demo" > "${home}/session-rules"`),
    'demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'demo/rules/tests.md': 'Write a test before each fix.\n',
  })

  const result = await cmod(home, 'try', '--home', '~', root, '--', '-p', 'hello')

  expect(result.exitCode).toBe(0)
  expect(await readFile(join(home, 'session-rules'), 'utf8')).toBe(`${join(root, 'rules')}\n`)
  expect(existsSync(join(home, '.claude/rules/demo'))).toBe(false)
})

test('try --home ~ loads each mod in its session with --plugin-dir and leaves your settings as they were', async () => {
  const home = await temporaryHome()
  const tried = join(home, 'demo')
  const other = join(home, 'Developer/other')
  const settings = JSON.stringify({ env: { FOO: '1' } })
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, 'true'),
    'demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'Developer/other/.claude-plugin/plugin.json': JSON.stringify({ name: 'other', version: '0.5.0' }),
    '.claude/settings.json': settings,
  })

  const result = await cmod(home, 'try', '--home', '~', tried, other)

  expect(result.exitCode).toBe(0)
  expect(withoutSessionId(await readFile(join(home, 'claude-sessions'), 'utf8'))).toBe(`--plugin-dir ${tried} --plugin-dir ${other}\n`)
  expect(await readFile(join(home, '.claude/settings.json'), 'utf8')).toBe(settings)
})

test('try --option sets the option under the id Claude Code gives the mod its session loads with --plugin-dir', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  const claude = claudeAnswering(cmodPluginListed, 'true').replace('  "plugin "*) exit 1 ;;', `  "plugin "*) exit 1 ;;\n  "--plugin-dir ${root} plugin configure demo@inline --values-stdin --json") cat > "${home}/configured" ;;`)
  await writeFiles(home, {
    'bin/claude': claude,
    'demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', userConfig: { branch: { type: 'string', title: 'Branch', description: '' } } }),
  })

  const result = await cmod(home, 'try', root, '--option', 'branch=main')

  expect(result.exitCode).toBe(0)
  expect(JSON.parse(await readFile(join(home, 'configured'), 'utf8'))).toEqual({ branch: 'main' })
})

const demoMod = (home: string) => ({
  '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
  'package.json': JSON.stringify({ name: 'demo', cmod: { install: './setup/install.sh', uninstall: './setup/uninstall.sh' } }),
  'setup/install.sh': '#!/bin/sh\necho ran >> "$CMOD_DATA/runs"\n',
  'setup/uninstall.sh': `#!/bin/sh\necho uninstalled >> "${home}/uninstalls"\n`,
})

const recordingSession = (home: string) => `echo "$HOME" > "${home}/session-home"
echo "$*" > "${home}/session-arguments"
ls "$HOME/.local/share/cmod/records" > "${home}/session-records"
cat "$HOME/.claude/keybindings.json" > "${home}/session-keys"
echo "$PATH" | cut -d: -f1 > "${home}/session-path"`

test('cmod try runs several mods in a new home that it deletes after the session, and leaves the own home untouched', async () => {
  const home = await temporaryHome()
  const store = join(home, '.local/share/cmod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, recordingSession(home)) })
  await writeFiles(join(home, 'demo'), demoMod(home))
  await writeFiles(join(home, 'other'), {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'other', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'other', cmod: { hotkeys: { cycle: { title: 'Cycle the mode', default: 'shift+tab' } } } }),
  })
  const sessionHome = () => readFile(join(home, 'session-home'), 'utf8').then((text) => text.trim())

  const result = await cmodWith(home, { CLAUDE_CONFIG_DIR: join(home, '.claude') }, 'try', join(home, 'demo'), join(home, 'other'), '--', '-p', 'hello')

  expect(result.exitCode).toBe(0)
  expect(await sessionHome()).not.toBe(home)
  expect(existsSync(await sessionHome())).toBe(false)
  expect(withoutSessionId(await readFile(join(home, 'session-arguments'), 'utf8'))).toBe(`--plugin-dir ${join(home, 'demo')} --plugin-dir ${join(home, 'other')} -p hello\n`)
  expect(await readFile(join(home, 'session-records'), 'utf8')).toBe('cmod-claude-code.json\ndemo.json\nother.json\n')
  expect(await readFile(join(home, 'uninstalls'), 'utf8')).toBe('uninstalled\n')
  expect(JSON.parse(await readFile(join(home, 'session-keys'), 'utf8'))).toEqual({ bindings: [{ context: 'Chat', bindings: { 'shift+tab': 'command:other--cycle' } }] })
  expect(await readFile(join(home, 'session-path'), 'utf8')).toBe(`${await sessionHome()}/.local/bin\n`)
  expect({ records: await readdir(join(store, 'records')), programs: await readdir(join(store, 'programs')), data: existsSync(join(store, 'data')) }).toEqual({ records: ['cmod-claude-code.json'], programs: ['cmod-claude-code'], data: false })
  expect(existsSync(join(home, '.claude/keybindings.json'))).toBe(false)
})

test('cmod try links the macOS keychain into the new home, so Claude Code finds the login, and keeps the keychain when it deletes the home', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'bin/claude': claudeAnswering(cmodPluginListed, `cat "$HOME/Library/Keychains/login.keychain-db" > "${home}/session-keychain"`),
    'Library/Keychains/login.keychain-db': 'keychain\n',
  })
  await writeFiles(join(home, 'demo'), demoMod(home))

  const result = await cmod(home, 'try', join(home, 'demo'))

  expect(result.exitCode).toBe(0)
  expect(await readFile(join(home, 'session-keychain'), 'utf8')).toBe('keychain\n')
  expect(await readFile(join(home, 'Library/Keychains/login.keychain-db'), 'utf8')).toBe('keychain\n')
})

test('cmod try keeps how Claude Code reaches the model and who you are, and leaves your hooks, mods, allow rules, and preferences behind', async () => {
  const home = await temporaryHome()
  const config = join(home, 'config')
  await writeFiles(home, {
    'bin/claude': claudeAnswering(
      cmodPluginListed,
      `cat "$HOME/.claude/settings.json" > "${home}/session-settings"
cat "$HOME/.claude.json" > "${home}/session-state"
echo "$ANTHROPIC_CONFIG_DIR $CLAUDE_SECURESTORAGE_CONFIG_DIR" > "${home}/session-pointers"`,
    ),
    'config/settings.json': JSON.stringify({
      env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:8317', HTTPS_PROXY: 'http://proxy:3128' },
      apiKeyHelper: '~/bin/key.sh',
      forceLoginMethod: 'claudeai',
      permissions: { allow: ['Bash(git:*)'], deny: ['Read(./.env)'] },
      hooks: { Stop: [] },
      model: 'opus',
    }),
    'config/.claude.json': JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com' }, projects: { '/work': {} }, numStartups: 9 }),
    '.config/anthropic/configs/default.json': '{}\n',
  })
  await writeFiles(join(home, 'demo'), demoMod(home))

  const result = await cmodWith(home, { CLAUDE_CONFIG_DIR: config }, 'try', join(home, 'demo'))

  expect(result.exitCode).toBe(0)
  expect(JSON.parse(await readFile(join(home, 'session-settings'), 'utf8'))).toEqual({
    env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:8317', HTTPS_PROXY: 'http://proxy:3128' },
    apiKeyHelper: `${home}/bin/key.sh`,
    forceLoginMethod: 'claudeai',
    permissions: { deny: ['Read(./.env)'] },
  })
  expect(JSON.parse(await readFile(join(home, 'session-state'), 'utf8'))).toEqual({ hasCompletedOnboarding: true, oauthAccount: { emailAddress: 'me@example.com' } })
  expect(await readFile(join(home, 'session-pointers'), 'utf8')).toBe(`${home}/.config/anthropic ${config}\n`)
})

test('cmod try --home keeps the folder, with the cmod plugin and no mod left set up', async () => {
  const home = await temporaryHome()
  // A home's serve socket path must stay under the 104 bytes macOS allows, so the kept home sits in /tmp.
  const kept = realpathSync(await mkdtemp('/tmp/cmod-kept-'))
  await writeFiles(home, { 'bin/claude': claudeAnswering([], recordingSession(home)) })
  await writeFiles(join(home, 'demo'), demoMod(home))

  const result = await cmod(home, 'try', join(home, 'demo'), '--home', kept)

  expect(result.exitCode).toBe(0)
  expect(await readFile(join(home, 'session-home'), 'utf8')).toBe(`${kept}\n`)
  expect(JSON.parse(await readFile(join(kept, '.claude.json'), 'utf8'))).toEqual({ hasCompletedOnboarding: true })
  expect(await readFile(join(kept, 'claude-calls'), 'utf8')).toContain('plugin install cmod@cmod --json\n')
  expect(await readFile(join(home, 'uninstalls'), 'utf8')).toBe('uninstalled\n')
  expect(existsSync(join(kept, '.local/share/cmod/records/demo.json'))).toBe(false)
  await rm(kept, { recursive: true, force: true })
})

test('cmod try --home leaves no service of that home, also the cmod serve its session installed', async () => {
  const home = await temporaryHome()
  const kept = realpathSync(await mkdtemp('/tmp/cmod-kept-'))
  const installingServe = `cmod program cmod --service -- "$HOME/.local/share/cmod/programs/cmod" serve
ls "$HOME/services-loaded" > "${home}/session-services"`
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, installingServe), 'bin/cmod': cmodExecutable })
  await writeFiles(join(home, 'demo'), demoMod(home))
  await writeFiles(kept, { '.local/share/cmod/programs/cmod': cmodExecutable })
  await chmod(join(kept, '.local/share/cmod/programs/cmod'), 0o755)

  const result = await cmod(home, 'try', join(home, 'demo'), '--home', kept)

  const installed = await readFile(join(home, 'session-services'), 'utf8')
  const left = (await readdir(join(kept, 'services-loaded'))).filter((name) => name.endsWith('.unit'))
  await Bun.spawn([join(home, 'bin/launchctl'), 'bootout', 'tests'], { env: { ...process.env, HOME: kept } }).exited
  await rm(kept, { recursive: true, force: true })
  expect(result.exitCode).toBe(0)
  expect(installed).toContain('com.claudemodmanager.cmod.cmod@')
  expect(left).toEqual([])
})

test('cmod try loads a fresh cmod new mod in a home without the cmod plugin', async () => {
  const home = await temporaryHome()
  const root = join(home, 'my-mod')
  await writeFiles(home, { 'bin/claude': claudeAnswering([], 'true') })
  expect((await cmod(home, 'new', 'my-mod')).exitCode).toBe(0)

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(0)
  expect(withoutSessionId((await readFile(join(home, 'claude-calls'), 'utf8')).replaceAll('plugin list --json\n', ''))).toBe(
    `plugin marketplace add heyJordanParker/cmod\nplugin marketplace list --json\nplugin install cmod@cmod --json\n--plugin-dir ${root}\n`,
  )
})

test('cmod try before cmod is linked names the fix', async () => {
  const home = await temporaryHome()
  const root = join(home, 'demo')
  await writeFiles(home, {
    'bin/claude': `#!/bin/sh\ncase "$*" in\n  "plugin list --json"|"plugin marketplace list --json") echo '[]' ;;\n  *) echo 'Repository not found' >&2; exit 1 ;;\nesac\n`,
    'demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
  })

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toContain('plugin marketplace add heyJordanParker/cmod')
  expect(result.stderr).toEndWith('Link the cmod checkout first: cmod link <checkout>\n')
})

test('cmod try sets the mod up itself, and leaves no record, data, approval or program link after the session', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  const store = join(home, '.local/share/cmod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, sessionListingSetup) })
  await writeFiles(store, { 'bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, helloMod)

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(0)
  expect(await readFile(join(home, 'during'), 'utf8')).toBe('.local/share/cmod/records/hello-mod.json\n.local/share/cmod/data/hello-mod/runs\n.local/bin/hello\n')
  expect(await readFile(join(home, 'uninstalls'), 'utf8')).toBe('uninstalled\n')
  for (const path of [join(store, 'records/hello-mod.json'), join(store, 'data/hello-mod'), join(store, 'uninstall/hello-mod'), join(store, 'bin/hello'), join(home, '.local/bin/hello')]) {
    expect({ path, exists: existsSync(path) }).toEqual({ path, exists: false })
  }
  expect(JSON.parse(await readFile(join(store, 'consent.json'), 'utf8'))).toEqual({})
})

test('cmod try tears down when the terminal sends SIGHUP', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  const store = join(home, '.local/share/cmod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, 'kill -HUP $PPID $$') })
  await writeFiles(store, { 'bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, helloMod)

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(129)
  expect(await readFile(join(home, 'uninstalls'), 'utf8')).toBe('uninstalled\n')
  for (const path of [join(store, 'records/hello-mod.json'), join(store, 'uninstall/hello-mod'), join(home, '.local/bin/hello')]) {
    expect({ path, exists: existsSync(path) }).toEqual({ path, exists: false })
  }
})

test('Ctrl+C before the session starts skips the session and sets nothing up', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  const store = join(home, '.local/share/cmod')
  await writeFiles(home, {
    'bin/claude': `#!/bin/sh
echo "$*" >> "$HOME/claude-calls"
case "$*" in
  "plugin list --json") touch "$HOME/listing"; sleep 2; echo '${JSON.stringify(cmodPluginListed)}' ;;
  "plugin "*) exit 1 ;;
  *) echo "$*" >> "$HOME/claude-sessions" ;;
esac
`,
  })
  await writeFiles(store, { 'bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, helloMod)

  const trying = startCmod(home, 'try', '--home', '~', root)
  while (!existsSync(join(home, 'listing'))) await Bun.sleep(50)
  trying.child.kill('SIGINT')
  const result = await trying.done

  expect(result.exitCode).toBe(130)
  expect(existsSync(join(home, 'claude-sessions'))).toBe(false)
  expect(existsSync(join(store, 'records/hello-mod.json'))).toBe(false)
  expect(existsSync(join(store, 'data/hello-mod'))).toBe(false)
  expect(await approvals(home)).toEqual({})
})

test('a held signal before cmod setup approves and downloads nothing', async () => {
  const home = await temporaryHome()
  const requests: string[] = []
  using server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request) => {
      requests.push(new URL(request.url).pathname)
      return new Response('Not Found', { status: 404 })
    },
  })
  await writeFiles(home, { 'bin/git': '#!/bin/sh\ncp -R "$HOME/hello-mod/." "$5"\nkill -TERM $PPID\nsleep 0.3\n' })
  await writeFiles(join(home, 'hello-mod'), { ...helloMod, '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0', repository: `${server.url.origin}/owner/hello-mod` }) })

  const result = await cmod(home, 'try', '--home', '~', 'owner/hello-mod')

  expect(result.exitCode).toBe(143)
  expect(result.stdout).toContain('Cancelled setting up hello-mod on SIGTERM, before its install step started.')
  expect(requests).toEqual([])
  expect(existsSync(join(home, 'claude-calls')) ? (await readFile(join(home, 'claude-calls'), 'utf8')).replaceAll('plugin list --json\n', '') : '').toBe('')
  expect(existsSync(join(home, '.local/share/cmod/consent.json'))).toBe(false)
  expect(leftovers(home)).toEqual([])
})

test('a signal to the process group during the install step of cmod try leaves no program, approval or data', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, 'echo "claude $*"') })
  await writeFiles(home, { '.local/share/cmod/bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, { ...helloMod, 'setup/install.sh': '#!/bin/sh\necho partial >> "$CMOD_DATA/partial"\nkill -INT 0\nsleep 1\n' })

  const result = await cmodInTerminal(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(130)
  expect(result.output).toContain('Cancelled on SIGINT. The install step of hello-mod exited 130.')
  expect(result.output).not.toContain('Fix the install step')
  expect(existsSync(join(home, 'claude-sessions'))).toBe(false)
  expect(leftovers(home)).toEqual([])
  expect(await approvals(home)).toEqual({})
})

test('a signal to cmod try during the install step skips the session and tears the mod down', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, 'echo "claude $*"') })
  await writeFiles(home, { '.local/share/cmod/bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, { ...helloMod, 'setup/install.sh': `#!/bin/sh\n${cmodOfStep}\nkill -HUP $cmod\nsleep 1\necho ran >> "$CMOD_DATA/runs"\n` })

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(129)
  expect(existsSync(join(home, 'claude-sessions'))).toBe(false)
  expect(await readFile(join(home, 'uninstalls'), 'utf8')).toBe('uninstalled\n')
  expect(leftovers(home)).toEqual([])
  expect(await approvals(home)).toEqual({})
})

test('a throw after the program is linked in cmod try removes the program', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, 'echo "claude $*"') })
  await writeFiles(home, { '.local/share/cmod/bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n', '.local/share/cmod/uninstall': 'a file where the saved uninstall steps go\n' })
  await writeFiles(root, helloMod)

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(1)
  expect(result.stderr).toStartWith('cmod try: ')
  expect(existsSync(join(home, 'claude-sessions'))).toBe(false)
  expect(leftovers(home)).toEqual([])
  expect(await approvals(home)).toEqual({})
})

test('a closed terminal while the cmod try session runs leaves no record or claim', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, 'kill -KILL $(cat "$HOME/terminal-pid")\nsleep 2\necho "outlived the terminal" > "$HOME/session"') })
  await writeFiles(home, { '.local/share/cmod/bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, { ...helloMod, 'setup/uninstall.sh': '#!/bin/sh\necho "progress 1 2 Removing"\nsleep 0.5\necho "progress 2 2 Removed"\necho uninstalled >> "$HOME/uninstalls"\n' })

  await cmodInTerminal(home, 'try', '--home', '~', root)
  await waitForTeardown(home)

  expect(existsSync(join(home, 'session'))).toBe(false)
  expect(await readFile(join(home, 'uninstalls'), 'utf8')).toBe('uninstalled\n')
  expect(leftovers(home)).toEqual([])
  expect(await approvals(home)).toEqual({})
})

test("a closed terminal during cmod try's teardown leaves no record or claim", async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, 'true') })
  await writeFiles(home, { '.local/share/cmod/bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, { ...helloMod, 'setup/uninstall.sh': '#!/bin/sh\nkill -KILL $(cat "$HOME/terminal-pid")\necho "progress 1 2 Removing"\nsleep 0.5\necho "progress 2 2 Removed"\necho uninstalled >> "$HOME/uninstalls"\n' })

  await cmodInTerminal(home, 'try', '--home', '~', root)
  await waitForTeardown(home)

  expect(await readFile(join(home, 'uninstalls'), 'utf8')).toBe('uninstalled\n')
  expect(leftovers(home)).toEqual([])
  expect(await approvals(home)).toEqual({})
})

test('a failed install in cmod try starts no session, and leaves no approval or data', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  const store = join(home, '.local/share/cmod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, 'echo "claude $*"') })
  await writeFiles(store, { 'bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, { ...helloMod, 'setup/install.sh': '#!/bin/sh\necho partial >> "$CMOD_DATA/partial"\necho "brew: no such formula" >&2\nexit 3\n' })

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(1)
  expect(existsSync(join(home, 'claude-sessions'))).toBe(false)
  expect(result.stdout).not.toContain('tear down')
  for (const path of [join(store, 'data/hello-mod'), join(store, 'records/hello-mod.json'), join(home, '.local/bin/hello')]) {
    expect({ path, exists: existsSync(path) }).toEqual({ path, exists: false })
  }
  expect(JSON.parse(await readFile(join(store, 'consent.json'), 'utf8'))).toEqual({})
})

test('cmod try refuses a mod another checkout has set up', async () => {
  const home = await temporaryHome()
  const installed = join(home, 'installed/hello-mod')
  const checkout = join(home, 'Developer/hello-mod')
  const store = join(home, '.local/share/cmod')
  await writeFiles(store, { 'bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(installed, helloMod)
  await writeFiles(checkout, helloMod)
  expect((await cmod(home, 'setup', installed)).exitCode).toBe(0)
  const record = await readFile(join(store, 'records/hello-mod.json'), 'utf8')
  const changesOf = async () => (await readFile(join(home, 'claude-calls'), 'utf8')).replaceAll('plugin list --json\n', '')
  const callsBefore = await changesOf()

  const result = await cmod(home, 'try', '--home', '~', checkout)

  expect(result.stderr).toBe('cmod try: hello-mod is set up from ~/installed/hello-mod, so cmod try would replace its record and saved uninstall step. Run cmod remove hello-mod, or cmod unlink ~/installed/hello-mod for a linked checkout, then run cmod try again.\n')
  expect(result.exitCode).toBe(1)
  expect(await changesOf()).toBe(callsBefore)
  expect(await readFile(join(store, 'records/hello-mod.json'), 'utf8')).toBe(record)
  expect(await readFile(join(store, 'uninstall/hello-mod/root/setup/uninstall.sh'), 'utf8')).toBe(helloMod['setup/uninstall.sh'])
})

test('cmod try keeps the setup of a checkout that was set up before it', async () => {
  const home = await temporaryHome()
  const root = join(home, 'hello-mod')
  const store = join(home, '.local/share/cmod')
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed, sessionListingSetup) })
  await writeFiles(store, { 'bin/hello/0.2.0/hello': '#!/bin/sh\necho hello\n' })
  await writeFiles(root, helloMod)
  expect((await cmod(home, 'setup', root)).exitCode).toBe(0)

  const result = await cmod(home, 'try', '--home', '~', root)

  expect(result.exitCode).toBe(0)
  expect(await readFile(join(home, 'during'), 'utf8')).toBe('.local/share/cmod/records/hello-mod.json\n.local/share/cmod/data/hello-mod/runs\n.local/bin/hello\n')
  expect(existsSync(join(home, 'uninstalls'))).toBe(false)
  expect(existsSync(join(store, 'records/hello-mod.json'))).toBe(true)
})
