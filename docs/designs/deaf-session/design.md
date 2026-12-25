# A session that lost its cmod plugin takes its messages while it works

## Request

none. `cmod serve` filed it: seven Board posts waited for cmod's second builder, a session that works all day. The project manager then asked why the same builder was late, after the first fix had shipped.

## Related requests

none

## Problem

An orchestrator hands a builder its work by Board posts. A builder lost its cmod plugin at 12:49Z on 12-24 and took none of the seven posts sent since 13:01Z. It ended three turns in that time. A command it had started ran in its background each time, and that command's end started the next turn.

The first revision handed the posts over at the end of a turn. The builder's next turn ran for 7 hours and 28 minutes, so 26 posts waited.

The second revision ended that wait with a shell hook after each tool call. 35.4.0 shipped it, and it made every tool call of every session wait: 21 ms at the median where 4 ms is the wait without it, slower in six of six rounds. Claude Code waits for the start of each hook that matches the call, whatever the hook runs and also with `async`.

### Cause

Claude Code turns the cmod plugin off for the rest of a session once the plugin gives no answer for 20 seconds. `cmod serve` then restarts the session, but only one that is idle with no command in its background, because a restart ends that command. A session that always works is never that.

With it taken away: the same session with nothing in its background is restarted within three minutes, as built today.
With it back: the builder's session, above.

## Why

A builder hears of its work also when it never rests, and nobody has to notice.

## Goal

none

## Current state

The posts enter the turn after the next tool call, and every tool call of every session pays for it.

## Solution

The hook runs when `cmod serve` writes the session's `lost` file, and no longer after each tool call. Claude Code watches that file for the session from its start and gives the running agent what the hook prints, and the turn goes on. A session whose plugin works starts no hook.

## User's perspective

- An agent whose cmod plugin stopped takes its waiting messages within the running turn, and at its end, and its commands run on.
- No tool call waits for any of this.
- Text typed but not sent stays in the prompt.
- An idle agent with nothing in its background is restarted, as today, because that brings its plugin back.
- A session under `claude -p` takes them at the end of its turn only, because Claude Code gives such a session nothing that a file watch prints. None runs on Jordan's Mac today.
- They give up one thing: the message reaches the agent as feedback of a hook, which Claude Code marks as not typed by a person. So the text says who wrote each message, and a Board post names its thread, where the agent reads it as the person's.

## UX

1. A builder's cmod plugin stops while it works. A test runs in its background.
2. A post reaches its thread. A few tool calls later the post stands in its conversation, and it reads it before its next step.
3. Its turn ends. A post that came since then starts the next turn within a second.
4. The test ends later and reaches it as always.

No `UX.md` changes.

## Architecture

```text
cmod serve
└── lost/<session>              + a file for each session whose plugin is gone, and only cmod serve writes it

Claude Code starts a session
└── setup/path.sh               ~ also makes lost/ and answers watchPaths: lost/<session>

cmod serve writes lost/<session>
└── hooks/hooks.json            ~ FileChanged in place of PostToolUse, asyncRewake
    └── cmod sessions take        as at the end of a turn
        └── cmod serve
            └── plugin gone       waits for a message
                ├── a turn or background work runs → prints it, ends with 2,
                │                                    + and lost/<session> is written again
                └── the plugin is back, or a newer hook asks → ends with 0
```

- **`lost/<session>`** stands in the cmod store from the moment `routing.unreached` names the session, and goes when its plugin is back or its process ended. `cmod serve` empties the folder at its start. It writes the file again after each handover to a session that is still lost, because Claude Code runs the hook once for each write, and so the next message finds a hook that waits. The name is `CLAUDE_CODE_SESSION_ID`, which Claude Code gives each hook.
- **`handToTaker`** hands messages over when a turn runs, and no longer only beside background work. `turnOf` tells it.
- **The folder** has to stand when the session starts, or Claude Code watches nothing, so the start hook makes it.
- **Each hook** is Claude Code's `asyncRewake`: it holds up no turn. What one that ends with 2 printed enters the running turn, or starts one.
- **Whether the plugin is gone** is `routing.registeredSession`, which `watchUnreached` reads today. A session without it for under `unreachedGraceMs` waits, because a plugin connects again after each start of `cmod serve`.
- **Who takes a message.** With a turn or background work running, the hook. With neither, `restartLost`, unchanged. Claude Code calls a session idle while such a hook waits, so the hook never holds up a restart.
- **A message is handed over once.** It goes from `queued` to `held` with the session's process, as a plugin's does. The check that `askHeld` runs for a session with no plugin finds it in the conversation and finishes it, or queues it again. That check has to know a hook's feedback as a message.
- **Its text** is the one the plugin's prompt has, with its `<cmod-message>` tag. At most 8,000 characters go at once, and always one whole message. The rest go to the hook that the next write starts.
- **With no `cmod serve`**, the hook ends with 0.

**What it costs:** nothing per tool call, 4 ms at the median with the watch and 4 ms with no hook. One start of the cmod program per turn, as today, and one per message in a session without its plugin.

**What is stored:** the empty file `lost/<session>`.

1. **One Precedent?** Yes, VS Code. Its language client restarts a server that stopped, and work in its terminals runs on, because they are processes of their own.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the reader can't hear through the plugin, and Claude Code offers one other way in that needs no plugin and ends nothing.
4. **Does today's code support it?** Yes. `hooks/hooks.json` holds a shell hook, and `cmod serve` knows the loss, the messages, and the background work.
5. **One call for each action?** Yes. `cmod sessions read mail` shows messages and takes none.

Rejected:
- Typing `/reload-plugins` into the terminal sends a half-written text with it.
- A restart ends the background command.
- A hook after `Edit` and `Write` only: builders edit through `Bash`. One had 3 edits in 630 calls and nine hours, so its messages would wait for hours again.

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

- `cmod sessions take` reads a hook's JSON on stdin, waits as above, and prints the messages. `cmod sessions --help` leaves it out, because only the hook runs it.

### Depends on

`@cmodjs/core`, as today.

## Related work

- [mods-off](/Users/jordan/Developer/cmod/docs/designs/mods-off/design.md) restarts an idle session. This one covers what it leaves alone.

## Overlaps

none

## Plan

1. Shipped: the hook at the end of a turn, the command, and the handover.
2. Shipped in 35.4.0: `lost/<session>`, the hook after a tool call, and the handover in a running turn.
3. The file watch in place of the hook after a tool call, after which no tool call waits.

## Verification

Run on Claude Code 2.1.358 with a small plugin, before this revision, in a terminal session: the watch fired between two `Bash` calls for a file that did not exist at the start, the message entered the same turn 12 to 15 short calls later, and it still did after the plugin's module was gone.

`env -C cli bun test tests/release.test.ts`, each red first, beside the tests of the revisions before, which stay:

- `hooks/hooks.json` holds no `PostToolUse`, and its start hook answers `watchPaths` with the session's own file and makes the folder.
- A handover to a session that is still lost writes its file again, and one to a session whose plugin is back does not.

In a real session in a hidden terminal, with the cmod plugin stopped as mods-off did: start `sleep 600` in the background, type half a line, and post to its thread. Then let one turn run commands of 10 seconds each, and post again while it runs.

## Done when

In that run the agent answers the post within 10 seconds of its turn's end, `sleep` still runs, and the half line stands in the prompt. The second post stands in the conversation before that turn ends, a third one after it does too, and the turn goes on.

With only the cmod plugin on, 40 calls of `true` wait as long at `PostToolUse` as with no hook, in the same rounds.

## Revisions

- 3: the hook runs on a write of the session's own file, because the one after each tool call made every call wait.
- 2: hands messages over within a turn too, because a turn of over 7 hours never reached the hook at its end.
- 1: the first.
