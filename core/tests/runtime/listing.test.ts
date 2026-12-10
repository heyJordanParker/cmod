import { expect, test } from 'bun:test'
import { agents, defineMod, skills, tools } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'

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

test('in a development session, agents.list() answers the agents of the folder the session loads, not of the installed copy', async () => {
  await started(
    {
      files: {
        '/test/home/.claude/plugins/installed_plugins.json': JSON.stringify({ plugins: { 'lab@market': [{ installPath: '/plugins/lab' }] } }),
        '/plugins/lab/agents/runner.md': file('runner', 'Runs the released lab'),
        '/test/home/.local/share/cmod/development/test-session.json': JSON.stringify({ pluginDirs: ['/work/lab'] }),
        '/work/lab/.claude-plugin/plugin.json': JSON.stringify({ name: 'lab', version: '0.2.0' }),
        '/work/lab/agents/runner.md': file('runner', 'Runs the lab checkout', 'build'),
      },
    },
    { agents: [{ agentType: 'lab:runner', source: 'plugin' }] },
  )

  expect(await agents.list()).toEqual([{ name: 'lab:runner', description: 'Runs the lab checkout', path: '/work/lab/agents/runner.md', metadata: { mode: 'build' } }])
})

test("agents.list() answers a user agent with its path and this mod's metadata, a plugin's agent with its path, and general-purpose with no path", async () => {
  await started(
    {
      projectRoot: '/work/app',
      files: {
        '/test/home/.claude/agents/reviewer.md': file('code-reviewer', 'Reviews code', 'review'),
        '/test/home/.claude/plugins/installed_plugins.json': JSON.stringify({ plugins: { 'lab@market': [{ installPath: '/plugins/lab' }] } }),
        '/plugins/lab/agents/runner.md': file('runner', 'Runs the lab'),
      },
    },
    {
      agents: [
        { agentType: 'general-purpose', source: 'built-in' },
        { agentType: 'code-reviewer', source: 'userSettings' },
        { agentType: 'lab:runner', source: 'plugin' },
      ],
    },
  )

  expect(await agents.list()).toEqual([
    { name: 'general-purpose', description: '', metadata: {} },
    { name: 'code-reviewer', description: 'Reviews code', path: '/test/home/.claude/agents/reviewer.md', metadata: { mode: 'review' } },
    { name: 'lab:runner', description: 'Runs the lab', path: '/plugins/lab/agents/runner.md', metadata: {} },
  ])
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

test('agents.onChange runs after an agent file is added', async () => {
  const ticks: (() => void)[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { projectRoot: '/work/app', files: { '/work/app/.claude/agents/a.md': file('a', 'A') } })
  tested.fakes.clock.after = immediately
  tested.fakes.clock.every = (_ms, run) => (ticks.push(run), { cancel: () => undefined })
  await tested.start()
  const heard: string[] = []
  const tick = async () => {
    for (const run of ticks) run()
    await tested.settle()
  }

  agents.onChange(() => void heard.push('changed'))
  await tested.settle()
  await tick()
  expect(heard).toEqual([])

  await tested.fakes.fs.write?.('/work/app/.claude/agents/b.md', file('b', 'B'))
  await tick()

  expect(heard).toEqual(['changed'])
})

test("skills.onChange runs when a SKILL.md is added, however many other files the Skill folders hold, and no error toast shows", async () => {
  const ticks: (() => void)[] = []
  const references = Object.fromEntries(Array.from({ length: 2001 }, (_, index) => [`/test/home/.claude/skills/docs/references/${index}.md`, 'Reference.']))
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { projectRoot: '/work/app', files: { ...references, '/test/home/.claude/skills/docs/SKILL.md': file('docs', 'Docs') } })
  tested.fakes.clock.after = immediately
  tested.fakes.clock.every = (_ms, run) => (ticks.push(run), { cancel: () => undefined })
  await tested.start()
  const heard: string[] = []
  const tick = async (times = 1) => {
    for (let at = 0; at < times; at += 1) {
      for (const run of ticks) run()
      await tested.settle()
    }
  }

  skills.onChange(() => void heard.push('changed'))
  await tested.settle()
  await tick()
  await tested.fakes.fs.write?.('/test/home/.claude/skills/docs/references/2001.md', 'Reference.')
  await tick()
  expect(heard).toEqual([])

  await tested.fakes.fs.write?.('/work/app/.claude/skills/ship/SKILL.md', file('ship', 'Ships'))
  await tick(4)

  expect({ heard, errors: tested.shown.toasts.filter((toast) => toast.type === 'error') }).toEqual({ heard: ['changed'], errors: [] })
})
