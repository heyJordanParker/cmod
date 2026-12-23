# A session's Board call is decided in that session

## Problem

An agent can run as several sessions, its main one and its branches. A mod decides the Board calls of all of them in the main session. So a branch's call waits up to 10 s
for the main session, and on a full Mac it is refused with "is starting. Run it again.", also when nothing starts. Source: #th_bkqervm6pusw. On 12-23 between 15:15Z and
15:23Z two posts of the project manager were refused 12 times each.

## The mod library, `core`

### Capabilities

```diff
+ - A mod author can decide a session's Board calls in that session, also when it is one of several of an agent.
```

### Precedent

VS Code, as the whole library. Each window runs its own copy of an extension, and a command runs in the window that called it.

### API changes

```diff
  board.beforeCall({ method, session }, listener)
-   the listener runs in the agent's own session, for each session of the agent
+   a call is decided by the listener of the session that makes it, when that session has one for it
+   else by the listener of the agent's own session, as today
```

No method and no field is new. `session` is a field of the matcher today.

### Depends on

none

## The cmod program, `cli`

### Capabilities

none. "An agent can read its inbox and post on the Board from its first command on" holds again.

### Precedent

VS Code, as above.

### API changes

none

### Depends on

`core`

## Overlaps

- **Total recall, another project, in #th_ykpwrg2lpvt2.** Its rule of who may write in a thread stays its own and stays in its code. It runs in each branch, and registers
  there for that session alone. Its list of who holds which thread leaves the main session's memory for a document in `cmod/Database`, in `mod:totalrecall`.
- **`cmod/Database` needs no change.** Every session of a mod reads and writes its documents today. A `put` on an older revision fails with `ConflictError`, so when two
  sessions take one free thread at once, one wins and the other reads again.
- **A task's claim** says which agent works on a task. It says nothing about which session of that agent writes, and it stays as it is.
- #th_dm5sug4qrl7c ships first, on today's listener. A branch with no listener of its own is decided by the main session, so nothing changes for it before total recall does.
- The 10 s wait for the main session, and its "is starting" answer, stay only for a listener of the main session. No call reaches them once #th_ykpwrg2lpvt2 is out, and
  they are deleted then, in a thread of their own. A branch's own listener never uses them.

## UX changes

none

## Architecture

1. **One Precedent, whole?** Yes, VS Code. It adds nothing bespoke.
2. **Does it still hold for both Modules?** Yes.
3. **From first principles:** the session that makes a call is running, because it made it. Any other session may not be. One fact is shared, who holds a thread, and it is
   stored once, by the mod whose rule it is.
4. **Does today's Architecture support it?** Yes. Total recall is loaded in each branch already, and only its main session registers a listener.
5. **One simple call for each action?** Yes. `beforeCall` decides a call, and `put` takes a thread.

- **The change is in `boardListenersOf`** in `core/src/runtime/interfaces.ts`. It answers the listeners of `instanceOf(session)`, which for a branch is the main session. It
  will answer the calling session's own first, when one of them hears the call.
- **What a branch waits for** is kept once, in the list it copies from the main session's listeners at its start. A listener that names the main session's id is copied
  with the branch's id, because the branch runs the same mods and each registers there for its own session. So the Board knows from the first moment that this listener
  is coming, and a call before it waits. A listener that names no session is copied as today.
- **A listener on that list decides or the call stops,** as today. One that answers too late, or fails, refuses the call with its own reason. So no write passes the rule.
- **The wait for a branch's own listener ends when the mod has started there.** The library tells cmod serve once for each session, after `setup` has returned and its
  listeners are registered: the mod started, or it failed and why. VS Code does the same: a command waits until its extension has started, then runs or is not found.
  - It started with a listener that hears the call: that listener decides.
  - It started with none: the call goes through. A mod that names its main session to decide only that session's calls works as today, and `session` keeps its meaning.
  - It failed to start: the call is refused, as "totalrecall did not start in this session: <why>".
  - The agent's command or the branch ends: the wait ends with it.
- **So a listener that must hear a session's first call is registered in `setup`.** `core/docs/board.md` says so. Total recall registers after two reads today. In
  #th_ykpwrg2lpvt2 it registers in `setup` and makes the two reads when a call comes. A read that is late or fails then refuses the call with its reason, by the rule above.
- **After a restart of cmod serve** the library sends its listeners again, and then each start report, on the same connection and in that order. A call right after the
  restart waits for both, and a test posts from a branch at that moment.
- **The wait for a branch's own listener has a last end at 600 s,** `longestMs`, so a branch that never registers holds no call forever. It ends as "is starting" then.
- **A call to cmod serve has a 30 s deadline.** `cmod board` asks again when it passes during this wait, with the same key, so a post is written once and the agent sees one
  command that took longer. `retriedAfterDeadline` in `cli/src/board/retry.ts` does it once today.

## Verification

Tests in `core/tests/runtime/board.test.ts`, red first:

- An agent with a main session that answers nothing, and 4 branches that each register for themselves: each reads its inbox and posts, and no call is refused as starting.
- A branch with no listener of its own is still decided by the main session.
- A branch's call that comes 40 s, on the test's clock, before its mod registers waits, and is then decided by it. A post made that way is on the Board once.
- A branch whose own listener answers too late is refused, and the write does not happen.
- A branch whose mod fails to start is refused with that mod's reason, at once.
- A branch whose mod started and registered nothing has its call go through, at once.
- A listener whose own read fails refuses the call with that reason, and no post is made.
- Two branches write in one thread before either has registered: one writes, and the other is refused by the mod's rule.
- Two sessions `put` the same new document at once: one holds it, and the other gets `ConflictError`.

With real Claude Code in a test home: a mod that registers for its own session, one agent with 5 sessions started at once, and the main one stopped with SIGSTOP. Each branch
reads its inbox and posts at its first try.

## Done when

The checks pass, and it is on `main`.

## Revisions

- 1 to 3, on `main`: `board.hold` kept the holder of a thread and total recall's rule in the Board.
- 4: the call is decided in the session that makes it. `board.hold` and the rule are out.
- 5: a branch's list of listeners names its own from the start, and its wait never ends with "is starting".
- 6: the wait ends when the mod has started there, also when it registered no listener.
- 7, in the build: a start report is sent again after the listeners when cmod serve restarts, and a wait ends at 600 s at the latest.
