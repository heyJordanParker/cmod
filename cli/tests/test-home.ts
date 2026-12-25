import { afterAll } from 'bun:test'
import { dlopen } from 'bun:ffi'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Bun keeps the environment it started with for homedir(), for a worker, and for Bun.spawn without env, so an assignment to process.env alone leaves them in the real home.
const libc = dlopen(process.platform === 'darwin' ? 'libSystem.B.dylib' : 'libc.so.6', {
  setenv: { args: ['cstring', 'cstring', 'i32'], returns: 'i32' },
  unsetenv: { args: ['cstring'], returns: 'i32' },
})
const text = (value: string) => Buffer.from(`${value}\0`)

const home = mkdtempSync(join(tmpdir(), 'cmod-test-home-'))
process.env['HOME'] = home
libc.symbols.setenv(text('HOME'), text(home), 1)
for (const name of ['XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'CLAUDE_CONFIG_DIR']) {
  delete process.env[name]
  libc.symbols.unsetenv(text(name))
}

for (const name of ['spawn', 'spawnSync'] as const) {
  const run = Bun[name] as (first: unknown, options?: object) => unknown
  Object.assign(Bun, { [name]: (first: unknown, options?: object) => (Array.isArray(first) ? run(first, { env: process.env, ...options }) : run({ env: process.env, ...(first as object) })) })
}

afterAll(() => rmSync(home, { recursive: true, force: true }))
