import { expect, test } from 'bun:test'
import { providers } from '../node_modules/@cmodjs/core/mod.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { cmodPlugin } from '../src/mod.js'

const bound = { global: { installedPlugins: [], boundHotkeys: Object.keys(cmodPlugin.hotkeys ?? {}) } }

test('the cmod plugin opens an agent reference by focusing the session in cmod/Terminal, and lists only the agent kind', async () => {
  const shown: [string, string][] = []
  const terminal = { name: 'cmod/Terminal', mod: 'herdr', program: 'herdr', methods: { screen: () => '', press: () => undefined, show: (session: string, place: string) => void shown.push([session, place]) } } as const
  const tested = testMod(cmodPlugin, { state: bound, providers: [terminal] })
  await tested.start()
  await tested.settle()

  const opener = (await providers('cmod/Opener')).find((each) => each.mod === 'cmod')
  const kinds = await opener?.kinds()
  const opened = await opener?.open({ kind: 'agent', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689' })

  expect(kinds).toEqual(['agent'])
  expect(opened).toEqual({ isOpened: true })
  expect(shown).toEqual([['af4cf5be-c629-4eb3-87ce-995ba7497689', 'focus']])
})
