import { afterAll, afterEach, expect, test } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionId } from '@cmodjs/core/src/ids.js'
import { hasTranscript, projectsFolder } from '../src/history.js'

const config = mkdtempSync(join(tmpdir(), 'cmod-transcripts-'))
const savedConfig = process.env['CLAUDE_CONFIG_DIR']
process.env['CLAUDE_CONFIG_DIR'] = config
const projects = projectsFolder()
const session = SessionId.parse('0a1b2c3d-0000-4000-8000-000000000001')

const write = (folder: string) => {
  mkdirSync(join(projects, folder), { recursive: true })
  writeFileSync(join(projects, folder, `${session}.jsonl`), '{}\n')
}

afterEach(() => {
  chmodSync(projects, 0o755)
  rmSync(projects, { recursive: true, force: true })
  mkdirSync(projects, { recursive: true })
})

afterAll(() => {
  if (savedConfig === undefined) delete process.env['CLAUDE_CONFIG_DIR']
  else process.env['CLAUDE_CONFIG_DIR'] = savedConfig
  rmSync(config, { recursive: true, force: true })
})

mkdirSync(projects, { recursive: true })

test('a transcript is found again where it was found, with no folder listed', () => {
  write('-work-one')
  const first = hasTranscript(session, '/elsewhere')
  chmodSync(projects, 0o111)

  expect([first, hasTranscript(session, '/elsewhere')]).toEqual([true, true])
})

test('a transcript written after a no is found by the next ask, one that moved is found in its new folder, and one that was deleted is gone at once', () => {
  const none = hasTranscript(session, '/elsewhere')
  write('-work-one')
  const written = hasTranscript(session, '/elsewhere')
  mkdirSync(join(projects, '-work-two'))
  renameSync(join(projects, '-work-one', `${session}.jsonl`), join(projects, '-work-two', `${session}.jsonl`))
  const moved = hasTranscript(session, '/elsewhere')
  rmSync(join(projects, '-work-two', `${session}.jsonl`))

  expect([none, written, moved, hasTranscript(session, '/elsewhere')]).toEqual([false, true, true, false])
})
