# A search of one project's sessions answers as fast as a search of all of them

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant. This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable
> <cite>Jordan, 12-22</cite>

This design is one part of that request: `cmod sessions search`, a command that takes several seconds.

## Related requests

none

## Problem

An agent looks up earlier work in its own project and waits. On Jordan's Mac, with 35.4.0, `cmod sessions search memory` in cmod's folder took 1.05 to 1.43 s, and one run took 11.5 s. The same search over every project took 0.19 to 0.71 s. The goal is 200 ms.

### Cause

`searchMessages` in `cli/src/history.ts` asks each week for its 400 best matches, drops those of other projects, and asks again for four times as many when too few stay. Each round ranks every match of the week again. A common word took 39 to 51 rounds over 25 weeks. Each round also compares sessions by name, over the project's 365 session ids, which costs 230 ms even for a word nobody wrote.

I ran both forms on the Mac's own index, read-only. Both returned the same 20 messages:

| Word | Matches | Today | One read by row id |
| --- | --- | --- | --- |
| zqxjkvw | 0 | 533 to 1922 ms | 8 to 24 ms |
| memory | 53,954 | 933 to 1628 ms | 111 to 260 ms, once 4.3 s |
| deploy | 62,412 | 4.1 to 4.7 s | 136 to 481 ms |

With it taken away: the right column.
With it back: the middle column.

A word in one of ten messages stays slow: `test` has 631,482 matches of 6.4 million messages. Ranking those takes 2.7 s by itself, and a search of every project pays it too. This design does not change that.

## Why

An agent that finds earlier work at once looks it up, in place of doing the work again.

## Goal

none

## Current state

A search in a project takes one to several seconds, and `--every-project` is up to five times faster.

## Solution

Each week is read once. The project's sessions go into the query as row ids, the filter stands before the limit, and the loop goes.

## User's perspective

The same search gives the same messages in the same order, sooner. Nothing else changes.

## UX

1. An agent in cmod's folder runs `cmod sessions search memory`.
2. It reads the same messages as today, after about a third of a second in place of more than one.

No `UX.md` changes.

## Architecture

```text
searchMessages, in cli/src/history.ts
├── the project's sessions, as today
└── for each week
    ├── + the row id in `names` of each of those sessions, read once
    ├── ~ the count of matches that decides between all words and any word:
    │     no ranking, so it ends at the third match
    ├── ~ the best messages: match, filter, order, and limit in one query
    └── - `ranked`, its rounds, `rankedWindow`, and the count of all matches
```

- **The fault today:** the limit stands before the filter, so the query has to guess how many matches of other projects come first.
- **The inner query** orders by score, then newest first, then row, as today, and takes the limit. Only its rows are joined to `names`, for the texts a result shows.
- **A search with `--session`, `--task`, `--turn`, `--before`, or `--since`** goes through the same query. Those filters move before the limit too.
- **A search with no filter** keeps its own query, a week's 400 best matches by rank. The filtered query reads each match's row before the limit, which made a common word 2 to 4 times slower over every project.
- **Two indexes on `sessions`,** by `project` and by `repository`, find a project's sessions. Without them a search reads every session's row, and a word nobody wrote took 25 ms in place of 5.

1. **One Precedent?** Yes, SQLite's own way: filter in the `where` clause and let `limit` end the query.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the match of a word, and the session of each message, each stored once today.
4. **Does today's code support it?** Yes. `messages.session` holds the row id already.
5. **One call for each action?** Yes, unchanged.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes:

#### Mods

- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can change what cmod itself does for all their mods.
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
- A person can see that a session waits at a question, also one that asks before its first turn.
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
- A person can correct a post they sent, and the agent that got it hears the correction.
- An agent can ask a person, and is woken by the answer.
- A person can read a question that stops a session on the Board, and answer it there.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's shared process, unchanged.

### API

No call changes.

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none
Designs: none

## Overlaps

none

## Plan

1. A test that fails today: a project whose matches rank behind 2,000 better ones of another project gets its best messages, and the search runs each week's ranked query once.
2. The one query, and the loop deleted.

## Verification

- `env -C cli bun test tests/history.test.ts tests/history-index.test.ts`: the tests of search, its pages, and its filters pass unchanged.
- On a computer's own index, copied: the old and the new code return the same ids for ten words, with and without `--every-project`.

## Done when

`cmod sessions search memory` in a project takes at most twice what `cmod sessions search memory --every-project` takes, each the median of ten, and a word nobody wrote takes no longer in a project than in every project.

## Revisions

- 1: the first.
- 2: a search with no filter keeps its own query, and two indexes find a project's sessions.
