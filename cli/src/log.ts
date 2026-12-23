import { join } from 'node:path'
import { addedLog, coreVersion, isObject, logEntriesOf, logFolder, type Contact, type LogEntry } from '@cmodjs/core/src/records.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import { rpcCodes, RpcError } from '@cmodjs/core/src/runtime/rpc.js'
import { logInterface, type Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import { readText, writeAtomically } from './files.js'

const takes = `${logInterface}.add takes { mod, id, level, message, details, at } as text, level as 'error' or 'warning', at as the time it failed, and optionally version, contact, and session.`

const textOf = (given: Record<string, unknown>, key: string): string => {
  const value = given[key]
  if (typeof value !== 'string' || value === '') throw new RpcError(rpcCodes.invalidParams, `${takes} It got no ${key}.`)
  return value
}

const contactOf = (value: unknown): Contact | undefined => {
  if (value === undefined) return undefined
  if (isObject(value) && value['kind'] === 'github' && typeof value['repository'] === 'string') return { kind: 'github', repository: value['repository'] }
  if (isObject(value) && value['kind'] === 'email' && typeof value['address'] === 'string') return { kind: 'email', address: value['address'] }
  throw new RpcError(rpcCodes.invalidParams, `${takes} Its contact is { kind: 'github', repository } or { kind: 'email', address }.`)
}

export function serveLogAdd(store: string): Implementation {
  let writing: Promise<unknown> = Promise.resolve()
  return {
    add: (given: unknown) => {
      if (!isObject(given)) throw new RpcError(rpcCodes.invalidParams, takes)
      const mod = textOf(given, 'mod')
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(mod)) throw new RpcError(rpcCodes.invalidParams, `${takes} A mod name is letters, digits, dots, dashes, and underscores.`)
      const level = given['level']
      if (level !== 'error' && level !== 'warning') throw new RpcError(rpcCodes.invalidParams, `${takes} Its level is neither.`)
      const at = textOf(given, 'at')
      if (Number.isNaN(Date.parse(at))) throw new RpcError(rpcCodes.invalidParams, `${takes} Its at is no time.`)
      const contact = contactOf(given['contact'])
      const entry: Omit<LogEntry, 'count' | 'firstAt'> = {
        mod,
        id: textOf(given, 'id'),
        level,
        message: textOf(given, 'message'),
        details: typeof given['details'] === 'string' ? given['details'] : '',
        at: new Date(at).toISOString(),
        ...(typeof given['session'] === 'string' ? { session: SessionId.parse(given['session']) } : {}),
        versions: { cmod: coreVersion, ...(typeof given['version'] === 'string' ? { program: given['version'] } : {}) },
        ...(contact === undefined ? {} : { contact }),
      }
      const path = join(logFolder(store), `added-${mod}.json`)
      const write = async () => writeAtomically(path, `${JSON.stringify(addedLog(logEntriesOf(await readText(path)), entry), null, 2)}\n`)
      const written = writing.then(write, write)
      writing = written
      return written.then(() => null)
    },
  }
}
