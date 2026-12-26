declare const process: { readonly execPath: string }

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
  if (!isFolder) {
    fs.mkdirSync(known[name].installLocation + "/.claude-plugin", { recursive: true })
    fs.writeFileSync(known[name].installLocation + "/.claude-plugin/marketplace.json", JSON.stringify({ name, plugins: [{ name }] }))
  }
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
  "plugin install cmod@"*" --json"|"plugin install "*"-linked "*"--json"|"plugin uninstall "*"-linked "*"--json"|"plugin install "*"@cmod-releases --json"|"plugin uninstall "*"@cmod-releases --json") echo '{"outcome":"ok","message":"Installed '"$3"'"}' ;;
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
const socketUnit = process.argv[1].replace(/\\.service$/, ".socket")
const listens = text.match(/<key>SockPathName<\\/key>\\s*<string>(.*)<\\/string>/)?.[1] ?? (fs.existsSync(socketUnit + ".active") ? fs.readFileSync(socketUnit, "utf8").match(/^ListenStream=(.*)$/m)?.[1] : undefined)
const port = Number(text.match(/<key>SockServiceName<\\/key>\\s*<string>(.*)<\\/string>/)?.[1] ?? (fs.existsSync(socketUnit + ".active") ? fs.readFileSync(socketUnit, "utf8").match(/^ListenStream=127\\.0\\.0\\.1:(.*)$/m)?.[1] : undefined))
let held
let heldPort
if (listens !== undefined) {
  const { dlopen, FFIType, ptr } = require("bun:ffi")
  const isMac = process.platform === "darwin"
  const lib = dlopen(isMac ? "/usr/lib/libSystem.B.dylib" : "libc.so.6", {
    socket: { args: [FFIType.i32, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    bind: { args: [FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
    listen: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
  })
  const path = xml(listens).replaceAll("%%", "%")
  const bound = text.startsWith("<?xml") ? require("node:path").join(require("node:path").dirname(path), "L") : path
  const address = Buffer.alloc(isMac ? 106 : 110)
  if (isMac) address[0] = 106
  address[isMac ? 1 : 0] = 1
  address.write(bound, 2)
  fs.mkdirSync(require("node:path").dirname(path), { recursive: true })
  fs.rmSync(path, { force: true })
  held = lib.symbols.socket(1, 1, 0)
  lib.symbols.bind(held, ptr(address), address.length)
  lib.symbols.listen(held, 128)
  if (bound !== path) fs.renameSync(bound, path)
  fs.chmodSync(path, 0o600)
  if (port > 0) {
    const local = Buffer.from([isMac ? 16 : 2, isMac ? 2 : 0, port >> 8, port & 255, 127, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0])
    heldPort = lib.symbols.socket(2, 1, 0)
    lib.symbols.bind(heldPort, ptr(local), local.length)
    lib.symbols.listen(heldPort, 128)
  }
}
if (process.env.CMOD_FAKE_BOUND) fs.writeFileSync(process.env.CMOD_FAKE_BOUND, "\\n")
const activated = ["/bin/sh", "-c", "export LISTEN_FDS=" + (heldPort === undefined ? 1 : 2) + " LISTEN_PID=$$; exec \\"$0\\" \\"$@\\""]
const testRun = Number(fs.readFileSync(process.env.HOME + "/test-run", "utf8"))
const isTestRunning = () => {
  try {
    return process.kill(testRun, 0)
  } catch {
    return false
  }
}
setInterval(() => isTestRunning() || process.kill(-process.pid, "SIGKILL"), 1000)
while (true) {
  await Bun.spawn(held === undefined ? argv : [...activated, ...argv], { env, stdio: ["inherit", "inherit", stderr, ...(held === undefined ? [] : [held]), ...(heldPort === undefined ? [] : [heldPort])] }).exited
  await Bun.sleep(1000)
}`

const isPortFree = 'Bun.connect({ hostname: "127.0.0.1", port: Number(process.argv[1]), socket: { data() {} } }).then(() => process.exit(1), () => process.exit(0))'

const serviceManager = `#!/bin/sh
echo "$(basename "$0") $*" >> "$HOME/service-calls"
if [ -e "$HOME/service-refuses" ]; then echo "$(basename "$0"): Domain does not support specified action" >&2; exit 125; fi
units="\${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
jobs="\${CMOD_FAKE_SERVICE_DOMAIN:-$HOME}/services-loaded"
mkdir -p "$jobs"
running() { [ -e "$jobs/$1.pid" ] && kill -0 "$(cat "$jobs/$1.pid")" 2>/dev/null; }
start() {
  echo "$2" > "$jobs/$1.unit"
  if running "$1"; then return; fi
  bound="$jobs/$1.bound"
  rm -f "$bound"; mkfifo "$bound"
  if command -v setsid > /dev/null; then CMOD_FAKE_BOUND="$bound" setsid "${process.execPath}" -e '${runUnit}' "$2" >> "$HOME/service-log" 2>&1 &
  else set -m; CMOD_FAKE_BOUND="$bound" "${process.execPath}" -e '${runUnit}' "$2" >> "$HOME/service-log" 2>&1 & set +m; fi
  echo $! > "$jobs/$1.pid"
  read -r _ < "$bound"
}
stop() {
  if running "$1"; then
    group="-$(cat "$jobs/$1.pid")"
    kill -KILL "\${group#-}"; env kill -TERM -- "$group" 2>/dev/null
    (sleep 5; env kill -KILL -- "$group" 2>/dev/null) > /dev/null 2>&1 &
  fi
}
case "$(basename "$0") $*" in
  "launchctl bootout tests") for pid in "$jobs"/*.pid; do [ -e "$pid" ] && stop "$(basename "$pid" .pid)"; done ;;
  "launchctl print "*) [ -e "$jobs/\${2##*/}.unit" ] && echo "	path = $(cat "$jobs/\${2##*/}.unit")" ;;
  "launchctl bootstrap "*)
    label="$(basename "$3" .plist)"
    if [ -e "$jobs/$label.unit" ]; then echo "Bootstrap failed: 5: Input/output error" >&2; exit 5; fi
    start "$label" "$3" ;;
  "systemctl --user is-active --quiet "*.socket) [ -e "$units/$4.active" ] ;;
  "systemctl --user start "*.socket|"systemctl --user restart "*.socket)
    [ -e "$units/$3.active" ] && exit 0
    if running "\${3%.socket}"; then echo "$3: Socket service \${3%.socket}.service already active, refusing." >&2; exit 1; fi
    port="$(sed -n 's/^ListenStream=127.0.0.1://p' "$units/$3")"
    if [ -n "$port" ] && ! "${process.execPath}" -e '${isPortFree}' "$port"; then
      rm -f "$(sed -n 's|^ListenStream=/|/|p' "$units/$3")"
      echo "$3: Failed to listen on sockets: Address already in use" >&2; exit 1
    fi
    : > "$units/$3.active" ;;
  "systemctl --user stop "*.socket) rm -f "$units/$3.active" ;;
  "systemctl --user stop "*)
    group="-$(cat "$jobs/\${3%.service}.pid" 2>/dev/null)"
    stop "\${3%.service}"
    while env kill -0 -- "$group" 2>/dev/null; do sleep 0.05; done ;;
  "systemctl --user start "*|"systemctl --user restart "*)
    if [ -e "$HOME/service-fails" ]; then echo "Job for $3 failed because start of the service was attempted too often." >&2; exit 1; fi
    start "\${3%.service}" "$units/$3" ;;
  "systemctl --user show -p FragmentPath --value "*) cat "$jobs/\${6%.service}.unit" 2>/dev/null ;;
  "systemctl --user enable "*) mkdir -p "$units/default.target.wants"; ln -sf "$units/$3" "$units/default.target.wants/$3" ;;
  "systemctl --user is-enabled "*) [ -e "$units/default.target.wants/$4" ] ;;
  "launchctl bootout "*) label="\${2##*/}"; stop "$label"; (sleep 1; rm -f "$jobs/$label.unit") > /dev/null 2>&1 & ;;
  "systemctl --user disable "*) stop "\${4%.service}"; rm -f "$jobs/\${4%.service}.unit" "$units/default.target.wants/$4" "$units/$4.active" ;;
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
  connect) read -r line; case "$line" in *'"terminal.kill"'*) if [ -e "$HOME/hc-kill-answer" ]; then sh "$HOME/hc-kill-answer" "$line"; exit 0; fi ;; *'"terminal.read"'*) if [ -e "$HOME/hc-screen" ]; then cat "$HOME/hc-screen"; exit 0; fi ;; *'"terminal.keys"'*) printf '%s\\n' "$line" >> "$HOME/hc-keys"; echo '{"jsonrpc":"2.0","id":1,"result":{}}'; exit 0 ;; esac; if [ -e "$HOME/hc-terminals.json" ]; then cat "$HOME/hc-terminals.json"; else echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}'; fi ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; if [ -e "$HOME/hc-run-effect" ]; then sh "$HOME/hc-run-effect" "$@"; fi; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  attach) printf '%s\\n' "$2" >> "$HOME/hc-attached"; if [ -e "$HOME/hc-attach-effect-$2" ]; then sh "$HOME/hc-attach-effect-$2"; fi ;;
  get) if [ -e "$HOME/hc-finished-$3" ]; then echo "{\\"address\\":\\"$3\\",\\"state\\":\\"finished\\"$(cat "$HOME/hc-finished-$3")}"; else echo "{\\"address\\":\\"$3\\",\\"state\\":\\"live\\"}"; fi ;;
  rm) printf '%s\\n' "$2" >> "$HOME/hc-removed" ;;
  machine) cat "$HOME/hc-machines" 2>/dev/null || echo '{"machines":[]}' ;;
  events) [ -e "$HOME/hc-events" ] || exit 2; exec tail -n +1 -f "$HOME/hc-events" ;;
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

export const fakePrograms: Readonly<Record<string, string>> = { claude: claudeAnswering(cmodPluginListed), launchctl: serviceManager, systemctl: serviceManager, tailscale, hc: herdrCore, security: keychain }
