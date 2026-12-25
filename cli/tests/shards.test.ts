import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openShards } from '../src/shards.js'

// Holds a week's file as SQLite does while it rebuilds the file's index after a crash. It takes another program, because one program's locks never stop its own.
const holdInRecovery = `
import fcntl, os, sqlite3, sys
db = sqlite3.connect(sys.argv[1], isolation_level=None)
db.execute('pragma journal_mode = wal')
db.execute('pragma user_version = 1')
shm = os.open(sys.argv[1] + '-shm', os.O_RDWR)
for byte in (120, 122):
    fcntl.lockf(shm, fcntl.LOCK_EX | fcntl.LOCK_NB, 1, byte)
os.pwrite(shm, bytes(96), 0)
print('held', flush=True)
sys.stdin.read()
`

test('a week whose file recovers after a crash counts as not moved yet, so a session still starts', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'cmod-test-'))
  const holder = Bun.spawn(['python3', '-I', '-c', holdInRecovery, join(folder, '2026-W01.sqlite')], { stdin: 'pipe', stdout: 'pipe' })
  await holder.stdout.getReader().read()
  const shards = openShards(folder, true)

  try {
    expect(shards.hasUnmoved(['2026-W01'])).toBe(true)
  } finally {
    shards.close()
    holder.kill()
    await rm(folder, { recursive: true })
  }
})
