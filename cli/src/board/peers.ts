import { cmodPluginName } from '@cmodjs/core/src/runtime/dependencies.js'
import type { ProviderIdentity } from '@cmodjs/core/src/runtime/interfaces.js'
import type { BoardPeer } from './route.js'

export const boardModsOf = (listed: readonly ProviderIdentity[], here: string): ProviderIdentity[] =>
  listed.filter((provider) => provider.mod !== cmodPluginName && (provider.device === undefined || provider.device.id === here))

export const boardPeerOf = (provider: ProviderIdentity, call: BoardPeer['call']): BoardPeer => ({ key: `${provider.mod}:`, name: provider.mod, call })
