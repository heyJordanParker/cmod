# An agent reads a whole long session, and nobody else waits for it

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant. This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable

Jordan, 22 December. This design ends one case of each: a read of a whole session makes every other read take many seconds, and takes `cmod serve` to 6.9 GB.

## Related requests

none. No other post of his is about how a whole session is read.

## Problem

An agent that reviews or continues another agent's work runs `cmod sessions read messages <session> --json`. Until that read ends, every list, open, and read of a session on the computer waits.

- On 24 December at 17:46Z one read of the Dent orchestrator's session took 33 s. Other lookups waited up to 34.6 s, `cmod serve` answered nothing for up to 6.8 s, and its memory rose from 0.7 GB to 6.9 GB.
- At 16:49Z three such reads at once took up to 55 s each.

### Cause

`readMessages` in `cli/src/history.ts` builds every message of the session in one call on the index's one reading thread, and `cmod serve` then holds the whole answer as one value and one text. That session has 316,119 messages, 753 MB as JSON.

With it taken away: the same read in pages of 100 messages, in a process of its own on Jordan's Mac at a load of 80 to 100, held the thread 9 ms for the median page, 166 ms for 99 of 100 pages, and 385 ms at most. The process peaked at 171 MB.
With it back: the whole read held the thread for 48.5 s without a break, and the process peaked at 3.4 GB.

Both took about a minute in all. In a second run, each of the 316,120 messages, and each of the 124,749 of the cmod orchestrator's session, was the same text in both reads.

## Why

An agent can read all of another agent's work while everyone else on the computer goes on as if it did not.

## Goal

"make sure that your entire app is F*CKING FAST".

## Current state

A whole read answers after about a minute, all at once, and everyone else waits for it.

## Solution

A whole read asks `cmod serve` for 100 messages at a time, and each other read takes its turn between two pages. `cmod sessions read messages` prints each page as it comes, so no process holds the whole session.

## User's perspective

- The command, its flags, and its output stay byte for byte the same.
- The first messages print at once, so `| head` ends early.
- Every other read answers while a whole read runs.
- A whole read that loses its place, because the transcript was rewritten under it, fails and says to run it again. Today such a read fails with the same words, but before it printed anything.

## UX

none

## Architecture

```text
before
  cmod sessions read messages
    cmod/Sessions read(session, 'messages', {})          one answer, 753 MB
      reading thread: every message in one call          48.5 s, every other read waits

after
  cmod sessions read messages                            prints each page, keeps none
    messagePages(ask, options)               + new       asks again after the last id
      cmod/Sessions read(session, 'messages', { after, limit: 100 })
        reading thread: 100 messages                     9 ms, then the next read's turn
```

- **The fault today:** the size of an answer of `cmod/Sessions` `read` has no bound, so one caller decides how long everyone waits.
- **`limit`** is a new option of `read` for `messages`, beside `after`. It answers the first `limit` messages after `after`, through the `first` that `placesOf` already takes. A read with `limit` whose `after` names no message fails with the words of `StaleIndex`, so a page never reads as the end.
- **`messagePages`** in `core/src/runtime/messages.ts`, new, is an async generator and the only code that asks for pages. A page of another length than `limit` is the last one, so a device on an older cmod, which ignores `limit` and answers everything, still reads whole.
- **Who pages:** every read of messages with no `last` and no `around`.
  - `cmod sessions read messages` prints each page, as one JSON array with `--json`.
  - The `cmod:messages` answer in `core/src/runtime/conversations.ts` joins the pages for a mod, which gets one list as today. A request with `limit` gets that one page, which the command uses.
  - `isInConversationOf` in `core/src/runtime/interfaces.ts` keeps only the texts of prompts and notes sent after the oldest message it checks.
  - `sourceOf`, for a fork, keeps only what `spokenIn` takes.
- **`reader`** goes with the first page only, because it marks the session read once.
- A read of `--exports` files stays whole. A harness program answers it, and `cmod serve` does not wait on it.

1. **One Precedent?** Yes: the Kubernetes API's chunked lists. `limit` and a continue mark bound each answer, `kubectl` prints chunk by chunk, client-go's `pager` is the one loop, and a mark that expired fails the list.
2. **Does cmod's own Precedent hold?** Yes. No Module changes what it is.
3. **From first principles:** the messages stand in the transcript files, and the index holds their places. A read needs one page in memory at a time.
4. **Does today's Architecture support it?** Yes. The index answers by place, and `after` exists.
5. **One call for each action?** Yes. A person's and a mod's call stay as they are.

The wait this adds: about 3,160 calls to `cmod serve` for the longest session on Jordan's Mac. The whole read may take no longer than it does on 35.2.0.

No data or file is added, moved, or deleted. Decisions: none.

## The cmod program, `cli`

### Capabilities

No line changes. The design serves "A person can find, search, and read every session."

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
- A person can correct a post they sent, and the agent that got it hears the correction.
- An agent can ask a person, and is woken by the answer.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's extension architecture, unchanged.

### API

`cmod sessions read messages [<session>] [--task] [--turn] [--after] [--last] [--around] [-C] [--json]`, unchanged.

### Depends on

`core`

## The mod library, `core`

### Capabilities

No line changes.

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
- A mod author can offer an interface to other mods, and call theirs.
- A mod author can find what a text names, such as an agent or a thread, and open it.
- A mod author can show a time as every app shows it.
- A mod author can reach the mod's program on another computer.
- A mod author can draw a view with no session running, and notify the person.
- A mod author can test a mod without Claude Code.

### Precedent

VS Code's extension API, unchanged.

### API

```diff
  cmod/Sessions read(session, 'messages', { task, turn, after, last, around, surrounding, reader })
+   and limit, the most messages one answer holds
```

A mod's `session.messages()` stays as it is, and every other call too.

### Depends on

none

## Related work

Decisions: none about reads.
Designs: [serve-lookups](../serve-lookups/design.md) and [serve-turn-reads](../serve-turn-reads/design.md) made each lookup cheap. This one keeps a big read from standing in front of them.

## Overlaps

none

## Plan

1. `limit` in `readMessages` and in `cmod serve`'s `read`. A caller can ask for one page.
2. `messagePages`, and the `cmod:messages` answer, `isInConversationOf`, and `sourceOf` on it. `cmod serve` never holds a whole session.
3. `cmod sessions read messages` prints page by page.

## Verification

- `cli/tests/history.test.ts`: the pages of a session of 250 messages, one of them a tool result whose call stands on the page before, join to what the whole read answers. A `limit` whose `after` names no message fails.
- `cli/tests/sessions.test.ts`: `read messages --json` of that session prints what 35.2.0 prints, asks `cmod serve` for three pages, and marks the session read once.
- A new test in `core/tests/runtime/`: a provider that ignores `limit` is asked once more at most, and no message comes twice.
- On Jordan's Mac, with the built program on a `cmod serve` of its own, on the longest session: the numbers of Done when.

## Done when

On the longest session of Jordan's Mac, each measured during one whole `cmod sessions read messages <session> --json`:

- another session's lookup, asked every second, answers within 200 ms in 99 of 100 asks
- the memory of `cmod serve` rises by less than 100 MB
- the output is byte for byte what 35.2.0 prints, for a session that is not running
- the read takes no longer than on 35.2.0

## Revisions

- 1: the first.
