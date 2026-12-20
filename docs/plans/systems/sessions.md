# Sessions (cmod)

Precedent: Docker Engine, kept (`cli/src/harness/Precedent.md`). `cmod serve` is `dockerd`, and
the `cmod-claude-code` harness is the OCI runtime.

## User problem

Jordan starts, sees, messages and ends agents on any device, and no message to an agent is lost.
Today a sleeping session on this device cannot wake while any sessions provider fails to answer
(`runnerElsewhere`), mail is dropped after 10 minutes, and a session's agent is read from four
places that disagree.

## Primitives

`Session`, `Device` and `SessionData` exist. New:

```ts
export type Mail = {
  readonly from: Actor; readonly to: Session; readonly text: string
  readonly sentAt: Date; readonly deliveredAt: Date | null
}
export type SessionExport = {
  readonly session: Session; readonly path: string; readonly at: Date
}
```

## Capabilities

- Start, open, end, restart, compact and delete this device's sessions, each with its agent's
  roles.
- Keep each session's `SessionData` in `sessions`, with its agent and fork source; every wake,
  restart and move reads them from there. Its `device` is the device that last ran a turn.
- Deliver each `Mail` to a session on this device and mark it delivered. An undelivered `Mail`
  is never dropped. Delivered mail is deleted a day after delivery, because the transcript
  holds the message.
- Export what a resume reads (28.4 MB measured, against 2.1 GB for every file), or every file
  with `isAll`; `after` copies only what changed. Import an export.
- A session's agent, title, model and effort change only through `update`; the harness reads
  them at every launch.
- Act on another device's session through the same `Session` method, carried by Extensions; it
  fails while that device is unreachable.

## API

```diff
- move(options: { device: string; cwd?: string }): Promise<{ session: SessionId }>
+ move(options: { to: Device }): Promise<void>
- send(message): Promise<SendReceipt>
+ send(message): Promise<Mail>
+ export(options: { to: string; after?: SessionExport; isAll?: boolean }):
+   Promise<SessionExport>
```

```diff
  cmod/Sessions
- export(session: string, to: { path: string; since?: string }): { cursor: string }
+ export(session: Session, options: { to: string; after?: SessionExport; isAll?: boolean }):
+   SessionExport
```

## Migration

Each session's agent and fork source are read once from its transcript into its record.

## Deleted

- `runnerElsewhere`, `ownerHere`, and the provider route of `unheldRoute`.
- The 10-minute mail drop and its bounce.
- The choices table, `chosenFor`'s four sources.
- cmod's fork-based move.
- `SendReceipt`.

## Verification

- With every sessions provider failing, a sleeping session on this device wakes for its mail.
- A mail to a session whose device is off for three days (fake clock) is delivered when the
  device returns, and no mail is bounced.
- A session's agent survives `update`, restart and wake with one value.
- `export` without `isAll` copies only the active transcript.
