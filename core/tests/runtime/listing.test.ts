import { expect, test } from 'bun:test'
import { agents, defineMod, fs, hooks, instructions, Mod, roles, skills, tools } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'

const file = (name: string, description: string) => ['---', `name: ${name}`, `description: ${description}`, '---', 'Body.', ''].join('\n')

function immediately(ms: number, run: () => void): { cancel(): void } {
  if (ms === 0) run()
  return { cancel: () => undefined }
}

async function started(options: Parameters<typeof testMod>[1]) {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), options)
  tested.fakes.clock.after = immediately
  await tested.start()
  return tested
}

const role = (description: string, lines: readonly string[], body: string) => ['---', `description: ${description}`, ...lines, '---', body, ''].join('\n')

const orchestratorFile = role('Owns triage', ['color: blue', 'permissions:', '  deny: ["Bash(git push --force:*)"]'], 'You orchestrate.')
const orchestratorRole = { name: 'orchestrator', description: 'Owns triage', color: 'blue', instructions: 'You orchestrate.', permissions: { deny: ['Bash(git push --force:*)'], ask: [] }, metadata: {} }

test('agents.list() answers a one-file agent and a folder agent, each with its roles, its own keys as settings, and its instructions', async () => {
  const folder = '/work/app/.agents/agents/app-orchestrator'
  await started({
    projectRoot: '/work/app',
    files: {
      '/test/home/.agents/roles/orchestrator.md': orchestratorFile,
      '/test/home/.agents/agents/cto.md': role('Researches first', ['model: inherit', 'color: red', 'tools: Read, Bash(git *)', 'readonly: true'], 'You are the CTO.'),
      [`${folder}/AGENT.md`]: role('The app orchestrator', ['roles: [orchestrator]', 'model: opus', 'effort: high', 'memory: project'], 'Ship the app.'),
      [`${folder}/instructions/release.md`]: 'Release on Friday.\n',
      [`${folder}/instructions/facts.md`]: 'The app is a shop.\n',
    },
  })

  const listed = await agents.list()
  expect(listed.map(({ instructions: _instructions, ...agent }) => agent)).toEqual([
    { name: 'app-orchestrator', description: 'The app orchestrator', roles: [orchestratorRole], model: { name: 'opus' }, effort: { name: 'high' }, color: null, tools: null, project: null, settings: { memory: 'project' }, definedBy: { type: 'agentFolder', folder: { path: folder } } },
    { name: 'cto', description: 'Researches first', roles: [], model: null, effort: null, color: { name: 'red' }, tools: [{ name: 'Read', pattern: null }, { name: 'Bash', pattern: 'git *' }], project: null, settings: { readonly: true }, definedBy: { type: 'agentFile', file: { path: '/test/home/.agents/agents/cto.md' } } },
  ])
  expect(await Promise.all(listed.map((agent) => agent.instructions.read()))).toEqual(['Ship the app.\n\nThe app is a shop.\n\nRelease on Friday.', 'You are the CTO.'])
  expect(await roles.list()).toEqual([orchestratorRole])
})

test('an agent folder whose AGENT.md has no body reads its instructions from the INSTRUCTIONS.md beside it', async () => {
  const folder = '/test/home/.agents/agents/lead'
  await started({ files: { [`${folder}/AGENT.md`]: '---\ndescription: Leads\n---\n', [`${folder}/INSTRUCTIONS.md`]: 'Lead the app.\n' } })

  const lead = await agents.get('lead', null)

  expect([lead?.instructions.files, await lead?.instructions.read()]).toEqual([[{ path: `${folder}/INSTRUCTIONS.md` }], 'Lead the app.'])
})

test("an agent's instructions are read from its files each time, so an edit shows with no new list", async () => {
  const path = '/test/home/.agents/agents/lead.md'
  await started({ files: { [path]: role('Leads', [], 'Lead the app.') } })
  const lead = await agents.get('lead', null)

  await fs.write(path, role('Leads', [], 'Lead the shop.'))

  expect(await lead?.instructions.read()).toBe('Lead the shop.')
})

test('agents.register adds a mod\'s agents, each in its own project or in every one, and a later call replaces them', async () => {
  await started({ projectRoot: '/work/app' })
  const explorer = { name: 'explorer', description: 'Maps the code', roles: [], instructions: 'Read, never write.', model: { name: 'haiku' }, effort: null, color: null, tools: [{ name: 'Read', pattern: null }], project: null, settings: {} }

  await agents.register([explorer, { ...explorer, name: 'shop', project: { path: '/work/shop' } }])

  const [listed, ...others] = await agents.list()
  expect<unknown>([others, listed?.name, listed?.model, listed?.definedBy, await listed?.instructions.read()]).toEqual([[], 'explorer', { name: 'haiku' }, { type: Mod, name: 'demo' }, 'Read, never write.'])
  expect((await agents.get('shop', { path: '/work/shop' }))?.name).toBe('shop')
  await agents.register([])
  expect(await agents.list()).toEqual([])
})

test('agents.register refuses an agent it cannot keep and names the field', async () => {
  await started({})

  expect(agents.register([{ name: 'explorer', description: 'Maps the code', roles: [], instructions: [{ path: 'relative.md' }], model: null, effort: null, color: null, tools: null, project: null, settings: {} }])).rejects.toThrow('The agent explorer has instructions [{"path":"relative.md"}], and instructions takes the text, or a list of files, each { path } as a whole path.')
})

test("a project's role replaces the user role of the same name, and an agent listing a missing role keeps the rest", async () => {
  await started({
    projectRoot: '/work/app',
    files: {
      '/test/home/.agents/roles/engineer.md': role('Writes code', [], 'User engineer.'),
      '/work/app/.agents/roles/engineer.md': role('Writes app code', [], 'Project engineer.'),
      '/test/home/.agents/agents/builder/AGENT.md': '---\ndescription: Builds\nroles: [engineer, ghost]\n---\n',
    },
  })

  const [builder] = await agents.list()
  expect(builder?.roles.map((each) => each.instructions)).toEqual(['Project engineer.'])
})

const deploy = { name: 'deploy', description: 'Ships the app', folder: { path: '/work/app/.claude/skills/deploy' }, project: { path: '/work/app' } }
const commit = { name: 'commit', description: 'Commits work', folder: { path: '/test/home/.claude/skills/commit' }, project: null }

test('skills.register lists the Skills a harness reads, a project one only in its project, and a later call replaces them', async () => {
  await started({ projectRoot: '/work/app' })
  await skills.register([deploy, commit, { ...commit, name: 'stock', project: { path: '/work/shop' } }, { ...commit, project: { path: '/work/app' } }])

  const listed = await skills.list()
  await skills.register([])

  expect(listed).toEqual([{ ...commit, project: { path: '/work/app' } }, deploy])
  expect(await skills.list()).toEqual([])
})

test('hooks.register lists the hooks a person set in a harness, and refuses an event no session tells', async () => {
  await started({ projectRoot: '/work/app' })
  const guard = { event: 'beforeToolCall', tools: [{ name: 'Bash', pattern: null }], run: { line: 'guard.sh' }, definedIn: { path: '/test/home/.claude/settings.json' }, project: null } as const

  await hooks.register([guard])

  expect(await hooks.list()).toEqual([guard])
  expect(hooks.register([{ ...guard, event: 'PreToolUse' as never }])).rejects.toThrow("A hook has event \"PreToolUse\", and event takes a method of sessions.current that hears an event, such as 'beforeToolCall'.")
})

test("instructions.list answers the person's AGENTS.md, then each one from the outer folder in, then the files a harness adds", async () => {
  await started({ projectRoot: '/work/app', files: { '/work/app/AGENTS.md': 'The app.', '/work/AGENTS.md': 'All work.', '/test/home/.agents/AGENTS.md': 'Me.', '/work/shop/AGENTS.md': 'The shop.' } })
  await instructions.register({ path: '/work/app' }, [{ path: '/work/app/CLAUDE.md' }])
  await instructions.register(null, [{ path: '/test/home/.claude/CLAUDE.md' }])
  await instructions.register({ path: '/work/shop' }, [{ path: '/work/shop/CLAUDE.md' }])

  expect((await instructions.list()).map((file) => file.path)).toEqual(['/test/home/.agents/AGENTS.md', '/work/AGENTS.md', '/work/app/AGENTS.md', '/test/home/.claude/CLAUDE.md', '/work/app/CLAUDE.md'])
})

test('tools.list() answers each tool with its input schema', async () => {
  const tested = await started({})
  const inputSchema = { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] }
  tested.fakes.tool.list = async () => [
    { name: 'Bash', description: 'Runs a command', mcp: false, inputSchema },
    { name: 'mcp__lab__ping', description: 'Pings', mcp: true },
  ]

  expect(await tools.list()).toEqual([
    { name: 'Bash', description: 'Runs a command', inputSchema },
    { name: 'mcp__lab__ping', description: 'Pings' },
  ])
})

test('agents.onChange and roles.onChange run after an agent folder or a role file is added', async () => {
  const ticks: (() => void)[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { projectRoot: '/work/app', files: { '/work/app/.agents/agents/a/AGENT.md': file('a', 'A') } })
  tested.fakes.clock.after = immediately
  tested.fakes.clock.every = (_ms, run) => (ticks.push(run), { cancel: () => undefined })
  await tested.start()
  const heard: string[] = []
  const tick = async () => {
    for (const run of ticks) run()
    await tested.settle()
  }

  agents.onChange(() => void heard.push('agents'))
  roles.onChange(() => void heard.push('roles'))
  await tested.settle()
  await tick()
  expect(heard).toEqual([])

  await tested.fakes.fs.write?.('/work/app/.agents/agents/b/AGENT.md', file('b', 'B'))
  await tick()
  expect(heard.sort()).toEqual(['agents', 'roles'])

  heard.length = 0
  await tested.fakes.fs.write?.('/test/home/.agents/roles/engineer.md', file('engineer', 'Engineer'))
  await tick()
  expect(heard.sort()).toEqual(['agents', 'roles'])
})

test('skills.onChange runs when a mod registers Skills', async () => {
  const tested = await started({ projectRoot: '/work/app' })
  const heard: string[] = []
  skills.onChange(() => void heard.push('changed'))
  await tested.settle()

  await skills.register([deploy])
  await tested.settle()

  expect(heard).toEqual(['changed'])
})
