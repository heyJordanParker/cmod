import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isInRunFolder, setEnvironment, startRunFolder } from './run-folder.js'

if (!isInRunFolder()) startRunFolder()

setEnvironment('HOME', mkdtempSync(join(tmpdir(), 'cmod-test-home-')))
for (const name of ['XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'CLAUDE_CONFIG_DIR']) setEnvironment(name, undefined)

for (const name of ['spawn', 'spawnSync'] as const) {
  const run = Bun[name] as (first: unknown, options?: object) => unknown
  Object.assign(Bun, { [name]: (first: unknown, options?: object) => (Array.isArray(first) ? run(first, { env: process.env, ...options }) : run({ env: process.env, ...(first as object) })) })
}
