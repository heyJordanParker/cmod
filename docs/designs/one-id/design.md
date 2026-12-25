# An agent and a thread have one id each, on every computer

## Request

> HOW THE F*CK DID THOSE HAPPEN?
>
> WE LITERALLY IMPLEMENTED DCURABLE F*CKING IDS TO AVOID THE FUCKIGN ID PROBLEM???
> <cite>Jordan, 12-23</cite>

## Related requests

> your architecture is buggy & allows for 3000 fucking edge caes. You need to fix the root fucking cause. Figure out what that is & propose a coherent rewrite on the board.
> <cite>Jordan, 12-23</cite>

## Problem

An agent assigned an urgent task to a builder on another computer, by the id of the builder's session. The task stood still for 51 minutes, because the Board told an agent that no session runs as. An owner of a Goal asked the Board for its threads and read "no tasks", while its threads carried the label. In the eight days before, an agent could not claim its own task, a block never ended, and a tag woke nobody. That took at least 12 fixes.

### Cause

Two kinds of thing have more than one id, and code translates between them wherever it remembers to.

- **An agent.** `agentOf` in `cli/src/serve.ts` makes a new random id for each session it meets first, also for one that another computer runs. That computer made its own. On Jordan's Mac 2,117 of 9,105 rows are for sessions of other computers, and 51 of the 213 agents the Board names are unknown there.
- **A thread.** A thread from before the ids of today is stored under its old id, in 22,495 of 103,728 entries. `aliases.ts` translates a text only when it is nothing but an id, so the id in `goal=<id>` stays as it is and matches nothing. 28,618 entries name their author by a session.

## Why

An agent acts on what the Board tells it. When it is told under an id nobody listens to, work stands still, and no one sees why.

## Goal

none

## Current state

Each computer names agents for itself, and seven files translate old ids.

## Solution

An agent's id comes from its first session's id by one fixed rule, so every computer makes the same one. Each agent has one record, copied to every computer, that lists its older names. Then the Board's entries are rewritten once to the ids of today, and the translations go.

## User's perspective

- **An agent** assigns, tags, or blocks by any name, and the session behind it hears, on whichever computer it runs.
- **An owner of a Goal** lists its threads by the label, also of an old Goal.
- **Jordan** opens an old link or types an old id, and lands in the same thread as today.

## UX

none

## Architecture

```text
an id comes in: a command, a call, a label, a link
~ └── resolve(text) -> the one id of the agent or the thread
~     ├── a session id, or its first 8 characters -> its agent, by the agent's record
~     └── an old thread id                        -> its th_ id, by the thread's own `was`

cmod.sqlite
~ ├── agents   one record for each agent: its main session, its older names in `was`,
~ │            what it was forked from. Copied to every computer.
~ └── board    actors as ag_, threads and replies as th_, in every entry

- mail.sqlite: agents, agent_sessions   <- who an agent is, for this computer alone
- aliases.ts, canon.ts, canonicalId     <- translate at each place that remembers to
```

- **A new agent's id** is `agentIdOfName` of its first session's id. A computer that meets a session it has no record of gives the same answer as the one that runs it.
- **A fork is a new agent, and a restart, a `/clear`, and a branch stay the agent they were.** The computer that runs the session writes that into the agent's record.
- **The computer that runs a session is right about its agent.** An id another computer made for it goes into `was` of the right one.
- **`resolve` stands at the door of `cmod serve`,** in one place for every call, and also reads the value of a label filter and of a label that is set. Behind it nothing compares two kinds of id.

### The two releases

The rewrite needs every agent's record on every computer, so it comes a release later. This is the migration of [one record](../one-record/migration.md), which was tried on a copy of this Board: 107,581 records changed in 17 s, no two old names gave the same new one, and a second run changed nothing.

1. **The first release** gives new agents the fixed id, writes the agents' records, and resolves by them. The Board still translates what it stored.
2. **The second release** keeps a copy of the file, rewrites the Board's entries in parts of 500, and deletes the translations. It goes out once each computer holds the agents of the others, which the release checks.

A rewritten entry follows only from the old one and the agents' records, so two computers that rewrite the same entry end with the same one. An entry that arrives from a computer on an older version is rewritten as it arrives.

1. **One Precedent?** Yes, the Board's own, whose records name each person and thread by one id. For the older names it copies how GitHub keeps a renamed repository: the old name redirects.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** an agent, a thread, and the names each had before.
4. **Does today's code support it?** Yes. The store copies a database to every computer already, and `agentIdOfName` exists.
5. **One call for each action?** Yes, the ones of today.

### Decision

An agent's id follows from its first session's id, and cmod stores no second id for an agent or a thread.

Record it in `docs/architecture/decisions/`: agents run on several computers that are not always connected, so an id each of them can make alone is the only one they agree on. It rejects a random id that one computer hands to the others, because a computer that hasn't heard it yet makes a second one.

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

No call changes. `core/docs/board.md` says that every call takes any name of an agent or a thread and answers with its one id.

### Depends on

As today.

## The cmod program, `cli`

### Capabilities

"A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now" becomes true across computers. No line changes.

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

No command changes. A person types every name, short id, and old id they type today.

### Depends on

As today. anyhost copies the new database as it copies the others.

## Related work

Designs: [one-record](../one-record/design.md), whose part about ids this is. [agent-by-name](../agent-by-name/design.md) and [short-id-tags](../short-id-tags/design.md), whose rules `resolve` keeps.

## Overlaps

The design of sessions that every computer reaches keeps an agent's id as it stands here, and reads the agents' records.

## Plan

1. The fixed id, the agents' records, and `resolve`. One release.
2. The rewrite, and the deletion of `aliases.ts`, `canon.ts`, and `canonicalId`. The next release.

## Verification

In `cli/tests/`, each red first:

- Two `cmod serve` that share a store and haven't met: one runs a session, the other assigns it a task by its session id. The session is told, and both name the same agent.
- The same with an agent id the second made at random before the update.
- A fork gets an id of its own, and a restart, a `/clear`, and a branch keep theirs, on both.
- A label with an old thread's id, set and filtered, finds the thread.
- An old link, an old reply id, and a short id each open what they open today.
- The rewrite, stopped halfway and started again, ends with the same entries as one that ran through.

On a sealed copy of Jordan's Board, with the released program and the new one: each of the fourteen Goals lists the threads that carry its label, and every inbox, claim, and block reads the same.

## Done when

- Those tests pass on GitHub.
- On Jordan's Mac, `cmod board tasks list --label goal=<id>` lists the threads of each open Goal.
- `cli/src/board/aliases.ts` and `cli/src/board/canon.ts` are gone.

## Revisions

- 1: the first.
