import type { InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { withScript } from './script.js'

export type HarnessClient = InterfaceProvider<'cmod/Harness'>

// A command asks cmod serve, which holds each adapter, as docker asks dockerd and dockerd asks its runtime. With
// several adapters, `harness` names the one to ask, by the harness it answers for.
export async function withHarness<Answer>(name: string, use: (harness: HarnessClient) => Promise<Answer>, harness?: string): Promise<Answer> {
  return withScript(name, process.cwd(), async (script) => {
    const adapters = await script.providers('cmod/Harness')
    const named = await Promise.all(adapters.map(async (adapter) => ({ adapter, harness: (await adapter.capabilities()).harness })))
    const found = harness === undefined ? named[0] : named.find((each) => each.harness === harness)
    if (found === undefined) {
      throw new Error(named.length === 0 ? `No harness is set up here. Install its cmod adapter with the harness's own plugin command.` : `No adapter on this computer runs the harness ${harness}. It runs ${named.map((each) => each.harness).join(', ')}.`)
    }
    return use(found.adapter)
  })
}
