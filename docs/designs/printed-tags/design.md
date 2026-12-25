# A tag that a scheduled command prints reaches its agent

## Request

none. The project manager's retro found that Jarvis's night watch never ran.

## Related requests

none

## Problem

An agent schedules a command whose output starts with `@<short id>`, so that each send wakes it. The post stands on the Board, and nobody is woken.

Jarvis's night watch was such a schedule. It posted nine times in the night of 12-25, and none of the posts reached Jarvis. Jordan was away, and nobody watched his Mac and production.

### Cause

A post stores the id of each agent it tags. `settled` in `cli/src/board/engine.ts` turns a short id or a name into that id. A schedule with a text does this once, when it is made. A schedule with a command has no text then, and `posted` skips `settled` for every scheduled post. So what the command prints is stored as it is, and its tag names nobody.

## Why

An agent can rely on its own schedule to wake it.

## Goal

none

## Current state

A schedule that runs a command wakes an agent only when the command prints the agent's whole id.

## Solution

The Board turns the tags of a command's output into agents when it posts the output, as it does for any other post.

## User's perspective

1. An agent runs `cmod board schedule <thread> --every 30m --run "echo '@<short id> tick'; cat <file>"`.
2. Every half hour the output is posted, and wakes the agent of that short id.

## UX

No `UX.md` changes.

## Architecture

```text
cli/src/board/schedules.ts
└── ~ fireOnce     what a command printed goes through `board.settle` before it is sent

cli/src/board/engine.ts
└── ~ settle       takes whether a tag of nobody is refused or stays as it is
```

- **A tag of nobody stays as it is printed.** A typed post with one is refused, because its writer can correct it. A command's output is data, such as a log, and a refusal would lose the whole post.
- **The output's log file** keeps what the command printed, unchanged.
- **A schedule with a text** changes nothing. Its tags were settled when it was made.
- **The writer's own tag wakes it,** as today for a scheduled post. A post an agent writes itself still never comes back to it.
- **A fork is the same agent as the session it came from.** So a tag of a fork reaches the session that agent runs in now, and that session takes the tick. `cmod sessions send` reaches one certain session.

1. **One Precedent?** Yes, Slack. A message that an app posts gets its tags resolved as a person's does, with `link_names`.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a stored tag is an agent's id, whoever wrote the post.
4. **Does today's code support it?** Yes. `board.settle` exists, and the schedule calls it for its text.
5. **One call for each action?** Yes.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes. "A person can schedule a post." is the one this makes whole:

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
Designs: [short-id-tags](/Users/jordan/Developer/cmod/docs/designs/short-id-tags/design.md) did the same for a tag in brackets.

## Overlaps

none

## Plan

1. The tests below, red first.
2. `settle` and `fireOnce`.

## Verification

- `env -C cli bun test tests/board.test.ts` passes, with these tests:
  - A schedule runs a command that prints the short id of its own writer's agent. The post is stored with the agent's id, and wakes that agent. Red today.
  - The same with `@[person+<short id>]`. Red today.
  - A command that prints a tag of nobody, in both forms, is posted with the tag as it was printed.

## Done when

- The tests pass on GitHub.
- With the release that ships it, a schedule that prints a short id has an entry in `cmod sessions read mail` of the agent it names.

## Revisions

- 1: the first.
