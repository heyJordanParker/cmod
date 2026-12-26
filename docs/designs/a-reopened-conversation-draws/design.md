# A conversation opened on a new session id draws its replies and widgets

## Request

> **On a busy Mac a new session starts without any reply styling, usage line, or accounts page**
> <cite>cmod-claude-code's agent, 12-26, who hit it in six of its hidden sessions</cite>

## Related requests

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

[0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md) counts a wait of many seconds in every app as critical, and rejects how busy the Mac is as a reason. Here the wait is 40 seconds, and then nothing draws until the session starts again.

## Problem

A person opens a conversation that a mod holds no values for yet. That is a conversation moved here from another computer, a fork Claude Code made itself, or one from before the mod was installed. Its replies stay raw, with tags such as `<mark>` as text, and it has no usage line and no accounts page.

On 12-26, on this Mac, five of five such conversations drew nothing with cmod 37.1.3 as released. Two new, empty sessions beside them drew everything.

### Cause

1. A mod that holds no values for its session asks the cmod plugin's `forkParent` which session it was copied from, and starts once it hears the answer.
2. `forkParent` in `src/mod.ts` opens the file of every session cmod ever kept, one after another, until one holds the same fingerprint of the conversation. A conversation with no parent here makes it read all of them.
3. This Mac holds 5,100 such files. Each read goes to Claude Code and back. At a load of 300 the search had read 2,000 after 55 seconds.
4. Claude Code ends the mod's answer to `cmod:parts` after 40 seconds, so cmod lists none of the mod's parts for the rest of the session.

**Root cause:** the decision of the design of session state files to keep each fingerprint only inside its session's file, and to find it by reading the files newest first. Before it, one list of the store's keys held every fingerprint, and a test still says that a fork reads no stored value.

**Also causes:** each mod of such a session asks for itself, so eight mods read up to 40,000 files in one start.

**Proof:** with that loop replaced by one search in a copy of the plugin, two of two such conversations drew everything, and `forkParent` answered after 6.3 and 6.6 seconds at a load of 320. With the loop back, two of two started at the same moment drew nothing.

**Decided by:** cmod's orchestrator.

### The second cause, found in the build

With the search fixed, one of seven real runs still had no usage line. It opened while `cmod serve` was away, from 13:32:34Z to 13:32:55Z.

1. Before its setup, a mod asks the cmod plugin's `cmod:currentSession` for the session's metadata and color. In that run no answer came in 40 seconds, and `cmod:parts`, which waits for the mod's start, ran out at the same time.
2. The cmod plugin answers from `describedMetadata` in `core/src/runtime/conversations.ts`. That first awaits `describedAtStart`, which asks `cmod serve` for the session's parent, agent, and roles.
3. Its limit of 4 seconds, `describeWaitMs`, starts only once `describedAtStart` has ended. So a `cmod serve` that is away or slow holds the start of every mod with no limit.

**Root cause:** the decision of [24bc2af0](https://github.com/heyJordanParker/cmod/commit/24bc2af0) to put the 4 second limit on the wait after the read, and not on the read. Its own message says "waiting at most 4 s".

**Proof:** the log of that run. In the six others `cmod serve` answered at once, and `cmod:currentSession` took 1 to 10 ms.

**Also seen, and not fixed here:** that mod listed its parts late, at 13:33:23Z, and its line below the prompt box was still missing at 13:34:04Z. No run shows why yet.

## Why

A person can read a conversation they moved or forked the way they read every other one.

## Goal

none

## Current state

The person sees raw text, and reloads the session's plugins to get the rest. The reload helps only once the search has ended.

## Solution

`forkParent` finds the fingerprint with one `grep` over the folder, and every mod of the session shares that one search.

`describedMetadata` answers within 4 seconds of the question, whatever `cmod serve` does. When the full details are not there by then, it answers with the metadata the session's own record holds. The parent, agent, and roles reach the mod once `cmod serve` answers, as `cmod:sessionMetadata` tells them today.

## Ways

| | One search for all mods | A file named by each fingerprint | No search, only the parent cmod named |
| --- | --- | --- | --- |
| A conversation with no parent here draws | yes | yes | yes |
| A fork Claude Code made itself keeps its parent's values | yes | yes | no |
| A fork of a conversation whose last turn was before the update keeps them | yes | no | no |
| `cmod serve` has no more files to write and clean up | yes | no | yes |

- The third way drops what `forkParent names the session whose last turn ended on this conversation` in `tests/mod.test.ts` proves.
- The second way finds only what was written since the update, so the 5,100 kept sessions need a move of their own.
- One search over the 5,100 files takes 0.5 seconds of processor time.

## User's perspective

- **A person who opens a moved or forked conversation** sees its replies drawn, with the usage line, and never reloads for it.

## UX

none

## Architecture

```text
a mod with no values for its session
  -> the cmod plugin's forkParent
       1. the parent cmod named at the start         as today
       2. the fingerprint of the newest 8 messages   as today
-      3. list the sessions folder, read each file until one holds the fingerprint
+      3. one grep -rlF <fingerprint> <sessions folder>, shared by every mod that asks
       4. one list of the store's old keys           as today
```

- `grep -rlF` prints the paths of the files that hold the text. It exits with 1 when none does, and that is an answer, not a failure.
- Only a name of the form `<session id>.json` counts, because a stopped write can leave a `.tmp` file there. The session's own file never counts.
- When several files hold it, the one written last wins, as today. `forkParent` asks for the time of those files only.
- The shared answer belongs to one session id and one fingerprint. A mod that asks after a new turn or in another session starts a new search.
- When `grep` cannot run, or exits with 2 and names no file, step 4 goes on as today.
- A fingerprint is 64 hexadecimal digits, so no other value of a file holds it by chance.

```text
a mod before its setup
  -> the cmod plugin's cmod:currentSession -> describedMetadata
-      1. wait for describedAtStart                 no limit
-      2. wait up to 4 s for the details
+      1. wait up to 4 s for describedAtStart and the details together
+      2. after 4 s, the metadata of the session's own record, or none when it is not read yet
```

1. **One Precedent?** Yes, as today.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** which session ended on this conversation is one question about one folder, so it takes one call.
4. **Does today's Architecture support it?** Yes. The fingerprint already stands in each file.
5. **One call for each action?** Yes. `forkParent` keeps its name and its answer.

### Decision

none

## The mod library, `core`

The change itself is in the cmod plugin's `src/mod.ts`. The library calls it when a mod starts.

### Capabilities

No line changes. "A mod author can keep values for a session, a project, and a computer." and "A mod author can change how a reply is drawn." are the ones this repairs:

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

As today, VS Code's extension API.

### API

No call or type changes.

### Depends on

As today.

## Related work

Decisions: [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes.
Designs: [session state files](../session-state-files/design.md). This changes how its search for a fingerprint runs, and nothing it stores.
Other projects: none

## Overlaps

none

## Verification

- In `tests/mod.test.ts`: with 1,000 kept sessions of which none holds the fingerprint, `forkParent` called by two mods answers `null` with one run of `grep` and no read of a kept session's file. It fails before the change.
- In `tests/mod.test.ts`: the four tests of `forkParent` there still pass, also the one with a parent in a file and one in the old keys.
- In `core/tests/runtime/conversations.test.ts`: with a `cmod serve` that never answers, `describedMetadata` answers after 4 seconds of the fake clock with the metadata of the session's record. Once `cmod serve` answers, the mods hear the parent, agent, and roles. It fails before the change.
- In real Claude Code, in a test home whose `cmod serve` is stopped before the session opens and starts again 20 seconds later: the reply's styling and the usage line draw, 3 of 3.
- In real Claude Code on this Mac: a conversation written to `~/.claude/projects` under an id no mod knows, whose last reply holds `<mark>Passed</mark>`, is opened with `claude --resume` in a hidden terminal, five times with the released plugin and five times with the change. The released one draws the tag as text. The change draws the styled reply and the usage line in all five.

## Done when

- The tests and the real runs hold, and the whole suites pass on GitHub.

## Revisions

- 1: the first.
- 2: a mod's start waits at most 4 seconds for its session's details, because one of seven runs waited 40.
