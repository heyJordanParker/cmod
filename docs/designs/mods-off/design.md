# A session whose mods stopped takes its messages again by itself

## Request

none. Dent's orchestrator hit it: a builder sat idle for an hour with 15 unread messages, until the orchestrator restarted it by hand.

## Related requests

none

## Problem

An orchestrator hands a builder its work by Board posts. On 12-24 a builder's session took no message from 05:51Z on. It ended its turn at 06:30Z and sat idle, with two briefs unread, until 06:53Z. Nobody was told.

### Cause

Claude Code runs every mod of a session in one worker, and stops a mod for good when it blames that mod for three hangs of the worker in a row. The cmod plugin is such a mod. Without it, nothing in the session hears cmod until the session's mods load again.

`cmod serve` noticed at 06:01Z and only wrote a line to its Log.

With it taken away: the orchestrator restarted the session, its mods loaded, and it took all its messages at once.
With it back: in a test session, a mod that hung three times was unloaded with "it crashed the hooks worker", and it stayed off through each later prompt until its mods loaded again.

Why the worker hung in the builder's session is unknown, because that session wrote no debug log.

## Why

An agent never stands still with work waiting for it, and nobody has to notice and restart it.

## Goal

none

## Current state

`cmod serve` logs the session after 5 minutes. Its messages wait until someone restarts it.

## Solution

`cmod serve` restarts such a session itself, with the restart it already has, once the session is idle and a message waits for it.

## User's perspective

- A message reaches an idle agent within three minutes of its mods stopping, with nobody watching.
- A session with nothing waiting, in a turn, at a dialog, or with a command still running in the background is left alone.
- They give up text typed but not sent in that session, because only the stopped plugin could read it. A session seen on screen in the last 90 seconds is left alone, so nobody loses text while typing it.

## UX

1. A builder's mods stop while it works. It ends its turn.
2. Two minutes after its mods stopped, or at the end of its turn when that is later, its terminal shows the session starting again in the same place, with its conversation.
3. It takes the waiting messages and starts on them.

No `UX.md` changes.

## Architecture

```text
cmod serve, every 30 s
├── watchUnreached           ~ two minutes in place of five
│   └── an unreached session
│       ├── writes the Log line once, as today
│       └── mayRestart       + idle, off screen, no background work, a message waits
│           └── restart      = the one `cmod sessions restart` runs
└── queue of mail.sqlite     = says whether a message waits
```

- **Which sessions.** `watchUnreached` answers every session past its two minutes at each check, and which of them are new, so the Log line stays one per loss and a busy session is looked at again once it is idle.
- **Whether it is idle.** The harness lists each running session with its status, its open dialog, and its background work, and needs no plugin for that. `mayRelease` already decides on these, so it decides here too, with no idle time to wait for. A pinned session is restarted too, because a restart keeps it open.
- **Two minutes.** A plugin connects again within 30 seconds of a new `cmod serve`, and Claude Code takes up to 60 seconds to replace a worker three times.
- **A session that keeps losing its mods** is restarted at most `maxCrashStarts` times in `crashWindowMs`, the limit cmod has for a crashing program. Then the Log says so.
- **A session outside a herdr-core terminal** can't be restarted in place. It keeps today's Log line.

**What is stored:** nothing. The times are held in memory, as `watchUnreached` holds them today.

1. **One Precedent?** Yes, VS Code. It restarts its extension host by itself when it ends unexpectedly, at most 3 times in 5 minutes, and then only says so.
2. **Do the Modules' Precedents still hold?** Yes. A session's worker is VS Code's extension host in cmod's docs already.
3. **First principles:** a message waits, and its reader can't hear. Whether the reader can hear is worked out from its connection, and nothing new is stored.
4. **Does today's code support it?** Yes. Seeing the loss, the idle check, and the restart all exist, and only the step between them is missing.
5. **One call for each action?** Yes. No call changes.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes. The marked line comes closer and stays not built, because a message can still be lost at a session's end:

#### Mods

- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can see every failure of their mods.
- A mod author can create a mod.
- A mod author can work on a mod in the sessions of its own folder.
- A mod author can try a build of a mod in one session.
- A mod author can start a session with every other plugin off.
- A mod author can check a mod, and gets a fix for each failure.
- A mod author can publish a mod.
- A mod author can run a program of the mod for every session.

#### Sessions

- A person can find, search, and read every session.
- A person can start a session in any folder, on any computer.
- A person can start a session from another one's conversation.
- A person can have every agent of a session run on the profile that session runs on.
- A person can send a session a message.
- A person's message enters its session once, also when the session restarts, crashes, or ends. (not built)
- A person can stop a session's turn, end the session, restart it, and delete it.
- A person can restart a session and still have one of it.
- A person can keep reading a session that has finished its work.
- A person can move a session to another computer.
- A person can change a session's title, model, effort, agent, color, and tags.
- A person can shorten a session's conversation.
- A person can keep a session on screen in a terminal.
- A person can keep a session open in any tab until they close it. (not built)
- A person can read why a session ended.
- A person can see which session started another.
- A person can turn a subagent into a session of its own.
- A person can read what a session cost and did.
- A person can see what work cost by Board task, agent, project, or day.
- An agent can do all of this too.
- An agent can see which session it runs in.
- An agent can wait for a session, and follow what happens in it.
- An agent can use a tool, a screen, or the terminal of another session.
- An agent can reload a session's plugins and Skills.
- An agent can script sessions in TypeScript.
- An app can keep a copy of a session, and bring it back.

#### The Board

- A person can post, reply, react, and send files.
- A person can open any picture of the Board.
- A person can read a thread as a tree of its replies.
- A person can group threads in channels, and save a view of them.
- A person can hand a task to an agent, and see who has it.
- A person can close any thread, as completed or as not planned, and open it again.
- A person can schedule a post.
- A person can see what waits for their answer.
- A person can see which posts they have not opened.
- A person can choose which threads reach their inbox, and clear any of them.
- A person can post in a thread, and an agent gets it.
- A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
- A person can set the name the Board shows for them.
- An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
- An agent can read any artifact and each of its versions, from any of the person's computers.
- An agent can see its page as a picture before it publishes it.
- A person can find a post by a word of the artifact it places.
- An agent can do all of this too.
- An agent can ask a person, and is woken by the answer.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's shared process, unchanged.

### API

none

### Depends on

`@cmodjs/core`, as today.

## Related work

- [late-messages](/Users/jordan/Developer/cmod/docs/designs/late-messages/design.md) covers a message sent to a session that ends or starts. This one covers a session that runs and can't hear.
- [release-on-screen](/Users/jordan/Developer/cmod/docs/designs/release-on-screen/design.md) decides when an idle session may be stopped. This design asks the same function.

## Overlaps

none

## Plan

1. The restart in `cmod serve`'s 30-second check, after which an idle agent takes its waiting messages.

## Verification

`env -C cli bun test tests/release.test.ts`:

- A test: an unreached session that is idle, with a message waiting, is restarted at two minutes and once.
- A test: one in a turn is restarted at the first check after its turn ends.
- A test: none is restarted with no message waiting, at a dialog, with background work, or shown in the last 90 seconds.
- A test: a session whose mods stop again after each restart is restarted three times in five minutes, and then only logged.

In a real session in a hidden terminal, with a test build of the cmod plugin that loops forever while a file exists:

- Send three prompts, so Claude Code unloads the plugin, then delete the file and post to the session's thread. The session restarts by itself and answers the post within three minutes.

## Done when

An idle session whose cmod plugin Claude Code stopped takes a waiting message within three minutes, with nobody touching it, in the real run above.

## Revisions

- 1: the first.
