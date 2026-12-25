import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, open, readFile, realpath, rm, symlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { JsonValue } from '@cmodjs/core/src/records.js'
import { openStore } from '../src/database.js'
import { connected } from './serving.js'
import { captured, cmodWith, deleteTemporaryHomes, spawned, spawningTestLimitMs, startCmod, startCmodWith, procStartOf, serveChanges, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const sessionId = '1a2b3c4d-0000-4000-8000-000000000001'
const uuid = /^[0-9a-f-]{36}$/
const idOf = (started: { readonly stdout: string }) => (JSON.parse(started.stdout) as { readonly id: string }).id

const backgroundClaude = `#!/bin/sh
case "$1" in
  --bg)
    printf '%s\\n' "$@" > "$HOME/bg-args"
    printf '%s\\n%s\\n%s\\n' "$PWD" "\${CLAUDE_CODE_SESSION_ID-unset}" "\${CMOD_MOD-unset} \${CMOD_PROGRAM-unset} \${CMOD_DATA-unset}" > "$HOME/bg-place"
    previous=; for word; do [ "$previous" = --resume ] && printf '%s' "$word" > "$HOME/bg-id"; previous=$word; done
    echo 'backgrounded · 1a2b3c4d'
    ;;
  agents) printf '[{"pid":4242,"id":"1a2b3c4d","cwd":"/work","kind":"background","sessionId":"%s","name":"Upgrade","status":"running","state":"working"}]\\n' "$(cat "$HOME/bg-id")" ;;
  stop) printf '%s\\n' "$@" > "$HOME/stop-args"; echo "stopped $2" ;;
  *) exit 1 ;;
esac
`

const homePath = (home: string) => `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin`

async function backgroundHome(files: (home: string) => Record<string, string> = () => ({})): Promise<string> {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '', ...files(home) })
  await rm(join(home, 'bin/hc'))
  await startCmodWith(home, { PATH: homePath(home), ...asCmodProgramRuns(home) }, 'serve').firstLine()
  return home
}

const asCmodProgramRuns = (home: string) => ({ CMOD_MOD: 'cmod', CMOD_PROGRAM: 'cmod', CMOD_DATA: join(home, '.local/share/cmod/data/cmod') })

const withoutHerdrCore = (home: string) => ({ CLAUDE_CODE_SESSION_ID: 'starter', PATH: homePath(home) })

const tasksOf = async (home: string, session: string) => JSON.parse((await cmodWith(home, { CLAUDE_CODE_SESSION_ID: session }, 'sessions', 'read', 'tasks', '--json')).stdout) as readonly { readonly id: string; readonly title: string }[]

// A start answers before its program runs, so a test that reads what the fake program got waits until it is written.
// A shell creates a file with `>` before it writes it, so a file with no text is not yet written.
async function startedWith(home: string, env: Record<string, string>, ...args: string[]) {
  const changed = await serveChanges(home).listen('cmod/Sessions', { part: 'running' })
  const started = await cmodWith(home, env, ...args)
  const hasRun = () => ['bg-id', 'hc-args', 'ran'].some((file) => existsSync(join(home, file)) && readFileSync(join(home, file), 'utf8') !== '')
  while (started.exitCode === 0 && !hasRun()) await changed()
  return started
}

const lines = async (home: string, file: string) => (await readFile(join(home, file), 'utf8')).trimEnd().split('\n')

test('cmod task start on a computer without herdr-core runs claude --bg named with the task title, with the starting session in --settings env and none of the cmod program variables of cmod serve, resolves the short id through claude agents, and prints the task', async () => {
  const home = await backgroundHome()

  const started = await startedWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Upgrade', '--agent', 'Explore', '--model', 'haiku', '--cwd', join(home, 'work'), '--json', '--', 'Upgrade every dependency.')
  const args = await lines(home, 'bg-args')
  const settings = args[10] ?? ''
  const task = { title: 'Upgrade', agentType: 'Explore', model: 'haiku', openedBy: '', openedAt: expect.any(String), isBackground: true }

  expect(started.stderr).toBe('')
  const { id } = JSON.parse(started.stdout) as { readonly id: string }
  expect(JSON.parse(started.stdout)).toEqual({ id: expect.stringMatching(uuid), ...task })
  expect(args).toEqual(['--bg', '--resume', id, '--agent', 'Explore', '--model', 'haiku', '--name', 'Upgrade', '--settings', settings, '--', 'Upgrade every dependency.'])
  expect(JSON.parse((JSON.parse(settings) as { env: { CMOD_TASK: string } }).env.CMOD_TASK)).toEqual({ session: 'starter', ...task, settings: { agentType: 'Explore', isBackground: true } })
  expect(await lines(home, 'bg-place')).toEqual([join(home, 'work'), 'unset', 'unset unset unset'])
})

test('cmod task start puts each --metadata entry in CMOD_TASK beside the starting session, so the new session records its parent and metadata, and refuses an entry name no mod could have', async () => {
  const home = await backgroundHome()

  const started = await startedWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Upgrade', '--metadata', 'anyhost={"effort":"high","compactWindow":200000}', '--metadata', 'oneclaude=a@b.c', '--harness', 'claude-code', '--cwd', join(home, 'work'), '--json', '--', 'Upgrade every dependency.')
  const settings = (await lines(home, 'bg-args')).find((arg) => arg.startsWith('{')) ?? '{}'
  const refused = await cmodWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Upgrade', '--metadata', 'Any Host=1', 'Upgrade every dependency.')

  expect(started.stderr).toBe('')
  expect(JSON.parse((JSON.parse(settings) as { env: { CMOD_TASK: string } }).env.CMOD_TASK)).toEqual({ session: 'starter', title: 'Upgrade', openedBy: '', openedAt: expect.any(String), isBackground: true, metadata: { anyhost: { effort: 'high', compactWindow: 200000 }, oneclaude: 'a@b.c' }, settings: { isBackground: true } })
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod task: "Any Host" is not a mod name: use lowercase letters, digits, and "-", starting with a letter.\n'])
})

test("cmod task start turns each harness field into Claude Code's own control, and refuses a field Claude Code has no control for, naming the ones it takes", async () => {
  const home = await backgroundHome()

  const started = await startedWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Upgrade', '--effort', 'low', '--compact-at=300000', '--agent-type', 'Explore', '--cwd', join(home, 'work'), '--json', '--', 'Upgrade every dependency.')
  const args = await lines(home, 'bg-args')
  const settings = JSON.parse(args.find((arg) => arg.startsWith('{')) ?? '{}') as { env: Record<string, string> }
  const refused = await cmodWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Upgrade', '--colour', 'red', 'Upgrade every dependency.')

  expect(started.stderr).toBe('')
  expect(args.slice(0, 9)).toEqual(['--bg', '--resume', expect.stringMatching(uuid), '--agent', 'Explore', '--effort', 'low', '--name', 'Upgrade'])
  expect(settings.env['CLAUDE_CODE_AUTO_COMPACT_WINDOW']).toBe('300000')
  expect(JSON.parse(settings.env['CMOD_TASK'] ?? '{}')).toEqual({ session: 'starter', title: 'Upgrade', agentType: 'Explore', openedBy: '', openedAt: expect.any(String), isBackground: true, settings: { effort: 'low', compactAt: 300000, agentType: 'Explore', isBackground: true } })
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod task: Claude Code takes no field colour. It takes model, effort, agentType, compactAt, and permissionMode.\n'])
})

const coreSource = join(import.meta.dir, '..', '..', 'core', 'src')

const codexProgram = `import { appendFileSync } from 'node:fs'
import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: () => ({ harness: 'codex', canFork: false, canResume: true }),
  launch: (intent) => {
    appendFileSync(\`\${process.env.HOME}/codex-started\`, \`\${JSON.stringify(intent)}\\n\`)
    return { program: '/bin/sh', args: ['-c', 'echo ' + intent.native], env: {}, cwd: intent.cwd, isDetached: true }
  },
})
`

test('cmod task start --harness of another provider launches the task as that harness says, with the starting session as its parent, and keeps it among that session\'s tasks', async () => {
  const home = await forkedHome()
  await writeFiles(home, { 'codex.ts': codexProgram, 'bin/codex-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/codex.ts"\n` })
  expect(await startCmod(home, 'program', 'codex', '--no-wait', '--', 'codex-provider').firstLine()).toBe('provided')

  const started = await cmodWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Upgrade', '--harness', 'codex', '--metadata', 'anyhost={"effort":"low"}', '--model', 'gpt-6', '--cwd', join(home, 'work'), '--json', '--', 'Upgrade every dependency.')

  const { id } = JSON.parse(started.stdout) as { readonly id: string }
  expect([started.stderr, JSON.parse(started.stdout)]).toEqual(['', { id: expect.stringMatching(/^[0-9a-f-]{36}$/), title: 'Upgrade', model: 'gpt-6', openedBy: '', openedAt: expect.any(String), isBackground: true }])
  expect(JSON.parse((await lines(home, 'codex-started'))[0] ?? '')).toEqual({ kind: 'start', native: expect.stringMatching(/^[0-9a-f-]{36}$/), cwd: join(home, 'work'), telemetry: { endpoint: 'http://127.0.0.1:0' }, prompt: 'Upgrade every dependency.', title: 'Upgrade', model: 'gpt-6', metadata: { anyhost: { effort: 'low' } }, parent: 'starter', isBackground: true })
  expect((await tasksOf(home, 'starter')).map((task) => task.id)).toEqual([id])
  expect(existsSync(join(home, 'bg-args'))).toBe(false)
})

test("cmod task start runs the task as a sub-agent of the starting session's herdr-core terminal, so Herdr lists, peeks, and keeps it under that session, and gives it its session id", async () => {
  const home = await backgroundHome()
  await writeFiles(home, {
    '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 'starter', cwd: home, procStart: await procStartOf(process.pid), kind: 'interactive' }),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t2","pid":1},{"address":"t7","pid":7,"foreground":{"pid":${process.pid}}}]}}' ;;
  run) printf '%s\\n' "\${CMOD_MOD-unset} \${CMOD_PROGRAM-unset} \${CMOD_DATA-unset}" > "$HOME/hc-variables"; printf '%s\\n' "$@" > "$HOME/hc-args"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await startedWith(home, { CLAUDE_CODE_SESSION_ID: 'starter', ...asCmodProgramRuns(home) }, 'task', 'start', '--title', 'Upgrade', '--agent', 'Explore', '--cwd', join(home, 'work'), '--json', '--', 'Upgrade every dependency.')
  const task = JSON.parse(started.stdout) as Readonly<Record<string, unknown>> & { readonly id: string }
  const args = await lines(home, 'hc-args')
  const claudeAt = args.indexOf('--') + 1

  expect(started.stderr).toBe('')
  expect(task).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), title: 'Upgrade', agentType: 'Explore', openedBy: '', openedAt: expect.any(String), isBackground: true })
  expect(args.slice(0, claudeAt)).toEqual(['run', '--bg', '--json', '--parent', 't7', '--no-notify', '--outlive-parent', '--label', `cmod.session=${task.id}`, '--cwd', join(home, 'work'), '--'])
  expect(await lines(home, 'hc-variables')).toEqual(['unset unset unset'])
  expect(args.slice(args.indexOf('--session-id'), args.indexOf('--session-id') + 6)).toEqual(['--session-id', task.id, '--agent', 'Explore', '--name', 'Upgrade'])
  expect(args.slice(-2)).toEqual(['--', 'Upgrade every dependency.'])
  expect(existsSync(join(home, 'bg-args'))).toBe(false)
})

test('cmod task start runs the task in a herdr-core terminal of its own when the starting session runs in none, and never in the daemon of claude --bg', async () => {
  const home = await backgroundHome()
  await writeFiles(home, { 'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" > "$HOME/hc-args"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
` })

  const started = await startedWith(home, { CLAUDE_CODE_SESSION_ID: 'starter' }, 'task', 'start', '--title', 'Upgrade', '--cwd', join(home, 'work'), '--json', '--', 'Upgrade every dependency.')
  const task = JSON.parse(started.stdout) as { readonly id: string }
  const args = await lines(home, 'hc-args')
  const claudeAt = args.indexOf('--') + 1

  expect(started.stderr).toBe('')
  expect(args.slice(0, claudeAt)).toEqual(['run', '--bg', '--json', '--no-parent', '--label', `cmod.session=${task.id}`, '--cwd', join(home, 'work'), '--'])
  expect(args.slice(args.indexOf('--session-id'), args.indexOf('--session-id') + 4)).toEqual(['--session-id', task.id, '--name', 'Upgrade'])
  expect(existsSync(join(home, 'bg-args'))).toBe(false)
})

test("cmod sessions update --parent '' clears the parent of a session, so the session leaves the tasks of its starter and stays a session of its own", async () => {
  const home = await forkedHome()
  const id = idOf(await startedWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Upgrade', '--json', 'Upgrade every dependency.'))
  const tasks = async () => JSON.parse((await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'starter' }, 'sessions', 'read', 'tasks', '--json')).stdout) as { readonly id: string }[]
  const before = (await tasks()).map((task) => task.id)

  const cleared = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'update', id, '--parent', '')

  expect([cleared.exitCode, cleared.stderr]).toEqual([0, ''])
  expect(before).toEqual([id])
  expect(await tasks()).toEqual([])
})

test('cmod sessions start outside Claude Code with no prompt and no title starts an empty Claude Code that names itself from its first prompt, and --parent makes that session its parent', async () => {
  const home = await backgroundHome()
  const parent = '2b3c4d5e-0000-4000-8000-000000000002'
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await startedWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', '--parent', parent, '--cwd', join(home, 'work'), '--json')
  const args = await lines(home, 'hc-args')
  const claude = claudeOf(args)
  const settings = JSON.parse(claude[claude.indexOf('--settings') + 1] ?? '{}') as { readonly env: { readonly CMOD_TASK: string } }

  expect([started.exitCode, started.stderr]).toEqual([0, ''])
  expect((JSON.parse(started.stdout) as { readonly title: string }).title).toBe('')
  expect(claude.filter((arg) => arg === '--name' || arg === '--')).toEqual([])
  expect(claude.at(-2)).toBe('--settings')
  expect(JSON.parse(settings.env.CMOD_TASK)).toMatchObject({ session: parent, title: '' })
})

test('cmod sessions start --id starts the session under the id its caller recorded, and a retry of a start whose session runs starts no second copy, as T3 Code answers a retried import with its thread', async () => {
  const home = await backgroundHome()
  const id = '3c4d5e6f-0000-4000-8000-000000000003'
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; printf '{"pid":${process.pid},"sessionId":"${id}","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/1.json"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await startedWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', '--id', id, '--cwd', join(home, 'work'), '--json')
  const retried = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', '--id', id, '--cwd', join(home, 'work'), '--json')
  const refused = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', '--id', 'worker-1', '--cwd', join(home, 'work'))
  const args = await lines(home, 'hc-args')

  expect([started.stderr, retried.stderr]).toEqual(['', ''])
  expect([JSON.parse(started.stdout).id, JSON.parse(retried.stdout).id]).toEqual([id, id])
  expect(args.filter((arg) => arg === '--bg')).toEqual(['--bg'])
  expect(args.slice(args.indexOf('--session-id'), args.indexOf('--session-id') + 2)).toEqual(['--session-id', id])
  expect(refused.stderr).toContain('Claude Code starts a session only under a lowercase UUID, not worker-1.')
})

test('cmod sessions start outside Claude Code starts a session no session owns in a herdr-core terminal of its own, and Claude Code trusts its folder and every folder inside it from the start', async () => {
  const home = await backgroundHome()
  const work = join(home, 'work')
  await writeFiles(home, {
    'work/api/.keep': '',
    '.claude.json': JSON.stringify({ numStartups: 3, projects: { [work]: { allowedTools: ['Read'] } } }),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Upgrade every dependency.', '--title', 'Upgrade', '--model', 'haiku', '--cwd', work, '--json')
  const trusted = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8')) as unknown
  const inside = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Upgrade the API.', '--title', 'API', '--cwd', join(work, 'api'), '--json')
  const after = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8')) as unknown
  const args = await lines(home, 'hc-args')
  const claudeAt = args.indexOf('--') + 1
  const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '{}') as { readonly env: { readonly CMOD_TASK: string } }

  expect([started.exitCode, started.stderr, inside.exitCode, inside.stderr]).toEqual([0, '', 0, ''])
  expect(args.slice(0, claudeAt)).toEqual(['run', '--bg', '--json', '--no-parent', '--label', `cmod.session=${(JSON.parse(started.stdout) as { readonly id: string }).id}`, '--cwd', work, '--'])
  expect(args.slice(args.indexOf('--model'), args.indexOf('--model') + 2)).toEqual(['--model', 'haiku'])
  expect(JSON.parse(settings.env.CMOD_TASK)).toMatchObject({ session: '', title: 'Upgrade', model: 'haiku' })
  expect(trusted).toEqual({ numStartups: 3, projects: { [work]: { allowedTools: ['Read'], hasTrustDialogAccepted: true } } })
  expect(after).toEqual(trusted)
})

test('cmod sessions start trusts a git repository inside a trusted folder, because Claude Code asks for a repository root its parent folders do not cover', async () => {
  const home = await backgroundHome()
  const parent = join(home, 'checkouts')
  const repository = join(parent, 'boardproof')
  const plain = join(parent, 'notes')
  await writeFiles(home, {
    'checkouts/boardproof/.git/HEAD': 'ref: refs/heads/main\n',
    'checkouts/boardproof/src/.keep': '',
    'checkouts/notes/.keep': '',
    '.claude.json': JSON.stringify({ projects: { [parent]: { hasTrustDialogAccepted: true } } }),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await Promise.all([join(repository, 'src'), plain].map((cwd) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Upgrade it.', '--title', 'Upgrade', '--cwd', cwd, '--json')))
  const { projects } = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8')) as { readonly projects: Readonly<Record<string, { readonly hasTrustDialogAccepted?: boolean }>> }

  expect(started.map((each) => [each.exitCode, each.stderr])).toEqual([[0, ''], [0, '']])
  expect(Object.keys(projects).toSorted()).toEqual([parent, await realpath(join(repository, 'src'))].toSorted())
})

test("a session started in a folder no session ran in runs as the agent a mod answers for that folder", async () => {
  const home = await backgroundHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" > "$HOME/ran"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const work = await realpath(join(home, 'work'))
  await serveChanges(home).answer('cmod/Agents', 'List', (asked) => ((asked as { readonly project: { readonly path: string } }).project.path === work ? { mod: 'adapter', agents: [{ name: 'explorer', description: 'Maps the code', roles: [], instructions: 'Read, never write.', model: null, effort: null, color: null, tools: null, settings: {} }] } : null))

  const started = await startedWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Map it.', '--agent-type', 'explorer', '--cwd', work, '--json')

  expect([started.exitCode, started.stderr]).toEqual([0, ''])
  expect(await readFile(join(home, 'ran'), 'utf8')).toContain('Read, never write.')
})

test('a session cmod sessions start just launched is found at once, before Claude Code records it', async () => {
  const home = await backgroundHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Upgrade it.', '--title', 'Upgrade', '--cwd', join(home, 'work'), '--json')
  const { id } = JSON.parse(started.stdout) as { readonly id: string }
  const waited = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'wait', id, '--condition', 'starting', '--json')

  expect([started.exitCode, started.stderr]).toEqual([0, ''])
  expect([waited.exitCode, waited.stderr]).toEqual([0, ''])
  expect(JSON.parse(waited.stdout)).toMatchObject({ id, title: 'Upgrade', isRunning: true })
})

test('cmod sessions start in a folder reached through a symbolic link trusts the real folder, the one Claude Code asks about, as macOS reaches /var/folders through /private', async () => {
  const home = await backgroundHome()
  await writeFiles(home, {
    'real/work/.keep': '',
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  await symlink(join(home, 'real'), join(home, 'linked'))

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Upgrade it.', '--title', 'Upgrade', '--cwd', join(home, 'linked', 'work'), '--json')
  const { projects } = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8')) as { readonly projects: Readonly<Record<string, { readonly hasTrustDialogAccepted?: boolean }>> }

  expect([started.exitCode, started.stderr]).toEqual([0, ''])
  expect(projects[await realpath(join(home, 'real', 'work'))]).toEqual({ hasTrustDialogAccepted: true })
})

const claudeOf = (args: readonly string[]) => args.slice(args.indexOf('--') + 1)

test("a task cmod starts in a herdr-core terminal runs with the environment the person's login shell sets, though herdr-core runs it in its own", async () => {
  const home = await backgroundHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" > "$HOME/hc-args"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
    '.zshenv': 'export CMOD_LOGIN_PROBE=from-login-shell\n',
    '.profile': 'export CMOD_LOGIN_PROBE=from-login-shell\n',
    '.bash_profile': 'export CMOD_LOGIN_PROBE=from-login-shell\n',
  })

  await startedWith(home, { CLAUDE_CODE_SESSION_ID: 'starter' }, 'task', 'start', '--title', 'Upgrade', '--cwd', join(home, 'work'), '--json', '--', 'Upgrade every dependency.')
  const args = await lines(home, 'hc-args')
  await writeFiles(home, { 'bin/claude': '#!/bin/sh\nprintf %s "$CMOD_LOGIN_PROBE" > "$HOME/probe"\n' })
  const ran = await captured(claudeOf(args), { cwd: join(home, 'work'), env: { HOME: home, PATH: `${join(home, 'bin')}:/usr/bin:/bin` } })

  expect([ran.exitCode, ran.stderr]).toEqual([0, ''])
  expect(await readFile(join(home, 'probe'), 'utf8')).toBe('from-login-shell')
})

const row = (uuid: string, parentUuid: string | null, type: string, text: string) => ({ uuid, parentUuid, type, sessionId: 'starter', isSidechain: false, timestamp: '2026-11-19T10:00:00.000Z', message: { role: type, content: text } })

const starterTranscript = [
  row('m1', null, 'user', 'Build the parser.'),
  row('m2', 'm1', 'assistant', 'Built it on regexes.'),
  { ...row('s1', 'm2', 'user', 'a subagent prompt'), isSidechain: true },
  row('m3', 'm2', 'user', 'Now add tests.'),
  row('m4', 'm3', 'assistant', 'Added them.'),
  { type: 'content-replacement', sessionId: 'starter', replacements: [{ toolUseId: 't1' }] },
]
  .map((line) => `${JSON.stringify(line)}\n`)
  .join('')

const workProject = (home: string) => `.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}`

const starterFiles = (home: string) => ({ [`${workProject(home)}/starter.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"starter","cwd":${JSON.stringify(join(home, 'work'))}`) })

const forkedHome = () => backgroundHome(starterFiles)

async function forkOf(home: string, args: readonly string[]) {
  const started = await startedWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Try SQL', '--clone', ...args, '--json', 'Rebuild this on SQL.')
  const ran = (await lines(home, 'bg-args')).filter((arg) => !arg.startsWith('{'))
  const fork = ran[2] ?? ''
  const transcript = (await readFile(join(home, workProject(home), `${fork}.jsonl`), 'utf8')).trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
  return { started, args: ran, fork, transcript }
}

test('cmod task start --clone writes a fork of the whole conversation of the starting session and resumes it in the background, and its task names the session it copies', async () => {
  const { started, args, fork, transcript } = await forkOf(await forkedHome(), [])

  expect(JSON.parse(started.stdout)).toEqual({ id: fork, title: 'Try SQL', forkedFrom: 'starter', openedBy: '', openedAt: expect.any(String), isBackground: true })
  expect(args).toEqual(['--bg', '--resume', fork, '--name', 'Try SQL', '--settings', '--', 'Rebuild this on SQL.'])
  expect(transcript.map((line) => [line['uuid'] ?? line['type'], line['parentUuid'], line['sessionId']])).toEqual([
    ['m1', null, fork],
    ['m2', 'm1', fork],
    ['m3', 'm2', fork],
    ['m4', 'm3', fork],
    ['content-replacement', undefined, fork],
  ])
  expect(transcript[0]?.['forkedFrom']).toEqual({ sessionId: 'starter', messageUuid: 'm1' })
})

test("cmod task start --clone --at a part of a row, as a read lists each part of a row with several notes, forks through the row that holds it", async () => {
  const { transcript } = await forkOf(await forkedHome(), ['--at', 'm2:1'])

  expect(transcript.flatMap((line) => (typeof line['uuid'] === 'string' ? [line['uuid']] : []))).toEqual(['m1', 'm2'])
})

test('cmod task start --clone --at forks the conversation from its first message through that message, and nothing after it', async () => {
  const home = await forkedHome()
  const { transcript } = await forkOf(home, ['--at', 'm2'])
  const missing = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'starter' }, 'task', 'start', '--title', 'Try SQL', '--clone', '--at', 'gone', 'Rebuild this on SQL.')

  expect(transcript.flatMap((line) => (typeof line['uuid'] === 'string' ? [line['uuid']] : []))).toEqual(['m1', 'm2'])
  expect([missing.exitCode, missing.stderr]).toEqual([1, 'cmod task: session starter holds no message gone to fork from. Its read lists each message\'s id.\n'])
})

test('cmod task start --clone --from forks another session into a task of the session it runs in, which is the fork\'s parent, so the copied session is only its source', async () => {
  const home = await backgroundHome((at) => ({ ...starterFiles(at), [`${workProject(at)}/planner.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"planner","cwd":${JSON.stringify(join(at, 'work'))}`) }))
  const started = await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: 'planner' }, 'task', 'start', '--title', 'Try SQL', '--clone', '--from', 'starter', '--json', 'Rebuild this on SQL.')
  const task = JSON.parse(started.stdout) as { readonly id: string; readonly forkedFrom: string }
  const settings = JSON.parse((await lines(home, 'bg-args')).find((arg) => arg.startsWith('{')) ?? '{}') as { env: { CMOD_TASK: string } }

  expect(task.forkedFrom).toBe('starter')
  expect(JSON.parse(settings.env.CMOD_TASK)).toMatchObject({ session: 'planner', forkedFrom: 'starter' })
  expect((await tasksOf(home, 'planner')).map((each) => each.id)).toEqual([task.id])
  expect(await tasksOf(home, 'starter')).toEqual([])
})

test('cmod task start --clone --from takes the start of the source session\'s id, as cmod sessions does', async () => {
  const source = '5c0ffee0-0000-4000-8000-000000000002'
  const home = await backgroundHome((at) => ({ ...starterFiles(at), [`${workProject(at)}/${source}.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"${source}","cwd":${JSON.stringify(join(at, 'work'))}`) }))
  expect((await cmodWith(home, withoutHerdrCore(home), 'sessions', 'index')).exitCode).toBe(0)
  const started = await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: 'starter' }, 'task', 'start', '--title', 'Try SQL', '--clone', '--from', source.slice(0, 8), '--json', 'Rebuild this on SQL.')

  expect([started.stderr, (JSON.parse(started.stdout) as { readonly forkedFrom: string }).forkedFrom]).toEqual(['', source])
})

test('cmod sessions start --fork outside Claude Code starts a top-level session on a copy of the session it names, with the model and effort it gives, which no session owns', async () => {
  const home = await backgroundHome()
  const work = join(home, 'work')
  await writeFiles(home, { [`.claude/projects/${work.replace(/[^A-Za-z0-9]/g, '-')}/starter.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"starter","cwd":${JSON.stringify(work)}`) })

  const forked = await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Rebuild this on SQL.', '--title', 'Try SQL', '--fork', 'starter', '--model', 'opus', '--effort', 'low', '--json')
  const args = await lines(home, 'bg-args')

  expect([forked.stderr, JSON.parse(forked.stdout)]).toEqual(['', { id: args[2], title: 'Try SQL', forkedFrom: 'starter', model: 'opus', openedBy: '', openedAt: expect.any(String), isBackground: true }])
  expect(args).toEqual(['--bg', '--resume', args[2] ?? '', '--model', 'opus', '--effort', 'low', '--name', 'Try SQL', '--settings', args[10] ?? '', '--', 'Rebuild this on SQL.'])
  expect(JSON.parse((JSON.parse(args[10] ?? '{}') as { env: { CMOD_TASK: string } }).env.CMOD_TASK)).toMatchObject({ settings: { effort: 'low', isBackground: true } })
  expect(await lines(home, 'bg-place')).toEqual([work, 'unset', 'unset unset unset'])
  expect(existsSync(join(home, '.local/share/cmod/data/cmod/tasks'))).toBe(false)
})

test('cmod sessions start with a title and no prompt inside a session opens an empty session that session owns', async () => {
  const home = await backgroundHome()

  const started = await startedWith(home, withoutHerdrCore(home), 'sessions', 'start', '--title', 'Probe', '--cwd', join(home, 'work'), '--json')
  expect(started.stderr).toBe('')
  const args = await lines(home, 'bg-args')

  expect(JSON.parse(started.stdout)).toMatchObject({ title: 'Probe' })
  expect(args.includes('--')).toBe(false)
})

test('cmod sessions start --fork --id starts the fork under the id it gives, so a caller names the fork before Claude Code runs it', async () => {
  const home = await backgroundHome()
  const work = join(home, 'work')
  const chosen = '86d72aff-e50c-4788-84cb-17c40c607621'
  const projectFolder = join(home, `.claude/projects/${work.replace(/[^A-Za-z0-9]/g, '-')}`)
  await writeFiles(home, { [`.claude/projects/${work.replace(/[^A-Za-z0-9]/g, '-')}/starter.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"starter","cwd":${JSON.stringify(work)}`) })

  const forked = await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Rebuild this on SQL.', '--title', 'Try SQL', '--fork', 'starter', '--id', chosen, '--json')
  expect(forked.stderr).toBe('')
  const args = await lines(home, 'bg-args')

  expect(args.slice(0, 3)).toEqual(['--bg', '--resume', chosen])
  expect(existsSync(join(projectFolder, `${chosen}.jsonl`))).toBe(true)
})

test('cmod sessions start --fork --plugin-dir loads each folder in the fork, as a start does, so a mod is measured in a fork on its checkout', async () => {
  const home = await backgroundHome()
  const work = join(home, 'work')
  const folder = join(home, 'dev-mod')
  await writeFiles(home, {
    [`.claude/projects/${work.replace(/[^A-Za-z0-9]/g, '-')}/starter.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"starter","cwd":${JSON.stringify(work)}`),
    'dev-mod/.claude-plugin/plugin.json': JSON.stringify({ name: 'dev-mod', version: '0.1.0' }),
  })

  const forked = await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Rebuild this on SQL.', '--title', 'Try SQL', '--fork', 'starter', '--plugin-dir', folder, '--json')
  const args = await lines(home, 'bg-args')

  expect(forked.stderr).toBe('')
  expect(args.slice(args.indexOf('--plugin-dir'), args.indexOf('--plugin-dir') + 2)).toEqual(['--plugin-dir', folder])
  expect(JSON.parse(await readFile(join(home, '.local/share/cmod/development', `${args[2] ?? ''}.json`), 'utf8'))).toEqual({ pluginDirs: [await realpath(folder)] })
})

test('cmod sessions start --fork passes the arguments after -- to Claude Code and turns plugins off with --disable-plugins, as a start does', async () => {
  const home = await backgroundHome()
  const work = join(home, 'work')
  await writeFiles(home, { [`.claude/projects/${work.replace(/[^A-Za-z0-9]/g, '-')}/starter.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"starter","cwd":${JSON.stringify(work)}`), '.claude/plugins/installed_plugins.json': JSON.stringify({ plugins: { 'cmod@cmod': [], 'modes@modes': [] } }) })

  const forked = await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Rebuild this on SQL.', '--title', 'Try SQL', '--fork', 'starter', '--disable-plugins', '--json', '--', '--debug-file', '/tmp/fork.log')
  const args = await lines(home, 'bg-args')

  expect(forked.stderr).toBe('')
  expect(args.slice(args.indexOf('--debug-file'), args.indexOf('--debug-file') + 2)).toEqual(['--debug-file', '/tmp/fork.log'])
  expect(JSON.parse(args[args.indexOf('--settings') + 1] ?? '{}')).toMatchObject({ enabledPlugins: { 'modes@modes': false } })
})

test('a fork cmod sessions start just launched reads the session it copies, before Claude Code records the fork', async () => {
  const home = await backgroundHome()
  const work = join(home, 'work')
  await writeFiles(home, { [`.claude/projects/${work.replace(/[^A-Za-z0-9]/g, '-')}/starter.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"starter","cwd":${JSON.stringify(work)}`) })

  const id = idOf(await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Rebuild this on SQL.', '--title', 'Try SQL', '--fork', 'starter', '--json'))
  const waited = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'wait', id, '--condition', 'starting', '--json')

  expect([waited.exitCode, waited.stderr]).toEqual([0, ''])
  expect(JSON.parse(waited.stdout)).toMatchObject({ id, forkedFrom: 'starter' })
})

test("a fork cmod sessions start launched in a terminal reads as starting with the metadata it gave, not as ended, while its copied conversation waits for Claude Code's process", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '', ...starterFiles(home) })
  await startCmodWith(home, { PATH: homePath(home) }, 'serve').firstLine()

  const forked = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe', PATH: homePath(home) }, 'sessions', 'start', 'Rebuild this on SQL.', '--title', 'Try SQL', '--fork', 'starter', '--metadata', 'recall={"copyOf":"starter"}', '--json')
  const { id } = JSON.parse(forked.stdout) as { readonly id: string }
  const waited = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'wait', id, '--condition', 'starting', '--json')

  expect([forked.stderr, waited.exitCode, waited.stderr]).toEqual(['', 0, ''])
  expect(JSON.parse(waited.stdout)).toMatchObject({ id, forkedFrom: 'starter', isRunning: true, metadata: { recall: { copyOf: 'starter' } } })
})

test('a session cmod sessions start just launched as an agent type reads that agent type, before its transcript holds it', async () => {
  const home = await backgroundHome()

  const id = idOf(await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Review the release.', '--title', 'Review', '--cwd', join(home, 'work'), '--agent-type', 'cto', '--json'))
  const waited = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'wait', id, '--condition', 'starting', '--json')

  expect([waited.exitCode, waited.stderr]).toEqual([0, ''])
  expect(JSON.parse(waited.stdout)).toMatchObject({ id, agentType: 'cto' })
})

test('cmod sessions start --fork --device of another device takes a --cwd that device has, and a fork on the source device refuses one', async () => {
  const home = await backgroundHome()
  const work = join(home, 'work')
  await writeFiles(home, { [`.claude/projects/${work.replace(/[^A-Za-z0-9]/g, '-')}/starter.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"starter","cwd":${JSON.stringify(work)}`) })
  const outside = { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }

  const elsewhere = await cmodWith(home, outside, 'sessions', 'start', 'Go on.', '--title', 'Next', '--fork', 'starter', '--device', 'laptop', '--cwd', '/srv/app', '--json')
  const here = await cmodWith(home, outside, 'sessions', 'start', 'Go on.', '--title', 'Next', '--fork', 'starter', '--cwd', '/srv/app', '--json')

  expect(elsewhere.stderr.trim()).toMatch(/^cmod sessions: No cmod serve on laptop starts sessions, so the session did not start\. Leave device out to start it on [^ ]+\.$/)
  expect(here.stderr.trim()).toBe('cmod sessions: cmod sessions start --fork runs the copy in the folder and harness of the session it copies, so it takes --cwd only with --device, which starts the fork fresh on that device.')
  expect(existsSync(join(home, 'bg-args'))).toBe(false)
})

test('cmod sessions start --fork --metadata outside Claude Code hands the entries to the fork in CMOD_TASK, with no parent', async () => {
  const home = await backgroundHome()
  const work = join(home, 'work')
  await writeFiles(home, { [`.claude/projects/${work.replace(/[^A-Za-z0-9]/g, '-')}/starter.jsonl`]: starterTranscript.replaceAll('"sessionId":"starter"', `"sessionId":"starter","cwd":${JSON.stringify(work)}`) })

  const forked = await startedWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Rebuild this on SQL.', '--title', 'Try SQL', '--fork', 'starter', '--metadata', 'anyhost={"effort":"low"}', '--json')
  const args = await lines(home, 'bg-args')

  expect(forked.stderr).toBe('')
  expect(args.slice(3, 6)).toEqual(['--name', 'Try SQL', '--settings'])
  expect(JSON.parse((JSON.parse(args[6] ?? '{}') as { env: { CMOD_TASK: string } }).env.CMOD_TASK)).toEqual({ session: '', title: 'Try SQL', forkedFrom: 'starter', openedBy: '', openedAt: expect.any(String), isBackground: true, metadata: { anyhost: { effort: 'low' } }, settings: { isBackground: true } })
})

test("the starting session's tasks list a background task cmod serve keeps, with its status", async () => {
  const home = await forkedHome()
  const id = idOf(await startedWith(home, withoutHerdrCore(home), 'task', 'start', '--title', 'Upgrade', '--json', 'Upgrade every dependency.'))

  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'starter' }, 'sessions', 'read', 'tasks', '--json')

  expect(listed.stderr).toBe('')
  expect(JSON.parse(listed.stdout)).toEqual([{ id, title: 'Upgrade', openedBy: '', openedAt: expect.any(String), isBackground: true, status: 'running' }])
})

test("cmod serve moves each task file an older cmod wrote into its own keeping, leaves out one that names no start, as cmod 9 wrote, and deletes the folder", async () => {
  const home = await backgroundHome((at) => ({
    ...starterFiles(at),
    '.local/share/cmod/data/cmod/tasks/starter/d26e7633.json': JSON.stringify({ title: 'live probe', labels: { team: 'ops' }, id: 'd26e7633', closedAt: '2026-12-05T17:29:42.486Z' }),
    '.local/share/cmod/data/cmod/tasks/starter/2b3c4d5e-0000-4000-8000-000000000002.json': JSON.stringify({ id: '2b3c4d5e-0000-4000-8000-000000000002', title: 'Fix', openedBy: '', openedAt: '2026-11-19T10:00:00.000Z', isBackground: true }),
  }))

  expect((await tasksOf(home, 'starter')).map((task) => task.title)).toEqual(['Fix'])
  expect(existsSync(join(home, '.local/share/cmod/data/cmod/tasks'))).toBe(false)
})

test('cmod serve migrates a version 4 mail.sqlite in place to the newest version, keeping each task with round 1, nothing acknowledged, and an undelivered wake as the task\'s own text, and indexes every column a mail read matches and the mail still waiting', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  await mkdir(dirname(path), { recursive: true })
  const old = new Database(path)
  old.exec(`create table mail (id integer primary key autoincrement, session text not null, "from" text, fromTitle text, caller text, type text not null, text text not null, replyTo integer, asUser integer not null, sentAt text not null, deliveredAt text, failure text, task text);
create index mail_by_session on mail (session, deliveredAt, id);
create table releases (session text primary key, release text not null);
create table tasks (child text primary key, parent text not null, title text not null, openedAt text not null, device text, status text not null, at text not null, key text, wake integer);
create index tasks_by_parent on tasks (parent);
pragma user_version = 4;`)
  old.query("insert into mail (session, \"from\", fromTitle, type, text, asUser, sentAt, task) values ('starter', 'api', 'API', 'prompt', 'Task api (API) [answered]:\nDone.', 0, '2026-12-09T10:05:00.000Z', 'api')").run()
  old.query("insert into tasks (child, parent, title, openedAt, status, at, key, wake) values ('api', 'starter', 'API', '2026-12-09T10:00:00.000Z', 'answered', '2026-12-09T10:05:00.000Z', '2026-12-09T10:05:00.000Z', 1), ('ui', 'starter', 'UI', '2026-12-09T10:00:00.000Z', 'running', '2026-12-09T10:00:00.000Z', null, null)").run()
  old.close()

  const serving = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await serving.firstLine()
  serving.child.kill()
  await serving.child.exited

  const migrated = new Database(path, { readonly: true })
  expect(migrated.query('pragma user_version').get()).toEqual({ user_version: 43 })
  expect(migrated.query(`explain query plan select * from queue where session = 'api' or "from" = 'api' or sender = 'api' or json_extract(via, '$[0]') = 'api'`).all().map((row) => (row as { readonly detail: string }).detail).filter((detail) => detail.startsWith('SEARCH'))).toHaveLength(4)
  expect(migrated.query('explain query plan select distinct session from queue where deliveredAt is null and failure is null').all().map((row) => (row as { readonly detail: string }).detail)).toEqual(['SCAN queue USING INDEX queue_waiting'])
  expect(migrated.query('select session as child, round, acknowledged, wakeText from sessions where parent is not null order by session').all()).toEqual([
    { child: 'api', round: 1, acknowledged: 0, wakeText: 'Task api (API) [answered]:\nDone.' },
    { child: 'ui', round: 1, acknowledged: 0, wakeText: null },
  ])
  migrated.close()
})

test('cmod serve migrates a version 5 mail.sqlite through version 7 in place, keeping each task unpaused and adding an empty sessions table that holds the sessions it restores', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  await mkdir(dirname(path), { recursive: true })
  const old = new Database(path)
  old.exec(`create table mail (id integer primary key autoincrement, session text not null, "from" text, fromTitle text, caller text, type text not null, text text not null, replyTo integer, asUser integer not null, sentAt text not null, deliveredAt text, failure text, task text);
create index mail_by_session on mail (session, deliveredAt, id);
create table releases (session text primary key, release text not null);
create table tasks (child text primary key, parent text not null, title text not null, openedAt text not null, device text, status text not null, at text not null, key text, wake integer, round integer not null default 1, acknowledged integer not null default 0, wakeText text);
create index tasks_by_parent on tasks (parent);
pragma user_version = 5;`)
  old.query("insert into tasks (child, parent, title, openedAt, status, at) values ('ui', 'starter', 'UI', '2026-12-09T10:00:00.000Z', 'running', '2026-12-09T10:00:00.000Z')").run()
  old.close()

  const serving = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await serving.firstLine()
  serving.child.kill()
  await serving.child.exited

  const migrated = new Database(path, { readonly: true })
  expect(migrated.query('pragma user_version').get()).toEqual({ user_version: 43 })
  expect(migrated.query('select session as child, taskStatus as status, taskPausedWith as pausedWith from sessions where parent is not null').all()).toEqual([{ child: 'ui', status: 'running', pausedWith: null }])
  expect(migrated.query('select count(*) as sessions from sessions where isKept = 1').get()).toEqual({ sessions: 0 })
  migrated.close()
})

test('cmod serve migrates a version 6 mail.sqlite to version 7 in place, adding the end columns and keeping each kept session', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  await mkdir(dirname(path), { recursive: true })
  const old = new Database(path)
  old.exec(`create table mail (id integer primary key autoincrement, session text not null, "from" text, fromTitle text, caller text, type text not null, text text not null, replyTo integer, asUser integer not null, sentAt text not null, deliveredAt text, failure text, task text);
create index mail_by_session on mail (session, deliveredAt, id);
create table releases (session text primary key, release text not null);
create table tasks (child text primary key, parent text not null, title text not null, openedAt text not null, device text, status text not null, at text not null, key text, wake integer, round integer not null default 1, acknowledged integer not null default 0, wakeText text, pausedWith text);
create index tasks_by_parent on tasks (parent);
create table sessions (session text primary key, isTurnOpen integer not null, pausedWith text, continuations integer not null default 0, continuedAt text, at text not null);
pragma user_version = 6;`)
  old.query("insert into sessions (session, isTurnOpen, at) values ('cut', 1, '2026-12-09T09:00:00.000Z')").run()
  old.close()

  const serving = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await serving.firstLine()
  serving.child.kill()
  await serving.child.exited

  const migrated = new Database(path, { readonly: true })
  expect(migrated.query('pragma user_version').get()).toEqual({ user_version: 43 })
  expect(migrated.query('select session, isTurnOpen from sessions where isKept = 1').all()).toEqual([{ session: 'cut', isTurnOpen: 1 }])
  expect((migrated.query('pragma table_info(sessions)').all() as readonly { readonly name: string }[]).map((column) => column.name).filter((name) => /^(end|exit)/.test(name))).toEqual(['endedAt', 'endReason', 'endedBy', 'exitCode', 'exitSignal', 'endMessage'])
  migrated.close()
})

test('cmod serve migrates a version 8 mail.sqlite to version 9 in place, keeping each task with no held answer', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  await mkdir(dirname(path), { recursive: true })
  const old = new Database(path)
  old.exec(`create table mail (id integer primary key autoincrement, session text not null, "from" text, fromTitle text, caller text, type text not null, text text not null, replyTo integer, asUser integer not null, sentAt text not null, deliveredAt text, failure text, task text);
create index mail_by_session on mail (session, deliveredAt, id);
create table releases (session text primary key, release text not null);
create table tasks (child text primary key, parent text not null, title text not null, openedAt text not null, device text, status text not null, at text not null, key text, wake integer, round integer not null default 1, acknowledged integer not null default 0, wakeText text, pausedWith text);
create index tasks_by_parent on tasks (parent);
create table sessions (session text primary key, isTurnOpen integer not null, pausedWith text, continuations integer not null default 0, continuedAt text, at text not null, endedAt text, endReason text, endedBy text, exitCode integer, exitSignal text, endMessage text);
pragma user_version = 8;`)
  old.query("insert into tasks (child, parent, title, openedAt, status, at) values ('ui', 'starter', 'UI', '2026-12-09T10:00:00.000Z', 'running', '2026-12-09T10:00:00.000Z')").run()
  old.close()

  const serving = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await serving.firstLine()
  serving.child.kill()
  await serving.child.exited

  const migrated = new Database(path, { readonly: true })
  expect({ version: migrated.query('pragma user_version').get(), tasks: migrated.query('select session as child, taskStatus as status, held from sessions where parent is not null').all() }).toEqual({ version: { user_version: 43 }, tasks: [{ child: 'ui', status: 'running', held: null }] })
  migrated.close()
})

test('cmod serve migrates a version 9 mail.sqlite to version 10 in place, renaming the mail table to queue and folding each task into its session row with the parent kept, and keeping every queued mail', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  await mkdir(dirname(path), { recursive: true })
  const old = new Database(path)
  old.exec(`create table mail (id integer primary key autoincrement, session text not null, "from" text, fromTitle text, caller text, type text not null, text text not null, replyTo integer, asUser integer not null, sentAt text not null, deliveredAt text, failure text, task text);
create index mail_by_session on mail (session, deliveredAt, id);
create table releases (session text primary key, release text not null);
create table tasks (child text primary key, parent text not null, title text not null, openedAt text not null, device text, status text not null, at text not null, key text, wake integer, round integer not null default 1, acknowledged integer not null default 0, wakeText text, pausedWith text, held text);
create index tasks_by_parent on tasks (parent);
create table sessions (session text primary key, isTurnOpen integer not null, pausedWith text, continuations integer not null default 0, continuedAt text, at text not null, endedAt text, endReason text, endedBy text, exitCode integer, exitSignal text, endMessage text);
pragma user_version = 9;`)
  const sentAt = new Date().toISOString()
  old.query("insert into mail (session, \"from\", fromTitle, type, text, asUser, sentAt) values ('ui', 'starter', 'Planner', 'prompt', 'Start on the UI.', 0, ?1), ('starter', null, null, 'note', 'Remember the tests.', 0, ?1)").run(sentAt)
  old.query("insert into tasks (child, parent, title, openedAt, status, at) values ('ui', 'starter', 'UI', '2026-12-09T10:00:00.000Z', 'running', '2026-12-09T10:00:00.000Z'), ('api', 'starter', 'API', '2026-12-09T10:00:00.000Z', 'running', '2026-12-09T10:00:00.000Z')").run()
  old.query("insert into sessions (session, isTurnOpen, at) values ('ui', 1, '2026-12-09T10:00:00.000Z'), ('starter', 0, '2026-12-09T09:00:00.000Z')").run()
  old.close()

  const serving = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await serving.firstLine()
  serving.child.kill()
  await serving.child.exited

  const migrated = new Database(path, { readonly: true })
  const names = (migrated.query("select name from sqlite_master where type = 'table' order by name").all() as readonly { readonly name: string }[]).map((table) => table.name)
  expect(migrated.query('pragma user_version').get()).toEqual({ user_version: 43 })
  expect(names.filter((name) => ['mail', 'queue', 'tasks'].includes(name))).toEqual(['queue'])
  expect(migrated.query('select session, text from queue order by id').all()).toEqual([
    { session: 'ui', text: 'Start on the UI.' },
    { session: 'starter', text: 'Remember the tests.' },
  ])
  expect(migrated.query('select session, parent, isKept from sessions order by session').all()).toEqual([
    { session: 'api', parent: 'starter', isKept: 0 },
    { session: 'starter', parent: null, isKept: 1 },
    { session: 'ui', parent: 'starter', isKept: 1 },
  ])
  migrated.close()
})

test("cmod serve forgets a session's Board task kept from before 20.0.0, whose id names no thread of cmod's Board, and keeps every other", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  await mkdir(dirname(path), { recursive: true })
  const old = new Database(path)
  old.exec(`create table queue (id integer primary key autoincrement, session text not null, "from" text, fromTitle text, caller text, type text not null, text text not null, replyTo integer, asUser integer not null, sentAt text not null, deliveredAt text, failure text, task text, via text);
create index queue_by_session on queue (session, deliveredAt, id);
create table releases (session text primary key, release text not null);
create table sessions (session text primary key, isTurnOpen integer not null, pausedWith text, continuations integer not null default 0, continuedAt text, at text not null, endedAt text, endReason text, endedBy text, exitCode integer, exitSignal text, endMessage text, isKept integer not null default 1, parent text, title text, openedAt text, device text, taskStatus text, taskAt text, key text, wake integer, round integer not null default 1, acknowledged integer not null default 0, wakeText text, taskPausedWith text, held text, boardTask text, claim text);
create index sessions_by_parent on sessions (parent);
pragma user_version = 11;`)
  old.query("insert into sessions (session, isTurnOpen, at, boardTask, claim) values ('vercel', 0, '2026-12-09T10:00:00.000Z', '3', '{}'), ('device', 0, '2026-12-09T10:00:00.000Z', '6649fe37-12', null), ('channel', 0, '2026-12-09T10:00:00.000Z', 'inbox:42', null)").run()
  old.close()

  const serving = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await serving.firstLine()
  serving.child.kill()
  await serving.child.exited

  const migrated = new Database(path, { readonly: true })
  expect({ version: migrated.query('pragma user_version').get(), kept: migrated.query('select session, boardTask, claim from sessions order by session').all() }).toEqual({
    version: { user_version: 43 },
    kept: [
      { session: 'channel', boardTask: 'inbox:42', claim: null },
      { session: 'device', boardTask: '6649fe37-12', claim: null },
      { session: 'vercel', boardTask: null, claim: null },
    ],
  })
  migrated.close()
})

test('cmod serve migrates a version 12 mail.sqlite through version 13 in place, adding the sender column and keeping every mail', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  await mkdir(dirname(path), { recursive: true })
  const old = new Database(path)
  old.exec(`create table queue (id integer primary key autoincrement, session text not null, "from" text, fromTitle text, caller text, type text not null, text text not null, replyTo integer, asUser integer not null, sentAt text not null, deliveredAt text, failure text, task text, via text);
create index queue_by_session on queue (session, deliveredAt, id);
create table releases (session text primary key, release text not null);
create table sessions (session text primary key, isTurnOpen integer not null, pausedWith text, continuations integer not null default 0, continuedAt text, at text not null, endedAt text, endReason text, endedBy text, exitCode integer, exitSignal text, endMessage text, isKept integer not null default 1, parent text, title text, openedAt text, device text, taskStatus text, taskAt text, key text, wake integer, round integer not null default 1, acknowledged integer not null default 0, wakeText text, taskPausedWith text, held text, boardTask text, claim text);
create index sessions_by_parent on sessions (parent);
pragma user_version = 12;`)
  old.query(`insert into queue (session, "from", type, text, asUser, sentAt, deliveredAt, via) values ('fork', 'planner', 'prompt', 'Rerun the deploy', 0, '2026-12-11T10:00:00.000Z', '2026-12-11T10:00:01.000Z', '["orchestrator"]')`).run()
  old.close()

  const serving = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await serving.firstLine()
  const read = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'read', 'mail', 'orchestrator', '--json')
  serving.child.kill()
  await serving.child.exited

  const migrated = new Database(path, { readonly: true })
  expect({ version: migrated.query('pragma user_version').get(), mail: migrated.query('select session, sender from queue').all() }).toEqual({ version: { user_version: 43 }, mail: [{ session: 'fork', sender: null }] })
  expect((JSON.parse(read.stdout) as readonly Record<string, unknown>[]).map((mail) => [mail['session'], mail['to'], mail['text']])).toEqual([['fork', 'orchestrator', 'Rerun the deploy']])
  migrated.close()
})

test("cmod task stop on a computer without herdr-core stops a session Claude Code records as a background session with claude stop and its job id, any other session's Claude Code with SIGTERM, and stops no other session", async () => {
  const home = await backgroundHome()
  const starter = spawned(['sleep', '60'])
  await writeFiles(home, {
    '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId, cwd: home, procStart: await procStartOf(process.pid), kind: 'bg', jobId: '1a2b3c4d' }),
    '.claude/sessions/2.json': JSON.stringify({ pid: starter.pid, sessionId: 'starter', cwd: home, procStart: await procStartOf(starter.pid), kind: 'interactive' }),
  })

  const background = await cmodWith(home, withoutHerdrCore(home), 'task', 'stop', sessionId, '--json')
  const isStarterLeft = starter.exitCode === null && starter.signalCode === null
  const interactive = await cmodWith(home, withoutHerdrCore(home), 'task', 'stop', 'starter', '--json')
  await starter.exited

  expect(background).toEqual({ exitCode: 0, stdout: '{"isStopped":true}\n', stderr: '' })
  expect(await lines(home, 'stop-args')).toEqual(['stop', '1a2b3c4d'])
  expect([isStarterLeft, interactive, starter.signalCode]).toEqual([true, { exitCode: 0, stdout: '{"isStopped":true}\n', stderr: '' }, 'SIGTERM'])
})

test('cmod task stop takes the start of a session id, as cmod sessions does, and stops that session', async () => {
  const home = await backgroundHome()
  await writeFiles(home, {
    '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId, cwd: home, procStart: await procStartOf(process.pid), kind: 'bg', jobId: '1a2b3c4d' }),
    [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/${sessionId}.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'u1', timestamp: '2026-12-09T10:00:00.000Z', cwd: home, origin: { kind: 'human' }, message: { role: 'user', content: 'Stop this' } })}\n`,
  })
  expect((await cmodWith(home, withoutHerdrCore(home), 'sessions', 'index')).exitCode).toBe(0)

  const stopped = await cmodWith(home, withoutHerdrCore(home), 'task', 'stop', sessionId.slice(0, 8), '--json')

  expect(stopped).toEqual({ exitCode: 0, stdout: '{"isStopped":true}\n', stderr: '' })
  expect(await lines(home, 'stop-args')).toEqual(['stop', '1a2b3c4d'])
})

test('cmod task start outside a session says it needs one, and starts nothing', async () => {
  const home = await backgroundHome()

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'task', 'start', '--title', 'Upgrade', 'Upgrade every dependency.')

  expect([started.exitCode, started.stderr]).toEqual([1, 'cmod task: cmod task start runs inside a session, whose task it starts, and cmod serve finds none that started this command.\n'])
})

test('cmod sessions list --running right after cmod sessions start lists the new session with the parent it started under, before Claude Code writes the parent into its transcript', async () => {
  const home = await backgroundHome()
  const [id, parent] = ['4d5e6f70-0000-4000-8000-000000000004', '2b3c4d5e-0000-4000-8000-000000000002']
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '{"pid":${process.pid},"sessionId":"${id}","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/1.json"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', '--id', id, '--parent', parent, '--cwd', join(home, 'work'), '--json')
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--running', '--every-project', '--json')

  expect([started.exitCode, started.stderr, listed.exitCode, listed.stderr]).toEqual([0, '', 0, ''])
  expect((JSON.parse(listed.stdout) as readonly { readonly id: string; readonly parent?: string }[]).filter((each) => each.id === id).map((each) => each.parent)).toEqual([parent])
})

test('a session whose program exits before the harness lists it reads as ended, and the session that started it gets what the program printed last', async () => {
  const home = await backgroundHome()
  const starter = '2b3c4d5e-0000-4000-8000-000000000002'
  await writeFiles(home, {
    '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: starter, cwd: join(home, 'work'), kind: 'interactive', status: 'idle', startedAt: Date.now() }),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; case "$line" in
    *terminal.read*) printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{"text":"\\n\\n--agent tester not found. Available agents: cto\\n\\n"}}' ;;
    *) echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  esac ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) if [ -e "$HOME/hc-exited" ]; then echo '{"address":"t9","state":"finished","reason":"exited","exit_code":1,"signal":null}'; else echo '{"address":"t9","state":"live"}'; fi ;;
  rm) printf '%s\\n' "$2" >> "$HOME/hc-removed" ;;
  *) exit 2 ;;
esac
`,
  })
  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: starter }, 'sessions', 'start', 'Run the checks.', '--parent', starter, '--agent-type', 'tester', '--cwd', join(home, 'work'), '--json')
  const { id } = JSON.parse(started.stdout) as { readonly id: string }

  const nextMail = await serveChanges(home).listen('cmod/Sessions', { session: starter, part: 'mail' })
  await writeFiles(home, { 'hc-exited': '' })
  await cmodWith(home, {}, 'sessions', 'list', '--running', '--every-project', '--json')
  await nextMail()
  const mail = await cmodWith(home, {}, 'sessions', 'read', 'mail', starter, '--json')
  const running = await cmodWith(home, {}, 'sessions', 'list', '--running', '--every-project', '--json')

  expect((JSON.parse(mail.stdout) as readonly { readonly text: string }[]).map((each) => each.text)).toEqual([`Session ${id} did not start. Its program exited and last printed:\n\n--agent tester not found. Available agents: cto`])
  expect((JSON.parse(running.stdout) as readonly { readonly id: string }[]).map((each) => each.id)).toEqual([starter])
})

test('cmod sessions start inside a session with --parent lists the session --parent names as the parent, not the caller', async () => {
  const home = await backgroundHome()
  const [id, parent, caller] = ['4d5e6f70-0000-4000-8000-000000000005', '2b3c4d5e-0000-4000-8000-000000000002', '3c4d5e6f-0000-4000-8000-000000000003']
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '{"pid":${process.pid},"sessionId":"${id}","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/1.json"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: caller }, 'sessions', 'start', 'Run the retro.', '--id', id, '--parent', parent, '--cwd', join(home, 'work'), '--json')
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--running', '--every-project', '--json')

  expect([started.exitCode, started.stderr, listed.exitCode, listed.stderr]).toEqual([0, '', 0, ''])
  expect((JSON.parse(listed.stdout) as readonly { readonly id: string; readonly parent?: string }[]).filter((each) => each.id === id).map((each) => each.parent)).toEqual([parent])
})

test('cmod sessions start inside a session with --parent lists the session that ran the start as startedBy, though --parent names another as the parent, and a start from no session lists none', async () => {
  const home = await backgroundHome()
  const [id, parent, caller] = ['4d5e6f70-0000-4000-8000-000000000015', '2b3c4d5e-0000-4000-8000-000000000002', '3c4d5e6f-0000-4000-8000-000000000003']
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '{"pid":${process.pid},"sessionId":"${id}","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/1.json"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: caller }, 'sessions', 'start', 'Run the retro.', '--id', id, '--parent', parent, '--cwd', join(home, 'work'), '--json')
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--running', '--every-project', '--json')

  expect([started.exitCode, started.stderr, listed.exitCode, listed.stderr]).toEqual([0, '', 0, ''])
  expect((JSON.parse(listed.stdout) as readonly { readonly id: string; readonly parent?: string; readonly startedBy?: string }[]).filter((each) => each.id === id).map((each) => [each.parent, each.startedBy])).toEqual([[parent, caller]])
})

test("a session a script starts asAgent under a session in a herdr-core terminal runs in a terminal with no parent, so Herdr pulls it into no tab, and a list of the parent's children names it", async () => {
  const home = await backgroundHome()
  const [id, parent] = ['4d5e6f70-0000-4000-8000-000000000007', '2b3c4d5e-0000-4000-8000-000000000002']
  await writeFiles(home, {
    '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: parent, cwd: home, procStart: await procStartOf(process.pid), kind: 'interactive' }),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t2","pid":1},{"address":"t7","pid":7,"foreground":{"pid":${process.pid}}}]}}' ;;
  run) printf '%s\\n' "$@" > "$HOME/hc-args"; printf '{"pid":${process.pid},"sessionId":"${id}","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/2.json"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
    'children.ts': `import { sessions } from '@cmodjs/core/mod.js'\nconsole.log(JSON.stringify((await sessions.list({ parent: '${parent}' as never, everyProject: true })).map((each) => each.id)))\n`,
    'branch.ts': `import { sessions } from '@cmodjs/core/mod.js'\nawait sessions.start({ id: '${id}', parent: '${parent}', asAgent: true, title: 'Answer the mail', prompt: 'Answer it.', cwd: '${join(home, 'work')}' } as never)\n`,
  })

  const ran = await startedWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe', ...asCmodProgramRuns(home) }, 'run', 'branch.ts')
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe', ...asCmodProgramRuns(home) }, 'run', 'children.ts')
  const args = await lines(home, 'hc-args')

  expect([ran.exitCode, ran.stderr, listed.exitCode, listed.stderr]).toEqual([0, '', 0, ''])
  expect(args.slice(0, 4)).toEqual(['run', '--bg', '--json', '--no-parent'])
  expect(args).not.toContain('--parent')
  expect(JSON.parse(listed.stdout)).toEqual([id])
})

test('a session just started is listed while cmod serve still reads which sessions run', async () => {
  const home = await backgroundHome()
  const id = '4d5e6f70-0000-4000-8000-000000000017'
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t9","pid":${process.ppid}}]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })
  await spawned(['mkfifo', join(home, 'list-held')]).exited

  const holding = open(join(home, 'list-held'), 'w')
  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Run the retro.', '--id', id, '--cwd', join(home, 'work'), '--json')
  // cmod serve reads the running sessions once it knows the new program, and this holds that read.
  const held = await holding
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'list', '--running', '--every-project', '--json')
  await rm(join(home, 'list-held'))
  await held.close()

  expect([started.exitCode, started.stderr, listed.exitCode, listed.stderr]).toEqual([0, '', 0, ''])
  expect((JSON.parse(listed.stdout) as readonly { readonly id: string }[]).map((each) => each.id)).toContain(id)
})

test('cmod sessions start from outside any session lists no parent, as a person\'s own start', async () => {
  const home = await backgroundHome()
  const id = '4d5e6f70-0000-4000-8000-000000000006'
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '{"pid":${process.pid},"sessionId":"${id}","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/1.json"; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
  })

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Look around.', '--id', id, '--cwd', join(home, 'work'), '--json')
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--running', '--every-project', '--json')

  expect([started.exitCode, started.stderr, listed.exitCode, listed.stderr]).toEqual([0, '', 0, ''])
  expect((JSON.parse(listed.stdout) as readonly { readonly id: string; readonly parent?: string; readonly startedBy?: string }[]).filter((each) => each.id === id).map((each) => [each.parent, each.startedBy])).toEqual([[undefined, undefined]])
})

test('cmod serve migrates a version 26 mail.sqlite in place, delivering a wake mail that was handed to its session and never confirmed, and withdrawing any other mail handed over a day ago', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  const first = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await first.firstLine()
  first.child.kill()
  await first.child.exited
  const old = new Database(path)
  old.query(`insert into queue (session, type, text, asUser, sentAt, handedAt, task) values ('planner', 'prompt', 'Task api (API) [answered]:\nDone.', 0, '2026-12-19T04:00:00.000Z', '2026-12-19T04:00:01.000Z', 'api'), ('planner', 'prompt', 'Task ui (UI) [answered]:\nDone.', 0, '2026-12-19T04:00:00.000Z', null, 'ui'), ('planner', 'prompt', 'Hello', 0, '2026-12-19T04:00:00.000Z', '2026-12-19T04:00:01.000Z', null)`).run()
  old.exec('drop index queue_by_post; drop index queue_post_times; drop index queue_waiting_posts; drop index sessions_by_task_paused_with; drop index sessions_owed_by_parent; drop index queue_key; alter table queue drop column askedAt; alter table queue drop column heardAt; alter table queue drop column beforeMail; alter table queue drop column turnAt; alter table queue drop column state; alter table queue drop column stateAt; alter table queue drop column tries; alter table queue drop column nextAt; alter table queue drop column alarmedAt; alter table queue drop column key; alter table queue drop column byPerson; alter table queue drop column history; create table launches (session text primary key, openedAt text, harness text not null, cwd text not null, pid integer, terminal text, listedAt text, started text, agentType text); alter table sessions drop column isForeground; alter table queue drop column post; alter table queue drop column context; drop index queue_handed; alter table queue drop column handedTo; drop table registered; drop table defined_agents; pragma user_version = 26')
  old.close()

  const second = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await second.firstLine()
  second.child.kill()
  await second.child.exited

  const migrated = new Database(path, { readonly: true })
  expect({ version: migrated.query('pragma user_version').get(), mail: migrated.query('select task, deliveredAt from queue order by id').all(), states: migrated.query('select state from queue order by id').all() }).toEqual({ version: { user_version: 43 }, states: [{ state: 'taken' }, { state: 'queued' }, { state: 'withdrawn' }], mail: [{ task: 'api', deliveredAt: '2026-12-19T04:00:01.000Z' }, { task: 'ui', deliveredAt: null }, { task: null, deliveredAt: null }] })
  expect(migrated.query("select name from sqlite_master where name in ('launches', 'started', 'starts', 'choices')").all()).toEqual([])
  migrated.close()
})

test('cmod serve migrates a version 16 mail.sqlite in place, adding the discarded column and keeping every mail', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': backgroundClaude, 'work/.keep': '' })
  await rm(join(home, 'bin/hc'))
  const path = join(home, '.local/share/cmod/mail.sqlite')
  await mkdir(dirname(path), { recursive: true })
  const old = new Database(path)
  old.exec(`create table queue (id integer primary key autoincrement, session text not null, "from" text, fromTitle text, caller text, type text not null, text text not null, replyTo integer, asUser integer not null, sentAt text not null, deliveredAt text, failure text, task text, via text, sender text, fromAgent text);
create index queue_by_session on queue (session, deliveredAt, id);
create table releases (session text primary key, release text not null);
create table sessions (session text primary key, isTurnOpen integer not null, pausedWith text, continuations integer not null default 0, continuedAt text, at text not null, endedAt text, endReason text, endedBy text, exitCode integer, exitSignal text, endMessage text, isKept integer not null default 1, parent text, title text, openedAt text, device text, taskStatus text, taskAt text, key text, wake integer, round integer not null default 1, acknowledged integer not null default 0, wakeText text, taskPausedWith text, held text, boardTask text, claim text);
create index sessions_by_parent on sessions (parent);
pragma user_version = 16;`)
  old.query(`insert into queue (session, "from", fromAgent, type, text, asUser, sentAt, deliveredAt) values ('worker', 'planner', 'cto', 'prompt', 'Rerun the deploy', 0, '2026-12-11T10:00:00.000Z', '2026-12-11T10:00:01.000Z')`).run()
  old.close()

  const serving = startCmodWith(home, { PATH: homePath(home) }, 'serve')
  await serving.firstLine()
  const read = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'read', 'mail', 'worker', '--json')
  serving.child.kill()
  await serving.child.exited

  const migrated = new Database(path, { readonly: true })
  expect({ version: migrated.query('pragma user_version').get(), mail: migrated.query('select session, fromAgent, discarded from queue').all() }).toEqual({ version: { user_version: 43 }, mail: [{ session: 'worker', fromAgent: 'cto', discarded: null }] })
  expect((JSON.parse(read.stdout) as readonly Record<string, unknown>[]).map((mail) => [mail['session'], mail['text'], mail['discarded']])).toEqual([['worker', 'Rerun the deploy', undefined]])
  migrated.close()
})

const parentsListed = async (home: string) => {
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--every-project', '--json')
  expect(listed.stderr).toBe('')
  const rows = JSON.parse(listed.stdout) as readonly { readonly id: string; readonly parent?: string; readonly startedBy?: string }[]
  return Object.fromEntries(rows.map((row) => [row.id, [row.parent, row.startedBy]]))
}

test('a fork whose program never ran lists the session that asked for it as its parent and startedBy', async () => {
  const home = await forkedHome()
  const forked = '86d72aff-e50c-4788-84cb-17c40c607622'
  await writeFiles(home, { 'bin/claude': '#!/bin/sh\nexit 1\n' })

  const changed = await serveChanges(home).listen('cmod/Sessions', { part: 'running' })
  const answered = await cmodWith(home, { ...withoutHerdrCore(home), CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'start', 'Rebuild this on SQL.', '--title', 'Try SQL', '--fork', 'starter', '--id', forked, '--disable-plugins')
  const running = () => cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--running', '--every-project', '--json')
  while ((await running()).stdout.includes(forked)) await changed()

  expect(answered.exitCode).toBe(0)
  await cmodWith(home, {}, 'sessions', 'index')
  expect((await parentsListed(home))[forked]).toEqual(['planner', 'planner'])
})

test('the first cmod serve records the parent of each older session from its task, else its transcript, else its start, else the session or agent that started it, once, and keeps the parent it already holds', async () => {
  const home = await temporaryHome()
  const work = join(home, 'work')
  const prompt = { type: 'user', uuid: 'u1', timestamp: '2026-11-19T10:00:00.000Z', cwd: work, origin: { kind: 'human' }, message: { role: 'user', content: 'Add the login page.' } }
  const transcript = (rows: readonly object[]) => rows.map((each) => `${JSON.stringify(each)}\n`).join('')
  await writeFiles(home, {
    [`${workProject(home)}/with-task.jsonl`]: transcript([prompt]),
    [`${workProject(home)}/with-row.jsonl`]: transcript([prompt]),
    [`${workProject(home)}/with-start.jsonl`]: transcript([prompt]),
    [`${workProject(home)}/passed-on.jsonl`]: transcript([prompt]),
    [`${workProject(home)}/by-session.jsonl`]: transcript([prompt]),
    [`${workProject(home)}/by-agent.jsonl`]: transcript([prompt]),
    [`${workProject(home)}/by-app.jsonl`]: transcript([prompt]),
  })
  const serving = async () => {
    const serve = startCmod(home, 'serve')
    await serve.firstLine()
    return async () => {
      serve.child.kill()
      await serve.child.exited
    }
  }
  const stopFirst = await serving()
  await cmodWith(home, {}, 'sessions', 'index')
  await stopFirst()
  const index = new Database(join(home, '.local/share/cmod/history.sqlite'))
  index.query("update sessions set metadata = ?1 where id in ('with-row', 'with-task')").run(JSON.stringify({ harness: 'claude-code', parent: 'by-row', isHeadless: false, metadata: {} }))
  index.close()
  const store = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
  const records = store.create({ name: 'sessions', isReplicated: true })
  const keep = (id: string, body: Record<string, JsonValue>) => {
    const found = records.get<Record<string, JsonValue>>(id)
    records.put({ id, body: { ...found?.body, ...body }, base: found?.revision ?? null })
  }
  for (const id of ['with-task', 'with-row', 'with-start']) keep(id, { data: { id, parent: 'by-start' } })
  for (const [id, by] of [['with-start', 'passed-on'], ['by-session', 'with-task'], ['by-agent', 'ag_abcdefgh2345'], ['by-app', 'some-app']]) keep(id as string, { started: { by: by as string } })
  keep('passed-on', { started: { parent: 'by-record' } })
  records.putLocal('parents-recorded', false)
  store.close()
  const mail = new Database(join(home, '.local/share/cmod/mail.sqlite'))
  for (const [id, parent] of [['with-task', 'by-task'], ['passed-on', 'by-task']]) {
    mail.query("insert into sessions (session, isTurnOpen, at, isKept, parent, title, openedAt, taskStatus, taskAt) values (?1, 0, ?3, 0, ?2, '', ?3, 'answered', ?3)").run(id as string, parent as string, '2026-11-19T10:00:00.000Z')
  }
  mail.close()

  const stopSecond = await serving()
  const recorded = await parentsListed(home)
  const cleared = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'update', 'with-row', '--parent', '')
  await stopSecond()
  const stopThird = await serving()
  const after = await parentsListed(home)
  await stopThird()

  expect(cleared.stderr).toBe('')
  expect(recorded).toEqual({
    'with-task': ['by-task', undefined],
    'with-row': ['by-row', undefined],
    'with-start': ['by-start', 'passed-on'],
    'passed-on': ['by-record', undefined],
    'by-session': ['with-task', 'with-task'],
    'by-agent': ['ag_abcdefgh2345', 'ag_abcdefgh2345'],
    'by-app': [undefined, 'some-app'],
  })
  expect(after).toEqual({ ...recorded, 'with-row': [undefined, undefined] })
})

test('a claude a session\'s shell started lists that session as its parent, until cmod sessions update clears it', async () => {
  const home = await forkedHome()
  const child = spawned(['sleep', '60'])
  const session = '86d72aff-e50c-4788-84cb-17c40c607622'
  await writeFiles(home, {
    '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 'starter', cwd: join(home, 'work'), procStart: await procStartOf(process.pid), kind: 'interactive' }),
    '.claude/sessions/2.json': JSON.stringify({ pid: child.pid, sessionId: session, cwd: join(home, 'work'), procStart: await procStartOf(child.pid), kind: 'interactive' }),
  })
  const changes = serveChanges(home)
  const recorded = await changes.listen('cmod/Sessions', { session, part: 'metadata' })

  await connected(home, async () => null).request('$/registerSession', { session, project: join(home, 'work'), cwd: join(home, 'work'), pid: child.pid })
  await recorded()
  const adopted = (await parentsListed(home))[session]
  const cleared = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'update', session, '--parent', '')

  expect(cleared.stderr).toBe('')
  expect([adopted, (await parentsListed(home))[session]]).toEqual([['starter', 'starter'], [undefined, 'starter']])
})
