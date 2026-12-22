import { expect, jest, test } from 'bun:test'
import { mkdir, mkdtemp, readdir, truncate, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ifMissing } from '../src/files.js'
import { busyScanMs, observe, quietScanMs, watchLiveMs } from '../src/observer.js'

async function watchedRoots(count: number, filesEach: number): Promise<{ readonly roots: string[]; readonly files: string[] }> {
  const home = await mkdtemp(join(tmpdir(), 'observe-'))
  const roots = Array.from({ length: count }, (_, each) => join(home, `root-${each}`))
  const files = roots.flatMap((root) => Array.from({ length: filesEach }, (_, each) => join(root, `file-${each}.txt`)))
  for (const root of roots) await mkdir(root)
  for (const file of files) await writeFile(file, 'first')
  return { roots, files }
}

test('rewriting one watched file ten times reports each rewrite, ends on the last write, and lists no root again, though one look catches a write half done', async () => {
  const { roots, files } = await watchedRoots(20, 10)
  const target = files[42] ?? ''
  let lists = 0
  const heard: { readonly path: string; readonly size: number | undefined }[] = []
  let onHeard: (size: number | undefined) => void = () => undefined
  const observer = observe({
    folders: () => roots,
    isRecursive: true,
    list: async () => {
      lists += 1
      return files
    },
    onChange: (changed) => {
      for (const [path, stamp] of changed) heard.push({ path, size: stamp?.size })
      onHeard(heard.at(-1)?.size)
    },
    report: (error) => {
      throw error
    },
  })
  await observer.look()
  await Bun.sleep(watchLiveMs + 2 * busyScanMs)
  const listedBefore = lists

  for (let each = 1; each <= 10; each += 1) {
    if (each === 5) {
      const isTruncated = new Promise<void>((resolve) => (onHeard = (size) => void (size === 0 && resolve())))
      await truncate(target, 0)
      await isTruncated
    }
    const isHeard = new Promise<void>((resolve) => (onHeard = (size) => void (size === each && resolve())))
    await writeFile(target, 'x'.repeat(each))
    await isHeard
  }
  observer.close()

  expect({ listed: lists - listedBefore, paths: [...new Set(heard.map(({ path }) => path))], last: heard.at(-1)?.size, reports: heard.length >= 10 }).toEqual({ listed: 0, paths: [target], last: 10, reports: true })
}, 12 * busyScanMs * 2)

test('a watched folder whose name starts another watched folder\'s name hears no event of the other and lists no root, though one look catches a write half done', async () => {
  const home = await mkdtemp(join(tmpdir(), 'observe-'))
  const roots = [join(home, 'root-1'), join(home, 'root-10')]
  for (const root of roots) await mkdir(root)
  const target = join(roots[1] ?? '', 'file-0.txt')
  await writeFile(target, 'first')
  let lists = 0
  const heard: { readonly path: string; readonly size: number | undefined }[] = []
  let onHeard: (size: number | undefined) => void = () => undefined
  const observer = observe({
    folders: () => roots,
    isRecursive: true,
    list: async () => {
      lists += 1
      return [target]
    },
    onChange: (changed) => {
      for (const [path, stamp] of changed) heard.push({ path, size: stamp?.size })
      onHeard(heard.at(-1)?.size)
    },
    report: (error) => {
      throw error
    },
  })
  await observer.look()
  await Bun.sleep(watchLiveMs + 2 * busyScanMs)
  const listedBefore = lists

  for (let each = 1; each <= 3; each += 1) {
    const isHeard = new Promise<void>((resolve) => (onHeard = (size) => void (size === each && resolve())))
    await writeFile(target, 'x'.repeat(each))
    await isHeard
  }
  await observer.settled()
  observer.close()

  expect({ listed: lists - listedBefore, paths: [...new Set(heard.map(({ path }) => path))], last: heard.at(-1)?.size, reports: heard.length >= 3 }).toEqual({ listed: 0, paths: [target], last: 3, reports: true })
})

test('a file created where no file event reaches cmod is reported within quietScanMs', async () => {
  const { roots } = await watchedRoots(1, 2)
  const root = roots[0] ?? ''
  jest.useFakeTimers({ now: Date.parse('2026-12-14T19:00:00.000Z') })
  const heard: { readonly path: string; readonly isNew: boolean | undefined }[] = []
  const observer = observe({
    folders: () => [],
    isRecursive: true,
    list: async () => (await readdir(root)).map((name) => join(root, name)),
    onChange: (changed) => {
      for (const [path, stamp] of changed) heard.push({ path, isNew: stamp?.isNew })
    },
    report: (error) => {
      throw error
    },
  })
  try {
    await observer.look()
    await writeFile(join(root, 'new.txt'), 'new')
    for (let waited = 0; waited < quietScanMs && heard.length === 0; waited += busyScanMs) {
      jest.advanceTimersByTime(busyScanMs)
      await observer.settled()
    }
  } finally {
    observer.close()
    jest.useRealTimers()
  }

  expect(heard).toEqual([{ path: join(root, 'new.txt'), isNew: true }])
})

test('a file the list names before it exists is reported at the next busy look once it appears, though no file event reaches cmod', async () => {
  const { roots } = await watchedRoots(1, 0)
  const expected = join(roots[0] ?? '', 'session.jsonl')
  jest.useFakeTimers({ now: Date.parse('2026-12-15T09:00:00.000Z') })
  const heard: { readonly path: string; readonly isNew: boolean | undefined }[] = []
  const observer = observe({
    folders: () => [],
    isRecursive: false,
    list: async () => [expected],
    onChange: (changed) => {
      for (const [path, stamp] of changed) heard.push({ path, isNew: stamp?.isNew })
    },
    report: (error) => {
      throw error
    },
  })
  try {
    await observer.look()
    await writeFile(expected, 'first line')
    jest.advanceTimersByTime(busyScanMs)
    await observer.settled()
  } finally {
    observer.close()
    jest.useRealTimers()
  }

  expect(heard).toEqual([{ path: expected, isNew: true }])
})

test('a watched folder that does not exist yet is listed again at each busy look, so a file made in it is reported though no event reaches cmod', async () => {
  const { roots } = await watchedRoots(1, 0)
  const folder = join(roots[0] ?? '', 'sessions')
  jest.useFakeTimers({ now: Date.parse('2026-12-15T10:00:00.000Z') })
  const heard: { readonly path: string; readonly isNew: boolean | undefined }[] = []
  const observer = observe({
    folders: () => [folder],
    isRecursive: false,
    list: async () => (await readdir(folder).catch(ifMissing([] as string[]))).map((name) => join(folder, name)),
    onChange: (changed) => {
      for (const [path, stamp] of changed) heard.push({ path, isNew: stamp?.isNew })
    },
    report: (error) => {
      throw error
    },
  })
  try {
    await observer.look()
    await mkdir(folder)
    await writeFile(join(folder, '1.json'), '{}')
    jest.advanceTimersByTime(busyScanMs)
    await observer.settled()
  } finally {
    observer.close()
    jest.useRealTimers()
  }

  expect(heard).toEqual([{ path: join(folder, '1.json'), isNew: true }])
})

test('a file written just after a watch was set is reported within 8 s, though the watch is not live yet and hears nothing of it', async () => {
  const home = await mkdtemp(join(tmpdir(), 'observe-'))
  const heardBy = await Promise.all(
    Array.from({ length: 16 }, async (_, each) => {
      const root = join(home, `root-${each}`)
      await mkdir(root)
      const heard = { isHeard: false }
      const observer = observe({
        folders: () => [root],
        isRecursive: false,
        list: async () => (await readdir(root)).map((name) => join(root, name)),
        onChange: () => void (heard.isHeard = true),
        report: (error) => {
          throw error
        },
      })
      await observer.look()
      await writeFile(join(root, 'new.txt'), 'new')
      for (let waited = 0; waited < 8000 && !heard.isHeard; waited += 50) await Bun.sleep(50)
      observer.close()
      return heard.isHeard
    }),
  )

  expect(heardBy.filter((isHeard) => !isHeard).length).toBe(0)
}, 20_000)

test('a watched folder whose files stay the same is looked at only for its sweep, so 500 watched files cost nothing between sweeps', async () => {
  const { roots, files } = await watchedRoots(5, 100)
  const observer = observe({ folders: () => roots, isRecursive: true, list: async () => files, onChange: () => undefined, report: (error) => { throw error } })
  await observer.look()
  await Bun.sleep(watchLiveMs + 2 * busyScanMs)
  await writeFile(files[7] ?? '', 'second')
  await Bun.sleep(busyScanMs)
  observer.work()

  await Bun.sleep(3 * busyScanMs)
  const { looks } = observer.work()
  observer.close()

  expect(looks).toBe(0)
})

test('a new file the watcher may not list, and a change of a folder it already lists, list no folder again', async () => {
  const { roots, files } = await watchedRoots(2, 3)
  const root = roots[0] ?? ''
  let lists = 0
  const observer = observe({ folders: () => roots, isRecursive: true, mayList: (path) => !path.includes('.git'), list: async () => { lists += 1; return files }, onChange: () => undefined, report: (error) => { throw error } })
  await observer.look()
  await Bun.sleep(watchLiveMs + 2 * busyScanMs)
  const listedBefore = lists

  await mkdir(join(root, '.git'))
  await writeFile(join(root, '.git', 'index'), 'x')
  await utimes(root, new Date(), new Date())
  await Bun.sleep(3 * busyScanMs)
  observer.close()

  expect(lists - listedBefore).toBe(0)
})
