import type { InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { cmodArgv } from './process.js'
import { reachServe, waitForServe, withScript } from './script.js'

export type HarnessClient = InterfaceProvider<'cmod/Harness'>

const serveStartMs = 15_000
const adapterStartMs = 15_000

// A command that finds no cmod serve starts one that outlives it, as docker starts dockerd, and returns once serve listens.
async function startedServe(name: string): Promise<boolean> {
  if ((await waitForServe(100, () => undefined, 0)) === undefined) return false
  Bun.spawn([...cmodArgv(), 'serve'], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', detached: true }).unref()
  await waitForServe(100, () => undefined, serveStartMs)
  await reachServe(name)
  return true
}

// A command asks cmod serve, which holds each adapter, as docker asks dockerd and dockerd asks its runtime. With
// several adapters, `harness` names the one to ask, by the harness it answers for.
export async function withHarness<Answer>(name: string, use: (harness: HarnessClient) => Promise<Answer>, harness?: string): Promise<Answer> {
  const isStarted = await startedServe(name)
  const until = performance.now() + adapterStartMs
  return withScript(name, process.cwd(), async (script) => {
    for (;;) {
      const adapters = await script.providers('cmod/Harness')
      const named = await Promise.all(adapters.map(async (adapter) => ({ adapter, harness: (await adapter.capabilities()).harness })))
      const found = harness === undefined ? named[0] : named.find((each) => each.harness === harness)
      if (found !== undefined) return use(found.adapter)
      if (!isStarted || performance.now() >= until) {
        throw new Error(named.length === 0 ? `No harness is set up here. Install its cmod adapter with the harness's own plugin command.` : `No adapter on this computer runs the harness ${harness}. It runs ${named.map((each) => each.harness).join(', ')}.`)
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  })
}
