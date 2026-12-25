import { expect, test } from 'bun:test'
import { SessionId } from '@cmodjs/core/src/ids.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { startingHere } from '../src/lookup.js'

const listed = (...ids: string[]) => async () => ids.map((id) => ({ id: SessionId.parse(id), title: 'probe' }) as unknown as SessionData)

const held = (...ids: string[]) => async () => ids

test("an 8-character prefix finds a running session that has no transcript yet, through the sessions cmod serve lists", async () => {
  const first = 'deadbeef-0000-4000-8000-000000000000'

  expect(await startingHere('deadbeef', listed(first), undefined, held())).toBe(SessionId.parse(first))
  await expect(startingHere('deadbeef', listed(), undefined, held())).rejects.toThrow('no session id starts with deadbeef')
  await expect(startingHere('deadbeef', listed(first, 'deadbeef-1111-4000-8000-000000000000'), undefined, held())).rejects.toThrow('2 sessions start with deadbeef')
})

test('an 8-character prefix finds a session the adapter holds and the first index has not read yet', async () => {
  const unread = 'f0648489-b7a5-408f-b283-083ecf86ea39'

  expect(await startingHere('f0648489', listed(), undefined, held(unread, 'a1111111-b7a5-408f-b283-083ecf86ea39'))).toBe(SessionId.parse(unread))
  await expect(startingHere('f0648489', listed(), undefined, held(unread, 'f0648489-0000-408f-b283-083ecf86ea39'))).rejects.toThrow('2 sessions start with f0648489')
})
