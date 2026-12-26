import { lstat, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import type { FileSystem } from '@cmodjs/core/src/runtime/files.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'

export async function readText(path: string): Promise<string | undefined> {
  return Bun.file(path).text().catch(ifMissing(undefined))
}

export async function readLink(path: string): Promise<string | undefined> {
  return readlink(path).catch((error: NodeJS.ErrnoException) => (error.code === 'EINVAL' ? undefined : ifMissing(undefined)(error)))
}

export function ifMissing<Value>(value: Value): (error: NodeJS.ErrnoException) => Value {
  return (error) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR') return value
    throw error
  }
}

// A new temporary folder whose files somebody looks at after the command ends, so the next call of its kind deletes it, a day later.
export async function folderKeptForADay(kind: string, rest = ''): Promise<string> {
  const root = tmpdir()
  const dayAgo = Date.now() - 86_400_000
  for (const name of await readdir(root)) {
    if (!name.startsWith(kind)) continue
    const folder = join(root, name)
    const found = await lstat(folder).catch(ifMissing(undefined))
    if (found !== undefined && found.mtimeMs < dayAgo) await rm(folder, { recursive: true, force: true })
  }
  return mkdtemp(join(root, `${kind}${rest}`))
}

export async function listFiles(folder: string): Promise<string[]> {
  return (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() || entry.isSymbolicLink())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort()
}

export async function readJson(path: string): Promise<unknown> {
  const text = await readText(path)
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${messageOf(error)}`)
  }
}

export function home(): string {
  const value = process.env['HOME']
  if (!value) throw new Error('HOME is not set, so cmod cannot find Claude Code settings or ~/.local/bin. Set HOME.')
  return value
}

export function tilde(path: string): string {
  const value = process.env['HOME']
  return value && (path === value || path.startsWith(`${value}/`)) ? `~${path.slice(value.length)}` : path
}

export type WriteText = (path: string, text: string) => Promise<void>

export async function writeAtomically(path: string, text: string, { mode = 0o664 }: { mode?: number } = {}): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  await rm(temporary, { force: true })
  await writeFile(temporary, text, { mode, flag: 'wx' })
  await rename(temporary, path)
}

const kindOf = (entry: { isFile(): boolean; isDirectory(): boolean }) => (entry.isFile() ? 'file' : entry.isDirectory() ? 'dir' : 'other')

export const nodeFiles: FileSystem = {
  read: (path) => readFile(path, 'utf8'),
  write: async (path, text) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text)
  },
  list: async (path) =>
    Promise.all(
      (await readdir(path ?? process.cwd(), { withFileTypes: true })).map(async (entry) => {
        const found = await lstat(join(entry.parentPath, entry.name))
        return { name: entry.name, kind: kindOf(entry), size: found.size, mtimeMs: found.mtimeMs, isLink: entry.isSymbolicLink() }
      }),
    ),
  stat: async (path, options) => {
    const [found, linked] = await Promise.all([stat(path), lstat(path)])
    return { kind: kindOf(found), size: found.size, mtimeMs: found.mtimeMs, isLink: linked.isSymbolicLink(), ...(options?.resolve === true ? { realPath: await realpath(path) } : {}) }
  },
}

export function sameFolder(left: string, right: string): boolean {
  const real = (folder: string) => (existsSync(folder) ? realpathSync(folder) : resolve(folder))
  return real(left) === real(right)
}

export function indentation(text: string): { insertSpaces: boolean; tabSize: number; eol: string } {
  const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? '  '
  return { insertSpaces: !indent.startsWith('\t'), tabSize: indent.startsWith('\t') ? 1 : indent.length, eol: text.includes('\r\n') ? '\r\n' : '\n' }
}
