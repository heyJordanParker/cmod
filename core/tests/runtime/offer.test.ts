import { expect, test } from 'bun:test'
import { defineMod, sessions, type Offer } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/claude-code/testing/claude-code.js'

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

const toolCall = (tested: Tested, tool: string) => claudeCodeOf(tested).fire('tool.call', { tool, tool_use_id: 'call-3', command: 'ls' } as never) as Promise<{ readonly deny?: string }>

const listed = async (tested: Tested, tool: string, agentId?: string) =>
  (await claudeCodeOf(tested).fire('tool.offer', { tool, for: 'list', ...(agentId === undefined ? {} : { agentId }) } as never)) as { readonly isOffered: boolean; readonly breakPromptCache?: boolean }

const called = async (tested: Tested, tool: string) => (await claudeCodeOf(tested).fire('tool.offer', { tool, for: 'call' } as never)) as { readonly isOffered?: boolean }

const completed = (tested: Tested, agentId?: string) => claudeCodeOf(tested).fire('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false, ...(agentId === undefined ? {} : { agentId }) } as never)

const invalidations = (tested: Tested) => tested.calls.filter(({ call }) => call === 'ui.invalidate').map(({ args }) => args)

test("a refused tool's call is refused with the mod's reason, and its offer for the call passes through", async () => {
  const tested = await startedWith(() => void sessions.current.agents.beforeOffer({ kind: 'tool', name: 'Bash' }, () => ({ refuse: 'Plan mode reads only.' })))

  const refused = await toolCall(tested, 'Bash')
  const allowed = await toolCall(tested, 'Read')
  const offer = await called(tested, 'Bash')

  expect({ refused: refused.deny, allowed: allowed.deny, offered: offer.isOffered }).toEqual({ refused: 'Plan mode reads only.', allowed: undefined, offered: true })
})

test('a refused tool stays out of the list Claude Code asks for', async () => {
  const tested = await startedWith(() => void sessions.current.agents.beforeOffer({ kind: 'tool', name: 'Bash' }, () => ({ refuse: 'Plan mode reads only.' })))
  const id = await tested.startSubagent({ title: 'Look around', agentType: 'Explore' })

  const answers = [(await listed(tested, 'Bash')).isOffered, (await listed(tested, 'Bash', id)).isOffered, (await listed(tested, 'Read')).isOffered, (await called(tested, 'Bash')).isOffered]

  expect(answers).toEqual([false, false, true, true])
})

test("invalidateOffers has Claude Code ask the main loop's and each running subagent's tool list again", async () => {
  const tested = await startedWith(() => undefined)
  const running = await tested.startSubagent({ title: 'Look around', agentType: 'Explore' })

  await sessions.current.invalidateOffers()

  expect(invalidations(tested).filter((args) => args[0] === 'tool.offer')).toEqual([['tool.offer'], ['tool.offer', { agentId: running }]])
})

test("after invalidateOffers with breakPromptCache, each list answer of those loops carries breakPromptCache until the loop's turn completes", async () => {
  const tested = await startedWith(() => void sessions.current.agents.beforeOffer({ kind: 'tool', name: 'Bash' }, () => ({ refuse: 'Plan mode reads only.' })))
  const id = await tested.startSubagent({ title: 'Look around', agentType: 'Explore' })
  const marks = async () => [(await listed(tested, 'Bash')).breakPromptCache, (await listed(tested, 'Read')).breakPromptCache, (await listed(tested, 'Read', id)).breakPromptCache]

  const before = await marks()
  await sessions.current.invalidateOffers({ breakPromptCache: true })
  const marked = await marks()
  await completed(tested, id)
  const afterSubagent = await marks()
  await completed(tested)
  const afterMain = await marks()

  expect({ before, marked, afterSubagent, afterMain }).toEqual({ before: [undefined, undefined, undefined], marked: [true, true, true], afterSubagent: [true, true, undefined], afterMain: [undefined, undefined, undefined] })
})
