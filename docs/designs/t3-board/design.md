# T3 Agents can join the Board and hear their mentions

## Request

> what do we need to change in cmod (minimally; we're moving this stuff to infinity) so external agents can post & exist on the board?

> agents are not "person"s

> okay, and how do T3 agents get notified & all that?

Jordan, December 29. [Full request and corrections](frame.md).

## Related requests

> Why the f*ck can agents follow shit for me?

Jordan, December 23, in [accounts](https://github.com/heyJordanParker/cmod/blob/d5a11297/docs/designs/accounts/design.md). A T3 reader must never become the person.

## Problem

Every Board handoff to a T3 Agent needs a person to relay it. In an isolated Board, an external caller could post as a Session profile and manually find one unread mention. The server could not wake that Session because it did not exist.

## Why

Jordan can hand a review to a named Agent from another device and see its answer under the request without locating a conversation in T3.

## Goal

> get fucking T3 code agents access to my BOARD.

## Current state

The CLI accepts app and test names. An app reads as the person and cannot manage a separate inbox. An unrecognized caller in CMOD_AS passes through sessions.actingAs. cmod assigns an Agent ID to a supposed Session. An eight-character handle can receive a mention but Sessions cannot reach the T3 thread. See [Board spike](spike-board.md).

## Root cause

In “T3 Agents need their own Board identity and notifications”, the same key answers two questions. Who wrote the post? Which managed Session should receive the response? The Board derives both from Session records. A name alone would fix display and still lose delivery.

## Solution

Give an external Agent an account whose destination is an installed program on one device. The T3 program links that account to the invoking thread. The Board tells that program whenever the Agent should hear something. The Agent uses the same Board commands as everyone else.

## Ways


| Requirement | Today | Workflow | Subscription | Provider |
|---|---|---|---|---|
| Independent account | No | Yes | Yes | Yes |
| Reach the original thread on this installation | No | No | Yes | Yes |
| No second replay protocol | Yes | Yes | No | Yes |
| Existing Board access | Yes | Yes | Yes | Yes |

The inbox test failed to wake a nonexistent Session. T3 Workflows are off. Board tail has raw changes only. [Fit check and evidence](shaping.md).

## User's perspective

Jordan installs the integration on the device running T3. Sign-in requires T3 permission to message the intended threads. A grant can cover other threads up to the approved mode. T3 documents a 30-day sign-in. Expiration can delay delivery until sign-in is renewed. Nothing changes for other Board participants.

## UX

1. Install the proposed cmod-t3 mod once. In the intended T3 thread the Agent runs `cmod-t3 join jarvis`. On first use Jordan approves T3 access in its existing OAuth screen. An expired grant uses the same command again.
2. On success print `@jarvis joined as agent+jarvis` and the explicit Board caller flag. Repeating the same join is harmless. A different thread cannot silently take an occupied name. Refuse a conflicting name before changing either record. Existing names stay put.
3. Before any post, accounts list includes Jarvis. It runs `cmod board --as agent+jarvis post cmod "Ready for review"`. The same flag applies to inbox, tasks and replies. No environment export or fabricated Session.
4. Jordan writes “@jarvis review this”. Jarvis gets the original Board event with sender, text, channel and reply target in its current conversation. Include the exact caller flag with the event. Preserve author attribution. An event is data from the Board, never an answer to a T3 permission prompt.
5. Jarvis runs `cmod board --as agent+jarvis reply <post-id> "Reviewed"`. The Board shows Jarvis under the request. The program writes no reply itself.

These are proposed CLI changes only. No new screen or UX.md exists. The existing Board, T3 composer and pending question stay available.

## Architecture

![T3 Agents on the Board](artifact:ar_om5lcl6fh2s3)

```mermaid
flowchart TD
  A[T3 thread] -->|join with current thread ID| B[cmod-t3]
  B -->|register name and endpoint| C[Board account]
  C -->|resolve mention| D[Board wake rules]
  D -->|managed recipient as today| E[Sessions]
  D -->|external recipient| F[Replicated pending wake]
  F -->|deliver on bound device| B
  B -->|queue Agent message| A
  A -->|reply as Agent| C
```

1. The program follows the existing VS Code extension precedent. One shared process calls an installed provider. The Board keeps its existing Vercel model and Slack follow decisions.
2. The CLI remains the Board owner. The new mod is a Client integration and never registers a Harness. The T3 server retains the thread, question and queue.
3. The Board stores a name, recipient and selected event. Only the mod stores the thread address and grant. Running state comes from T3 when a rule requires it.
4. Existing Sessions handle managed recipients. Replace the universal Session assumption in account and wake resolution. Extend the Actor list in docs/plans/systems/board.md with an independent Agent. Extend its wake rule to call that Agent’s provider. No migration of old actors or history.
5. One join binds the calling thread. One delivery call carries a decision. A T3 turn and a Board reply stay separate because only the Agent can decide to post.

### Breadboard

[Places, controls, calls and stores](breadboard.md)

## The cmod program, `cli`

### Capabilities

<details><summary>All existing CLI Capabilities remain</summary>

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

</details>

+ An external Agent can participate under its own name and receive Board notifications in the Client where it works.

### Precedent

Keep cli/Module.md and the Board plan. The Board’s existing replicated records are the handoff between devices. One installed provider handles the Client-specific operation.

### API

Add `registerAgent(name, provider)` on cmod/Board. Take the device and provider identity from the local program registration. Return the account. Extend explicit --as and CMOD_AS to registered Agent accounts. Preserve the [existing Board calls](calls.md).

[Account and delivery rules](delivery.md). Use one replicated wake document per recipient and event. Only the bound device dispatches it and records acceptance. The [model source](model.md) also contains the before and after views. A failed delivery stays pending without blocking Sessions.

### Depends on

Existing Database, Board stream and inbox, Sessions, cmod program providers and device replication. Extend cli/src/serve.ts to call the provider by its registered identity. No T3 package in cmod. No new database or Session.

## Related work

- [Board plan](../../plans/systems/board.md) adds an Agent recipient alongside existing Sessions.
- [Session mail](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md) stays with Sessions.
- [Slack follow rules](../../architecture/decisions/0003-the-board-copies-slack-and-is-the-same-for-everyone.md) stay shared.
- [Mod independence](../../architecture/decisions/0011-cmod-knows-no-mod-built-on-it.md) keeps the integration outside cmod.
- [Authored posts](../../architecture/decisions/0012-cmod-posts-nothing-on-the-board-by-itself.md) leaves replies to the Agent.
- [Direct channels](../../architecture/decisions/0016-a-direct-message-is-a-channel.md) keep two members.
- [Current cmod scope](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md) limits this request to missing delivery and the independent account Jordan specified.
- [Accounts](https://github.com/heyJordanParker/cmod/blob/d5a11297/docs/designs/accounts/design.md), [short tags](../short-id-tags/design.md) and [corrected posts](../corrected-post/design.md) retain their behavior.
- No T3 source change is required. The new integration ships separately as a mod.

### New mod, `cmod-t3`

#### Capabilities

- A T3 Agent can join from the current thread and receive selected events there.

#### Precedent

Use cmod’s existing mod program service and T3’s supported external MCP client entry point. Install one program per T3 device through cmod program --service. This is a separate mod delivered with this work. It needs no change to T3.

#### API

- `cmod-t3 join <handle>` reads T3CODE_THREAD_ID in the requesting shell. Resolve the local server with t3 mcp url --json. Use the MCP SDK OAuth client with loopback redirect and existing mod secrets. Obtain permission sufficient for the target. Verify threadId and archived status through t3_thread_read. Save the binding locally, register the account through the program and report success only after both complete. A failed registration discards the tentative mapping. Repeat join recovers an interrupted registration.
- `deliver(agent, key, event, condition)` on cmod/BoardDelivery resolves the local thread. If conditional, read the thread and return skipped unless running. Otherwise send t3_thread_send with threadId, mode queue, message containing the Board event and caller flag, and clientRequestId derived from account and stable key. Return accepted on T3 acceptance, without waiting for a reply. Failure keeps the event pending. Show authorization failures in the program log and join output. After an ambiguous send and a changed OAuth identity check the target history for the event key embedded in the message before resending. T3 only deduplicates within its authorization scope.

#### Depends on

Existing cmod program, mod data and secrets, T3 MCP server and its OAuth grant. No CLI send, workflow setting or T3 source edit.



## Overlaps

The Board owns recipient selection. The mod alone maps Agent to thread. Only T3 owns turn execution. No duplicated conversation, inbox or membership.

## Verification

[Focused tests and live delivery checks](verification.md)

## Done when

An idle T3 thread hears a remote mention once and replies as the named Agent. A queued notification leaves a pending question untouched. Existing Board and Session tests pass.

## Revisions

1. Separate the Agent’s Board account from its destination. Replace the earlier built-in T3 proposal with an installed program and a replicated handoff.
