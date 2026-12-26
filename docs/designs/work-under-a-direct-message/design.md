# Work you ask for in a direct message stands under your message, and a post to another agent there is no row in Activity

## Request

> why the f*ck is my task, your task, and your report THREE different f*cking things @jarvis? organize your f*cking work.
> <cite>Jordan, 12-26</cite>

- "my task, your task, and your report": his message in a direct message, the thread the agent filed for it, and the new message with the result.
- "THREE different things": they become one thread. The project manager decided that his message becomes the task, and that its work, answers, and report stand under it. `/board` holds that part.
- This design does cmod's part, in two pieces. cmod's `sessions.md` rule tells an agent to answer under his message. And a post there that opens with another agent's tag gives him no row in Activity.
- He did not ask for the second piece in this message, and it gives him fewer rows than today. So he decides it from a Proposal, and the first piece does not wait for his answer.

## Related requests

> oh, also @jarvis DMs should pop up into activity even if they don't tag me directly.
> <cite>Jordan, 12-26</cite>

It holds for every post that does not open with another agent's tag, whoever wrote it. The second piece takes the others out, and only his yes to the Proposal allows that.

> also I should be able to tag @jarvis other agents in DMs
> <cite>Jordan, 12-26</cite>

It holds. An agent he tagged there answers him with no tag, and he gets the row.

> propose how do you stop spamming me.
> This is a ocmpletely useless to me reply, I have zero reason to actually review it, but it still goes to my activity & I get notified. How do we categorically fix this?
> (without hacks in cmod & our board)
>
> the reply SHOULD f*cking exist because it allows me to AFTER THE FACT see the state & facts (or you)
> <cite>Jordan, 12-23</cite>

A verdict or a handoff between agents under his message is such a reply: it has to stand there, and he has no reason to review it. Then an instruction to tag him less fixed it. In a direct message the row needs no tag, so no instruction can.

> Also why the F*CK do web activity inbox sessions automatically go away. IS THIS F*CKING MANUAL OR IS THIS F*CKING NOT MANUAL?
> I explicitly said this is fine as manual.
> <cite>Jordan, 12-23</cite>

It holds. No row he has today leaves by this change. `## User's perspective` has the count.

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

The rule is part of the way of working he ordered after that. The row waits for his yes.

## Problem

Jordan asks an agent for work in a direct message, and agents then build and review it under that message. cmod's `sessions.md` rule still tells an agent to answer him with a new message, so his request and its answer are two things.

Each post between those agents makes his thread unread in Activity again: a verdict, a handoff, a builder's report to its Orchestrator. A design often takes three or more of them.

The split hit him today. The rows hit nobody yet, because agents still file his request elsewhere: of the 20 posts of agents I found in 24 of his direct message threads, none opens with an agent's tag.

### Cause

1. One agent wrote "review: one gap" to another under Jordan's direct message, and he had an unread row. A Board of its own showed it on the code of today.
2. `personItemOf` in `cli/src/board/person.ts` gives a row for every untagged post of an agent in a direct message, whomever it is for.

**Root cause:** the design [a-direct-message-is-a-row-in-activity](../a-direct-message-is-a-row-in-activity/design.md) decided that in a direct message every post is for him. That held only while no work stood there.

**Also causes:** nothing else. Searched in the causes of every project's designs, and on the Board.

**Proof:** one test writes eight posts under his message, on two copies of the code.

- With the code of today, all eight give an unread row.
- With the one condition below, the verdict and the handoff that open with an agent's tag give none, and the other six each give one.
- The nine tests of direct messages that stand today pass on both.

**Decided by:** the cmod Orchestrator.

## Why

His request, its work, and its result stand in one thread, and Activity brings that thread back only for a post that may be for him.

## Goal

none

## Current state

Every untagged post of an agent in a direct message is an unread row in Activity.

## Solution

1. The `sessions.md` rule tells an agent to answer a direct message under that message.
2. In a direct message, a post that opens with another agent's tag is to that agent, and gives the person no row. Every other post there does, as today.

## User's perspective

- **Jordan** gets a row for each answer, question, and report, from any agent, tagged or not. He gets none for a post that opens with another agent's tag, and reads it in the thread when he opens it.
- **A post that opens with an agent's tag and also tags him** gives him the row, as today.
- **An agent that writes to another one with no opening tag** still gives him a row.
- **The rows he has today** all stay: none of the 20 posts of agents I found there opens with an agent's tag. The count runs again right before the release, and a row it would take holds the release.

## UX

No control, text, or place changes. He gets fewer rows than today, so he decides this piece. cmod has no `UX.md`. The one of `cmod-web-ui` says an agent's direct message is a row "also when it tags nobody", and gains "unless it opens with another agent's tag".

## Architecture

```text
personItemOf(thread): what reached the person
  ├── a tag                                          why: tag
  ├── a question or a block on them                  why: question
  ├── a reply in a thread they follow                why: follow, never in a direct message
- └── a post of any agent in a direct message        why: direct
+ └── a post of any agent in a direct message,       why: direct
+     unless it opens with another agent's tag
        and unless the direct message stood on tags only or mute when it was posted
```

An agent opens a post with another's tag to wake it and to say whom it is for, as `/board` has it do for a revision, a verdict, and a handoff. The Board already keeps that with each post, as `isToAgent` of `Message`. So the rule is one condition on one stored fact, and an agent can tell from its own first word whether he hears it.

1. **One Precedent?** Slack, with one departure. In Slack a person hears every reply in a thread they started, whoever it is for. Here several agents review and build under one message, and he said that a reply he has no reason to review must not reach his Activity. Without his yes the Board stays as Slack is.
2. **Do the Modules' Precedents still hold?** Yes, with that departure.
3. **First principles:** the writer of a post knows whom it is for, and already says so in its first word.
4. **Does today's code support it?** Yes. `personItemOf` has the thread's posts, and `isToAgent` stands on each.
5. **One call for each action?** Yes. No call is added.

The cost is one read of a stored value for each untagged post of a direct message.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes. "A person can see every direct message an agent writes them in their inbox" says what holds.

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

VS Code for the program, as today, and Slack for a direct message, with the departure above.

### API

No call and no answer changes shape. `why: 'direct'` of `board.inbox.items` leaves out a post that opens with another agent's tag. `core/docs/board.md` says so in one sentence, where it describes a person's inbox.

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

Decisions: [0016](../../architecture/decisions/0016-a-direct-message-is-a-channel.md), a direct message is a channel, and each message in it is a thread. It holds, and work under a message follows from it. [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), only critical fixes. Jordan's words of today order the way of working this unblocks.
Designs: [a-direct-message-is-a-row-in-activity](../a-direct-message-is-a-row-in-activity/design.md). With his yes, this narrows its rule "each post of an agent reaches the person's inbox" by the posts that open with another agent's tag.
Other projects: `dotfiles` changes `/board` and three checks, so that his message can be the task. Its instructions have an agent open a post to another agent with that one's tag. `cmod-web-ui` changes the one line of its `UX.md`.

## Overlaps

none

## Verification

In `cli/tests/board.test.ts`, the first one red first:

- Under the person's direct message, these give them no row: another agent's verdict, and the agent's handoff, each opening with an agent's tag.
- Each of these gives one: the agent's untagged answer, an untagged answer of an agent they never wrote to, a post that names an agent later in its text, and one that opens with an agent's tag and also tags the person.
- The same rows stand after the Board is opened again.

The tests of direct messages that stand today pass unchanged. These tests and the condition are built only after his yes.

For the rule, the first direct message Jordan writes after the release is read on the Board: its answer stands under it as a reply.

## Done when

- `grep -c "cmod board post <its channel>" rules/sessions.md` prints 0, and a release holds it.
- With his yes: those tests pass on GitHub, and a release holds them. After it, on a Board of its own as `cmod board --help` describes, a second agent's reply that opens with an agent's tag leaves the person's inbox empty, and its untagged reply puts the thread in it.
- With his no: every post in a direct message still gives him the row, and the rule alone is the work.

## Revisions

- 1: the first.
- 2: the seven cases become one condition, the departure from Slack is named, and the row is his to decide. The rule does not wait for it.
