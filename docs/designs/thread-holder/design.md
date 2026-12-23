# The Board itself knows which session of an agent holds a thread

## Problem

An agent can run as several sessions, its main one and its branches, and one of them answers each thread. Total recall keeps that list in the memory of the main session. So
each Board call of any of them waits up to 10 s for the main session to decide it. On a full Mac it often answers later, and the call is refused with "is starting. Run it
again.", also when nothing starts. Source: #th_bkqervm6pusw. On 12-23 between 15:15Z and 15:23Z two posts of the project manager were refused 12 times each.

## The Board, `cli/src/board`

### Capabilities

none. "An agent can read its inbox and post on the Board from its first command on" holds again.

### Precedent

Vercel Board, as the whole Board. A claim there is a record on the Board that names who holds a task, and the Board refuses another by reading it. It asks nobody.

### API changes

```diff
+ board.hold(thread, session)      gives a thread to a session of its agent
+ board.holds()                    each thread of this agent, with the session that holds it
```

A refused call names the holder and how to hand it the words, as total recall's does today.

### Depends on

none

## Total recall, another project

Its `beforeCall` listener and its `conversations` list go. Where it opens a branch for a thread it calls `hold`. Its orchestrator owns that change.

## Overlaps

- #th_pia56zvvioob names this as its last step. It touches neither starts nor messages, so it goes first.
- `beforeCall` stays for a mod that decides a call in the session that makes it.

## UX changes

none

## Architecture

1. **One Precedent?** Vercel Board.
2. **Does it hold for the Module?** Yes.
3. **From first principles:** a fact that every session of an agent needs belongs where all of them read it, and not in one of them.
4. **Does today's Architecture support it?** Yes. `cmod serve` knows each agent's sessions and which are branches, and which of them run.

- **One table in `mail.sqlite`:** agent, thread, session. A session's row goes when the session is deleted.
- **The rule is total recall's of today,** in `decide` of its `src/threads.ts`, applied by `cmod serve` to an agent that has a branch:
  - A thread nobody holds goes to the session that first writes in it.
  - A session that writes in a thread another running session of its agent holds is refused.
  - When the holder has ended, the thread goes to the session that reads it, and a write before that read is refused with the thread to read.
  - A branch's inbox lists the threads it holds. The main session's lists the rest.
- **An agent with one session** has no row to read and no rule to meet.
- **The first start of a total recall that calls `hold`** gives cmod its list once, so no thread changes its session.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- An agent with a main session that answers nothing and 4 branches: each reads its inbox and posts, and no call is refused as starting.
- One test for each line of the rule.
- `cmod serve` is killed and started: each thread is still with its session.

With real sessions in a test home at a load over 200: 5 sessions of one agent start at once, and each reads its inbox and posts at its first try.

## Done when

The checks pass, it is in a release, and total recall's listener is gone.
