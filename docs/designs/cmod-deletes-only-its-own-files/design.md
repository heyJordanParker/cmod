# A file a mod keeps in its data folder stays until the mod is removed

## Request

None of Jordan's posts. oneclaude lost files this way on 12-26, and Jarvis asked for this change.

## Related requests

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

This one loses data, so it is one.

## Problem

A mod author keeps what a mod can't build again in `mod.dataFolder`, as the guide says. cmod deletes some of those files. oneclaude's proxy kept one record for each session in the `sessions` folder there. Of 3,572 sessions it had counted since 12-17, 3,263 had no record left on devbox, and 92 million tokens of one session then counted under no project.

### Cause

1. The proxy restarted and found no record, because `cmod serve` had deleted it. `forgetEndedSessionFiles` in `cli/src/session-files.ts` runs 30 seconds after `cmod serve` starts and then every day. It deletes each `.json` and `.tmp` file in `data/<mod>/sessions` that is a day old, unless it names a transcript that exists.
2. A record of the proxy names no transcript, so cmod took it for its own. The function never checks who wrote a file.
3. The author could not know. `core/docs/mod.md` gives the whole folder to the mod, and only the changelog says that cmod writes in `sessions` there.

**Root cause:** the decision of 12-23 to keep cmod's session values inside the mod's own folder, with no word in the guide and with a cleanup that counts every file there as cmod's.

**Also causes:** nothing else anybody met, on the Board and in the designs of cmod, oneclaude, and totalrecall.

**Proof:** oneclaude ran cmod's cleanup on a folder with a 25 hour old record. cmod deleted the record in `sessions` and kept the same record in a folder of its own. The first test under Verification fails on today's code.

**Decided by:** cmod's orchestrator.

## Why

A mod author can trust the data folder with what a person can't get back.

## Goal

none

## Current state

A `.json` or `.tmp` file a mod writes in `sessions` is gone after a day. Nothing tells the author.

## Solution

cmod deletes only a file it wrote itself. The guide says that `sessions` holds cmod's session values, so a mod keeps its files beside that folder.

## User's perspective

- **A mod's author** loses no file to the cleanup, and reads in the guide which folder is cmod's.
- cmod's own files of ended sessions still go after a day.
- A file cmod already deleted does not come back.

## UX

none

## Architecture

```text
~/.local/share/cmod/data/<mod>/
├── <any other file or folder>    the mod writes it, cmod never deletes it before the mod is removed
└── sessions/                     cmod writes the session values here
    ├── <session id>.json                 cmod's: { "transcript"?, "values" }
    ├── <session id>.json.<uuid>.tmp      cmod's: a write that never finished
-   └── any other .json or .tmp           deleted after a day
+   └── any other file                    stays
```

A `.json` file is cmod's when it holds a JSON object with a `values` object and no key but `transcript` and `values`, the `SessionRecord` that `core/src/runtime/session-files.ts` writes. A `.tmp` file is cmod's when its name is a session file's name, a UUID, and `.tmp`. A file that is not JSON stays, and the cleanup goes on with the next one.

1. **One Precedent?** Yes, VS Code, as today: an extension's `globalStorageUri` is its own until it is uninstalled.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the one fact needed is who wrote a file. Its name and content already hold it.
4. **Does today's code support it?** Yes. The cleanup already reads each file it may delete. To move the session values out of the mod's folder is a change of the architecture, which waits for the rewrite.
5. **One call for each action?** Yes. No call is added.

A session's start does not change. The cleanup reads the same files as today.

### Decision

none

## The mod library, `core`

### Capabilities

```diff
  - A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
  - A mod author can keep values for a session, a project, and a computer.
+ - A mod author can keep files in a mod's data folder until the mod is removed.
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

As today, VS Code's extension API.

### API

No call or type changes. The `dataFolder` entry of `core/docs/mod.md` gains two sentences after "It holds what the mod cannot rebuild, such as a chat history":

```diff
+ cmod keeps the values of `state.session` in the `sessions` folder there and deletes
+ those of ended sessions, so keep the mod's own files outside `sessions`.
```

### Depends on

As today.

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

No call or type changes.

### Depends on

As today.

## Related work

Decisions: [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes.
Designs: none
Other projects: oneclaude moved its records to a folder of its own, and waits for nothing here.

## Overlaps

`data/<mod>/sessions`: cmod owns it. The rest of `data/<mod>` is the mod's.

## Verification

`bun test tests/session-files.test.ts` in `cli`, with each new case red first. The files are two days old:

- A JSON object with other keys, a JSON array, a `.json` file that is not JSON, and a `.tmp` file with another name all stay.
- cmod's own file of a session whose transcript is gone goes, also when a file that is not JSON comes before it.
- cmod's own file with no `transcript` goes, and so does its unfinished `.tmp` file.
- The cases of today's test still hold.

## Done when

- Those tests pass on GitHub, and a release holds them.
- `core/docs/mod.md` names `sessions` as cmod's.

## Revisions

- 1: the first.
