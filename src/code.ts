import type { Mod } from '../node_modules/@cmodjs/core/mod.js'
import { engineOf } from '../node_modules/@cmodjs/core/runtime/engine.js'
import { CodeBlock } from '../node_modules/@cmodjs/core/ui/markdown.js'
import { Box, Button, Code, Link, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { cellsOf } from './emphasis.js'

type Sign = '+' | '-' | ' '

type CodeLine = { readonly sign: Sign; readonly text: string; readonly note: string | undefined }

type TreeRow = CodeLine & { readonly depth: number; readonly glyphs: string; readonly name: string; readonly path: string | undefined; readonly holdsChange: boolean }

const header = 'subtle'

const body = 'userMessageBackground'

const rowColors = { '+': 'diffAdded', '-': 'diffRemoved' } as const

const rowLook = (sign: Sign, otherwise?: string) => (sign === ' ' ? (otherwise === undefined ? {} : { backgroundColor: otherwise }) : { backgroundColor: rowColors[sign] })

const treeGlyph = /[├└]──/

const noted = /^(.*?\S)\s{2,}<-\s+(.*)$/

function metaOf(meta: string | undefined, key: string): string | undefined {
  const found = new RegExp(`\\b${key}=(?:"([^"]*)"|'([^']*)'|(\\S+))`).exec(meta ?? '')
  return found === null ? undefined : (found[1] ?? found[2] ?? found[3])
}

function lineOf(raw: string, isDiff: boolean): CodeLine {
  const first = raw.charAt(0)
  const sign: Sign = isDiff && (first === '+' || first === '-') ? first : ' '
  const rest = isDiff && (first === '+' || first === '-' || first === ' ') ? raw.slice(1).replace(/^ /, '') : raw
  const note = noted.exec(rest)
  return note === null ? { sign, text: rest, note: undefined } : { sign, text: note[1] ?? '', note: note[2] }
}

function pathOf(root: string | undefined, path: string): string | undefined {
  if (root === undefined && !path.startsWith('/')) return undefined
  return path.startsWith('/') ? path : `${root}/${path.replace(/^\.\//, '')}`
}

function treeRows(lines: readonly CodeLine[], root: string | undefined): TreeRow[] {
  const parsedRows = lines.map((line) => {
    const glyphs = /^[\s│├└─]*/.exec(line.text)?.[0] ?? ''
    return { ...line, glyphs, name: line.text.slice(glyphs.length), depth: Math.round(cellsOf(glyphs) / 4) }
  })
  const folders: string[] = []
  return parsedRows.map((row, index) => {
    folders.length = Math.min(folders.length, row.depth)
    const parentsAreFolders = folders.length === row.depth
    const isFolder = row.name.endsWith('/')
    const isPathName = parentsAreFolders && /^[^\s():,<>]+$/.test(row.name)
    const relative = `${folders.join('')}${row.name.replace(/\*$/, '')}`
    if (isFolder && parentsAreFolders) folders.push(row.name)
    const below = parsedRows.slice(index + 1)
    const end = below.findIndex((each) => each.depth <= row.depth)
    const holdsChange = row.sign === ' ' && (end === -1 ? below : below.slice(0, end)).some((each) => each.sign !== ' ')
    return { ...row, path: isPathName && row.sign !== '-' ? pathOf(root, relative) : undefined, holdsChange }
  })
}

function noteColumnOf(widths: readonly number[]): number {
  return Math.max(0, ...widths) + 2
}

function noteOf(note: string | undefined, used: number, column: number): JSX.Element[] {
  if (note === undefined) return []
  return [Box({ flexShrink: 0, children: Text({ children: [' '.repeat(Math.max(column - used, 2)), Text({ color: 'inactive', children: '<- ' }), Text({ italic: true, children: note })] }) })]
}

function treeOf(rows: readonly TreeRow[]): JSX.Element {
  const column = noteColumnOf(rows.filter((row) => row.note !== undefined).map((row) => 2 + cellsOf(row.glyphs) + cellsOf(row.name)))
  return Box({
    flexDirection: 'column',
    children: rows.map((row) => {
      const color = row.sign === ' ' && !row.holdsChange ? 'inactive' : 'text'
      const name = Text({ color, children: row.name })
      return Box({
        ...rowLook(row.sign),
        children: [
          Text({ color, bold: true, children: `${row.sign === ' ' ? ' ' : row.sign} ` }),
          Text({ color: 'inactive', children: row.glyphs }),
          row.path === undefined ? name : Text({ children: Link({ href: `file://${row.path}`, children: name }) }),
          ...noteOf(row.note, 2 + cellsOf(row.glyphs) + cellsOf(row.name), column),
        ],
      })
    }),
  })
}

function headerOf(title: string | undefined, language: string | undefined, root: string | undefined, copy: JSX.Element): JSX.Element {
  const path = title === undefined ? undefined : pathOf(root, title)
  const named = Text({ bold: true, children: title ?? '' })
  return Box({
    backgroundColor: header,
    paddingX: 1,
    columnGap: 1,
    children: [
      path === undefined ? named : Text({ children: Link({ href: `file://${path}`, children: named }) }),
      Box({ flexGrow: 1, minWidth: 1 }),
      Text({ color: 'inactive', children: language ?? '' }),
      ...(path === undefined ? [] : [Button({ plain: true, key: 'open', label: 'Open', href: `file://${path}` })]),
      copy,
    ],
  })
}

function linesOf(lines: readonly CodeLine[], language: string | undefined): JSX.Element[] {
  const column = noteColumnOf(lines.filter((line) => line.note !== undefined).map((line) => 3 + cellsOf(line.text)))
  return lines.map((line) => {
    const highlighted = language === undefined ? Text({ children: line.text }) : Code({ source: line.text === '' ? ' ' : line.text, language, wrap: 'truncate-end' })
    const code = line.note === undefined ? highlighted : Box({ width: cellsOf(line.text), flexShrink: 1, children: highlighted })
    return Box({
      ...rowLook(line.sign, body),
      children: [Box({ flexShrink: 0, children: Text({ bold: true, children: ` ${line.sign} ` }) }), code, ...noteOf(line.note, 3 + cellsOf(line.text), column)],
    })
  })
}

export function code<State extends object>(mod: Mod<State>): void {
  let root: string | undefined
  void engineOf(mod)
    .claude.session.root()
    .then((found) => (root = found))
    .catch((error: unknown) => mod.log(`cmod links no file in a code block, because it found no session folder: ${String(error)}`))
  mod.styles.add({
    kind: CodeBlock,
    render: (_current, { lang, meta, value }) => {
      const isDiff = lang === 'diff'
      const raw = value.split('\n')
      const lines = raw.map((line) => lineOf(line, isDiff))
      const copy = Button({
        plain: true,
        key: 'copy',
        label: 'Copy',
        onPress: ({ surface }) => void engineOf(mod).claude.ui.copy(surface === 'browser' || surface === 'herdr' ? { text: value } : { text: value, surface }).catch((error: unknown) => mod.log(`cmod could not copy a code block: ${String(error)}`, { level: 'warning' })),
      })
      if (isDiff && raw.some((line) => treeGlyph.test(line))) return Box({ flexDirection: 'column', children: [headerOf(undefined, undefined, root, copy), treeOf(treeRows(lines, root))] })
      const language = isDiff ? metaOf(meta, 'lang') : lang
      const title = metaOf(meta, 'title')
      const pad = Box({ backgroundColor: body, children: Text({ children: ' ' }) })
      const isWhole = !isDiff && lines.every((line) => line.note === undefined)
      const content = isWhole ? [Box({ backgroundColor: body, paddingX: 1, children: language === undefined ? Text({ children: value }) : Code({ source: value, language }) })] : linesOf(lines, language)
      return Box({ flexDirection: 'column', children: [headerOf(title, language, root, copy), pad, ...content, pad] })
    },
  })
}
