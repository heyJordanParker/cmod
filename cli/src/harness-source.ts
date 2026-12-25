import { isNotHeld } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { HeldSession } from '@cmodjs/core/src/session/session.js'
import { adapterUpdate } from './adapters.js'
import type { Harness } from './launch.js'
import { NotConnected, NotHeld, type AsyncSource } from './source.js'

// A session no adapter listed a moment ago is not listed again for as long, so a question about a session of another computer costs no walk of every conversation file.
const missedMs = 1000

async function olderAdapter(harness: Harness): Promise<Error> {
  const { harness: name } = await harness.capabilities()
  return new Error(`The ${name} adapter is older than this cmod reads, so the conversation index keeps its sessions as they are. ${adapterUpdate(name)}.`)
}

// The index reads each session from the adapter that lists it, as `docker ps` lists each runtime's containers.
export function harnessSource(harnesses: () => Promise<readonly Harness[]>, isComplete: () => Promise<boolean>): AsyncSource {
  const holding = new Map<string, Harness>()
  const missed = new Map<string, number>()
  const list = async (): Promise<HeldSession[]> => {
    const asked = await harnesses()
    if (asked.length === 0 || !(await isComplete())) throw new NotConnected('An adapter is not connected to cmod serve yet, so the conversation index keeps its sessions as they are.')
    const held = await Promise.all(
      asked.map(async (harness) => {
        try {
          return { harness, sessions: await harness.sessions() }
        } catch (error) {
          if (isNotHeld(error)) return { harness, sessions: [] }
          if (error instanceof RpcError && error.code === rpcCodes.notProvided) throw await olderAdapter(harness)
          throw error
        }
      }),
    )
    holding.clear()
    for (const { harness, sessions } of held) for (const { native } of sessions) holding.set(native, harness)
    return held.flatMap(({ sessions }) => sessions)
  }
  const holder = async (native: string): Promise<Harness> => {
    const found = holding.get(native)
    if (found !== undefined) return found
    if (Date.now() - (missed.get(native) ?? 0) < missedMs) throw new NotHeld(`No adapter holds session ${native}.`)
    await list()
    const listed = holding.get(native)
    if (listed === undefined) {
      missed.set(native, Date.now())
      throw new NotHeld(`No adapter holds session ${native}.`)
    }
    return listed
  }
  return {
    sessions: list,
    async changes(native, after) {
      const harness = await holder(native)
      try {
        const page = await harness.changes(native, { after })
        if (!Array.isArray(page.requests)) throw await olderAdapter(harness)
        return page
      } catch (error) {
        await list()
        if (!holding.has(native)) throw new NotHeld(`No adapter holds session ${native}.`)
        throw error
      }
    },
    messages: async (native, places) => (await holder(native)).messages(native, places) as Promise<(Awaited<ReturnType<Harness['messages']>>[number])[]>,
  }
}
