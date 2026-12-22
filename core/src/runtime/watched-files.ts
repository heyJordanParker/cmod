import { isObject } from '../records.js'
import { ifMissing } from '../utils/paths.js'
import type { FileSystem } from './files.js'

export type FileChangeType = 'change' | 'add' | 'unlink'

export type FilesChange = { readonly root: string; readonly path: string; readonly type: FileChangeType } | { readonly root: string; readonly error: string }

export type Stamped = ReadonlyMap<string, { readonly isNew: boolean } | undefined>

export const watchedFilesLimit = 2000

const skippedFolders: readonly string[] = ['.git', 'node_modules']

export function watchedRoots(listeners: readonly { readonly matcher?: unknown }[]): readonly string[] {
  return [...new Set(listeners.flatMap(({ matcher }) => (isObject(matcher) && typeof matcher['root'] === 'string' ? [matcher['root']] : [])))].sort()
}

export function isUnder(path: string, root: string): boolean {
  return path === root || path.startsWith(root === '/' ? '/' : `${root}/`)
}

export function isWatchedUnder(path: string, root: string): boolean {
  return isUnder(path, root) && !path.slice(root.length).split('/').some((part) => skippedFolders.includes(part))
}

export function changesByRoot(changed: Stamped, roots: readonly string[]): FilesChange[] {
  return [...changed].flatMap(([path, stamp]) => roots.filter((root) => isUnder(path, root)).map((root): FilesChange => ({ root, path, type: stamp === undefined ? 'unlink' : stamp.isNew ? 'add' : 'change' })))
}

export function tooManyFiles(root: string): string {
  return `fs.onChange watches at most ${watchedFilesLimit} files, and ${root} holds more, so it stopped. Watch a smaller folder.`
}

export async function filesUnder(fs: Pick<FileSystem, 'stat' | 'list'>, root: string): Promise<{ readonly files: readonly string[]; readonly isCut: boolean }> {
  const files: string[] = []
  const visit = async (path: string): Promise<void> => {
    if (files.length > watchedFilesLimit) return
    const stat = await fs.stat(path).catch(ifMissing(undefined))
    if (stat === undefined) return
    if (stat.kind !== 'dir') return void files.push(path)
    for (const entry of await fs.list(path).catch(ifMissing([]))) if (!skippedFolders.includes(entry.name)) await visit(`${path === '/' ? '' : path}/${entry.name}`)
  }
  await visit(root)
  return { files: files.slice(0, watchedFilesLimit), isCut: files.length > watchedFilesLimit }
}
