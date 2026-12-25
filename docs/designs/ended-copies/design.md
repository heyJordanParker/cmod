# An ended test session leaves no program on the disk

## Request

none. An agent found it while another project's release check waited for disk space.

## Related requests

none

## Problem

An agent that tests a build of a mod runs `cmod sessions start --plugin-dir <folder>`. cmod builds that folder's program for the session, 85 to 135 MB, and keeps it after the session has ended. Jordan's Mac holds 114 of them, and none of their sessions runs. Deleting them frees 9.5 GB. The disk is 96% full, and a release check of another project refuses to start on it.

### Cause

`prepareDevelopment` in `cli/src/launch.ts` writes the program to `development/<session>/programs`, and only `cmod sessions delete` removes it. The sweep in `cmod serve`, `tearDownEndedDevelopmentMods`, removes the mods an ended test session set up, and never its program. A reopened session needs the program, because `resumeSession` reads the session's folders from `development/<session>.json` and builds nothing.

## Why

The disk keeps its space for the person's own work, with nobody cleaning up after an agent's tests.

## Goal

none

## Current state

Each test session adds about 85 MB for good.

## Solution

The sweep deletes the program of each session that has ended. Reopening such a session builds it again from the folder it was started with.

## User's perspective

1. An agent ends its test session. Within 11 minutes its program is gone from the disk.
2. The agent opens the session again. It runs its own build, and that one start takes the build's time longer.

## UX

No `UX.md` changes.

## Architecture

```text
cli/src/development-mods.ts
└── ~ tearDownEndedDevelopmentMods    also deletes development/<session>/ of a session
      that does not run and whose development/<session>.json is older than 10 minutes

cli/src/launch.ts
└── ~ resumeSession                   writes development/<session>.json again, then builds
      the program when development/<session>/ is missing
```

- **`development/<session>.json` stays.** It holds the folders in under 200 bytes, and the reopen needs them.
- **The 10 minutes** cover a session that is starting. Its program is built before the session runs, so the sweep would delete it. Each start and each reopen writes the file first, so its age says when the last one began.
- **A reopen with the program still there builds nothing**, as today.
- **A folder that is gone, or a build that fails, never stops a reopen.** The session opens with the installed program, as it does today without a copy, and `cmod serve` logs the failure with the folder's name.
- **A session cmod's index no longer knows** does not run, so its program goes too.

1. **One Precedent?** Yes, `systemd-tmpfiles`, which deletes a program's leftover files by age and keeps what is in use.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the folders a session was started with are the one record. Its program is built from them.
4. **Does today's code support it?** Yes. The sweep runs each minute and knows which sessions run.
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

1. The four tests below, red first where today's code fails them.
2. The delete in the sweep, and the build in the reopen.

## Verification

- `env -C cli bun test tests/serve.test.ts tests/sessions.test.ts` passes, with these tests:
  - The program of an ended session is gone after the sweep, and its `.json` stays. Red today.
  - That session opens again and runs the program built from its folder.
  - The programs of a running session, and of one started less than 10 minutes ago, stay.
  - A session whose folder is gone still opens, and the log names the folder.

## Done when

- The four tests pass on GitHub.
- After the release that ships it, `development/` on Jordan's Mac holds programs of running sessions only, and `df` shows the space back.

## Revisions

- 1: the first.
