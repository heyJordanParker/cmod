import { expect, test } from 'bun:test'
import { DeviceId } from '@cmodjs/core/src/ids.js'
import type { ProviderIdentity } from '@cmodjs/core/src/runtime/interfaces.js'
import { boardModsOf, boardPeerOf } from '../src/board/peers.js'

const here = DeviceId.parse('11111111-1111-1111-1111-111111111111')
const there = { id: DeviceId.parse('22222222-2222-2222-2222-222222222222'), name: 'devbox' }

test("the Board calls only this device's mods that provide it, never another device's cmod serve or mods, because every device holds the whole Board", () => {
  const listed: ProviderIdentity[] = [
    { mod: 'cmod', device: there },
    { mod: 'cmod', program: 'cmod', device: there },
    { mod: 'anyhost', program: 'anyhost', device: there },
    { mod: 'inbox', program: 'inbox', device: { id: here, name: 'mac' } },
  ]

  const peers = boardModsOf(listed, here).map((provider) => boardPeerOf(provider, async () => undefined))

  expect(peers.map(({ key, name }) => [key, name])).toEqual([['inbox:', 'inbox']])
})
