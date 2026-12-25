import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { SessionId, NativeId } from '@cmodjs/core/src/ids.js'
import { agentCatalogs } from '../src/agents.js'
import { openStore } from '../src/database.js'
import { openMail } from '../src/serve.js'
import { sessionRecords, sessionsDatabase } from '../src/session-records.js'
import { cmod, deleteTemporaryHomes, startCmod, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const savedHome = process.env['HOME']
afterEach(() => {
  process.env['HOME'] = savedHome
})

const roleFiles = {
  '.agents/roles/default.md': '---\ndescription: Every session\nbackup: { keep: 30d }\n---\nBe brief.\n',
  '.agents/roles/engineer.md': '---\ndescription: Writes code\ncolor: green\npermissions:\n  deny: ["Bash(git push --force:*)"]\nbackup: { keep: 7d }\n---\nYou write code.\n',
  '.agents/agents/builder/AGENT.md': '---\ndescription: Builds\nroles: [engineer]\nmodel: sonnet\n---\n',
  '.agents/agents/builder/INSTRUCTIONS.md': 'Build from the brief.\n',
}

const declaringBackup = (home: string) => ({
  'mods/anyhost/package.json': JSON.stringify({ name: 'anyhost', cmod: { agentSettings: { backup: { type: 'object' } } } }),
  '.local/share/cmod/records/anyhost.json': JSON.stringify({ name: 'anyhost', root: join(home, 'mods/anyhost') }),
})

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

test("cmod roles --json prints an agent with both roles' values, and names a value of the wrong type with its file", async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    '.agents/roles/writer.md': '---\ndescription: Writes\ntags: [docs]\nhistory: 12\n---\n',
    '.agents/roles/reviewer.md': '---\ndescription: Reviews\ntags: [review]\n---\n',
    '.agents/agents/lead.md': '---\ndescription: Leads\nroles: [writer, reviewer]\n---\n',
    'mods/recall/package.json': JSON.stringify({ name: 'recall', cmod: { agentSettings: { history: { type: 'string', enum: ['linear', 'branched'] } } } }),
    '.local/share/cmod/records/recall.json': JSON.stringify({ name: 'recall', root: join(home, 'mods/recall') }),
  })

  await startCmod(home, 'serve').firstLine()
  const { agents, errors } = JSON.parse((await cmod(home, 'roles', '--cwd', home, '--json')).stdout) as { agents: { settings: unknown }[]; errors: string[] }

  expect([agents.map((agent) => agent.settings), errors]).toEqual([[{ tags: ['docs', 'review'], history: 12 }], [`${join(home, '.agents/roles/writer.md')} sets history to 12, and recall takes one of linear, branched.`]])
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

  expect([intent.instructions, intent.permissions, intent.model, intent.agent]).toEqual(['You write code.\n\nBuild from the brief.', { deny: ['Bash(git push --force:*)'], ask: [] }, 'sonnet', { name: 'builder', description: 'Builds', color: { name: 'green' }, tools: null, settings: { backup: { keep: ['30d', '7d'] } } }])
})

test("a session's record carries its agent type's roles and their settings, and a session with no agent type the default role", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, ...declaringBackup(home), 'app/.git/HEAD': 'ref: refs/heads/main\n' })
  process.env['HOME'] = home
  const app = join(home, 'app')

  const [builder, plain] = withRoles([{ id: SessionId.parse('b'), agentType: 'builder', project: app, cwd: app }, { id: SessionId.parse('p'), project: app, cwd: app }])

  expect([builder?.roles?.map((role) => role.name), builder?.roleSettings, plain?.roles?.map((role) => role.name), plain?.roleSettings]).toEqual([['engineer'], { anyhost: { backup: { keep: ['30d', '7d'] } } }, ['default'], { anyhost: { backup: { keep: '30d' } } }])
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
    ...declaringBackup(home),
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

test('a list of sessions in several folders reads the registered roles and the home folder once, and the next list reads them again', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { ...roleFiles, 'one/.git/HEAD': 'ref: refs/heads/main\n', 'two/.git/HEAD': 'ref: refs/heads/main\n', 'three/.git/HEAD': 'ref: refs/heads/main\n' })
  process.env['HOME'] = home
  let asked = 0
  const seen: (readonly string[] | undefined)[] = []
  const catalogs = agentCatalogs({
    registered: () => {
      asked += 1
      return []
    },
    definedFor: () => {
      rmSync(join(home, '.agents/roles/engineer.md'), { force: true })
      return undefined
    },
  })
  const sessions = ['one', 'two', 'three'].map((name) => ({ id: SessionId.parse(name), agentType: 'builder', project: join(home, name), cwd: join(home, name) }))

  for (const session of catalogs.withRoles(sessions)) seen.push(session.roles?.map((role) => role.name))
  const afterFirst = asked
  const next = catalogs.withRoles(sessions).map((session) => session.roles?.map((role) => role.name))

  expect([afterFirst, asked, seen, next]).toEqual([1, 2, [['engineer'], ['engineer'], ['engineer']], [[], [], []]])
})

test('the registered roles are parsed once, and again after a mod registers or removes one', async () => {
  const home = await temporaryHome()
  const store = openStore(join(home, 'cmod.sqlite'))
  const mail = openMail(join(home, 'mail.sqlite'), join(home, 'tasks'), sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined))
  const role = { mod: 'demo', kind: 'defaultAgent', project: null, items: [{ name: 'lead' }] } as const

  const first = mail.registered()
  const again = mail.registered()
  mail.register(role)
  const added = mail.registered()
  const addedAgain = mail.registered()
  mail.register({ ...role, items: [] })
  const removed = mail.registered()

  expect([again === first, added.map((each) => each.mod), added === addedAgain, removed.length]).toEqual([true, ['demo'], true, 0])
})
