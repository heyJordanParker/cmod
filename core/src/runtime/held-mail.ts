import type { ModSession } from '../harness.js'
import { isObject, mailIdsIn, mailTag } from '../records.js'
import { ifMissing } from '../utils/paths.js'
import { messageOf } from '../utils/text.js'

type Held = { readonly text: string; readonly after?: string; readonly pid?: number }

type Kept = { readonly held: Readonly<Record<string, Held>>; readonly taken: readonly number[] }

export type HeldAnswer = 'taken' | 'held' | 'not here'

const takenKept = 1000

const bodyOf = (labelled: string) => labelled.slice(labelled.indexOf('>') + 1).replace(new RegExp(`</${mailTag}>[^]*$`), '').trim()

export function heldMail(claude: ModSession, folder: string, processId: () => Promise<number | undefined>, tookInto: (session: string, ids: readonly number[]) => void) {
  let session = ''
  let loading: Promise<void> = Promise.resolve()
  const waiting = new Map<number, Held>()
  const expected = new Map<number, Held>()
  const stored = new Map<number, Held>()
  const storedTaken = new Set<number>()
  const taken = new Set<number>()
  let writing: Promise<unknown> = Promise.resolve()

  const save = () => {
    const at = `${folder}/${session}.json`
    const kept: Kept = { held: Object.fromEntries(stored), taken: [...storedTaken] }
    const next = writing.then(() => claude.fs.write(at, JSON.stringify(kept)))
    writing = next.catch((error: unknown) => claude.ui.warn('mail:held', `cmod: could not record which messages this session holds: ${messageOf(error)}`))
    return writing
  }

  const rows = async (range: { readonly after?: string; readonly last?: number }) => {
    try {
      const read = await claude.session.messages(range)
      return Array.isArray(read) ? read : undefined
    } catch (error) {
      claude.ui.warn('mail:held', `cmod: could not read the conversation to see which messages entered it: ${messageOf(error)}`)
      return undefined
    }
  }

  const load = async (id: string) => {
    const read: unknown = JSON.parse(await claude.fs.read(`${folder}/${id}.json`).catch(ifMissing('{}')))
    const pid = await processId()
    if (!isObject(read) || session !== id) return
    for (const [mail, held] of Object.entries(isObject(read['held']) ? (read['held'] as Kept['held']) : {})) {
      stored.set(Number(mail), held)
      if (pid !== undefined && held.pid === pid) waiting.set(Number(mail), held)
    }
    for (const mail of Array.isArray(read['taken']) ? (read['taken'] as number[]) : []) {
      storedTaken.add(mail)
      taken.add(mail)
    }
  }

  const isPlain = (mail: number, text: string) => !mailIdsIn(text).includes(mail)

  const isShown = async (mail: number, { text, after }: Held) => {
    const read = (after === undefined ? undefined : await rows({ after })) ?? (await rows({ last: 4096 })) ?? []
    if (isPlain(mail, text)) return read.some((row) => row.role === 'user' && row.text === text)
    const body = bodyOf(text)
    return read.some((row) => row.role === 'user' && mailIdsIn(row.text).includes(mail) && row.text.includes(body))
  }

  const forgetOldest = (ids: Set<number>) => {
    for (const oldest of ids) {
      if (ids.size <= takenKept) break
      ids.delete(oldest)
    }
  }

  const mark = async (ids: readonly number[]) => {
    let isRecorded = false
    for (const id of ids) {
      waiting.delete(id)
      expected.delete(id)
      taken.add(id)
      if (!stored.delete(id)) continue
      storedTaken.add(id)
      isRecorded = true
    }
    forgetOldest(taken)
    forgetOldest(storedTaken)
    if (isRecorded) await save()
    if (ids.length > 0) tookInto(session, ids)
  }

  const anchor = async () => (await rows({ last: 1 }))?.at(-1)?.uuid

  const keep = async (mail: number, text: string) => {
    if (!isPlain(mail, text)) return void waiting.set(mail, { text })
    const [after, pid] = await Promise.all([anchor(), processId()])
    const held: Held = { text, ...(after === undefined ? {} : { after }), ...(pid === undefined ? {} : { pid }) }
    waiting.set(mail, held)
    stored.set(mail, held)
    await save()
  }

  const drop = async (mail: number) => {
    waiting.delete(mail)
    if (stored.delete(mail)) await save()
  }

  return {
    start(id: string) {
      if (session === id) return loading
      session = id
      waiting.clear()
      expected.clear()
      stored.clear()
      storedTaken.clear()
      taken.clear()
      loading = load(id).catch((error: unknown) => claude.ui.warn('mail:held', `cmod: could not read which messages this session holds: ${messageOf(error)}`))
      return loading
    },
    isAccepted: (mail: number) => taken.has(mail) || waiting.has(mail),
    mark,
    async enter(mail: number, text: string, deliver: () => Promise<unknown>): Promise<void> {
      await loading
      if (taken.has(mail)) return tookInto(session, [mail])
      if (waiting.has(mail)) return
      const before = stored.get(mail) ?? (isPlain(mail, text) ? undefined : { text })
      if (before !== undefined && (await isShown(mail, before))) return mark([mail])
      await keep(mail, text)
      try {
        await deliver()
      } catch (error) {
        await drop(mail)
        throw error
      }
    },
    async arrive(text: string): Promise<boolean> {
      await loading
      const ids = mailIdsIn(text)
      if (ids.length > 0 && ids.every((id) => taken.has(id) || waiting.has(id))) return false
      for (const id of ids) await keep(id, text)
      return true
    },
    async check(): Promise<void> {
      if (waiting.size === 0 && expected.size === 0) return
      const shown: number[] = []
      for (const [mail, held] of [...waiting, ...expected]) if (await isShown(mail, held)) shown.push(mail)
      if (shown.length > 0) await mark(shown)
    },
    async answer(mails: readonly { readonly id: number; readonly text: string; readonly isStarting?: true }[]): Promise<Readonly<Record<number, HeldAnswer>>> {
      await loading
      const answers: Record<number, HeldAnswer> = {}
      for (const { id, text, isStarting } of mails) {
        if (taken.has(id)) answers[id] = 'taken'
        else if (await isShown(id, stored.get(id) ?? { text })) {
          await mark([id])
          answers[id] = 'taken'
        } else {
          if (isStarting === true) expected.set(id, { text })
          answers[id] = waiting.has(id) ? 'held' : 'not here'
        }
      }
      return answers
    },
  }
}
