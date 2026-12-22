import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ifMissing } from '../files.js'
import type { Revision } from '@cmodjs/core/src/store.js'
import { deviceKeyOf } from './ids.js'

export type BoardRepository = {
  readonly write: (name: string, path: string) => Promise<void>
  readonly read: (name: string, path: string) => Promise<void>
  readonly list: (prefix: string) => Promise<readonly string[]>
  readonly delete: (names: readonly string[]) => Promise<void>
}

export type PictureAttachment = { readonly id: string; readonly name?: string; readonly type: string; readonly size?: number }

export type PictureDocument = { readonly attachment: PictureAttachment; readonly data?: string; readonly at?: string }

export type PicturesOptions = {
  readonly store: string
  readonly device: string
  readonly now: () => number
  readonly after: (ms: number, run: () => unknown) => void
  readonly report: (error: unknown) => void
  readonly repository?: BoardRepository
  readonly fetchFull?: (device: string, id: string) => Promise<Buffer | undefined>
  readonly documentOf: (id: string) => PictureDocument | undefined
  readonly legacy: (since: number, limit: number) => { readonly sequence: number; readonly id: string; readonly revision: Revision; readonly document: PictureDocument }[]
  readonly drop: (id: string, revision: Revision, attachment: PictureAttachment) => void
  readonly compact?: () => void
  readonly postedAt: (id: string) => number | undefined
  readonly cursor: { get: () => number; set: (sequence: number) => void }
}

const fullPixels = 2576
const smallPixels = 1000
const fullQuality = 80
const smallQuality = 60
const waitForPeerMs = 1000
const dayMs = 86_400_000
const keptMs = 30 * dayMs
const batch = 10
const startDelayMs = 10_000

const isPictureType = (type: string) => type.startsWith('image/') && type !== 'image/svg+xml'

export async function madeOf(bytes: Uint8Array): Promise<{ readonly full: Uint8Array; readonly small: Uint8Array } | undefined> {
  const shrunk = (pixels: number, quality: number) => new Bun.Image(bytes).resize(pixels, pixels, { fit: 'inside', withoutEnlargement: true }).webp({ quality }).bytes()
  try {
    return { full: await shrunk(fullPixels, fullQuality), small: await shrunk(smallPixels, smallQuality) }
  } catch (error) {
    if (['ERR_IMAGE_UNKNOWN_FORMAT', 'ERR_IMAGE_DECODE_FAILED'].includes(String((error as { readonly code?: unknown }).code))) return undefined
    throw error
  }
}

export function createPictures(options: PicturesOptions) {
  const { store, now, after, report, repository } = options
  const folder = join(store, 'attachments')
  const fullPath = (id: string) => join(folder, id)
  const smallPath = (id: string) => join(folder, `${id}.small`)
  const nameInRepository = (id: string) => `board/${id}`
  const own = (id: string) => id.startsWith(`${deviceKeyOf(options.device)}-`)

  const send = async (id: string) => {
    if (repository === undefined) return
    try {
      await repository.write(nameInRepository(id), smallPath(id))
      await rm(smallPath(id), { force: true })
    } catch (error) {
      report(new Error(`the small copy of picture ${id} waits for R2`, { cause: error }))
    }
  }

  const sendWaiting = async () => {
    for (const name of (await readdir(folder).catch(ifMissing([] as string[]))).filter((each) => each.endsWith('.small'))) await send(name.slice(0, -'.small'.length))
  }

  const sweep = async () => {
    for (const name of await readdir(folder).catch(ifMissing([] as string[]))) {
      if (name.includes('.')) continue
      const posted = options.documentOf(name)?.at === undefined ? options.postedAt(name) : Date.parse(options.documentOf(name)?.at as string)
      if (posted === undefined || now() - posted > keptMs) await rm(fullPath(name), { force: true })
    }
  }

  const isPictureFile = async (bytes: Uint8Array) => {
    try {
      await new Bun.Image(new Uint8Array(bytes)).metadata()
      return true
    } catch (error) {
      if (['ERR_IMAGE_UNKNOWN_FORMAT', 'ERR_IMAGE_DECODE_FAILED'].includes(String((error as { readonly code?: unknown }).code))) return false
      throw error
    }
  }

  const readSmall = async (id: string): Promise<Buffer | undefined> => {
    if (repository === undefined || !(await repository.list(nameInRepository(id))).includes(nameInRepository(id))) return undefined
    const into = join(folder, `${id}.opened`)
    await mkdir(folder, { recursive: true })
    try {
      await repository.read(nameInRepository(id), into)
      return await readFile(into)
    } finally {
      await rm(into, { force: true })
    }
  }

  const isFresh = (id: string) => {
    const posted = options.postedAt(id)
    return posted !== undefined && now() - posted <= keptMs
  }

  const checked = async (id: string): Promise<number | undefined> => {
    const small = await readSmall(id)
    if (small === undefined || !(await isPictureFile(small))) return undefined
    if (!own(id) || !isFresh(id)) return small.length
    const full = await readFile(fullPath(id)).catch(ifMissing(undefined))
    return full !== undefined && (await isPictureFile(full)) ? full.length : undefined
  }

  const release = async (id: string, document: PictureDocument & { readonly data: string }, revision: Revision): Promise<void> => {
    if (!own(id) || (await checked(id)) === undefined) await mirror(id, Buffer.from(document.data, 'base64'))
    if (!own(id)) return
    const size = await checked(id)
    if (size === undefined) {
      report(new Error(`the old document of picture ${id} keeps its bytes, because its small copy does not read back from R2${isFresh(id) ? ' or its full version is not in attachments/' : ''}`))
      return
    }
    options.drop(id, revision, { ...document.attachment, type: 'image/webp', size })
  }

  const migrate = async () => {
    let since = options.cursor.get()
    const failed = { isStuck: false }
    for (;;) {
      const found = options.legacy(since, batch)
      if (found.length === 0) return
      for (const { sequence, id, revision, document } of found) {
        if (document.data !== undefined && isPictureType(document.attachment.type)) {
          await release(id, { ...document, data: document.data }, revision).catch((error: unknown) => {
            failed.isStuck = true
            report(new Error(`the old document of picture ${id} keeps its bytes`, { cause: error }))
          })
        }
        since = sequence
        if (!failed.isStuck) options.cursor.set(sequence)
      }
    }
  }

  const mirror = async (id: string, bytes: Uint8Array) => {
    const made = await madeOf(bytes)
    if (made === undefined) return
    if (own(id) && isFresh(id)) await keepFull(id, made.full)
    if (repository !== undefined && !(await repository.list(nameInRepository(id))).includes(nameInRepository(id))) {
      await keepSmall(id, made.small)
      await send(id)
    }
  }

  const keepFull = async (id: string, bytes: Uint8Array) => {
    await mkdir(folder, { recursive: true })
    await writeFile(fullPath(id), bytes)
  }

  const keepSmall = async (id: string, bytes: Uint8Array) => {
    await mkdir(folder, { recursive: true })
    await writeFile(smallPath(id), bytes)
  }

  const upkeep = async () => {
    for (const step of [sweep, sendWaiting, migrate]) await step().catch((error: unknown) => report(new Error('the daily upkeep of the Board pictures failed', { cause: error })))
    options.compact?.()
  }

  const everyDay = () => {
    after(dayMs, async () => {
      await upkeep()
      everyDay()
    })
  }

  const fromPeer = async (id: string): Promise<Buffer | undefined> => {
    if (own(id) || options.fetchFull === undefined) return undefined
    const answered = options.fetchFull(id.slice(0, id.indexOf('-')), id).catch((error: unknown) => (options.report(new Error(`picture ${id} was not fetched from its computer`, { cause: error })), undefined))
    const silent = new Promise<undefined>((resolve) => after(waitForPeerMs, () => resolve(undefined)))
    return Promise.race([answered, silent])
  }

  const fromRepository = async (id: string): Promise<Buffer | undefined> => {
    const waiting = await readFile(smallPath(id)).catch(ifMissing(undefined))
    if (waiting !== undefined || repository === undefined) return waiting
    try {
      return await readSmall(id)
    } catch (error) {
      report(new Error(`R2 gave no small copy of picture ${id}`, { cause: error }))
      return undefined
    }
  }

  return {
    isPicture: isPictureType,
    async keep(id: string, made: { readonly full: Uint8Array; readonly small: Uint8Array }): Promise<void> {
      await keepFull(id, made.full)
      await keepSmall(id, made.small)
      void send(id)
    },
    async open(id: string): Promise<Buffer | undefined> {
      return (await readFile(fullPath(id)).catch(ifMissing(undefined))) ?? (await fromPeer(id)) ?? (await fromRepository(id))
    },
    start(): void {
      after(startDelayMs, async () => {
        await upkeep()
        everyDay()
      })
    },
  }
}
