import type { SessionId } from '@cmodjs/core/src/ids.js'
import type { SessionDevice } from '@cmodjs/core/src/runtime/interfaces.js'
import { ConflictError } from '@cmodjs/core/src/store.js'
import type { Database } from './database.js'

export const sessionsDatabase = 'sessions'

export type SessionRecord = { readonly device?: SessionDevice; readonly agentType?: string }

export function sessionRecords(database: Database) {
  const read = (session: SessionId) => database.get(session)
  const recordOf = (session: SessionId) => (read(session)?.body ?? {}) as SessionRecord
  const change = (session: SessionId, edit: (record: SessionRecord) => SessionRecord) => {
    for (;;) {
      const found = read(session)
      try {
        database.put({ id: session, body: edit((found?.body ?? {}) as SessionRecord), base: found?.revision ?? null })
        return
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error
      }
    }
  }
  return {
    ranOn: (session: SessionId): SessionDevice | undefined => recordOf(session).device,
    ran(session: SessionId, device: SessionDevice): void {
      if (recordOf(session).device?.id !== device.id) change(session, (record) => ({ ...record, device: { id: device.id, name: device.name } }))
    },
    agentTypeOf: (session: SessionId): string | undefined => recordOf(session).agentType,
    chooseAgentType(session: SessionId, agentType: string): void {
      if (recordOf(session).agentType !== agentType) change(session, (record) => ({ ...record, agentType }))
    },
    forget(session: SessionId): void {
      const found = read(session)
      if (found !== null) database.put({ id: session, body: {}, base: found.revision, isDeleted: true })
    },
  }
}
