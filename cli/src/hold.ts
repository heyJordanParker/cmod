import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { heldCmodPath, isAtLeast, programPath, storeFolder } from '@cmodjs/core/src/records.js'
import { cmodPluginName } from '@cmodjs/core/src/runtime/dependencies.js'
import { version as ownVersion } from '../package.json'
import { writeAtomically } from './files.js'
import { indexVersion } from './history.js'
import { capture } from './process.js'
import { downloadBuild, releaseDownloads } from './program.js'
import type { Progress } from './progress.js'
import { shardVersion } from './shards.js'
import { markStoreChanged } from './store.js'

const oldestHeldCmod = '34.2.0'

const cmodReleases = releaseDownloads('https://github.com/heyJordanParker/cmod')

export async function holdCmod(version: string, progress: Progress): Promise<number> {
  if (!isAtLeast(version, oldestHeldCmod)) throw new Error(`cmod ${version} ends itself when it sees a newer cmod, so this computer cannot run it. The oldest version it can go back to is ${oldestHeldCmod}.`)
  const store = storeFolder(process.env)
  const program = programPath(store, cmodPluginName, version)
  progress.step(`Downloading cmod ${version}`)
  const isDownloaded = existsSync(program) && (await capture([program, '--version'])).stdout.trim() === version
  if (!isDownloaded) await downloadBuild(`${process.env['CMOD_DIST_SERVER'] || cmodReleases}/v${version}`, cmodPluginName, program, (file) => `cmod's v${version} release has no ${file}.`)
  const reads = JSON.parse((await capture([program, 'index-version'])).stdout) as { readonly history: number; readonly shards: number }
  if (reads.history < indexVersion || reads.shards < shardVersion) {
    throw new Error(`cmod ${version} reads conversation index version ${reads.history}, and cmod ${ownVersion} writes version ${indexVersion}, so cmod ${version} cannot read the index. Choose a later version.`)
  }
  await writeAtomically(heldCmodPath(store), `${version}\n`)
  await markStoreChanged('plugins')
  progress.succeed(`cmod ${version} runs on this computer until cmod update cmod.`)
  return 0
}

export async function releaseHeldCmod(): Promise<void> {
  const held = heldCmodPath(storeFolder(process.env))
  if (!existsSync(held)) return
  await rm(held, { force: true })
  await markStoreChanged('plugins')
}
