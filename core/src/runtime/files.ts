import type { JsonValue } from '../harness.js'
import { pluginName } from '../records.js'
import { formatOf, MetadataError, readMetadata, sidecarSuffix, writeMetadata, type Entries, type MetadataFormat, type ReadFile, type Yaml } from '../utils/metadata.js'
import { ifMissing, isMissing } from '../utils/paths.js'
import { messageOf } from '../utils/text.js'
import { picomatch } from '../vendor.js'
import type { ModSession } from '../harness.js'
import type { Implementation } from './interfaces.js'
import { RpcError, rpcCodes } from './rpc.js'

export type FileSystem = Pick<ModSession['fs'], 'write' | 'list' | 'stat'> & { read(path: string): Promise<string> }

export type FoundFile = { readonly path: string; readonly name?: string; readonly description?: string; readonly body?: string; readonly metadata: Entries; readonly data: Entries; readonly error?: string; readonly errorLine?: number }

export type FileEntries = { readonly metadata: Entries; readonly signature: string }

type Read = ReadFile & { readonly error?: string; readonly errorLine?: number }

type Located = { readonly realPath: string; readonly format: MetadataFormat; readonly holder: string; readonly signature: string }

const skippedFolders: readonly string[] = ['.git', 'node_modules']

export function serveFiles({ fs, yaml, warn }: { readonly fs: FileSystem; readonly yaml: Yaml; readonly warn: (message: string) => void }): Implementation {
  const cache = new Map<string, { readonly signature: string; readonly read: Read }>()
  const writing = new Map<string, Promise<unknown>>()
  const warned = new Set<string>()

  const locate = async (path: string): Promise<Located> => {
    const stat = await fs.stat(path, { resolve: true })
    if (stat.kind !== 'file') throw new Error(`${path} is not a file, so it holds no metadata.`)
    const realPath = stat.realPath ?? path
    const extensionless = !realPath.slice(realPath.lastIndexOf('/') + 1).includes('.')
    const firstLine = extensionless ? (await fs.read(realPath)).split('\n', 1)[0] : undefined
    const format = formatOf(realPath, firstLine)
    const holder = format.type === 'sidecar' ? `${realPath}${sidecarSuffix}` : realPath
    const sidecar = format.type === 'sidecar' ? await fs.stat(holder).catch(ifMissing(undefined)) : undefined
    return { realPath, format, holder, signature: `${stat.mtimeMs}:${stat.size}:${sidecar?.kind === 'file' ? `${sidecar.mtimeMs}:${sidecar.size}` : ''}` }
  }

  const textOf = async (holder: string): Promise<string> => ((await fs.stat(holder).catch(ifMissing(undefined)))?.kind === 'file' ? fs.read(holder) : '')

  const skipped = <Value>(path: string, value: Value) => (error: unknown): Value => {
    if (isMissing(error)) return value
    const reason = `cmod serve: fs.find skipped ${path}: ${messageOf(error)}`
    if (!warned.has(reason)) warn(reason)
    warned.add(reason)
    return value
  }

  const readEntry = async (path: string): Promise<{ readonly located: Located; readonly read: Read }> => {
    const located = await locate(path)
    const cached = cache.get(path)
    if (cached?.signature === located.signature) return { located, read: cached.read }
    let read: Read
    try {
      read = readMetadata(await textOf(located.holder), located.format, yaml)
    } catch (error) {
      if (!(error instanceof MetadataError)) throw error
      read = { metadata: {}, data: {}, error: `${located.holder} ${error.message}`, errorLine: error.line }
    }
    cache.set(path, { signature: located.signature, read })
    return { located, read }
  }

  const matchesOf = async (pattern: string): Promise<string[]> => {
    if (!pattern.startsWith('/')) throw new RpcError(rpcCodes.invalidParams, `cmod/Files.find takes absolute paths, not ${pattern}.`)
    const scanned = picomatch.scan(pattern)
    if (!scanned.isGlob) return (await fs.stat(pattern).catch(skipped(pattern, undefined)))?.kind === 'file' ? [pattern] : []
    const isMatch = picomatch(pattern, { dot: true })
    const entersSkipped = skippedFolders.filter((folder) => scanned.glob.split('/').includes(folder))
    const maxDepth = scanned.glob.includes('**') ? Number.POSITIVE_INFINITY : scanned.glob.split('/').length
    const found: string[] = []
    const visited = new Set<string>()
    const walk = async (folder: string, depth: number): Promise<void> => {
      const real = (await fs.stat(folder, { resolve: true }).catch(skipped(folder, undefined)))?.realPath ?? folder
      if (visited.has(real)) return
      visited.add(real)
      const entries = await fs.list(folder).catch(skipped(folder, []))
      await Promise.all(
        entries.map(async (entry) => {
          const path = `${folder === '/' ? '' : folder}/${entry.name}`
          const kind = entry.isLink === true ? (await fs.stat(path).catch(skipped(path, undefined)))?.kind : entry.kind
          if (kind === 'file' && isMatch(path)) found.push(path)
          if (kind !== 'dir' || depth + 1 >= maxDepth) return
          if (skippedFolders.includes(entry.name) && !entersSkipped.includes(entry.name)) return
          await walk(path, depth + 1)
        }),
      )
    }
    const base = scanned.base === '' ? '/' : scanned.base
    if ((await fs.stat(base).catch(skipped(base, undefined)))?.kind === 'dir') await walk(base, 0)
    return found
  }

  const pathOf = (path: unknown): string => {
    if (typeof path !== 'string' || !path.startsWith('/')) throw new RpcError(rpcCodes.invalidParams, `cmod/Files takes an absolute path, not ${JSON.stringify(path)}.`)
    return path
  }

  const serially = <Value>(holder: string, run: () => Promise<Value>): Promise<Value> => {
    const next = (writing.get(holder) ?? Promise.resolve()).then(run)
    const settled = Promise.allSettled([next])
    writing.set(holder, settled)
    void settled.then(() => {
      if (writing.get(holder) === settled) writing.delete(holder)
    })
    return next
  }

  return {
    async find(patterns: unknown): Promise<FoundFile[]> {
      if (!Array.isArray(patterns) || !patterns.every((each) => typeof each === 'string')) throw new RpcError(rpcCodes.invalidParams, 'cmod/Files.find takes a list of absolute paths and globs.')
      const paths = [...new Set((await Promise.all(patterns.map(matchesOf))).flat())].sort()
      const kept = paths.filter((path) => !(path.endsWith(sidecarSuffix) && paths.includes(path.slice(0, -sidecarSuffix.length))))
      return Promise.all(
        kept.map(async (path): Promise<FoundFile> => {
          const read = await readEntry(path).then(
            (entry) => entry.read,
            (error: unknown): Read => ({ metadata: {}, data: {}, error: `${path} ${messageOf(error)}` }),
          )
          return { path, ...read }
        }),
      )
    },
    async read(path: unknown): Promise<FileEntries> {
      const { located, read } = await readEntry(pathOf(path))
      if (read.error !== undefined) throw new Error(read.error)
      return { metadata: read.metadata, signature: located.signature }
    },
    async write(path: unknown, mod: unknown, value: unknown, signature: unknown): Promise<{ readonly isWritten: boolean }> {
      const given = pathOf(path)
      if (typeof mod !== 'string' || !pluginName.test(mod)) throw new RpcError(rpcCodes.invalidParams, `cmod/Files.write takes a mod's name, not ${JSON.stringify(mod)}.`)
      if (typeof signature !== 'string') throw new RpcError(rpcCodes.invalidParams, 'cmod/Files.write takes the signature cmod/Files.read answered.')
      const { holder } = await locate(given)
      return serially(holder, async () => {
        const located = await locate(given)
        if (located.signature !== signature) return { isWritten: false }
        const text = await textOf(located.holder)
        const all = readMetadata(text, located.format, yaml).metadata
        const next: Record<string, JsonValue> = Object.fromEntries(Object.entries(all).filter(([key]) => key !== mod))
        if (value !== null && value !== undefined) next[mod] = value as JsonValue
        if (JSON.stringify(sorted(next)) === JSON.stringify(sorted(all))) return { isWritten: true }
        await fs.write(located.holder, writeMetadata(text, located.format, next, yaml))
        cache.delete(given)
        return { isWritten: true }
      })
    },
  }
}

function sorted(entries: Entries): Entries {
  return Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)))
}
