# A search finds what you meant, also with a typo in it

## Request

> I should've been able to search for the repository URL & found it.
> <cite>Jordan, 12-25</cite>

- "found it": a person finds a thing by what they remember of it, also when a letter is wrong.

> All searhc needs to be fuzzy, EXTREMELY fast, and have excellent UX.
> <cite>Jordan, 12-25</cite>

- "All searhc needs to be fuzzy": the search of sessions and the search of posts both forgive a typo, in one way.
- "EXTREMELY fast": a word with a typo costs no more than one without. The speed of exact searches is two tasks of its own, for common words and for beginnings of words.
- "excellent UX": what matches exactly stands first. The menu itself belongs to the browser app.

## Related requests

> we need fuzzy searching & a search that searches more than ONE field, prioritized sensibly
> <cite>Jordan, 12-22, about Dent's search of Contacts</cite>

## Problem

A search for "breadgy" gives nothing that says "breadguy". A search for "slop lint" gives no post that says "ai-slop-lint". A person then has to guess how somebody wrote it.

### Cause

Both searches know only the text as it was typed. The search of sessions looks up whole words. The search of posts takes the whole text as one piece.

- With it taken away: on 195,000 words of his index, "constuctor" found "constructor", "sesion" "session", "deplyo" "deploy", and "yelemetry" "telemetry", in 27 ms at most. While he still types, "constuc" found "constructor" in 79 ms.
- With it back: none of them is found.

## Why

He finds a thing by what he remembers of it.

## Goal

none

## Current state

A search with a typo comes back empty, and nothing says that a letter was the reason.

## Solution

cmod keeps a list of the words that stand in sessions, and one of those in posts. When a search fills less than a page, cmod adds the messages with the nearest words from that list, and says which words it added. That works for the beginning of a word too, so a menu finds the right thing before he has typed it out. A search of posts adds the posts that hold the words apart, after those that hold the text as it was typed.

## User's perspective

- **Jordan** finds what he meant, also while he types. What he typed exactly stands first.
- **An app** can mark the words that were found, because the answer names them.
- **An agent** reads in one line that its word was near another.

## UX

```text
$ cmod sessions search telemtry --every-project
Also found: telemetry
25-12 23:19  ...  the sum of telemetry took 87 s
```

```text
$ cmod board read --text "slop lint"
#<thread id>  how-we-work  Run ai-slop-lint before each post
```

With a full page of matches for the text as typed, both print what they print today. A post found only by its words apart, or by a near word, stands below every post that holds the whole text.

## Architecture

```text
a search, until the page is full
  ├── 1. as typed                                -> today's matches, in today's order
+ ├── 2. posts only: each word on its own, anywhere in the post
+ └── 3. each word OR its nearest words          -> `near` names them
```

- **A typo beside a common word, in sessions:** today, when fewer than 3 messages hold every typed word, a search takes the messages that hold any of them. Those now come last. The messages that hold every word, as typed or near, come before them, so "breadgy repository" finds "the breadguy repository" above the messages that only say "repository".
- **The next page** goes on in the step where the last one ended, so its cursor names the step.
- **How near, with Algolia's numbers:** one wrong, missing, extra, or swapped letter from 4 letters on, and two from 8 on. A wrong first letter counts as two. A quoted phrase stays as typed. Of the near words, the 5 with the fewest changes are used, and among equals those that stand in the most messages.
- **`word*` without a typo is found as today,** each match in today's order. Its speed is a task of its own, because it needs another kind of index in SQLite and no list of words.
- **The beginning with a typo** is compared with the beginnings of the listed words, by the same numbers.
- **`words(word, messages)`, in the index of sessions:** each word with 4 letters in a row, up to 40 characters, and in how many messages it stands. That leaves out numbers and most ids, and keeps a name somebody wrote once. The writer counts the words of each message it stores. The weeks before come once from the list SQLite already holds for each, one at a time while cmod runs. Four of his weeks took 40 s to read and gave 119,000 words.
- **`words`, in the text file of the Board:** the same for posts, filled when the text index is built.
- **One function finds the near words** for both, in a file of its own beside the two searches. It reads the words with the same first letter and a fitting length. For a wrong first letter it looks up the word with each other one, which is 54 lookups.

1. **One Precedent?** Yes, Algolia: its typo tolerance and its numbers, beginnings of words, exact matches first, and the matched words in the answer.
2. **Do the Modules' Precedents still hold?** Yes. The Board copies Slack, whose search also finds words that stand apart.
3. **First principles:** which words exist, and how far a typed one is from them.
4. **Does today's code support it?** Yes. The index of sessions gets one table through `indexSteps`, and no session is read again.
5. **One call for each action?** Yes, `sessions.search` and the `text` of the Board's calls.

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
~ sessions.search(text, matcher?, options?)      -> the exact matches first, then those of near words
~ board.threads({ text })                         -> the whole text first, then its words apart, then near words
+     near: string[]                             on both answers: the words cmod added, when it added any
```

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
+ - A person can find a session or a post by a word they typed with a mistake in it. (not built)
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

`cmod sessions search` and `cmod board read --text` print "Also found:" with the words that were added. `--json` has them in `near` of the Board's page.

### Depends on

As today.

## Related work

Decisions: none
Designs: [a-common-word-is-found-at-once](../a-common-word-is-found-at-once/design.md), which makes the exact search fast and stands first.

## Overlaps

The browser app matches names and titles in its own menu. It asks cmod for what stands inside a session or a post.

## Verification

Each red first, in the tests of the two searches:

- A message that says "breadguy" is found by "breadgy", after one that says "breadgy", and `near` names "breadguy".
- One changed, missing, extra, or swapped letter is found. A word of 3 letters and a quoted phrase are not changed.
- "php*", "r2*", "36.2*", and the start of a commit find each message they find today.
- "constuc*" finds "constructor". "yelemetry" finds "telemetry", and "yeploy" does not find "deploy".
- A word that stands in one message alone is found with a typo in it.
- With a page of 3, "breadgy repository" finds the message that says "the breadguy repository" first, above three that only say "repository", and the pages after it repeat no message.
- A full page of exact matches asks for no near word.
- An old post that holds a whole sentence stands above newer ones that hold its words apart, and the pages after it repeat no post.
- "slop lint" finds a post with "ai-slop-lint", and `"slop lint"` in quotes does not.
- An index of the version before gets its words without a session being read again.

On Jordan's Mac: "breadgy", "constuc*", "constuc* breadgy", "yelemetry", "breadgy repository", and "slop lint" in both searches, in every project and in one, three times each, at its own load. The first run of a word reads it from the disk, so its time is posted beside the others.

## Done when

- Those tests pass on GitHub.
- Each of those searches finds what it should within 0.3 s on his Mac, the first run too.

## Revisions

- 6: in sessions, near words come before the messages that hold only one of the words. The build of 5 showed that a common word hid the typo beside it.
- 5: the speed of `word*` is a task of its own. Refused in 4, because a second word or a filter brought the wait back.
- 4: a common beginning starts from its most used words. Refused in 3, because "sessi*" and others that are no word themselves stayed slow.
- 3: the exact matches of `word*` come from SQLite's index as today. Refused in 2, because the list has no short words, numbers, or ids.
- 2: beginnings of words, words written once, the whole text of a post first, and a wrong first letter. Refused in 1 for those four.
- 1: the first.
