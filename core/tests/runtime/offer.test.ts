import { expect, test } from 'bun:test'
import { defineMod, sessions, type Offer } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/testing/claude-code.js'

const startedWith = async (setup: () => void) => {
  const tested = testMod(defineMod({ name: 'demo', setup }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  return tested
}

type Tested = Awaited<ReturnType<typeof startedWith>>

const offered = async (tested: Tested, tool: string, agentId?: string) =>
  (await claudeCodeOf(tested).fire('tool.offer', { tool, ...(agentId === undefined ? {} : { agentId }) } as never)) as { readonly isOffered: boolean }

const spawned = (tested: Tested, subagentType: string, parentAgentId?: string) =>
  claudeCodeOf(tested).fire('agent.spawn', { subagentType, prompt: 'Look', description: 'Look', tool_use_id: 'call-1', parentModel: 'test-model', ...(parentAgentId === undefined ? {} : { parentAgentId }) } as never) as unknown as Promise<{ readonly deny?: string; readonly agentId?: string }>

const skillCall = (tested: Tested, skill: string) => claudeCodeOf(tested).fire('tool.call', { tool: 'Skill', tool_use_id: 'call-2', skill } as never) as Promise<{ readonly deny?: string }>

test('a beforeOffer listener that refuses Bash keeps Bash from Claude and offers Read', async () => {
  const tested = await startedWith(() => void sessions.current.beforeOffer({ kind: 'tool', name: 'Bash' }, () => ({ refuse: 'Plan mode reads only.' })))

  expect([(await offered(tested, 'Read')).isOffered, (await offered(tested, 'Bash')).isOffered]).toEqual([true, false])
})

test("a subagent's owner hears the offers of that subagent's tools, named with its task and agent type", async () => {
  const heard: Offer[] = []
  const tested = await startedWith(() => undefined)
  const id = await tested.startSubagent({ title: 'Look around', agentType: 'Explore' })
  ;(await sessions.current.subagent(id))?.owner.beforeOffer((offer) => void heard.push(offer))

  await offered(tested, 'Read', id)

  expect(heard).toEqual([{ session: sessions.current.id, task: id, agentType: 'Explore', kind: 'tool', name: 'Read' }])
})

test("a subagent's spawn of an agent type its owner refuses is refused with the owner's reason", async () => {
  const tested = await startedWith(() => undefined)
  const id = await tested.startSubagent({ title: 'Look around', agentType: 'general-purpose' })
  ;(await sessions.current.subagent(id))?.owner.beforeOffer({ kind: 'agentType', name: 'general-purpose' }, () => ({ refuse: 'This task reads only, so it starts Explore agents.' }))

  const refused = await spawned(tested, 'general-purpose', id)
  const allowed = await spawned(tested, 'Explore', id)

  expect({ refused: refused.deny, allowed: allowed.deny }).toEqual({ refused: 'This task reads only, so it starts Explore agents.', allowed: undefined })
})

test("a Skill call of a Skill beforeOffer refuses is refused with the listener's reason", async () => {
  const tested = await startedWith(() => void sessions.current.beforeOffer({ kind: 'skill', name: 'deploy' }, () => ({ refuse: 'Deploys wait for the release window.' })))

  const refused = await skillCall(tested, 'deploy')
  const allowed = await skillCall(tested, 'commit')

  expect({ refused: refused.deny, allowed: allowed.deny }).toEqual({ refused: 'Deploys wait for the release window.', allowed: undefined })
})

test('the Skill listing Claude reads leaves out each Skill beforeOffer refuses', async () => {
  const tested = await startedWith(() => void sessions.current.beforeOffer({ kind: 'skill', name: /^(deploy|ship-local)$/ }, () => ({ refuse: 'Not in this mode.' })))
  const listing = ['The following skills are available for use with the Skill tool:', '', '- deploy: Ship it.', '  Run after the gate.', '- commit: Commit the staged work.', '- ship-local (ship): Open a pull request.'].join('\n')

  const answer = (await claudeCodeOf(tested).fire('prompt.attachment', { type: 'skill_listing', text: listing, origin: 'engine' } as never)) as { readonly text?: string }

  expect(answer.text).toBe(['The following skills are available for use with the Skill tool:', '', '- commit: Commit the staged work.'].join('\n'))
})
