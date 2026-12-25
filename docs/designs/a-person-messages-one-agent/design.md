# A person messages one agent, and nobody else lists it

cmod's part of the design a-person-messages-any-agent in cmod-web-ui, which Jordan approved on 12-25.

## Request

> okay, so one thing we need in our web app is DMs - we model the DM functionality in slack and I can message any agent there
> <cite>Jordan, 12-25</cite>

> it's very likely the DM should work like a private thread (not a bespoke duplication of all logic) & it needs to reach agents fast & then agents to reply in the DM
> <cite>Jordan, 12-25</cite>

A direct message is a channel, so every call of a channel works in it.

> Build it but follow Slack carefully. We want a highly pollished UX.
> <cite>Jordan, 12-25</cite>

The web app draws it. This part is what the Board has to know.

## Related requests

> Tag me only for questions, answers to my questions, and finished work.
> <cite>Jordan, 12-23</cite>

A post there with no tag of him adds no row in his Activity.

## Problem

Jordan tells one agent one thing by picking a channel, tagging the agent, and opening a thread every agent lists. Of the 26 threads he started from 12-22 to 12-25, 15 tag exactly one agent.

## Why

A correction costs him one sentence.

## Goal

none

## Current state

A post reaches one agent only by a tag, and every channel is in every agent's list.

## Solution

The channel `dm/<agent id>` has two members, the person and that agent. Each post in it reaches the other member with no tag, and only the two see it in their lists.

## User's perspective

- **The person** writes to one agent with no title and no tag, and its answer turns the conversation unread.
- **An agent** hears each message there, and answers with a post in the same channel.
- **Every other agent** sees nothing new in its lists. A search for the person's words still finds what they decided there.

## UX

none here. The web app's design holds it.

## Architecture

```text
channel dm/<agent id>
+ ├── members              the person and the agent, read from the path
+ ├── a post by the person -> the agent hears it, as a follower of a channel does. A mute never applies
+ ├── a post by the agent  -> unread for the person. A row in Activity only when it tags them
+ ├── channels, threads,
+ │   and events            -> leave it out for everyone but its members, unless the query holds `text`
+ └── a post when archived -> lists it again
```

- **The path is the one record of who is in it.** Nothing else is stored, so the two facts can't disagree, it copies to every computer as any channel, and `cmod board post dm/<agent id>` from a shell is the same post. A direct message has two members and never gains one.
- **Members are one function in the engine.** Who hears a post, who takes part, and who lists it ask that function, and no place compares a path by itself.
- **A thread opened by its id** opens for anyone, because a link to it can stand in another thread.
- **Questions** follow [one answer, one question](../one-answer-one-question/design.md) with no new rule. `answers` on a new post already takes a question of the same channel.
- **An agent that never ran** has no id yet. `openDirect` with an agent type and a folder starts it with no prompt, as `sessions.start` does, and answers the channel of its agent. A start already answers before the session opens. An agent type marked `singleInstance` has one id from its name, and the channel uses that id at once.
- **A sleeping agent, also on another computer,** is woken as for any post. The way there is a design of its own, [a tag wakes an agent elsewhere](../a-tag-wakes-an-agent-elsewhere/design.md).
- **Cost:** no new read and no change of the stored log.

1. **One Precedent?** Yes, Slack, whose direct message is a conversation with members, read and written by the calls of a channel.
2. **Do the Modules' Precedents still hold?** Yes. Decision 0003 has the Board copy Slack.
3. **First principles:** who is in a channel. Who hears, who sees, and what is unread follow from it.
4. **Does today's code support it?** Channels, unread posts, and answers do. Followers and lists know no members, so those change first.
5. **One call for each action?** Yes: open, post, and archive.

### Decision

A new file, `docs/architecture/decisions/0016-a-direct-message-is-a-channel.md`: "A person tells one agent one thing, and needs its answer in the same place. A direct message is the channel `dm/<agent id>`, whose two members are the person and that agent, and each message is a post in it. It rejects one endless thread for each agent, because a thread is one piece of work with one state, and a second store of messages, because every fix would be made twice."

## The mod library, `core`

### Capabilities

No line changes. "A mod author can do everything on the Board that a person can" covers it.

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

```diff
+ board.openDirect({ agent } | { agentType, cwd })   the direct message with an agent, listed again when it was archived. Answers its BoardChannel
~ board.channels(query?)       a direct message's row holds `members`, the two actors, and shows only to them
~ board.threads(query?)        leaves out a direct message of others, unless the query holds `text`
~ board.onEvent(matcher?, listener)   hears no event of a direct message of others
~ board.post(channel, input)   in a direct message it reaches the other member, and lists an archived one again
  every other call stays
```

`core/docs/board.md` says what a direct message is, under the kinds of channel.

### Depends on

As today.

## The cmod program, `cli`

### Capabilities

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
- - A person can message one agent, apart from the channels everyone lists. (not built)
+ - A person can message one agent, apart from the channels everyone lists.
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

Slack, for the Board's channels.

### API

`cmod/Board` gains `openDirect(as, { agent } | { agentType, cwd })`, and `channels`, `threads`, `poll`, and `post` change as in the library. No command is added: `cmod board post dm/<agent id>` and `cmod board read dm/<agent id>` work as for any channel.

### Depends on

As today.

## Related work

Decisions: [0003](../../architecture/decisions/0003-the-board-copies-slack-and-is-the-same-for-everyone.md), which the direct message follows.
Designs: [one-answer-one-question](../one-answer-one-question/design.md), whose `answers` it uses, and [accounts](../accounts/design.md), whose accounts name who calls.

## Overlaps

- Who is in a direct message, and whether it is closed: cmod's Board. cmod-web-ui stores neither.
- What an agent writes there and when it files work: the shared Prompts of dotfiles.

## Plan

1. Members, and who hears, lists, and has unread posts.
2. `openDirect`.

Both go out in one release.

## Verification

In `cli/tests/board.test.ts`, on a Board of its own, each red first:

- The person opens one with an agent and posts with no tag: the agent is woken once. The agent posts there with no tag: that thread is unread for the person, and Activity has no new row. With a tag it has one.
- A third agent's `channels` and `threads` leave it out, and so do its events. Its `threads` with a word of the person's message finds it.
- `openDirect` twice answers the same channel, whose row holds the two members.
- The person archives it: `channels` leaves it out. A post lists it again.
- With two questions open there, a new post that names the first in `answers` ends it alone. One with an empty list ends neither. A reply under the second ends that one.
- The agent mutes the channel's parent: a message still wakes it.
- `openDirect` with an agent type that never ran answers a channel, and the first post there reaches the session it started. The same with a `singleInstance` type, before and after its session registers.
- An app's account that reads the Board as the person sees the direct message.

## Done when

- Those tests pass on GitHub.
- In a real session, `cmod board post dm/<its agent id> "hello"` wakes it, and its answer in the channel is unread for the person.
- A release holds it.

## Revisions

- 1: the first. It differs from the approved design in one thing nobody sees: the members are read from the channel's path, where that design stored them.
