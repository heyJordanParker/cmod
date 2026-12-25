# An answer settles the question it is for, and the others stay

## Request

> why the fuck isn't this in my activity feed? this should be rock fucking solid, not half assed.
> <cite>Jordan, 12-25</cite>

He asks for no new behavior. The approved Activity shows every question that waits on him, and it lost two.

## Related requests

> on my phone I answer stuff and it doesn’t exit my activity feed. It should clear if I reply or react or clear it by hand.
> <cite>Jordan, 12-22</cite>

> yes, I should be able to manually follow a thread & every new reply to pop in my inbox but that's rare; in most cases, I should see my tags for proposals, questions, options etc
> <cite>Jordan, 12-22</cite>

> Also why the F*CK do web activity inbox sessions automatically go away. IS THIS F*CKING MANUAL OR IS THIS F*CKING NOT MANUAL?
> <cite>Jordan, 12-23</cite>

## Problem

Three agents asked Jordan for a yes in one thread, each with a Proposal of its own. He answered the first one, in a reply under it, and marked the row Done. The other two Proposals then stood nowhere in his Activity. He found one of them hours later, by reading the thread.

### Cause

A row stands for a thread, and the Board decides about the whole thread at once, in two places.

- **An answer ends every question.** `isAnsweredSince` in `cli/src/board/asks.ts` counts any later post of his in the thread as the answer to each question before it. It never looks at what he replied to. So his row said that nothing waited.
- **Done clears every question.** `personItemOf` in `cli/src/board/person.ts` drops each question from before his Done, also one the row never showed him.

## Why

He looks in one place for what needs him, and agents wait on what he can't see.

## Goal

none

## Current state

One answer or one Done in a thread takes every question of that thread out of Activity.

## Solution

His message says which question it answers, because the app that shows him the question knows it. A message that says nothing about it goes by its place in the thread. Done clears the question the row shows, and the row goes on to the next.

## User's perspective

- **He answers one Proposal under it,** and the row asks for the next one in the same thread, until none is left.
- **He answers in the main box,** as he does most, and the question the app shows at that box ends. The next one takes its place.
- **An agent** hears every answer it hears today, whoever he tags in it.

## UX

One thing changes for him, in a thread where more than one question is open. That was so for 5 of his last 199 answers.

```text
Unread
  before  he presses Done on a row        -> the row leaves, with questions he never saw
~ after   he presses Done on a row        -> the row stays in its place, and shows the next question
          he presses Done on the last one -> the row leaves, as today
```

- **"Select all" and Done** do the same for each row. A row he has seen whole leaves. One with a question he has not seen shows it, and the next Done takes it away. So nothing is locked.
- **The row never leaves and comes back.** `board.inbox.done` answers the row as it is after the press, and each app draws that answer.
- **After his answer** the row shows the next question at once, with its label. Today it reads as answered.

His order covers this: a Proposal that waits on him stands in his Activity.

## Architecture

```text
Jordan posts in a thread
~ ├── the message names the questions it answers -> those end, and their agents are woken, whomever he tags
~ │                                                 it names none on purpose -> no question ends
  └── the message says nothing about it
      ├── one question is open       -> it ends, and its agent is woken, as today
~     └── several are open
~         ├── his reply stands under one of them -> that one ends, and only its agent is woken
~         └── any other post                     -> every agent that asked is woken
~                                                   each question ends once its agent posts in the thread again

Jordan marks a row Done
~ ├── the question it shows is cleared
~ ├── another question is open -> the row shows that one
  └── none                     -> the row goes to Done, as today
```

- **The app knows which question he answers.** The web app draws it joined to the message box, and today never tells the Board. A question that arrives while he writes is not in his message.
- **A message that names none** comes from the command line or an older app. With several questions open, only the agents can tell what it answers. One that got its answer goes on and says so, and one that did not asks again.
- **The rule is the same in every channel,** also in a direct message. No agent marks an answer, so his Activity never waits on an agent that remembers a call.
- **A post about something else** that names no question still ends the one open question, because he said a row clears when he replies. The agent's turn names the question it ended, so the agent sees it got no answer, and asks again.
- **"Under" a question** means a reply to its post, or to any post below it.
- **Which questions a post ended is kept in its entry,** and an `item.done` entry keeps the question it cleared. Entries from before carry neither, and keep the rule of today. So no row he cleared comes back, and nothing is rewritten.
- **An answer from an artifact** counts as a reply under the post the artifact stands in.
- **A thread that ends** takes its questions with it, as today.
- **`isAnswered`** is false while a question of the row is open.

**This narrows the decision of [person-inbox](../person-inbox/design.md).** It chose that any reply answers, because 332 of his 333 replies named no post, and a rule by post would leave an agent waiting on an answer he gave. That stays for one open question. It did not look at threads with several, where the same rule loses questions.

1. **One Precedent?** Yes, Linear's inbox for a person, as approved. Linear has one item for each thing that reached you. A row for each thread stays, because Jordan approved it, and it goes through its questions one by one.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a question, the reply it got, and whether he cleared it. The Board kept one time for the whole thread in place of the last two.
4. **Does today's code support it?** Yes. `replyTo` says what he answered, and an entry can carry a field that older ones lack.
5. **One call for each action?** Yes, `board.reply`, `board.post`, and `board.inbox.done`, all there today.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes.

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
  board.reply(id, input)
  board.post(channel, input)
~   input.answers?: the ids of the questions this message answers. An empty list answers none.
~                   A question of another thread, or for a post of another channel, is refused.
~                   One that ended already changes nothing.
  board.inbox.done(id)
~   answers the item as it is now, or null once it is in Done. It answered { ok: true }
```

`core/docs/board.md` says which question a reply answers, and what Done clears.

### Depends on

As today.

## The cmod program, `cli`

### Capabilities

"A person can see what waits for their answer" becomes true for a thread with several questions. No line changes.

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
  - An app can keep its own facts on a session.
  - A person can post, reply, react, and send files.
  - A person can delete a post, and read each earlier version of one.
  - A person can open any picture of the Board.
  - A person can read a thread as a tree of its replies.
  - A person can group threads in channels, and save a view of them.
  - A person can rename, hide, and delete a channel.
  - A person can move a thread to another channel.
  - A person can message one agent, apart from the channels everyone lists. (not built)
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
  - An agent can take a task, so no other agent does the same work.
  - An agent can follow what happens on the Board.
  - An agent can try a check on a Board of its own.
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

`cmod/Board`'s `reply` and `post` take `answers` the same way. No command changes, because the command line shows him no question. The log's `message.posted` entry of a person gains `answers`, the questions it ended. The `item.done` entry gains `post`, the question it clears.

### Depends on

As today.

## Related work

Designs: [manual-inbox](../manual-inbox/design.md), under which a row leaves only by Done. [person-inbox](../person-inbox/design.md).

## Overlaps

The design of direct messages, a-person-messages-any-agent in cmod-web-ui, needs to know which message answers a question. It takes the rule of this design, and adds no call for it.

The web app takes a row away the moment he presses Done. It draws the answered row in its place instead, and sends `answers` from the box that shows a question, in a thread of its own that waits for the release with this change. Herdr's Inbox does the same. Until then they draw the row again with their next read.

## Plan

One change.

## Verification

In `cli/tests/board.test.ts`, each red first:

- Three agents ask in one thread. He answers the first in a reply under it: the row asks the second, and only the first agent is woken.
- He then marks the row Done: the answer of that call shows the third. A second Done answers `null`, and the row is in Done.
- He replies under an agent's later post that stands under the question: that question ends.
- Three are open, and a main reply names the second in `answers` and tags an agent that asked nothing: the second ends, its agent is woken, and the other two stay with no turn for their agents.
- A message with an empty `answers` ends none, and one that names a question of another thread is refused.
- Three are open, and he writes "Approved." in a main reply with no `answers`: all three agents are woken, and the row still asks all three. The first agent replies: its question ends, and the other two stay.
- The same with a tag of an agent that asked nothing: the same three wakes.
- One is open, and he answers in the main box with a tag of another agent: it ends, and its agent is woken, as today.
- In a channel of him and one agent, a main reply ends that agent's one open question, and the agent's turn names the question it ended.
- A log written by the released cmod reads the same before and after: the same rows, the same questions.

On a sealed copy of Jordan's Board, with the program of this change and with the released one: the same rows in Unread, Done, and Snoozed.

## Done when

- Those tests pass on GitHub.
- The sealed copy shows no row that came back.

## Revisions

- 4: his message says which question it answers, because the app that shows the question knows it. The rule by place stays for a message that says nothing.
- 3: names direct messages, which follow the same rule.
- 2: with one question open, any post answers it. With several, a main reply wakes every agent that asked and ends no question by itself. Revision 1 went by his tags, and left agents without answers he gave. It also named no change he sees.
- 1: the first.
