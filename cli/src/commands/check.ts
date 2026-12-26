import { existsSync, realpathSync } from 'node:fs'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { builtinModules } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { isAtLeast, isObject, scriptPaths, scriptsSha256 } from '@cmodjs/core/src/records.js'
import { bunYaml } from '@cmodjs/core/src/runtime/bun.js'
import { formatOf, readMetadata, sidecarSuffix } from '@cmodjs/core/src/utils/metadata.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { installedPlugins, isValidatorUnfinished, linkedFolders, loadedCopy, loadRefusal, readHarness, releaseRefusal, withHarness, type InstalledPlugin } from '../harness-client.js'
import { listFiles, readJson, readText, writeAtomically, type WriteText } from '../files.js'
import { cmodFloor, cmodRangeOf, installPackages, raisedCmodRange, readDeclared, readPlugin, writeCmodFloor, writeHotkeys, writeUserConfig, writeVersion, type Declared, type Plugin } from '../plugin.js'
import { bunArgv, capture, run as runCommand } from '../process.js'
import { declaredMachines, machineWords, unsupportedSystems } from '../program.js'
import { interruptProgress, startProgress, type Progress } from '../progress.js'
import { buildRelease, releasedFiles } from './publish.js'
import * as update from './update.js'
import { withoutIgnored } from './watch.js'
import { storePath } from '../store.js'

export const summary = 'Run every check on a mod, each failure with its fix.'

export const help = `Usage: cmod check [path]

${summary}

Runs every check this device can run on the mod at path (default: the current
folder): installs its packages, checks its layout and that each step runs a
script, checks each download covers the machines its "os" and "cpu" list,
writes the options defineMod declares into plugin.json userConfig and its
hotkeys into package.json "cmod.hotkeys",
builds its release as cmod publish does and validates the release with
claude plugin validate --strict, compiles it against Claude Code's API with
tsconfig.json and, when it
exists, tests/tsconfig.json,
lints it, runs its tests with bun test and with claude plugin test, and checks
its name. Each failure names its fix.`

type Result = { status: 'pass' | 'skip'; text: string } | { status: 'fail'; text: string; fix: string }

// A check that writes a file another check reads sets writes, so it ends before any other check starts.
type Check = { heading: string; writes?: true; run(plugin: Plugin, write: WriteText): Promise<Result> }

const typescript = { name: 'typescript', version: '7.0.2', program: 'tsc' }
const oxlint = { name: 'oxlint', version: '1.86.0', program: 'oxlint' }
const skippedFolders = new Set(['node_modules', '.git', 'target', '.target'])
const componentNames = ['skills', 'commands', 'agents', 'hooks', 'monitors', 'output-styles', 'themes', 'workflows', 'bin', 'settings.json', '.mcp.json', '.lsp.json', 'SKILL.md']

const packagesCheck: Check = { heading: 'Installing packages', writes: true, run: checkPackages }

const typesCheck: Check = { heading: "Writing Claude Code's types", writes: true, run: checkTypes }

const releaseCheck: Check = { heading: 'Building and validating the release', run: checkRelease }

export const publishChecks: readonly Check[] = [
  { heading: 'Checking the layout', run: checkLayout },
  { heading: 'Checking the version', writes: true, run: checkVersion },
  { heading: 'Checking the steps', run: checkSteps },
  { heading: 'Checking the machines', run: checkMachines },
  { heading: 'Checking the permission check hooks', run: checkPermissionCheck },
  { heading: 'Reading the metadata', run: checkMetadata },
  { heading: 'Writing the options and hotkeys', writes: true, run: checkOptions },
  { heading: 'Pinning the cmod plugin', writes: true, run: checkCmodFloor },
  { heading: 'Checking imports', run: checkImports },
  { heading: 'Looking for prebuilt binaries', run: checkBinaries },
]

const checks: Check[] = [
  packagesCheck,
  ...publishChecks,
  typesCheck,
  releaseCheck,
  { heading: 'Loading the checkout', run: checkCheckoutLoads },
  { heading: "Compiling against Claude Code's API", run: checkCompiles },
  { heading: 'Linting', run: checkLint },
  { heading: 'Running tests', run: checkTests },
  { heading: "Running tests in Claude Code's test kit", run: checkPluginTests },
  { heading: 'Checking the plugin name', run: checkNameConflict },
]

export async function run(argv: string[]): Promise<number> {
  const { positionals } = parseArgs({ args: argv, allowPositionals: true, options: {} })
  if (positionals.length > 1) throw new Error(`cmod check takes at most one path.\n\n${help}`)
  const plugin = await readPlugin(positionals[0] ?? '.')
  const counts = await runChecks(plugin, startProgress(), checks, writeAtomically)
  process.stdout.write(`\n${plugin.name}: ${counts.pass} passed, ${counts.fail} failed, ${counts.skip} skipped\n`)
  return counts.fail > 0 ? 1 : 0
}

export async function runChecks(plugin: Plugin, progress: Progress, chosen: readonly Check[], write: WriteText): Promise<Record<Result['status'], number>> {
  const counts = { pass: 0, fail: 0, skip: 0 }
  const attempt = (check: Check) => check.run(plugin, write).catch((error: unknown): Result => (error instanceof UnwrittenFix ? { status: 'fail', text: `${relative(plugin.root, error.path)} differs from what cmod check writes`, fix: `Run cmod check, which writes it, commit ${relative(plugin.root, error.path)}, then run the command again.` } : { status: 'fail', text: `${check.heading} could not run`, fix: messageOf(error) }))
  const show = (result: Result) => {
    counts[result.status] += 1
    if (result.status === 'pass') progress.succeed(result.text)
    if (result.status === 'skip') progress.skip(result.text)
    if (result.status === 'fail') progress.fail(`${result.text}\n    fix: ${result.fix}`)
  }
  for (const check of chosen.filter((each) => each.writes === true)) {
    progress.step(check.heading)
    show(await attempt(check))
  }
  const reading = chosen.filter((each) => each.writes !== true).map((check) => ({ check, result: attempt(check) }))
  for (const { check, result } of reading) {
    progress.step(check.heading)
    show(await result)
  }
  return counts
}

class UnwrittenFix extends Error {
  readonly path: string

  constructor(path: string) {
    super(`${path} differs from what cmod check writes.`)
    this.path = path
  }
}

export const refuseWrites: WriteText = async (path) => {
  throw new UnwrittenFix(path)
}

async function checkPackages(plugin: Plugin): Promise<Result> {
  try {
    if (!(await installPackages(plugin))) return { status: 'skip', text: 'No package.json, so no packages to install' }
    return { status: 'pass', text: 'Packages installed from package.json' }
  } catch (error) {
    return { status: 'fail', text: `Installing packages failed: ${messageOf(error)}`, fix: 'Fix the dependencies in package.json, then run cmod check again.' }
  }
}

async function checkLayout(plugin: Plugin): Promise<Result> {
  const problems: string[] = []
  if (existsSync(join(plugin.root, 'bin'))) problems.push('a root bin/ folder, which claude.ai and Cowork refuse: move the program into cli/, and cmod publish builds it')
  if (existsSync(join(plugin.root, 'target'))) problems.push('a root target/ folder: build a Rust program inside cli/, with target-dir = ".target" in cli/.cargo/config.toml')
  const dependencies = plugin.packageJson?.['devDependencies']
  if (isObject(dependencies) && Object.keys(dependencies).length > 0) problems.push(`devDependencies in package.json (${Object.keys(dependencies).join(', ')}): Claude Code installs them for every user, so move each into dependencies or drop it`)
  if (problems.length > 0) return { status: 'fail', text: `The layout has ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}`, fix: problems.join('\n    fix: ') }
  const parts = (await readdir(plugin.root)).filter((entry) => componentNames.includes(entry))
  return { status: 'pass', text: `The layout fits a mod. Claude Code loads these root entries as parts of ${plugin.name}: ${parts.join(', ') || 'none'}` }
}

async function checkVersion(plugin: Plugin, write: WriteText): Promise<Result> {
  if (plugin.packageJson === undefined) return { status: 'skip', text: 'No package.json, so the version is the one in plugin.json' }
  const manifest = await readJson(join(plugin.root, '.claude-plugin', 'plugin.json'))
  const listed = isObject(manifest) && typeof manifest['version'] === 'string' ? manifest['version'] : undefined
  if (listed !== undefined && listed !== plugin.version) return { status: 'fail', text: `package.json is at ${plugin.version}, and plugin.json is at ${listed}`, fix: `Set "version" in .claude-plugin/plugin.json to ${plugin.version}, or raise it in package.json.` }
  const isWritten = await writeVersion(plugin.root, plugin.version, write)
  return { status: 'pass', text: `${isWritten ? 'Wrote' : 'package.json holds'} the version ${plugin.version}` }
}

async function checkSteps(plugin: Plugin): Promise<Result> {
  if (plugin.steps.install === undefined && plugin.steps.uninstall === undefined) return { status: 'skip', text: 'No install or uninstall step, so no step to check' }
  try {
    await scriptsSha256(plugin.steps, { read: (path) => readText(join(plugin.root, path)), list: (folder) => listFiles(join(plugin.root, folder)) })
  } catch (error) {
    return { status: 'fail', text: 'The steps have a problem', fix: messageOf(error) }
  }
  return { status: 'pass', text: 'Each step runs a script in the mod, and cmod runs the steps again when anything in its folder changes' }
}

async function checkMachines(plugin: Plugin): Promise<Result> {
  const unsupported = unsupportedSystems(plugin.packageJson)
  const fix = 'cmod runs mods on "darwin" on "arm64", and on "linux" on "arm64" and "x64". List only those in the "os" and "cpu" keys of package.json.'
  if (unsupported.length > 0) return { status: 'fail', text: `package.json "os" and "cpu" list ${unsupported.join(', ')}, which cmod does not run mods on`, fix }
  const declared = declaredMachines(plugin.packageJson)
  if (declared.length === 0) return { status: 'fail', text: 'package.json "os" and "cpu" leave no machine for the mod to run on', fix }
  const install = plugin.steps.install === undefined ? '' : (await Promise.all(scriptPaths(plugin.steps.install).map((path) => readText(join(plugin.root, path))))).join('\n')
  const problems = downloadsIn(install).flatMap(({ program, listed }) => declared.filter((each) => !listed.includes(each)).map((each) => `${program} has no download for ${each}`))
  if (problems.length > 0) return { status: 'fail', text: `The install step misses a download the mod needs on ${machineWords(declared)}`, fix: `${problems.join(', ')}. Add a <machine> <url> <sha256> line for each, or list only the machines it downloads for in the "os" and "cpu" keys of package.json.` }
  return { status: 'pass', text: `${plugin.name} runs on ${machineWords(declared)}${install === '' ? '' : ', and the install step downloads a program for each'}` }
}

function downloadsIn(script: string): { program: string; listed: string[] }[] {
  return [...script.replace(/\\\n/g, ' ').matchAll(/\bcmod download\s+(\S+)((?:[ \t]+\S+)*)/g)].map((match) => {
    const words = (match[2] ?? '').trim().split(/\s+/)
    return { program: match[1] as string, listed: words.filter((_, index) => index % 3 === 0) }
  })
}

const permissionlessCore = '5.0.0'

async function checkPermissionCheck(plugin: Plugin, write: WriteText): Promise<Result> {
  const declared = plugin.packageJson?.['cmod']
  const core = await readJson(join(plugin.root, 'node_modules', '@cmodjs', 'core', 'package.json'))
  const coreVersion = isObject(core) && typeof core['version'] === 'string' ? core['version'] : undefined
  if (isObject(declared) && declared['permissions'] !== undefined && coreVersion !== undefined && isAtLeast(coreVersion, permissionlessCore)) {
    return { status: 'fail', text: `package.json "cmod" still declares "permissions", which @cmodjs/core ${coreVersion} no longer has`, fix: 'Delete "permissions" from package.json "cmod", and write "approve": true there if the mod approves tool calls.' }
  }
  let sources: Source[]
  try {
    sources = await sourcesOf(plugin.root)
  } catch (error) {
    return { status: 'fail', text: messageOf(error), fix: 'Fix the syntax error, then run cmod check again.' }
  }
  const hasPermissionCheck = /\bregisterPermissionCheck\s*\(/.test(sources.find(({ file }) => file === registerFile)?.code ?? '')
  const hearing = hasPermissionCheck ? undefined : sources.find(({ code }) => permissionListener.test(code) || answersPermissions(code))
  if (hearing !== undefined) return { status: 'fail', text: `${hearing.file} hears Claude Code's permission check, and hooks/register.ts does not call registerPermissionCheck`, fix: 'Add registerPermissionCheck(addHook) after registerMod in hooks/register.ts, then run cmod check again.' }
  const isAdded = hasPermissionCheck && plugin.steps.approve !== true && sources.some(({ code }) => approvesCalls(code))
  if (isAdded) {
    const path = join(plugin.root, 'package.json')
    const manifest = (await readJson(path)) as Record<string, unknown>
    const steps = isObject(manifest['cmod']) ? manifest['cmod'] : {}
    await write(path, `${JSON.stringify({ ...manifest, cmod: { ...steps, approve: true } }, null, 2)}\n`)
  }
  if (!isAdded && plugin.steps.approve !== true) return { status: 'skip', text: "The mod approves none of Claude's tool calls" }
  const added = isAdded ? 'Added "approve": true to package.json "cmod", because the mod allows or asks on Claude Code\'s permission check\n    ' : ''
  return { status: 'pass', text: `${added}The mod approves Claude's tool calls, so its release keeps its allow and ask answers\n    Anthropic's plugin directory does not list a mod that approves Claude's tool calls` }
}

const registerFile = join('hooks', 'register.ts')

const scriptFile = /\.(m?[jt]sx?|cts|cjs)$/

const permissionListener = /\bonPermission(?:Check|Request)\s*\(/

const claudeCodeImport = /\b(?:from|import)\s*\(?\s*['"]claude-code['"]/

const answersPermissions = (code: string) => /\bbeforePermission(?:Check|Request)\s*\(/.test(code) || /\bimport\s*\{[^}]*\bpermissions\b[^}]*\}\s*from\s*['"][^'"]*\/jobs\/permissions\.js['"]/.test(code)

const approvesCalls = (code: string) => answersPermissions(code) && /\b(?:allow\s*:\s*true|ask\s*:)/.test(code)

type Source = { readonly file: string; readonly code: string }

async function sourcesOf(root: string): Promise<Source[]> {
  const source = join(root, 'src')
  const files = [join(root, registerFile), ...(existsSync(source) ? await walk(source, root) : [])].filter((file) => scriptFile.test(file) && !/\.test\.[^.]+$/.test(file))
  return Promise.all(files.map(async (file) => ({ file: relative(root, file), code: codeOf(relative(root, file), (await readText(file)) ?? '') })))
}

function transpilerOf(file: string): Bun.Transpiler {
  const loader = file.slice(file.lastIndexOf('.') + 1).replace(/^[mc]/, '')
  return new Bun.Transpiler({ loader: loader === 'js' ? 'jsx' : (loader as 'jsx' | 'ts' | 'tsx') })
}

function parsed<Value>(file: string, read: () => Value): Value {
  try {
    return read()
  } catch (error) {
    throw new Error(`${file} does not parse: ${messageOf(error)}`)
  }
}

function codeOf(file: string, text: string): string {
  return parsed(file, () => transpilerOf(file).transformSync(withoutShebang(text)))
}

function importsIn(file: string, text: string): string[] {
  return parsed(file, () => transpilerOf(file).scanImports(withoutShebang(text)).map((each) => each.path))
}

function withoutShebang(text: string): string {
  return text.startsWith('#!') ? text.replace(/^#![^\n]*/, '') : text
}

async function checkMetadata(plugin: Plugin): Promise<Result> {
  const problems: string[] = []
  let count = 0
  const released = await releasedFiles(plugin).catch((error: unknown) => messageOf(error))
  if (typeof released === 'string') return { status: 'skip', text: `No metadata read, because ${released}` }
  for (const file of released.map((path) => join(plugin.root, path))) {
    if (file.endsWith(sidecarSuffix)) continue
    const extensionless = !basename(file).includes('.')
    const format = formatOf(file, extensionless ? (await readText(file))?.split('\n', 1)[0] : undefined)
    const holder = format.type === 'sidecar' ? `${file}${sidecarSuffix}` : file
    if (!existsSync(holder)) continue
    const text = (await readText(holder)) ?? ''
    try {
      if (Object.keys(readMetadata(text, format, bunYaml).metadata).length > 0) count += 1
    } catch (error) {
      problems.push(`${relative(plugin.root, holder)} ${messageOf(error)}`)
    }
  }
  if (problems.length > 0) return { status: 'fail', text: `${problems.length} file${problems.length === 1 ? '' : 's'} with metadata cmod cannot read`, fix: problems.join('\n    fix: ') }
  if (count === 0) return { status: 'skip', text: 'No file in the mod holds metadata' }
  return { status: 'pass', text: `cmod reads the metadata of ${count === 1 ? '1 file' : `${count} files`}` }
}

async function checkOptions(plugin: Plugin, write: WriteText): Promise<Result> {
  let declared: Declared
  try {
    declared = await readDeclared(plugin.root)
  } catch (error) {
    return { status: 'fail', text: messageOf(error), fix: 'Fix the error, then run cmod check again.' }
  }
  if (declared.type === 'no-hooks') return { status: 'skip', text: 'No hooks module in hooks/hooks.json, so no options or hotkeys to read' }
  if (declared.type === 'no-core') return { status: 'skip', text: 'No @cmodjs/core in node_modules, so no options or hotkeys to read' }
  if (declared.type === 'old-core') return { status: 'skip', text: 'The @cmodjs/core in node_modules has no options. Raise it in package.json to read them' }
  const options = Object.keys(declared.userConfig)
  const hotkeys = Object.keys(declared.hotkeys)
  const isOptionsWritten = await writeUserConfig(plugin.root, declared.userConfig, write)
  const isHotkeysWritten = await writeHotkeys(plugin.root, declared.hotkeys, write)
  const lines = [
    ...(options.length === 0 ? (isOptionsWritten ? ['Removed userConfig from plugin.json, as defineMod declares no options'] : []) : [`${isOptionsWritten ? 'Wrote' : 'plugin.json userConfig holds'} the ${options.length === 1 ? 'option' : `${options.length} options`} defineMod declares${isOptionsWritten ? ' into plugin.json userConfig' : ''}: ${options.join(', ')}`]),
    ...(hotkeys.length === 0 ? (isHotkeysWritten ? ['Removed "cmod.hotkeys" from package.json, as defineMod declares no hotkeys'] : []) : [`${isHotkeysWritten ? 'Wrote' : 'package.json "cmod.hotkeys" holds'} the ${hotkeys.length === 1 ? 'hotkey' : `${hotkeys.length} hotkeys`} defineMod declares${isHotkeysWritten ? ' into package.json "cmod.hotkeys"' : ''}: ${hotkeys.join(', ')}`]),
  ]
  if (lines.length === 0) return { status: 'skip', text: 'defineMod declares no options and no hotkeys' }
  return { status: 'pass', text: lines.join('\n    ') }
}

async function checkCmodFloor(plugin: Plugin, write: WriteText): Promise<Result> {
  const floor = await cmodFloor(plugin)
  if (floor === undefined) return { status: 'skip', text: plugin.name === 'cmod' ? 'The cmod plugin depends on no cmod' : 'No @cmodjs/core 4 or later in node_modules, so the mod keeps its own cmod range' }
  const { core, cmod } = floor
  const range = raisedCmodRange(cmodRangeOf(await readJson(join(plugin.root, '.claude-plugin', 'plugin.json'))), cmod)
  const isOlder = (copy: InstalledPlugin) => !isAtLeast(copy.version, cmod)
  let copies = await cmodCopies(realpathSync(plugin.root))
  const isUpdated = copies.some((copy) => !copy.isLinked && isOlder(copy))
  if (isUpdated) {
    const resumeProgress = interruptProgress()
    await update.run(['cmod']).finally(resumeProgress)
    copies = await cmodCopies(realpathSync(plugin.root))
  }
  const [oldest] = copies
    .filter((copy) => !copy.isLinked)
    .map((copy) => copy.version)
    .toSorted((one, other) => (isAtLeast(one, other) ? 1 : -1))
  if (oldest !== undefined && !isAtLeast(oldest, cmod)) return { status: 'fail', text: `@cmodjs/core ${core} needs cmod ${cmod}, and the newest cmod Claude Code can install here is ${oldest}`, fix: `Install @cmodjs/core ${oldest} with bun add @cmodjs/core@${oldest}, then run cmod check again.` }
  const linked = copies.find((copy) => copy.isLinked && isOlder(copy))
  if (linked !== undefined) return { status: 'fail', text: `cmod is linked from ${linked.installPath}, at ${linked.version}`, fix: `Pull it to ${cmod} or newer, then run cmod check again.` }
  const isWritten = await writeCmodFloor(plugin.root, range, write)
  const floorText = `the oldest cmod the @cmodjs/core ${core} this mod bundles runs on`
  const lines = [
    ...(isUpdated && oldest !== undefined ? [`Updated cmod to ${oldest} through Claude Code, so it runs the @cmodjs/core this mod bundles`] : []),
    `${isWritten ? 'Wrote' : 'plugin.json holds'} the cmod dependency "${range}", ${range === `>=${cmod}` ? `${floorText}, so every newer cmod runs it` : `the minimum the mod names, above cmod ${cmod}, ${floorText}`}`,
  ]
  return { status: 'pass', text: lines.join('\n    ') }
}

async function cmodCopies(folder: string): Promise<InstalledPlugin[]> {
  const listed = (await installedPlugins()).filter((plugin) => plugin.name === 'cmod')
  const loaded = await Promise.all([...new Set(listed.map((plugin) => plugin.id))].map((id) => loadedCopy(listed, id, folder)))
  return loaded.filter((copy) => copy !== undefined)
}

async function checkImports(plugin: Plugin): Promise<Result> {
  const problems: string[] = []
  const cli = join(plugin.root, 'cli') + sep
  for (const file of (await releasedFiles(plugin)).map((path) => join(plugin.root, path))) {
    if (!scriptFile.test(file)) continue
    const isSource = file.startsWith(join(plugin.root, 'src') + sep)
    const isBinding = file.startsWith(join(plugin.root, 'claude-code') + sep)
    const text = (await readText(file)) ?? ''
    let specifiers: string[]
    try {
      specifiers = importsIn(relative(plugin.root, file), text)
    } catch (error) {
      problems.push(messageOf(error))
      continue
    }
    if (!isBinding && claudeCodeImport.test(text)) problems.push(`${relative(plugin.root, file)} imports claude-code: import each type from @cmodjs/core instead. A component returns JSX.Element and takes JSX.Children with no import, element props such as BoxProps and Color come from ui/elements.js, and the rest from mod.js`)
    for (const specifier of specifiers) {
      if (specifier.startsWith('.') && resolve(dirname(file), specifier).startsWith(cli)) problems.push(`${relative(plugin.root, file)} imports ${specifier} from cli/, which the release leaves out: move the shared code into src/`)
      if (isSource && isBuiltin(specifier)) problems.push(`${relative(plugin.root, file)} imports ${specifier}: Claude Code runs mods with no Node or Bun, so use fs, process, or http, imported from @cmodjs/core/mod.js`)
    }
  }
  if (problems.length > 0) return { status: 'fail', text: `${problems.length} ${problems.length === 1 ? 'problem' : 'problems'} with the mod's imports`, fix: problems.join('\n    fix: ') }
  return { status: 'pass', text: 'Imports reach only the mod and its packages' }
}

async function checkBinaries(plugin: Plugin): Promise<Result> {
  const binaries: string[] = []
  for (const file of await walk(plugin.root)) {
    const head = await Bun.file(file).slice(0, 4).bytes()
    const magic = [...head].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    if (['7f454c46', 'feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'].includes(magic)) binaries.push(relative(plugin.root, file))
  }
  if (binaries.length > 0) return { status: 'fail', text: `Prebuilt binaries in the mod: ${binaries.join(', ')}`, fix: 'Delete them. A program lives as source in cli/, and cmod publish builds it and attaches the builds to the release.' }
  return { status: 'pass', text: 'No prebuilt binaries outside cli/' }
}

async function checkCheckoutLoads(plugin: Plugin): Promise<Result> {
  const refusal = await loadRefusal(plugin.root).catch(unfinishedOr)
  if (typeof refusal === 'object') return refusal
  if (refusal !== undefined) return { status: 'fail', text: `Claude Code refuses to load this checkout, which cmod link and claude --plugin-dir load as it is:\n${refusal.split('\n').map((line) => `      ${line}`).join('\n')}`, fix: 'Fix each reason it names, such as a hooks module that imports a package by name where the checkout needs a relative path, then run cmod check again.' }
  return { status: 'pass', text: 'Claude Code loads the checkout as cmod link and claude --plugin-dir load it' }
}

function unfinishedOr(error: unknown): Result {
  if (isValidatorUnfinished(error)) return { status: 'fail', text: error.message, fix: 'Nothing in the mod is wrong that Claude Code reported. Run cmod check again once the computer is less busy.' }
  throw error
}

async function checkRelease(plugin: Plugin): Promise<Result> {
  const output = await mkdtemp(join(tmpdir(), `cmod-check-${plugin.name}-`))
  try {
    const release = await buildRelease(plugin, output).catch((error: unknown) => messageOf(error))
    if (typeof release === 'string') return { status: 'fail', text: release, fix: 'Fix each error, then run cmod check again.' }
    const failure = await releaseRefusal(release.tree).catch(unfinishedOr)
    if (typeof failure === 'object') return failure
    if (failure !== undefined) return { status: 'fail', text: `The release cmod publish would build fails claude plugin validate --strict:\n${failure.split('\n').map((line) => `      ${line}`).join('\n')}`, fix: 'Fix each error and warning it names, then run cmod check again.' }
    return { status: 'pass', text: `Built the release as cmod publish builds it${release.bundle === undefined ? '' : `, with the hooks module and its packages bundled into hooks/${release.bundle}`}, and claude plugin validate --strict passed on it` }
  } finally {
    await rm(output, { recursive: true, force: true })
  }
}

const typesFolder = join('.claude-plugin', 'types')

// The types stay when Claude Code wrote them whole, because writing them again runs a Claude Code session.
async function isWritten(folder: string): Promise<boolean> {
  return existsSync(join(folder, 'tsconfig.json')) && (await readdir(folder, { recursive: true })).every((entry) => existsSync(join(folder, entry)))
}

async function checkTypes(plugin: Plugin): Promise<Result> {
  if (!existsSync(join(plugin.root, 'tsconfig.json'))) return { status: 'skip', text: 'The mod has no tsconfig.json, so it needs no Claude Code types' }
  const folder = join(plugin.root, typesFolder)
  if (!(await isWritten(folder))) {
    const files = await withHarness('cmod check', (harness) => harness.types({ path: plugin.root })).catch((error: unknown) => {
      const [text = '', ...fix] = messageOf(error).split('. ')
      if (!text.includes('which this computer does not have')) throw error
      return { text: `${text}.`, fix: fix.join('. ') }
    })
    if ('fix' in files) return { status: 'fail', text: files.text, fix: files.fix }
    await rm(folder, { recursive: true, force: true })
    for (const { path, text } of files) await writeAtomically(join(plugin.root, path), text)
  }
  return { status: 'pass', text: 'Claude Code wrote the types the mod compiles against' }
}

async function checkCompiles(plugin: Plugin): Promise<Result> {
  if (!existsSync(join(plugin.root, 'tsconfig.json'))) return { status: 'skip', text: 'Compiling skipped: the mod has no tsconfig.json' }
  if (!existsSync(join(plugin.root, '.claude-plugin', 'types', 'tsconfig.json'))) return { status: 'skip', text: "Compiling skipped: Claude Code's types are not written" }
  const tool = await fetchTool(typescript)
  if (typeof tool !== 'string') return tool
  const configs = ['tsconfig.json', 'tests/tsconfig.json'].filter((config) => existsSync(join(plugin.root, config)))
  const outputs: string[] = []
  for (const config of configs) {
    const result = await runTool(tool, ['-p', join(plugin.root, config), '--noEmit'], plugin.root)
    if (result.exitCode !== 0) outputs.push(`${config}:\n${result.output}`)
  }
  if (outputs.length > 0) return { status: 'fail', text: `tsc ${typescript.version} found type errors:\n${indent(outputs.join('\n'))}`, fix: 'Fix each error, then run cmod check again.' }
  return { status: 'pass', text: `tsc ${typescript.version} found no type errors with ${configs.join(' and ')}` }
}

async function checkLint(plugin: Plugin): Promise<Result> {
  const tool = await fetchTool(oxlint)
  if (typeof tool !== 'string') return tool
  const config = existsSync(join(plugin.root, '.oxlintrc.json')) ? ['-c', join(plugin.root, '.oxlintrc.json')] : []
  const result = await runTool(tool, [...config, '--ignore-pattern', 'cli/**', '--ignore-pattern', 'node_modules/**', '.'], plugin.root)
  if (result.exitCode !== 0) return { status: 'fail', text: `oxlint ${oxlint.version} found problems:\n${indent(result.output)}`, fix: 'Fix each problem, or change the rule in .oxlintrc.json, then run cmod check again.' }
  return { status: 'pass', text: `oxlint ${oxlint.version} found no problems${config.length > 0 ? ' with the mod\'s .oxlintrc.json' : ''}` }
}

async function checkTests(plugin: Plugin): Promise<Result> {
  const tests = (await testFiles(plugin)).filter((test) => !test.isKitTest).map((test) => `./${relative(plugin.root, test.path)}`)
  if (tests.length === 0) return { status: 'skip', text: 'No *.test.ts files for bun test, so no tests ran' }
  const bun = bunArgv('test', '--parallel=4', ...tests)
  const result = await capture(bun.argv, { cwd: plugin.root, env: bun.env })
  const summary = (result.stdout + result.stderr).trim().split('\n').filter((line) => /^\s*\d+ (pass|fail)/.test(line)).map((line) => line.trim()).join(', ')
  if (result.exitCode !== 0) return { status: 'fail', text: `bun test failed:\n${indent(result.stdout + result.stderr)}`, fix: 'Fix the failing tests, then run cmod check again.' }
  return { status: 'pass', text: `bun test passed: ${summary}` }
}

async function checkPluginTests(plugin: Plugin): Promise<Result> {
  const result = await readHarness('cmod check', (harness) => harness.test({ path: plugin.root }))
  if ('refuse' in result) return { status: 'fail', text: `claude plugin test failed:\n${indent(result.refuse)}`, fix: 'Fix the failing tests, then run cmod check again.' }
  if (!result.hasTests) return { status: 'skip', text: 'No test imports claude-code/testing, so claude plugin test had nothing to run' }
  return { status: 'pass', text: 'claude plugin test passed' }
}

export async function testFiles(plugin: Plugin): Promise<{ path: string; isKitTest: boolean }[]> {
  const tests = []
  const root = await testRoot(plugin.root)
  if (!existsSync(root)) return []
  for (const path of await walk(root, plugin.root)) {
    if (/\.test\.[jt]sx?$/.test(path)) tests.push({ path, isKitTest: /['"]claude-code\/testing['"]/.test((await readText(path)) ?? '') })
  }
  return tests
}

async function testRoot(folder: string): Promise<string> {
  const config = await readText(join(folder, 'bunfig.toml'))
  const test: unknown = config === undefined ? undefined : Bun.TOML.parse(config)
  const root = isObject(test) && isObject(test['test']) ? test['test']['root'] : undefined
  return typeof root === 'string' ? join(folder, root) : folder
}

async function checkNameConflict(plugin: Plugin): Promise<Result> {
  const skills = dirname(plugin.root)
  if (!(skills.endsWith(`${sep}.claude${sep}skills`) && existsSync(join(dirname(dirname(skills)), '.git')))) return { status: 'pass', text: `${plugin.name} is not project-scope, so no project plugin can hide it` }
  const taken = (await installedPlugins()).filter((installed) => installed.name === plugin.name && !installed.id.endsWith('@skills-dir')).map((installed) => installed.id)
  for (const folder of await linkedFolders()) {
    const manifest = await readJson(join(folder, '.claude-plugin', 'plugin.json'))
    if (isObject(manifest) && manifest['name'] === plugin.name) taken.push(`${folder} (linked)`)
  }
  if (taken.length > 0) return { status: 'fail', text: `${taken.join(', ')} has the name ${plugin.name} and hides this project plugin`, fix: `Rename this plugin or ${taken.join(', ')}, then run cmod check again.` }
  return { status: 'pass', text: `No other plugin is named ${plugin.name}` }
}

async function fetchTool(tool: { name: string; version: string; program: string }): Promise<string | Result> {
  const folder = storePath('tools', tool.program, tool.version)
  const program = join(folder, 'node_modules', '.bin', tool.program)
  if (existsSync(program)) return program
  try {
    await writeAtomically(join(folder, 'package.json'), `${JSON.stringify({ private: true, dependencies: { [tool.name]: tool.version } }, null, 2)}\n`)
    const bun = bunArgv('install')
    await runCommand(bun.argv, { cwd: folder, env: bun.env })
    return program
  } catch (error) {
    return { status: 'skip', text: `${tool.program} skipped: fetching ${tool.name} ${tool.version} failed (${messageOf(error).split('\n')[0]}). Check the network, then run cmod check again.` }
  }
}

async function runTool(program: string, args: string[], cwd: string): Promise<{ exitCode: number; output: string }> {
  const bun = bunArgv(program, ...args)
  const result = await capture(bun.argv, { cwd, env: bun.env })
  return { exitCode: result.exitCode, output: (result.stdout + result.stderr).trim() }
}

async function walk(folder: string, root = folder): Promise<string[]> {
  const files = (await filesBelow(folder, root)).map((file) => relative(root, file))
  const kept = await withoutIgnored(root, files).catch((error: unknown) => {
    process.stderr.write(`cmod check: checks every file in ${root}, because git could not say which files it ignores: ${messageOf(error)}\n`)
    return files
  })
  return kept.map((file) => join(root, file))
}

async function filesBelow(folder: string, root: string): Promise<string[]> {
  const files: string[] = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory() && !skippedFolders.has(entry.name) && path !== join(root, 'cli') && path !== join(root, '.claude-plugin', 'types')) files.push(...(await filesBelow(path, root)))
    if (entry.isFile()) files.push(path)
  }
  return files
}

function isBuiltin(specifier: string): boolean {
  return specifier.startsWith('node:') || specifier === 'bun' || specifier.startsWith('bun:') || builtinModules.includes(specifier.split('/')[0] as string)
}

function indent(text: string): string {
  return text.trim().split('\n').slice(-30).map((line) => `      ${line}`).join('\n')
}
