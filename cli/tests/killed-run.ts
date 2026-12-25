import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { storeFolder } from '@cmodjs/core/src/records.js'
import { capture } from '../src/process.js'
import { cmod, temporaryHome } from './cmod.js'

const [step] = process.argv.slice(2)
const home = await temporaryHome()
if (step === 'ends') {
  console.log(home)
  process.exit()
}
if (step === 'before-the-lock') {
  const lock = join(storeFolder({ HOME: home }), 'serve.lock')
  await mkdir(lock, { recursive: true })
  await capture(['mkfifo', join(lock, '999999999')])
  console.log(home)
}
await cmod(home, 'list', '--json')
if (step === undefined) console.log(home)
await Bun.sleep(60_000)
