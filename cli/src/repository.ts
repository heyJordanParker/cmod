import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { ifMissing } from '@cmodjs/core/src/utils/paths.js'
import { home } from './files.js'

export type Repository = { readonly repository: string; readonly repositoryUrl: string; readonly root?: string }

const keptMs = 15 * 60_000

const unkeptMs = 60_000

const credentialSchemes = new Set(['http:', 'https:', 'git:'])

export function repositoryOf(url: string): Repository | undefined {
  const scp = url.includes('://') ? null : /^(?:[^@/:]+@)?([^/:]+):(.+)$/.exec(url)
  if (scp !== null) return keyOf(url, scp[1] ?? '', scp[2] ?? '')
  const parsed = URL.canParse(url) ? new URL(url) : undefined
  if (parsed === undefined || parsed.hostname === '') return undefined
  parsed.password = ''
  if (credentialSchemes.has(parsed.protocol)) parsed.username = ''
  return keyOf(parsed.toString(), parsed.hostname, parsed.pathname)
}

function keyOf(repositoryUrl: string, host: string, path: string): Repository | undefined {
  const name = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')
  if (name.split('/').length < 2 || name.split('/').some((part) => part === '')) return undefined
  return { repository: `${host}/${name}`.toLowerCase(), repositoryUrl }
}

const guardedFolders = ['Desktop', 'Documents', 'Downloads', 'Library/Mobile Documents', 'Library/Containers', 'Library/Group Containers', '.Trash']

export function isGuarded(folder: string): boolean {
  if (process.platform !== 'darwin') return false
  const inside = (root: string) => folder === root || folder.startsWith(`${root}${sep}`)
  return guardedFolders.some((name) => inside(join(home(), name))) || inside('/Volumes') || inside('/home')
}

async function ran(folder: string, args: string[]): Promise<string | undefined> {
  const spawned = Bun.spawn(['git', '-C', folder, ...args], { stdout: 'pipe', stderr: 'ignore', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
  const [text, exitCode] = await Promise.all([new Response(spawned.stdout).text(), spawned.exited])
  return exitCode === 0 ? text.trim() : undefined
}

const git = (folder: string, ...args: string[]): Promise<string | undefined> => ran(folder, args).catch(ifMissing(undefined))

type Looked = { readonly at: number; readonly found: Repository | undefined }

const looked = new Map<string, Looked>()

const looking = new Map<string, Promise<Repository | undefined>>()

const isFresh = (known: Looked) => Date.now() - known.at < (known.found === undefined ? unkeptMs : keptMs)

export function cachedRepository(folder: string): Looked | undefined {
  if (folder === '') return { at: Date.now(), found: undefined }
  if (isGuarded(folder)) return undefined
  const known = looked.get(folder)
  if (known === undefined || !isFresh(known)) void lookupRepository(folder)
  return known
}

export async function isSameProject(one: string, other: string): Promise<boolean> {
  if (one === other) return true
  const [first, second] = await Promise.all([one, other].map((folder) => git(folder, 'rev-parse', '--path-format=absolute', '--git-common-dir')))
  return first !== undefined && first === second
}

export function lookupRepository(folder: string): Promise<Repository | undefined> {
  if (folder === '' || isGuarded(folder)) return Promise.resolve(undefined)
  const known = looked.get(folder)
  if (known !== undefined && isFresh(known)) return Promise.resolve(known.found)
  const running = looking.get(folder)
  if (running !== undefined) return running
  const lookup = (existsSync(folder) ? presentRepository(folder) : goneRepository(folder))
    .then((found) => {
      looked.set(folder, { at: Date.now(), found })
      return found
    })
    .finally(() => looking.delete(folder))
  looking.set(folder, lookup)
  return lookup
}

async function presentRepository(folder: string): Promise<Repository | undefined> {
  const [isWorkTree, isBare] = ((await git(folder, 'rev-parse', '--is-inside-work-tree', '--is-bare-repository')) ?? '').split('\n')
  if (isWorkTree !== 'true' && isBare !== 'true') return undefined
  const url = await git(folder, 'config', '--get', 'remote.origin.url')
  const found = url === undefined || url === '' ? undefined : repositoryOf(url)
  const root = found === undefined || isWorkTree !== 'true' ? undefined : await git(folder, 'rev-parse', '--show-toplevel')
  return found === undefined ? undefined : { ...found, ...(root === undefined ? {} : { root }) }
}

async function goneRepository(gone: string): Promise<Repository | undefined> {
  const placed = await goneRoot(gone)
  if (placed === undefined) return undefined
  const found = await lookupRepository(placed.ancestor)
  return found === undefined ? undefined : { ...found, root: placed.root }
}

async function goneRoot(gone: string): Promise<{ readonly ancestor: string; readonly root: string } | undefined> {
  const remainder: string[] = []
  let ancestor = gone
  while (!isGuarded(ancestor) && !existsSync(ancestor)) {
    const parent = dirname(ancestor)
    if (parent === ancestor) return undefined
    remainder.unshift(basename(ancestor))
    ancestor = parent
  }
  if (isGuarded(ancestor)) return undefined
  const path = join(realpathSync(ancestor), ...remainder)
  const worktrees = ((await git(ancestor, 'worktree', 'list', '--porcelain')) ?? '').split('\n\n')
  if (worktrees.some((block) => block.split('\n').includes(`worktree ${path}`) && block.split('\n').some((line) => line.startsWith('prunable')))) return { ancestor, root: path }
  const top = await git(ancestor, 'rev-parse', '--show-toplevel')
  const inside = top === undefined ? '' : relative(top, path)
  if (top === undefined || inside === '' || inside.startsWith('..')) return undefined
  return ((await git(top, 'ls-files', '--', inside)) ?? '') === '' ? undefined : { ancestor, root: top }
}

export async function checkoutRootOf(folder: string): Promise<string | undefined> {
  if (folder === '') return undefined
  if (isGuarded(folder)) return folder
  if (!existsSync(folder)) return (await goneRoot(folder))?.root ?? folder
  return (await git(folder, 'rev-parse', '--show-toplevel')) ?? folder
}

export async function findCheckout(folders: readonly string[]): Promise<string | undefined> {
  for (const folder of folders) if (!isGuarded(folder) && existsSync(folder) && (await git(folder, 'rev-parse', '--is-inside-work-tree')) === 'true') return folder
  return undefined
}
