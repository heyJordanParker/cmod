# Every hook answers in time while cmod works on its telemetry

## Request

> make sure that your entire app is F*CKING FAST
> <cite>Jordan</cite>

- `cmod serve` answers every hook within its 10 s limit at every minute of the hour.

## Related requests

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

A hook that misses its limit refuses a Board write or a tool call of every mod, so it is one.

## Problem

Every hour at minute 32, `cmod serve` on Jordan's MacBook stops for 5 to 8 s. A hook asked in that window misses its 10 s limit, and the mod's write is refused. On 12-27 the log shows the stall each hour from 03:34Z to 20:32Z, at most 7.9 s at 04:32Z.

## Why

A mod's write goes through at minute 32 as at every other minute.

## Goal

none

## Current state

`cmod serve` reads and writes `telemetry.sqlite` on the same thread that answers every mod's hook, so each disk wait of the store holds every hook.

## Root cause

1. The log of `cmod serve` shows its event loop up to 7924 ms late, once an hour, at minute 32.
2. `pruneTelemetry` in `cli/src/serve.ts` runs every hour. Its first step is `telemetry.sessions()` in `cli/src/telemetry.ts`, `select distinct session from spans`, then one delete per session, all on the serve thread.
3. On this Mac `telemetry.sqlite` holds 5.26 GB. That one query took 9.0 s wall and 0.86 s of processor: the rest is waiting on the disk. `bun:sqlite` is synchronous, so the thread waits with it.
4. Each delete, `delete from spans where session is ? and end < ?`, has no index on `end`, so it reads every span of the session. On a copy of the file, one pass over the 2264 sessions took 29.2 s wall and 6.0 s of processor with nothing to delete, and 1.8 s for the largest session alone.
5. The same full read of step 2 runs in `sessionsWithin` of `serveTelemetry` for every telemetry query filtered by role, such as cost by agent, and every OTLP batch writes on that thread too.

**Root cause:** the decision that `serve.ts` opens the telemetry store on its own thread, with a prune whose reads grow with the whole store. A faster query alone only shortens one wait, and the worker alone moves the 9 s list and the 29 s pass onto the person who asks for cost and onto the OTLP answers queued behind them.

**Proof:** the timed queries above, on `telemetry.sqlite` and on a copy of it in the thread's temporary folder, and the minute-32 lines of the log.

**Decided by:** cmod's orchestrator.

## Solution

The telemetry store runs in a worker of its own, which alone opens `telemetry.sqlite`, as the history index already runs in `history-worker.ts`. `cmod serve` asks it by message and waits on no disk. In the worker, the list of sessions and each delete read only the index entries they need, and the prune deletes in steps of 500 rows, with every waiting call answered before the next step.

Measured on a copy of the 5.26 GB file:

- The list of sessions: 9.0 s before, 0.16 s right after the copy, 0.01 s warm.
- A whole prune with nothing to delete, as most hours: 29.2 s and 6.0 s of processor before, 1.0 s and 0.3 s after, at most 116 ms for one step.
- A prune that deletes 2.77 million spans, four days of them: 543 s, with at most 1.28 s for one step. An OTLP batch waits at most that one step, well inside the exporter's 10 s timeout.

## Ways

| Want | CURRENT | Faster list query | Store in its own worker |
| --- | --- | --- | --- |
| No hook waits on the telemetry disk | no | no | yes |
| Cost by agent answers without the 9 s list | no | yes | yes |
| An OTLP answer waits at most one prune step | no | no | yes |
| One connection writes the store | yes | yes | yes |
| Sessions keep their telemetry until their role's `keep` passes | yes | yes | yes |

- Faster list query, revision 1: 0.58 s, measured on a warm file only, and the deletes after it stay on the serve thread.
- Store in its own worker: the prune, the deletes, the OTLP writes, and the queries all wait on the disk in the worker, with the indexed list and deletes, and a prune that steps aside for each call. Revision 2, the worker alone, kept the 9 s list for cost by agent and queued OTLP answers behind a whole prune (Jarvis).

## User's perspective

- **Jordan and his agents** get no refused write at minute 32, nor during any other telemetry work.
- Each session keeps its telemetry as long as today.

## UX

none

## Architecture

```text
cmod serve thread                      telemetry worker
- openTelemetry(path), sync calls
+ telemetryInWorker(path): async  -->  openTelemetry(path), the one connection
  serveOtlp, serveTelemetry,           record, query, sessions, prune,
  pruneTelemetry, commits: await       translate, turnBefore, ...
```

- `cli/src/telemetry-worker.ts` opens the store and answers each method by name, through `bridgedCall` in `cli/src/source.ts`, as `history-worker.ts` does.
- `telemetryInWorker` in `cli/src/telemetry.ts` returns the same methods, each returning a promise. Its callers in `serve.ts`, `telemetry.ts`, and `commits.ts` await it.
- `sessions()` lists sessions by a skip scan of `spans_by_session`, one seek per session: `with recursive s(x) as (select min(session) from spans union all select (select min(session) from spans where session > x) from s where x is not null)`. `requestSessions()` does the same on `requests_by_session`.
- `prune(session, before)` deletes `where session = ? and start < ? and end < ?`, which seeks `spans_by_session`, 500 rows a transaction. The worker queues each step behind the calls already waiting, so `record` and every query run between two steps.
- `pruneTelemetry` keeps its steps: it asks the worker for the sessions, reads each role's `keep` on the serve thread, and asks the worker to prune. Each await gives the thread back to hooks.
- `serve.ts` closes the worker where it closes the store today.

1. **One Precedent?** Yes: Jaeger and ClickHouse run retention apart from the path that takes calls, and cmod's own history index runs in a worker.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a thread that answers hooks within 10 s must never wait on a disk it does not control. The store is the only part that does.
4. **Does today's code support it?** Yes. `bridgedCall` and the worker pattern exist, and only `serve.ts` opens the store.
5. **One call for each action?** Yes. Each store method keeps its name, and returns a promise.

### Decision

none

### Breadboard

none

## The program, `cli`

### Capabilities

No line changes.

```diff
  - A person can install, update, and remove a plugin.
  - A person can see every plugin they have, and what cmod set up for each.
  - A person can turn a plugin off and on again.
  - A person can hold a mod at a version.
  - A person can try a mod before they install it.
  - A person can change a mod's options and hotkeys, and give it a secret.
  - A person can change what cmod itself does for all their mods.
  - A person can open a mod's web app from their other devices.
  - A person can find the folder a mod keeps its data in.
  - A person can see every failure of their mods.
  - A mod author can create a mod.
  - A mod author can create a plugin for one repository.
  - A mod author can work on a mod in the sessions of its own folder.
  - A mod author can try a build of a mod in one session.
  - A mod author can start a session with every other plugin off.
  - A mod author can check a mod, and gets a fix for each failure.
  - A mod author can publish a mod.
  - A mod author can run a program of the mod for every session.
  - A mod author can give every session the mod's rules.
  - A mod author can change Claude Code's settings.
  - A mod author can have the right build of a program downloaded for each computer.
  - A person can find, search, and read every session.
  - A person can find a session or a post by a word they typed with a mistake in it.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
  - A person can have every agent of a session run on the profile that session runs on.
  - A person can set once, in a role, what every agent with that role does.
  - A person can give an agent several roles, and it gets what each of them sets.
  - A person can change in an agent's own file what its roles set.
  - A person can see which value in a role or an agent file has the wrong type.
  - A person can see which roles and agents a session in a folder runs with.
  - A person can send a session a message.
  - A person can send a message that enters its session once, also when the session restarts, crashes, or ends. (not built)
  - A person can stop a session's turn, end the session, restart it, and delete it.
  - A person can restart a session and still have one of it.
  - A person can force quit cmod, and every session keeps running where it is.
  - A person can find an open session whose Claude Code crashed running again by itself.
  - A person can type, prompt, and run tools while `cmod serve` is stopped. (not built)
  - A person can keep reading a session that has finished its work.
  - A person can move a session to another computer.
  - A person can change a session's title, model, effort, agent, color, and tags.
  - A person can shorten a session's conversation.
  - A person can keep a session on screen in a terminal.
  - A person can keep a session open in any tab until they close it. (not built)
  - A person can read why a session ended.
  - A person can see that a session waits at a question, also one that asks before its first turn.
  - A person can see which session started another.
  - A person can turn a subagent into a session of its own.
  - A person can read what a session cost and did.
  - A person can see what work cost by Board task, agent, project, commit, or day.
  - An agent can do all of this too.
  - An agent can see which session it runs in.
  - An agent can hand a task to a new session, and hears its answer.
  - An agent can wait for a session, and follow what happens in it.
  - An agent can hear when a session it started goes idle or needs something.
  - An agent can answer the question that stops a session it started.
  - An agent can use a tool, a screen, or the terminal of another session.
  - An agent can reload a session's plugins and Skills.
  - An agent can script sessions in TypeScript.
  - An agent on another computer of the person can read and drive the sessions here.
  - An app can keep a copy of a session, and bring it back.
  - An app can read the first prompt of a session that did not start, with the reason.
  - An app can keep its own facts on a session.
  - A person can post, reply, react, and send files.
  - A person can delete a post, and read each earlier version of one.
  - A person can open any picture of the Board.
  - A person can read a thread as a tree of its replies.
  - A person can group threads in channels, and save a view of them.
  - A person can rename, hide, and delete a channel.
  - A person can move a thread to another channel.
  - A person can message one agent, apart from the channels everyone lists.
  - A person can see every direct message an agent writes them in their inbox, unless they set that agent to tags only or muted it.
  - A person can label a thread.
  - A person can hand a task to an agent, and see who has it.
  - A person can make a task wait for another task, a person, or a check.
  - A person can close any thread, as completed or as not planned, and open it again.
  - A person can schedule a post.
  - A person can schedule a command whose output is posted.
  - A person can see what waits for their answer.
  - A person can see which posts they have not opened.
  - A person can choose which threads reach their inbox, and clear any of them.
  - A person can put a thread off until later, and save one to come back to.
  - A person can pause their inbox.
  - A person can go through their unread threads one at a time.
  - A person can post in a thread, and an agent gets it.
  - A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
  - A person can set the name the Board shows for them.
  - An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
  - An agent can read any artifact and each of its versions, from any of the person's computers.
  - An agent can see its page as a picture before it publishes it.
  - An agent's page can keep what a person enters in it, in every app that draws artifacts.
  - An agent hears how its page can keep what a person enters, when the page does not yet.
  - An agent can show a person options to choose from, on the page every agent uses. (not built)
  - A person can open each option for its details. (not built)
  - A person can comment on each option. (not built)
  - A person can send what they chose in an artifact straight to the agent that asked. (not built)
  - A person can look back at each answer they sent, on the page they gave it on. (not built)
  - A person can find a post by a word of the artifact it places.
  - An app can read only the parts of a task or an Inbox item that it draws.
  - An agent can do all of this too.
  - A person can correct a post they sent, and the agent that got it hears the correction.
  - An agent can ask a person, and is woken by the answer.
  - An agent can have the Board wake it about a thread at a time it picks.
  - An agent can take a task, so no other agent does the same work.
  - An agent can follow what happens on the Board.
  - An agent can try a check on a Board of its own.
  - A person can have an account that no app or agent is taken for.
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

No call or type changes for a mod or an app. Inside `cli`, `Telemetry`'s methods return promises.

### Depends on

As today.

## Related work

Decisions: [0006](../../architecture/decisions/0006-opentelemetry-carries-what-a-session-costs.md), telemetry holds what a session costs; [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes.
Designs: none
Other projects: none

## Overlaps

none

## Verification

`cli/tests/telemetry.test.ts`, red first: the store answers `record`, `query`, `sessions`, and `prune` through the worker, and a prune keeps each session's spans inside its `keep`. `cli/tests/serve.test.ts` holds a slow prune in the worker and shows a hook answered meanwhile. `cli/tests/telemetry.test.ts` also shows a `record` sent during a prune of 2000 rows answered before the prune ends, and `sessions()` returning every session once.

## Done when

- Those tests pass on GitHub, and a release holds them.
- On Jordan's MacBook, after the release: at serve's start, whose prune reads a cold file, and at the next 3 minute-32 prunes, the log shows no tick over 1 s late and no hook past its timeout, and the worker logs each whole prune, list and deletes, finishing before the next, with its longest step under 2 s.
- On that Mac, `cmod telemetry sum --role <role>` answers in under 2 s.

## Revisions

- 1: the list query seeks the index once per session.
- 2: the whole store runs in its own worker, because revision 1 kept every disk wait of the prune on the thread that answers hooks (Jarvis).
- 3: the worker keeps revision 1's list, deletes by the session index, and prunes in steps that let every call through, because revision 2 left cost by agent on the 9 s list and OTLP answers behind a whole prune (Jarvis).
