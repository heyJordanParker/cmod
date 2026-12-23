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
- The wait for the main session, and its "is starting" answer, have no user once #th_ykpwrg2lpvt2 is out. They are deleted then, in a thread of their own.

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
- **What a branch waits for:** at its start it copies the matchers of the main session's listeners, and waits for each that hears its call. A matcher that names the main
  session's id hears no call of a branch, so a branch of a mod that registers this way waits for nobody.
- **A branch's first call** can come before its mod has registered. It then waits for its own registration, for the same 10 s at most, as it waits for the main session's today.
  So no first write goes past the rule.

## Verification

Tests in `core/tests/runtime/board.test.ts`, red first:

- An agent with a main session that answers nothing, and 4 branches that each register for themselves: each reads its inbox and posts, and no call is refused as starting.
- A branch with no listener of its own is still decided by the main session.
- A branch's call that comes before its mod registers is decided by it, and not let through.
- Two sessions `put` the same new document at once: one holds it, and the other gets `ConflictError`.

With real Claude Code in a test home: a mod that registers for its own session, one agent with 5 sessions started at once, and the main one stopped with SIGSTOP. Each branch
reads its inbox and posts at its first try.

## Done when

The checks pass, and it is on `main`.

## Revisions

- 1 to 3, on `main`: `board.hold` kept the holder of a thread and total recall's rule in the Board.
- 4: the call is decided in the session that makes it. `board.hold` and the rule are out.
