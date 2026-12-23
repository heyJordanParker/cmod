import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { SessionId, NativeId } from '@cmodjs/core/src/ids.js'
import { agentCatalogs } from '../src/agents.js'
import { cmod, deleteTemporaryHomes, startCmod, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'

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

const { withAgent, withRoles } = agentCatalogs({ registered: () => [], definedFor: () => undefined })

test('cmod roles lists the roles and agents of every project and of the folder it reads', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, 'app/.git/HEAD': 'ref: refs/heads/main\n', 'app/.agents/roles/reviewer.md': '---\ndescription: Reviews the app\n---\nReview it.\n' })

  await startCmod(home, 'serve').firstLine()
  const listed = await cmod(home, 'roles', '--cwd', join(home, 'app'), '--json')

  expect(listed.exitCode).toBe(0)
  const { roles, agents } = JSON.parse(listed.stdout) as { roles: { name: string }[]; agents: { name: string; roles: { name: string }[] }[] }
  expect([roles.map((role) => role.name), agents.map((agent) => [agent.name, agent.roles.map((role) => role.name)])]).toEqual([['default', 'engineer', 'reviewer'], [['builder', ['engineer']]]])
})

test('cmod roles lists a one-file agent beside an agent folder', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, '.agents/agents/cto.md': '---\nname: cto\ndescription: Researches first\n---\nYou are the CTO.\n' })

  await startCmod(home, 'serve').firstLine()
  const listed = await cmod(home, 'roles', '--cwd', home, '--json')

  expect([listed.exitCode, listed.stderr, (JSON.parse(listed.stdout || '{}') as { agents?: { name: string }[] }).agents?.map((agent) => agent.name)]).toEqual([0, '', ['builder', 'cto']])
})

test("a launch hands the harness its agent, the composed instructions, its roles' permissions, and the agent's model", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, 'app/.git/HEAD': 'ref: refs/heads/main\n' })
  process.env['HOME'] = home

  const intent = withAgent({ kind: 'start', native: NativeId.parse('n1'), cwd: join(home, 'app'), agentType: 'builder' }, SessionId.parse('n1'))

  expect([intent.instructions, intent.permissions, intent.model, intent.agent]).toEqual(['You write code.\n\nBuild from the brief.', { deny: ['Bash(git push --force:*)'], ask: [] }, 'sonnet', { name: 'builder', description: 'Builds', color: null, tools: null, settings: {} }])
})

test("a session's record carries its agent type's roles and their settings, and a session with no agent type the default role", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, 'app/.git/HEAD': 'ref: refs/heads/main\n' })
  process.env['HOME'] = home
  const app = join(home, 'app')

  const [builder, plain] = withRoles([{ id: SessionId.parse('b'), agentType: 'builder', project: app, cwd: app }, { id: SessionId.parse('p'), project: app, cwd: app }])

  expect([builder?.roles?.map((role) => role.name), builder?.roleSettings, plain?.roles?.map((role) => role.name), plain?.roleSettings]).toEqual([['engineer'], { anyhost: { backup: { keep: '7d' } } }, ['default'], { anyhost: { backup: { keep: '30d' } } }])
})

test("a session whose recorded project is another repository lists the roles of the agent in the folder it runs in", async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'app/.git/HEAD': 'ref: refs/heads/main\n',
    'elsewhere/.git/HEAD': 'ref: refs/heads/main\n',
    'app/cli/.keep': '',
    'app/.agents/roles/engineer.md': '---\ndescription: Writes code\n---\nYou write code.\n',
    'app/.agents/agents/builder/AGENT.md': '---\ndescription: Builds\nroles: [engineer]\n---\n',
  })
  process.env['HOME'] = home
  const app = join(home, 'app')

  const [moved, inSubfolder, noCwd] = withRoles([
    { id: SessionId.parse('m'), agentType: 'builder', project: join(home, 'elsewhere'), cwd: app },
    { id: SessionId.parse('s'), agentType: 'builder', project: app, cwd: join(app, 'cli') },
    { id: SessionId.parse('n'), agentType: 'builder', project: app, cwd: '' },
  ])

  expect([moved, inSubfolder, noCwd].map((session) => session?.roles?.map((role) => role.name))).toEqual([['engineer'], ['engineer'], ['engineer']])
})

test("a session started on an agent defined in the call launches with that agent's instructions, though no list holds it", async () => {
  const home = await temporaryHome()
  await writeFiles(home, roleFiles)
  process.env['HOME'] = home
  const probe = { name: 'probe', description: 'Answers one question', roles: [], instructions: 'Answer in one word.', model: { name: 'haiku' }, effort: null, color: null, tools: null, project: null, settings: {} }
  const defining = agentCatalogs({ registered: () => [], definedFor: () => probe })

  const intent = defining.withAgent({ kind: 'start', native: NativeId.parse('n1'), cwd: home, agentType: 'probe' }, SessionId.parse('n1'))

  expect([intent.instructions, intent.model, intent.agent?.name, defining.catalogFor(home).agents.map((agent) => agent.name)]).toEqual(['Answer in one word.', 'haiku', 'probe', ['builder']])
})

test("an agent's own frontmatter key reaches the mod whose package.json declares it", async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    ...roleFiles,
    '.agents/agents/lead.md': '---\ndescription: Leads\nmemory: project\n---\nLead the app.\n',
    'mods/recall/package.json': JSON.stringify({ name: 'recall', cmod: { agentSettings: { memory: { type: 'string' } } } }),
    '.local/share/cmod/records/recall.json': JSON.stringify({ name: 'recall', root: join(home, 'mods/recall') }),
  })
  process.env['HOME'] = home

  const [lead] = withRoles([{ id: SessionId.parse('l'), agentType: 'lead', project: home, cwd: home }])

  expect(lead?.roleSettings).toEqual({ anyhost: { backup: { keep: '30d' } }, recall: { memory: 'project' } })
})

test('a session whose folder became a file hides no other session from the list, and each other session lists its roles', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'app/.git/HEAD': 'ref: refs/heads/main\n',
    'app/.agents/roles/engineer.md': '---\ndescription: Writes code\n---\nYou write code.\n',
    'app/.agents/agents/builder/AGENT.md': '---\ndescription: Builds\nroles: [engineer]\n---\n',
    dl: 'once a folder, now a text file\n',
  })
  process.env['HOME'] = home
  const app = join(home, 'app')
  const dl = join(home, 'dl')

  const [first, gone, last] = withRoles([
    { id: SessionId.parse('a'), agentType: 'builder', project: app, cwd: app },
    { id: SessionId.parse('g'), agentType: 'builder', project: dl, cwd: dl },
    { id: SessionId.parse('z'), agentType: 'builder', project: app, cwd: app },
  ])

  expect([[first, last].map((session) => session?.roles?.map((role) => role.name)), gone === undefined]).toEqual([[['engineer'], ['engineer']], false])
})
