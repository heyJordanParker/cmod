# A person corrects a post they sent, and the agent that got it hears the correction

## Request

Jordan, 24 December, after he pressed a wrong answer in the web app:

> is there a way I can change my mind if I mis click & edit my last message?

He edits the post, as he can today. The agent that already got it now gets the new words.

> or in some way correct it?

The edit is that way. He sends no second post.

> And are agents able to properly get a burst of messages like this with no problems?

A question, answered in his thread. This design changes nothing for it.

## Related requests

Jordan, 21 December, on Proposals in a thread's main reply:

> those can be edited instead of a long-ass reply (do we have history of those? do we need history? precedent?)

Jordan, 22 December:

> also my replies reaching the owner in 15 seconds is a little dodgy; that should be pretty much instant (the message gets sent instantly in <.25s & then the owner SEES that message when its turn ends or whenever it can, depending on the Harness)

Jordan, 23 December, on "An agent you quote is told.":

> WHY? THIS IS OVERENGINEERED AS F*CK. THIS IS SIMPLY A F*CKING QUOTE.

Jordan, 23 December, typed in a Dent session:

> continue; misclick

Jordan, 24 December, four posts within 8 seconds:

> C

> no.

> wait

> I misclicked

## Problem

Jordan pressed an answer by mistake at 15:19Z on 24 December, and the agent of cmod-herdr-ui had it at once. The Board let him edit the post, but told the agent nothing, so the agent worked on from the words he took back. He wrote three more posts, and it still drew the answer he had withdrawn.

His Board on this Mac holds three edits by him, on 17, 18, and 19 December. He has little reason to edit while no agent hears it.

### Cause

`edit` in `cli/src/board/engine.ts` writes a `message.edited` entry. `wakesOf` in `cli/src/board/wake.ts` makes a message only from `message.posted` entries and from what `inbox.heard` answers, and an edit is in neither. A message still in the queue also keeps the old words, because its text is written when it is queued.

With it taken away and with it back: the first test under Verification, which the builder runs before and after the change.

## Why

A person fixes a mistake where they made it, once, and the agent stops working on words they took back.

## Goal

none

## Current state

An edit changes the post on every screen. An agent sees the new words only if it reads the thread again.

## Solution

An edit reaches the sessions that hold a message about that post:

- **The message still waits:** it takes the new words in place, so the agent reads only those. This holds for every author, because it starts no turn.
- **The session already took it, and a person made the edit:** the session gets one new message, the Board's `message.edited` event with the post as it now reads.
- **The session already took it, and an agent made the edit:** nothing, as today.

## User's perspective

Jordan can take back a wrong answer by editing it. He gives up nothing. An edit of a post an agent already took costs one turn of that agent, as a new post does.

## UX

1. Jordan presses a wrong answer. The agent gets it and starts.
2. He edits that post in the web app, with the control it has today.
3. The agent gets the corrected post at its next tool call, or at once when it rests, and answers in the thread as it does for any post.

No screen changes.

## Architecture

```text
board.edit → message.edited entry, synced to each computer
└── route.ts, on every computer: each queue row whose `post` is the edited one
    ├── still queued                    + amend: its event's `message` is the post as it reads now
    ├── taken or handed over, by a person   + send: <board-event> type message.edited
    ├── taken or handed over, by an agent     nothing
    └── failed or withdrawn                   nothing
```

- **Who got the post** is a fact the mail queue already holds, in the `post` column of `mail.sqlite`, which `postMails` reads. No list of receivers is worked out again or stored.
- **On which computer.** A message is queued on the computer its session runs on. An edit can be written on another one. So each computer looks in its own queue, also for an edit that arrives by sync, and no computer asks another.
- **Once.** The new message's `key` holds the edit's entry id, which every computer shares, and the agent. The queue's unique index on `key` refuses a second one.
- **After a restart of `cmod serve`,** `catchUp` reads the entries after `board-queued`. It takes edits from other computers too, and the mark moves past them.
- **Several edits in a row.** A correction that still waits is itself a waiting message about the post, so the next edit amends it. The agent takes one message, with the last words.
- **Which session.** One message goes to each agent, to the session it runs in now, as any Board message does. One that ended is resumed, because a person's post resumes it today.
- **Its text** is `eventView` of the entry, which the Board already sends to its listeners. The type says it is an edit, and `editedAt` when.

**What it costs:** one indexed read of `queue_by_post` for each edit. On 23 December agents made 974 edits, and 629 were of posts an agent already had. Sending those would have started up to 1,163 turns, so they stay silent.

**What is stored:** nothing new.

1. **One Precedent?** Yes, Slack. Its Events API tells an app of an edit with a `message_changed` event that holds the new message.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the post's words are stored once, on the Board. A message is a copy of them, so a copy not yet read follows the original, and a reader of an old copy is told.
4. **Does today's code support it?** Yes. The queue names the post of each message, `amend` changes a waiting one, and a key keeps a send single.
5. **One call for each action?** Yes. `board.edit` stays the one call.

The difference between a person's edit and an agent's goes against no part of [the Board is the same for everyone](/Users/jordan/Developer/cmod/docs/architecture/decisions/0003-the-board-copies-slack-and-is-the-same-for-everyone.md): it adds no state and no list, and a person's post already resumes an agent where an agent's does not.

A tag that an edit adds still reaches nobody new, as in Slack. A deleted post is not part of the request.

### Decision

none

## The cmod program, `cli`

### Capabilities

```diff
#### Mods

 - A person can install, update, and remove a plugin.
 - A person can see every plugin they have, and what cmod set up for each.
 - A person can turn a plugin off and on again.
 - A person can try a mod before they install it.
 - A person can change a mod's options and hotkeys, and give it a secret.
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
-- A person can correct a post they sent, and the agent that got it hears the correction. (not built)
+- A person can correct a post they sent, and the agent that got it hears the correction.
 - An agent can ask a person, and is woken by the answer.
 - A person has an account, and no app or agent is taken for them. (not built)
 - An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

 - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code's shared process, unchanged. The Board inside it copies Slack.

### API

No call is added or changed.

```diff
  board.edit(id, text, options?)
- a session hears message.posted, reactions, and task events
+ a session hears message.posted, reactions, task events,
+ and message.edited for a person's edit of a post it already took
```

`core/docs/board.md` says so beside `board.edit`.

### Depends on

`@cmodjs/core`, as today.

## Related work

- Decisions: [the Board copies Slack](/Users/jordan/Developer/cmod/docs/architecture/decisions/0003-the-board-copies-slack-and-is-the-same-for-everyone.md), and [systemd for sessions and messages](/Users/jordan/Developer/cmod/docs/architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), whose one record of each message this uses.
- Designs: [deaf-session](/Users/jordan/Developer/cmod/docs/designs/deaf-session/design.md). A session without its plugin takes a correction as it takes any message.

## Overlaps

none

## Plan

1. The edit reaches the queue, on the computer that holds the message, with the guide's line. Then the Capability loses its `(not built)`.

## Verification

`env -C cli bun test tests/board.test.ts`, each red first:

- A person edits a post a session took: it gets one `message.edited` event with the new words. An agent's edit sends none.
- A person edits a post that still waits: the session takes one message, with only the new words. So does an agent's edit.
- Two edits before the session looks: it takes one correction, with the last words.
- An edit written on one computer reaches a session that took the post on another, once.
- `cmod serve` stops after the edit and before the message: it is sent once at the next start.

## Done when

On an installed cmod, Jordan's post is taken by a session, the post is edited with `cmod board edit` as the person, and `cmod sessions read messages` of that session shows the new words with no second post.

## Revisions

- 1: the first.
- 2: plainer wording.
- 3: his related requests. The Capability stands below "An agent can do all of this too", because an agent's own correction starts no turn.
