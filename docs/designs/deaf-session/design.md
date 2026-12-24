# A session that lost its cmod plugin takes its messages between two turns

## Request

none. `cmod serve` filed it: seven Board posts waited for cmod's second builder, a session that works all day.

## Related requests

none

## Problem

An orchestrator hands a builder its work by Board posts. A builder lost its cmod plugin at 12:49Z on 12-24 and took none of the seven posts sent since 13:01Z. It ended three turns in that time. A command it had started ran in its background each time, and that command's end started the next turn.

### Cause

Claude Code turns the cmod plugin off for the rest of a session once the plugin gives no answer for 20 seconds. `cmod serve` then restarts the session, but only one that is idle with no command in its background, because a restart ends that command. A session that always works is never that.

With it taken away: the same session with nothing in its background is restarted within three minutes, as built today.
With it back: the builder's session, above.

Why the plugin gave no answer for 20 seconds is unknown. The Mac's load was 86 to 194 on 12 cores that day.

## Why

A builder hears of its work also when it never rests, and nobody has to notice.

## Goal

none

## Current state

The posts wait until a person types `/reload-plugins` in the session, and that waits for the turn's end.

## Solution

The cmod plugin gets a shell hook on the end of a turn, beside the one it has on a session's start. When the session's cmod plugin is gone, the hook hands over the messages that wait. Claude Code runs a shell hook as a process of its own, so it still runs with the plugin off.

## User's perspective

- An agent whose cmod plugin stopped takes its waiting messages at the end of its turn, and its background commands run on.
- Text typed but not sent stays in the prompt.
- An idle agent with nothing in its background is restarted, as today, because that brings its plugin back.
- They give up one thing: the message reaches the agent as feedback of a hook, which Claude Code marks as not typed by a person. So the text says who wrote each message, and a Board post names its thread, where the agent reads it as the person's.

## UX

1. A builder's cmod plugin stops while it works. A test runs in its background.
2. Its turn ends. Within a second its session shows `Stop hook feedback`, and it starts on the waiting posts.
3. The test ends later and reaches it as always.

No `UX.md` changes.

## Architecture

```text
Claude Code ends a turn
└── hooks/hooks.json            + Stop: a command, asyncRewake, 4 h
    └── cmod sessions take      + asks cmod serve, for the session on stdin
        └── cmod serve
            ├── plugin reached  → nothing, the hook ends at once
            └── plugin gone     → waits for one of these
                ├── a message, and background work runs → prints it, ends with 2
                ├── the plugin is back                  → ends with 0
                └── a newer hook asks for the session   → ends with 0
```

- **The hook** is Claude Code's `asyncRewake`: it holds up no turn, and one that ends with 2 wakes the session with what it printed.
- **Whether the plugin is gone** is `routing.registeredSession`, which `watchUnreached` reads today. A session without it for under `unreachedGraceMs` waits, because a plugin connects again after each start of `cmod serve`.
- **Who takes a message.** With background work, the hook. With none, `restartLost`, unchanged. Claude Code calls a session idle while such a hook waits, so the hook never holds up a restart.
- **A message is handed over once.** It goes from `queued` to `held` with the session's process, as a plugin's does. The check that `askHeld` runs for a session with no plugin finds it in the conversation and finishes it, or queues it again. That check has to know a hook's feedback as a message.
- **Its text** is the one the plugin's prompt has, `<cmod-message>` and all. At most 8,000 characters go at once, and always one whole message. The rest go at the end of the turn they start.
- **With no `cmod serve`**, the hook ends with 0.
- **The Log line** no longer tells a person to run `/reload-plugins`.

**What it costs:** one start of the cmod program per turn, 0.04 s and 0.02 s of processor time, after the turn. Only a session without its plugin keeps the process.

**What is stored:** nothing new.

1. **One Precedent?** Yes, VS Code. Its language client restarts a server that stopped, and work in its terminals runs on, because they are processes of their own.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the reader can't hear through the plugin, and Claude Code offers one other way in that needs no plugin and ends nothing.
4. **Does today's code support it?** Yes. `hooks/hooks.json` holds a shell hook, and `cmod serve` knows the loss, the messages, and the background work.
5. **One call for each action?** Yes. `cmod sessions read mail` shows messages and takes none.

Rejected:
- Typing `/reload-plugins` into the terminal sends a half-written text with it.
- A restart ends the background command.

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
- An agent can ask a person, and is woken by the answer.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's shared process, unchanged.

### API

- `cmod sessions take` reads a hook's JSON on stdin, waits as above, and prints the messages. `cmod sessions --help` leaves it out, because only the hook runs it.

### Depends on

`@cmodjs/core`, as today.

## Related work

- [mods-off](/Users/jordan/Developer/cmod/docs/designs/mods-off/design.md) restarts an idle session. This one covers what it leaves alone.

## Overlaps

none

## Plan

1. The hook, the command, and the handover, after which a busy agent takes its posts.

## Verification

Run on Claude Code 2.1.358 with a fake model, before this design: a plugin whose hook spun for 90 seconds was turned off after 20. Its shell hook on the turn's end still ran, woke the idle session within a second, and left a half-written prompt in place.

`env -C cli bun test tests/release.test.ts`, each red first:

- A lost session with background work and a waiting message: the command prints it and ends with 2, and a second one prints nothing.
- A reached session: it ends with 0 at once.
- A lost session with no background work: it prints nothing, and the session is restarted.
- A message handed over and found in the conversation is finished. One not found is queued again.

In a real session in a hidden terminal, with the cmod plugin stopped as mods-off did: start `sleep 600` in the background, type half a line, and post to its thread.

## Done when

In that run the agent answers the post within 10 seconds of its turn's end, `sleep` still runs, and the half line stands in the prompt.

## Revisions

- 1: the first.
