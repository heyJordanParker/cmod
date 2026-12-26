import { Database } from 'bun:sqlite'
import { chmodSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { serveSocketPath, storeFolder } from '../../../core/src/records.js'
import { bunClock, bunFetch } from '../../../core/src/runtime/bun.js'
import { addressCall, connectRpc } from '../../../core/src/runtime/rpc.js'

const [next, last] = process.argv.slice(2)
if (next === undefined || last === undefined) throw new Error('Usage: bun .claude/skills/release/trial.ts <new version or program> <last version or program>')

const root = mkdtempSync('/tmp/cmod-trial-')
const answerLimitMs = 30_000
const startLimitMs = 120_000

async function run(argv: readonly string[], options: { env?: Record<string, string>; cwd?: string; limitMs?: number } = {}): Promise<string> {
  const { limitMs = answerLimitMs, ...rest } = options
  const child = Bun.spawn([...argv], { ...rest, stdout: 'pipe', stderr: 'pipe', timeout: limitMs })
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  if (code !== 0) throw new Error(stderr.trim().split('\n').at(-1) || `${argv[0]} did not end in ${limitMs / 1000} s`)
  return stdout
}

async function programOf(given: string): Promise<string> {
  if (given.includes('/')) return resolve(given)
  const release = `https://github.com/heyJordanParker/cmod/releases/download/v${given}`
  const response = await fetch(`${release}/cmod-${process.platform}-${process.arch}`)
  if (!response.ok) throw new Error(`cmod ${given} did not download: ${response.status}`)
  const path = join(root, `cmod-${given}`)
  await Bun.write(path, await response.arrayBuffer())
  chmodSync(path, 0o755)
  return path
}

const databases = ['mail', 'cmod', 'history']

// One copy for every run, cloned on the disk in place of a backup, which starts again at each write of another program and never ends on a busy Mac.
// The open read keeps the log from starting over, so the log cloned second holds every write the database cloned first can lack.
function copyDatabases(): string {
  const copy = join(root, 'copy')
  mkdirSync(copy)
  for (const database of databases) {
    const from = join(storeFolder(process.env), `${database}.sqlite`)
    if (!existsSync(from)) continue
    const to = join(copy, `${database}.sqlite`)
    using live = new Database(from, { readonly: true })
    live.run('begin')
    live.query('select count(*) from sqlite_master').get()
    copyFileSync(from, to, constants.COPYFILE_FICLONE)
    if (existsSync(`${from}-wal`)) copyFileSync(`${from}-wal`, `${to}-wal`, constants.COPYFILE_FICLONE)
    live.run('commit')
    using copied = new Database(to)
    copied.run('pragma wal_checkpoint(truncate)')
  }
  return copy
}

async function sealedHome(name: string, copy: string): Promise<{ home: string; busiest: string }> {
  const home = join(root, name)
  const store = storeFolder({ HOME: home })
  for (const folder of [store, join(home, 'bin'), join(home, 'tmp'), join(home, '.claude')]) mkdirSync(folder, { recursive: true })
  for (const database of databases) {
    const from = join(copy, `${database}.sqlite`)
    if (existsSync(from)) copyFileSync(from, join(store, `${database}.sqlite`), constants.COPYFILE_FICLONE)
  }
  const mail = new Database(join(store, 'mail.sqlite'))
  mail.run("update sessions set endedAt = coalesce(endedAt, at), endReason = coalesce(endReason, 'end'), taskPausedWith = null, taskStatus = case when taskStatus is null then null else 'stopped' end")
  mail.run("update queue set state = 'withdrawn', failure = 'trial' where state in ('queued', 'held')")
  const busiest = mail.query<{ session: string }, []>('select session from queue group by session order by count(*) desc limit 1').get()?.session
  mail.close()
  if (busiest === undefined) throw new Error(`${storeFolder(process.env)} holds no message, so there is no busiest agent to try.`)
  for (const program of ['claude', 'hc', 'herdr', 'launchctl', 'systemctl', 'tailscale', 'ssh', 'shell']) {
    writeFileSync(join(home, 'bin', program), `#!/bin/sh\necho "${program} $*" >> '${join(home, 'started')}'\nexit 1\n`, { mode: 0o755 })
  }
  return { home, busiest }
}

type Measure = { readonly name: string; readonly ms: number; readonly error?: string }

async function timed(name: string, work: () => Promise<unknown>): Promise<Measure> {
  const from = performance.now()
  const error = await work().then(
    () => undefined,
    (failed: unknown) => (failed instanceof Error ? failed.message : String(failed)).slice(0, 160),
  )
  return { name, ms: Math.round(performance.now() - from), ...(error === undefined ? {} : { error }) }
}

async function measure(program: string, label: string, copy: string): Promise<Measure[]> {
  const { home, busiest } = await sealedHome(label, copy)
  const env = { HOME: home, TMPDIR: join(home, 'tmp'), PATH: `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin`, CMOD_TELEMETRY_PORT: '0', CMOD_AS: 'app+release-trial', SHELL: join(home, 'bin', 'shell') }
  const serve = Bun.spawn([program, 'serve'], { env, cwd: home, stdout: 'pipe', stderr: Bun.file(join(home, 'serve.log')) })
  const measured: Measure[] = []
  try {
    measured.push(
      await timed('start', async () => {
        const reader = serve.stdout.getReader()
        const slow = setTimeout(() => serve.kill('SIGKILL'), startLimitMs)
        let printed = ''
        while (!printed.includes('unix:')) {
          const { done, value } = await reader.read()
          if (done) throw new Error(`cmod serve did not start in ${startLimitMs / 1000} s: ${(await Bun.file(join(home, 'serve.log')).text()).trim().split('\n').at(-1)}`)
          printed += new TextDecoder().decode(value)
        }
        clearTimeout(slow)
      }),
    )
    if (measured[0]?.error !== undefined) return measured
    const answered = (...args: string[]) => async () => {
      if ((await run([program, ...args], { env, cwd: home })).trim() === '') throw new Error('an empty answer')
    }
    measured.push(await timed('sessions list', answered('sessions', 'list', '--every-project')))
    measured.push(await timed('board read', answered('board', 'read', '--limit', '20')))
    const client = connectRpc({ call: addressCall(bunFetch, `unix:${serveSocketPath(storeFolder({ HOME: home }))}`), handle: async () => null, clock: bunClock(true) })
    for (const turn of [1, 2]) {
      measured.push(
        await timed(`board read after turn ${turn} of the busiest agent`, async () => {
          await client.request('$/registerSession', { session: busiest, project: home, cwd: home, pid: process.pid })
          await client.request('$/status', { session: busiest, status: 'busy' })
          await client.request('$/status', { session: busiest, status: 'ready' })
          await answered('board', 'read', '--limit', '1')()
        }),
      )
    }
    await client.close()
    return measured
  } finally {
    serve.kill('SIGTERM')
    const stuck = setTimeout(() => serve.kill('SIGKILL'), answerLimitMs)
    await serve.exited
    clearTimeout(stuck)
    const used = serve.resourceUsage()
    console.log(`${label}: ${measured.map(({ name, ms }) => `${name} ${ms} ms`).join(', ')}, processor time ${Math.round(Number(used?.cpuTime.total ?? 0) / 1000)} ms, load ${loadavg()[0]?.toFixed(0)}`)
    if (existsSync(join(home, 'started'))) {
      const started = (await Bun.file(join(home, 'started')).text()).trim().split('\n')
      console.log(`${label} tried to start ${[...new Set(started.map((line) => line.split(' ')[0]))].join(', ')}, and reached a stand-in that only logs it`)
    }
  }
}

try {
  // The Mac's load changes from minute to minute, so both versions run at the same time, under one load, twice, and the faster run of each counts. Work a version adds is in both of its runs.
  const copy = copyDatabases()
  const programs = { last: await programOf(last), new: await programOf(next) }
  const runs = { last: [] as Measure[][], new: [] as Measure[][] }
  for (const turn of [0, 1]) await Promise.all((['last', 'new'] as const).map(async (version) => runs[version].push(await measure(programs[version], `${version}-${turn}`, copy))))
  const faster = (one: Measure, other: Measure) => (one.error !== undefined || (other.error === undefined && one.ms <= other.ms) ? one : other)
  const best = (measured: Measure[][]) => (measured[0] ?? []).map(({ name }) => measured.flat().filter((each) => each.name === name).reduce(faster))
  const before = best(runs.last)
  const after = best(runs.new)
  const limitOf = (name: string) => (name === 'start' ? 2 * (before.find((each) => each.name === name)?.ms ?? 0) : name === 'sessions list' ? 5_000 : 1_000)
  const failed = after.filter(({ name, ms, error }) => error !== undefined || ms > limitOf(name))
  const shown = ({ ms, error }: Measure) => (error === undefined ? `${ms} ms` : `failed after ${ms} ms: ${error}`)
  for (const each of after) {
    const was = before.find(({ name }) => name === each.name)
    console.log(`${failed.includes(each) ? 'FAIL' : 'pass'}  ${each.name}: ${shown(each)}, ${last} ${was === undefined ? 'not measured' : shown(was)}`)
  }
  process.exitCode = failed.length > 0 ? 1 : 0
} finally {
  rmSync(root, { recursive: true, force: true })
}
