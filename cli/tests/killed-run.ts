import { cmod, temporaryHome } from './cmod.js'

// The test run of tests/test-run.test.ts: it starts a cmod serve through a command and waits to be killed.
const home = await temporaryHome()
await cmod(home, 'list', '--json')
console.log(home)
await Bun.sleep(60_000)
