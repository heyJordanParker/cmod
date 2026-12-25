import { constants } from 'node:fs'
import { copyFile, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Database } from '../database.js'
import { ifMissing, readText } from '../files.js'
import { namedAccountOf, person } from './identity.js'
import { refuse } from './views.js'

export type Account = { readonly id: string; readonly kind: string; readonly name: string; readonly createdAt: string }

export type TestUser = { readonly name: string; readonly folder: string; readonly device: string; readonly createdAt: string; readonly isEmpty: boolean; readonly copied: number }

const testUserName = /^[a-z0-9][a-z0-9_-]{0,63}$/
const testUsersFolder = (store: string) => join(store, 'test-users')
const recordFile = 'account.json'
const pulled = 'pulled'

export function recordAccount(database: Database, id: string, createdAt: string): void {
  if (database.get(`account/${id}`) !== null) return
  const kind = id === person ? person : (namedAccountOf(id)?.kind ?? 'agent')
  database.put({ id: `account/${id}`, body: { id, kind, createdAt }, base: null })
}

export const recordedAccounts = (database: Database): Omit<Account, 'name'>[] => database.all<Omit<Account, 'name'>>({ prefix: 'account/' }).map((document) => document.body)

async function heldTestUser(store: string, name: string): Promise<TestUser | undefined> {
  const folder = join(testUsersFolder(store), name)
  const held = testUserName.test(name) ? await readText(join(folder, recordFile)) : undefined
  return held === undefined ? undefined : { ...(JSON.parse(held) as Omit<TestUser, 'name' | 'folder'>), name, folder }
}

export async function testUserNamed(store: string, name: string): Promise<TestUser> {
  return (await heldTestUser(store, name)) ?? refuse('account_not_found', 404, `there is no test user named ${name}: cmod board accounts create ${name} makes one`)
}

export async function testUsers(store: string): Promise<TestUser[]> {
  const names = await readdir(testUsersFolder(store)).catch(ifMissing<string[]>([]))
  return (await Promise.all(names.map((name) => heldTestUser(store, name)))).flatMap((user) => user ?? [])
}

export async function createTestUser(store: string, real: Database, name: string, options: { readonly isEmpty: boolean; readonly createdAt: string }): Promise<void> {
  if (!testUserName.test(name)) return refuse('invalid_request', 400, `name: 1 to 64 lowercase letters, digits, - and _, got: ${name}`)
  if ((await heldTestUser(store, name)) !== undefined) return refuse('account_exists', 409, `a test user named ${name} exists`)
  const folder = join(testUsersFolder(store), name)
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder, { recursive: true })
  const copied = options.isEmpty ? 0 : real.info().sequence
  if (!options.isEmpty) for (const file of ['cmod.sqlite', 'cmod.sqlite-wal']) await copyFile(join(store, file), join(folder, file), constants.COPYFILE_FICLONE).catch(ifMissing(undefined))
  await writeFile(join(folder, recordFile), JSON.stringify({ device: crypto.randomUUID().replaceAll('-', ''), createdAt: options.createdAt, isEmpty: options.isEmpty, copied }))
}

export const deleteTestUser = (user: TestUser): Promise<void> => rm(user.folder, { recursive: true, force: true })

export function pullBoard(real: Database, test: Database, copied: number): void {
  const since = Number(test.getLocal(pulled) ?? copied)
  const upTo = real.info().sequence
  if (upTo === since) return
  const offered = real.changes({ since }).flatMap(({ document }) => (document.id.startsWith('r/') ? [] : [{ id: document.id, revisions: [document.revision] }]))
  test.bulkDocs(real.bulkGet(test.revsDiff(offered).flatMap(({ id, missing }) => missing.map((revision) => ({ id, revision })))))
  test.putLocal(pulled, upTo)
}
