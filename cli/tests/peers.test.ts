import { expect, test } from 'bun:test'
import { DeviceId } from '@cmodjs/core/src/ids.js'
import type { ProviderIdentity } from '@cmodjs/core/src/runtime/interfaces.js'
import { boardPeerOf, otherBoardsOf } from '../src/board/peers.js'

const here = DeviceId.parse('11111111-1111-1111-1111-111111111111')
const there = { id: DeviceId.parse('22222222-2222-2222-2222-222222222222'), name: 'devbox' }

test("another device's cmod serve that lists no program is a device peer, never a mod peer a read calls by name", () => {
  const listed: ProviderIdentity[] = [{ mod: 'cmod', device: there }, { mod: 'cmod', program: 'cmod', device: there }, { mod: 'inbox', program: 'inbox', device: { id: here, name: 'mac' } }]
  const peers = otherBoardsOf(listed, here).map((provider) => boardPeerOf(provider, async () => undefined))
  expect(peers.map(({ name, isDevice }) => [name, isDevice])).toEqual([['devbox', true], ['devbox', true], ['inbox', false]])
})

test.failing("another device's mod that provides the Board is no peer a read calls, because that device's cmod serve answers for its Board", () => {
  const listed: ProviderIdentity[] = [
    { mod: 'anyhost', program: 'anyhost', device: there },
    { mod: 'cmod', program: 'cmod', device: there },
    { mod: 'anyhost', program: 'anyhost', device: { id: here, name: 'mac' } },
  ]
  const peers = otherBoardsOf(listed, here).map((provider) => boardPeerOf(provider, async () => undefined))
  expect(peers.map(({ name, isDevice }) => [name, isDevice])).toEqual([['devbox', true], ['anyhost', false]])
})
