import { expect, test } from 'bun:test'
import { defineMod, SessionId, sessions } from '../../src/mod.js'
import { catalogOf, instructionsOf, permissionsOfRoles, resolve, type CatalogFile } from '../../src/runtime/agents.js'
import type { JsonValue } from '../../src/records.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/claude-code/testing/claude-code.js'

const roleFile = (path: string, data: Record<string, JsonValue>, body: string): CatalogFile => ({ path, data, body, ...(typeof data['description'] === 'string' ? { description: data['description'] } : {}) })

const catalog = catalogOf(
  [
    roleFile('/home/.agents/roles/default.md', { description: 'Every session', metadata: { anyhost: { backup: { keep: '30d' } }, cmod: { mail: { keep: '1d' } } } }, 'Be brief.'),
    roleFile('/home/.agents/roles/orchestrator.md', { description: 'Owns triage', permissions: { deny: ['Bash(git push --force:*)'] }, metadata: { anyhost: { backup: { keep: '90d' } } } }, 'You orchestrate.'),
    roleFile('/home/.agents/roles/reviewer.md', { description: 'Reviews', permissions: { deny: ['Bash(git push --force:*)'], ask: ['Edit'] }, metadata: { cmod: { telemetry: { keep: '14d' } } } }, 'You review.'),
    roleFile('/home/.agents/agents/lead/AGENT.md', { description: 'Leads', roles: ['orchestrator', 'reviewer'], metadata: { anyhost: { backup: { keep: '60d' } } } }, ''),
    roleFile('/home/.agents/agents/lead/INSTRUCTIONS.md', {}, 'Lead the app.'),
  ],
  '/home',
  '/work/app',
)

test("an agent type's settings layer the default role, then each of its roles in order, then the agent type, and the last value wins", () => {
  const resolved = resolve(catalog, 'lead')

  expect(resolved.roles.map((role) => role.name)).toEqual(['orchestrator', 'reviewer'])
  expect(resolved.settings).toEqual({ anyhost: { backup: { keep: '60d' } }, cmod: { mail: { keep: '1d' }, telemetry: { keep: '14d' } } })
})

test('a session with no agent type gets the default role, its instructions, and its settings', () => {
  const resolved = resolve(catalog, undefined)

  expect([resolved.agentType, resolved.roles.map((role) => role.name), instructionsOf(resolved), resolved.settings['anyhost']]).toEqual([null, ['default'], 'Be brief.', { backup: { keep: '30d' } }])
})

test("an agent type's instructions are its roles' instructions in order, then its own, and its permissions join every role's", () => {
  const resolved = resolve(catalog, 'lead')

  expect(instructionsOf(resolved)).toBe('You orchestrate.\n\nYou review.\n\nLead the app.')
  expect(permissionsOfRoles(resolved.roles)).toEqual({ deny: ['Bash(git push --force:*)'], ask: ['Edit'] })
})

test("a session reads the roles and settings cmod serve resolved for it", async () => {
  const orchestrator = { name: 'orchestrator', description: 'Owns triage', color: 'blue', instructions: 'You orchestrate.', permissions: { deny: [], ask: [] }, metadata: {} }
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'lead', agentType: 'lead', roles: [orchestrator], roleSettings: { anyhost: { backup: { keep: '60d' } } } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const lead = await sessions.get(SessionId.parse('lead'))

  expect([lead.roles, lead.settings('anyhost'), lead.settings('totalrecall')]).toEqual([[orchestrator], { backup: { keep: '60d' } }, {}])
})

test("the session a mod runs in reads the roles and settings the cmod plugin tells it, so a rule can hold for one role", async () => {
  const engineer = { name: 'engineer', description: 'Writes code', color: 'green', instructions: 'You write code.', permissions: { deny: [], ask: [] }, metadata: {} }
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()

  await tested.fire('cmod.call', { to: 'demo', method: 'cmod:sessionMetadata', input: { session: 'test-session', harness: 'claude-code', isHeadless: false, metadata: {}, roles: [engineer], roleSettings: { rulebook: { strict: true } } }, caller: 'cmod' })

  expect([sessions.current.roles.map((role) => role.name), sessions.current.settings('rulebook'), sessions.current.settings('anyhost')]).toEqual([['engineer'], { strict: true }, {}])
})
