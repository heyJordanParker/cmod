import type { JsonValue } from '../harness.js'

export type MetadataFormat = { readonly type: 'frontmatter' } | { readonly type: 'comment'; readonly prefix: string } | { readonly type: 'sidecar' }

export type Yaml = { readonly parse: (text: string) => unknown; readonly stringify: (value: unknown) => string }

export type Entries = Readonly<Record<string, JsonValue>>

export type ReadFile = {
  readonly metadata: Entries
  readonly data: Entries
  readonly name?: string
  readonly description?: string
  readonly body?: string
}

export class MetadataError extends Error {
  readonly line: number

  constructor(line: number, message: string) {
    super(`line ${line}: ${message}`)
    this.line = line
  }
}

const markdown: readonly string[] = ['md', 'markdown', 'mdx']
const hashComments: readonly string[] = ['sh', 'bash', 'zsh', 'fish', 'py', 'rb', 'pl', 'r', 'yaml', 'yml', 'toml', 'ps1', 'nu', 'tcl', 'mk', 'conf', 'cfg', 'env']
const slashComments: readonly string[] = ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'go', 'rs', 'swift', 'kt', 'kts', 'java', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'scala', 'dart', 'zig', 'jsonc', 'json5']
const dashComments: readonly string[] = ['lua', 'sql', 'hs', 'elm']
const hashCommentNames: readonly string[] = ['Makefile', 'Dockerfile', 'Brewfile', 'Gemfile', 'Rakefile', 'Justfile', 'justfile']

export const sidecarSuffix = '.meta'

export function formatOf(path: string, firstLine: string | undefined): MetadataFormat {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  const extension = dot <= 0 ? '' : name.slice(dot + 1).toLowerCase()
  if (markdown.includes(extension)) return { type: 'frontmatter' }
  if (hashComments.includes(extension) || hashCommentNames.includes(name)) return { type: 'comment', prefix: '#' }
  if (slashComments.includes(extension)) return { type: 'comment', prefix: '//' }
  if (dashComments.includes(extension)) return { type: 'comment', prefix: '--' }
  if (extension === '' && firstLine?.startsWith('#!') === true) return { type: 'comment', prefix: '#' }
  return { type: 'sidecar' }
}

type Region = { readonly start: number; readonly end: number; readonly lines: readonly string[] }

type Block = { readonly start: number; readonly end: number }

export function readMetadata(text: string, format: MetadataFormat, yaml: Yaml): ReadFile {
  const lines = text.split('\n')
  if (format.type === 'comment') {
    const region = commentRegion(lines, format.prefix)
    if (region === undefined) return { metadata: {}, data: {} }
    const map = mapOf(yaml, region.lines, region.start + 2, 'the metadata block')
    return { metadata: entriesOf(map, region.start + 1), data: jsonOf(map) }
  }
  if (format.type === 'sidecar') {
    const map = mapOf(yaml, lines, 1, 'the file')
    return { metadata: entriesOf(map['metadata'], metadataLine(lines, 1)), data: jsonOf(map) }
  }
  const region = frontmatterRegion(lines)
  if (region === undefined) return { metadata: {}, data: {}, body: text }
  const map = mapOf(yaml, region.lines, 2, 'the frontmatter')
  const { name, description } = map
  return {
    metadata: entriesOf(map['metadata'], metadataLine(region.lines, 2)),
    data: jsonOf(map),
    ...(typeof name === 'string' ? { name } : {}),
    ...(typeof description === 'string' ? { description } : {}),
    body: lines.slice(region.end + 1).join('\n'),
  }
}

export function writeMetadata(text: string, format: MetadataFormat, metadata: Entries, yaml: Yaml): string {
  const lines = text.split('\n')
  const written = Object.keys(metadata).length === 0 ? [] : yaml.stringify(metadata).trimEnd().split('\n')
  if (format.type === 'comment') {
    const { prefix } = format
    const block = written.length === 0 ? [] : [`${prefix} /// metadata`, ...written.map((line) => (line === '' ? prefix : `${prefix} ${line}`)), `${prefix} ///`]
    const region = commentRegion(lines, prefix)
    if (region !== undefined) return [...lines.slice(0, region.start), ...block, ...lines.slice(region.end + 1)].join('\n')
    if (block.length === 0) return text
    const at = lines[0]?.startsWith('#!') === true ? 1 : 0
    return [...lines.slice(0, at), ...block, ...lines.slice(at)].join('\n')
  }
  const map = written.length === 0 ? [] : ['metadata:', ...written.map((line) => (line === '' ? '' : `  ${line}`))]
  if (format.type === 'sidecar') {
    const block = metadataBlock({ start: -1, end: lines.length, lines })
    const rest = block === undefined ? lines : [...lines.slice(0, block.start), ...lines.slice(block.end)]
    const kept = rest.join('\n').trim()
    return [...(kept === '' ? [] : [kept]), ...map].join('\n') + (map.length === 0 && kept === '' ? '' : '\n')
  }
  const region = frontmatterRegion(lines)
  if (region === undefined) return map.length === 0 ? text : ['---', ...map, '---', ...lines].join('\n')
  const block = metadataBlock(region)
  const inner = block === undefined ? [...region.lines, ...map] : [...lines.slice(region.start + 1, block.start), ...map, ...lines.slice(block.end, region.end)]
  if (inner.every((line) => line.trim() === '')) return lines.slice(region.end + 1).join('\n')
  return [...lines.slice(0, region.start + 1), ...inner, ...lines.slice(region.end)].join('\n')
}

function frontmatterRegion(lines: readonly string[]): Region | undefined {
  if (lines[0]?.replace(/^﻿/, '').trimEnd() !== '---') return undefined
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
  if (end === -1) throw new MetadataError(1, 'the frontmatter starts with --- and never ends. Close it with a --- line.')
  return { start: 0, end, lines: lines.slice(1, end) }
}

function commentRegion(lines: readonly string[], prefix: string): Region | undefined {
  const start = lines.findIndex((line) => line.trimEnd() === `${prefix} /// metadata`)
  if (start === -1) return undefined
  const content: string[] = []
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = (lines[index] ?? '').trimEnd()
    if (line === `${prefix} ///`) return { start, end: index, lines: content }
    if (line !== prefix && !line.startsWith(`${prefix} `)) break
    content.push(line.slice(prefix.length + 1))
  }
  throw new MetadataError(start + 1, `the metadata block never ends. Close it with a "${prefix} ///" line.`)
}

function metadataBlock(region: Region): Block | undefined {
  const at = region.lines.findIndex((line) => /^metadata\s*:/.test(line))
  if (at === -1) return undefined
  let index = at + 1
  while (index < region.lines.length && (/^\s/.test(region.lines[index] ?? '') || (region.lines[index] ?? '').trim() === '')) index += 1
  while (index > at + 1 && (region.lines[index - 1] ?? '').trim() === '') index -= 1
  return { start: region.start + 1 + at, end: region.start + 1 + index }
}

function metadataLine(lines: readonly string[], firstLine: number): number {
  const at = lines.findIndex((line) => /^metadata\s*:/.test(line))
  return at === -1 ? firstLine : firstLine + at
}

function mapOf(yaml: Yaml, lines: readonly string[], firstLine: number, what: string): Readonly<Record<string, unknown>> {
  let parsed: unknown
  try {
    parsed = yaml.parse(lines.join('\n'))
  } catch (error) {
    throw new MetadataError(firstLine + failingLine(yaml, lines), `${what} is not YAML: ${reasonOf(error)}`)
  }
  if (parsed === null || parsed === undefined) return {}
  if (!isMap(parsed)) throw new MetadataError(firstLine, `${what} is not a map of names to values.`)
  return parsed
}

function failingLine(yaml: Yaml, lines: readonly string[]): number {
  for (let count = 1; count <= lines.length; count += 1) {
    try {
      yaml.parse(lines.slice(0, count).join('\n'))
    } catch (error) {
      if (!(error instanceof Error)) throw error
      return count - 1
    }
  }
  return 0
}

function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^YAML Parse error: /, '')
}

function entriesOf(value: unknown, line: number): Entries {
  if (value === null || value === undefined) return {}
  if (!isMap(value)) throw new MetadataError(line, "metadata holds a single value. Write a map of each mod's name to its value, such as metadata: { mymod: { key: value } }.")
  const entries: Record<string, JsonValue> = {}
  for (const [key, each] of Object.entries(value)) {
    const dot = key.indexOf('.')
    if (dot > 0 && isScalar(each)) {
      const mod = key.slice(0, dot)
      const kept = entries[mod]
      if (kept !== undefined && !isMap(kept)) continue
      entries[mod] = { ...kept, [key.slice(dot + 1)]: each === null ? '' : String(each) }
      continue
    }
    const kept = entries[key]
    entries[key] = isMap(kept) && isMap(each) ? { ...kept, ...(each as Record<string, JsonValue>) } : (each as JsonValue)
  }
  return entries
}

function jsonOf(map: Readonly<Record<string, unknown>>): Entries {
  return JSON.parse(JSON.stringify(map)) as Entries
}

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isScalar(value: unknown): boolean {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}
