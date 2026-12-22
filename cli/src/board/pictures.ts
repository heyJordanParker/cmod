import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ifMissing } from '../files.js'
import { deviceKeyOf } from './ids.js'

export type BoardRepository = {
  readonly write: (name: string, path: string) => Promise<void>
  readonly read: (name: string, path: string) => Promise<void>
  readonly list: (prefix: string) => Promise<readonly string[]>
  readonly delete: (names: readonly string[]) => Promise<void>
}

export type PictureDocument = { readonly attachment: { readonly id: string; readonly type: string }; readonly data?: string; readonly at?: string }

export type PicturesOptions = {
  readonly store: string
  readonly device: string
  readonly now: () => number
  readonly after: (ms: number, run: () => unknown) => void
  readonly report: (error: unknown) => void
  readonly repository?: BoardRepository
  readonly fetchFull?: (device: string, id: string) => Promise<Buffer | undefined>
  readonly documentOf: (id: string) => PictureDocument | undefined
  readonly legacy: (since: number, limit: number) => { readonly sequence: number; readonly id: string; readonly document: PictureDocument }[]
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

  const migrate = async () => {
    for (;;) {
      const found = options.legacy(options.cursor.get(), batch)
      if (found.length === 0) return
      for (const { sequence, id, document } of found) {
        if (document.data !== undefined && isPictureType(document.attachment.type)) await mirror(id, Buffer.from(document.data, 'base64'))
        options.cursor.set(sequence)
      }
    }
  }

  const mirror = async (id: string, bytes: Uint8Array) => {
    const made = await madeOf(bytes)
    if (made === undefined) return
    const posted = options.postedAt(id)
    const isFresh = posted !== undefined && now() - posted <= keptMs
    if (own(id) && isFresh) await keepFull(id, made.full)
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
    const into = join(folder, `${id}.opened`)
    await mkdir(folder, { recursive: true })
    try {
      await repository.read(nameInRepository(id), into)
      return await readFile(into)
    } catch (error) {
      report(new Error(`R2 gave no small copy of picture ${id}`, { cause: error }))
      return undefined
    } finally {
      await rm(into, { force: true })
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
