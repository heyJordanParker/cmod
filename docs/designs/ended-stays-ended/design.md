# A session you end stays ended

## Request

none. A retro of the agents' work found it: Dent ended a session, and it came back six times.

## Related requests

none about an ended session's messages. Two rules of Jordan's bound it: a post on the Board reaches its agent, and a person's message enters its session once.

## Problem

An agent ends a session it no longer needs. `cmod` answers that it ended, and the session starts again by itself. Dent ended one at 20:28Z on 12-23. It started again 44 seconds later, and five more times until 01:09Z. The next day two test sessions of cmod's own orchestrator came back the same way, and `cmod sessions delete` then refused them, because they ran.

On Jordan's Mac, `mail.sqlite` holds 1,949 sessions that somebody ended. At least 10 of them took a message after their end that was sent before it. The true count is higher, because a session that starts again in a terminal loses the record of its end. Another 13 had ended themselves, and starting those was right.

Each one is a Claude Code process that does nothing, on a Mac that has too many.

### Cause

`cmod serve` starts an ended session to hand it a waiting message. It does not compare the time of the message with the time of the end.

With it taken away: in a copy of the code, `deliver` refuses a message older than the end. A session with a note and a prompt from before its end is started 0 times, and both senders are told. A prompt sent after the end starts it once.
With it back: the same session is started at once for the note.

## Why

An agent that cleans up is done after one command, and a message nobody will read is known to its sender.

## Goal

none

## Current state

The ended session starts, takes the old message, and works on it. Whoever ended it finds out by looking.

## Solution

A message another session sent before the end no longer starts the ended session. Its sender gets the note cmod already sends for a refused message. A message sent after the end starts the session, as today.

## User's perspective

- A session an agent or a person ends has no process afterwards, and can be deleted.
- An agent whose message was not read hears it, and can send it again. That starts the session.
- A Board post still reaches its agent, and what a person typed still reaches its session, also when it was sent before the end.
- They give up one thing: a message sent just before someone else ends the session is no longer worked on unless its sender sends it again.

## UX

1. Dent sends a session a note, and 17 seconds later ends it.
2. The session ends. The note did not reach it.
3. Dent reads: `Mail 412 to session <id> was refused: the session was ended before it took this message`.
4. Nothing starts.

No `UX.md` changes.

## Architecture

```text
cmod serve
└── deliver(session)              each waiting message, in its order
    ├── the session runs          → handed over, as today
    ├── its agent runs elsewhere  → moved there, as today
    └── it ended                  + sent before an end somebody asked for?
        ├── no                    → starts the session, as today
        ├── yes, a session's    + → refuseMail: marked failed, and the sender gets a note
        │                             unless somebody ended the sender too
        ├── yes, cmod's own     + → marked failed, and nobody gets a note
        ├── yes, handed on      + → notStarted: goes back to the session that handed it on
        └── yes, a Board post or a person's → starts the session, as today
```

- **An end somebody asked for** is a kept end whose `reason` is `end` and which has a `by`. A session that ends itself, such as an idle branch of an agent, has no `by`, and 636 ends on that Mac are such. Those still take what waits. So do sessions that ended by a restart, a release, a crash, or a shutdown.
- **The place** is `deliver` in `core/src/runtime/interfaces.ts`, right before it starts a session. Every way there passes it: the end itself, a retry, a new `cmod serve`, and a message that comes later.
- **The time of the end** is the one `keptSessions` holds. A session's next start clears it, so a later end is compared by itself.
- **A message the session was just taking** is settled first by `askHeld`, as today. Found in the conversation, it is finished and nobody is told anything.
- **A message `cmod serve` wrote itself**, a task's answer or the note of `wait --notify`, names the session it tells about in `from`. A refusal note would go there and could start a session that ended too. So it is only marked failed. The answer stays readable in the task's own conversation.
- **A sender that somebody ended too** gets no note, because the note is newer than its end and would start it. The message is marked failed, and `cmod sessions read mail` of the ended session shows why. A sender that ended itself still gets the note.
- **A handed-on message** goes back at every end, also one with no `by`, and also when no conversation of the ended session is listed. Today that happens only at an end at a question, in `endAtQuestion`. Its loop goes, because `deliver` does the same.

**What it costs:** one read of the session's row before a start of about 2 seconds or more. Nothing waits longer.

**What is stored:** nothing new.

1. **One Precedent?** Yes, VS Code, unchanged: a call to a stopped extension host is rejected to its caller, and starts no new host.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the time of the end and the time of each message, each stored once today. The rest is worked out from them.
4. **Does today's code support it?** Yes. The end, its asker, and the refusal with its note exist.
5. **One call for each action?** Yes. `end` stays one call with no option.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes:

#### Mods

- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can change what cmod itself does for all their mods.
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
- A person can set once, in a role, what every agent with that role does.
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
- A person can see that a session waits at a question, also one that asks before its first turn. (not built)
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
- An app can read only the parts of a task or an Inbox item that it draws.
- An agent can do all of this too.
- A person can correct a post they sent, and the agent that got it hears the correction.
- An agent can ask a person, and is woken by the answer.
- A person can read a question that stops a session on the Board, and answer it there. (not built)
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's shared process, unchanged.

### API

No call changes. `end` of `cmod/Sessions` and `cmod sessions end` say in their docs what becomes of a waiting message.

### Depends on

`@cmodjs/core`, as today.

## Related work

- [waiting-session](/Users/jordan/Developer/cmod/docs/designs/waiting-session/design.md) ends a session at a question and sends a handed-on message back. This one does that at every end.
- [deaf-session](/Users/jordan/Developer/cmod/docs/designs/deaf-session/design.md) and `askHeld` settle whether a message was taken.

## Overlaps

none

## Plan

1. The check in `deliver`, after which an ended session stays ended.
2. `endAtQuestion` loses its loop, with its test green.
3. The docs of `end`.

## Verification

`env -C core bun test tests/runtime/interfaces.test.ts`, each red first where today's code fails it:

- A note and a prompt sent before an end by another session: no start, both failed, and the sender holds two notes.
- A prompt sent after the end: one start, for that prompt.
- A Board post and a person's message sent before the end: one start, as today.
- An end with no `by`: one start, as today.
- A parent is ended while a child's answer waits for it, and the child ended too: neither starts, and the child gets no note.
- A session's prompt waits for a session, and somebody ends both: neither starts, and the prompt is marked failed.
- A handed-on message at an end in no question: it goes back to the session that handed it on.

`env -C cli bun test tests/questions.test.ts`: the end at a question passes unchanged.

In a test home with a real session: send a note and a prompt while its turn runs, end it, and look 15 minutes later.

## Done when

In that run the session has no process after 15 minutes, `cmod sessions delete` deletes it, the sender's conversation holds both notes, and in a second session a prompt sent after the end starts it once. When the sender was ended too, the sender has no process either.

## Revisions

- 3: a sender that somebody ended too is not started by the note, and a handed-on message goes back at an end with no `by`.
- 2: counts only the sessions somebody ended.
- 1: the first.
