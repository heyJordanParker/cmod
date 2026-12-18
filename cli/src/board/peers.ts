import { cmodPluginName } from '@cmodjs/core/src/runtime/dependencies.js'
import type { ProviderIdentity } from '@cmodjs/core/src/runtime/interfaces.js'
import { deviceKeyOf } from './ids.js'
import type { BoardPeer } from './route.js'

const isServe = (provider: ProviderIdentity) => provider.mod === cmodPluginName

export const otherBoardsOf = (listed: readonly ProviderIdentity[], here: string): ProviderIdentity[] =>
  listed.filter((provider) => (isServe(provider) ? provider.device !== undefined && provider.device.id !== here : provider.device === undefined || provider.device.id === here))

export function boardPeerOf(provider: ProviderIdentity, call: BoardPeer['call']): BoardPeer {
  const serve = isServe(provider) ? provider.device : undefined
  return { key: serve === undefined ? `${provider.mod}:` : deviceKeyOf(serve.id), name: serve === undefined ? provider.mod : serve.name, isDevice: serve !== undefined, call }
}
