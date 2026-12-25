import { existsSync } from 'node:fs'
import { chmod, copyFile, lstat, mkdir, readdir, readlink, rename, rm, rmdir, stat, symlink } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { cacheFolder, dataFolder, developmentPath, developmentProgramPath, instancePath, isAtLeast, isObject, linkedProgramPath, pluginName, programPath, storeFolder, type ProgramInstance, type RunnerEvent } from '@cmodjs/core/src/records.js'
import { relativePath } from '@cmodjs/core/src/utils/paths.js'
import { formatExit, messageOf } from '@cmodjs/core/src/utils/text.js'
import { home, ifMissing, readJson, readLink, readText, tilde, writeAtomically } from './files.js'
import type { Plugin } from './plugin.js'
import { capture, inLoginShell, isAlive, runStep } from './process.js'
import type { Progress } from './progress.js'
import { isLinked } from './settings.js'
import { deleteSecrets, heldCmodVersion, isHolding, isLockHeld, lockHolder, storePath, takeLock } from './store.js'
import { cmodPluginName } from '@cmodjs/core/src/runtime/dependencies.js'

export type Program = { name: string; folder: string; build: string; output: string }

export const programSteps = 3

export const killMs = 5000

const failedBuildLines = 5

const bunTemporary = /^\.[0-9a-f]{16}-[0-9a-f]{8}\.bun-build$/

export const machine = `${process.platform}-${process.arch}`

export const machines: readonly string[] = ['darwin-arm64', 'linux-arm64', 'linux-x64']

const systemNames: Readonly<Record<string, string>> = { darwin: 'macOS', linux: 'Linux' }

export function declaredMachines(packageJson: Record<string, unknown> | undefined): string[] {
  return machines.filter((each) => {
    const [system, cpu] = each.split('-') as [string, string]
    return allows(packageJson?.['os'], system) && allows(packageJson?.['cpu'], cpu)
  })
}

export function unsupportedSystems(packageJson: Record<string, unknown> | undefined): string[] {
  const listed = (key: string) => (Array.isArray(packageJson?.[key]) ? (packageJson[key] as unknown[]) : []).map((entry) => String(entry).replace(/^!/, ''))
  const systems = new Set(machines.map((each) => each.split('-')[0]))
  const cpus = new Set(machines.map((each) => each.split('-')[1]))
  return [...listed('os').filter((system) => !systems.has(system)), ...listed('cpu').filter((cpu) => !cpus.has(cpu))]
}

export function machineWords(listed: readonly string[]): string {
  const everyCpu = new Set(machines.map((each) => each.split('-')[1])).size
  const systems = [...new Set(listed.map((each) => each.split('-')[0] as string))]
  return systems
    .map((system) => {
      const cpus = listed.filter((each) => each.startsWith(`${system}-`)).map((each) => each.split('-')[1])
      return `${systemNames[system] ?? system}${cpus.length === everyCpu ? '' : ` on ${cpus.join(' and ')}`}`
    })
    .join(' and ')
}

export function refuseThisMachine(plugin: Plugin): void {
  const declared = declaredMachines(plugin.packageJson)
  if (declared.includes(machine)) return
  const system = systemNames[process.platform] ?? process.platform
  const here = declared.some((each) => each.startsWith(`${process.platform}-`)) ? `${system} on ${process.arch}` : system
  throw new Error(`${plugin.name} runs on ${machineWords(declared)}, and this is ${here}, so cmod set up nothing.`)
}

function allows(list: unknown, value: string): boolean {
  if (!Array.isArray(list)) return true
  const entries = list.filter((entry): entry is string => typeof entry === 'string')
  if (entries.includes(`!${value}`)) return false
  const allowed = entries.filter((entry) => !entry.startsWith('!'))
  return allowed.length === 0 || allowed.includes(value)
}

export function releaseDownloads(repository: string): string {
  return `${repository.replace(/\/$/, '')}/releases/download`
}

export async function readProgram(plugin: Plugin): Promise<Program | undefined> {
  const folder = join(plugin.root, 'cli')
  const packageJson = await readJson(join(folder, 'package.json'))
  const cargo = await readText(join(folder, 'Cargo.toml'))
  const cargoManifest = cargo === undefined ? undefined : (Bun.TOML.parse(cargo) as Record<string, unknown>)
  const manifest = isObject(packageJson) ? packageJson : cargoManifest?.['package']
  if (!isObject(manifest)) return undefined
  const metadata = manifest['metadata']
  const declared = isObject(packageJson) ? manifest['cmod'] : isObject(metadata) ? metadata['cmod'] : undefined
  if (declared === undefined) return undefined
  if (!isObject(declared) || typeof declared['build'] !== 'string' || typeof declared['output'] !== 'string') {
    throw new Error(`${tilde(folder)} declares a "cmod" build without "build" and "output". Write "cmod": { "build": "<command>", "output": "<folder>" }.`)
  }
  const bins = isObject(packageJson) ? manifest['bin'] : cargoManifest?.['bin']
  const commands = Array.isArray(bins) ? bins.map((bin: unknown) => (isObject(bin) ? bin['name'] : undefined)) : isObject(bins) ? Object.keys(bins) : []
  const name = commands.length === 1 ? commands[0] : manifest['name']
  if (typeof name !== 'string' || !pluginName.test(name)) throw new Error(`${tilde(folder)} names its program "${String(name)}". The manifest's one "bin" command (one [[bin]] in Cargo.toml), or else its "name", is the command, such as "hello".`)
  return { name, folder, build: declared['build'], output: declared['output'] }
}

export async function buildProgram<Result>(program: Program, wanted: readonly string[], progress: Progress, use: (builds: string[]) => Promise<Result>, environment: Readonly<Record<string, string | undefined>> = process.env): Promise<Result> {
  const lock = await takeLock(`${buildPath(program)}.lock`)
  try {
    const builds = await runBuild(program, wanted, progress, environment)
    await rm(`${buildPath(program)}.failed`, { force: true })
    return await use(builds)
  } finally {
    await lock[Symbol.asyncDispose]()
  }
}

function buildPath(program: Program): string {
  return storePath('builds', Bun.hash(resolve(program.folder)).toString(36))
}

async function buildUnlessFailed(program: Program, build: () => Promise<unknown>): Promise<void> {
  const failed = `${buildPath(program)}.failed`
  const before = await readText(failed)
  const sources = await sourcesStamp(program)
  if (before?.startsWith(`${sources}\n`) === true) throw new Error(before.slice(sources.length + 1))
  try {
    await build()
  } catch (error) {
    await writeAtomically(failed, `${sources}\n${messageOf(error)}`)
    throw error
  }
}

async function sourcesStamp(program: Program): Promise<string> {
  const skipped = new Set(['node_modules', '.git', program.output.split('/')[0]])
  const lines: string[] = []
  const visit = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isDirectory() && !skipped.has(entry.name)) await visit(path)
      else if (entry.isFile()) {
        const { mtimeMs, size } = await stat(path)
        lines.push(`${relative(program.folder, path)} ${mtimeMs} ${size}`)
      }
    }
  }
  await visit(program.folder)
  return Bun.hash(lines.sort().join('\n')).toString(36)
}

async function runBuild(program: Program, wanted: readonly string[], progress: Progress, environment: Readonly<Record<string, string | undefined>>): Promise<string[]> {
  const heading = `Building ${program.name}`
  progress.step(heading)
  const startedAt = Math.floor(Date.now() / 1000) * 1000
  const lastLines: string[] = []
  const result = await removingBunTemporaries(program.folder, async () =>
    runStep(await inLoginShell(['sh', '-c', program.build]), program.folder, { ...environment, CMOD_MACHINES: wanted.join(' ') }, (event) => {
      if (event.type === 'progress') return progress.update(heading, event.done, event.total, event.label)
      progress.log(event.text)
      if (event.text.trim() !== '') lastLines.push(event.text)
      if (lastLines.length > failedBuildLines) lastLines.shift()
    }),
  )
  if (result.exitCode !== 0) {
    progress.fail(`Could not build ${program.name}`)
    throw new Error(`Building ${program.name} with "${program.build}" ${formatExit(result.exitCode, lastLines.join('\n'))}. Fix the build in ${tilde(program.folder)}, then save a file there or run the command again.`)
  }
  const folder = join(program.folder, program.output)
  const names = machines.map((each) => `${program.name}-${each}`)
  const written: string[] = []
  for (const entry of existsSync(folder) ? (await readdir(folder)).sort() : []) {
    if ((await stat(join(folder, entry))).mtimeMs >= startedAt) written.push(entry)
  }
  const misnamed = written.filter((entry) => !names.includes(entry) && entry !== `${program.name}-darwin-x64`)
  if (misnamed.length > 0) throw new Error(`The build of ${program.name} wrote ${misnamed.join(', ')}, which no machine downloads. Name each build <program>-<os>-<arch>: ${names.join(', ')}.`)
  const builds = written.filter((entry) => wanted.some((each) => entry === `${program.name}-${each}`)).map((entry) => join(folder, entry))
  if (builds.length === 0) throw new Error(`The build of ${program.name} wrote no ${wanted.map((each) => `${program.name}-${each}`).join(', ')} in ${tilde(folder)}. Point "output" at the folder the build writes, and build each machine CMOD_MACHINES names.`)
  const missing = wanted.filter((each) => !written.includes(`${program.name}-${each}`))
  if (missing.length > 0) throw new Error(`The build of ${program.name} wrote no ${missing.map((each) => `${program.name}-${each}`).join(', ')}, but the mod runs on ${machineWords(wanted)}. Build each machine CMOD_MACHINES names, or list only the machines it builds in the "os" and "cpu" keys of the mod's package.json, such as "os": ["darwin"].`)
  progress.succeed(`Built ${program.name}: ${builds.map((build) => basename(build)).join(', ')}`)
  return builds
}

async function removingBunTemporaries<Result>(folder: string, build: () => Promise<Result>): Promise<Result> {
  const before = new Set(await bunTemporaries(folder))
  try {
    return await build()
  } finally {
    for (const name of await bunTemporaries(folder)) if (!before.has(name)) await rm(join(folder, name), { force: true })
  }
}

async function bunTemporaries(folder: string): Promise<string[]> {
  return (await readdir(folder)).filter((name) => bunTemporary.test(name))
}

export async function installProgram(program: Program, version: string, progress: Progress, environment: Readonly<Record<string, string | undefined>> = process.env): Promise<void> {
  const { target, isChanged } = await storeBuild(program, linkedProgramPath(storeFolder(process.env), program.name, version), progress, environment)
  const entry = await linkKeepingTwo(program.name, target)
  if (isChanged) progress.succeed(`Installed ${program.name} ${version}: Claude Code runs ${tilde(join(programsFolder(), program.name))}, which runs ${tilde(target)}`)
  const note = terminalNote(program.name, entry)
  if (note !== undefined) progress.note(note)
  else if (entry !== undefined && !(process.env['PATH'] ?? '').split(':').includes(dirname(entry))) progress.note(`Add ~/.local/bin to PATH to run ${program.name} in a terminal.`)
}

export async function installDevelopmentProgram(plugin: Plugin, session: string): Promise<void> {
  const program = await readProgram(plugin)
  if (program === undefined) return
  await storeBuild(program, developmentProgramPath(storeFolder(process.env), session, program.name), reporting(() => undefined), process.env)
}

export async function removeDevelopment(session: string): Promise<void> {
  const store = storeFolder(process.env)
  await rm(developmentPath(store, session), { force: true })
  await rm(developmentFolder(session), { recursive: true, force: true })
}

export function developmentFolder(session: string): string {
  return dirname(dirname(developmentProgramPath(storeFolder(process.env), session, 'program')))
}

async function storeBuild(program: Program, target: string, progress: Progress, environment: Readonly<Record<string, string | undefined>>): Promise<{ target: string; isChanged: boolean }> {
  return buildProgram(
    program,
    [machine],
    progress,
    async ([built]) => {
      if (await hasSameBytes(built as string, target)) return { target, isChanged: false }
      await mkdir(dirname(target), { recursive: true })
      await copyFile(built as string, `${target}.${process.pid}.tmp`)
      await chmod(`${target}.${process.pid}.tmp`, 0o755)
      await replacingProgram(program.name, () => rename(`${target}.${process.pid}.tmp`, target))
      return { target, isChanged: true }
    },
    environment,
  )
}

async function hasSameBytes(path: string, other: string): Promise<boolean> {
  const [file, copy] = [Bun.file(path), Bun.file(other)]
  return (await copy.exists()) && file.size === copy.size && Buffer.from(await file.bytes()).equals(await copy.bytes())
}

export async function buildReadsAny(program: Program, paths: readonly string[]): Promise<boolean> {
  if (paths.some((path) => relativePath(program.folder, path) !== undefined)) return true
  const entry = await scriptEntry(program)
  if (entry === undefined) return false
  const bundled = await Bun.build({ entrypoints: [entry], target: 'bun', metafile: true, throw: false })
  if (!bundled.success || bundled.metafile === undefined) return true
  const inputs = new Set(Object.keys(bundled.metafile.inputs).map((input) => resolve(input)))
  return paths.some((path) => inputs.has(path))
}

async function scriptEntry(program: Program): Promise<string | undefined> {
  const packageJson = await readJson(join(program.folder, 'package.json'))
  const bin = isObject(packageJson) ? packageJson['bin'] : undefined
  const path = typeof bin === 'string' ? bin : isObject(bin) ? bin[program.name] : undefined
  return typeof path === 'string' && /\.[cm]?[jt]sx?$/.test(path) ? join(program.folder, path) : undefined
}

export async function fetchProgram(plugin: Plugin, name: string, emit: (event: RunnerEvent) => void): Promise<void> {
  const built = linkedProgramPath(storeFolder(process.env), name, plugin.version)
  const checkout = existsSync(built) || !(await isLinked(plugin.root)) ? undefined : await readProgram(plugin)
  if (checkout?.name === name) await buildUnlessFailed(checkout, () => storeBuild(checkout, built, reporting(emit), process.env))
  const target = await programOf(plugin, name)
  if (!existsSync(target)) {
    if (plugin.repository === undefined) throw new Error(`${plugin.root}/.claude-plugin/plugin.json names no "repository", so cmod has no release to download ${name} from. Add "repository": "https://github.com/<owner>/<repo>".`)
    emit({ type: 'progress', done: 0, total: programSteps, label: `Downloading ${name} ${plugin.version}` })
    const attach = (file: string) => `The v${plugin.version} release of ${plugin.name} has no ${file} yet. Its author attaches it with cmod publish.`
    await downloadBuild(`${releaseDownloads(plugin.repository)}/v${plugin.version}`, name, target, attach, () => emit({ type: 'progress', done: 1, total: programSteps, label: `Checking ${name} ${plugin.version}` }))
  }
  emit({ type: 'progress', done: 2, total: programSteps, label: `Linking ${name}` })
  const entry = await linkKeepingTwo(name, target)
  const note = terminalNote(name, entry)
  if (note !== undefined) emit({ type: 'log', text: note })
  emit({ type: 'progress', done: programSteps, total: programSteps, label: `${name} ${plugin.version} is installed` })
}

export async function downloadBuild(release: string, name: string, target: string, missing: (file: string) => string, onCheck: () => void = () => {}): Promise<void> {
  const url = `${release}/${name}-${machine}`
  const sums = new TextDecoder().decode(await download(`${release}/SHA256SUMS`, missing('SHA256SUMS')))
  const expected = sums.split('\n').map((line) => /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim())).find((match) => match?.[2] === basename(url))?.[1]
  if (expected === undefined) throw new Error(`${release}/SHA256SUMS lists no ${basename(url)}, so cmod cannot check the download. Publish the release with cmod publish, which lists every build.`)
  const build = await download(url, missing(basename(url)))
  const actual = new Bun.CryptoHasher('sha256').update(build).digest('hex')
  if (actual !== expected) throw new Error(`${url} has SHA-256 ${actual}, but SHA256SUMS lists ${expected}, so cmod installed nothing. Publish the release again with cmod publish.`)
  const partial = `${target}.${process.pid}.tmp`
  await mkdir(dirname(target), { recursive: true })
  try {
    await Bun.write(partial, build)
    await chmod(partial, 0o755)
    onCheck()
    const check = await capture([partial, '--version']).catch((error: unknown) => ({ exitCode: 1, stdout: '', stderr: messageOf(error) }))
    if (check.exitCode !== 0) {
      const detail = (check.stderr.trim() || check.stdout.trim()).split('\n').at(-1)
      throw new Error(`${url} downloaded, but ${name} --version ${formatExit(check.exitCode, detail ?? '')}. Attach the ${machine} build of ${name} to the ${basename(release)} release.`)
    }
    await rename(partial, target)
  } finally {
    await rm(partial, { force: true })
  }
}

export async function programOf(plugin: Plugin, name: string): Promise<string> {
  const released = programPath(storeFolder(process.env), name, plugin.version)
  const built = linkedProgramPath(storeFolder(process.env), name, plugin.version)
  return existsSync(built) && (!existsSync(released) || (await isLinked(plugin.root))) ? built : released
}

function reporting(emit: (event: RunnerEvent) => void): Progress {
  const log = (text: string) => emit({ type: 'log', text })
  return {
    step: (heading) => emit({ type: 'progress', done: 0, total: programSteps, label: heading }),
    update: (_heading, done, total, label) => emit({ type: 'progress', done, total, label }),
    log,
    succeed: log,
    skip: log,
    fail: log,
    note: log,
  }
}

export async function removeProgram(name: string): Promise<boolean> {
  const entries = [join(programsFolder(), name), commandEntry(name)]
  const linked = []
  for (const entry of entries) if (await isLinkedFromStore(entry, name)) linked.push(entry)
  for (const entry of linked) await rm(entry)
  await rm(storePath('bin', name), { recursive: true, force: true })
  return linked.length > 0
}

export function programsFolder(): string {
  return storePath('programs')
}

export async function linkDownloaded(name: string, path: string, dataPath: string): Promise<void> {
  await placeLink(dataPath, path)
  await placeLink(join(programsFolder(), name), path)
  await stopCopies(name)
}

export async function stopOlderUnreadyHolders(version: string): Promise<void> {
  for (const mod of await readdir(storePath('instances')).catch(ifMissing([]))) {
    if (!pluginName.test(mod)) continue
    for (const entry of await readdir(storePath('instances', mod)).catch(ifMissing([]))) {
      if (!entry.endsWith('.json.lock') || existsSync(join(storePath('instances', mod), entry.slice(0, -'.lock'.length)))) continue
      const holder = await lockHolder(join(storePath('instances', mod), entry))
      if (holder === undefined) continue
      const pid = Number(holder.slice(0, holder.indexOf(' ')))
      const started = holder.slice(holder.indexOf(' ') + 1)
      const { stdout } = await capture(['/bin/ps', '-o', 'args=', '-p', String(pid)], { cwd: '/' })
      const binFolder = `${storePath('bin', cmodPluginName)}/`
      const holderVersion = stdout.includes(binFolder) ? stdout.slice(stdout.indexOf(binFolder) + binFolder.length).split('/')[0] : undefined
      if (holderVersion !== undefined && !isAtLeast(holderVersion, version)) await stopCopy(pid, started)
    }
  }
}

export async function stopCopy(pid: number, started: string): Promise<NodeJS.Signals | undefined> {
  if (!(await isHolding(pid, started))) return undefined
  let sent: NodeJS.Signals = 'SIGTERM'
  send(pid, sent)
  const killAt = Date.now() + killMs
  while (await isHolding(pid, started)) {
    if (sent === 'SIGTERM' && Date.now() >= killAt) send(pid, (sent = 'SIGKILL'))
    await Bun.sleep(100)
  }
  return sent
}

export async function hasExited(mod: string, name: string, session?: string): Promise<boolean> {
  const file = instancePath(storeFolder(process.env), mod, name, session)
  const copy = (await readJson(file)) as ProgramInstance | undefined
  if (copy !== undefined) return !isAlive(copy.pid)
  return existsSync(dirname(file)) && !(await isLockHeld(`${file}.lock`))
}

function send(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
  }
}

async function replacingProgram<Result>(name: string, replace: () => Promise<Result>): Promise<Result> {
  const linked = join(programsFolder(), name)
  const before = await stat(linked).catch(ifMissing(undefined))
  try {
    return await replace()
  } finally {
    const after = await stat(linked).catch(ifMissing(undefined))
    if (after !== undefined && (before === undefined || after.ino !== before.ino || after.mtimeMs !== before.mtimeMs)) await stopCopies(name)
  }
}

async function stopCopies(name: string): Promise<void> {
  const store = storeFolder(process.env)
  for (const mod of await readdir(storePath('instances')).catch(ifMissing([]))) {
    if (!pluginName.test(mod)) continue
    const copy = (await readJson(instancePath(store, mod, name))) as ProgramInstance | undefined
    if (copy !== undefined) await stopCopy(copy.pid, copy.started)
  }
}

export function folderEnvironment(name: string): { readonly CMOD_DATA: string; readonly CMOD_CACHE: string } {
  return { CMOD_DATA: dataFolder(storeFolder(process.env), name), CMOD_CACHE: cacheFolder(process.env, name) }
}

export async function moveDownloads(name: string): Promise<void> {
  const { CMOD_DATA, CMOD_CACHE } = folderEnvironment(name)
  for (const entry of await readdir(programsFolder()).catch(ifMissing([]))) {
    const downloaded = await readLink(join(programsFolder(), entry))
    if (downloaded === undefined || dirname(downloaded) !== join(CMOD_DATA, 'bin') || !(await lstat(downloaded).catch(ifMissing(undefined)))?.isFile()) continue
    const cached = join(CMOD_CACHE, 'bin', basename(downloaded))
    await mkdir(dirname(cached), { recursive: true })
    await copyFile(downloaded, cached)
    await linkDownloaded(entry, cached, downloaded)
  }
}

export async function removeData(name: string): Promise<void> {
  const folders = [dataFolder(storeFolder(process.env), name), cacheFolder(process.env, name)]
  for (const entry of await readdir(programsFolder()).catch(ifMissing([]))) {
    const target = await readLink(join(programsFolder(), entry))
    if (folders.some((folder) => target?.startsWith(`${folder}/`))) await rm(join(programsFolder(), entry))
  }
  for (const folder of folders) await rm(folder, { recursive: true, force: true })
  await deleteSecrets(name)
}

export async function restoreProgram(name: string, previous: string | undefined): Promise<void> {
  if (previous !== undefined && existsSync(previous)) await linkProgram(name, previous)
  else await removeProgram(name)
}

export async function removeLinkedBuilds(name: string): Promise<void> {
  const folder = storePath('bin', name)
  for (const version of await readdir(folder).catch(ifMissing([]))) {
    await rm(join(folder, version, `${name}.linked`), { force: true })
    await rmdir(join(folder, version)).catch(ifKept)
  }
  await rmdir(folder).catch(ifKept)
}

function ifKept(error: NodeJS.ErrnoException): void {
  if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST' && error.code !== 'ENOTDIR') ifMissing(undefined)(error)
}

function terminalNote(name: string, entry: string | undefined): string | undefined {
  if (entry === undefined) return `${tilde(commandEntry(name))} is not cmod's, so a terminal runs that ${name}. Claude Code runs cmod's.`
  const found = Bun.which(name, { PATH: process.env['PATH'] ?? '' })
  if (found !== null && resolve(found) !== entry) return `A terminal runs ${tilde(found)}, which PATH finds before ~/.local/bin. Claude Code runs cmod's ${name}.`
  return undefined
}

async function isLinkedFromStore(entry: string, name: string): Promise<boolean> {
  const target = await readLink(entry)
  return target?.startsWith(`${storePath('bin', name)}/`) === true
}

function commandEntry(name: string): string {
  return join(home(), '.local', 'bin', name)
}

export class DownloadFailed extends Error {}

export async function download(url: string, missing: string, onProgress: (received: number, size: number) => void = () => {}): Promise<ArrayBuffer> {
  const response = await fetch(url).catch((error: unknown) => {
    throw new DownloadFailed(`cmod could not reach ${new URL(url).host}: ${messageOf(error)}`)
  })
  if (response.status === 404) throw new DownloadFailed(missing)
  if (!response.ok) throw new DownloadFailed(`Downloading ${url} returned ${response.status}.`)
  const size = Number(response.headers.get('content-length'))
  const chunks: Uint8Array[] = []
  let received = 0
  for await (const chunk of response.body ?? []) {
    chunks.push(chunk)
    received += chunk.byteLength
    onProgress(received, size)
  }
  return Bun.concatArrayBuffers(chunks)
}

async function linkKeepingTwo(name: string, target: string): Promise<string | undefined> {
  const entry0 = join(programsFolder(), name)
  const previous = (await lstat(entry0).catch(ifMissing(undefined)))?.isSymbolicLink() === true ? await readlink(entry0) : undefined
  const entry = await linkProgram(name, target)
  await keepVersions(name, [target, ...(previous === undefined ? [] : [previous])])
  return entry
}

export async function keepVersions(name: string, kept: readonly string[]): Promise<void> {
  const folder = storePath('bin', name)
  const versions = (await readdir(folder).catch(ifMissing([]))).filter((entry) => /^\d+\.\d+\.\d+([-+].*)?$/.test(entry))
  const newest = versions.toSorted((one, other) => (isAtLeast(one, other) ? -1 : 1)).slice(0, 2)
  const held = name === cmodPluginName ? await heldCmodVersion() : undefined
  const keep = new Set([...kept.filter((path) => path.startsWith(`${folder}/`)).map((path) => path.slice(folder.length + 1).split('/')[0]), ...newest, held])
  for (const version of versions) if (!keep.has(version)) await rm(join(folder, version), { recursive: true, force: true })
}

async function linkProgram(name: string, target: string): Promise<string | undefined> {
  await replacingProgram(name, () => placeLink(join(programsFolder(), name), target))
  const entry = commandEntry(name)
  if ((await lstat(entry).catch(ifMissing(undefined))) !== undefined && !(await isLinkedFromStore(entry, name))) return undefined
  await placeLink(entry, target)
  return entry
}

async function placeLink(entry: string, target: string): Promise<void> {
  const partial = `${entry}.${process.pid}.tmp`
  await mkdir(dirname(entry), { recursive: true })
  await rm(partial, { force: true })
  await symlink(target, partial)
  await rename(partial, entry)
}
