import { expect, test } from 'bun:test'
import type { EventResult } from 'claude-code'
import { permissions, type PermissionRules } from '../../src/jobs/permissions.js'
import { defineMod, process, type Job } from '../../src/mod.js'
import { engineOf } from '../../src/runtime/engine.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/claude-code/testing/claude-code.js'
import { fakeAgent } from '../../src/claude-code/testing/fake-claude.js'

const bashCheck = (command: string, toolUseId: string) => ({ tool: 'Bash', input: { command }, tool_use_id: toolUseId })
const allowedInBypassMode: EventResult<'tool.check'> = { decision: 'allow' }

test('a deny rule refuses a Bash call in bypassPermissions mode, and its reason reaches the answer', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(permissions({ deny: [{ command: 'git push --force', reason: 'Force pushes rewrite shared history.' }] }))
      },
    }),
  )

  const answer = await claudeCodeOf(tested).fire('tool.check', bashCheck('git push --force origin main', 'toolu_1'), allowedInBypassMode)

  expect(answer).toEqual({ decision: 'deny', reason: 'Force pushes rewrite shared history.' })
  expect(await claudeCodeOf(tested).fire('tool.check', bashCheck('git push origin main', 'toolu_2'), allowedInBypassMode)).toEqual(allowedInBypassMode)
  expect(tested.shown.toasts.find(({ message }) => message === 'Installed')?.description).toContain('Adds 1 permission rule.')
})

test('rules read from state judge each call by the state at that call', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { session: { mode: 'propose' } },
      setup(mod) {
        mod.use(permissions((state) => (state.session.mode === 'propose' ? { deny: [{ write: ['**', '!docs/plans/**'], reason: 'Propose mode writes plans only.' }] } : {})))
      },
    }),
    { projectRoot: '/work' },
  )
  const write = (path: string, toolUseId: string) => claudeCodeOf(tested).fire('tool.check', { tool: 'Write', input: { file_path: path, content: 'x' }, tool_use_id: toolUseId }, allowedInBypassMode)

  expect(await write('/work/src/a.ts', 'toolu_1')).toEqual({ decision: 'deny', reason: 'Propose mode writes plans only.' })
  expect(await write('/work/docs/plans/a.md', 'toolu_2')).toEqual(allowedInBypassMode)
  tested.state.session.mode = 'build'
  expect(await write('/work/src/a.ts', 'toolu_3')).toEqual(allowedInBypassMode)
  expect(tested.shown.toasts.find(({ message }) => message === 'Installed')?.description).toContain('Adds permission rules from its state.')
})

test('rules from state that throw deny the call with the reason', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(permissions(() => ({ deny: [{ write: '!docs/**' }] })))
      },
    }),
  )

  expect(await claudeCodeOf(tested).fire('tool.check', bashCheck('ls', 'toolu_1'), allowedInBypassMode)).toEqual({
    decision: 'deny',
    reason: `The permission rules of demo failed, so it denies the call: A write target needs a pattern without "!" for its "!" patterns to leave calls out of, such as ['**', '!docs/**'].`,
  })
})

test("a when rule on agentType refuses an explorer subagent's call, joined through tool.call's agentId, and allows the same call on the main loop", async () => {
  let reachBelow: () => void = () => undefined
  let finishCall: () => void = () => undefined
  const reachedBelow = new Promise<void>((resolve) => (reachBelow = resolve))
  const callFinished = new Promise<void>((resolve) => (finishCall = resolve))
  const coreBeneath: Job<void> = (job) => {
    engineOf(job.mod).router.add('tool.call', async (e, next) => {
      reachBelow()
      await callFinished
      return next(e)
    })
  }
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(permissions({ deny: [{ command: '*', when: (call) => call.agentType === 'explorer', reason: 'Explorers only read.' }] }))
        mod.use(coreBeneath)
      },
    }),
  )
  tested.fakes.agent.list = async () => [fakeAgent({ id: 'a4aa369514be1f5cc', type: 'explorer', description: 'Map the router', status: 'running' })]

  const subagentCall = claudeCodeOf(tested).fire('tool.call', { tool: 'Bash', command: 'rm -rf build', tool_use_id: 'toolu_sub', agentId: 'a4aa369514be1f5cc' }, { deny: 'refused' })
  await reachedBelow
  const inSubagent = await claudeCodeOf(tested).fire('tool.check', bashCheck('rm -rf build', 'toolu_sub'), allowedInBypassMode)
  finishCall()
  await subagentCall
  const afterTheCall = await claudeCodeOf(tested).fire('tool.check', bashCheck('rm -rf build', 'toolu_sub'), allowedInBypassMode)
  const onMainLoop = await claudeCodeOf(tested).fire('tool.check', bashCheck('rm -rf build', 'toolu_main'), allowedInBypassMode)

  expect(inSubagent).toEqual({ decision: 'deny', reason: 'Explorers only read.' })
  expect(afterTheCall).toEqual(allowedInBypassMode)
  expect(onMainLoop).toEqual(allowedInBypassMode)
})

test("a when check gets the mod's own typed state, so a rule follows state without capturing the mod from setup", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { project: { frozen: true } },
      setup(mod) {
        mod.use(permissions({ deny: [{ command: 'git push', when: (_call, mod) => mod.state.project.frozen, reason: 'Pushes are frozen.' }] }))
      },
    }),
  )

  expect(await claudeCodeOf(tested).fire('tool.check', bashCheck('git push origin main', 'toolu_1'), allowedInBypassMode)).toEqual({ decision: 'deny', reason: 'Pushes are frozen.' })
  tested.state.project.frozen = false
  expect(await claudeCodeOf(tested).fire('tool.check', bashCheck('git push origin main', 'toolu_2'), allowedInBypassMode)).toEqual(allowedInBypassMode)
})

test("the main loop's agentType is the session's Agent, read from the classic hook input", async () => {
  const seen: (string | undefined)[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(permissions({ ask: [{ command: '*', when: (call) => (seen.push(call.agentType), false) }] }))
      },
    }),
  )

  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'hi', agent_type: 'cto' })
  await claudeCodeOf(tested).fire('tool.check', bashCheck('ls', 'toolu_1'), allowedInBypassMode)

  expect(seen).toEqual(['cto'])
})

test('a when check that passes the 2 s deadline gives the rule its own decision', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(permissions({ deny: [{ command: 'git commit', when: async () => (await process.run(['git', 'status'])).stdout !== '', reason: 'Commit a clean tree.' }] }))
      },
    }),
  )
  const timers: number[] = []
  tested.fakes.process.run = () => new Promise(() => undefined)
  tested.fakes.clock.after = (ms, fire) => {
    timers.push(ms)
    void Promise.resolve().then(fire)
    return { cancel: () => undefined }
  }

  const answer = await claudeCodeOf(tested).fire('tool.check', bashCheck('git commit -m x', 'toolu_1'), allowedInBypassMode)

  expect(answer).toEqual({ decision: 'deny', reason: 'Commit a clean tree. Its when check failed: it passed the 2 s deadline of permissions' })
  expect(timers.filter((ms) => ms > 0)).toEqual([2000])
  expect(tested.calls.find((call) => call.call === 'process.run')?.args[0]).toEqual(['git', 'status'])
})

const project = '/work/app'
const files = {
  [`${project}/.git/HEAD`]: 'ref: refs/heads/main\n',
  [`${project}/.git/worktrees/design/commondir`]: '../..\n',
  [`${project}/worktrees/design/.git`]: `gitdir: ${project}/.git/worktrees/design\n`,
  [`${project}/worktrees/design/CHANGELOG.md`]: '# Changelog\n',
  [`${project}/CHANGELOG.md`]: '# Changelog\n',
  [`${project}/docs/CHANGELOG.md`]: '# Changelog\n',
  ['/test/home/elsewhere/.git/HEAD']: 'ref: refs/heads/master\n',
  ['/test/home/elsewhere/CHANGELOG.md']: '# Changelog\n',
}

function inProject(rules: PermissionRules) {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(permissions(rules))
      },
    }),
    { scope: 'project', projectRoot: project, files },
  )
  tested.fakes.clock.after = () => ({ cancel: () => undefined })
  return tested
}

const editCheck = (path: string, toolUseId: string) => ({ tool: 'Edit', input: { file_path: path, old_string: '#', new_string: '##' }, tool_use_id: toolUseId })

test('a project-scope rule matches CHANGELOG.md inside the project and not outside it', async () => {
  const tested = inProject({ deny: [{ write: 'CHANGELOG.md', reason: 'Edit CHANGELOG.md with the maintainer.' }] })
  const denied: EventResult<'tool.check'> = { decision: 'deny', reason: 'Edit CHANGELOG.md with the maintainer.' }

  expect(await claudeCodeOf(tested).fire('tool.check', editCheck(`${project}/CHANGELOG.md`, 'toolu_1'), allowedInBypassMode)).toEqual(denied)
  expect(await claudeCodeOf(tested).fire('tool.check', editCheck(`${project}/worktrees/design/CHANGELOG.md`, 'toolu_2'), allowedInBypassMode)).toEqual(denied)
  expect(await claudeCodeOf(tested).fire('tool.check', editCheck(`${project}/docs/CHANGELOG.md`, 'toolu_3'), allowedInBypassMode)).toEqual(allowedInBypassMode)
  expect(await claudeCodeOf(tested).fire('tool.check', editCheck('/test/home/elsewhere/CHANGELOG.md', 'toolu_4'), allowedInBypassMode)).toEqual(allowedInBypassMode)
})

test('a user-scope deny on CHANGELOG.md still denies after Claude runs cd docs', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(permissions({ deny: [{ write: 'CHANGELOG.md', reason: 'Edit CHANGELOG.md with the maintainer.' }] }))
      },
    }),
    { projectRoot: '/work/app', cwd: '/work/app/docs' },
  )

  expect(await claudeCodeOf(tested).fire('tool.check', editCheck('/work/app/CHANGELOG.md', 'toolu_1'), allowedInBypassMode)).toEqual({ decision: 'deny', reason: 'Edit CHANGELOG.md with the maintainer.' })
  expect(await claudeCodeOf(tested).fire('tool.check', editCheck('/work/app/docs/CHANGELOG.md', 'toolu_2'), allowedInBypassMode)).toEqual(allowedInBypassMode)
})

test("a command rule's when gets the work tree the command cds into as its folder", async () => {
  const tested = inProject({ deny: [{ command: 'git commit', when: async ({ folder }) => (await process.run(['git', 'status'], { cwd: folder })).stdout !== '', reason: 'Commit a clean tree.' }] })
  tested.fakes.process.run = async () => ({ exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

  await claudeCodeOf(tested).fire('tool.check', bashCheck('cd worktrees/design && git commit -m x', 'toolu_1'), allowedInBypassMode)
  await claudeCodeOf(tested).fire('tool.check', bashCheck('git commit -m x', 'toolu_2'), allowedInBypassMode)

  expect(tested.calls.filter((call) => call.call === 'process.run').map((call) => call.args[1])).toEqual([{ cwd: `${project}/worktrees/design` }, { cwd: project }])
})

test('a rule with no target key throws in setup with the keys it accepts', async () => {
  expect(() => permissions({ deny: [{ reason: 'x' } as never] })).toThrow('A rule names exactly one of command, read, write, fetch, subagent, tool')
  expect(() => permissions({})).toThrow('permissions: give it a deny or an ask rule, or remove it from setup.')
})
