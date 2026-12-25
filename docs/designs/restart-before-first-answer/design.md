# A session restarted before its first answer comes back as it was started

## Request

none. An agent hit it in three test sessions while it checked another fix.

## Related requests

none

## Problem

A person starts a session and restarts it before its first answer. The pane they look at closes with `no session <id> on any of your devices`. The session starts again in a terminal nothing shows, without its first prompt, on the default model, and with the default permissions.

I repeated it on 35.4.0. The session was started with `--model haiku` and a prompt, and restarted 5 seconds later:

```text
first process    claude --session-id <id> --permission-mode bypassPermissions --model haiku --name …
second process   claude --session-id <id> --name …
```

The second one never got the prompt, and the pane had ended.

### Cause

Claude Code writes a conversation's file with its first answer, so until then cmod's own record is all there is. That record keeps `data`, how a row of the session looks. It never keeps how the session was asked to start. So `startAgain` in `cli/src/serve.ts` starts one with a folder and a title.

The pane ends for the same reason. While neither process runs, `computer.session` finds no launch and no conversation, and answers that no such session exists.

## Why

A person can restart a session at any moment, and it goes on with what they asked for.

## Goal

none

## Current state

The restart loses the prompt, the model, the permissions, and the pane.

## Solution

The session's record keeps the start as it was asked for, until the session has a conversation. A restart starts the session from it. While that restart runs, the record also answers for the session, so the pane waits and then shows the new terminal.

## User's perspective

1. A person starts a session on Haiku with a prompt, and restarts it before it answers.
2. The pane shows the new terminal. The session answers the prompt, on Haiku.

## UX

No `UX.md` changes.

## Architecture

```text
cmod.sqlite, a session's record
├── data                         how its row looks          unchanged
└── + start: SessionStartWire    the start as it was asked for, with its prompt

cli/src/serve.ts
├── ~ startOn          hands `launch` the start, which writes it beside `data`
├── ~ startAgain       starts from `start`, with what the person chose since on top
└── ~ computer.session answers from `data` while the session restarts
```

- **`start` lives exactly as long as `data`.** `claimLaunch` writes both at a start, and drops both when the session is resumed, because its conversation then holds everything.
- **What the person chose since wins.** A model, an effort, an agent, or a title changed before the restart goes over the one in `start`, as `chosenFor` does today.
- **The prompt goes in once.** `startAgain` runs only for a session with no conversation, so the first process answered nothing.
- **A crash before the first answer takes the same path.** `restartOwed` passes the metadata and the harness itself today. It uses `start` instead, so there is one way.
- **A session restarts** from the moment `reopening` holds it, or its record owes a restart, until its new process runs. Outside that time a session with no conversation and no process stays unknown, as today.
- **A record from before this has no `start`.** It starts again with what `data` holds, as today.
- **A fork is never started twice.** It has a conversation from its start, so it is resumed.

The fault today: two calls each pass on the parts of a start they thought of. The rule: a session is started again from the start itself.

1. **One Precedent?** Yes, Docker. A container keeps the `Config` it was created with, and `docker restart` starts it from that.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the asked start is the one source. `data` is made from it.
4. **Does today's code support it?** Yes. `data` already has the lifetime that `start` needs, and `startOn` already takes a `SessionStartWire`.
5. **One call for each action?** Yes.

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
- A person can update cmod together with the mod that connects it to their harness.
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
- A person can see that a session waits at a question, also one that asks before its first turn.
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
- A person can read a question that stops a session on the Board, and answer it there.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's shared process, unchanged.

### API

No call changes.

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none
Designs: none

## Overlaps

none

## Plan

1. The tests below, red first.
2. `start` in the record, and `startAgain` from it.
3. The answer for a session that restarts.

## Verification

- `env -C cli bun test tests/serve.test.ts tests/sessions.test.ts` passes, with these tests:
  - A session started with a prompt, a model, an effort, options, and metadata, restarted before it has a conversation, starts again with the same arguments. Red today.
  - The same after a crash. Red today for the prompt and the model.
  - A model changed before the restart is the one the new process gets.
  - `cmod/Sessions.session` answers for that session at every moment of the restart, and for a session that ended with no conversation it still answers that there is none.
- In real Claude Code: a session on Haiku with a prompt is restarted 3 seconds after its start, with `cmod sessions attach` open on it. The pane shows the new terminal, and the prompt is answered once, on Haiku.

## Done when

- The four tests pass on GitHub, and the run in real Claude Code holds.

## Revisions

- 1: the first.
