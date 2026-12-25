import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cmod, deleteTemporaryHomes, spawned, spawningTestLimitMs, temporaryHome, writeFiles, writeLinked } from './cmod.js'
import { excludeRules } from './claude-code/settings.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const record = (root: string) => JSON.stringify({ name: 'demo', version: '1.0.0', root, installedAt: '2026-10-14T10:00:00.000Z', scriptsSha256: '', uninstall: null, program: null, keys: {} })

async function modWithRules(home: string, enabled: Record<string, boolean>) {
  const root = join(home, 'mods/demo')
  await writeFiles(home, {
    'mods/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '1.0.0' }),
    'mods/demo/rules/tests.md': 'Write a test before each fix.\n',
    'mods/demo/rules/sql.md': '---\npaths:\n  - "**/*.sql"\n---\nQuote every identifier.\n',
    '.local/share/cmod/records/demo.json': record(root),
    '.claude/settings.json': JSON.stringify({ enabledPlugins: enabled }),
  })
  return root
}

test('cmod rules with no verb, which a released cmod plugin runs, links and prints what rules sync does, and another verb fails', async () => {
  const [synced, released] = [await temporaryHome(), await temporaryHome()]
  const [syncedRoot, releasedRoot] = [await modWithRules(synced, { 'demo@market': true }), await modWithRules(released, { 'demo@market': true })]

  const sync = await cmod(synced, 'rules', 'sync')
  const old = await cmod(released, 'rules')
  const other = await cmod(released, 'rules', 'link')

  expect(sync).toEqual({ exitCode: 0, stdout: `demo  ${join(synced, '.claude/rules/demo')}  sql, tests\n`, stderr: '' })
  expect(old).toEqual({ exitCode: 0, stdout: `demo  ${join(released, '.claude/rules/demo')}  sql, tests\n`, stderr: '' })
  expect([await readlink(join(synced, '.claude/rules/demo')), await readlink(join(released, '.claude/rules/demo'))]).toEqual([join(syncedRoot, 'rules'), join(releasedRoot, 'rules')])
  expect([other.exitCode, other.stderr.split('\n')[0]]).toEqual([1, 'cmod rules: cmod rules takes sync.'])
})

test("the cmod plugin's rules link to the copy Claude Code installed, whichever session's older copy asks, read from installed_plugins.json, and no Claude Code starts", async () => {
  const home = await temporaryHome()
  const [installed, older] = [join(home, 'plugins/cmod/8.9.2'), join(home, 'plugins/cmod/8.7.0')]
  await writeFiles(home, {
    'bin/claude': '#!/bin/sh\necho "$@" >> "$HOME/claude-ran"\nexit 1\n',
    '.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'cmod@cmod': [{ scope: 'user', installPath: installed, version: '8.9.2' }] } }),
    '.claude/settings.json': JSON.stringify({ enabledPlugins: { 'cmod@cmod': true } }),
    'plugins/cmod/8.9.2/rules/sessions.md': 'Reach sessions through cmod sessions.\n',
    'plugins/cmod/8.7.0/rules/sessions.md': 'Reach sessions through the session tools.\n',
  })

  const synced = await cmod(home, 'rules', 'sync', '--plugin', older)

  expect([synced.exitCode, synced.stderr]).toEqual([0, ''])
  expect(await readlink(join(home, '.claude/rules/cmod'))).toBe(join(installed, 'rules'))
  const asked = existsSync(join(home, 'claude-ran')) ? (await readFile(join(home, 'claude-ran'), 'utf8')).split('\n').filter((line) => line !== '' && !line.startsWith('plugin list')) : []
  expect(asked).toEqual([])
})

test("cmod rules sync links a mod's rules into Claude Code's rules folder, prints them", async () => {
  const home = await temporaryHome()
  const root = await modWithRules(home, { 'demo@market': true })

  const result = await cmod(home, 'rules', 'sync', '--json')

  expect(result.exitCode).toBe(0)
  expect(await readlink(join(home, '.claude/rules/demo'))).toBe(join(root, 'rules'))
  expect(JSON.parse(result.stdout).watched).toEqual(
    expect.arrayContaining([join(home, '.claude/settings.json'), join(home, '.local/share/cmod/records/demo.json'), join(root, 'rules'), join(root, 'rules/tests.md'), join(root, 'rules/sql.md')]),
  )
  expect({ ...JSON.parse(result.stdout), watched: undefined }).toEqual({
    watched: undefined,
    linked: [
      {
        mod: 'demo',
        folder: join(home, '.claude/rules/demo'),
        source: await realpath(join(root, 'rules')),
        rules: [
          { name: 'sql', isGlobal: false, text: 'Quote every identifier.' },
          { name: 'tests', isGlobal: true, text: 'Write a test before each fix.' },
        ],
      },
    ],
    placed: ['demo'],
    removed: [],
  })
  expect(JSON.parse((await cmod(home, 'rules', 'sync', '--json')).stdout)).toMatchObject({ placed: [], removed: [] })
})

test("cmod rules sync, which a prompt waits on, tells no session, and a setup that links an updated mod's rules tells every session", async () => {
  const home = await temporaryHome()
  await modWithRules(home, { 'demo@market': true })
  const updated = join(home, 'mods/demo-next')
  await writeFiles(updated, { '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '1.1.0' }), 'rules/tests.md': 'Watch the test fail first.\n' })
  const told = join(home, '.local/share/cmod/store-changed')

  const sync = await cmod(home, 'rules', 'sync')
  const isToldBySync = existsSync(told)
  const setup = await cmod(home, 'setup', updated)

  expect([sync.exitCode, isToldBySync]).toEqual([0, false])
  expect([setup.exitCode, setup.stderr, await readlink(join(home, '.claude/rules/demo')), existsSync(told)]).toEqual([0, '', join(updated, 'rules'), true])
})

test("a mod whose installed folder is gone leaves every other mod's rules linked", async () => {
  const home = await temporaryHome()
  const root = await modWithRules(home, { 'demo@market': true })
  await writeFiles(home, { '.local/share/cmod/records/gone.json': record(join(home, 'deleted-folder')).replace('"demo"', '"gone"') })
  await writeLinked(home, root)

  const result = await cmod(home, 'rules', 'sync')

  expect(result.exitCode).toBe(0)
  expect(await readlink(join(home, '.claude/rules/demo'))).toBe(join(root, 'rules'))
})

test("a mod that is off has no rules linked, and the link goes when it turns off", async () => {
  const home = await temporaryHome()
  await modWithRules(home, { 'demo@market': true })
  await cmod(home, 'rules', 'sync')

  await writeFiles(home, { '.claude/settings.json': JSON.stringify({ enabledPlugins: { 'demo@market': false } }) })

  expect(JSON.parse((await cmod(home, 'rules', 'sync', '--json')).stdout)).toMatchObject({ linked: [], placed: [], removed: ['demo'] })
  expect(existsSync(join(home, '.claude/rules/demo'))).toBe(false)
})

test.each([
  ['a folder', 'notes/demo'],
  ['nothing', 'personal/demo/rules'],
])("cmod leaves a person's own rules link to %s under a mod's name, and says so", async (_, target) => {
  const home = await temporaryHome()
  await modWithRules(home, { 'demo@market': true })
  await writeFiles(home, { 'notes/demo/tabs.md': 'Indent with tabs.\n' })
  await mkdir(join(home, '.claude/rules'), { recursive: true })
  await symlink(join(home, target), join(home, '.claude/rules/demo'))

  const placing = await cmod(home, 'rules', 'sync')

  expect(placing.exitCode).toBe(1)
  expect(placing.stderr).toContain(`${join(home, '.claude/rules/demo')} links to ${join(home, target)}, which cmod did not link, so cmod leaves it. Move it away, then run the command again.`)
  expect(await readlink(join(home, '.claude/rules/demo'))).toBe(join(home, target))
})

test("a removed mod's rules leave every project, even one cmod never ran in since", async () => {
  const home = await temporaryHome()
  await modWithRules(home, {})
  const project = join(home, 'work/app')
  await writeFiles(home, { 'work/app/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'demo@market': true } }) })
  await cmod(home, 'rules', 'sync', '--project', project)
  await rm(join(home, '.local/share/cmod/records/demo.json'))

  expect(JSON.parse((await cmod(home, 'rules', 'sync', '--json')).stdout)).toMatchObject({ linked: [], placed: [], removed: ['demo'] })
  expect(existsSync(join(project, '.claude/rules/demo'))).toBe(false)
})

test('a mod on for the user but off for one project keeps its rules out of that project, and back in once it is on again', async () => {
  const home = await temporaryHome()
  await modWithRules(home, { 'demo@market': true })
  const project = join(home, 'work/app')
  const local = join(project, '.claude/settings.local.json')
  await writeFiles(home, { 'work/app/.claude/settings.local.json': JSON.stringify({ enabledPlugins: { 'demo@market': false } }) })

  expect(JSON.parse((await cmod(home, 'rules', 'sync', '--project', project, '--json')).stdout)).toMatchObject({ linked: [], placed: ['demo'] })
  expect(JSON.parse(await readFile(local, 'utf8'))).toEqual({ enabledPlugins: { 'demo@market': false }, claudeMdExcludes: [`${join(home, '.claude/rules/demo')}/**`] })

  await writeFiles(home, { 'work/app/.claude/settings.local.json': JSON.stringify({ enabledPlugins: { 'demo@market': true }, claudeMdExcludes: [`${join(home, '.claude/rules/demo')}/**`] }) })

  expect(JSON.parse((await cmod(home, 'rules', 'sync', '--project', project, '--json')).stdout)).toMatchObject({ linked: [{ mod: 'demo', source: await realpath(join(home, 'mods/demo/rules')), rules: [{ name: 'sql' }, { name: 'tests' }] }] })
  expect(JSON.parse(await readFile(local, 'utf8'))).toEqual({ enabledPlugins: { 'demo@market': true } })
})

test("cmod leaves an exclusion the person wrote, after the mod is back on in the project", async () => {
  const home = await temporaryHome()
  await modWithRules(home, { 'demo@market': true })
  const project = join(home, 'work/app')
  const local = join(project, '.claude/settings.local.json')
  const own = `${join(home, '.claude/rules/demo')}/**`
  await writeFiles(home, { 'work/app/.claude/settings.local.json': JSON.stringify({ enabledPlugins: { 'demo@market': false }, claudeMdExcludes: [own] }) })
  await cmod(home, 'rules', 'sync', '--project', project)

  await writeFiles(home, { 'work/app/.claude/settings.local.json': JSON.stringify({ enabledPlugins: { 'demo@market': true }, claudeMdExcludes: [own] }) })
  await cmod(home, 'rules', 'sync', '--project', project)

  expect(JSON.parse(await readFile(local, 'utf8'))).toEqual({ enabledPlugins: { 'demo@market': true }, claudeMdExcludes: [own] })
})

test('a rules exclusion waits for a settings change in progress and keeps it', async () => {
  const home = await temporaryHome()
  const local = join(home, 'work/app/.claude/settings.local.json')
  await writeFiles(home, { 'work/app/.claude/settings.local.json': '{}\n' })
  const before = process.env['HOME']
  process.env['HOME'] = home
  try {
    const holder = spawned(['bun', '-e', `const { storePath, takeLock } = await import(${JSON.stringify(join(import.meta.dir, '../src/store.ts'))}); await takeLock(storePath('settings.lock')); console.log('held'); await Bun.sleep(60000)`], { env: { ...process.env, HOME: home }, stdout: 'pipe' })
    await holder.stdout.getReader().read()
    const excluded = excludeRules(local, '/rules/demo/**')
    await Bun.sleep(300)
    await writeFile(local, JSON.stringify({ model: 'haiku' }))
    holder.kill()
    await holder.exited

    expect(await excluded).toBe(true)
    expect(JSON.parse(await readFile(local, 'utf8'))).toEqual({ model: 'haiku', claudeMdExcludes: ['/rules/demo/**'] })
  } finally {
    process.env['HOME'] = before
  }
})

test('a rule the person excluded with claudeMdExcludes never reaches the conversation as a note', async () => {
  const home = await temporaryHome()
  await modWithRules(home, { 'demo@market': true })
  await writeFiles(home, { '.claude/settings.json': JSON.stringify({ enabledPlugins: { 'demo@market': true }, claudeMdExcludes: [`${join(home, '.claude/rules/demo')}/tests.md`] }) })

  const result = JSON.parse((await cmod(home, 'rules', 'sync', '--json')).stdout) as { linked: { rules: { name: string }[] }[] }

  expect(result.linked.flatMap((each) => each.rules.map((rule) => rule.name))).toEqual(['sql'])
})

test('a mod turned on for one project links its rules into that project', async () => {
  const home = await temporaryHome()
  const root = await modWithRules(home, {})
  const project = join(home, 'work/app')
  await writeFiles(home, { 'work/app/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'demo@market': true } }) })

  await cmod(home, 'rules', 'sync', '--project', project)

  expect(await readlink(join(project, '.claude/rules/demo'))).toBe(join(root, 'rules'))
  expect(existsSync(join(home, '.claude/rules/demo'))).toBe(false)
})
