import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { cmod, deleteTemporaryHomes, spawningTestLimitMs, temporaryHome } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

test('cmod preferences lists what cmod does for every mod, set turns one on or off, and a name or a value it does not know is refused', async () => {
  const home = await temporaryHome()

  expect((await cmod(home, 'preferences')).stdout).toBe(`showsInstalledModErrors  off  Show errors from installed mods
servesTailnet            on   Open web apps from your other devices, through Tailscale
servesApi                off  Let agents on your tailnet reach your sessions, with the token cmod serve status prints
roundsBarEnds            off  Round the ends of bars in every terminal, for a font with Nerd Font symbols.
`)

  expect((await cmod(home, 'preferences', 'set', 'servesTailnet', 'false')).exitCode).toBe(0)
  const unknown = await cmod(home, 'preferences', 'set', 'servesTelnet', 'true')
  const unclear = await cmod(home, 'preferences', 'set', 'servesApi', 'on')

  expect(JSON.parse((await cmod(home, 'preferences', '--json')).stdout)).toEqual([
    { name: 'showsInstalledModErrors', title: 'Show errors from installed mods', value: false },
    { name: 'servesTailnet', title: 'Open web apps from your other devices, through Tailscale', value: false },
    { name: 'servesApi', title: 'Let agents on your tailnet reach your sessions, with the token cmod serve status prints', value: false },
    { name: 'roundsBarEnds', title: 'Round the ends of bars in every terminal, for a font with Nerd Font symbols.', value: false },
  ])
  expect([unknown.exitCode, unknown.stderr]).toEqual([1, expect.stringContaining('No preference is named servesTelnet. The preferences are showsInstalledModErrors, servesTailnet, servesApi, roundsBarEnds.')])
  expect([unclear.exitCode, unclear.stderr]).toEqual([1, expect.stringContaining('cmod preferences set takes true or false, not on.')])
})
