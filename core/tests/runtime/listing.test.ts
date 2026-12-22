import { expect, test } from 'bun:test'
import { agents, defineMod, fs, Mod, roles, skills, tools } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/claude-code/testing/claude-code.js'

const file = (name: string, description: string, mode?: string) => ['---', `name: ${name}`, `description: ${description}`, ...(mode === undefined ? [] : ['metadata:', '  demo:', `    mode: ${mode}`]), '---', 'Body.', ''].join('\n')

type Breakdown = { agents?: { agentType: string; source: string }[]; skills?: { name: string; source: string; pluginName?: string }[] }

const summary = (breakdown: Breakdown) => async () =>
  ({
    startedAt: 0,
    context: {
      window: 200000,
      breakdown: {
        agents: (breakdown.agents ?? []).map((agent) => ({ ...agent, tokens: 1 })),
        ...(breakdown.skills === undefined ? {} : { skills: { totalSkills: breakdown.skills.length, includedSkills: breakdown.skills.length, tokens: 1, skillFrontmatter: breakdown.skills.map((skill) => ({ ...skill, tokens: 1 })) } }),
      },
    },
    rateLimits: [],
  }) as never

function immediately(ms: number, run: () => void): { cancel(): void } {
  if (ms === 0) run()
  return { cancel: () => undefined }
}

async function started(options: Parameters<typeof testMod>[1], breakdown: Breakdown = {}) {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), options)
  tested.fakes.session.usage = summary(breakdown)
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

test('skills.list() answers a project Skill with its path, description, and metadata, and a file whose metadata does not parse with error', async () => {
  const broken = '/work/app/.claude/skills/broken/SKILL.md'
  await started(
    {
      projectRoot: '/work/app',
      files: {
        '/work/app/.claude/skills/commit/SKILL.md': file('commit', 'Commits work', 'build'),
        [broken]: '---\nname: broken\ndescription: Broken\nmetadata: build\n---\n',
      },
    },
    {
      skills: [
        { name: 'commit', source: 'projectSettings' },
        { name: 'broken', source: 'projectSettings' },
        { name: 'update-config', source: 'built-in' },
      ],
    },
  )

  expect(await skills.list()).toEqual([
    { name: 'commit', description: 'Commits work', path: '/work/app/.claude/skills/commit/SKILL.md', metadata: { mode: 'build' } },
    { name: 'broken', description: '', path: broken, metadata: {}, error: expect.stringContaining('metadata holds a single value') },
  ])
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

test('skills.onChange runs when Claude Code reports a Skill file changed and when it rebuilds its tools, and the mod reads no Skill folder to learn it', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { projectRoot: '/work/app', files: { '/test/home/.claude/skills/docs/SKILL.md': file('docs', 'Docs') } })
  tested.fakes.clock.after = immediately
  await tested.start()
  const heard: string[] = []
  skills.onChange(() => void heard.push('changed'))
  await tested.settle()

  await claudeCodeOf(tested).fire('classic.ConfigChange', { session_id: 'test-session', transcript_path: '/test/transcripts/test-session.jsonl', cwd: '/work/app', hook_event_name: 'ConfigChange', source: 'skills', file_path: '/work/app/.claude/skills/ship/SKILL.md' } as never)
  await tested.settle()
  await claudeCodeOf(tested).fire('classic.ConfigChange', { session_id: 'test-session', transcript_path: '/test/transcripts/test-session.jsonl', cwd: '/work/app', hook_event_name: 'ConfigChange', source: 'user_settings', file_path: '/test/home/.claude/settings.json' } as never)
  await tested.settle()

  expect(heard).toEqual(['changed'])
  expect(tested.calls.filter(({ call, args }) => (call === 'fs.stat' || call === 'fs.list') && String(args[0]).includes('/skills'))).toEqual([])
})
