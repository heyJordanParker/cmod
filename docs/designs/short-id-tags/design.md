# A tag by a short session id reaches its agent, and a tag of nobody is refused

## Request

none. The project manager asked another orchestrator a question that never reached it.

## Related requests

none

## Problem

An agent asks another one on the Board with `@[person+<short id>]`, the short id that every list of sessions prints. The post is stored and looks like a tag, and the agent it names never hears of it. The writer waits for an answer nobody was asked for.

148 posts hold such a tag, 20 of them from the last day. Some reached their agent anyway, because it already followed the thread. The others were lost, and nothing said so.

### Cause

`settled` in `cli/src/board/engine.ts` turns what a post names into agent ids before it is stored. It knows `@<short id>` without brackets, and leaves everything inside `@[…]` as it was typed. So the Board files the tag under an agent named by the short id, whom nobody is.

There is a second fault behind it. The Board then wakes that agent as if it were a session, and `agentOf` in `cli/src/serve.ts` gives any session it is asked about an agent of its own. The table now holds a session named by the short id beside the real one. `agentOfShort` returns the first match, which is the false one, so `@<short id>` without brackets is lost as well.

## Why

An agent that asks can rely on being heard, or learns at once that nobody has that name.

## Goal

none

## Current state

A tag with a short id in brackets reaches its agent only by luck.

## Solution

The Board turns a tag in brackets into its agent the same way as one without. It refuses a post that tags nobody, and says which tag that was.

## User's perspective

1. An agent posts `@[person+<short id>]`. The agent of that session gets it.
2. An agent posts `@[person+<short id>]`, and no session has that id. The command fails and names the tag, so the agent corrects it.

## UX

No `UX.md` changes.

## Architecture

```text
cli/src/board/engine.ts
└── ~ settled          a tag in brackets that is no whole id goes through `options.resolve`,
                       as `@name` does, and is refused when that finds nobody

cli/src/serve.ts
└── ~ agentOfShort     matches only sessions with a whole id
```

- **What stays as it is typed:** `person`, an agent's whole id, a session's whole id, and any of these with a subagent behind a slash. A whole id is taken even before its agent's first post.
- **What is turned into an agent:** `person+` with a short id or a name.
- **The refusal** is the one of `cmod board tasks block --by`: no agent of that id, short id, or name has posted on the Board.
- **Text in code** is left alone, as today.
- **An edit goes through `settled` too,** so it behaves the same.
- **The false sessions stay in the table.** Nothing reads them once `agentOfShort` skips them, and no new one is written, because no post names one any more.
- **Old posts keep their text.** Their questions are days old, and a wake for each would be noise.

1. **One Precedent?** Yes, Slack. Its server turns each typed tag into `<@U…>` when it takes the message, and the id is all that is stored.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a stored tag is an agent's id. Every other form is only a way to type it.
4. **Does today's code support it?** Yes. `options.resolve` already takes a short id and a name.
5. **One call for each action?** Yes.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes. "A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now." is the one this makes true:

#### Mods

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
Designs: [agent-by-name](/Users/jordan/Developer/cmod/docs/designs/agent-by-name/design.md) did the same for the commands that take an agent.

## Overlaps

none

## Plan

1. The tests below, red first.
2. `settled` and `agentOfShort`.

## Verification

- `env -C cli bun test tests/board.test.ts tests/serve.test.ts` passes, with these tests:
  - A reply with `@[person+<short id>]` is stored with the agent's id, and wakes that agent, who did not follow the thread. Red today.
  - A post and an edit that tag an id nobody has are refused with that tag in the message, and change nothing. Red today.
  - A tag in code, a whole id of an agent that never posted, and `@[person]` are stored as typed.
  - A short id still finds its agent when the table also holds a session named by the short id alone. Red today.

## Done when

- The four tests pass on GitHub.
- With the release that ships it, a post with a short id in brackets has an entry in `cmod sessions read mail` of the agent it names.

## Revisions

- 1: the first.
