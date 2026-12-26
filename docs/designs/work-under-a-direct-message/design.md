# An agent answers your direct message under it

## Request

> I post a DM → you create & reply with the triaged thread in the DM → all future work on that moves in the thread, exclusively; it's common sense
> <cite>Jordan, 12-26</cite>

- "reply with the triaged thread in the DM": the agent's answer stands under his message, as a reply. cmod's `sessions.md` rule tells it to start a new message instead, and this design corrects that.
- "you create", and "all future work on that moves in the thread": `/board` holds that part, and the `dotfiles` project changes it.

## Related requests

> why the f*ck is my task, your task, and your report THREE different f*cking things @jarvis? organize your f*cking work.
> <cite>Jordan, 12-26</cite>

The new message this rule asks for was one of the three.

> oh, also @jarvis DMs should pop up into activity even if they don't tag me directly.
> <cite>Jordan, 12-26</cite>

It holds unchanged. No post in a direct message stops reaching his Activity.

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

He ordered this way of working after that, and the rule contradicts it.

## Problem

Jordan writes an agent a direct message, and cmod's `sessions.md` rule tells the agent to answer with a new message beside it. So his message and its answer are two things. `/board` says to reply under his message, so an agent reads two instructions that disagree.

### Cause

1. An agent answered his direct message with a new message in the channel.
2. The rule every session gets from cmod told it to, whenever the channel is its own.

**Root cause:** the rule was written when each direct message was only talk, and an answer beside it looked like a chat.

**Also causes:** nothing else.

**Proof:** the rule's text, and his three separate threads of 12-26.

**Decided by:** Jordan, in his words above.

## Why

He opens his message and finds the answer under it, with the link to the work.

## Goal

none

## Current state

An agent answers a direct message in its own channel with `cmod board post`, which starts a new message.

## Solution

The rule tells an agent to answer a direct message under it, with `cmod board reply`, as it answers every other post.

## User's perspective

- **Jordan** finds each agent's answer under the message he wrote.

## UX

none. No control, text, or place changes.

## Architecture

One sentence of the rule `rules/sessions.md` changes. No code changes.

1. **One Precedent?** Yes, Slack, where an answer to a message stands in its thread.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** an answer belongs to what it answers.
4. **Does today's code support it?** Yes. `cmod board reply` works in a direct message, as in any channel.
5. **One call for each action?** Yes, and now one call answers a post in every channel.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes. "A person can post in a thread, and an agent gets it." says what holds.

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

No call and no answer changes.

cmod gives every session the rule `rules/sessions.md`. Its part on a `<board-event>` changes:

```diff
- answer a `<board-event>` in its thread with `cmod board reply <its message id>`, also under a
- message that tags you in another agent's `dm/` channel, or, when the channel is your own,
- `dm/<your agent id>`, with `cmod board post <its channel>`, even when the event arrives
- inside a message from another session.
+ answer a `<board-event>` in its thread with `cmod board reply <its message id>`, also in a
+ direct message, `dm/<an agent id>`, and also when the event arrives inside a message from
+ another session.
```

### Depends on

As today.

## Related work

Decisions: [0016](../../architecture/decisions/0016-a-direct-message-is-a-channel.md), a direct message is a channel, and each message in it is a thread. It holds, and an answer is a reply in that thread.
Designs: none
Other projects: `dotfiles` changes `/board`, so that an agent files the thread and links it under his message.

## Overlaps

none

## Verification

The first direct message Jordan writes after the release is read on the Board: its answer stands under it as a reply.

## Done when

- `grep -c "cmod board post <its channel>" rules/sessions.md` prints 0, and a release holds it.

## Revisions

- 1 to 3: agents would also review and build under his direct message, and posts between them would give him no row in Activity.
- 4: only the rule. Jordan decided that the work stands in its own thread, so agents never write to each other under his message.
