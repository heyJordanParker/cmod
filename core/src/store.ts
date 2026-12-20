import type { JsonValue } from './records.js'
import type { Device } from './session/context/turn/device.js'

export type Revision = { readonly edits: number; readonly hash: string }

export type Document<Body extends JsonValue = JsonValue> = {
  readonly id: string
  readonly revision: Revision
  readonly history: readonly Revision[]
  readonly isDeleted: boolean
  readonly body: Body
}

export type Change = { readonly sequence: number; readonly document: Document; readonly leaves?: readonly Revision[] }

export type DocumentWrite<Body extends JsonValue = JsonValue> = { readonly id: string; readonly body: Body; readonly base: Revision | null; readonly isDeleted?: boolean }

export type RevisionsOffered = { readonly id: string; readonly revisions: readonly Revision[] }

export type RevisionsMissing = { readonly id: string; readonly missing: readonly Revision[] }

export type DatabaseInfo = { readonly name: string; readonly isReplicated: boolean; readonly documents: number; readonly sequence: number }

export type Filter = (document: Document, to: Device) => boolean

export type ChangesOptions = { readonly since?: number; readonly limit?: number; readonly to?: Device; readonly prefix?: string; readonly style?: 'main_only' | 'all_docs' }

export class ConflictError extends Error {
  readonly document: string

  constructor(document: string) {
    super(`${document} changed since the revision this write names, so it keeps the newer revision. Read it again and write on top of it.`)
    this.document = document
  }
}

export function revisionText({ edits, hash }: Revision): string {
  return `${edits}-${hash}`
}

export function isSameRevision(one: Revision, other: Revision): boolean {
  return one.edits === other.edits && one.hash === other.hash
}

export function winsOver(one: Pick<Document, 'revision' | 'isDeleted'>, other: Pick<Document, 'revision' | 'isDeleted'>): boolean {
  if (one.isDeleted !== other.isDeleted) return !one.isDeleted
  if (one.revision.edits !== other.revision.edits) return one.revision.edits > other.revision.edits
  return one.revision.hash > other.revision.hash
}
