# A message takes a long paste

## Request

> I can't post my long message to dent; check why (we might need to turn long pastes into artifacts & reference them like in claude code… or just allow for longer messages; but likely reference them)
> <cite>Jordan</cite>

- Jordan sends a message to an agent with a long paste in it, and the agent reads every word of it.
- The box shows a long paste as a reference, as Claude Code does.

## Related requests

cmod-web-ui's design for its message box draws the paste as a pill and sends the whole text in the message. It waits on this design.

## Problem

Jordan pasted a long document into a message to Dent, and the Board refused the message, so Dent never got it, and Jordan's words were lost.

## Why

A person says to an agent whatever they need to, in one message, as they do in Claude Code.

## Goal

none

## Current state

`textOf` in `cli/src/board/engine.ts` refuses any message over 10,000 characters with `text_too_long`. `cli/src/board/schedules.ts` repeats the same number at lines 369 and 436 for a scheduled post. A file sent with a message may hold 4 MB, `attachmentBytesMax` in the same file, in the same database.

## Root cause

1. Jordan's message was longer than 10,000 characters.
2. `textOf` refuses it before anything is stored.
3. The limit came with the Board's first commit, 9086e992, with no reason written and no fault it stops. The same database stores a 4 MB file today.

**Root cause:** the decision to cap a message's text at 10,000 characters, a cap no hit fault speaks for.

**Proof:** the code above, and Jordan's refused message.

**Decided by:** cmod's orchestrator, in the Board's first design.

## Solution

A message's text may be as long as a file the Board stores: 4 MB. One constant, `contentMax`, holds that number for a text and a file alike, in `cli/src/board/engine.ts`, and `schedules.ts` imports it in place of its two copies.

Claude Code is the Precedent. Its box shows a long paste as `[Pasted text #1 +120 lines]`, and the prompt carries every word to the model. The Board does the same: cmod-web-ui draws the pill, the message carries the whole text, and an agent gets it whole in its `<board-event>`.

A thread's title leaves a paste out. `titleOf` in `core/src/references.ts` skips a `<pasted_content>` block, so the title is the person's own words, and the paste's first line only when the message holds nothing else.

## Ways

- Store a long paste as an artifact, and put its link in the message: the agent then reads a link, not the words, and has to open it, so a step stands between Jordan and the agent that Claude Code has none of.
- Let the message carry the paste: one step, as Claude Code. This one.

## User's perspective

- **Jordan** sends a message with a paste of any length a person writes or pastes, and the agent answers it, having read all of it.
- **Every person who reads the thread** sees its title in the sender's own words, never a tag.

## UX

As in cmod-web-ui's design for its message box, which cmod-web-ui owns.

## Architecture

```text
cli/src/board/engine.ts
- const textMax = 10_000
- const attachmentBytesMax = 4 * 1024 * 1024
+ export const contentMax = 4 * 1024 * 1024   (a text, in characters, and a file, in bytes)
  textOf refuses only a text over contentMax, and its message names 4 MB
cli/src/board/schedules.ts
- text.length > 10_000 (two places)
+ text.length > contentMax
core/src/references.ts
+ titleOf leaves out each <pasted_content ...>...</pasted_content> block,
  and falls back to the paste's first line when nothing else is left
```

1. **One Precedent?** Yes: Claude Code's pasted text.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a message holds what the person wrote. The Board's one size limit guards the database, and a text and a file weigh the same there.
4. **Does today's code support it?** Yes. The engine stores a 4 MB file today, and a `<board-event>` carries the message's text as JSON.
5. **One call for each action?** Yes.

### Decision

none

### Breadboard

none

## The program, `cli`

### Capabilities

No line changes.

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

### Precedent

As today.

### API

`text_too_long` stays, and now names 4 MB. No call or type changes.

### Depends on

As today.

## The library, `core`

### Capabilities

No line changes.

  - A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
  - A mod author can keep values for a session, a project, and a computer.
  - A mod author can keep files in a mod's data folder until the mod is removed.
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
  - A mod author can have the mod's program decide each Board call of a session.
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

### Precedent

As today.

### API

No call or type changes. `titleOf` keeps its signature.

### Depends on

As today.

## Related work

Decisions: none
Designs: none
Other projects: cmod-web-ui's message box draws the paste.

## Overlaps

none

## Verification

`cli/tests/board.test.ts`, red first: a post and a scheduled post of 200,000 characters are stored and read back whole, and one over 4 MB is refused with `text_too_long`.

`core` test, red first: `titleOf` of a message that opens with a `<pasted_content>` block and ends in the sender's words gives those words, and of a message that is only a paste gives the paste's first line.

Live, with /verify-live: a message of 200,000 characters to a running session reaches it, and the session quotes its last line.

## Done when

- Those tests pass on GitHub, and a release holds them.
- Jordan's long message to Dent posts, and Dent answers its last paragraph.

## Revisions

- Revision 1: a message's text may be 4 MB, one constant with a file's, and a title leaves a paste out.
