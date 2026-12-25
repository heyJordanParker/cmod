# A finished `claude -p` returns as soon as its answer is written

## Request

none. An orchestrator hit it while it measured how fast sessions start.

## Related requests

none

## Problem

A script runs `claude -p` with cmod on. The answer is written after a few seconds, and the command returns up to a minute later. The script waits all that time for nothing.

### Cause

When a turn of `claude -p` ends, Claude Code 2.1.358 waits for every `$.http.fetch` a plugin still has open, and gives up after 60 s. cmod always has one open: its poll of `cmod serve`, which is answered only when there is something for the session, or after 240 s.

A plugin of a few lines shows the rule. The times are from the end of the turn to the shutdown:

- A `$.http.fetch` left open: 27 s, until its own time limit. An aborted `signal` changes nothing, because the call takes none.
- A `$.http.stream` left open: 0.1 s.
- No open call: 0.0 s.

On cmod 35.4.0, nine runs took 15.7 to 60 s. With only the poll moved to `$.http.stream`, 14 of 18 runs took under 3 s, and the longest took 10.0 s. The four slower ones have the second cause.

**The second cause is the Log.** The cmod plugin lists the whole Log folder when a session starts, also when nobody looks at the Log. It holds 17,259 files on Jordan's Mac, and Claude Code waits for that `$.fs.list` at the end too. In 9 of 10 traced slow runs the list was still open at the end of the turn, for 7 to 24 s. In the tenth the session was reading a file it had just listed.

- With the Log not read, on a copy of 35.4.0 with the poll moved: 10 runs took 0.7 to 2.3 s.
- With it read, in turn with those: 1.9 to 17.4 s.

## Why

An agent or a script gets its answer when it is there, so work built from many small runs finishes in a fraction of the time.

## Goal

none

## Current state

Every `claude -p` with cmod on waits, unless a message for the session happens to end the open poll.

## Solution

The poll goes through `$.http.stream`, which Claude Code does not wait for. Every other request to `cmod serve` stays a `$.http.fetch`, because it is short and Claude Code should wait for it.

A session reads the Log only while its Settings are on screen, as it already reads the preferences and each mod's views.

## User's perspective

1. A script runs `claude -p "<prompt>"`.
2. The answer is printed, and the command returns.

## UX

No `UX.md` changes.

## Architecture

```text
core/src
├── harness.ts                 + ModSession.http.stream, Claude Code's own call
├── claude-code/register.ts    + passes $.http.stream on
├── claude-code/testing/
│   └── fake-claude.ts         + stream, and the end of a headless turn waits
│                                for each open fetch, as Claude Code does
└── runtime/conversations.ts   ~ call: a GET reads $.http.stream to its end,
                                 with the poll's signal and time limit
cli/src/script.ts              + stream, for a script's connection
src/settings.ts                ~ reload: the Log is read once Settings show
```

- **What the poll answers is the same.** The pieces are joined and then parsed, and a character never spans two pieces.
- **The limits are the same.** Claude Code gives a stream the time limit and the 4 MiB limit of a fetch.
- **Closing the connection now cancels the poll,** because `$.http.stream` takes a `signal`.
- **A failed stream loses the link as a failed fetch does,** and the session connects again.
- **`cmod serve` does not change.** It sees the same request.
- **Load:** one request open for each session, as today, and no list of 17,000 files at each session's start.
- **Opening Settings reads the Log then,** and shows its rows once they are read, as the preferences do. Until then the section is empty, and never says that no mod has failed. A failure while Settings are closed is still written to its file and still shows its notice.
- **How many files the Log keeps** is not changed here. That belongs to the Log's own work.

1. **One Precedent?** Yes, a Kubernetes watch: a client holds one streaming response open, and closes it when it leaves.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a request that waits for news has no end of its own, so nothing may wait for it.
4. **Does today's code support it?** Yes. 18 runs on a copy of cmod 35.4.0 kept their link through the stream.
5. **One call for each action?** Yes. A request that ends is a fetch, and the one that waits is a stream.

A poll of 1 s was tried too. It also ends the wait, and it loses the link on a busy computer, so it is not used.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes. "A mod author can start a session, wait for one, and end one." is the one this makes true:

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
- A mod author can read every mod on the computer, and hear when one changes.
- A mod author can find what a text names, such as an agent or a thread, and open it.
- A mod author can show a time as every app shows it.
- A mod author can reach the mod's program on another computer.
- A mod author can draw a view with no session running, and notify the person.
- A mod author can test a mod without Claude Code.

### Precedent

VS Code's extension API, unchanged.

### API

No call a mod author writes against changes. `ModSession`, which only cmod's own runtime uses, gets `http.stream`.

### Depends on

As today, with Claude Code's `$.http.stream` added.

## The cmod program, `cli`

### Capabilities

No line changes:

- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can change what cmod itself does for all their mods.
- A person can update cmod together with the mod that connects it to their harness.
- A person can see every failure of their mods.
- A mod author can create a mod.
- A mod author can work on a mod in the sessions of its own folder.
- A mod author can try a build of a mod in one session.
- A mod author can start a session with every other plugin off.
- A mod author can check a mod, and gets a fix for each failure.
- A mod author can publish a mod.
- A mod author can run a program of the mod for every session.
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
- A person can correct a post they sent, and the agent that got it hears the correction.
- An agent can ask a person, and is woken by the answer.
- A person can read a question that stops a session on the Board, and answer it there.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)
- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

As today.

### API

No command changes.

### Depends on

As today.

## Related work

Decisions: none
Designs: [messages-in-order](/Users/jordan/Developer/cmod/docs/designs/messages-in-order/design.md) changes the same file, `conversations.ts`, in other functions.

## Overlaps

[messages-in-order](/Users/jordan/Developer/cmod/docs/designs/messages-in-order/design.md). Whoever pushes second rebases.

## Plan

1. The tests below, red first.
2. `http.stream` in `ModSession`, `register.ts`, the test kit's Claude Code, and `script.ts`.
3. The poll reads the stream.
4. The 20 runs, on a build of it.
5. The Log is read once Settings show.
6. The 20 runs again.

## Verification

`env -C core bun test tests/runtime/conversations.test.ts` passes, with these tests:

- A headless session's turn ends while its poll is open. Red today.
- A message `cmod serve` sends in several pieces arrives whole.
- Closing the connection cancels the open poll. Red today.
- A stream that fails makes the session connect again.

`tests/mod.test.ts` passes, with these tests:

- A session starts with no Settings on screen: the Log folder is not listed. Red today.
- Settings open: the Log shows its failures, and says nothing of them until they are read.
- A mod fails while Settings are closed: the failure is in its file, and stands in the Log once Settings open.

Then 20 runs of `claude -p` with only cmod on, each timed from its answer to its exit.

## Done when

- Those tests pass on GitHub.
- The 20 runs each exit within 3 s of their answer, and none logs `turn events still running`.

## Revisions

- 2: the Log is the second cause, and a session reads it only when Settings show.
- 1: the first.
