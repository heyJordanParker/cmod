import { Database } from 'bun:sqlite'
import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connectRpc, type RpcClient } from '@cmodjs/core/src/runtime/rpc.js'
import { stoppedClock } from '@cmodjs/core/src/testing/fake-serve.js'
import { repositoryOf } from '../src/repository.js'
import { cmodWith, deleteTemporaryHomes, until, spawningTestLimitMs, startCmod, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const serves = new Map<string, ReturnType<typeof startCmod>>()

const plugins: RpcClient[] = []

afterEach(async () => {
  const stopped = [...serves.values()]
  serves.clear()
  for (const client of plugins.splice(0)) await client.close()
  for (const serving of stopped) serving.child.kill()
  await Promise.all(stopped.map((serving) => serving.done))
})

async function plugin(home: string, session: string, cwd: string): Promise<RpcClient> {
  const socket = join(home, '.local/share/cmod/serve.sock')
  const client = connectRpc({
    call: async (path, init) => {
      const answer = await fetch(`http://localhost${path}`, { method: init.method, ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': 'application/json' } }), unix: socket } as RequestInit)
      return { status: answer.status, text: await answer.text() }
    },
    handle: async () => null,
    clock: stoppedClock,
  })
  plugins.push(client)
  await client.request('$/registerSession', { session, project: cwd, cwd })
  return client
}

const cmod = async (home: string, ...args: string[]) => {
  if (!serves.has(home)) {
    const serving = startCmod(home, 'serve')
    serves.set(home, serving)
    await serving.firstLine()
  }
  return cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, ...args)
}

const json = async (home: string, ...args: string[]): Promise<Record<string, unknown>[]> => {
  const result = await cmod(home, 'sessions', ...args, '--json')
  expect(result.stderr).toBe('')
  return JSON.parse(result.stdout)
}

const identity = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }

function git(cwd: string, ...args: string[]): string {
  const ran = Bun.spawnSync(['git', ...args], { cwd, env: { ...process.env, ...identity } })
  if (ran.exitCode !== 0) throw new Error(`git ${args.join(' ')} in ${cwd}: ${ran.stderr.toString()}`)
  return ran.stdout.toString()
}

function checkout(folder: string, origin?: string): string {
  mkdirSync(folder, { recursive: true })
  git(folder, 'init', '-q', '-b', 'main')
  if (origin !== undefined) git(folder, 'remote', 'add', 'origin', origin)
  git(folder, 'commit', '-q', '--allow-empty', '-m', 'first')
  return folder
}

const at = (second: number) => `2026-10-11T10:00:${String(second).padStart(2, '0')}.000Z`

const encoded = (folder: string) => folder.replace(/[^A-Za-z0-9]/g, '-')

const rowsOf = (id: string, first: number, ...cwds: string[]) =>
  cwds.map((cwd, at_) => `${JSON.stringify({ type: 'user', uuid: `${id}-${first + at_}`, timestamp: at(first + at_), cwd, origin: { kind: 'human' }, message: { role: 'user', content: `treepane ${id} ${first + at_}` } })}\n`).join('')

async function sessionIn(home: string, id: string, ...cwds: string[]): Promise<string> {
  const path = `.claude/projects/${encoded(cwds[0] ?? '')}/${id}.jsonl`
  await writeFiles(home, { [path]: rowsOf(id, 0, ...cwds) })
  return join(home, path)
}

const indexed = (home: string, ...ids: string[]) =>
  settles(
    () => json(home, 'list', '--every-project'),
    (rows) => ids.every((id) => rows.some((row) => row['id'] === id)),
  )

const settles = async <Value>(read: () => Promise<Value>, isDone: (value: Value) => boolean): Promise<Value> => {
  for (let value = await read(); ; value = await read()) {
    if (isDone(value)) return value
    await Bun.sleep(100)
  }
}

const keyed = (home: string, ...ids: string[]) =>
  settles(
    () => json(home, 'list', '--every-project'),
    (rows) => ids.every((id) => rows.find((row) => row['id'] === id)?.['repository'] !== undefined),
  )

const idsOf = (found: Record<string, unknown>[]) => found.map((each) => each['id']).toSorted()

const sessionsOf = (found: Record<string, unknown>[]) => [...new Set(found.map((each) => each['session']))].toSorted()

const dent = 'https://github.com/alice/dent'

test('repositoryOf names a repository by the host, owner, and name of its remote, whichever URL form the remote takes', () => {
  expect(repositoryOf('git@github.com:Alice/Dent.git')).toEqual({ repository: 'github.com/alice/dent', repositoryUrl: 'git@github.com:Alice/Dent.git' })
  expect(repositoryOf('https://github.com/alice/dent')).toEqual({ repository: 'github.com/alice/dent', repositoryUrl: 'https://github.com/alice/dent' })
  expect(repositoryOf('https://tok@github.com/a/b.git')).toEqual({ repository: 'github.com/a/b', repositoryUrl: 'https://github.com/a/b.git' })
  expect(repositoryOf('ssh://git@gitlab.com/a/b')).toEqual({ repository: 'gitlab.com/a/b', repositoryUrl: 'ssh://git@gitlab.com/a/b' })
})

test('a session in a renamed checkout is found by a search scoped to the new checkout of the same repository', async () => {
  const home = await temporaryHome()
  const old = checkout(join(home, 'old'), 'git@github.com:Alice/Dent.git')
  const current = checkout(join(home, 'dent'), dent)
  await sessionIn(home, 'sa', old)
  await indexed(home, 'sa')
  await keyed(home, 'sa')
  renameSync(old, join(home, 'old-moved'))

  const found = await settles(async () => sessionsOf(await json(home, 'search', 'treepane', '--project', current)), (sessions) => sessions.length > 0)
  expect(found).toEqual(['sa'])
})

test('a list scoped to a worktree lists the sessions of every checkout of its repository, and a folder outside a repository lists only its own', async () => {
  const home = await temporaryHome()
  const main = checkout(join(home, 'main'), dent)
  const worktree = join(home, 'wt')
  git(main, 'worktree', 'add', '-q', worktree)
  const outside = join(home, 'outside')
  mkdirSync(outside)
  const lonely = join(home, 'lonely')
  mkdirSync(lonely)
  await sessionIn(home, 'sm', main)
  await sessionIn(home, 'sw', worktree)
  await sessionIn(home, 'so', outside)
  await sessionIn(home, 'sl', lonely)
  await indexed(home, 'sm', 'sw', 'so', 'sl')
  await keyed(home, 'sm', 'sw')

  expect(await settles(async () => idsOf(await json(home, 'list', '--project', worktree)), (ids) => ids.length === 2)).toEqual(['sm', 'sw'])
  expect(idsOf(await json(home, 'list', '--project', outside))).toEqual(['so'])
})

test('a session whose folder now names another repository moves to it, and one whose folder is gone keeps its key', async () => {
  const home = await temporaryHome()
  const first = checkout(join(home, 'a'), dent)
  const second = checkout(join(home, 'b'), 'https://github.com/alice/other')
  const third = checkout(join(home, 'c'), dent)
  const moved = await sessionIn(home, 'moves', first)
  const kept = await sessionIn(home, 'keeps', third)
  await indexed(home, 'moves', 'keeps')
  await keyed(home, 'moves', 'keeps')
  appendFileSync(moved, rowsOf('moves', 5, second))
  rmSync(third, { recursive: true, force: true })
  appendFileSync(kept, rowsOf('keeps', 5, join(third, 'sub')))
  await indexed(home)

  const listed = await settles(
    () => json(home, 'list', '--every-project'),
    (rows) => rows.find((row) => row['id'] === 'moves')?.['repository'] === 'github.com/alice/other',
  )
  expect(listed.map((each) => [each['id'], each['repository']]).toSorted()).toEqual([
    ['keeps', 'github.com/alice/dent'],
    ['moves', 'github.com/alice/other'],
  ])
})

test('a session carries the remote URL its repository key came from, and keeps both once its folder is gone', async () => {
  const home = await temporaryHome()
  const folder = checkout(join(home, 'dent'), 'git@github.com:Alice/Dent.git')
  const path = await sessionIn(home, 'sa', folder)
  await indexed(home, 'sa')
  await keyed(home, 'sa')
  rmSync(folder, { recursive: true, force: true })
  appendFileSync(path, rowsOf('sa', 5, join(folder, 'sub')))
  await indexed(home)

  const [listed] = await json(home, 'list', '--every-project')
  expect([listed?.['repository'], listed?.['repositoryUrl']]).toEqual(['github.com/alice/dent', 'git@github.com:Alice/Dent.git'])
})

test('a gone worktree the repository still lists takes the repository its key', async () => {
  const home = await temporaryHome()
  const main = checkout(join(home, 'main'), dent)
  const worktree = join(main, 'worktrees', 'design')
  git(main, 'worktree', 'add', '-q', worktree)
  await sessionIn(home, 'sw', worktree)
  rmSync(worktree, { recursive: true, force: true })
  await indexed(home, 'sw')

  const [listed] = await keyed(home, 'sw')
  expect(listed?.['repository']).toBe('github.com/alice/dent')
})

test('sessions update sets the repository of a session with none, and refuses one that has a repository', async () => {
  const home = await temporaryHome()
  const outside = join(home, 'outside')
  mkdirSync(outside)
  const folder = checkout(join(home, 'dent'), dent)
  await sessionIn(home, 'none', outside)
  await sessionIn(home, 'has', folder)
  await indexed(home, 'none', 'has')
  await keyed(home, 'has')

  const set = await cmod(home, 'sessions', 'update', 'none', '--repository-url', 'git@github.com:Alice/Dent.git')
  const refused = await cmod(home, 'sessions', 'update', 'has', '--repository-url', 'https://github.com/alice/other')
  const listed = await json(home, 'list', '--every-project')

  expect([set.exitCode, set.stderr]).toEqual([0, ''])
  expect([refused.exitCode, refused.stderr]).toEqual([1, expect.stringContaining('github.com/alice/dent')])
  expect(listed.map((each) => [each['id'], each['repository'], each['repositoryUrl']]).toSorted()).toEqual([
    ['has', 'github.com/alice/dent', dent],
    ['none', 'github.com/alice/dent', 'git@github.com:Alice/Dent.git'],
  ])
})

test('a remote with a token in its URL stores a repositoryUrl with no token, and the same key', async () => {
  const home = await temporaryHome()
  const folder = checkout(join(home, 'dent'), 'https://secrettoken@github.com/alice/dent.git')
  await sessionIn(home, 'sa', folder)
  await indexed(home, 'sa')

  const [listed] = await keyed(home, 'sa')
  expect([listed?.['repository'], listed?.['repositoryUrl']]).toEqual(['github.com/alice/dent', 'https://github.com/alice/dent.git'])
})

test('a gone nested clone that the parent repository ignores gets no key', async () => {
  const home = await temporaryHome()
  const parent = checkout(join(home, 'parent'), dent)
  writeFileSync(join(parent, '.gitignore'), 'nested/\n')
  const nested = checkout(join(parent, 'nested'), 'https://github.com/alice/other')
  await sessionIn(home, 'sn', nested)
  await sessionIn(home, 'sp', parent)
  rmSync(nested, { recursive: true, force: true })
  await indexed(home, 'sn', 'sp')

  const listed = await keyed(home, 'sp')
  expect(listed.map((each) => [each['id'], each['repository'], each['repositoryUrl']]).toSorted()).toEqual([
    ['sn', undefined, undefined],
    ['sp', 'github.com/alice/dent', dent],
  ])
})

test('sessions update --repository-url with a token stores the URL with no token', async () => {
  const home = await temporaryHome()
  const outside = join(home, 'outside')
  mkdirSync(outside)
  await sessionIn(home, 'none', outside)
  await indexed(home, 'none')

  const set = await cmod(home, 'sessions', 'update', 'none', '--repository-url', 'https://secrettoken@github.com/alice/dent.git')
  const [listed] = await json(home, 'list', '--every-project')

  expect([set.exitCode, set.stderr]).toEqual([0, ''])
  expect([listed?.['repository'], listed?.['repositoryUrl']]).toEqual(['github.com/alice/dent', 'https://github.com/alice/dent.git'])
})

test('a gone worktree recorded under /tmp is confirmed by Git\'s /private/tmp path', async () => {
  const home = await temporaryHome()
  const root = mkdtempSync('/tmp/cmod-repository-')
  try {
    const main = checkout(join(root, 'main'), dent)
    const worktree = join(main, 'wt')
    git(main, 'worktree', 'add', '-q', worktree)
    await sessionIn(home, 'sw', worktree)
    rmSync(worktree, { recursive: true, force: true })
    await indexed(home, 'sw')

    const [listed] = await keyed(home, 'sw')
    expect(listed?.['repository']).toBe('github.com/alice/dent')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

const backgroundClaude = `#!/bin/sh
case "$1" in
  agents) echo '[]' ;;
  *) exit 1 ;;
esac
`

test('a message to an ended session whose folder is gone resumes it in a checkout of its repository', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude })
  const old = checkout(join(home, 'old'), dent)
  const current = checkout(join(home, 'dent'), dent)
  await sessionIn(home, 'ended', old)
  await sessionIn(home, 'present', current)
  await indexed(home, 'ended', 'present')
  await keyed(home, 'ended', 'present')
  rmSync(old,{ recursive: true, force: true })

  const sent = await cmod(home, 'sessions', 'send', 'ended', 'Run it again')
  await Promise.race([until(() => existsSync(join(home, 'hc-args'))), Bun.sleep(15000)])
  const args = existsSync(join(home, 'hc-args')) ? readFileSync(join(home, 'hc-args'), 'utf8').trimEnd().split('\n') : []
  const imported = join(home, '.claude/projects', encoded(current), 'ended.jsonl')

  expect([sent.exitCode, sent.stderr]).toEqual([0, ''])
  expect(args[args.indexOf('--cwd') + 1]).toBe(current)
  expect(existsSync(imported)).toBe(true)
  expect(readFileSync(imported, 'utf8')).toContain('treepane ended 0')
  expect(idsOf(await json(home, 'list', '--every-project'))).toEqual(['ended', 'present'])
})

const fakeGit = `#!/bin/sh
echo "$2" >> "$HOME/git-folders"
case "$2" in
  */blocked/*) while [ -e "$HOME/hold" ]; do sleep 0.1; done; exit 1 ;;
esac
PATH=\${PATH#"$HOME/bin:"}
exec git "$@"
`

const gitFolders = (home: string): string[] => (existsSync(join(home, 'git-folders')) ? readFileSync(join(home, 'git-folders'), 'utf8').trimEnd().split('\n') : [])

const isMac = process.platform === 'darwin'

test.skipIf(!isMac)('a session in a guarded folder runs no git and keeps its key', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/git': fakeGit })
  const guarded = checkout(join(home, 'Downloads', 'dent'), dent)
  await sessionIn(home, 'sd', guarded)
  await sessionIn(home, 'sg', join(home, 'Downloads', 'gone'))
  await indexed(home, 'sd', 'sg')
  const set = await cmod(home, 'sessions', 'update', 'sd', '--repository-url', dent)
  const free = checkout(join(home, 'free'), 'https://github.com/alice/free')
  await sessionIn(home, 'sf', free)
  appendFileSync(join(home, '.claude/projects', encoded(guarded), 'sd.jsonl'), rowsOf('sd', 5, guarded))
  await indexed(home)

  const listed = await keyed(home, 'sf')

  expect(set.exitCode).toBe(0)
  expect(listed.map((each) => [each['id'], each['repository']]).toSorted()).toEqual([
    ['sd', 'github.com/alice/dent'],
    ['sf', 'github.com/alice/free'],
    ['sg', undefined],
  ])
  expect(gitFolders(home).some((folder) => folder.includes('Downloads'))).toBe(false)
  expect(gitFolders(home).some((folder) => folder.includes(free))).toBe(true)
})

test('a git that never answers holds no other folder\'s key', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/git': fakeGit, hold: '' })
  const stuck = checkout(join(home, 'blocked', 'dent'), dent)
  const free = checkout(join(home, 'free'), 'https://github.com/alice/free')
  await sessionIn(home, 'sb', stuck)
  await sessionIn(home, 'sf', free)
  try {
    await indexed(home, 'sb', 'sf')
    const listed = await keyed(home, 'sf')

    expect(existsSync(join(home, 'hold'))).toBe(true)
    expect(listed.map((each) => [each['id'], each['repository']]).toSorted()).toEqual([
      ['sb', undefined],
      ['sf', 'github.com/alice/free'],
    ])
  } finally {
    rmSync(join(home, 'hold'), { force: true })
  }
})

test('a session in the test home\'s Documents with a git origin ends with that origin\'s key, and cmod serve runs no git there', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/git': fakeGit })
  const documents = checkout(join(home, 'Documents', 'dent'), dent)
  await sessionIn(home, 'sd', documents)
  await indexed(home, 'sd')
  const client = await plugin(home, 'sd', documents)
  client.notify('$/status', { session: 'sd', status: 'idle', repositoryUrl: dent })

  const [listed] = await keyed(home, 'sd')

  expect([listed?.['repository'], listed?.['repositoryUrl']]).toEqual(['github.com/alice/dent', dent])
  if (isMac) expect(gitFolders(home).some((folder) => folder.includes('Documents'))).toBe(false)
})

test('a session whose git never answers is registered and listed at once, and keeps its last key', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/git': fakeGit, hold: '' })
  const stuck = checkout(join(home, 'blocked', 'dent'), dent)
  await sessionIn(home, 'sh', stuck)
  try {
    await indexed(home, 'sh')
    const set = await cmod(home, 'sessions', 'update', 'sh', '--repository-url', dent)
    await plugin(home, 'sh', stuck)
    const listed = await json(home, 'list', '--every-project')

    expect(set.exitCode).toBe(0)
    expect(listed.map((each) => [each['id'], each['repository']])).toEqual([['sh', 'github.com/alice/dent']])
  } finally {
    rmSync(join(home, 'hold'), { force: true })
  }
})

test('a repository key that update set, and one a gone folder kept, survive an index rebuild', async () => {
  const home = await temporaryHome()
  const gone = checkout(join(home, 'gone'), dent)
  const outside = join(home, 'outside')
  mkdirSync(outside)
  await sessionIn(home, 'kept', gone)
  await sessionIn(home, 'set', outside)
  await indexed(home, 'kept', 'set')
  await keyed(home, 'kept')
  const set = await cmod(home, 'sessions', 'update', 'set', '--repository-url', 'https://github.com/alice/other')
  rmSync(gone, { recursive: true, force: true })
  const serving = serves.get(home)
  serves.delete(home)
  serving?.child.kill()
  await serving?.done
  const catalog = new Database(join(home, '.local/share/cmod/history.sqlite'))
  catalog.exec('pragma user_version = 1')
  catalog.close()
  await indexed(home, 'kept', 'set')

  const listed = await keyed(home, 'kept', 'set')

  expect(set.exitCode).toBe(0)
  expect(listed.map((each) => [each['id'], each['repository']]).toSorted()).toEqual([
    ['kept', 'github.com/alice/dent'],
    ['set', 'github.com/alice/other'],
  ])
})

test("repository(folder) answers the folder its checkout starts in, a worktree's own folder for a worktree", async () => {
  const home = await temporaryHome()
  const main = checkout(join(home, 'dent'), dent)
  const worktree = join(home, 'design')
  git(main, 'worktree', 'add', '-q', worktree)
  mkdirSync(join(main, 'src'))
  await cmod(home, 'sessions', 'list')
  const client = await plugin(home, 'probe', main)

  const looked = (folder: string) => settles(async () => (await client.request('cmod/Sessions.repository', [folder])) as Record<string, unknown> | null, (answer) => answer !== null)
  const inside = await looked(join(main, 'src'))
  const tree = await looked(worktree)

  expect([inside?.['repository'], inside?.['root'], tree?.['repository'], tree?.['root']]).toEqual(['github.com/alice/dent', realpathSync(main), 'github.com/alice/dent', realpathSync(worktree)])
})

test('repository(folder) answers isGuarded and no repository for a folder macOS guards that no session keyed', async () => {
  const home = await temporaryHome()
  const documents = join(home, 'Documents', 'notes')
  mkdirSync(documents, { recursive: true })
  await cmod(home, 'sessions', 'list')
  const client = await plugin(home, 'probe', home)

  const answer = await client.request('cmod/Sessions.repository', [documents])

  expect(answer).toEqual(isMac ? { isGuarded: true } : null)
})

test.skipIf(!isMac)('repository(folder) answers isGuarded for a folder under /home, which macOS holds a background program at', async () => {
  const home = await temporaryHome()
  await cmod(home, 'sessions', 'list')
  const client = await plugin(home, 'probe', home)

  const answer = await client.request('cmod/Sessions.repository', ['/home/nobody/gone'])

  expect(answer).toEqual({ isGuarded: true })
})

test('update with an empty repository URL clears a key the folder does not name, and refuses one the folder names', async () => {
  const home = await temporaryHome()
  const outside = join(home, 'outside')
  mkdirSync(outside)
  const folder = checkout(join(home, 'dent'), dent)
  await sessionIn(home, 'set', outside)
  await sessionIn(home, 'has', folder)
  await indexed(home, 'set', 'has')
  await keyed(home, 'has')
  await cmod(home, 'sessions', 'update', 'set', '--repository-url', 'https://github.com/alice/other')

  const cleared = await cmod(home, 'sessions', 'update', 'set', '--repository-url', '')
  const refused = await cmod(home, 'sessions', 'update', 'has', '--repository-url', '')
  const listed = await json(home, 'list', '--every-project')

  expect([cleared.exitCode, cleared.stderr]).toEqual([0, ''])
  expect([refused.exitCode, refused.stderr]).toEqual([1, expect.stringContaining('github.com/alice/dent, which its folder names')])
  expect(listed.map((each) => [each['id'], each['repository'] ?? null]).toSorted()).toEqual([
    ['has', 'github.com/alice/dent'],
    ['set', null],
  ])
})

test('update with an empty repository URL clears the key of a session in a guarded folder whose plugin read a different remote', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/git': fakeGit })
  const documents = join(home, 'Documents', 'notes')
  mkdirSync(documents, { recursive: true })
  await sessionIn(home, 'sg', documents)
  await indexed(home, 'sg')
  const client = await plugin(home, 'sg', documents)
  client.notify('$/status', { session: 'sg', status: 'idle', repositoryUrl: 'no-remote' })
  await cmod(home, 'sessions', 'update', 'sg', '--repository-url', 'https://github.com/alice/other')
  await keyed(home, 'sg')

  const cleared = await cmod(home, 'sessions', 'update', 'sg', '--repository-url', '')
  const [listed] = await json(home, 'list', '--every-project')

  expect([cleared.exitCode, cleared.stderr, listed?.['repository']]).toEqual([0, '', undefined])
})

test('a session keyed before keys carried a root gets its root at the next start of cmod serve', async () => {
  const home = await temporaryHome()
  const main = checkout(join(home, 'dent'), dent)
  mkdirSync(join(main, 'src'))
  await sessionIn(home, 'old', join(main, 'src'))
  await indexed(home, 'old')
  await settles(() => json(home, 'list', '--every-project'), (rows) => rows.find((row) => row['id'] === 'old')?.['root'] !== undefined)
  const serving = serves.get(home)
  serves.delete(home)
  serving?.child.kill()
  await serving?.done
  for (const [file, statement] of [['history.sqlite', 'update sessions set repository_root = null'], ['mail.sqlite', 'update repositories set root = null']] as const) {
    const db = new Database(join(home, '.local/share/cmod', file))
    db.exec(statement)
    db.close()
  }

  const listed = await settles(() => json(home, 'list', '--every-project'), (rows) => rows.find((row) => row['id'] === 'old')?.['root'] !== undefined)

  expect(listed.find((row) => row['id'] === 'old')?.['root']).toBe(realpathSync(main))
})

test('sessions update keeps the checkout root of the session\'s folder, whether the folder is in a work tree, in none, or gone', async () => {
  const home = await temporaryHome()
  const local = checkout(join(home, 'local'))
  mkdirSync(join(local, 'src'))
  const plain = join(home, 'plain')
  mkdirSync(plain)
  const gone = join(home, 'gone', 'design')
  mkdirSync(gone, { recursive: true })
  await sessionIn(home, 'tree', join(local, 'src'))
  await sessionIn(home, 'plain', plain)
  await sessionIn(home, 'gone', gone)
  await indexed(home, 'tree', 'plain', 'gone')
  rmSync(join(home, 'gone'), { recursive: true })

  const updated = await Promise.all(['tree', 'plain', 'gone'].map((id) => cmod(home, 'sessions', 'update', id, '--repository-url', dent)))
  const listed = await settles(() => json(home, 'list', '--every-project'), (rows) => rows.every((row) => row['root'] !== undefined))

  expect(updated.map((each) => [each.exitCode, each.stderr])).toEqual([[0, ''], [0, ''], [0, '']])
  expect(listed.map((each) => [each['id'], each['repository'], each['root']]).toSorted()).toEqual([
    ['gone', 'github.com/alice/dent', gone],
    ['plain', 'github.com/alice/dent', plain],
    ['tree', 'github.com/alice/dent', realpathSync(local)],
  ])
})

test('a session that update keyed with no root gets its folder\'s root at the next start of cmod serve', async () => {
  const home = await temporaryHome()
  const plain = join(home, 'plain')
  mkdirSync(plain)
  await sessionIn(home, 'imported', plain)
  await indexed(home, 'imported')
  await cmod(home, 'sessions', 'update', 'imported', '--repository-url', dent)
  const serving = serves.get(home)
  serves.delete(home)
  serving?.child.kill()
  await serving?.done
  for (const [file, statement] of [['history.sqlite', 'update sessions set repository_root = null'], ['mail.sqlite', 'update repositories set root = null']] as const) {
    const db = new Database(join(home, '.local/share/cmod', file))
    db.exec(statement)
    db.close()
  }

  const listed = await settles(() => json(home, 'list', '--every-project'), (rows) => rows.find((row) => row['id'] === 'imported')?.['root'] !== undefined)

  expect(listed.find((row) => row['id'] === 'imported')?.['root']).toBe(plain)
})
