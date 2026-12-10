import { expect, test } from 'bun:test'
import { defineMod, fs, metadata } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'
import { fakeFiles } from '../../src/testing/fake-files.js'

const skill = (name: string, mode: string) => ['---', `name: ${name}`, 'description: A skill', 'metadata:', '  demo:', `    mode: ${mode}`, '---', 'Do it.', ''].join('\n')

async function started(options: Parameters<typeof testMod>[1]) {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), options)
  await tested.start()
  return { tested }
}

function countingWrites(tested: Awaited<ReturnType<typeof started>>['tested']): () => number {
  const write = tested.fakes.fs.write
  let count = 0
  tested.fakes.fs.write = async (path, text) => {
    count += 1
    await write?.(path, text)
  }
  return () => count
}

test("find returns each matching file with its name, description, body, and this mod's value", async () => {
  await started({
    projectRoot: '/work/app',
    files: {
      '/test/home/.claude/agents/reviewer.md': ['---', 'name: code-reviewer', 'description: Reviews code', 'metadata: { demo: { modes: [review] }, other: { mode: x } }', '---', 'Review it.', ''].join('\n'),
      '/test/home/.claude/agents/plain.md': '---\nname: plain\n---\n',
      '/work/app/.claude/skills/commit/SKILL.md': skill('commit', 'build'),
    },
  })

  expect(await fs.find(['~/.claude/agents/**/*.md', '.claude/skills/*/SKILL.md'])).toEqual([
    { path: '/test/home/.claude/agents/plain.md', name: 'plain', body: '', metadata: {}, data: { name: 'plain' } },
    { path: '/test/home/.claude/agents/reviewer.md', name: 'code-reviewer', description: 'Reviews code', body: 'Review it.\n', metadata: { modes: ['review'] }, data: { name: 'code-reviewer', description: 'Reviews code', metadata: { demo: { modes: ['review'] }, other: { mode: 'x' } } } },
    { path: '/work/app/.claude/skills/commit/SKILL.md', name: 'commit', description: 'A skill', body: 'Do it.\n', metadata: { mode: 'build' }, data: { name: 'commit', description: 'A skill', metadata: { demo: { mode: 'build' } } } },
  ])
})

test('find answers the whole frontmatter as data, with its YAML lists and maps parsed', async () => {
  await started({ projectRoot: '/work/app', files: { '/work/app/.claude/modes/build.md': ['---', 'name: build', 'tools:', '  - Edit', '  - Write', 'skills: [tdd, commit]', 'when:', '  agent: main', '---', 'Build it.', ''].join('\n') } })

  expect((await fs.find('.claude/modes/*.md')).map(({ data }) => data)).toEqual([{ name: 'build', tools: ['Edit', 'Write'], skills: ['tdd', 'commit'], when: { agent: 'main' } }])
})

test('find reads an older demo.key line as text under this mod', async () => {
  await started({ projectRoot: '/work/app', files: { '/work/app/a.md': '---\nmetadata:\n  demo.mode: build review\n  demo.count: 3\n---\n' } })

  expect((await fs.find('a.md')).map(({ metadata }) => metadata)).toEqual([{ mode: 'build review', count: '3' }])
})

test('find descends through a linked folder and returns a linked file under the path the glob matched', async () => {
  await started({
    files: { '/test/home/.agents/agents/reviewer.md': skill('reviewer', 'review'), '/shared/notes.md': skill('notes', 'build') },
    links: { '/test/home/.claude/agents': '/test/home/.agents/agents', '/test/home/.claude/skills/notes.md': '/shared/notes.md' },
  })

  const found = await fs.find(['~/.claude/agents/*.md', '~/.claude/skills/*.md'])

  expect(found.map(({ path, metadata }) => [path, metadata['mode']])).toEqual([
    ['/test/home/.claude/agents/reviewer.md', 'review'],
    ['/test/home/.claude/skills/notes.md', 'build'],
  ])
})

test('update writes through a link to its target, keeps the link, and leaves the rest of the file as it was', async () => {
  const { tested } = await started({
    files: { '/test/home/.agents/agents/reviewer.md': skill('reviewer', 'review') },
    links: { '/test/home/.claude/agents': '/test/home/.agents/agents' },
  })

  await metadata.update('~/.claude/agents/reviewer.md', (entry) => ({ ...(entry as object), mode: 'build' }))

  expect(await tested.fakes.fs.read?.('/test/home/.agents/agents/reviewer.md')).toBe(skill('reviewer', 'build'))
  expect(await metadata.read('~/.claude/agents/reviewer.md')).toEqual({ mode: 'build' })
})

test("update keeps other mods' values, moves an older demo.key line into this mod's value, and writes nothing when nothing changed", async () => {
  const path = '/work/app/.claude/agents/a.md'
  const { tested } = await started({ projectRoot: '/work/app', files: { [path]: '---\nmetadata:\n  other.x: 1\n  demo.mode: build\n  demo.draft: yes\n---\n' } })
  const writes = countingWrites(tested)

  await metadata.update(path, (entry) => {
    const { draft: _, ...kept } = entry as Record<string, string>
    return { ...kept, modes: ['build', 'review'] }
  })
  await metadata.update(path, (entry) => entry)

  expect(await tested.fakes.fs.read?.(path)).toBe('---\nmetadata:\n  other:\n    x: "1"\n  demo:\n    mode: build\n    modes:\n      - build\n      - review\n---\n')
  expect(writes()).toBe(1)
})

test("update with undefined removes this mod's value and the metadata block it leaves empty", async () => {
  const { tested } = await started({ projectRoot: '/work/app', files: { '/work/app/a.md': skill('a', 'build') } })

  await metadata.update('a.md', () => undefined)

  expect(await tested.fakes.fs.read?.('/work/app/a.md')).toBe('---\nname: a\ndescription: A skill\n---\nDo it.\n')
  expect(await metadata.read('a.md')).toEqual({})
})

test('a script keeps its metadata in a comment block, and a JSON file in a sidecar beside it', async () => {
  const { tested } = await started({ projectRoot: '/work/app', files: { '/work/app/lint.sh': '#!/bin/sh\necho lint\n', '/work/app/settings.json': '{}' } })

  await metadata.update('lint.sh', () => ({ mode: 'build' }))
  await metadata.update('settings.json', () => ({ mode: 'review' }))

  expect(await tested.fakes.fs.read?.('/work/app/lint.sh')).toBe('#!/bin/sh\n# /// metadata\n# demo:\n#   mode: build\n# ///\necho lint\n')
  expect(await tested.fakes.fs.read?.('/work/app/settings.json')).toBe('{}')
  expect(await tested.fakes.fs.read?.('/work/app/settings.json.meta')).toBe('metadata:\n  demo:\n    mode: review\n')
  expect((await fs.find('*')).map(({ path, metadata }) => [path, metadata['mode']])).toEqual([
    ['/work/app/lint.sh', 'build'],
    ['/work/app/settings.json', 'review'],
  ])
})

test('update reads the file again and runs the change again when the file changed before its write', async () => {
  const path = '/work/app/a.md'
  const { tested } = await started({ projectRoot: '/work/app', files: { [path]: skill('a', 'build') } })
  const seen: unknown[] = []

  await metadata.update(path, (entry) => {
    seen.push(entry)
    if (seen.length === 1) void tested.fakes.fs.write?.(path, skill('a', 'review'))
    return { ...(entry as object), draft: true }
  })

  expect(seen).toEqual([{ mode: 'build' }, { mode: 'review' }])
  expect(await metadata.read(path)).toEqual({ mode: 'review', draft: true })
})

test('a file cmod cannot read comes back with the line, read throws it, and cmod shows it once', async () => {
  const path = '/work/app/.claude/agents/broken.md'
  const { tested } = await started({ projectRoot: '/work/app', files: { [path]: '---\nmetadata: build\n---\n' } })
  const error = `${path} line 2: metadata holds a single value. Write a map of each mod's name to its value, such as metadata: { mymod: { key: value } }.`

  const [found] = await fs.find('.claude/agents/*.md')
  await fs.find('.claude/agents/*.md')

  expect(found).toEqual({ path, metadata: {}, data: {}, error })
  await expect(metadata.read(path)).rejects.toThrow(`demo: ${path} line 2:`)
  await tested.settle()
  expect(tested.shown.toasts.filter(({ description }) => description?.includes('line 2') === true)).toEqual([{ type: 'error', message: `Skips the metadata of ${path}`, description: error }])
})

test('find keeps the files it can read when a folder cannot be listed', async () => {
  const files = fakeFiles({ '/work/app/a/one.md': skill('one', 'build'), '/work/app/b/two.md': skill('two', 'review') })
  const { tested } = await started({ projectRoot: '/work/app' })
  Object.assign(tested.fakes.fs, files)
  tested.fakes.fs.list = async (path) => (path === '/work/app/b' ? Promise.reject(new Error("EACCES: permission denied, list '/work/app/b'")) : files.list(path))

  expect((await fs.find('**/*.md')).map(({ path }) => path)).toEqual(['/work/app/a/one.md'])
})

test('a file cmod cannot open comes back from find with its error, and read and update reject without writing', async () => {
  const path = '/work/app/a.md'
  const { tested } = await started({ projectRoot: '/work/app', files: { [path]: skill('a', 'build') } })
  const read = tested.fakes.fs.read
  tested.fakes.fs.read = async (file) => (file === path ? Promise.reject(new Error(`EACCES: permission denied, read '${path}'`)) : (read?.(file) ?? ''))
  const writes = countingWrites(tested)

  expect(await fs.find('*.md')).toEqual([{ path, metadata: {}, data: {}, error: `${path} EACCES: permission denied, read '${path}'` }])
  await expect(metadata.read(path)).rejects.toThrow(`EACCES: permission denied, read '${path}'`)
  await expect(metadata.update(path, () => ({ mode: 'review' }))).rejects.toThrow(`EACCES: permission denied, read '${path}'`)
  expect(writes()).toBe(0)
})

test('update writes a file outside the project', async () => {
  const { tested } = await started({ files: { '/test/home/notes/a.md': 'Body\n' } })

  await metadata.update('~/notes/a.md', () => ({ mode: 'build' }))

  expect(await tested.fakes.fs.read?.('/test/home/notes/a.md')).toBe('---\nmetadata:\n  demo:\n    mode: build\n---\nBody\n')
})
