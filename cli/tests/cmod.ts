import { Database } from 'bun:sqlite'
import { existsSync, writeFileSync } from 'node:fs'
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { readSteps, scriptsSha256, serveSocketPath, storeFolder } from '@cmodjs/core/src/records.js'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { listenMethod, methodName, onMethod, type Heard } from '@cmodjs/core/src/runtime/interfaces.js'
import { addressCall, connectRpc } from '@cmodjs/core/src/runtime/rpc.js'
import { ifMissing, listFiles, readText, writeAtomically } from '../src/files.js'
import { capture, type Captured, type RunOptions } from '../src/process.js'
import { cmodBinary } from './cmod-binary.js'

export const spawningTestLimitMs = 60_000

const homes: string[] = []
type Started = { readonly exitCode: number | null; readonly exited: Promise<number>; kill(signal: NodeJS.Signals): void }
const started: (() => Promise<void>)[] = []
const temporaryRoot = await realpath(tmpdir())

export const cmodExecutable = `#!/bin/sh
exec "${cmodBinary}" "$@"
`

export const cmodOfStep = 'cmod=$PPID; [ "$(ps -o comm= -p $cmod)" = sh ] && cmod=$(ps -o ppid= -p $cmod | tr -d " ")'

export const cmodPluginListed =[{ id: 'cmod@cmod', version: '0.1.0', scope: 'user', enabled: true, installPath: '/cmod' }]

const marketplaces = `const [action, value, flag, scope] = process.argv.slice(1)
const fs = require("node:fs")
const path = require("node:path")
const config = process.env.CLAUDE_CONFIG_DIR || process.env.HOME + "/.claude"
const knownFile = config + "/plugins/known_marketplaces.json"
const userFile = config + "/settings.json"
const localFile = path.join(process.cwd(), ".claude", "settings.local.json")
const read = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {})
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\\n")
}
const known = read(knownFile)
if (action === "list") {
  console.log(JSON.stringify(Object.entries(known).map(([name, entry]) => ({ name, source: entry.source.source, path: entry.source.path, repo: entry.source.repo, installLocation: entry.installLocation }))))
  process.exit(0)
}
if (action === "add") {
  const isFolder = value.startsWith("/")
  const name = isFolder ? JSON.parse(fs.readFileSync(value + "/.claude-plugin/marketplace.json", "utf8")).name : value.split("/").pop()
  const source = isFolder ? { source: "directory", path: value } : { source: "github", repo: value }
  const file = flag === "--scope" && scope === "local" ? localFile : userFile
  const settings = read(file)
  known[name] = { source, installLocation: isFolder ? value : config + "/plugins/marketplaces/" + name }
  write(file, { ...settings, extraKnownMarketplaces: { ...settings.extraKnownMarketplaces, [name]: { source } } })
} else {
  delete known[value]
  for (const file of [userFile, localFile]) {
    if (!fs.existsSync(file) || !fs.readFileSync(file, "utf8").includes(JSON.stringify(value))) continue
    const settings = read(file)
    delete settings.extraKnownMarketplaces[value]
    write(file, settings)
  }
}
write(knownFile, known)`

const validates = `const fs = require("node:fs")
const path = require("node:path")
const manifest = process.argv[1]
const root = path.dirname(path.dirname(manifest))
const named = manifest.endsWith("plugin.json") ? Object.entries(JSON.parse(fs.readFileSync(manifest, "utf8"))) : []
const missing = named.filter(([, value]) => typeof value === "string" && value.startsWith("./") && !fs.existsSync(path.join(root, value)))
console.log("Validating plugin manifest: " + manifest + "\\n")
if (missing.length === 0) console.log("✔ Validation passed")
else console.log("✘ Found " + missing.length + " error" + (missing.length === 1 ? "" : "s") + ":\\n\\n" + missing.map(([key, value]) => "  ❯ " + key + ": Path not found: " + value + ". The runtime loader will report this as a load failure.").join("\\n") + "\\n\\n✘ Validation failed")
process.exit(missing.length === 0 ? 0 : 1)`

const withoutUninstalled = `const fs = require("node:fs")
const gone = fs.readFileSync(process.env.HOME + "/claude-uninstalled", "utf8").split("\\n")
console.log(JSON.stringify(JSON.parse(fs.readFileSync(0, "utf8")).filter((plugin) => !gone.includes(plugin.id))))`

export const claudeAnswering = (listed: unknown[], session = 'exit 1', updated = listed) => `#!/bin/sh
echo "$*" >> "$HOME/claude-calls"
installed() { if [ -e "$HOME/claude-uninstalled" ]; then "${process.execPath}" -e '${withoutUninstalled}'; else cat; fi; }
case "$*" in
  "plugin list --json") if grep -q '^plugin update ' "$HOME/claude-calls"; then echo '${JSON.stringify(updated)}'; else echo '${JSON.stringify(listed)}'; fi | installed ;;
  "plugin update "*" --json") echo '{"outcome":"ok"}' ;;
  "plugin marketplace list --json") "${process.execPath}" -e '${marketplaces}' list ;;
  "plugin marketplace add "*) "${process.execPath}" -e '${marketplaces}' add "$4" "$5" "$6" ;;
  "plugin marketplace remove "*"-linked"|"plugin marketplace remove cmod-releases") "${process.execPath}" -e '${marketplaces}' remove "$4" ;;
  "plugin marketplace update "*"-linked"|"plugin marketplace update cmod-releases") ;;
  "plugin install cmod@"*" --json"|"plugin install "*"-linked --json"|"plugin uninstall "*"-linked --json"|"plugin install "*"@cmod-releases --json"|"plugin uninstall "*"@cmod-releases --json") echo '{"outcome":"ok","message":"Installed '"$3"'"}' ;;
  "plugin validate "*" --strict") "${process.execPath}" -e '${validates}' "$3" ;;
  "plugin validate "*) "${process.execPath}" -e '${validates}' "$3/.claude-plugin/plugin.json" ;;
  "plugin "*) exit 1 ;;
  *)
    echo "$*" >> "$HOME/claude-sessions"
${session}
    ;;
esac
answered=$?
if [ $answered -eq 0 ]; then
  case "$*" in
    "plugin uninstall "*) echo "$3" >> "$HOME/claude-uninstalled" ;;
    "plugin install "*) if [ -e "$HOME/claude-uninstalled" ]; then grep -vxF "$3" "$HOME/claude-uninstalled" > "$HOME/claude-uninstalled.next"; mv "$HOME/claude-uninstalled.next" "$HOME/claude-uninstalled"; fi ;;
  esac
fi
exit $answered
`

export async function deleteTemporaryHomes(): Promise<void> {
  const made = homes.splice(0)
  await Promise.all([...started.splice(0).map((stop) => stop()), ...made.map(stopFakeService)])
  for (const home of made) await removeTemporary(home)
}

export function spawned<const In extends Bun.SpawnOptions.Writable = 'ignore', const Out extends Bun.SpawnOptions.Readable = 'pipe', const Err extends Bun.SpawnOptions.Readable = 'inherit'>(
  argv: string[],
  options?: Bun.SpawnOptions.SpawnOptions<In, Out, Err>,
): Bun.Subprocess<In, Out, Err> {
  const child = Bun.spawn(argv, options)
  started.push(() => stopStarted(child))
  return child
}

export function captured(argv: string[], options: RunOptions = {}): Promise<Captured> {
  const stopping = new AbortController()
  const result = capture(argv, { ...options, signal: stopping.signal })
  started.push(async () => {
    stopping.abort()
    await Promise.allSettled([result])
  })
  return result
}

async function stopStarted(child: Started): Promise<void> {
  if (child.exitCode !== null) return
  child.kill('SIGTERM')
  const killing = setTimeout(() => child.kill('SIGKILL'), 5000)
  await child.exited
  clearTimeout(killing)
}

async function stopFakeService(home: string): Promise<void> {
  if (!existsSync(join(home, 'service-pid'))) return
  await Bun.spawn([join(home, 'bin', 'launchctl'), 'bootout', 'tests'], { env: { ...process.env, HOME: home } }).exited
  const deadline = Date.now() + 10_000
  while ((await Bun.spawn(['pgrep', '-f', home], { stdout: 'ignore' }).exited) === 0) {
    if (Date.now() > deadline) throw new Error(`The fake service in ${home} still runs 10 seconds after cmod's tests stopped it.`)
    await Bun.sleep(100)
  }
}

async function removeTemporary(folder: string): Promise<void> {
  if (!folder.startsWith(join(temporaryRoot, 'cmod-'))) throw new Error(`${folder} is not a folder the cmod program's tests made in ${temporaryRoot}, so they leave it.`)
  await rm(folder, { recursive: true, force: true })
}

const runUnit = `const fs = require("node:fs")
const text = fs.readFileSync(process.argv[1], "utf8")
const xml = (word) => word.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")
const plistStrings = (key, end) => {
  const start = text.indexOf("<key>" + key + "</key>")
  return [...text.slice(start, text.indexOf(end, start)).matchAll(/<(?:key|string)>(.*)<\\/(?:key|string)>/g)].slice(1).map((match) => xml(match[1]))
}
const unitWords = (line) => [...line.matchAll(/"(?:[^"\\\\]|\\\\.)*"/g)].map((match) => JSON.parse(match[0].replaceAll("$$", "$").replaceAll("%%", "%")))
const lines = text.split("\\n")
const [argv, pairs] = text.startsWith("<?xml")
  ? [plistStrings("ProgramArguments", "</array>"), plistStrings("EnvironmentVariables", "</dict>")]
  : [unitWords(lines.find((line) => line.startsWith("ExecStart="))), lines.filter((line) => line.startsWith("Environment=")).flatMap(unitWords).flatMap((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)])]
const env = Object.fromEntries(pairs.flatMap((value, index) => (index % 2 === 0 ? [[value, pairs[index + 1]]] : [])))
const errorPath = text.match(/<key>StandardErrorPath<\\/key>\\s*<string>(.*)<\\/string>/)?.[1]
if (errorPath !== undefined) fs.mkdirSync(require("node:path").dirname(xml(errorPath)), { recursive: true })
const stderr = errorPath === undefined ? "inherit" : fs.openSync(xml(errorPath), "a")
while (true) {
  require("node:child_process").spawnSync(argv[0], argv.slice(1), { env, stdio: ["inherit", "inherit", stderr] })
  Bun.sleepSync(1000)
}`

const serviceManager = `#!/bin/sh
echo "$(basename "$0") $*" >> "$HOME/service-calls"
if [ -e "$HOME/service-refuses" ]; then echo "$(basename "$0"): Domain does not support specified action" >&2; exit 125; fi
units="\${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
running() { [ -e "$HOME/service-pid" ] && kill -0 "$(cat "$HOME/service-pid")" 2>/dev/null; }
start() {
  touch "$HOME/service-loaded"
  if ! running; then "${process.execPath}" -e '${runUnit}' "$1" >> "$HOME/service-log" 2>&1 & echo $! > "$HOME/service-pid"; fi
}
stop() {
  if running; then pkill -TERM -P "$(cat "$HOME/service-pid")"; kill -TERM "$(cat "$HOME/service-pid")"; fi
}
case "$(basename "$0") $*" in
  "launchctl print "*) [ -e "$HOME/service-loaded" ] ;;
  "launchctl bootstrap "*)
    if [ -e "$HOME/service-loaded" ]; then echo "Bootstrap failed: 5: Input/output error" >&2; exit 5; fi
    start "$3" ;;
  "systemctl --user start "*|"systemctl --user restart "*)
    if [ -e "$HOME/service-fails" ]; then echo "Job for $3 failed because start of the service was attempted too often." >&2; exit 1; fi
    start "$units/$3" ;;
  "systemctl --user enable "*) mkdir -p "$units/default.target.wants"; ln -sf "$units/$3" "$units/default.target.wants/$3" ;;
  "systemctl --user is-enabled "*) [ -e "$units/default.target.wants/$4" ] ;;
  "launchctl bootout "*) stop; (sleep 1; rm -f "$HOME/service-loaded") > /dev/null 2>&1 & ;;
  "systemctl --user disable "*) stop; rm -f "$HOME/service-loaded" "$units/default.target.wants/$4" ;;
esac
`

const tailscale = `#!/bin/sh
echo "tailscale $*" >> "$HOME/tailscale-calls"
case "$*" in
  "status --json")
    if [ -e "$HOME/tailscale-signed-out" ]; then echo '{"BackendState":"NeedsLogin","Self":{"DNSName":""},"User":null,"CertDomains":null}'; exit 0; fi
    echo '{"BackendState":"Running","Self":{"DNSName":"computer.example.ts.net.","UserID":7},"User":{"7":{"LoginName":"person@example.com"}},"CertDomains":["computer.example.ts.net"]}' ;;
  "serve status --json") cat "$HOME/tailscale-serve.json" 2>/dev/null ;;
esac
`

const herdrCore = `#!/bin/sh
case "$1" in
  connect) read -r line; if [ -e "$HOME/hc-terminals.json" ]; then cat "$HOME/hc-terminals.json"; else echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}'; fi ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; if [ -e "$HOME/hc-run-effect" ]; then sh "$HOME/hc-run-effect" "$@"; fi; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  attach) printf '%s\\n' "$2" >> "$HOME/hc-attached"; if [ -e "$HOME/hc-attach-effect-$2" ]; then sh "$HOME/hc-attach-effect-$2"; fi ;;
  get) if [ -e "$HOME/hc-finished-$3" ]; then echo "{\\"address\\":\\"$3\\",\\"state\\":\\"finished\\"}"; else echo "{\\"address\\":\\"$3\\",\\"state\\":\\"live\\"}"; fi ;;
  machine) echo '{"machines":[]}' ;;
  label) shift; printf '%s\\n' "$*" >> "$HOME/hc-labels" ;;
  *) exit 2 ;;
esac
`

const keychain = `#!/bin/sh
  [ "$1" = find-generic-password ] || exit 2
  for last; do :; done
  key="$(dirname "$last")/safe-storage-key"
  [ -e "$key" ] || { echo "security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain." >&2; exit 44; }
  cat "$key"
  `

export async function temporaryHome(): Promise<string> {
  const home = await mkdtemp(join(temporaryRoot, 'cmod-test-'))
  homes.push(home)
  await mkdir(join(home, 'tmp'))
  await writeFiles(home, { 'bin/claude': claudeAnswering(cmodPluginListed), 'bin/launchctl': serviceManager, 'bin/systemctl': serviceManager, 'bin/tailscale': tailscale, 'bin/hc': herdrCore, 'bin/security': keychain })
  return home
}

export async function cmod(home: string, ...args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return startCmod(home, ...args).done
}

export function startCmod(home: string, ...args: string[]) {
  return startCmodWith(home, {}, ...args)
}

export function startCmodWith(home: string, env: Record<string, string>, ...args: string[]) {
  const child = spawned([cmodBinary, ...args], { cwd: home, env: { ...environment(home), ...env }, stdout: 'pipe', stderr: 'pipe' })
  return { child, ...watchOutput(child) }
}

export function startCmodTyping(home: string, env: Record<string, string>, ...args: string[]) {
  const child = spawned([cmodBinary, ...args], { cwd: home, env: { ...environment(home), ...env }, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  return { child, ...watchOutput(child) }
}

export function startProcess(home: string, argv: string[], cwd = home): Started {
  return spawned(argv, { cwd, env: environment(home), stdout: 'ignore', stderr: 'ignore' })
}

export async function cmodOnPath(home: string, path: string, ...args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return cmodWith(home, { PATH: path }, ...args)
}

export async function cmodWith(home: string, env: Record<string, string>, ...args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const child = spawned([cmodBinary, ...args], { cwd: home, env: { ...environment(home), ...env }, stdout: 'pipe', stderr: 'pipe' })
  return watchOutput(child).done
}

export async function cmodInTerminal(home: string, ...args: string[]): Promise<{ exitCode: number; output: string }> {
  const { exitCode, stdout } = await startCmodInTerminal(home, ...args).done
  return { exitCode, output: stdout }
}

export function startCmodInTerminal(home: string, ...args: string[]) {
  const command = ['sh', '-c', 'trap : INT; "$0" "$@"; exit $?', cmodBinary, ...args]
  const terminal = process.platform === 'darwin' ? ['script', '-q', '/dev/null', ...command] : ['script', '-q', '-e', '-c', command.map(shellWord).join(' '), '/dev/null']
  const child = spawned(terminal, {
    cwd: home,
    env: environment(home),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  writeFileSync(join(home, 'terminal-pid'), `${child.pid}\n`)
  return { child, ...watchOutput(child) }
}

function shellWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`
}

function watchOutput(child: Started & { stdout: ReadableStream<Uint8Array>; stderr: ReadableStream<Uint8Array> }) {
  const output = { stdout: '', stderr: '' }
  let isDone = false
  const printedLine = Promise.withResolvers<void>()
  const read = async (name: 'stdout' | 'stderr') => {
    const decoder = new TextDecoder()
    for await (const bytes of child[name]) {
      output[name] += decoder.decode(bytes, { stream: true })
      if (output.stdout.includes('\n')) printedLine.resolve()
    }
  }
  const done = Promise.all([read('stdout'), read('stderr'), child.exited]).then(([, , exitCode]) => {
    isDone = true
    return { exitCode, ...output }
  })
  async function firstLine(): Promise<string> {
    await Promise.race([printedLine.promise, done])
    if (!output.stdout.includes('\n')) throw new Error(`cmod exited ${child.exitCode} before it printed a line. It printed:\n${output.stderr}`)
    return output.stdout.slice(0, output.stdout.indexOf('\n'))
  }
  async function waitForOutput(text: string): Promise<void> {
    while (!output.stdout.includes(text) && !output.stderr.includes(text)) {
      if (isDone) throw new Error(`cmod exited ${child.exitCode} before it printed "${text}". It printed:\n${output.stdout}${output.stderr}`)
      await Bun.sleep(10)
    }
  }
  return { done, waitForOutput, firstLine, printed: () => `${output.stdout}${output.stderr}` }
}

export function environment(home: string): Record<string, string | undefined> {
  return {
    ...process.env,
    HOME: home,
    TMPDIR: join(home, 'tmp'),
    XDG_DATA_HOME: '',
    XDG_CONFIG_HOME: '',
    XDG_CACHE_HOME: '',
    HERDR_APP_HOME: '',
    CLAUDE_CONFIG_DIR: '',
    CLAUDE_CODE_EXECPATH: '',
    BROWSER: '',
    SSH_CONNECTION: '',
    CMOD_DATA: undefined,
    CMOD_CACHE: undefined,
    CMOD_MOD: undefined,
    CMOD_PROGRAM: undefined,
    HC_TERMINAL_ID: undefined,
    PATH: `${join(home, 'bin')}:${process.env['PATH']}`,
    CMOD_CORE: `file:${join(import.meta.dir, '..', '..', 'core')}`,
  }
}

export async function hashOf(root: string): Promise<string> {
  const steps = readSteps(JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))) ?? {}
  return scriptsSha256(steps, { read: (path) => readText(join(root, path)), list: (folder) => listFiles(join(root, folder)) })
}

export async function writeLinked(home: string, checkout: string): Promise<void> {
  const parent = dirname(checkout)
  const marketplace = `${basename(parent)}-linked`
  const { name } = JSON.parse(await readFile(join(checkout, '.claude-plugin/plugin.json'), 'utf8')) as { name: string }
  await writeFiles(parent, { '.claude-plugin/marketplace.json': JSON.stringify({ name: marketplace, owner: { name: 'cmod link' }, plugins: [{ name, source: `./${basename(checkout)}`, description: name }] }) })
  await writeFiles(home, {
    '.claude/plugins/known_marketplaces.json': JSON.stringify({ [marketplace]: { source: { source: 'directory', path: parent }, installLocation: parent } }),
    '.local/share/cmod/links.json': JSON.stringify({ marketplaces: { [marketplace]: parent }, turnedOff: { [name]: [] } }),
  })
}

export async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await Bun.write(join(root, path), text)
    if (path.endsWith('.sh') || path.startsWith('bin/')) await chmod(join(root, path), 0o755)
  }
}

export const fourStepInstall = `#!/bin/sh
echo "progress 1 4 Checking Homebrew"
echo "progress 2 4 Installing trash"
echo "progress 3 4 Adding the zsh alias"
echo "progress 4 4 Finishing"
echo "ran in $CMOD_PLUGIN_ROOT at $CMOD_VERSION" >> "$CMOD_DATA/runs"
`

export async function createMod(home: string, install = fourStepInstall): Promise<string> {
  const root = join(home, 'demo')
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'package.json': JSON.stringify({ name: 'demo', cmod: { install: './setup/install.sh', uninstall: './setup/uninstall.sh' } }),
    'setup/install.sh': install,
    'setup/uninstall.sh': '#!/bin/sh\necho "uninstalled from $CMOD_PLUGIN_ROOT" >> "$HOME/uninstalls"\n',
  })
  return root
}

export const platform = `${process.platform}-${process.arch}`
export const release = '/owner/hello-mod/releases/download/v0.2.0'
export const helloBuild = { [`hello-${platform}`]: '#!/bin/sh\necho "hello 0.2.0"\n' }

export function sha256Sums(files: Record<string, string>): string {
  return Object.entries(files)
    .map(([name, text]) => `${new Bun.CryptoHasher('sha256').update(text).digest('hex')}  ${name}\n`)
    .join('')
}

export function serveRelease(files: Record<string, string>, delayMs = 0) {
  return Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      const { pathname } = new URL(request.url)
      const file = pathname.startsWith(`${release}/`) ? files[pathname.slice(release.length + 1)] : undefined
      await Bun.sleep(delayMs)
      return file === undefined ? new Response('Not Found', { status: 404 }) : new Response(file)
    },
  })
}

export async function createProgramMod(home: string, repository: string): Promise<string> {
  const root = join(home, 'hello-mod')
  await writeFiles(root, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'hello-mod', version: '0.2.0', repository }),
    'package.json': JSON.stringify({ name: 'hello-mod', cmod: { program: 'hello', install: './setup/install.sh' } }),
    'setup/install.sh': '#!/bin/sh\necho "progress 1 2 Adding the alias"\necho "progress 2 2 Finishing"\necho ran >> "$CMOD_DATA/runs"\n',
  })
  return root
}

export async function waitFor(path: string): Promise<void> {
  while (!existsSync(path)) await Bun.sleep(10)
}

export const lockNotice = 'Waiting for ~/.local/share/cmod/records/demo.json.lock'

export const isGone = (path: string) => lstat(path).then(() => false, ifMissing(true))

export async function goneProcessId(): Promise<number> {
  const child = spawned(['true'])
  await child.exited
  return child.pid
}

export function endOf(home: string, session: string) {
  const database = new Database(join(home, '.local/share/cmod/mail.sqlite'), { readonly: true })
  try {
    return database.query('select endReason, endedBy, exitCode, exitSignal from sessions where session = ?').get(session)
  } finally {
    database.close()
  }
}

export async function startOf(processId: number): Promise<string> {
  return (await captured(['/bin/ps', '-o', 'lstart=', '-p', String(processId)], { env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' } })).stdout.trim()
}

export async function servedChanges(home: string) {
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  return { serving, ...serveChanges(home) }
}

export function serveChanges(home: string) {
  const heard = new Map<string, (payload: unknown) => void>()
  const client = connectRpc({
    call: addressCall(bunFetch, `unix:${serveSocketPath(storeFolder({ HOME: home }))}`),
    handle: async (method, params) => {
      if (method !== onMethod) throw new Error(`The test answers no ${method}.`)
      heard.get((params as Heard).id)?.((params as Heard).payload)
      return null
    },
    clock: bunClock(true),
  })
  started.push(() => client.close())
  let next = 0
  return {
    tell: (name: string, method: string, args: readonly unknown[]) => client.request(methodName(name, method), args),
    async listen(name: string, matcher?: Readonly<Record<string, unknown>>): Promise<() => Promise<unknown>> {
      const id = String((next += 1))
      const told: unknown[] = []
      let wake = () => undefined as void
      heard.set(id, (payload) => {
        told.push(payload)
        wake()
      })
      await client.request(listenMethod, { id, interface: name, event: 'Change', kind: 'on', ...(matcher === undefined ? {} : { matcher }) })
      return () =>
        new Promise((resolve) => {
          if (told.length > 0) return resolve(told.shift())
          wake = () => {
            wake = () => undefined
            resolve(told.shift())
          }
        })
    },
  }
}

export async function recordedRunning(home: string, files: Record<string, string>, sessions: number, part: 'running' | 'status' | 'title' = 'running'): Promise<void> {
  const changed = await serveChanges(home).listen('cmod/Sessions', { part })
  await writeFiles(home, files)
  for (let each = 0; each < sessions; each += 1) await changed()
}

export const fakeHarness = { CMOD_HARNESSES: 'claude-code,fake' }

export async function fakeSession(home: string, native: string, fields: Readonly<Record<string, unknown>> = {}): Promise<void> {
  const path = join(home, `.local/share/cmod/harness-fake/${native}.json`)
  await mkdir(dirname(path), { recursive: true })
  await writeAtomically(path, JSON.stringify({ native, cwd: join(home, 'work'), status: 'ready', startedAt: new Date().toISOString(), ...fields }))
}

export async function fakeRunning(home: string, sessions: Readonly<Record<string, Readonly<Record<string, unknown>>>>, part: 'running' | 'status' = 'running'): Promise<void> {
  const changed = await serveChanges(home).listen('cmod/Sessions', { part })
  for (const [native, fields] of Object.entries(sessions)) await fakeSession(home, native, fields)
  for (let each = 0; each < Object.keys(sessions).length; each += 1) await changed()
}

export async function until(isDone: () => boolean): Promise<void> {
  while (!isDone()) await Bun.sleep(100)
}
