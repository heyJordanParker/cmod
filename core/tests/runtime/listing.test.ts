import { expect, test } from 'bun:test'
import { agents, type CatalogAnswer, defineMod, fs, hooks, instructions, Mod, providers, roles, skills, tools } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'

const file = (name: string, description: string) => ['---', `name: ${name}`, `description: ${description}`, '---', 'Body.', ''].join('\n')

function immediately(ms: number, run: () => void): { cancel(): void } {
  if (ms === 0) run()
  return { cancel: () => undefined }
}

async function answering(answers: () => Omit<CatalogAnswer, 'mod'> | undefined, files: Readonly<Record<string, string>> = {}) {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { projectRoot: '/work/app', files })
  await tested.start()
  const [catalog] = await providers('cmod/Agents')
  catalog?.beforeList(({ project }) => {
    const answer = project.path === '/work/app' ? answers() : undefined
    return answer === undefined ? undefined : { mod: 'demo', ...answer }
  })
  await tested.settle()
  return tested
}

async function started(options: Parameters<typeof testMod>[1]) {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), options)
  tested.fakes.clock.after = immediately
  await tested.start()
  return tested
}

const role = (description: string, lines: readonly string[], body: string) => ['---', `description: ${description}`, ...lines, '---', body, ''].join('\n')

const orchestratorFile = role('Owns triage', ['color: blue', 'permissions:', '  deny: ["Bash(git push --force:*)"]'], 'You orchestrate.')
const orchestratorRole = { name: 'orchestrator', description: 'Owns triage', color: 'blue', instructions: 'You orchestrate.', permissions: { deny: ['Bash(git push --force:*)'], ask: [] }, model: null, effort: null, tools: null, settings: {} }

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
    { name: 'app-orchestrator', description: 'The app orchestrator', roles: [orchestratorRole], model: { name: 'opus' }, effort: { name: 'high' }, color: { name: 'blue' }, tools: null, project: null, isDefault: false, settings: { memory: 'project' }, definedBy: { type: 'agentFolder', folder: { path: folder } } },
    { name: 'cto', description: 'Researches first', roles: [], model: null, effort: null, color: { name: 'red' }, tools: [{ name: 'Read', pattern: null }, { name: 'Bash', pattern: 'git *' }], project: null, isDefault: false, settings: { readonly: true }, definedBy: { type: 'agentFile', file: { path: '/test/home/.agents/agents/cto.md' } } },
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

test('agents.register adds a mod\'s agents to every project, and a later call replaces them', async () => {
  await started({ projectRoot: '/work/app' })
  const explorer = { name: 'explorer', description: 'Maps the code', roles: [], instructions: 'Read, never write.', model: { name: 'haiku' }, effort: null, color: null, tools: [{ name: 'Read', pattern: null }], settings: {} }

  await agents.register([explorer])

  const [listed, ...others] = await agents.list()
  expect<unknown>([others, listed?.name, listed?.model, listed?.definedBy, await listed?.instructions.read()]).toEqual([[], 'explorer', { name: 'haiku' }, { type: Mod, name: 'demo' }, 'Read, never write.'])
  expect((await agents.get('explorer', { path: '/work/shop' }))?.name).toBe('explorer')
  await agents.register([])
  expect(await agents.list()).toEqual([])
})

test('agents.register refuses an agent it cannot keep and names the field', async () => {
  await started({})

  expect(agents.register([{ name: 'explorer', description: 'Maps the code', roles: [], instructions: [{ path: 'relative.md' }], model: null, effort: null, color: null, tools: null, settings: {} }])).rejects.toThrow('The agent explorer has instructions [{"path":"relative.md"}], and instructions takes the text, or a list of files, each { path } as a whole path.')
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

const explorer = { name: 'explorer', description: 'Maps the code', roles: [], instructions: 'Read, never write.', model: null, effort: null, color: null, tools: null, settings: {} }

test('an agent a mod answers for a project lists in that project alone, the first time anyone asks', async () => {
  await answering(() => ({ agents: [explorer] }))

  expect((await agents.list()).map(({ name, project, definedBy }) => ({ name, project, definedBy }))).toEqual([{ name: 'explorer', project: { path: '/work/app' }, definedBy: { type: Mod, name: 'demo' } }])
  expect(await agents.get('explorer', { path: '/work/shop' })).toBeNull()
})

test('a project lists as its default the agent a harness runs there when a start names none', async () => {
  await answering(() => ({ agents: [explorer], defaultAgent: { name: 'cto' } }), { '/test/home/.agents/agents/cto.md': role('Researches first', [], 'You are the CTO.') })

  expect((await agents.list()).map(({ name, isDefault }) => ({ name, isDefault }))).toEqual([{ name: 'cto', isDefault: true }, { name: 'explorer', isDefault: false }])
  expect((await agents.get('cto', { path: '/work/shop' }))?.isDefault).toBe(false)
})

test("a mod is asked for a project once, and again once it tells that its files changed, when its new answer replaces its last one", async () => {
  let answered = ['explorer']
  let asks = 0
  const tested = await answering(() => ((asks += 1), { agents: answered.map((name) => ({ ...explorer, name })) }))
  await agents.list()
  let changes = 0
  agents.onChange(() => void (changes += 1))
  await tested.settle()

  await agents.list()
  await tested.settle()
  const before = [asks, changes]
  answered = ['mapper']
  const [catalog] = await providers('cmod/Agents')
  await catalog?.changed('demo')
  const listed = await agents.list()
  await tested.settle()

  expect([before, asks, changes > 0, listed.map((agent) => agent.name)]).toEqual([[1, 0], 2, true, ['mapper']])
})

test("a mod that answers nothing for a project keeps its last answer there", async () => {
  let isAnswering = true
  await answering(() => (isAnswering ? { agents: [explorer] } : undefined))
  await agents.list()
  isAnswering = false
  const [catalog] = await providers('cmod/Agents')
  await catalog?.changed('demo')

  expect((await agents.list()).map((agent) => agent.name)).toEqual(['explorer'])
})

test('agents.register refuses an agent that names a project, and says what lists one project', async () => {
  await started({})

  expect(agents.register([{ ...explorer, project: { path: '/work/app' } } as never])).rejects.toThrow('The agent explorer names a project, and it takes none. Register what every project has, and answer beforeList of cmod/Agents with what one project has.')
})

const deploy = { name: 'deploy', description: 'Ships the app', folder: { path: '/work/app/.claude/skills/deploy' } }
const commit = { name: 'commit', description: 'Commits work', folder: { path: '/test/home/.claude/skills/commit' } }

test("skills.list answers a project's Skill before a registered one of the same name, and a later register replaces the registered ones", async () => {
  await answering(() => ({ skills: [deploy, { ...commit, description: 'Commits the app' }] }))
  await skills.register([commit, { ...commit, name: 'stock' }])

  const listed = await skills.list()
  await skills.register([])

  const project = { path: '/work/app' }
  expect(listed).toEqual([{ ...commit, description: 'Commits the app', project }, { ...deploy, project }, { ...commit, name: 'stock', project: null }])
  expect((await skills.list()).map((skill) => skill.name)).toEqual(['commit', 'deploy'])
})

test('skills.register lists a Skill the harness holds in no folder, and refuses one that leaves its folder out', async () => {
  await started({ projectRoot: '/work/app' })
  const loop = { name: 'loop', description: 'Runs a prompt again and again', folder: null }

  await skills.register([loop])

  expect(await skills.list()).toEqual([{ ...loop, project: null }])
  expect(skills.register([{ name: 'pdf', description: 'Reads a PDF' } as never])).rejects.toThrow('The Skill pdf has folder left out, and folder takes { path } as a whole path, or null for a Skill the harness holds in no folder.')
})

test('a Skill only the agent may call lists with isUserInvocable false, and one only a person may call with isAgentInvocable false', async () => {
  await started({ projectRoot: '/work/app' })
  const design = { name: 'design', description: 'Designs a page', folder: { path: '/work/app/.claude/skills/design' } }

  await skills.register([design, { ...design, name: 'principles', isUserInvocable: false }, { ...design, name: 'commit', isAgentInvocable: false }])

  expect(await skills.list()).toEqual([{ ...design, name: 'commit', isAgentInvocable: false, project: null }, { ...design, project: null }, { ...design, name: 'principles', isUserInvocable: false, project: null }])
  expect(skills.register([{ ...design, isUserInvocable: 'no' as never }])).rejects.toThrow('The Skill design has isUserInvocable "no", and isUserInvocable takes true or false.')
})

test('hooks.register lists the hooks a person set in a harness, and refuses an event no session tells', async () => {
  await started({ projectRoot: '/work/app' })
  const guard = { event: 'beforeToolCall', tools: [{ name: 'Bash', pattern: null }], run: { line: 'guard.sh' }, definedIn: { path: '/test/home/.claude/settings.json' } } as const

  await hooks.register([guard])

  expect(await hooks.list()).toEqual([{ ...guard, project: null }])
  expect(hooks.register([{ ...guard, event: 'PreToolUse' as never }])).rejects.toThrow("A hook has event \"PreToolUse\", and event takes a method of sessions.current that hears an event, such as 'beforeToolCall'.")
})

test("instructions.list answers the person's AGENTS.md, then each one from the outer folder in, then the files a harness adds", async () => {
  await answering(() => ({ instructions: [{ path: '/work/app/CLAUDE.md' }] }), { '/work/app/AGENTS.md': 'The app.', '/work/AGENTS.md': 'All work.', '/test/home/.agents/AGENTS.md': 'Me.', '/work/shop/AGENTS.md': 'The shop.' })
  await instructions.register([{ path: '/test/home/.claude/CLAUDE.md' }])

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

test("a list for a profile holds what a mod answers for that profile and the profile's own roles, and none of what the mod registered for every project", async () => {
  const agent = (name: string) => ({ name, description: name, roles: [], instructions: 'Work.', model: null, effort: null, color: null, tools: null, settings: {} })
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { projectRoot: '/work/app', files: { '/test/home/.agents/roles/usual.md': role('Usual', [], 'u'), '/test/home/.claude/profiles/next/.agents/roles/next.md': role('Next', [], 'n') } })
  await tested.start()
  const [catalog] = await providers('cmod/Agents')
  catalog?.beforeList(({ profile }) => ({ mod: 'demo', agents: [agent(profile === undefined ? 'usual-answer' : 'next-answer')] }))
  await tested.settle()
  await catalog?.register('demo', [agent('registered')])
  await tested.settle()

  const next = await catalog?.list('/work/app', '.claude/profiles/next')
  const usual = await catalog?.list('/work/app')

  expect([next?.agents.map((each) => each.name), next?.roles.map((each) => each.name)]).toEqual([['next-answer'], ['next']])
  expect([usual?.agents.map((each) => each.name), usual?.roles.map((each) => each.name)]).toEqual([['registered', 'usual-answer'], ['usual']])
})
