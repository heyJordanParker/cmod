import type { JsonValue } from '../harness.js'
import type { FileMatch, InterfaceProvider } from '../mod.js'
import { expandHome, homePrefix } from '../utils/paths.js'
import { messageOf } from '../utils/text.js'
import { resolve } from '../vendor.js'
import type { filesInterface } from './interfaces.js'
import type { Failure } from './toaster.js'

export type Places = {
  readonly home: string | undefined
  readonly configRoot: string | undefined
  readonly projectRoot: () => string
}

export type ModFiles = {
  find(glob: string | readonly string[]): Promise<readonly FileMatch[]>
  read(path: string): Promise<Readonly<Record<string, JsonValue>>>
  update(path: string, change: (entry: JsonValue | undefined) => JsonValue | undefined): Promise<void>
}

type FilesServed = InterfaceProvider<typeof filesInterface>

const updateTries = 5

export function resolvedPath(path: string, places: Places): string {
  const configured = /^~\/\.claude(?=\/|$)/.exec(path)
  if (configured !== null && places.configRoot !== undefined) return resolve(`${places.configRoot}${path.slice(configured[0].length)}`)
  const prefix = homePrefix.exec(path)?.[0]
  if (prefix !== undefined) {
    if (places.home === undefined) throw new Error(`${path} starts with ${prefix}, and HOME is not set. Start Claude Code with HOME set.`)
    return resolve(expandHome(path, places.home, places.configRoot))
  }
  return path.startsWith('/') ? resolve(path) : resolve(places.projectRoot(), path)
}

export function createModFiles({
  name,
  served,
  places,
  report,
}: {
  readonly name: string
  readonly served: () => FilesServed
  readonly places: Places
  readonly report: (failure: Failure) => void
}): ModFiles {
  const logged = new Set<string>()

  const ownOf = (metadata: Readonly<Record<string, JsonValue>>): Readonly<Record<string, JsonValue>> => {
    const own = metadata[name]
    return isEntries(own) ? own : {}
  }

  return {
    async find(glob) {
      const patterns = (typeof glob === 'string' ? [glob] : glob).map((pattern) => resolvedPath(pattern, places))
      const found = await served().find([...patterns])
      return found.map(({ path, name: declared, description, body, metadata, data, error, errorLine }): FileMatch => {
        if (error !== undefined && errorLine !== undefined && !logged.has(error)) report({ id: `metadata:${path}`, message: `Skips the metadata of ${path}`, description: error })
        if (error !== undefined) logged.add(error)
        return {
          path,
          ...(declared === undefined ? {} : { name: declared }),
          ...(description === undefined ? {} : { description }),
          ...(body === undefined ? {} : { body }),
          metadata: ownOf(metadata),
          data,
          ...(error === undefined ? {} : { error }),
        }
      })
    },
    async read(path) {
      const { metadata } = await served()
        .read(resolvedPath(path, places))
        .catch((error: unknown) => {
          throw new Error(`${name}: ${messageOf(error)}`, { cause: error })
        })
      return ownOf(metadata)
    },
    async update(path, change) {
      const given = resolvedPath(path, places)
      for (let tries = 1; tries <= updateTries; tries += 1) {
        const { metadata, signature } = await served()
          .read(given)
          .catch((error: unknown) => {
            throw new Error(`${name}: ${messageOf(error)}`, { cause: error })
          })
        const kept = metadata[name]
        const next = change(kept === undefined ? undefined : structuredClone(kept))
        if (JSON.stringify(next) === JSON.stringify(kept)) return
        const { isWritten } = await served().write(given, name, next === undefined ? null : (JSON.parse(JSON.stringify(next)) as JsonValue), signature)
        if (isWritten) return
      }
      throw new Error(`${name}: ${given} changed ${updateTries} times while ${name} updated its metadata, so ${name} left it as it was.`)
    },
  }
}

function isEntries(value: JsonValue | undefined): value is Readonly<Record<string, JsonValue>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
