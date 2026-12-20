# Network, Sync, Move and Backup (anyhost)

anyhost owns these four systems whole, on the tools cmod provides: `cmod/Database`,
`cmod/Sessions` export, import, release and open, and the `cmod/Devices` interface it
implements. anyhost confirmed the split is sufficient (mail 52232 and its answer to 52261).

## Network

Precedent: Tailscale. The relay finds devices and forwards only between two devices with no
direct path; each device keeps its last known addresses, so a direct connection keeps working
while the relay is down.

```diff
- devices(): { id: string; name: string; address?: string }[]
+ devices(): Promise<readonly Device[]>
- send(device: string, message: unknown): void
+ send(to: Device, message: RpcMessage): Promise<void>
+ add(target: SshTarget): Promise<Device>
+ remove(device: Device): Promise<void>
- 'anyhost/Machines'
```

Events: `Change { device: Device }`, `Message { from: Device; message: RpcMessage }`.

## Sync

Precedent: CouchDB's replicator. Every online device replicates each replicated `Database`
directly with every other, no hub, each database's filter deciding where its documents go; an
off device catches up from its checkpoints. anyhost's marks, pins, tags, rules, project names
and preferences move into `mod:anyhost`.

Deleted: the claims table, `shared.json`, the key-value files in R2, anyhost's copy of cmod's
Board.

## Move

Precedent: Dropbox. `move(session, to)` takes the export from the session's device when it is
reachable and from Backup when it is not, imports it on the target and opens it there. A turn
run on two devices becomes `<title> (conflicted copy from <device>)`.

```diff
+ 'cmod/Move': move(session: Session, to: Device): Promise<void>
```

## Backup

Precedent: restic. Each session's transcripts are snapshotted to R2, tagged with its roles, and
kept for `metadata('anyhost').backup.keep`. Backup gives Move a session whose device is off,
and answers transcript reads for an off device.

Deleted: the "does it have a parent" check.

## Verification

- With the relay refused, two devices on the tailnet still replicate `board`.
- Moving a session whose device is off restores it from Backup on the target.
- A session whose roles set `backup.keep: 7d` has no snapshot older than 7 days.
