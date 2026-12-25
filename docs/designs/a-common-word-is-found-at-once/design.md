# A search for a common word answers at once

## Request

> All searhc needs to be fuzzy, EXTREMELY fast, and have excellent UX.
> <cite>Jordan, 12-25</cite>

- "EXTREMELY fast": this design. A search of sessions answers within 0.3 s for every word.
- "fuzzy": a design of its own, which builds on this one.
- "excellent UX": the search menu of the browser app, in its project.

## Related requests

> make sure that your entire app is F*CKING FAST.
> <cite>Jordan, 12-22</cite>

## Problem

Jordan wants one menu that searches while he types. A menu passes through short, common words on the way to the one he means. On his Mac `cmod sessions search the --every-project` took 14 s, and "breadguy" 0.5 s.

### Cause

`searchMessages` in `cli/src/history.ts` has SQLite rank every message that holds the word, in each of 25 weeks, before it keeps the best ones. "the" is in more than 330,000 messages of the newest week alone.

- With it taken away: the 50 newest messages in which someone said "the" came in under 5 ms, from the same index.
- With it back: 14 s.

A rank also says nothing there. When a word is in thousands of messages, no count of it tells which one a person means.

## Why

The menu can ask at each letter.

## Goal

none

## Current state

A rare word is found at once. A common one takes seconds, and the worst one longer than a person waits.

## Solution

A search that more than 5,000 messages match answers the newest of them, those a person or an agent said before those in a tool's input. Every other search ranks, as today.

## User's perspective

- **A person or an agent** finds the last time somebody said a common word, in place of a wait.
- What they give up: for such a word, an old message that holds it ten times no longer comes first.

## UX

```text
$ cmod sessions search the --every-project
25-12 23:19  ...  the newest message that says it
25-12 23:18  ...  the one before
```

`cmod sessions --help` says it in one line. No `UX.md` changes.

## Architecture

```text
searchMessages
+ ├── count the matches from the newest week back, and stop at 5,000
+ ├── 5,000 or more -> newest first
+ │     ├── from the newest week back, the matches in `said`, by row, until the page is full
+ │     └── the page still has room -> the same for `note`, `call`, and `other`
  └── fewer         -> rank each week, as today
```

- **The filters stay in both ways.** A project, a session, or a date stands in the same query, before the limit.
- **All words or any word** is decided first, as today. The count is of the query that was picked.
- **The next page** starts after the message `before` names. Newest first, that is its week and row, and the column it matched in.
- **A row is newer when it was written later.** A session that was read again has new rows for old messages, so the page sorts by the time of the message, inside one week.

1. **One Precedent?** Yes, Algolia, which ranks by how well the words match and breaks a tie by recency. Thousands of matches of one common word are such a tie.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** which messages hold the words, and which came last. The index stores both.
4. **Does today's code support it?** Yes, on the index as it is. Nothing is read again.
5. **One call for each action?** Yes, `search` alone.

### Decision

none

## The cmod program, `cli`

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
  - A person can message one agent, apart from the channels everyone lists.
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

As today.

### API

```diff
~ cmod sessions search <text>   -> more than 5,000 matches: the newest first
```

`sessions.search` answers the same shape.

### Depends on

As today.

## Related work

Decisions: none
Designs: [search-in-one-read](../search-in-one-read/design.md), which left the common word open.

## Overlaps

none

## Verification

In `cli/tests/history-index.test.ts`, with the limit lowered for the test, each red first:

- A word over the limit gives the newest messages that say it, across two weeks, before one that only a tool's input holds.
- Its second page starts where the first ended, with no message twice and none left out.
- A project's search over the limit holds that project's messages alone.
- A word under the limit gives today's order. This one passes today.

On Jordan's Mac, read-only, at its own load: "t", "th", "the", "test", and "deploy", each asked three times, in every project and in cmod's.

## Done when

- Those tests pass on GitHub.
- Each of those searches answers within 0.3 s on his index.

## Revisions

- 1: the first.
