import { expect, test } from 'bun:test'
import { defineMod, sessions } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/testing/claude-code.js'
import { SessionId } from '../../src/ids.js'

const started = async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  return tested
}

const offered = async (tested: Awaited<ReturnType<typeof started>>, tool: string, agentId?: string) =>
  (await claudeCodeOf(tested).fire('tool.offer', { tool, ...(agentId === undefined ? {} : { agentId }) } as never)) as { readonly isOffered: boolean }

const spawned = (tested: Awaited<ReturnType<typeof started>>, subagentType: string, parentAgentId?: string) =>
  claudeCodeOf(tested).fire('agent.spawn', { subagentType, prompt: 'Look', description: 'Look', tool_use_id: 'call-1', parentModel: 'test-model', ...(parentAgentId === undefined ? {} : { parentAgentId }) } as never) as unknown as Promise<{ readonly deny?: string; readonly agentId?: string }>

const skillCall = (tested: Awaited<ReturnType<typeof started>>, skill: string) => claudeCodeOf(tested).fire('tool.call', { tool: 'Skill', tool_use_id: 'call-2', skill } as never) as Promise<{ readonly deny?: string }>

test('after session.update({ tools: [Read] }), Claude is offered Read and not Bash', async () => {
  const tested = await started()

  await sessions.current.update({ tools: ['Read'] })

  expect([(await offered(tested, 'Read')).isOffered, (await offered(tested, 'Bash')).isOffered]).toEqual([true, false])
})

test('after session.update({ tools: null }), Claude is offered every tool again', async () => {
  const tested = await started()
  await sessions.current.update({ tools: ['Read'] })

  await sessions.current.update({ tools: null })

  expect((await offered(tested, 'Bash')).isOffered).toBe(true)
})

test("after a task's update({ agentTypes: [Explore] }), that agent's spawn of general-purpose is refused with a reason naming Explore", async () => {
  const tested = await started()
  const id = await tested.startTask({ title: 'Look around', agentType: 'general-purpose' })
  await (await sessions.current.task(id))?.owner.update({ agentTypes: ['Explore'] })

  const refused = await spawned(tested, 'general-purpose', id)
  const allowed = await spawned(tested, 'Explore', id)

  expect({ reason: refused.deny, allowed: allowed.deny }).toEqual({ reason: expect.stringContaining('Explore'), allowed: undefined })
})

test('after session.update({ skills: [commit] }), a Skill call of deploy is refused with a reason naming commit', async () => {
  const tested = await started()
  await sessions.current.update({ skills: ['commit'] })

  const refused = await skillCall(tested, 'deploy')
  const allowed = await skillCall(tested, 'commit')

  expect({ reason: refused.deny, allowed: allowed.deny }).toEqual({ reason: expect.stringContaining('commit'), allowed: undefined })
})

test('after session.update({ skills: [commit] }), the Skill listing Claude reads names commit and no other Skill', async () => {
  const tested = await started()
  await sessions.current.update({ skills: ['commit'] })
  const listing = ['The following skills are available for use with the Skill tool:', '', '- deploy: Ship it.', '  Run after the gate.', '- commit: Commit the staged work.', '- ship-local (ship): Open a pull request.'].join('\n')

  const answer = (await claudeCodeOf(tested).fire('prompt.attachment', { type: 'skill_listing', text: listing, origin: 'engine' } as never)) as { readonly text?: string }

  expect(answer.text).toBe(['The following skills are available for use with the Skill tool:', '', '- commit: Commit the staged work.'].join('\n'))
})

test('a beforeTaskStart answer with tools stores the list for the new task', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTaskStart({}, () => ({ owner: { tools: ['Read'] } }))
      },
    }),
  )
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const started = (await spawned(tested, 'general-purpose')) as { readonly agentId: string }

  expect([(await offered(tested, 'Read', started.agentId)).isOffered, (await offered(tested, 'Bash', started.agentId)).isOffered]).toEqual([true, false])
})

test('startTask({ tools: [Read] }) stores the list for the new task', async () => {
  const tested = await started()
  tested.fakes.agent.spawn = async () => ({ agentId: await tested.startTask({ title: 'Look around', agentType: 'general-purpose' }), model: 'test-model' })

  const task = await sessions.current.startTask({ prompt: 'Look', title: 'Look around', tools: ['Read'] })

  expect([(await offered(tested, 'Read', task.id)).isOffered, (await offered(tested, 'Bash', task.id)).isOffered]).toEqual([true, false])
})

test("sessions.get(id) answers the session's lists back", async () => {
  const tested = await started()
  await sessions.current.update({ tools: ['Read'], agentTypes: ['Explore'], skills: ['commit'] })

  const read = await sessions.get(SessionId.parse('test-session'))

  expect({ tools: read.tools, agentTypes: read.agentTypes, skills: read.skills, current: sessions.current.tools }).toEqual({ tools: ['Read'], agentTypes: ['Explore'], skills: ['commit'], current: ['Read'] })
  expect(tested).toBeDefined()
})
