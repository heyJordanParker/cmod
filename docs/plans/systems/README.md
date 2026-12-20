# Ten systems, each with one owner and one precedent

Approved by Jordan on 2026-12-20, after the review that began with the relay outage in Board
thread th_b63knez6ij4m. Each system has its own file in this folder, holding its user problem,
primitives, capabilities, API changes, migration and deletions.

## Problem

On 2026-12-20 anyhost's relay ran out of Cloudflare's daily database reads at 03:53Z. For the
rest of the day no sleeping session on any machine could wake, open or end, mail to sleeping
agents was dropped after 10 minutes, and both cmod builders stopped. Local work waited on a
remote answer.

The cause is the architecture. Cross-device cmod mixes four systems, none of them a sync
system: VS Code Remote Development (a write is a call to the device that holds the thing,
`onHolder`, `runnerElsewhere`), a Kubernetes informer (copies of other devices filled by a call
that waits up to 10 s), Vercel Board split per device (an inbox spread across devices, so read
marks come back), and cmod's own 60-second lease takeover. anyhost keeps a second record of
where a session runs, a second sync system and a copy of cmod's Board. A session's agent is
read from four places. Nothing classifies an agent.

> Cmod shouldn't fucking depend on 3rd party fucking plugins to function. Whether a relay
> exists or doesn't or is reachable or fucking isn't, shouldn't be a fucking BLOCKER for the
> entire fucking program.

> whoever owns Sync owns the sync system. we need to give anyhost the TOOLS to implement that
> not the half-finished fucking system to finish.

> I want ZERO duplication between systems and CLEAR owners.

## Decisions

- The word is Device, everywhere.
- Every interface takes and returns primitives (`Session`, `Device`, `Agent`, `Role`,
  `Database`, `Document`, `BoardMessage`, `Task`, `Mail`, `Span`), never an id or a bare string
  where a primitive exists. The interface layer sends a reference and rebuilds the primitive on
  the receiving side, as VS Code's extension host rebuilds a `TextDocument` from its URI.
- Not every act is unified across devices: each system picks what fits it, and agents iterate
  over devices where a system answers per device.
- Mail is never bounced. A device's undelivered mail is emptied only when the device is removed.
- Roles are human roles, never a mechanism, and live in Jordan's dotfiles with the global
  prompts. Modes are a different concept; the modes plugin and its switching go.
- Telemetry is never backed up: the durable cost record is the token usage in transcripts.
- Move has one method; Backup is where it takes a session from when its device is off.
- No Codex harness.

## Systems

| System | Owner | Precedent | File |
| --- | --- | --- | --- |
| Agents and Roles | cmod | Ansible roles | agents-and-roles.md |
| Store | cmod | CouchDB's database, on SQLite | store.md |
| Board | cmod | Vercel Board (kept) | board.md |
| Sessions | cmod | Docker Engine (kept) | sessions.md |
| Telemetry | cmod | OpenTelemetry | telemetry.md |
| Extensions | cmod | VS Code's extension architecture (kept) | extensions.md |
| Network, Sync, Move, Backup | anyhost | Tailscale, CouchDB's replicator, Dropbox, restic | anyhost.md |

## Module changes

```diff
  core/Module.md
+ Agents and Roles, Store, Board, Sessions, Telemetry and Extensions are cmod's systems
- cmod serve carries calls to other devices as VS Code's Remote Development server does
+ cmod serve calls another device only through Extensions, over anyhost's Network
```

## UX changes

- A local act never waits on another device or a relay.
- Undelivered mail shows as pending with its age, and never bounces.
- Each session shows its roles as labels in every client and on its Board posts.
- Shift+tab mode switching and `/role` are gone.

## Landing order

1. Agents and Roles, and Store: each works on one device alone.
2. Board and Sessions move onto the Store, with their migrations.
3. Telemetry: the 4318 receiver and queries.
4. Network and Sync (anyhost): devices replicate the Store.
5. Move and Backup (anyhost): `cmod/Move`, export, role-tagged snapshots.

Then anyhost deletes its claims table, `shared.json` and its Board copy, and cmod deletes its
device copies and thread holders.

## Done when

- With the relay down, every sleeping session on this Mac wakes, opens and ends.
- A Board read mark made on one device stays read on every device.
- No mail is ever bounced.
- `cmod roles` lists the roles in `~/.agents/roles/`, and every client shows each session's
  roles.
- Each system file's Verification passes.
