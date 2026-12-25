# Dropping a mod's request deletes that request alone

## Request

none. The orchestrator of cmod-claude-code hit it while it checked its release on Jordan's Mac.

## Related requests

> wait, our summaries shouldn't be logged, that makes no sense.

That request is why cmod drops a request a mod makes. It still does after this change.

## Problem

A person asks what a session did, or what a task cost, and the events are gone. One mod asked a model for one word, and cmod deleted the events of every session on the Mac.

The delete held `cmod serve` for 6 minutes and 27 seconds. No agent could read or write the Board in that time. Afterwards cmod left 103 model requests out of every cost.

### Cause

1. `translate` in `cli/src/telemetry.ts` drops a request of the kind `mod` with `delete from spans where trace = ?`. Claude Code's events carry no trace id, so cmod stores each with an empty trace. That one statement matched about 2.76 million rows.
2. `translate` remembers how far it counted as the highest row number it read. SQLite gives the number of a deleted highest row to the next row. New events got numbers below the mark, and `translate` passed over them.

**Root cause:** the design of the kind `mod` took a trace for the unit that holds one request. For an event, that unit is its own row.

**Also causes:** the long stall of `cmod serve` of the same evening.

**Proof:** the live store holds 21,375 of the events that have a trace id, from before the delete, and none without one. The copy of the store from 12 minutes earlier holds 2,780,352 events.

## Why

What cmod keeps for a person stays until they or their role say otherwise.

## Goal

none

## Current state

A request of the kind `mod` deletes every event with the same trace id, or every event with none.

## Solution

cmod deletes the one row the request came in, and moves its mark down with it.

## User's perspective

- **A person** reads the events and the cost of every session, whatever a mod asks a model.

## UX

none

## Architecture

```text
translate, in one transaction
  ├── a request of the kind mod
- │     └── delete every row of its trace
+ │     └── delete its own row, by trace and span
  ├── every other request: kept in requests
- └── mark = the last row read
+ └── mark = the highest row left, up to the last row read
```

- **The mark** is read from the table after the deletes and in the same transaction, so no new event can take a number at or below it.
- **`prune`** deletes rows too, so it lowers the mark to the highest row left in the same way.
- **Load:** a request of a mod costs one delete by primary key.
- **Jordan's store** gets its events back from the copy once the fix runs there. The rows go in under their old numbers, in small batches, while `cmod serve` runs. Then the mark goes back to the first row after the delete, so the 103 requests are counted. That is one run by hand, and no code of cmod.

1. **One Precedent?** Yes. An OpenTelemetry log record stands alone, and its trace id is optional.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** one request is one row, so dropping it removes one row.
4. **Does today's code support it?** Yes. `spans` has the primary key `(trace, span)`, and each event gets a random span id.
5. **One call for each action?** Yes. No call is added.

### Decision

none

## The cmod program, `cli`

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
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

No call changes.

```diff
  cmod telemetry sum
  cmod telemetry query
  cmod telemetry commit
```

### Depends on

As today.

## Related work

Decisions: none
Designs: `a-cost-is-worked-out-once` says a request of the kind `mod` goes with its trace. This design replaces that part: it goes alone, also when cmod asks the adapter again about older requests.

## Overlaps

none

## Verification

In `cli/tests/telemetry.test.ts`, each red first:

- Three events with no trace id are recorded, and the middle one is a request of the kind `mod`. The other two stay readable.
- The newest event is a request of the kind `mod`. An event recorded after it is counted.
- `prune` deletes the newest event. An event recorded after it is counted.

## Done when

- A request of the kind `mod` removes only its own row, with events that have no trace id.
- cmod counts each request that arrives after such a delete.
- The deleted events are back on Jordan's Mac, and the 103 requests are counted.

## Revisions

1. The first version.
