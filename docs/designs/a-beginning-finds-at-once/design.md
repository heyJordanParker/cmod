# A search finds at once while you still type the word

## Request

> All searhc needs to be fuzzy, EXTREMELY fast, and have excellent UX.
> <cite>Jordan, 12-25</cite>

- "EXTREMELY fast": this design. The beginning of a word answers as fast as a whole word.
- "fuzzy": done, in [a-typo-still-finds](../a-typo-still-finds/design.md).
- "excellent UX": the search menu of the browser app, in its project.

## Related requests

> make sure that your entire app is F*CKING FAST.
> <cite>Jordan, 12-22</cite>

## Problem

A menu searches at each letter, so it asks for the beginning of the word Jordan is typing. On his Mac with cmod 36.2.0 "sessi" took 6.3 s, "desig" 5.9 s, and "messa" 4.5 s. After the newest-first way for common words "th" still takes 3 to 6 s. "breadguy th" takes 16 s, though only 43 messages match.

### Cause

1. Jordan types into a menu that searches at each letter, so it asks for the beginning of a word. "sessi" took 6.3 s on his Mac, by a timed run of the same search.
2. For a beginning, SQLite first joins the places of every word that starts so, in each week, before it gives the first match. One week of his has 419 words that start with "th". The same search for one whole common word takes under 25 ms.
3. cmod hands SQLite the beginning as it was typed, against an index made for whole words.

**Root cause:** when the search index was made, nobody decided how the beginning of a word is found. `searchMessages` in `cli/src/history.ts` leaves it to SQLite's slowest way.
**Also causes:** the wait of a second word beside a beginning, "breadguy th", at 16 s. The Board's search is not affected, because it looks up pieces of three letters. Searched in the designs and on the Board.
**Proof:** on a copy of his newest week, "th" as typed took 2.6 and 4.1 s. With each of its 419 words given on its own, it took 180 and 87 ms and gave the same 30 messages. As typed again, it is slow again.
**Decided by:** the cmod orchestrator.

## Why

The menu can ask at each letter.

## Goal

none

## Current state

A menu that searches while he types stops in the middle of a word.

## Solution

cmod looks up which words of a week start with the typed letters, and asks for those words. The week's own index lists them, so nothing is stored and no session is read again.

## User's perspective

- **Jordan** gets matches at each letter.
- **What changes in the order:** beside a whole word, the unfinished word decides which messages match, and the whole word decides which come first. "breadguy desig" puts the messages most about "breadguy" first. Today the count of "design" in a message counts too.
- Every match he gets today, he still gets.

## UX

```text
$ cmod sessions search 'breadguy desig*' --every-project
the same messages, in 0.1 s and not in 1.2 s
```

No `UX.md` changes.

## Architecture

```text
searchMessages, for each week from the newest back
+ ├── a whole word beside the beginning, and the week does not hold it -> skip the week
+ ├── the words of this week that start with the typed letters, from the week's own index
+ ├── count the matches with those words, joined by OR, and keep their rows
  ├── 5,000 or more in all -> the newest first, as today
+ │     └── asked with the same words
  └── fewer -> ranked
+       ├── beside a whole word: the kept rows, ranked by the whole words
        └── the beginning alone: ranked as today, because few messages hold it
```

- **The words of a week** come from `fts5vocab`, a table SQLite makes from the index it already has. It holds every word, also short ones, numbers, and ids. cmod's own `words` table leaves those out, so it stays for typos alone.
- **Why rank by the whole words.** SQLite's rank counts every word of a query in the whole week. With 419 of them that is the same wait again, 0.7 to 2 s. Algolia, the Precedent of this search, doesn't count how often an unfinished word stands in a result either.
- **A query with OR, NOT, or parentheses** finds with the listed words too. Its rank stays as today.
- **The filters** of project, session, and date stand in the same queries.

Measured over all 25 weeks of his live index, read-only, at a load of about 150, five times each:

| Search | Before, once | First | Median |
| --- | --- | --- | --- |
| `sessi*` | 426 ms | 37 ms | 34 ms |
| `desig*` | 33 ms | 121 ms | 15 ms |
| `agen*` | 52 ms | 42 ms | 22 ms |
| `messa*` | 28 ms | 20 ms | 16 ms |
| `compon*` | 5 ms | 6 ms | 6 ms |
| `th*` | 2,874 ms | 103 ms | 112 ms |
| `breadguy desig*` | 1,245 ms | 566 ms | 43 ms |
| `breadguy sessi*` | 1,283 ms | 59 ms | 59 ms |
| `breadguy th*` | 15,935 ms | 980 ms | 594 ms |

1. **One Precedent?** Yes, Algolia, as for the other two search designs.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** which words start with these letters, and which messages hold them. The index stores both.
4. **Does today's code support it?** Yes, on the index as it is.
5. **One call for each action?** Yes, `search` alone.

### Decision

A new one, 0017, "The beginning of a word is searched by the words that start so":

> A menu searches at each letter, so the beginning of a word has to answer as fast as a word. cmod lists the words of each week that start so, and searches for them. It keeps no index of beginnings: that doubles the search index of a week, from 125 to 273 MB, on a disk that is nearly full, and takes minutes to build for each of 25 weeks.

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
  - A person can find a session whose Claude Code crashed running again by itself.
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

```diff
~ cmod sessions search 'word*'   -> the same matches. Beside a whole word, that word alone ranks them
```

`sessions.search` answers the same shape.

### Depends on

As today.

## Related work

Decisions: none
Designs: [a-common-word-is-found-at-once](../a-common-word-is-found-at-once/design.md), whose count and newest-first way this one uses. [a-typo-still-finds](../a-typo-still-finds/design.md), whose near words come after these matches.

## Overlaps

none

## Verification

In `cli/tests/history-index.test.ts`, with the limit lowered for the test, each red first where today's code differs:

- A beginning finds a message for each word that starts so: a short one, one with a digit, an id, and one with an accent.
- A beginning over the limit gives the newest messages, across two weeks, and its second page repeats none and leaves none out.
- "breadguy desig*" gives the message that says "breadguy" most first, and every message that holds both.
- "desig* NOT breadguy" and "(desig* OR sessi*) breadguy" find what they find today.
- A project's search of a beginning holds that project's messages alone.
- A beginning no word has finds nothing, and the near words still follow.

On Jordan's Mac, read-only, at its own load: each search of the table, five times, in every project and in cmod's.

## Done when

- Those tests pass on GitHub.
- Each beginning of 4 letters or more in the table answers within 0.3 s on his index, alone and beside a second word, in every project and in one, and its first run within 1 s. "th*" alone does too.

## Revisions

- 1: the first.
