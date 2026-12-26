import { existsSync, readFileSync } from 'node:fs'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { addressCall, connectRpc, type RpcClient } from '@cmodjs/core/src/runtime/rpc.js'
import { capture } from '../src/process.js'
import { cmod, deleteTemporaryHomes, serveChanges, startCmodWith, temporaryHome, writeFiles } from './cmod.js'

export const clients: RpcClient[] = []

export const project = (home: string) => join(home, 'work/app')

export function connected(home: string, handle: (method: string, params: unknown) => Promise<unknown>): RpcClient {
  const client = connectRpc({ call: addressCall(bunFetch, `unix:${join(home, '.local/share/cmod/serve.sock')}`), handle, clock: bunClock(true) })
  clients.push(client)
  return client
}

export const transcript = (session: string, folder: string) =>
  [
    { type: 'user', uuid: `${session}-u`, sessionId: session, timestamp: '2026-11-19T10:00:00.000Z', cwd: folder, message: { role: 'user', content: 'Fix the login test' } },
    { type: 'assistant', uuid: `${session}-a`, sessionId: session, timestamp: '2026-11-19T10:00:02.000Z', cwd: folder, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Fixed.' }] } },
  ]
    .map((row) => `${JSON.stringify(row)}\n`)
    .join('')

export const backgroundClaude = `#!/bin/sh
case "$1" in
  --bg) printf '%s\\n' "$@" >> "$HOME/bg-args"; echo 'backgrounded · ended00' ;;
  agents) echo '[{"pid":4242,"id":"ended00","cwd":"/work","kind":"background","sessionId":"ended","name":"Fix","status":"running","state":"working"}]' ;;
  *) exit 1 ;;
esac
`

export const olderRecord = (home: string, status: object = {}) => JSON.stringify({ pid: process.pid, sessionId: 'older', cwd: project(home), kind: 'interactive', entrypoint: 'cli', ...status })

export const woken = (home: string) => {
  const args = readFileSync(join(home, 'hc-args'), 'utf8').trimEnd().split('\n')
  const claudeAt = args.indexOf('--') + 1
  return { placed: args.slice(0, claudeAt), claude: args.slice(args.indexOf('--resume')) }
}

export const projectFolder = (home: string) => `.claude/projects/${project(home).replace(/[^A-Za-z0-9]/g, '-')}`

export async function servedFiles(home: string, status: object = {}): Promise<string> {
  const folder = projectFolder(home)
  await writeFiles(home, {
    'bin/claude': backgroundClaude.replace('  *) exit 1 ;;', `  plugin) [ "$2 $3" = "list --json" ] && echo '[]' || exit 1 ;;\n  *) exit 1 ;;`),
    'work/app/.keep': '',
    [`${folder}/ended.jsonl`]: transcript('ended', project(home)),
    [`${folder}/older.jsonl`]: transcript('older', project(home)),
    '.claude/sessions/1.json': olderRecord(home, status),
    '.local/share/cmod/data/cmod/goals/ended.txt': 'Fix the login test',
  })
  return home
}

export async function servedHome(status: object = {}, served?: string, env: Record<string, string> = {}) {
  const home = served ?? (await servedFiles(await temporaryHome(), status))
  const folder = projectFolder(home)
  const heardAll: unknown[] = []
  let hear: (heard: unknown) => void = () => undefined
  const serving = startCmodWith(home, env, 'serve')
  await serving.waitForOutput('unix:')
  await cmod(home, 'sessions', 'index')
  const socket = join(home, '.local/share/cmod/serve.sock')
  const client = connectRpc({
    call: addressCall(bunFetch, `unix:${socket}`),
    handle: async (method, params) => {
      if (method !== '$/on' && method !== '$/act') throw new Error(`no ${method}`)
      heardAll.push(params)
      hear(params)
      return null
    },
    clock: bunClock(true),
    keepsConnecting: true,
  })
  clients.push(client)
  const act = (action: string, session: string, input: unknown = null, context: object = {}) => client.request(`cmod/Sessions.${action}`, [session, input, { project: project(home), as: { account: 'app+probe' }, ...context }])
  const nextHeard = () => new Promise<unknown>((resolve) => void (hear = resolve))
  const stop = (signal?: NodeJS.Signals) => serving.child.kill(signal)
  const mailChanges = (session: string) => serveChanges(home).listen('cmod/Sessions', { session, part: 'mail' })
  const indexChanges = () => serveChanges(home).listen('cmod/Sessions', { part: 'indexed' })
  return { home, folder, client, act, nextHeard, heardAll, mailChanges, indexChanges, waitForOutput: serving.waitForOutput, printed: serving.printed, stop, stopped: () => (stop(), serving.done), exited: serving.done }
}


export const withoutExitLine = (stderr: string) => stderr.replace(/^cmod serve: \S+ exits, because it got SIGTERM\n/m, '')

export const coreSource = join(import.meta.dir, '..', '..', 'core', 'src')

export const closeClients = async () => {
  for (const client of clients.splice(0)) await client.close()
  await deleteTemporaryHomes()
}

export const runningProgram = (session: string) => `rm -f "$HOME/hc-finished-t9"
sleep 300 >/dev/null 2>&1 &
printf '%s\n' "$!" >> "$HOME/program-pids"
printf '{"pid":%s,"sessionId":"${session}","cwd":"/work","kind":"interactive","status":"idle","startedAt":%s}' "$!" "$(date +%s)000" > "$HOME/.claude/sessions/4.json"
`

export const programPids = (home: string) => (existsSync(join(home, 'program-pids')) ? readFileSync(join(home, 'program-pids'), 'utf8').trim().split('\n').map(Number) : [])

export async function programServedHome(session = 'ended') {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { 'hc-run-effect': runningProgram(session), 'hc-events': '' })
  const end = async (exit: string) => {
    process.kill(programPids(home).at(-1) as number, 'SIGKILL')
    await writeFiles(home, { 'hc-finished-t9': exit })
    await appendFile(join(home, 'hc-events'), '{"jsonrpc":"2.0","method":"event","params":{"terminal":"t9","type":"finished","data":{}}}\n')
  }
  const endPrograms = () => capture(['/bin/kill', '-9', ...programPids(home).map(String)])
  return { home, end, endPrograms }
}
