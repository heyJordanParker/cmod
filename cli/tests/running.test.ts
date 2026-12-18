import { expect, test } from 'bun:test'
import { HarnessId, NativeId } from '@cmodjs/core/src/ids.js'
import { keptWhenListFailed, runningOf } from '../src/running.js'

const entry = (harness: string, id: string) => ({ native: { harness: HarnessId.parse(harness), id: NativeId.parse(id) }, pid: 1, startedAt: '2026-12-17T12:00:00.000Z', status: 'running' as const, hasBackgroundWork: false, isHosted: false, cwd: '/work' })

test("a harness whose list failed keeps the sessions it listed last, so an end still finds the foreground session's process", () => {
  const previous = runningOf([entry('claude-code', 'foreground-1'), entry('codex', 'codex-1')])
  const next = runningOf([entry('codex', 'codex-1')])

  expect(keptWhenListFailed(next, previous, true).map((each) => String(each.session))).toEqual(['codex-1', 'foreground-1'])
  expect(keptWhenListFailed(next, previous, false).map((each) => String(each.session))).toEqual(['codex-1'])
})
