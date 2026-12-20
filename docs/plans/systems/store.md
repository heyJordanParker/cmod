# Store (cmod)

Precedent: CouchDB's database, on SQLite, as Couchbase Lite runs it. Deviation: SQLite tables,
not CouchDB's files, for indexed reads: reading one thread took 0.25 ms from SQLite and 10 ms
from jsonl, and an insert took 32 µs against 26 µs for a jsonl append, measured on this Mac
with 20,000 entries.

## User problem

The Board, the session list and messages must read the same on every device that needs them,
and keep working on a device that is cut off. Today the Board is 1,315 jsonl files folded into
memory at every start, each thread held by one device, and the mail queue is a 162 MB table
that is never pruned.

## Primitives

```ts
export type Revision = { readonly edits: number; readonly hash: string }
export type Document<Body extends JsonValue = JsonValue> = {
  readonly id: string; readonly revision: Revision; readonly history: readonly Revision[]
  readonly isDeleted: boolean; readonly body: Body
}
export type Change = { readonly sequence: number; readonly document: Document }
export type Filter = (document: Document, to: Device) => boolean
```

```ts
export type Database = {
  readonly name: string; readonly isReplicated: boolean; readonly filter: Filter | null
  info(): Promise<{ readonly documents: number; readonly sequence: number }>
  changes(options: { readonly since?: number; readonly limit?: number }):
    Promise<readonly Change[]>
  onChange(listener: (change: Change) => void): Disposable
  revsDiff(have: readonly Document[]): Promise<readonly Document[]>
  bulkGet(wanted: readonly Document[]): Promise<readonly Document[]>
  bulkDocs(documents: readonly Document[]): Promise<void>
}
```

```ts
  conflicts(document: Document): Promise<readonly Document[]>
  getLocal(name: string): Promise<Document | null>
  putLocal(document: Document): Promise<void>
  setRevisionLimit(limit: number): Promise<void>
```

## Capabilities

- Keep named databases of documents on this device, each document with its revision history.
- Record every change in order, and send each one to listeners as it commits.
- Name, per database, which devices a document goes to, as a CouchDB design document's filter
  does. `mail` goes only to the receiving session's device.
- Let a replicator find what this device lacks, read documents with their history, and write
  another device's revisions exactly as they were.
- Keep each replicator's checkpoints, never copied.
- Pick one winner on every device by CouchDB's rule (most edits, then the highest hash), and
  keep the losing revisions for the owning system.
- Replicate deletes, and drop old revisions past a limit.

## Databases

- To every device: `board`, `sessions`, `mod:<name>` for a program's shared state.
- To the receiving device only: `mail`.
- Never replicated: telemetry, launches, terminals.
- One SQLite file per device, `cmod.sqlite` in the cmod store.

## API

```diff
+ 'cmod/Database', provided by cmod serve on every device
+   databases(), create({ name, isReplicated }), info(database)
+   get(database, id), all(database, { prefix }), put(database, { id, body, base, isDeleted })
+   changes(database, { since, limit, to }), revsDiff, bulkGet, bulkDocs, conflicts
+   getLocal, putLocal, setRevisionLimit
+   events: Change { database, sequence }
```

Deviations from the approved draft, each forced by the code:

- A filter is code, so it cannot cross an interface: the system that creates a database
  registers its filter inside `cmod serve`, and a replicator passes `to` to `changes`, as
  CouchDB runs a filter on the source.
- `get`, `all` and `put` are added: every system that owns a database writes and reads it,
  and `put` refuses a write on a stale revision, as CouchDB answers 409.
- Interface methods take the database's name until Extensions rebuilds primitives across
  interfaces.

## Migration

- Each device imports its jsonl Board files and inbox files into `board` once.
- `mail.sqlite`'s `sessions` table and its undelivered mail move into `sessions` and `mail`.

## Deleted

- The Board's jsonl files, thread holders and the 60-second takeover.
- cmod's copies of other devices, and the calls that fill them.
- The inbox split across devices.
- The mail queue table.

## Verification

- The same documents arriving in any order on three test devices fold to one winner on each.
- A deleted document replicates as deleted.
- A listener hears each change as it commits, and `changes({ since })` lists the same changes.
