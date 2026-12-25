import { expect, test } from 'bun:test'
import { defineMod, SessionId, sessions } from '../../src/mod.js'
import { catalogOf, instructionsOf, permissionsOfRoles, resolve, toolsOf, type CatalogFile } from '../../src/runtime/agents.js'
import type { JsonValue } from '../../src/records.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/claude-code/testing/claude-code.js'

const roleFile = (path: string, data: Record<string, JsonValue>, body: string): CatalogFile => ({ path, data, body, ...(typeof data['description'] === 'string' ? { description: data['description'] } : {}) })

const catalog = catalogOf({
  found: [
    roleFile('/home/.agents/roles/default.md', { description: 'Every session', backup: { keep: '30d', to: 'r2' }, telemetry: { keep: '1d' } }, 'Be brief.'),
    roleFile('/home/.agents/roles/orchestrator.md', { description: 'Owns triage', permissions: { deny: ['Bash(git push --force:*)'] }, backup: { keep: '90d' } }, 'You orchestrate.'),
    roleFile('/home/.agents/roles/reviewer.md', { description: 'Reviews', permissions: { deny: ['Bash(git push --force:*)'], ask: ['Edit'] }, backup: { keep: '7d' }, telemetry: { keep: '14d' } }, 'You review.'),
    roleFile('/home/.agents/agents/lead.md', { description: 'Leads', roles: ['orchestrator', 'reviewer'], backup: { keep: '60d' }, icon: 'star' }, 'Lead the app.'),
  ],
  home: '/home',
  root: '/work/app',
  declared: [{ mod: 'anyhost', settings: { backup: { type: 'object' } } }, { mod: 'cmod', settings: { telemetry: { type: 'object' } } }],
})

const settings = {} as const

const declared = [
  { mod: 'totalrecall', settings: { history: { type: 'string', enum: ['linear', 'branched'] } } },
  { mod: 'notes', settings: { tags: { type: 'array' }, keep: { type: 'array' } } },
] as const

function twoRoles(one: Record<string, JsonValue>, two: Record<string, JsonValue>, own: Record<string, JsonValue> = {}) {
  const read = catalogOf({
    found: [roleFile('/home/.agents/roles/one.md', one, ''), roleFile('/home/.agents/roles/two.md', two, ''), roleFile('/home/.agents/agents/lead.md', { roles: ['one', 'two'], ...own }, '')],
    home: '/home',
    declared,
  })
  return { agent: read.agents[0]!, errors: read.errors }
}
const plain = { roles: [], model: null, effort: null, color: null, tools: null, settings }

test("an agent's settings join the default role and each of its roles in order, then its own keys replace theirs, under the mod that declares each", () => {
  const resolved = resolve(catalog, 'lead')

  expect(resolved.roles.map((role) => role.name)).toEqual(['orchestrator', 'reviewer'])
  expect(resolved.settings).toEqual({ anyhost: { backup: { keep: '60d', to: 'r2' } }, cmod: { telemetry: { keep: ['1d', '14d'] } } })
})

test('an agent a mod defines for a session gets what its roles set at the top of their files', () => {
  const lead = resolve(catalog, 'lead').agent!

  const resolved = resolve(catalog, undefined, { ...lead, settings: {} })

  expect([resolved.settings['anyhost'], resolved.roles.map((role) => role.settings)]).toEqual([{ backup: { keep: ['30d', '90d', '7d'], to: 'r2' } }, [{ backup: { keep: '90d' } }, { backup: { keep: '7d' }, telemetry: { keep: '14d' } }]])
})

test('a role that keeps settings under metadata is named with the line to write', () => {
  const old = catalogOf({ found: [roleFile('/home/.agents/roles/old.md', { metadata: { anyhost: { backup: { keep: '30d' } } } }, '')], home: '/home' })

  expect([old.roles.map((role) => role.name), old.errors]).toEqual([['old'], ['/home/.agents/roles/old.md keeps settings under metadata, which no mod reads. Write each one at the top level, such as history: linear.']])
})

test('a session with no agent gets the default role, its instructions, and its settings', () => {
  const resolved = resolve(catalog, undefined)

  expect([resolved.agent, resolved.roles.map((role) => role.name), instructionsOf(resolved.roles, ''), resolved.settings['anyhost']]).toEqual([null, ['default'], 'Be brief.', { backup: { keep: '30d', to: 'r2' } }])
})

test("a session's instructions are its roles' in order, then its agent's own, and its permissions join every role's", () => {
  const resolved = resolve(catalog, 'lead')

  expect(instructionsOf(resolved.roles, 'Lead the app.\n')).toBe('You orchestrate.\n\nYou review.\n\nLead the app.')
  expect(permissionsOfRoles(resolved.roles)).toEqual({ deny: ['Bash(git push --force:*)'], ask: ['Edit'] })
})

test('a setting two mods declare goes to the first, and the catalog names both mods and the key', () => {
  const read = catalogOf({ found: [roleFile('/home/.agents/agents/lead.md', { description: 'Leads', memory: 'project' }, '')], home: '/home', declared: [{ mod: 'totalrecall', settings: { memory: { type: 'string' } } }, { mod: 'notes', settings: { memory: { type: 'string' } } }] })

  expect([resolve(read, 'lead').settings, read.errors]).toEqual([{ totalrecall: { memory: 'project' } }, ['totalrecall and notes both declare the agent setting memory, so only totalrecall reads it. Rename it in one of their package.json files, under cmod.agentSettings.']])
})

test("an agent is read from the project's own files, then the agents mods answer for the project, then the person's own files, then the agents mods register everywhere", () => {
  const found = [roleFile('/work/app/.agents/agents/one.md', { description: 'project file' }, ''), roleFile('/home/.agents/agents/one.md', { description: 'user file' }, ''), roleFile('/home/.agents/agents/two.md', { description: 'user file' }, ''), roleFile('/home/.agents/agents/three.md', { description: 'user file' }, '')]
  const everywhere = ['one', 'two', 'three', 'four'].map((name) => ({ ...plain, name, description: 'registered', instructions: '' }))
  const inProject = ['one', 'two'].map((name) => ({ ...plain, name, description: 'answered for the project', instructions: '' }))

  const listed = (root: string) => catalogOf({ found, home: '/home', root, registered: [{ mod: 'adapter', project: null, kind: 'agents', items: everywhere }, { mod: 'adapter', project: { path: '/work/app' }, kind: 'agents', items: inProject }] }).agents.map((agent) => [agent.name, agent.description])

  expect(listed('/work/app')).toEqual([['four', 'registered'], ['one', 'project file'], ['three', 'user file'], ['two', 'answered for the project']])
  expect(listed('/work/other')).toEqual([['four', 'registered'], ['one', 'user file'], ['three', 'user file'], ['two', 'user file']])
})

test("an agent gets every role's values of a list and of a field no mod declares, in the roles' order, each once", () => {
  const { agent, errors } = twoRoles({ tags: ['test'], field: 'test', same: 'one' }, { tags: ['test 2', 'test'], field: 'test 2', same: 'one' })

  expect([agent.settings, errors]).toEqual([{ tags: ['test', 'test 2'], field: ['test', 'test 2'], same: 'one' }, []])
})

test("an agent's own line replaces what its roles set, and its keys of a map replace theirs, whose other keys join", () => {
  const { agent } = twoRoles({ tags: ['test'], map: { a: '1', b: '1' } }, { tags: ['test 2'], map: { b: '2', c: '2' } }, { tags: ['mine'], map: { c: 'mine' } })

  expect(agent.settings).toEqual({ tags: ['mine'], map: { a: '1', b: ['1', '2'], c: 'mine' } })
})

test("an agent gets its roles' model, effort, tools, color, and description, and its own line wins over each", () => {
  const role = { description: 'Writes', model: 'sonnet', effort: 'high', color: 'purple', tools: 'Read, Edit' }

  const fromRoles = twoRoles(role, { tools: ['Edit', 'Bash(git *)'] }).agent
  const own = twoRoles(role, {}, { description: 'Leads', model: 'opus', effort: 'low', color: 'red', tools: ['Grep'] }).agent
  const inherits = twoRoles(role, {}, { model: 'inherit' }).agent

  expect([fromRoles.model, fromRoles.effort, fromRoles.color, fromRoles.description, fromRoles.tools]).toEqual([{ name: 'sonnet' }, { name: 'high' }, { name: 'purple' }, 'Writes', [{ name: 'Read', pattern: null }, { name: 'Edit', pattern: null }, { name: 'Bash', pattern: 'git *' }]])
  expect([own.model, own.effort, own.color, own.description, own.tools, inherits.model]).toEqual([{ name: 'opus' }, { name: 'low' }, { name: 'red' }, 'Leads', [{ name: 'Grep', pattern: null }], null])
})

test('two roles that set a different value of a field that holds one give the later one, with one error that names both, and none once the agent sets it', () => {
  const split = twoRoles({ effort: 'low', history: 'linear', color: 'red' }, { effort: 'high', history: 'branched', color: 'blue' })
  const settled = twoRoles({ effort: 'low', history: 'linear' }, { effort: 'high', history: 'branched' }, { effort: 'max', history: 'linear' })

  expect([split.agent.effort, split.agent.settings, split.errors]).toEqual([
    { name: 'high' },
    { history: 'branched' },
    ['The roles one and two both set history, so the agent lead runs with two\'s. Set history in its own file.', 'The roles one and two both set effort, so the agent lead runs with two\'s. Set effort in its own file.'],
  ])
  expect([settled.agent.effort, settled.agent.settings, settled.errors]).toEqual([{ name: 'max' }, { history: 'linear' }, []])
})

test('a value of the wrong type reaches its mod as written, and is named with its file', () => {
  const { agent, errors } = twoRoles({ history: 12, effort: 3 }, {}, { tags: 'mine', keep: '30d', history: 'sideways' })

  expect([agent.settings, errors]).toEqual([
    { history: 'sideways', tags: ['mine'], keep: ['30d'] },
    [
      '/home/.agents/roles/one.md sets effort to 3, and cmod takes text.',
      '/home/.agents/roles/one.md sets history to 12, and totalrecall takes one of linear, branched.',
      '/home/.agents/agents/lead.md sets history to sideways, and totalrecall takes one of linear, branched.',
    ],
  ])
  expect(twoRoles({ history: 12 }, {}).agent.settings).toEqual({ history: 12 })
})

test("an agent's tools read as names, each with the pattern it is limited to", () => {
  expect([toolsOf('Read, Bash(git *), mcp__board__post'), toolsOf(['Edit', 'Bash(bun test:*)']), toolsOf(undefined)]).toEqual([
    [{ name: 'Read', pattern: null }, { name: 'Bash', pattern: 'git *' }, { name: 'mcp__board__post', pattern: null }],
    [{ name: 'Edit', pattern: null }, { name: 'Bash', pattern: 'bun test:*' }],
    null,
  ])
})

test("a session reads the roles and settings cmod serve resolved for it", async () => {
  const orchestrator = { name: 'orchestrator', description: 'Owns triage', color: 'blue', instructions: 'You orchestrate.', permissions: { deny: [], ask: [] }, model: null, effort: null, tools: null, settings: {} }
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'lead', agentType: 'lead', roles: [orchestrator], roleSettings: { anyhost: { backup: { keep: '60d' } } } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const lead = await sessions.get(SessionId.parse('lead'))

  expect([lead.roles, lead.settings('anyhost'), lead.settings('totalrecall')]).toEqual([[orchestrator], { backup: { keep: '60d' } }, {}])
})

test("the session a mod runs in reads the roles and settings the cmod plugin tells it, so a rule can hold for one role", async () => {
  const engineer = { name: 'engineer', description: 'Writes code', color: 'green', instructions: 'You write code.', permissions: { deny: [], ask: [] }, model: null, effort: null, tools: null, settings: {} }
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()

  await tested.fire('cmod.call', { to: 'demo', method: 'cmod:sessionMetadata', input: { session: 'test-session', harness: 'claude-code', isHeadless: false, metadata: {}, roles: [engineer], roleSettings: { rulebook: { strict: true } } }, caller: 'cmod' })

  expect([sessions.current.roles.map((role) => role.name), sessions.current.settings('rulebook'), sessions.current.settings('anyhost')]).toEqual([['engineer'], { strict: true }, {}])
})
