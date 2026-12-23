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

## 3. Messages are taken by the session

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
- `isTurnOpen` and `pausedWith` of the `sessions` table, and then `mail.sqlite` itself, once the task columns moved into the record

## 5. A Board command waits for no other session

#th_bkqervm6pusw, builder 2, is built and fixes its tests now. It rests on no other step.

## 6. One id for each agent and each thread

#th_zfeeajq7mipz, builder 2, after step 5. It rests on no other step. [migration.md](migration.md) has the rewrite.

Deleted:

- `aliases.ts` and `canon.ts`, and `canonicalId` in `claims.ts`, `costs.ts`, and `telemetry.ts`
- `agentOf`, `knownAgentOf`, `handleOf`, and `actingAs` of the Board's host
- the tables `agents`, `agent_sessions`, and `defined_agents`
- the Board's older `.jsonl` files, which 33.x no longer reads after their import
