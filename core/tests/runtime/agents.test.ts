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
  declared: [{ mod: 'anyhost', keys: ['backup'] }, { mod: 'cmod', keys: ['telemetry'] }],
})

const settings = {} as const
const plain = { roles: [], model: null, effort: null, color: null, tools: null, settings }

test("an agent's settings layer the default role, then each of its roles in order, then the agent's own keys under the mod that declares each, and the last value wins", () => {
  const resolved = resolve(catalog, 'lead')

  expect(resolved.roles.map((role) => role.name)).toEqual(['orchestrator', 'reviewer'])
  expect(resolved.settings).toEqual({ anyhost: { backup: { keep: '60d', to: 'r2' } }, cmod: { telemetry: { keep: '14d' } } })
})

test('a setting at the top of a role file reaches every agent with that role, and the later role wins one value of a map', () => {
  const lead = resolve(catalog, 'lead').agent!

  const resolved = resolve(catalog, undefined, { ...lead, settings: {} })

  expect([resolved.settings['anyhost'], resolved.roles.map((role) => role.settings)]).toEqual([{ backup: { keep: '7d', to: 'r2' } }, [{ backup: { keep: '90d' } }, { backup: { keep: '7d' }, telemetry: { keep: '14d' } }]])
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
  const read = catalogOf({ found: [roleFile('/home/.agents/agents/lead.md', { description: 'Leads', memory: 'project' }, '')], home: '/home', declared: [{ mod: 'totalrecall', keys: ['memory'] }, { mod: 'notes', keys: ['memory'] }] })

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

test("an agent's tools read as names, each with the pattern it is limited to", () => {
  expect([toolsOf('Read, Bash(git *), mcp__board__post'), toolsOf(['Edit', 'Bash(bun test:*)']), toolsOf(undefined)]).toEqual([
    [{ name: 'Read', pattern: null }, { name: 'Bash', pattern: 'git *' }, { name: 'mcp__board__post', pattern: null }],
    [{ name: 'Edit', pattern: null }, { name: 'Bash', pattern: 'bun test:*' }],
    null,
  ])
})

test("a session reads the roles and settings cmod serve resolved for it", async () => {
  const orchestrator = { name: 'orchestrator', description: 'Owns triage', color: 'blue', instructions: 'You orchestrate.', permissions: { deny: [], ask: [] }, settings: {} }
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'lead', agentType: 'lead', roles: [orchestrator], roleSettings: { anyhost: { backup: { keep: '60d' } } } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const lead = await sessions.get(SessionId.parse('lead'))

  expect([lead.roles, lead.settings('anyhost'), lead.settings('totalrecall')]).toEqual([[orchestrator], { backup: { keep: '60d' } }, {}])
})

test("the session a mod runs in reads the roles and settings the cmod plugin tells it, so a rule can hold for one role", async () => {
  const engineer = { name: 'engineer', description: 'Writes code', color: 'green', instructions: 'You write code.', permissions: { deny: [], ask: [] }, settings: {} }
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()

  await tested.fire('cmod.call', { to: 'demo', method: 'cmod:sessionMetadata', input: { session: 'test-session', harness: 'claude-code', isHeadless: false, metadata: {}, roles: [engineer], roleSettings: { rulebook: { strict: true } } }, caller: 'cmod' })

  expect([sessions.current.roles.map((role) => role.name), sessions.current.settings('rulebook'), sessions.current.settings('anyhost')]).toEqual([['engineer'], { strict: true }, {}])
})
