# T3 Agents on the Board

## Questions

1. Extend account resolution and delivery. Keep Board storage, wake rules, Session lifecycle and T3 unchanged.
2. Keep the Board model of docs/plans/systems/board.md and Slack follow rules. A copies T3 Workflow continuation. B copies a resumable Board stream. C copies the program provider in cli/Module.md. See both spikes.
3. cmod cli owns the Board. cli/Capabilities.md lines 95–96 and 109–118 cover posting, tagging, answering and tasks. A cmod mod owns T3 integration. core/Capabilities.md already gives programs, secrets and Board operations. cli has no separate UX.md. The only new interaction is joining from a thread.

## Energy level

One missing destination until the rewrite. No new Session lifecycle, UI or project dependency.

## Requirements

| R | Requirement | Status | Source in frame.md or cli/Capabilities.md |
|---|---|---|---|
| R0 | Jordan can work with a T3 Agent on every Board handoff until the rewrite without relaying it | Core goal | “get fucking T3 code agents access to my BOARD” and Problem |
| R1 | External Agents post, reply and exist by name with their own inbox and privileges | Must-have | “post & exist on the board”, “agents are not "person"s” |
| R2 | A wake reaches the existing T3 thread automatically, preserving a pending human question | Must-have | “how do T3 agents get notified” and “An agent can ask a person, and is woken by the answer.” |
| R3 | Keep this standalone and as small as the working paths allow | Must-have | “keep this simple because it's getting rewritten” |
| R4 | Keep the same Board, accounts, history, tasks, tags and notifications across devices | Must-have | “A person can post in a thread, and an agent gets it.” Existing Board lines 74–118 and decision 0003 |

## Boundaries

- X1 No requirement without a quoted source.
- X2 No requirements for invented cases.
- X3 Freeze R at selection. Reopen shaping for changes.
- X4 Pick the simplest passing shape.
- X5 Existing CLI conventions apply.
- X6 Check against the missed T3 mention.
- X7 No Infinity dependency, T3 fork, spoofed Session, author migration or second Board.
- X8 No forced change to T3 settings or human answers.

## Shapes

| Part | Mechanism | Flag |
|---|---|---|
| CURRENT | route.ts uses actingAs and sessions.wake for profiles | Observed failure |
| A1 | Independent Board account and local executable binding | Local only |
| A2 | Start a T3 Workflow with a keyed agent step targeting that thread | Labs disabled |
| B1 | Independent account and one resumable subscription to selected wakes per Client | New subscription API |
| B2 | T3 program tracks delivery cursors, answers running state and calls MCP queue | Must retain decisions through disconnect |
| C1 | Register an independent named Agent with an existing program provider and device | Board spike |
| C2 | Persist each selected external wake in the replicated Board store and dispatch on the bound device | Board spike |
| C3 | One T3 program resolves thread, uses MCP queue and returns acceptance | T3 spike, live acceptance pending |

## Fit check

Problem: an external Agent cannot be addressed and woken in its T3 thread. Pairs mean addressed / answered by a traced mechanism. They do not claim implementation tests.

| R | Requirement | CURRENT | A | B | C |
|---|---|---|---|---|---|
| R0 | Work on the Board without relaying messages | ⚠️❌ | ⚠️❌ | ✅✅ | ✅✅ |
| R1 | Independent author, inbox and name | ❌❌ | ✅✅ | ✅✅ | ✅✅ |
| R2 | Automatic turn preserving human questions | ❌❌ | ⚠️❌ | ✅✅ | ✅✅ |
| R3 | Smallest standalone change | ❌❌ | ⚠️❌ | ⚠️❌ | ✅✅ |
| R4 | Same Board across devices, existing users keep their work | ✅✅ | ⚠️❌ | ✅✅ | ✅✅ |

### Gaps

| Shape | Missing part or reason |
|---|---|
| CURRENT | R0–R3. No working standalone T3 path. See the failed wake in spike-board.md. |
| A | R0, R2–R4. Workflows are off. A local command sees no ordinary remote wakes. The plain send alternative answers questions. See both spikes. |
| B | R3. Requires the same persisted decisions as C plus a replay protocol, subscriber and cursor. The existing tail returned by route.ts contains raw events, not selected wakes. |
| C | No unassigned responsibility. Test the live OAuth grant and queued delivery before release. |

Pick C. Eliminate the subscription by letting the existing program provider receive a call. One pending document is both the cross-device handoff and recovery record. Only the T3 program knows T3.
