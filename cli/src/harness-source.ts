import { isNotHeld } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { HeldSession } from '@cmodjs/core/src/session/session.js'
import { adapterUpdate } from './adapters.js'
import type { Harness } from './launch.js'
import { NotConnected, NotHeld, readingAhead, type HeldSource } from './source.js'

async function olderAdapter(harness: Harness): Promise<Error> {
  const { harness: name } = await harness.capabilities()
  return new Error(`The ${name} adapter is older than this cmod reads, so the conversation index keeps its sessions as they are. ${adapterUpdate(name)}.`)
}

async function answerOf<Answer>(harness: Harness, ask: () => Promise<Answer>, ifNotHeld: Answer): Promise<Answer> {
  try {
    return await ask()
  } catch (error) {
    if (isNotHeld(error)) return ifNotHeld
    if (error instanceof RpcError && error.code === rpcCodes.notProvided) throw await olderAdapter(harness)
    throw error
  }
}

const isAnswered = (error: unknown): boolean => error instanceof RpcError && error.code !== rpcCodes.closed && error.code !== rpcCodes.cancelled

const holds = (harness: Harness, native: string): Promise<boolean> =>
  answerOf(
    harness,
    () =>
      harness.messages(native, []).then(
        () => true,
        async (error: unknown) => {
          if (isNotHeld(error) || !isAnswered(error) || (await harness.state(native)) !== null) throw error
          return false
        },
      ),
    false,
  )

// The index reads each session from the adapter that lists it, as `docker ps` lists each runtime's containers.
export function harnessSource(harnesses: () => Promise<readonly Harness[]>, isComplete: () => Promise<boolean>): HeldSource {
  const holding = new Map<string, Harness>()
  const connected = async (): Promise<readonly Harness[]> => {
    const asked = await harnesses()
    if (asked.length === 0 || !(await isComplete())) throw new NotConnected('An adapter is not connected to cmod serve yet, so the conversation index keeps its sessions as they are.')
    return asked
  }
  const list = async (): Promise<HeldSession[]> => {
    const held = await Promise.all((await connected()).map(async (harness) => ({ harness, sessions: await answerOf(harness, () => harness.sessions(), []) })))
    holding.clear()
    for (const { harness, sessions } of held) for (const { native } of sessions) holding.set(native, harness)
    return held.flatMap(({ sessions }) => sessions)
  }
  const holderOf = async (native: string): Promise<Harness | undefined> => {
    const known = holding.get(native)
    if (known !== undefined) return known
    const asked = await connected()
    const answers = await Promise.all(asked.map((harness) => holds(harness, native)))
    const found = asked[answers.indexOf(true)]
    if (found !== undefined) holding.set(native, found)
    return found
  }
  const holder = async (native: string): Promise<Harness> => {
    const found = await holderOf(native)
    if (found === undefined) throw new NotHeld(`No adapter holds session ${native}.`)
    return found
  }
  return readingAhead({
    sessions: list,
    holds: async (native) => (await holderOf(native)) !== undefined,
    async changes(native, after) {
      const harness = await holder(native)
      const page = await harness.changes(native, { after }).catch(async (error: unknown) => {
        if (!isAnswered(error)) throw error
        const [held] = await Promise.allSettled([holds(harness, native)])
        if (held.status === 'rejected' || held.value) throw error
        holding.delete(native)
        throw new NotHeld(`No adapter holds session ${native}.`)
      })
      if (!Array.isArray(page.requests)) throw await olderAdapter(harness)
      return page
    },
    messages: async (native, places) => (await holder(native)).messages(native, places) as Promise<(Awaited<ReturnType<Harness['messages']>>[number])[]>,
  })
}
