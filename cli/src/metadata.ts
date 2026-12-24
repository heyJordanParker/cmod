import { isObject, withMetadataEntry, type JsonValue, type Metadata } from '@cmodjs/core/src/records.js'

export function jsonOf(given: string): JsonValue {
  try {
    return JSON.parse(given) as JsonValue
  } catch (error) {
    if (error instanceof SyntaxError) return given
    throw error
  }
}

export function pairOf(given: string, command: string, flag: string, shape: string): readonly [string, string] {
  const split = given.indexOf('=')
  if (split < 1) throw new Error(`${command} takes ${flag} ${shape}, not ${given}.`)
  return [given.slice(0, split), given.slice(split + 1)]
}

export function givenMetadataOf(given: readonly string[] | undefined, command: string): Metadata | undefined {
  if (given === undefined || given.length === 0) return undefined
  return given.reduce<Metadata>((metadata, each) => {
    const [name, value] = pairOf(each, command, '--metadata', '<name>=<json>')
    return withMetadataEntry(metadata, name, jsonOf(value))
  }, {})
}

export function metadataFilterOf(given: readonly string[] | undefined, command: string): Metadata | undefined {
  if (given === undefined || given.length === 0) return undefined
  return given.reduce<Record<string, JsonValue>>((wanted, each) => {
    const [path, value] = pairOf(each, command, '--metadata', '<name>.<key>=<json>')
    const dot = path.indexOf('.')
    if (dot < 0) return { ...wanted, [path]: jsonOf(value) }
    const name = path.slice(0, dot)
    const entry = wanted[name]
    return { ...wanted, [name]: { ...(isObject(entry) ? entry : {}), [path.slice(dot + 1)]: jsonOf(value) } }
  }, {})
}
