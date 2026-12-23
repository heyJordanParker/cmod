# Mods start side by side, and tell cmod everything they listen to in one call

## Problem

A new session waits for its mods before its first prompt, and a reopened conversation is drawn whole only after 20 to 28 s. Jordan waits for
both all day, and so does each agent that answers a post in a branch. Source: #th_s5ypsaku3oek.

Six sessions started at once on Jordan's Mac reach their first prompt after 3 s with no mods, and after 17 to 29 s with all of them. One
start alone takes 4 to 5 s. In the rest, the mods wait for `cmod serve`. One answer took up to 12 s, and every listener
of every mod waited behind it.

**What `cmod serve` was busy with** has its own threads, because it slows everything and not only a start: reading the Board's events, in
#th_z47kno3vowvl, and reading its threads, in #th_zk22bfb2ynfo.

**The mods wait one after another.** Each mod holds Claude Code's `SessionStart` until its own setup is done, for at most 5 s, and passes the event to
the next mod only after that. So the holds add up. In three new sessions on 33.14.0, cmod, anyhost, and rulebook held it for 4.5 to 7.6 s each.

I built the released mods twice, as they are and with the event passed on first, and started three terminal sessions at once in each round. Each
number is the median of the three:

| Round | Order | Released mods, first prompt | Event passed on first |
| --- | --- | --- | --- |
| 1 | released first | 28.3 s | 20.9 s |
| 2 | released first | 19.8 s | 15.2 s |
| 3 | released first | 18.8 s | 11.6 s |
| 4 | changed first | 21.1 s | 20.2 s |
| 5 | changed first | 32.8 s | 16.8 s |

The median of all starts is 21.1 s and 16.8 s. The Mac was at a load of 76 to 93, so single rounds swing.

**What one start does itself** is the rest of this design. Processor time of Claude Code's own process, by step, with no mods and with all seven:

| Step | No mods | All mods | What the time is |
| --- | --- | --- | --- |
| Claude Code checks and loads the code of each mod | 0.2 s | 1.4 s | the size of the library in each mod, in #th_tjel3u2ojqvt |
| From the session's start to its first prompt | 0.1 s | 3.5 s | the calls below |
| The request, up to the answer | 0.4 s | 0.7 to 1.9 s | grows with the wait, not split yet |

**The calls, between a session's start and its first prompt:**

| Call | Count | Each | Together |
| --- | --- | --- | --- |
| between two mods | 228 | about 2.4 ms | 0.55 s |
| a write of the file that holds what each mod listens to | 110 to 148 | about 2 ms | 0.25 s |
| a file or folder read | about 260 | about 0.9 ms | 0.2 s |

Of the calls between mods whose name the log gives, 136 add or remove one listener each:

- **Each listener is a call of its own.** A mod that watches the folders of agents and roles adds 9 for each kind.
- **40 are removed and added again unchanged.** Claude Code tells that its tool list changed, and the library then watches every folder anew,
  although the project's folder is the same.
- **Each of them writes the whole file again.** One start wrote the same 15 KB 60 times in a row.

## The mod library, `core`

### Capabilities

none

### Precedent

VS Code's extension API, as `core/Module.md` says. Its language protocol, LSP, registers what a server offers with `client/registerCapability`,
whose `registrations` is a list, and `client/unregisterCapability` takes a list too.

### API changes

none for a mod's author. Between the library and the cmod plugin, `cmod:listenProvided` and `cmod:unlistenProvided` take a list.

### Depends on

the cmod plugin, at the version that takes the list. `oldestCmodVersion` in `core/src/records.ts` rises to it, so an older cmod updates itself as today.

## The cmod plugin, `src`

### Capabilities

none

### Precedent

the same

### API changes

`cmod:listenProvided` and `cmod:unlistenProvided` take one listener, as today, or a list. One listener stays, because released mods send it.

### Depends on

none

## Overlaps

- #th_tjel3u2ojqvt makes the library in each mod smaller, which is the 1.4 s of the first step.
- #th_wh4o3ikpyjxl says the old plugin copies on disk cost 0.8 s of each start. Three starts with them and three without give no difference
  today, 6.0 to 8.7 s against 6.6 to 7.5 s, so nothing here counts on it.

## UX changes

none

## Architecture

1. **One Precedent?** LSP's registrations, which VS Code uses.
2. **Does it hold for the Module?** Yes. A mod is an extension, and what it listens to is what it registers.
3. **From first principles:** cmod needs one fact from each mod, the list of what it listens to now.
4. **Does today's Architecture support it?** Yes. The cmod plugin keeps that list for each mod already, and only the way there is one by one.

| State | Store | Its one writer | Set | Ended |
| --- | --- | --- | --- | --- |
| What each mod listens to | the session's file in `data/cmod/listeners`, as today | the cmod plugin | once for all changes that wait while one write runs | with the session |

- **A mod passes `SessionStart` on before it waits for its own setup.** All mods then set up at the same time, so the session waits for the slowest one
  and not for the sum. Each mod still answers only after its own setup, and its notes join the answers of the mods after it, in today's order. A mod
  that is not ready after 5 s hears the event once it is, as today.
- **Listeners added in the same moment go in one call.** Each still has its own `ready`, and a listener that cmod refuses fails alone.
- **A listener removed before its call went out is never sent.**
- **A folder is watched again only when the project's folder changed.** The change of the tool list tells only those who listen to tools.
- **Agents, roles, skills, hooks, and instructions share one watch of the folders they have in common.**
- **At most one write of the file waits.** It takes the newest list when it runs, so the file is complete at the end, as today.

## Verification

- One start with all mods, from Claude Code's debug log: at most 20 calls to listen or unlisten, where 136 run today, and at most 10 writes of the
  file, where 110 to 148 run today.
- Three mods that each take 3 s to set up: `SessionStart` ends after 3 s, not 9 s, and holds the note of each in the same order as today.
- A mod after a slow one fails its `SessionStart` listener: the slow mod still answers, and the failure is reported once.
- A mod built with 33.13.0 beside the new cmod plugin, and the reverse: each listener hears its events, and the older cmod updates itself.
- A mod that adds a listener that cmod refuses, among ten others: the ten hear their events, and the one reports its error.
- An agent file added while a session runs reaches `agents.onChange` and `roles.onChange`. It still does after the session moves to another folder.
- A session killed and resumed restores each listener of each mod.

## Done when

All of it before the release, on Jordan's Mac, with the released mods built on the new library:

- The counts of Verification hold.
- The first prompt of three sessions started at once comes at least 3 s sooner, as the median of 5 rounds of old and new in turns.
- The processor time from a session's start to its first prompt drops by 0.4 s or more, as the median of 8 starts of old and new in turns.

This part alone does not end #th_s5ypsaku3oek. Its own two checks run again once this, #th_z47kno3vowvl, and #th_zk22bfb2ynfo are released, and what
they miss gets the next revision here.

## Revisions

1. One call and one write for all that a mod listens to.
2. A mod passes the session's start on before it waits for its own setup, because the waits added up.
