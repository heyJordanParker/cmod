# Every message an agent writes you in a direct message is a row in Activity

## Request

> oh, also @jarvis DMs should pop up into activity even if they don't tag me directly.
> sort that out as well
> <cite>Jordan, 12-26</cite>

- "DMs": a post an agent writes in one of his direct messages, a new message or a reply. That holds for the agent it is with, and for one he tagged there, because he wrote on the same day "also I should be able to tag @jarvis other agents in DMs", and that agent answers under his message.
- "pop up into activity": the person's inbox gives its thread a row in Unread, which every app draws as Activity.
- "even if they don't tag me directly": also from an agent whose Notifications he never touched.

## Related requests

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

He ordered this one after that, by name.

## Problem

An agent answers Jordan in a direct message without a tag. The agent's name turns white in the sidebar, and Activity, where he reads what waits on him, shows nothing. Of the 10 posts agents wrote him in direct messages so far, 3 had no tag, and he got no row for them.

### Cause

1. Agents answered Jordan in a direct message with no tag, and Activity got no row. The Board's record holds 3 such posts of 10.
2. `personItemOf` in `cli/src/board/person.ts` works out each row, and leaves an untagged post of a direct message out on purpose.

**Root cause:** the design of direct messages decided "A post there with no tag of him adds no row in his Activity." It gave a direct message the rule of a channel, where most posts are not for him. In a direct message every post is.

**Also causes:** nothing else. Searched in the causes of every project's designs, and on the Board.

**Proof:** one test posts and replies as an agent in a direct message, untagged, on a copy of the code.

- With the rule as it is: no row.
- With it taken away: both threads are unread rows.
- With it back: no row.

**Decided by:** Jordan, whose words reverse it.

## Why

He misses no answer of an agent he wrote to.

## Goal

none

## Current state

An untagged post in a direct message is unread in the conversation, and adds no row.

## Solution

In a direct message, each post of an agent reaches the person's inbox, as it reaches an agent's inbox today. Setting that agent to tags only or muting it ends that for the posts that come later.

## User's perspective

- **Jordan** gets a row for each thread of a direct message in which an agent wrote something new, from every agent he left alone.
- An agent he sets to tags only or mutes gives a row only for a tag or a question, as today.
- The 3 older untagged posts become rows once, when `cmod serve` starts on the new version.

## UX

The rows stand in Activity as every other row, and leave it by Done or a snooze. `cmod-web-ui` holds the interaction in its `UX.md`, "Get any other direct message from an agent". cmod has no `UX.md`.

## Architecture

```text
personItemOf(thread): what reached the person
  ├── a tag                                    why: tag
  ├── a question or a block on them            why: question
  ├── a reply in a thread they follow          why: follow, never in a direct message
+ └── a post of any agent in a direct message  why: direct
+       unless the direct message stood on tags only or mute when it was posted
```

The person's record already holds each `channel.level` with its time. The reader now folds the levels of a direct message with their times, as it folds the follows of a thread, so a later change of the level leaves a row that is in Unread there. A direct message with no level counts as `all`. Every other channel keeps `mentions` as its default.

A post that tags the person keeps `why: tag`, and gives one reach, not two. The person's own post and a deleted post give none. A thread of the direct message on "Nothing" stays silent, as today.

1. **One Precedent?** Yes, Slack. A direct message there notifies with no mention, and its Notifications can be turned down for one conversation.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** what the person is told follows from the posts and from the levels they set, each stored once with its time. The row is worked out from them.
4. **Does today's code support it?** Yes. `PersonActs` hands `follows` with their times to `personItemOf` in the same way.
5. **One call for each action?** Yes. No call is added.

The cost is one check for each post of a direct message when its thread is worked out. The Board holds 29 such posts today.

### Decision

none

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
+ - A person can see every direct message an agent writes them in their inbox, unless they set that agent to tags only or muted it.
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

Slack, as every rule of the person's inbox.

### API

No call changes. The answer of `board.inbox.items` for a person gains one value:

```diff
- why: 'question' | 'tag' | 'follow' | null
+ why: 'question' | 'tag' | 'follow' | 'direct' | null
```

`core/docs/board.md` says it where it describes a person's inbox, and says that a direct message with no level counts as `all`. `cmod board --help` says the same at `inbox level`.

### Depends on

As today.

## Related work

Decisions: [0016](../../architecture/decisions/0016-a-direct-message-is-a-channel.md), a direct message is a channel. It holds.
Designs: [a-person-messages-one-agent](../a-person-messages-one-agent/design.md). This replaces its rule that an untagged post adds no row.
Other projects: `cmod-web-ui` draws a row whose `why` is `direct`, and shows a direct message with no level as "All messages", with that choice in its Notifications. An older web app refuses the whole Activity list when it holds a `why` it does not know. So cmod releases this only once every computer runs a web app that knows `direct`.

## Overlaps

none

## Verification

In `cli/tests/board.test.ts`, the first one red first:

- An agent's untagged first post and its untagged reply in a direct message each give the person an unread row with `why: "direct"`, also after the Board is opened again.
- An untagged reply there of an agent the person tagged gives one too, with `why: "direct"`.
- The person's own post there gives none, and a tagged post gives one row with `why: "tag"`.
- With the level at `mentions`, and then at `mute`, a new untagged post gives none, and a tag gives one. A row from before the change stays in Unread.
- Back at `all`, the next untagged post gives a row, and the one posted in between gives none.
- An untagged post in any other channel gives none.

The test that expects no item for an untagged direct message changes with the rule.

## Done when

- Those tests pass on GitHub, and a release holds them.
- On Jordan's Mac, after that release, `cmod run` reads the person's inbox and it holds a row for an agent's untagged direct message.

## Revisions

- 3: an agent he tagged in a direct message counts as the agent it is with. Revision 2 gave its untagged answer no row, so he would have missed it.
- 2: what an older web app does with a `why` it does not know. Revision 1 said it only misplaces the row.
- 1: the first.
