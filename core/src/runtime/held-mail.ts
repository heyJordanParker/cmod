import type { ModSession } from '../harness.js'
import { isObject, mailIdsIn, mailLineOf, mailTag } from '../records.js'
import { isNoteRow, rowOfLine, saidIn, textOf, type Row } from '../session/context/turn/message/message.js'
import { Note } from '../session/context/turn/message/note.js'
import { ifMissing } from '../utils/paths.js'
import { leadingJson, messageOf, parsedJson } from '../utils/text.js'

export type Sent = { readonly sentAt?: string; readonly type?: string }

type Held = Sent & { readonly text: string; readonly after?: string; readonly pid?: number; readonly isNoted?: true }

type Kept = { readonly held: Readonly<Record<string, Held>>; readonly taken: readonly number[] }

export type HeldAnswer = 'taken' | 'held' | 'not here'

const takenKept = 1000

const chunkBytes = 262_144

const unsentBytes = 4_194_304

const fileTries = 100

const fileRetryMs = 50

const stampSkewMs = 60_000

const parsed = (line: string): Row | undefined => {
  const row = parsedJson(line)
  return isObject(row) ? rowOfLine(row) : undefined
}

const bodyOf = (labelled: string) => labelled.slice(labelled.indexOf('>') + 1).replace(new RegExp(`</${mailTag}>[^]*$`), '').trim()

export function saysMail(said: readonly string[], mail: number, text: string): boolean {
  if (!mailIdsIn(text).includes(mail)) return said.some((each) => each === text || (mailIdsIn(each).includes(mail) && each.includes(text)))
  const line = mailLineOf(text)
  const body = bodyOf(text)
  return said.some((each) => (line !== undefined && each.split('\n').includes(line)) || (mailIdsIn(each).includes(mail) && each.includes(body)))
}

export function heldMail(claude: ModSession, folder: string, processId: () => Promise<number | undefined>, tookInto: (session: string, ids: readonly number[]) => void) {
  let session = ''
  let loading: Promise<void> = Promise.resolve()
  const waiting = new Map<number, Held>()
  const expected = new Map<number, Held>()
  const stored = new Map<number, Held>()
  const storedTaken = new Set<number>()
  const taken = new Set<number>()
  const seen = new Set<number>()
  let writing: Promise<unknown> = Promise.resolve()

  const save = () => {
    const at = `${folder}/${session}.json`
    const kept: Kept = { held: Object.fromEntries(stored), taken: [...storedTaken] }
    const next = writing.then(() => claude.fs.write(at, JSON.stringify(kept)))
    writing = next.catch((error: unknown) => claude.ui.warn('mail:held', `cmod: could not record which messages this session holds: ${messageOf(error)}`))
    return writing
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

  const fileTail = async (path: string, since: number | undefined, most: number, found: Row[]): Promise<boolean> => {
    const decoder = new TextDecoder()
    let end = (await claude.fs.stat(path).catch(ifMissing(undefined)))?.size ?? 0
    const floor = since === undefined ? Math.max(0, end - unsentBytes) : 0
    let carry = new Uint8Array()
    while (end > floor) {
      const start = Math.max(floor, end - chunkBytes)
      const chunk = Uint8Array.from(atob((await claude.fs.read(path, { as: 'bytes', offset: start, length: end - start })).base64), (char) => char.charCodeAt(0))
      const bytes = new Uint8Array(chunk.length + carry.length)
      bytes.set(chunk)
      bytes.set(carry, chunk.length)
      end = start
      const first = start === 0 ? 0 : bytes.indexOf(10) + 1
      if (start > 0 && first === 0) {
        carry = bytes
        continue
      }
      carry = bytes.slice(0, first)
      for (const line of decoder.decode(bytes.subarray(first)).split('\n').reverse()) {
        const row = parsed(line)
        if (row === undefined) continue
        if (since !== undefined && (row.type === 'user' || row.type === 'assistant') && Date.parse(row.at) < since) return true
        if (found.push(row) === most) return true
      }
    }
    return false
  }

  const movedFiles = async (transcript: string): Promise<readonly string[]> => {
    const folder = transcript.replace(/\.jsonl$/, '')
    const kept = leadingJson(await claude.fs.read(`${folder}/summarized.json`).catch(ifMissing('')))
    if (!isObject(kept)) return []
    const segments: readonly unknown[] = Array.isArray(kept['segments']) ? kept['segments'] : [{ file: 'summarized.jsonl' }]
    return segments.flatMap((segment) => (isObject(segment) && typeof segment['file'] === 'string' ? [`${folder}/${segment['file']}`] : [])).reverse()
  }

  const fileRows = async (since: number | undefined, most: number): Promise<readonly Row[]> => {
    const found: Row[] = []
    const transcript = (await claude.session.info()).transcriptPath
    if ((await fileTail(transcript, since, most, found)) || since === undefined) return found
    for (const moved of await movedFiles(transcript)) if (await fileTail(moved, since, most, found)) break
    return found
  }

  const readRows = async (held: readonly Sent[], most = Number.POSITIVE_INFINITY) => {
    const times = held.map(({ sentAt }) => (sentAt === undefined ? undefined : Date.parse(sentAt)))
    const since = times.every((time) => time !== undefined) ? Math.min(...times) - stampSkewMs : undefined
    try {
      return await fileRows(since, most)
    } catch (error) {
      claude.ui.warn('mail:held', `cmod: could not read the conversation to see which messages entered it: ${messageOf(error)}`)
      return []
    }
  }

  const holds = (row: Row, mail: number, { text, type }: Held) => (type === Note && isNoteRow(row) ? textOf(row.content).includes(text) : saysMail(saidIn(row), mail, text))

  const isAnsweredNote = (rows: readonly Row[], at: number, mail: number, { text }: Held) => {
    const row = rows[at] as Row
    return isNoteRow(row) && saysMail([textOf(row.content)], mail, text) && rows.slice(0, at).some((later) => later.type === 'assistant')
  }

  const isIn = (read: readonly Row[], mail: number, held: Held) => {
    const anchored = held.after === undefined ? -1 : read.findIndex((row) => row.id === held.after)
    const rows = anchored < 0 ? read : read.slice(0, anchored)
    return rows.some((row, at) => holds(row, mail, held) || isAnsweredNote(rows, at, mail, held))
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

  const anchor = async () => (await readRows([{}], 1))[0]?.id

  const keep = async (mail: number, text: string, sent: Sent) => {
    if (!isPlain(mail, text)) return void waiting.set(mail, { ...sent, text })
    const [after, pid] = await Promise.all([anchor(), processId()])
    const held: Held = { ...sent, text, ...(after === undefined ? {} : { after }), ...(pid === undefined ? {} : { pid }) }
    waiting.set(mail, held)
    stored.set(mail, held)
    await save()
  }

  const drop = async (mail: number) => {
    waiting.delete(mail)
    if (stored.delete(mail)) await save()
  }

  const written = async (ids: readonly number[], uuid: string, tries = 0): Promise<void> => {
    const held = ids.flatMap((id) => waiting.get(id) ?? expected.get(id) ?? [])
    if (held.length === 0) return
    if ((await readRows(held)).some((row) => row.id === uuid)) return mark(ids)
    if (tries < fileTries) claude.clock.after(fileRetryMs, () => void written(ids, uuid, tries + 1).catch((error: unknown) => claude.ui.warn('mail:held', `cmod: could not see whether a message entered the conversation: ${messageOf(error)}`)))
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
      seen.clear()
      loading = load(id).catch((error: unknown) => claude.ui.warn('mail:held', `cmod: could not read which messages this session holds: ${messageOf(error)}`))
      return loading
    },
    answeredAgain(mail: number): boolean {
      if (taken.has(mail)) tookInto(session, [mail])
      return taken.has(mail) || waiting.has(mail)
    },
    isSeen: (mail: number) => taken.has(mail) || seen.has(mail),
    mark,
    written,
    note(text: string): void {
      for (const [mail, held] of waiting) if (held.text === text) waiting.set(mail, { ...held, isNoted: true })
    },
    async appended(row: Row): Promise<void> {
      const ids = [...waiting, ...expected].filter(([mail, held]) => holds(row, mail, held)).map(([mail]) => mail)
      for (const id of ids) seen.add(id)
      forgetOldest(seen)
      if (ids.length > 0) await written(ids, row.id)
    },
    async enter(mail: number, text: string, deliver: () => Promise<unknown>, sent: Sent = {}): Promise<void> {
      await loading
      if (taken.has(mail)) return tookInto(session, [mail])
      if (waiting.has(mail)) return
      const before = stored.get(mail) ?? (isPlain(mail, text) ? undefined : { ...sent, text })
      if (before !== undefined && isIn(await readRows([before]), mail, before)) return mark([mail])
      await keep(mail, text, sent)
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
      const sentAt = new Date(await claude.clock.now()).toISOString()
      for (const id of ids) await keep(id, text, { sentAt })
      return true
    },
    async check(): Promise<void> {
      const open = [...waiting, ...expected]
      if (open.length === 0) return
      const read = await readRows(open.map(([, held]) => held))
      const shown = open.filter(([mail, held]) => held.isNoted === true || isIn(read, mail, held)).map(([mail]) => mail)
      if (shown.length > 0) await mark(shown)
    },
    async answer(mails: readonly (Sent & { readonly id: number; readonly text: string; readonly isStarting?: true })[]): Promise<Readonly<Record<number, HeldAnswer>>> {
      await loading
      const answers: Record<number, HeldAnswer> = {}
      const asked = mails.map(({ id, isStarting, ...sent }) => ({ id, isStarting, held: stored.get(id) ?? sent }))
      const open = asked.filter(({ id }) => !taken.has(id))
      const read = open.length === 0 ? [] : await readRows(open.map(({ held }) => held))
      for (const { id, isStarting, held } of asked) {
        if (taken.has(id)) answers[id] = 'taken'
        else if (isIn(read, id, held)) {
          await mark([id])
          answers[id] = 'taken'
        } else {
          if (isStarting === true) expected.set(id, held)
          answers[id] = waiting.has(id) ? 'held' : 'not here'
        }
      }
      return answers
    },
  }
}
