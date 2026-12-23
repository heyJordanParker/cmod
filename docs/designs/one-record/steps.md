# The steps of the rewrite, and what each deletes

[design.md](design.md) says what the system looks like at the end. A step is done only when what it replaces is deleted. When something can't be deleted, the builder stops, and the design changes first.

## 1. Prove that a session can take its own messages

#th_ylti3fvsxxnh, builder 1, runs now. It ships nothing. If it fails, step 3 gets a new design, and steps 2, 4, 5, and 6 stand as they are.

## 2. Starts and ends come from the record

#th_k7ukm4hg5cvp, builder 1, after step 1. #th_vzjlhdcdmytx is its first part, and is built. It ends #th_3xgtlop6gfus and #th_2ew5ilyxdmgq.

Deleted:

- `runningSessions()` as an answer to "does it run", and `harnessRunning` in each read of the index
- the columns `endedAt`, `endReason`, `endedBy`, `exitCode`, and `exitSignal` of the `sessions` table in `mail.sqlite`
- `listedAt` and `restartOwedAt` of the record, which `state` says already
- the part of `follow()` that puts a second process in place of one that lives

## 3. Messages are taken by the session

It brings `messages`, and `changes` for a session of another computer.

#th_wwhzxpg2sifs, builder 1, after steps 1 and 2. It ends #th_zh3qtvxugmeo, #th_2n2kyceblhgw, and #th_yzljcxl2pn22.

Deleted:

- the `queue` table, once its waiting messages moved to `messages`
- `held-mail.ts`, and the line that cmod leaves in Claude Code's queue as proof
- the limits `retryMs`, `stuckMs`, and `wokenCheckMs`, and `acceptMs` wherever it judges a message
- the posts about late messages. One is filed only when a session can not start

## 4. What a session shows comes from the record

#th_h5lzwwltkvhf, builder 1, after step 2. It ends #th_ozspgz5itnwg.

Deleted:

- `told` and `toldAt` of a registration, and `statusHeardAt`
- `isTurnOpen` and `pausedWith` of the `sessions` table, and the table itself, once its task columns moved into the record
- the tables `repositories`, whose rows move into the record, and `registered`, which becomes documents of this computer

`mail.sqlite` itself goes with step 4 or step 6, whichever is later.

## 5. A Board command waits for no other session

#th_bkqervm6pusw, builder 2, is built and fixes its tests now. It rests on no other step.

## 6. One id for each agent and each thread

#th_zfeeajq7mipz, builder 2, after step 5. It rests on no other step. It ships in two releases, as [migration.md](migration.md) says: the agents' records first, and then the rewrite with the deletions.

Deleted:

- `aliases.ts` and `canon.ts`, and `canonicalId` in `claims.ts`, `costs.ts`, and `telemetry.ts`
- `agentOf`, `knownAgentOf`, `handleOf`, and `actingAs` of the Board's host
- the tables `agents`, `agent_sessions`, and `defined_agents`. The agent of a session moves into the session's record, as does its definition, and the rest into the agent's
- `pinned` and `resting` of `agents`, once cmod reads his marks as [what you can call](../what-you-can-call/design.md) says. Until then both stand in the agent's record, and
  `cmod sessions update --pinned` and `--resting` work as today
- the Board's older `.jsonl` files, which 33.x no longer reads after their import
