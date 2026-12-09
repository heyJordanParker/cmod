import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

type Run = { readonly wallMs: number; readonly cpuMs: number; readonly isPassed: boolean; readonly output: string }
type Round = { readonly wallMs: number; readonly cpuMs: number; readonly files: ReadonlyMap<string, Run> }
type Tree = { readonly name: string; readonly cli: string }

const { values, positionals } = parseArgs({ args: Bun.argv.slice(2), options: { rounds: { type: 'string', default: '5' } }, allowPositionals: true })
const rounds = Number(values.rounds)
const cli = resolve(import.meta.dir, '..')
const repository = resolve(cli, '..')
const base = positionals[0] ?? 'HEAD'
const tolerance = { suite: 0.05, file: 0.15, fileMs: 500 }

const run = async (argv: string[], cwd: string): Promise<string> => {
  const child = Bun.spawn(argv, { cwd, env: process.env, stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  if (code !== 0) throw new Error(`${argv.join(' ')} in ${cwd} exited ${code}: ${err || out}`)
  return out.trim()
}

const baseTree = async (): Promise<Tree> => {
  const sha = await run(['git', 'rev-parse', base], repository)
  const folder = join(tmpdir(), 'cmod-speed', sha.slice(0, 12))
  if (!existsSync(folder)) {
    await run(['git', 'worktree', 'add', '--detach', folder, sha], repository)
    for (const part of ['.', 'core', 'cli']) await run([process.execPath, 'install', '--frozen-lockfile'], join(folder, part))
  }
  return { name: `${base} (${sha.slice(0, 7)})`, cli: join(folder, 'cli') }
}

const suiteOf = async (tree: Tree): Promise<Round> => {
  const files = readdirSync(join(tree.cli, 'tests')).filter((file) => file.endsWith('.test.ts')).sort()
  const started = performance.now()
  const runs = await Promise.all(
    files.map(async (file) => {
      const at = performance.now()
      const child = Bun.spawn([process.execPath, 'test', `tests/${file}`], { cwd: tree.cli, env: process.env, stdout: 'pipe', stderr: 'pipe' })
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
      const cpu = Number(child.resourceUsage()?.cpuTime.total ?? 0)
      return [file, { wallMs: performance.now() - at, cpuMs: cpu / 1000, isPassed: code === 0, output: code === 0 ? '' : `${out}${err}` }] as const
    }),
  )
  const byFile = new Map(runs)
  return { wallMs: performance.now() - started, cpuMs: runs.reduce((sum, [, each]) => sum + each.cpuMs, 0), files: byFile }
}

const median = (numbers: readonly number[]) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0
const least = (numbers: readonly number[]) => Math.min(...numbers)
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`

const head: Tree = { name: 'working tree', cli }
const older = await baseTree()
for (const tree of [older, head]) {
  await run([process.execPath, 'run', 'build'], join(tree.cli, '..', 'core'))
  await run([process.execPath, 'run', 'build:host'], tree.cli)
}
const measured = new Map<Tree, Round[]>([[older, []], [head, []]])
for (let round = 0; round < rounds; round += 1) {
  for (const tree of round % 2 === 0 ? [older, head] : [head, older]) {
    const result = await suiteOf(tree)
    measured.get(tree)?.push(result)
    process.stderr.write(`round ${round + 1}/${rounds} ${tree.name}: ${seconds(result.wallMs)} wall, ${seconds(result.cpuMs)} CPU\n`)
  }
}

const summary = (tree: Tree) => {
  const results = measured.get(tree) ?? []
  return { wallMs: least(results.map((each) => each.wallMs)), cpuMs: median(results.map((each) => each.cpuMs)), results }
}
const [was, now] = [summary(older), summary(head)]
const failures = [older, head].flatMap((tree) => (measured.get(tree) ?? []).flatMap((each, round) => [...each.files].filter(([, file]) => !file.isPassed).map(([name, file]) => ({ tree: tree.name, round, name, output: file.output }))))
const failed = failures.map((each) => each.name)
const failureLog = join(tmpdir(), 'cmod-speed', 'failures.log')
await Bun.write(failureLog, failures.map((each) => `=== ${each.name}, ${each.tree}, round ${each.round + 1}\n${each.output}`).join('\n'))
const timeAlone = async (tree: Tree, file: string): Promise<Run> => {
  const at = performance.now()
  const child = Bun.spawn([process.execPath, 'test', `tests/${file}`], { cwd: tree.cli, env: process.env, stdout: 'ignore', stderr: 'ignore' })
  const code = await child.exited
  return { wallMs: performance.now() - at, cpuMs: Number(child.resourceUsage()?.cpuTime.total ?? 0) / 1000, isPassed: code === 0, output: '' }
}
const isSlower = (pair: { was: number; now: number }) => pair.was > 0 && pair.now > pair.was * (1 + tolerance.file) && pair.now - pair.was > tolerance.fileMs
const compared = (runs: ReadonlyMap<Tree, readonly Run[]>) => ({
  wall: { was: least((runs.get(older) ?? []).map((each) => each.wallMs)), now: least((runs.get(head) ?? []).map((each) => each.wallMs)) },
  cpu: { was: median((runs.get(older) ?? []).map((each) => each.cpuMs)), now: median((runs.get(head) ?? []).map((each) => each.cpuMs)) },
})
const runsOf = (file: string) => new Map([older, head].map((tree) => [tree, (measured.get(tree) ?? []).flatMap((each) => { const found = each.files.get(file); return found === undefined ? [] : [found] })]))
const flagged = [...new Set(now.results.flatMap((each) => [...each.files.keys()]))].sort().filter((file) => { const { wall, cpu } = compared(runsOf(file)); return isSlower(wall) || isSlower(cpu) })
const slower: string[] = []
for (const file of flagged) {
  const alone = new Map<Tree, Run[]>([[older, []], [head, []]])
  for (let round = 0; round < rounds; round += 1) for (const tree of round % 2 === 0 ? [older, head] : [head, older]) alone.get(tree)?.push(await timeAlone(tree, file))
  const { wall, cpu } = compared(alone)
  const line = `${file} alone: wall ${seconds(wall.was)} -> ${seconds(wall.now)}, CPU ${seconds(cpu.was)} -> ${seconds(cpu.now)}`
  process.stderr.write(`checked ${line}\n`)
  if (isSlower(wall) || isSlower(cpu)) slower.push(line)
}
const suiteSlower = now.wallMs > was.wallMs * (1 + tolerance.suite) || now.cpuMs > was.cpuMs * (1 + tolerance.suite)

process.stdout.write(`${older.name}: ${seconds(was.wallMs)} fastest wall, ${seconds(was.cpuMs)} median CPU\n`)
process.stdout.write(`${head.name}: ${seconds(now.wallMs)} fastest wall, ${seconds(now.cpuMs)} median CPU\n`)
for (const line of slower) process.stdout.write(`slower ${line}\n`)
for (const each of failures) process.stdout.write(`failed ${each.name} on ${each.tree} in round ${each.round + 1}\n`)
if (failures.length > 0) process.stdout.write(`Each failure's output is in ${failureLog}.\n`)
process.exit(failed.length > 0 ? 2 : suiteSlower || slower.length > 0 ? 1 : 0)
