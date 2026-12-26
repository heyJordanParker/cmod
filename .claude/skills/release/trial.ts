import { Database } from 'bun:sqlite'
import { chmodSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { serveSocketPath, storeFolder } from '../../../core/src/records.js'
import { bunClock, bunFetch } from '../../../core/src/runtime/bun.js'
import { addressCall, connectRpc, type RpcClient } from '../../../core/src/runtime/rpc.js'
import { longestStep, spentOn, type Spent } from './work.js'

const [next, last] = process.argv.slice(2)
if (next === undefined || (next !== 'installed' && last === undefined)) throw new Error('Usage: bun .claude/skills/release/trial.ts <new version or program> <last version or program>\n       bun .claude/skills/release/trial.ts installed')

const root = mkdtempSync('/tmp/cmod-trial-')
const answerLimitMs = 30_000
const startLimitMs = 120_000

// The processor time the command used. It has ended, so macOS holds no queue time of it, and the wait is measured on cmod serve.
async function commandMs(argv: readonly string[], options: { env?: Record<string, string>; cwd?: string } = {}): Promise<number> {
  const child = Bun.spawn([...argv], { ...options, stdout: 'pipe', stderr: 'pipe', timeout: answerLimitMs })
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  if (code !== 0) throw new Error(stderr.trim().split('\n').at(-1) || `${argv[0]} did not end in ${answerLimitMs / 1000} s`)
  if (stdout.trim() === '') throw new Error('an empty answer')
  return Number(child.resourceUsage()?.cpuTime.total ?? 0) / 1000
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

type Measure = Spent & { readonly name: string; readonly ms: number; readonly step?: string; readonly error?: string }

type Step = { readonly name: string; readonly serve: number; readonly since?: { readonly cpuMs: number; readonly at: number }; readonly work: () => Promise<unknown>; readonly command?: () => Promise<number>; readonly written: () => Promise<string> }

const messageOf = (failed: unknown) => (failed instanceof Error ? failed.message : String(failed)).slice(0, 160)

// A step is judged by its work, the processor time of cmod serve, its programs, and the command, plus its waits.
async function timed({ name, serve, since, work, command, written }: Step): Promise<Measure> {
  const logged = (await written()).length
  const { result, ...spent } = await spentOn(serve, () => work().then(() => undefined, messageOf), since)
  let error = result
  const step = longestStep((await written()).slice(logged))
  let added = 0
  if (command !== undefined && error === undefined) added = await command().catch((failed: unknown) => ((error = messageOf(failed)), 0))
  const cpuMs = spent.cpuMs + added
  return { name, ...spent, cpuMs, ms: Math.round(cpuMs + spent.waitMs), ...(step === undefined ? {} : { step }), ...(error === undefined ? {} : { error }) }
}

const shown = ({ ms, cpuMs, waitMs, clockMs, error }: Measure) =>
  `${error === undefined ? '' : `failed: ${error}, after `}${ms} ms (work ${Math.round(cpuMs)}, wait ${Math.round(waitMs)}; clock ${Math.round(clockMs)})`

const limitOf = (name: string, last: number) => (name === 'start' ? 2 * last : name.startsWith('sessions list') ? 5_000 : 1_000)

const waitedFor = ({ name, step }: Measure) => step ?? (name.startsWith('sessions list') ? 'this version names no step' : 'cmod serve names no step for it')

const clientOf = (store: string): RpcClient => connectRpc({ call: addressCall(bunFetch, `unix:${serveSocketPath(store)}`), handle: async () => null, clock: bunClock(true) })

const listOfEvery = ['sessions', 'list', '--every-project', '--json']

async function measure(program: string, label: string, copy: string): Promise<Measure[]> {
  const { home, busiest } = await sealedHome(label, copy)
  const env = { HOME: home, TMPDIR: join(home, 'tmp'), PATH: `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin`, CMOD_TELEMETRY_PORT: '0', CMOD_AS: 'app+release-trial', CMOD_SLOW_CALL_MS: '0', SHELL: join(home, 'bin', 'shell') }
  const serveLog = join(home, 'serve.log')
  const startedAt = performance.now()
  const serve = Bun.spawn([program, 'serve'], { env, cwd: home, stdout: 'pipe', stderr: Bun.file(serveLog) })
  const written = () => Bun.file(serveLog).text()
  const measured: Measure[] = []
  try {
    measured.push(
      await timed({
        name: 'start',
        serve: serve.pid,
        since: { cpuMs: 0, at: startedAt },
        written,
        work: async () => {
          const reader = serve.stdout.getReader()
          const slow = setTimeout(() => serve.kill('SIGKILL'), startLimitMs)
          let printed = ''
          while (!printed.includes('unix:')) {
            const { done, value } = await reader.read()
            if (done) throw new Error(`cmod serve did not start in ${startLimitMs / 1000} s: ${(await written()).trim().split('\n').at(-1)}`)
            printed += new TextDecoder().decode(value)
          }
          clearTimeout(slow)
        },
      }),
    )
    if (measured[0]?.error !== undefined) return measured
    const client = clientOf(storeFolder({ HOME: home }))
    const step = (name: string, work: () => Promise<unknown>, args: readonly string[]) => timed({ name, serve: serve.pid, written, work, command: () => commandMs([program, ...args], { env, cwd: home }) })
    const asApp = { account: env.CMOD_AS }
    measured.push(await step('sessions list', () => client.request('cmod/Sessions.sessions', [{ everyProject: true }]), listOfEvery))
    measured.push(await step('board read', () => client.request('cmod/Board.threads', [asApp, { limit: 20 }]), ['board', 'read', '--limit', '20']))
    for (const turn of [1, 2]) {
      measured.push(
        await step(
          `board read after turn ${turn} of the busiest agent`,
          async () => {
            await client.request('$/registerSession', { session: busiest, project: home, cwd: home, pid: process.pid })
            await client.request('$/status', { session: busiest, status: 'busy' })
            await client.request('$/status', { session: busiest, status: 'ready' })
            await client.request('cmod/Board.threads', [asApp, { limit: 1 }])
          },
          ['board', 'read', '--limit', '1'],
        ),
      )
    }
    await client.close()
    return measured
  } finally {
    serve.kill('SIGTERM')
    const stuck = setTimeout(() => serve.kill('SIGKILL'), answerLimitMs)
    await serve.exited
    clearTimeout(stuck)
    console.log(`${label}: ${measured.map((each) => `${each.name} ${shown(each)}`).join(', ')}, load ${loadavg()[0]?.toFixed(0)}`)
    if (existsSync(join(home, 'started'))) {
      const started = (await Bun.file(join(home, 'started')).text()).trim().split('\n')
      console.log(`${label} tried to start ${[...new Set(started.map((line) => line.split(' ')[0]))].join(', ')}, and reached a stand-in that only logs it`)
    }
  }
}

// The cmod serve that runs here, and whose other callers' work a list waits for.
function servePid(store: string): number {
  const rows = Bun.spawnSync(['/bin/ps', '-axo', 'pid=,ppid=,command=']).stdout.toString().split('\n').flatMap((row) => {
    const found = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(row)
    return found === null ? [] : [{ pid: Number(found[1]), parent: Number(found[2]), command: found[3] as string }]
  })
  const supervisor = rows.find(({ command }) => command.includes(`--socket ${serveSocketPath(store)}`))
  const serve = rows.find(({ parent, command }) => parent === supervisor?.pid && command.endsWith('cmod serve'))
  if (serve === undefined) throw new Error(`No cmod serve of ${store} runs here.`)
  return serve.pid
}

async function installed(): Promise<boolean> {
  const store = storeFolder(process.env)
  const serve = servePid(store)
  const log = join(store, 'services', 'cmod', 'cmod.log')
  const client = clientOf(store)
  let passed = true
  for (const turn of [1, 2, 3]) {
    const each = await timed({ name: `sessions list ${turn}`, serve, written: () => Bun.file(log).text(), work: () => client.request('cmod/Sessions.sessions', [{ everyProject: true }]), command: () => commandMs(['cmod', ...listOfEvery]) })
    const failed = each.error !== undefined || each.ms > limitOf(each.name, 0)
    console.log(`${failed ? 'FAIL' : 'pass'}  ${each.name}: ${shown(each)}${failed ? `, waited longest in ${each.step ?? 'no call over 5 s, so its log names none'}` : ''}`)
    passed &&= !failed
  }
  await client.close()
  return passed
}

async function trial(next: string, last: string): Promise<boolean> {
  // The Mac's load changes from minute to minute, so both versions run at the same time, under one load, twice, and the lower number of each counts. Work a version adds is in both of its runs.
  const copy = copyDatabases()
  const programs = { last: await programOf(last), new: await programOf(next) }
  const runs = { last: [] as Measure[][], new: [] as Measure[][] }
  for (const turn of [0, 1]) await Promise.all((['last', 'new'] as const).map(async (version) => runs[version].push(await measure(programs[version], `${version}-${turn}`, copy))))
  const lower = (one: Measure, other: Measure) => (one.error !== undefined || (other.error === undefined && one.ms <= other.ms) ? one : other)
  const best = (measured: Measure[][]) => (measured[0] ?? []).map(({ name }) => measured.flat().filter((each) => each.name === name).reduce(lower))
  const before = best(runs.last)
  const after = best(runs.new)
  let passed = true
  for (const each of after) {
    const was = before.find(({ name }) => name === each.name)
    const failed = each.error !== undefined || each.ms > limitOf(each.name, was?.ms ?? 0)
    console.log(`${failed ? 'FAIL' : 'pass'}  ${each.name}: ${shown(each)}${failed ? `, waited longest in ${waitedFor(each)}` : ''}, ${last} ${was === undefined ? 'not measured' : shown(was)}`)
    passed &&= !failed
  }
  return passed
}

try {
  process.exitCode = (await (next === 'installed' ? installed() : trial(next, last as string))) ? 0 : 1
} finally {
  rmSync(root, { recursive: true, force: true })
}
