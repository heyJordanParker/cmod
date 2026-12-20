import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { SessionId, NativeId } from '@cmodjs/core/src/ids.js'
import { withAgentType, withRoles } from '../src/agents.js'
import { cmod, deleteTemporaryHomes, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const savedHome = process.env['HOME']
afterEach(() => {
  process.env['HOME'] = savedHome
})

const roleFiles = {
  '.agents/roles/default.md': '---\ndescription: Every session\nmetadata:\n  anyhost:\n    backup: { keep: 30d }\n---\nBe brief.\n',
  '.agents/roles/engineer.md': '---\ndescription: Writes code\ncolor: green\npermissions:\n  deny: ["Bash(git push --force:*)"]\nmetadata:\n  anyhost:\n    backup: { keep: 7d }\n---\nYou write code.\n',
  '.agents/agents/builder/AGENT.md': '---\ndescription: Builds\nroles: [engineer]\nmodel: sonnet\n---\n',
  '.agents/agents/builder/INSTRUCTIONS.md': 'Build from the brief.\n',
}

test('cmod roles lists the roles and agent types of every project and of the folder it reads', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, 'app/.git/HEAD': 'ref: refs/heads/main\n', 'app/.agents/roles/reviewer.md': '---\ndescription: Reviews the app\n---\nReview it.\n' })

  const listed = await cmod(home, 'roles', '--cwd', join(home, 'app'), '--json')

  expect(listed.exitCode).toBe(0)
  const { roles, agentTypes } = JSON.parse(listed.stdout) as { roles: { name: string }[]; agentTypes: { name: string; roles: { name: string }[] }[] }
  expect([roles.map((role) => role.name), agentTypes.map((agentType) => [agentType.name, agentType.roles.map((role) => role.name)])]).toEqual([['default', 'engineer', 'reviewer'], [['builder', ['engineer']]]])
})

test('cmod roles lists the folder agent types beside a file in the agents folder, such as a Claude Code one-file agent, which it skips', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, '.agents/agents/cto.md': '---\nname: cto\ndescription: Researches first\n---\nYou are the CTO.\n' })

  const listed = await cmod(home, 'roles', '--cwd', home, '--json')

  expect([listed.exitCode, listed.stderr, (JSON.parse(listed.stdout || '{}') as { agentTypes?: { name: string }[] }).agentTypes?.map((agentType) => agentType.name)]).toEqual([0, '', ['builder']])
})

test("a launch hands the harness its agent type's composed instructions, its roles' permissions, and the agent type's model", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, 'app/.git/HEAD': 'ref: refs/heads/main\n' })
  process.env['HOME'] = home

  const intent = withAgentType({ kind: 'start', native: NativeId.parse('n1'), cwd: join(home, 'app'), agentType: 'builder' })

  expect([intent.instructions, intent.permissions, intent.model]).toEqual(['You write code.\n\nBuild from the brief.', { deny: ['Bash(git push --force:*)'], ask: [] }, 'sonnet'])
})

test("a session's record carries its agent type's roles and their settings, and a session with no agent type the default role", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, 'app/.git/HEAD': 'ref: refs/heads/main\n' })
  process.env['HOME'] = home
  const app = join(home, 'app')

  const [builder, plain] = withRoles([{ id: SessionId.parse('b'), agentType: 'builder', project: app, cwd: app }, { id: SessionId.parse('p'), project: app, cwd: app }])

  expect([builder?.roles?.map((role) => role.name), builder?.roleSettings, plain?.roles?.map((role) => role.name), plain?.roleSettings]).toEqual([['engineer'], { anyhost: { backup: { keep: '7d' } } }, ['default'], { anyhost: { backup: { keep: '30d' } } }])
})
