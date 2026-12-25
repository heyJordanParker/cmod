# A read of the sessions waits for no adapter

## Request

> and cmod, make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant.
> <cite>Jordan, 12-22</cite>

## Related requests

none

## Problem

On Jordan's MacBook a list of every session took 8 to 40 seconds after an update, and a message, a name, and a page of a conversation waited behind it. The web app, Herdr, and every agent ask for these all the time.

### Cause

**One thread answers every read of the index, and that thread stops while it asks the Claude Code adapter.** `answeredTurnsOf` in `cli/src/history.ts` reads the last reply of each session that runs without a cmod plugin. The index holds only the reply's place, so the thread asks the adapter for its text, and does nothing else until the answer comes.

What `cmod serve` wrote about one minute, while the adapter was starting again:

```text
getSession     5 answers, 30.0 s of the thread, up to 85 waiting
listSessions   1 answer,  30.0 s of the thread, up to 12 waiting
titlesOf       1 answer,   0.0 s of the thread, 61.1 s waiting for it
```

30 seconds is the limit of one call to the adapter. So one call that got no answer held every read. In a normal minute a list runs for 0.1 to 0.4 s and one session for 6 ms, and each still waits for its turn.

**The same question is asked far too often.** In one minute `getSession` ran 1,753 times, 1,006 of them for `routes`.

**A call that comes too late makes cmod ask twice more, and the second one is the most expensive there is.** This is what 36.1.0 showed on the MacBook. After each start of `cmod serve`, every list of all sessions and every page waited for minutes, once for 13. `holds` in `cli/src/harness-source.ts` finds out whether the adapter has a session. It asks for no messages of it, and when that fails for any reason, it asks for the session's `state`. The adapter reads the conversation on from its last kept place for that, up to the whole of it.

```text
a page of a session, while the adapter's queue is full
├── messages of nothing     30 s, then cmod gives up
├── state                   30 s, then cmod gives up
└── the next reader asks the same again
```

The log shows it: each step of the index ran for 60.0 s, two limits of 30 s, and `cmod/Harness.state` passed its limit 252 times. The adapter answers every read in turn on one thread, also those cmod gave up on, so its queue grows faster than it empties. A new adapter process, with an empty queue, answered within half a minute, twice, on 36.0.1 and on 36.1.0.

## Why

Whoever looks at their sessions sees them at once, whatever the adapter does.

## Goal

none

## Current state

A list, a name, and a page of a conversation wait until the adapter has answered for each session without a plugin.

## Solution

The index's reading thread reads the index, and nothing else. `cmod serve` asks the adapter for the last replies itself, side by side, and keeps each one.

A call the adapter did not answer in time ends there. cmod asks no second question about it.

## User's perspective

- **A list of every session** comes at once, also while the adapter starts or is busy.
- **What they may miss:** the last line of a session without a cmod plugin, for as long as the adapter does not answer. The next list has it.

## UX

none

## Architecture

```text
a list, or one session
├── the reading thread          answers rows from the index
~ │                             a session without a plugin gets the place of its last reply
~ └── cmod serve, on its own thread
~     ├── that reply is kept already  -> it is added
~     └── it is not                   -> the adapter is asked, for all of them at once
~         ├── within 1 s              -> added, and kept by its session and its place
~         └── later                   -> the answer goes without it, and the late text is kept
```

- **A kept reply never gets old,** because a new reply has a new place. The oldest are dropped past 1,000.
- **A read of messages** still needs the adapter, because it is the text that is asked for. It gets a thread of its own, so a list, a name, and one session never wait behind it.
- **`routes`** asks for a session each time it looks where to send something. It asks only whether the index holds the session and who runs it, once for each change of the session.

```text
does the adapter have this session?
├── messages of nothing
│     ├── it answers                              -> yes
│     ├── it answers "not held"                   -> no
│     ├── it answers with an error of its own     -> its state says, as today
~     └── no answer: the limit passed, the call
~         was cancelled, or the connection closed -> the read fails with that error
```

- **The same holds after a page that failed.** `changes` asks whether the adapter still has the session only when the adapter answered with an error.
- **The adapter drops what cmod gave up on.** cmod tells it already, with `$/cancelRequest`, and its reads don't listen. That part belongs to the adapter's project.

1. **One Precedent?** Yes, dockerd. `docker ps` answers from what dockerd holds, and asks no container.
2. **Do the Modules' Precedents still hold?** Yes, and the test of a list with no adapter holds for a slow one too.
3. **First principles:** rows, and the text of a last reply. Only the text belongs to the adapter.
4. **Does today's code support it?** Yes. The source answers without blocking on the server's own thread already, for `holds`.
5. **One call for each action?** Yes, unchanged.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes.

```diff
  - A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
  - A mod author can keep values for a session, a project, and a computer.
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

As today.

### API

none changes

### Depends on

As today.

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
  - A person can message one agent, apart from the channels everyone lists. (not built)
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

none changes

### Depends on

As today.

## Related work

Designs: [one-lookup-per-session](../one-lookup-per-session/design.md) took away the lists of every conversation.

## Overlaps

none

## Plan

1. The last replies, off the reading thread.
2. The messages, on a thread of their own, and `routes`.
3. No second question after a call without an answer.

## Verification

In `cli/tests/history-index.test.ts` and `cli/tests/serve-harness.test.ts`, each red first:

- An adapter that answers no `messages` call: a list of every session, one session, and the names each answer within 1.5 s.
- The same adapter answers late: the next list holds the last reply, and asks nothing again.
- A page of a conversation that waits 5 s for the adapter: a list asked meanwhile answers at once.
- 100 looks of `routes` at one unchanged session: one read of the index.
- An adapter that never answers `messages`: a page of a session fails at the limit of that one call, and the adapter is asked for no `state`. The same for `changes`.
- An adapter that answers `messages` with an error, and `state` with null: the session counts as not held, as today.

## Done when

- Those tests pass on GitHub.
- On Jordan's MacBook, within a minute after a restart of `cmod serve`, three lists of every session in a row take under 5 s each, and the last message of a session under 1 s. That needs the adapter's part too.

## Revisions

- 1: the first.
- 2: cmod asks nothing more about a call the adapter did not answer, after 36.1.0 stood still for minutes at each start.
