import { expect, test } from 'bun:test'
import { bunYaml } from '../../src/runtime/bun.js'
import { formatOf, readMetadata, writeMetadata } from '../../src/utils/metadata.js'

const markdown = { type: 'frontmatter' } as const
const shell = { type: 'comment', prefix: '#' } as const
const sidecar = { type: 'sidecar' } as const

test('formatOf picks frontmatter for Markdown, a comment block for scripts and config, and a sidecar for the rest', () => {
  expect(formatOf('/a/SKILL.md', undefined)).toEqual(markdown)
  expect(formatOf('/a/lint.sh', undefined)).toEqual(shell)
  expect(formatOf('/a/hook.ts', undefined)).toEqual({ type: 'comment', prefix: '//' })
  expect(formatOf('/a/query.sql', undefined)).toEqual({ type: 'comment', prefix: '--' })
  expect(formatOf('/a/deploy', '#!/bin/sh')).toEqual(shell)
  expect(formatOf('/a/settings.json', undefined)).toEqual(sidecar)
  expect(formatOf('/a/logo.png', undefined)).toEqual(sidecar)
})

test("readMetadata reads each mod's value as JSON, with the frontmatter's name, description, and body", () => {
  const skill = ['---', 'name: commit', 'description: Commit the staged work', 'metadata:', '  modes:', '    modes: [build, review]', '    order: 2', '    draft: false', '---', 'Body', ''].join('\n')

  expect(readMetadata(skill, markdown, bunYaml)).toEqual({ metadata: { modes: { modes: ['build', 'review'], order: 2, draft: false } }, data: { name: 'commit', description: 'Commit the staged work', metadata: { modes: { modes: ['build', 'review'], order: 2, draft: false } } }, name: 'commit', description: 'Commit the staged work', body: 'Body\n' })
  expect(readMetadata('# Title\n', markdown, bunYaml)).toEqual({ metadata: {}, data: {}, body: '# Title\n' })
})

test('readMetadata reads an older mod.key line as text under that mod', () => {
  const older = ['---', 'metadata:', '  modes.mode: build review  # where it runs', "  modes.note: 'it''s fine'", '  modes.count: 3', '  other.key: "a, b"', '---', ''].join('\n')

  expect(readMetadata(older, markdown, bunYaml).metadata).toEqual({ modes: { mode: 'build review', note: "it's fine", count: '3' }, other: { key: 'a, b' } })
})

test('readMetadata reads the comment block after a shebang, and a sidecar', () => {
  expect(readMetadata('#!/bin/sh\n# /// metadata\n# modes:\n#   mode: build\n# ///\necho hi\n', shell, bunYaml)).toEqual({ metadata: { modes: { mode: 'build' } }, data: { modes: { mode: 'build' } } })
  expect(readMetadata('metadata:\n  modes: { mode: review }\n', sidecar, bunYaml)).toEqual({ metadata: { modes: { mode: 'review' } }, data: { metadata: { modes: { mode: 'review' } } } })
})

test('readMetadata names the line it cannot read', () => {
  expect(() => readMetadata('---\nname: a\nmetadata: { modes: [build\n---\n', markdown, bunYaml)).toThrow(/^line 3: the frontmatter is not YAML/)
  expect(() => readMetadata('---\nmetadata: build\n---\n', markdown, bunYaml)).toThrow('line 2: metadata holds a single value.')
  expect(() => readMetadata('# /// metadata\n# modes: build\n', shell, bunYaml)).toThrow('line 1: the metadata block never ends.')
})

test('writeMetadata changes only the metadata block and keeps every other line', () => {
  const skill = ['---', 'name: commit', 'metadata:', '  other.key: kept', '  modes.mode: build', 'allowed-tools: Read', '---', 'Body', ''].join('\n')

  expect(writeMetadata(skill, markdown, { other: { key: 'kept' }, modes: { modes: ['build', 'review'] } }, bunYaml)).toBe(
    ['---', 'name: commit', 'metadata:', '  other:', '    key: kept', '  modes:', '    modes:', '      - build', '      - review', 'allowed-tools: Read', '---', 'Body', ''].join('\n'),
  )
  expect(writeMetadata('Body\n', markdown, { modes: 'yes' }, bunYaml)).toBe('---\nmetadata:\n  modes: "yes"\n---\nBody\n')
  expect(writeMetadata('---\nmetadata:\n  modes.mode: build\n---\nBody\n', markdown, {}, bunYaml)).toBe('Body\n')
  expect(writeMetadata('#!/bin/sh\necho hi\n', shell, { modes: { mode: 'build' } }, bunYaml)).toBe('#!/bin/sh\n# /// metadata\n# modes:\n#   mode: build\n# ///\necho hi\n')
  expect(writeMetadata('', sidecar, { modes: { mode: 'a: b' } }, bunYaml)).toBe('metadata:\n  modes:\n    mode: "a: b"\n')
})

test('every value writeMetadata writes reads back the same', () => {
  for (const value of ['true', '3', 'a: b', 'x #y', '"quoted"', '', '@at', '- dash', 'yes', 'on', 'n', 'line\nbreak', 3, 1.5, true, null, [], {}, ['a', { b: [1, 'c'] }], { nested: { deep: 'x' } }]) {
    const written = writeMetadata('', sidecar, { modes: value }, bunYaml)
    expect(readMetadata(written, sidecar, bunYaml).metadata['modes']).toEqual(value)
  }
})
