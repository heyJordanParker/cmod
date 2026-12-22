# The index reads every session through its harness

## Problem

`cli/src/history.ts` finds, splits, and parses Claude Code's transcript files itself. Every other
part of cmod reaches a harness through `cmod/Harness` alone, as `cli/src/harness/CLAUDE.md` says,
with this file as its one exception. Two programs now hold the same parser, because cmod-claude-code
already answers `readExports` with its own copy. A change to Claude Code's rows needs a release of
both, and cmod still knows Claude Code.

Source: #th_cq26fexajiyo, Jordan: "the idea is taht after the switch, cmod doesn't know about claude
code or mention claude code".

The User is Jordan, and each agent that searches or reads past work, on Claude Code or on another
harness.

## Modules

- The cmod program (`cli/`): no change to its Public API.
  - Capabilities: "An agent can list, search, and read the sessions, messages, turns, contexts,
    tasks, goal, usage, and mail of this computer and of every device".
  - Depends on: cmod core, and each `cmod/Harness` provider.
- cmod core (`core/`): `cmod/Harness` gains `sessions`, `changes`, and `messages`.
  - Capabilities: "a harness's mod answers cmod/Harness".
  - Depends on: nothing new.
- cmod-claude-code: answers the three methods.
  - Capabilities: "cmod lists, reads, starts, and ends Claude Code sessions".
  - Depends on: cmod core.

Overlaps: the parser of Claude Code's rows is in cmod and in cmod-claude-code. cmod-claude-code owns
it now, and cmod's copy is deleted.

## Capability changes

```diff
~ An agent can list and search sessions while a harness's program is stopped. Reading a message's
~   text needs that program, as starting and ending its sessions do.
```

## UX changes

```diff
~ cmod sessions read of a session whose harness's mod is off names the mod to turn on.
~   It says today that no Claude Code transcript has that name.
```

## Precedent

Docker Engine, which `cli/src/harness/Precedent.md` names for sessions and their harnesses. `dockerd`
opens no log a logging plugin owns. It calls the plugin's `ReadLogs` with a `since`, and the plugin
answers typed entries.

```text
docker ps --all             -> sessions()        every session the harness holds
LogDriver.ReadLogs, Since   -> changes(after)    typed changes after a cursor
LogDriver.Capabilities      -> capabilities()    says which reader version parsed them
```

Spotlight is out. It put a second Precedent on one system, and it loaded a mod's code into
`cmod serve`, which nothing here needs.

- Deviation: `messages(places)` reads single entries again by place, where `ReadLogs` only streams <-
  a search answers a message's text in a 73 GB history, and the index keeps places, not text
- Deviation: the index keeps what `changes` answers, where `dockerd` keeps nothing of a plugin's log
  <- a person searches every past session at once

## Architecture

```ts
+ sessions(): readonly { native: string; revision: string }[]
+ changes(native: string, options: { after: string | null }): ChangePage
+ messages(places: readonly Place[]): readonly (Message | null)[]

+ type ChangePage = { changes: readonly { change: SessionChange; place: Place }[]
+   session: SessionFacts; cursor: string; isRestart: boolean; isLast: boolean }
```

`SessionFacts` is the part of today's `SessionData` a conversation holds: its title, model, color,
agent type, cwd, and fork source.

**One answer per fact.** The index asks for no file. `sessions()` says which sessions changed,
through `revision`, so a sweep makes one call for 3,808 sessions, not one each. `exportSession` keeps
its one job, which is the bytes another device needs. `paths` leaves the `Change` event, because only
the index read it. `list()` answers a running process: its pid, status, folder, and dialog.
`changes` answers the conversation, its title included. `list()`'s title counts only until `changes`
answers one, as for a session a person named and sent nothing yet.

**The harness keeps its own reading state.** The largest is 3.7 MB on this Mac, and the average is
8 KB, so it never crosses the socket on each append. The cursor is a short text only the harness
reads. The first `changes` of an indexed session passes the offsets and state cmod holds today, so no
index is read again from the start.

**A batch commits with its cursor.** The index worker asks for a page, then writes its changes and
its cursor in one transaction, when the stored cursor is still the one it asked after. `isRestart`
drops what the index holds of a file the harness rewrote.

**Usage comes with a reply.** A `changes` entry of a model reply carries its `Request`, the type
`translate` answers. #th_gd2mg6oo5hsq counts missed requests and past days from it.

**Export files use the same reader.** `readExports` stays, and cmod-claude-code answers it with the
parser that answers `changes`.

**A stopped program delays only itself.** The stall of #time:2026-12-22T00:07Z has a cause now. The
program read a project's catalog on its main thread, and macOS held one `open` there, as
#th_pgelgbco7k32 caught in the act. #th_yrjzsci4unr2 moves those reads off that thread. A read of
that harness's messages answers within the 1 s that `cmod sessions send` waits, and names the mod.
The list and the search answer from the index.

Deleted from cmod: finding transcripts and subagent files, joining rotated ones, the row parser, the
usage reader, and every use of Claude Code's projects folder. `cli/src/harness/CLAUDE.md` loses its
exception.

## Verification

1. A red test first: the fake harness keeps its sessions in its own format, and the index lists,
   searches, and reads them, and asks only for changes after its cursor.
2. The history suite passes with cmod-claude-code's program answering the three methods.
3. In turns on this Mac, before and after: a sweep with nothing new, a search, the last 50 messages
   of a 170 MB session, and the CPU time of both programs for one hour of work. None is slower.
4. With cmod-claude-code's program paused, a list and a search answer, and a read answers within 1 s
   and names the mod.
5. A session read from its export files answers what it answers today.

## Done when

- `grep -i "claude\|jsonl\|projects" cli/src/history*.ts` finds nothing.
- `cmod sessions list`, `search`, and `read` answer the same on this Mac before and after.
