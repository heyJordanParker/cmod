import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

type Test = { readonly ms: number; readonly isPassed: boolean }
type Run = { readonly wallMs: number; readonly cpuMs: number; readonly tests: ReadonlyMap<string, Test> }
type Tree = { readonly name: string; readonly cli: string; readonly report: string }
type Pair = { readonly was: number; readonly now: number }

const { values, positionals } = parseArgs({ args: Bun.argv.slice(2), options: { rounds: { type: 'string', default: '5' } }, allowPositionals: true })
const rounds = Number(values.rounds)
const cli = resolve(import.meta.dir, '..')
const repository = resolve(cli, '..')
const base = positionals[0] ?? 'HEAD'
const limits = { suite: 0.05, file: 0.15, fileMs: 500, aloneRuns: 3, crowded: 10 }

const run = async (argv: string[], cwd: string): Promise<string> => {
  const child = Bun.spawn(argv, { cwd, env: process.env, stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  if (code !== 0) throw new Error(`${argv.join(' ')} in ${cwd} exited ${code}: ${err || out}`)
  return out.trim()
}

// A tree's `bun test` writes its report where its bunfig.toml says, as one JUnit file for every file it ran.
const reporting = (tree: Tree) => {
  mkdirSync(dirname(tree.report), { recursive: true })
  const config = join(tree.cli, 'bunfig.toml')
  const before = existsSync(config) ? readFileSync(config, 'utf8') : undefined
  writeFileSync(config, `${before ?? ''}\n[test.reporter]\njunit = "${tree.report}"\n`)
  process.on('exit', () => (before === undefined ? rmSync(config, { force: true }) : writeFileSync(config, before)))
}

const baseTree = async (): Promise<Tree> => {
  const sha = await run(['git', 'rev-parse', base], repository)
  const folder = join(repository, '..', '.cmod-speed', sha.slice(0, 12))
  if (!existsSync(folder)) {
    await run(['git', 'worktree', 'add', '--detach', folder, sha], repository)
    for (const part of ['.', 'core', 'cli']) await run([process.execPath, 'install', '--frozen-lockfile'], join(folder, part))
  }
  return { name: `${base} (${sha.slice(0, 7)})`, cli: join(folder, 'cli'), report: join(folder, 'speed-report.xml') }
}

const unescaped = (text: string) => text.replaceAll('&apos;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')

// A test's key is its file and name, and two tests of one name in a file add up.
const testsOf = async (report: string): Promise<Map<string, Test>> => {
  const tests = new Map<string, Test>()
  for (const [, attributes = '', body = ''] of (await Bun.file(report).text()).matchAll(/<testcase ([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attribute = (name: string) => unescaped(new RegExp(` ${name}="([^"]*)"`).exec(` ${attributes}`)?.[1] ?? '')
    const key = `${attribute('file')}\0${attribute('name')}`
    const before = tests.get(key)
    tests.set(key, { ms: (before?.ms ?? 0) + Number(attribute('time')) * 1000, isPassed: (before?.isPassed ?? true) && !/<(failure|error)/.test(body) })
  }
  return tests
}

const measured = async (tree: Tree, argv: string[]): Promise<Run> => {
  rmSync(tree.report, { force: true })
  const at = performance.now()
  const child = Bun.spawn(argv, { cwd: tree.cli, env: process.env, stdout: 'ignore', stderr: 'pipe' })
  const output = await new Response(child.stderr).text()
  await child.exited
  const wallMs = performance.now() - at
  const cpuMs = Number(child.resourceUsage()?.cpuTime.total ?? 0) / 1000
  const tests = existsSync(tree.report) ? await testsOf(tree.report) : new Map<string, Test>()
  if (tests.size === 0) process.stderr.write(`${argv.join(' ')} in ${tree.cli} ran no test, exit ${child.exitCode}: ${output.slice(-800)}\n`)
  return { wallMs, cpuMs, tests }
}

const median = (numbers: readonly number[]) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`
const fileOf = (key: string) => key.split('\0')[0] ?? ''
const isSlower = (pair: Pair) => pair.was > 0 && pair.now > pair.was * (1 + limits.file) && pair.now - pair.was > limits.fileMs
const turns = <Item>(round: number, first: Item, second: Item) => (round % 2 === 0 ? [first, second] : [second, first])

const head: Tree = { name: 'working tree', cli, report: join(tmpdir(), 'cmod-speed', 'head-report.xml') }
const older = await baseTree()
for (const tree of [older, head]) {
  reporting(tree)
  await run([process.execPath, 'run', 'build'], join(tree.cli, '..', 'core'))
}

const suites = new Map<Tree, Run[]>([[older, []], [head, []]])
for (let round = 0; round < rounds; round += 1) {
  for (const tree of turns(round, older, head)) {
    const result = await measured(tree, [process.execPath, 'run', 'test'])
    suites.get(tree)?.push(result)
    process.stderr.write(`round ${round + 1}/${rounds} ${tree.name}: ${seconds(result.wallMs)} wall, ${seconds(result.cpuMs)} CPU, ${result.tests.size} tests\n`)
  }
}

const rowsOf = (tree: Tree) => suites.get(tree) ?? []
const firstOf = (tree: Tree) => rowsOf(tree).find((each) => each.tests.size > 0)?.tests ?? new Map<string, Test>()
const shared = new Set([...firstOf(head).keys()].filter((key) => firstOf(older).has(key)))
const added = [...firstOf(head).keys()].filter((key) => !firstOf(older).has(key))
const changed = new Set([...added, ...[...firstOf(older).keys()].filter((key) => !firstOf(head).has(key))].map(fileOf))
const files = [...new Set([...shared].map(fileOf))].sort()

// A file's time in a run is the sum of the tests both versions hold, and none when one of them failed in that run.
const timeOf = (tests: ReadonlyMap<string, Test>, file: string): number | undefined => {
  const own = [...shared].filter((key) => fileOf(key) === file)
  if (own.some((key) => tests.get(key)?.isPassed !== true)) return undefined
  return own.reduce((sum, key) => sum + (tests.get(key)?.ms ?? 0), 0)
}
const timesOf = (runs: readonly Run[], file: string) => runs.flatMap((each) => timeOf(each.tests, file) ?? [])
const inRounds = (file: string): Pair => ({ was: median(timesOf(rowsOf(older), file)), now: median(timesOf(rowsOf(head), file)) })

const failed = [older, head].flatMap((tree) => rowsOf(tree).flatMap((each, round) => [...each.tests].filter(([, test]) => !test.isPassed).map(([key]) => `${fileOf(key)} "${key.split('\0')[1]}" on ${tree.name} in round ${round + 1}`)))
const notMeasured = files.filter((file) => [older, head].some((tree) => timesOf(rowsOf(tree), file).length === 0))

const suite = { was: median(rowsOf(older).map((each) => each.cpuMs)), now: median(rowsOf(head).map((each) => each.cpuMs)) }
const suiteWall = { was: Math.min(...rowsOf(older).map((each) => each.wallMs)), now: Math.min(...rowsOf(head).map((each) => each.wallMs)) }
const isSuiteSlower = suite.now > suite.was * (1 + limits.suite)
const overInRounds = files.filter((file) => !notMeasured.includes(file) && isSlower(inRounds(file)))

// One file alone on a quiet computer: its time is the sum of the tests both versions hold, and its processor time counts only when no test was added or removed.
const alone = async (tree: Tree, file: string) => {
  const result = await measured(tree, [process.execPath, 'test', `./tests/${file}`])
  return { wallMs: timeOf(result.tests, file), cpuMs: changed.has(file) ? undefined : result.cpuMs }
}
const comparedAlone = async (file: string, times: number) => {
  const found = { was: { wall: [] as number[], cpu: [] as number[] }, now: { wall: [] as number[], cpu: [] as number[] } }
  for (let each = 0; each < times; each += 1) {
    for (const tree of turns(each, older, head)) {
      const result = await alone(tree, file)
      const side = tree === older ? found.was : found.now
      if (result.wallMs !== undefined) side.wall.push(result.wallMs)
      if (result.cpuMs !== undefined) side.cpu.push(result.cpuMs)
    }
  }
  return { wall: { was: median(found.was.wall), now: median(found.now.wall) }, cpu: { was: median(found.was.cpu), now: median(found.now.cpu) } }
}

const slower: string[] = []
let note = ''
const lineOf = (file: string, { wall, cpu }: Awaited<ReturnType<typeof comparedAlone>>) => `${file} alone: wall ${seconds(wall.was)} -> ${seconds(wall.now)}, CPU ${seconds(cpu.was)} -> ${seconds(cpu.now)}`
if (isSuiteSlower) {
  for (const file of files) {
    const result = await comparedAlone(file, 1)
    process.stderr.write(`checked ${lineOf(file, result)}\n`)
    const isWaiting = overInRounds.includes(file) && isSlower(result.wall)
    if (isSlower(result.cpu) || isWaiting) slower.push(lineOf(file, result))
  }
} else if (overInRounds.length > limits.crowded) {
  note = `${overInRounds.length} files are over their limit in the rounds and the suite is not, so everything waits longer.`
  for (const file of overInRounds) slower.push(`${file} in the rounds: ${seconds(inRounds(file).was)} -> ${seconds(inRounds(file).now)}`)
} else {
  for (const file of overInRounds) {
    const result = await comparedAlone(file, limits.aloneRuns)
    process.stderr.write(`checked ${lineOf(file, result)}\n`)
    if (isSlower(result.wall) || isSlower(result.cpu)) slower.push(lineOf(file, result))
  }
}

process.stdout.write(`${older.name}: ${seconds(suiteWall.was)} fastest wall, ${seconds(suite.was)} median CPU\n`)
process.stdout.write(`${head.name}: ${seconds(suiteWall.now)} fastest wall, ${seconds(suite.now)} median CPU\n`)
if (isSuiteSlower) process.stdout.write(`slower the suite's processor time: ${seconds(suite.was)} -> ${seconds(suite.now)}, over ${limits.suite * 100}%\n`)
if (note !== '') process.stdout.write(`${note}\n`)
for (const line of slower) process.stdout.write(`slower ${line}\n`)
for (const key of added) process.stdout.write(`new ${fileOf(key)} "${key.split('\0')[1]}": ${seconds(median(rowsOf(head).flatMap((each) => each.tests.get(key)?.ms ?? [])))}\n`)
for (const each of failed) process.stdout.write(`failed ${each}\n`)
for (const file of notMeasured) process.stdout.write(`not measured ${file}: it failed in every round\n`)
process.exit(isSuiteSlower || slower.length > 0 ? 1 : 0)
