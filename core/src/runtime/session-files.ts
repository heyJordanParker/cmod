import type { ModSession } from '../harness.js'
import { sessionStatePath } from '../records.js'
import { ifMissing } from '../utils/paths.js'

export type SessionRecord = { readonly transcript?: string; readonly values: Readonly<Record<string, unknown>> }

const writing = new Map<string, Promise<unknown>>()

export function sessionFiles(claude: Pick<ModSession, 'fs'>, data: string) {
  const read = async (session: string): Promise<SessionRecord | undefined> => {
    const text = await claude.fs.read(sessionStatePath(data, session)).catch(ifMissing(undefined))
    if (text === undefined) return undefined
    return JSON.parse(text) as SessionRecord
  }
  const update = (session: string, change: (record: SessionRecord | undefined) => SessionRecord | undefined) => {
    const path = sessionStatePath(data, session)
    const turn = async () => {
      const before = await read(session)
      const after = change(before)
      if (after === undefined) return
      const copy = `${path}.${globalThis.crypto.randomUUID()}.tmp`
      await claude.fs.write(copy, JSON.stringify(after))
      await claude.fs.rename(copy, path)
    }
    const previous = writing.get(path) ?? Promise.resolve()
    const run = previous.then(turn, turn)
    writing.set(path, run)
    return run
  }
  return {
    read,
    update,
    get: async (session: string, key: string) => (await read(session))?.values[key],
    set: (session: string, key: string, value: unknown) => update(session, (record) => ({ ...record, values: { ...record?.values, [key]: value } })),
  }
}
