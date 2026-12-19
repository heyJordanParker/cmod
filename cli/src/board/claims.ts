import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BoardClaim } from '@cmodjs/core/src/mod.js'
import { storeFolder } from '@cmodjs/core/src/records.js'
import { ifMissing } from '../files.js'
import { canonicalId } from './aliases.js'

const claimsFolder = () => join(storeFolder(process.env), 'board-claims')

const claimFileOf = (task: string, as: string | null) => join(claimsFolder(), `${createHash('sha256').update(JSON.stringify([task, as])).digest('hex').slice(0, 32)}.json`)

export const claimFile = (task: string, as: string | null) => claimFileOf(canonicalId(task), as)

export async function claimOf(task: string, as: string | null): Promise<{ readonly epoch: number; readonly token: string } | undefined> {
  const text = (await readFile(claimFile(task, as), 'utf8').catch(ifMissing(undefined))) ?? (await readFile(claimFileOf(task, as), 'utf8').catch(ifMissing(undefined)))
  if (text === undefined) return undefined
  const { epoch, token } = JSON.parse(text) as { readonly epoch: number; readonly token: string }
  return { epoch, token }
}

export async function heldClaim(task: string, as: string | null): Promise<{ readonly epoch: number; readonly token: string }> {
  return (await claimOf(task, as)) ?? Promise.reject(new Error(`You hold no claim on #${task} here: claim it with cmod board tasks claim ${task}.`))
}

export async function keepClaim(claim: BoardClaim, as: string | null) {
  await mkdir(claimsFolder(), { recursive: true, mode: 0o700 })
  await writeFile(claimFile(claim.task.id, as), JSON.stringify({ epoch: claim.epoch, token: claim.token, until: claim.until }), { mode: 0o600 })
}

export const dropClaim = (task: string, as: string | null) => Promise.all([rm(claimFile(task, as), { force: true }), rm(claimFileOf(task, as), { force: true })])
