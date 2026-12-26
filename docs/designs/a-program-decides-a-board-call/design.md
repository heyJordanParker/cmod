# A mod's program decides a session's Board calls

## Request

None from Jordan. The totalrecall orchestrator asks for it, after the Board refused four replies of Jarvis to Jordan within 10 minutes.

## Related requests

> THE POINT OF BRANCHED HISTORY IS FOR THIS TO BE ONE FUCKIGN AGENT FOR THE OUTER F*CKING WORLD. FUNDAMENTALLY.
> <cite>Jordan, 12-22</cite>

So a write nobody decided on never goes through.

> I do NOT want to hear any more excuses that "the mac is overloaded".
> <cite>Jordan, 12-26</cite>

So a longer limit is no answer.

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

Decision 0017 names "a post or message that does not arrive" as critical, and this is one.

## Problem

An agent with branches replies on the Board. `cmod serve` asks a listener inside the session that replies, waits 10 seconds, and refuses the reply. The agent posts it again, and Jordan waits longer.

The log of `cmod serve` on his Mac holds 63 late decisions between 12:30 and 13:47 UTC on 26 December. 39 of them were writes, and each was refused.

### Cause

1. Jarvis replied to Jordan, and the reply was refused, because the decision of total recall came later than 10 seconds.
2. The decision runs on the one worker thread all mods of the session share. That thread waits for a processor. Outside a session the same reads took 21 ms at the median and 0.22 seconds at the slowest of 125, under the same load.
3. A mod can't let anything else decide. `board.beforeCall` takes a function, and `decided` in `core/src/runtime/board-calls.ts` asks only connections of sessions.

**Root cause:** `board.beforeCall` runs a mod's decision in a session. It stands in the design "A session's Board call is decided in that session".

**Also causes:** a branch's first write waits up to 10 minutes for its mod to start, and is then refused. Each earlier refusal of this kind was fixed for one call or one session.

**Proof:** the 39 refused writes, against total recall's running service, which answered 1,047 calls at a load of 134 to 155 with 2.2 ms at the median and 0.47 seconds at the slowest. The first test under Verification shows the rest.

**Decided by:** the cmod orchestrator

## Why

An agent's answer reaches Jordan the first time it is posted.

## Goal

none

## Current state

A mod decides a Board call only in a session. When that session is late, the write is refused.

## Solution

A mod names an interface its own program provides, in place of the function. `cmod serve` asks that program, on the same computer, and no session takes part.

## Ways

| | The mod names an interface | The program registers a listener itself | `cmod serve` stores who holds a thread |
| --- | --- | --- | --- |
| A post goes through while its session gets no processor | yes | yes | yes |
| A write with no decision is refused | yes | no | yes |
| cmod knows no branches | yes | yes | no |
| A mod has one way to decide a call | yes | no | yes |

- **The program registers:** while it restarts it has no listener, so `cmod serve` can't tell that a decision is missing, and the write goes through.
- **`cmod serve` stores:** it would need total recall's rule for when a branch gives way, which total recall's decision 0004 keeps there.

## User's perspective

- **An agent with branches** posts once. A refusal that names another branch reads as today.
- **A mod author** writes the decision in the mod's program. A mod with no program can't decide a Board call any more. No mod on this computer is one: total recall is the only mod that calls `beforeCall`, and it has a program.

## UX

1. Jarvis replies to Jordan while 200 sessions share the Mac.
2. The reply is on the Board after the first try.

No UX.md changes.

## Architecture

```text
a session's mod, in setup
- board.beforeCall(matcher, function, options)     held by the session's connection
+ board.beforeCall(matcher, interface, options)    held in the session's record

a Board call of that session
  cmod serve finds the entry whose matcher fits
-   waits for the session, and asks the function there
+   asks <interface>.decide(call) of the mod's own program on this computer
+   the program restarts: waits for it, inside the same 10 seconds
    a refusal, other arguments, a result, or nothing    as today
    late, or failed: onFailure decides                  as today
```

| Part | What only it writes | What it asks |
| --- | --- | --- |
| The mod in a session | nothing | `cmod serve`: hold this entry |
| `cmod serve` | each session's entries | the program: decide this call |
| The mod's program | what it decides from | `cmod serve`: sessions and mail, as today |

- **The fault:** who decides is a fact about the session, and it lived in the session's connection. `cmod serve` drops a connection that asked for nothing for 30 seconds. A write of a main session then goes through undecided, and one of a branch waits.
- **How long an entry lives:** until the mod removes it or leaves the session, or the session ends. A lost connection changes nothing.
- **A branch** gets its parent's entries with its own id before it starts, as today. Its first call is decided at once, so it no longer waits for its mod.
- **Which program:** the one of the mod that made the entry, so one mod never decides through another's.
- **No loop:** a Board call the deciding program makes itself is not decided. `cmod serve` knows it by its connection.
- **What refuses an agent:** a write the program refuses, and a write with no decision in 10 seconds. Both refuse today.

1. **One Precedent?** Yes, VS Code: a provider is registered by name, and the program that holds it answers. `provide` and `providers` work that way already.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** two facts, which calls need a decision and who gives it. Both belong to the session's record. What the decision rests on belongs to the program.
4. **Does today's Architecture support it?** Yes. A session's record holds a branch's listeners already, and `cmod serve` calls programs by interface.
5. **One call for each action?** Yes. The function form goes from the API.

### What becomes of the function form

No mod needs it: a function that can refuse a write is late whenever its session is. The library, its types, and its docs lose it, so the release is a major version.

A session keeps the library its mod was built with. So `cmod serve` still asks the function of a total recall built before, until no session runs one. That code is deleted in the first release after that.

### What becomes of the call in infinity

There the Board and recall are modules of one server, and `recall` comes after `board`. So `board` offers the same call, and `recall` hands it `decide` when the server starts. No interface name, program, or connection is left. What stays is the rule: the part that stores who holds a thread decides, and a write with no decision is refused.

### Decision

none

## The mod library, `core`

`cmod serve` runs this code. It stores the entries in the record it has for each session today, so no other Module changes.

### Capabilities

```diff
  - A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
  - A mod author can keep values for a session, a project, and a computer.
  - A mod author can keep files in a mod's data folder until the mod is removed.
  - A mod author can keep a mod's secrets out of its files.
  - A mod author can give a person options to set.
  - A mod author can draw views, pages, and widgets that every app shows.
  - A mod author can show an HTML page.
  - A mod author can change how a reply is drawn.
  - A mod author can add a command, a tool, permission rules, a schedule, and a program.
  - A mod author can read, search, and follow every session.
  - A mod author can start a session, wait for one, and end one.
  - A mod author can send a message or start a session again after a lost answer, and it happens once.
  - A mod author can read the first prompt of a session that did not start, with the reason.
  - A mod author can keep a list of sessions current.
  - A mod author can keep something moving for as long as a person can see it.
  - A mod author can reach the agent behind a session, whichever session it runs in now.
  - A mod author can keep a tool, a Skill, or an agent type from an agent.
  - A mod author can see what started a session.
  - A mod author can use files, programs, the network, and a model.
  - A mod author can do everything on the Board that a person can.
  - A mod author can hear and change what an agent does on the Board.
+ - A mod author can have the mod's program decide each Board call of a session.
  - A mod author can draw a file of the Board where a text names it.
  - A mod author can publish, read, follow, and delete artifacts.
  - A mod author can draw the artifacts of a post or a reply, and redraw one when it changes.
  - A mod author can send a person's answer from an artifact, and draw each one they gave.
  - A mod author can offer an interface to other mods, and call theirs.
  - A mod author can read every mod on the computer, and hear when one changes.
  - A mod author can find what a text names, such as an agent or a thread, and open it.
  - A mod author can show a time as every app shows it.
  - A mod author can reach the mod's program on another computer.
  - A mod author can draw a view with no session running, and notify the person.
  - A mod author can test a mod without Claude Code.
```

### Precedent

VS Code's extension API, as today.

### API

One call changes, and every other stays:

```diff
- board.beforeCall(matcher, listener, options?): Subscription
+ board.beforeCall(matcher, name, options?): Subscription
    matcher   { method, session, ...fields of the call }, as today
+   name      an interface the mod's own program provides, with the method decide
    options   { timeoutMs?, onFailure?: 'pass' | 'refuse' }, as today
+ decide(call: BoardCall): BoardCallAnswer | void
```

`BoardCall` and `BoardCallAnswer` stay as they are, and `BoardCallListener` goes. In total recall:

```ts
board.beforeCall({ method: WRITES, session: id }, 'totalrecall/Threads', { onFailure: 'refuse' })
```

`core/docs/board.md` says this in place of the function form.

### Depends on

As today.

## Related work

Decisions: [0002](../../architecture/decisions/0002-cmod-holds-no-workflow.md) and [0011](../../architecture/decisions/0011-cmod-knows-no-mod-built-on-it.md), so cmod learns nothing about branches or total recall. [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), a post that does not arrive is critical.
Designs: [a session's call is decided in that session](../thread-holder/design.md), which this replaces. [A late listener](../late-listener/design.md), whose `onFailure` stays.
Other projects: total recall's program provides `totalrecall/Threads`, and its mod names it. Its design stands in its repository as `the-program-decides-who-writes`.

## Overlaps

none

## Verification

In `core/tests/runtime/interfaces.test.ts`, on the test clock:

- A session whose connection never answers makes a write, and the mod's program decides it. On today's code it is refused after 10 seconds.
- The same after the session's connection asked for nothing for 30 seconds, for a main session and for a branch.
- A branch writes before its mod started, and the program decides it.
- The program is away, and comes back after 3 seconds: the write is decided. It stays away: with `'refuse'` the write is refused after 10 seconds, and without it the call goes through.
- The program reads the inbox while it decides that session's `inbox.items`, and is not asked again.
- The mod removes its entry, and the next write is not decided.
- The tests of the function form stay, for a mod built before.

In real Claude Code in a test home: a small mod with a program, its session stopped with `kill -STOP`, and `cmod board reply` as that session. The reply is on the Board within a second of processor time and waits.

## Done when

- The tests and the real run hold, and the whole suites pass on GitHub.
- With the total recall that uses it, one working day on Jordan's Mac ends with no write under "did not decide" in the log of `cmod serve`.

## Revisions

- 1: the first.
