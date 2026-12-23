# What the rewrite deletes

[design.md](design.md) says what the system looks like at the end. The build is done only when all of this is gone. When something can't be deleted, the builder stops, and the design changes first.

## Places that say whether a session runs

- `runningSessions()` as an answer to "does it run", and `harnessRunning` in each read of the index
- the columns `endedAt`, `endReason`, `endedBy`, `exitCode`, and `exitSignal` of the `sessions` table in `mail.sqlite`
- `listedAt` and `restartOwedAt` of the record, which `state` says already
- the part of `follow()` that puts a second process in place of one that lives

## Places that say whether a message entered

- the `queue` table, once its waiting messages moved to `mail`
- `held-mail.ts`, and the line that cmod leaves in Claude Code's queue as proof
- the limits `retryMs`, `stuckMs`, and `wokenCheckMs` of `interfaces.ts`, and `acceptMs` wherever it judges a message
- the posts about late messages. One is filed only when a session can not start

## Places that say what a session does

- `told` and `toldAt` of a registration, and `statusHeardAt`
- `isTurnOpen` and `pausedWith` of the `sessions` table, and the table itself, once its task columns moved into the record
- the tables `repositories`, whose rows move into the record, and `registered`, which becomes documents of this computer

## Second names of an agent and a thread

- `aliases.ts` and `canon.ts`, and `canonicalId` in `claims.ts`, `costs.ts`, and `telemetry.ts`
- `agentOf`, `knownAgentOf`, `handleOf`, and `actingAs` of the Board's host
- the tables `agents`, `agent_sessions`, and `defined_agents`. The agent of a session moves into the session's record, as does its definition, and the rest into the agent's
- `pinned` and `resting` of `agents`, once cmod reads his marks as [what you can call](../what-you-can-call/design.md) says. Until then both stand in the agent's record, and `cmod sessions update --pinned` and `--resting` work as today
- the Board's older `.jsonl` files, which 33.x no longer reads after their import

With these gone, `mail.sqlite` holds nothing, and it goes too.

## The threads it ends

#th_vzjlhdcdmytx, #th_3xgtlop6gfus, #th_zh3qtvxugmeo, #th_2n2kyceblhgw, #th_yzljcxl2pn22, and #th_ozspgz5itnwg.
