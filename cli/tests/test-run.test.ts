import { afterAll, expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { capture } from '../src/process.js'
import { cmod, cmodWith, deleteTemporaryHomes, killProgramsIn, runningIn, startCmod, temporaryHome } from './cmod.js'

afterAll(deleteTemporaryHomes)

async function startedRun(...step: string[]) {
  const run = Bun.spawn([process.execPath, join(import.meta.dir, 'run-folder.ts'), process.execPath, join(import.meta.dir, 'killed-run.ts'), ...step], { stdout: 'pipe', stderr: 'inherit' })
  const output = run.stdout.getReader()
  const home = new TextDecoder().decode((await output.read()).value).trim()
  return { run, home, cleanedUp: () => output.read() }
}

const leftOf = async (home: string) => ({ processes: await runningIn([home]), hasHome: existsSync(home) })

async function removeRun(home: string) {
  await killProgramsIn(home)
  await rm(home, { recursive: true, force: true })
}

test('a cmod serve that a command starts in a test ends within 5 seconds of its test run being killed with SIGKILL, and its home goes', async () => {
  const { run, home, cleanedUp } = await startedRun()
  try {
    expect((await runningIn([home])).some((line) => line.endsWith(' serve'))).toBe(true)

    const killedAt = performance.now()
    run.kill('SIGKILL')
    await cleanedUp()

    expect(performance.now() - killedAt).toBeLessThan(5000)
    expect(await leftOf(home)).toEqual({ processes: [], hasHome: false })
  } finally {
    await removeRun(home)
  }
}, 40_000)

test('a cmod serve that has not taken its lock yet ends with its killed test run', async () => {
  const { run, home, cleanedUp } = await startedRun('before-the-lock')
  const lock = join(home, '.local/share/cmod/serve.lock')
  const pipe = await open(join(lock, '999999999'), 'w')
  try {
    expect(readdirSync(lock)).toEqual(['999999999'])
    expect((await runningIn([home])).some((line) => line.endsWith(' serve'))).toBe(true)

    const killedAt = performance.now()
    run.kill('SIGKILL')
    await cleanedUp()

    expect(performance.now() - killedAt).toBeLessThan(5000)
    expect(await leftOf(home)).toEqual({ processes: [], hasHome: false })
  } finally {
    await removeRun(home)
    await pipe.close()
  }
}, 40_000)

test('the end of a test file ends a cmod serve that has not taken its lock yet', async () => {
  const home = await temporaryHome()
  const lock = join(home, '.local/share/cmod/serve.lock')
  await mkdir(lock, { recursive: true })
  await capture(['mkfifo', join(lock, '999999999')])
  startCmod(home, 'list', '--json')
  const pipe = await open(join(lock, '999999999'), 'w')
  try {
    await deleteTemporaryHomes()

    expect(await leftOf(home)).toEqual({ processes: [], hasHome: false })
  } finally {
    await removeRun(home)
    await pipe.close()
  }
}, 40_000)

test('a test run that ends leaves no home behind, also one it never deleted', async () => {
  const { home, cleanedUp } = await startedRun('ends')
  try {
    await cleanedUp()

    expect(await leftOf(home)).toEqual({ processes: [], hasHome: false })
  } finally {
    await removeRun(home)
  }
}, 40_000)

test('a command that a cmod serve runs, when that serve does not answer, starts no second cmod serve', async () => {
  const home = await temporaryHome()
  const store = join(home, '.local/share/cmod')
  await cmod(home, 'list', '--json')
  const [serving] = readdirSync(join(store, 'serve.lock'))
  await rm(join(store, 'serve.sock'))

  const asked = await cmodWith(home, { CMOD_SERVE: `${serving}:${store}` }, 'list', '--json')

  expect(asked.stderr).toBe(`cmod list: cmod serve ${serving} serves ${store} and does not answer, so no second one starts.\n`)
  expect(asked.exitCode).toBe(1)
  expect(readdirSync(join(store, 'serve.lock'))).toEqual([serving as string])
}, 40_000)

const cli = join(import.meta.dir, '..')

// A test file of a suite that deletes nothing: it leaves a folder and a program behind, and says which temporary folder it had.
const leaving = (at: string, then = '') => `import { test } from 'bun:test'
import { appendFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
test('leaves', async () => {
  await mkdtemp(tmpdir() + '/observe-')
  Bun.spawn(['sleep', '60'], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' }).unref()
  await appendFile(${JSON.stringify(at)}, tmpdir() + '\\n')
  ${then}
}, 60_000)`

async function suite(files: (seen: string) => Record<string, string>) {
  const folder = await mkdtemp(join(tmpdir(), 'cmod-suite-'))
  const [own, seen] = [join(folder, 'tmp'), join(folder, 'seen')]
  await mkdir(own)
  await writeFile(join(folder, 'bunfig.toml'), `[test]\npreload = [${JSON.stringify(join(import.meta.dir, 'test-home.ts'))}]\n`)
  for (const [name, text] of Object.entries(files(seen))) await writeFile(join(folder, name), text)
  return { folder, own, seen }
}

function start(argv: string[], cwd: string, own: string) {
  const run = Bun.spawn(argv, { cwd, env: { ...process.env, TMPDIR: own }, stdout: 'pipe', stderr: 'pipe' })
  // Its output ends when everything that holds it has ended, the shell that deletes the run's folder included.
  const output = Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()])
  return { run, output }
}

async function leftBy(seen: string, own: string) {
  const runs = [...new Set((await readFile(seen, 'utf8')).trim().split('\n'))]
  return { runs: runs.length, folders: runs.filter((run) => existsSync(run)), processes: await runningIn(runs), inOwn: readdirSync(own) }
}

const nothing = { runs: 1, folders: [], processes: [], inOwn: [] }
const whole = (folder: string) => [process.execPath, join(import.meta.dir, 'run-folder.ts'), process.execPath, 'test', '--parallel=2', `${folder}/a.test.ts`, `${folder}/b.test.ts`, `${folder}/c.test.ts`]

test('a suite whose workers run at once leaves no folder and no program of its own', async () => {
  const { folder, own, seen } = await suite((at) => ({ 'a.test.ts': leaving(at), 'b.test.ts': leaving(at), 'c.test.ts': leaving(at) }))

  const { run, output } = start(whole(folder), folder, own)
  const [, errors] = await output

  expect([await run.exited, errors]).toEqual([0, expect.stringContaining('3 pass')])
  expect(await leftBy(seen, own)).toEqual(nothing)
  await rm(folder, { recursive: true })
}, 60_000)

test.each(['SIGTERM', 'SIGKILL'] as const)('a suite stopped halfway with %s leaves no folder and no program of its own', async (signal) => {
  const { folder, own, seen } = await suite((at) => ({ 'a.test.ts': leaving(at), 'b.test.ts': leaving(at), 'c.test.ts': leaving(at, `await appendFile(${JSON.stringify(`${at}-halfway`)}, 'here'); await Bun.sleep(60_000)`) }))
  await capture(['mkfifo', `${seen}-halfway`])

  const { run, output } = start(whole(folder), folder, own)
  await readFile(`${seen}-halfway`)
  run.kill(signal)
  await output

  expect(await leftBy(seen, own)).toEqual(nothing)
  await rm(folder, { recursive: true })
}, 60_000)

test.each(['.', '../core', '..'])('one test file run alone from %s leaves no folder and no program of its own', async (from) => {
  const { folder, own, seen } = await suite((at) => ({ 'a.test.ts': leaving(at) }))

  const { run, output } = start([process.execPath, 'test', `${folder}/a.test.ts`], join(cli, from), own)
  const [, errors] = await output

  expect([await run.exited, errors]).toEqual([0, expect.stringContaining('1 pass')])
  expect(await leftBy(seen, own)).toEqual(nothing)
  await rm(folder, { recursive: true })
}, 60_000)
