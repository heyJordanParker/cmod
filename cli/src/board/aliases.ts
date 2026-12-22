import { createHash } from 'node:crypto'
import type { Message } from './record.js'

const base32 = 'abcdefghijklmnopqrstuvwxyz234567'
const oldId = /^[0-9a-f]{8}-[0-9a-z]+$|^[0-9a-f-]{36}-[0-9a-z]+$/
const threadId = /^(th_[a-z2-7]{12})(?:-([0-9a-z]+))?$/

const known = new Map<string, string>()

export const aliasOfRoot = (root: string): string => {
  const found = known.get(root)
  if (found !== undefined) return found
  const alias = `th_${Array.from(createHash('sha256').update(root).digest().subarray(0, 12), (byte) => base32[byte % 32]).join('')}`
  known.set(root, alias)
  return alias
}

export const canonicalId = (id: string): string => (oldId.test(id) ? aliasOfRoot(id) : id)

const suffixOf = (id: string): string => id.slice(id.lastIndexOf('-') + 1)

const mapped = (value: unknown, change: (text: string) => string): unknown => {
  if (typeof value === 'string') return change(value)
  if (Array.isArray(value)) return value.map((each) => mapped(each, change))
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, mapped(each, change)]))
}

export type Aliases = {
  readonly out: <Value>(value: Value) => Value
  readonly in: <Value>(value: Value) => Value
}

export function createAliases(messageOf: (id: string) => Message | undefined, rootsOf: () => Iterable<string>, repliesOf: (root: string) => readonly string[]): Aliases {
  return {
    out: <Value>(value: Value) =>
      mapped(value, (text) => {
        if (!oldId.test(text)) return text
        const message = messageOf(text)
        if (message === undefined) return text
        const root = aliasOfRoot(message.re ?? message.id)
        return message.re === null ? root : `${root}-${suffixOf(text)}`
      }) as Value,
    in: <Value>(value: Value) => {
      let roots: Map<string, string> | undefined
      return mapped(value, (text) => {
        const found = threadId.exec(text)
        if (found === null) return text
        roots ??= new Map(Array.from(rootsOf(), (each) => [aliasOfRoot(each), each]))
        const root = roots.get(found[1] as string)
        if (root === undefined) return text
        if (found[2] === undefined) return root
        const beside = `${root.slice(0, root.lastIndexOf('-'))}-${found[2]}`
        return messageOf(beside) === undefined ? (repliesOf(root).find((reply) => suffixOf(reply) === found[2]) ?? beside) : beside
      }) as Value
    },
  }
}
