import { expect, test } from 'bun:test'
import { SessionId } from '@cmodjs/core/src/ids.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { startingHere } from '../src/lookup.js'

const listed = (...ids: string[]) => async () => ids.map((id) => ({ id: SessionId.parse(id), title: 'probe' }) as unknown as SessionData)

test("an 8-character prefix finds a running session that has no transcript yet, through the sessions cmod serve lists", async () => {
  const first = 'deadbeef-0000-4000-8000-000000000000'

  expect(await startingHere('deadbeef', listed(first))).toBe(SessionId.parse(first))
  await expect(startingHere('deadbeef', listed())).rejects.toThrow('no session id starts with deadbeef')
  await expect(startingHere('deadbeef', listed(first, 'deadbeef-1111-4000-8000-000000000000'))).rejects.toThrow('2 sessions start with deadbeef')
})
