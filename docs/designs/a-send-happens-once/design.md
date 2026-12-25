# A message or a session sent again after a lost answer happens once

## Request

> have our web agent review its implicit state machines & explicit state machines & design this cleanly; this has been VERY dodgy

Jordan, 12-25, after the web app kept a message that he had sent. Its design asks cmod for this part.

## Related requests

none

## Problem

Jordan sends a message or starts a session from the web app, and cmod or the web app restarts in that moment. The answer is lost, so the app can't tell whether it went through. It keeps his text, he sends it again, and it happens twice. In a test browser, two presses after a lost answer sent two starts. When a session he started from his phone fails, his first words are gone: no app can give them back.

### Cause

- **A message:** `sessions.send` takes no id from its caller. The queue behind it, `queue` in `mail.sqlite`, keeps one key for each message and answers a second one with the first, but only Board posts can set the key.
- **A first prompt:** `sessions.start` hands the prompt to the new program and stores it nowhere else.
- **A failed start:** the session's record says that it did not start, and `cmod/Sessions` answers "No session" for its id.

## Why

A person who sends something once gets it once, and never loses the words.

## Goal

none

## Current state

A Board post and a start with an `id` can be sent again. A message can't, and a failed start keeps nothing.

## Solution

A message takes an id from its sender, as a Board post does. A first prompt is stored as the session's first message. A session that did not start stays readable, and the same id starts it again, with the words, the agent, and the model that this second start names.

## User's perspective

- A message sent again after a lost answer reaches the session once.
- A session that fails to start shows why, with the first words still there.
- Starting it again starts one session, with the words that are in the box then. A changed text, agent, or model is the one that runs.
- Changed words never vanish: when the first start went through after all, the second one is refused and the app still has them.

## UX

No `UX.md` changes. The web app shows it, by its own design.

## Architecture

```text
send(session, message with id)
  no message of that session has the id  -> queued, as today
~ one has it                             -> that message's id and its state, and nobody is woken

start with id and prompt
~ the prompt is stored first, as the session's first message, given to the program
  the program starts with it, as today
~ the session's first turn opens         -> the message is taken
~ the start fails                        -> the message is failed, with the reason
~ a start with the same id, after that   -> one new start, with what this start names, and
                                            the first message now holds this start's prompt
  a start with the same id, while it runs or starts
    with the same prompt, or none        -> that session, as today
~   with another prompt                  -> refused, and nothing changes

session(id) of one that did not start
~ its title, folder, and its end with the reason, from its record
```

- **A failed start leaves nothing to keep but its words.** The second start is a whole start of its own: its prompt, agent, model, and folder replace the first ones in the record. The first message is one row, so it holds what the session was given.
- **A second start with other words is refused while the first one runs,** as Stripe refuses a key that comes back with other parameters. The refusal names the session and says that its first message is another one, so the app can send the new words as a message. Another agent or model is no refusal: the answer names what the session runs with, as today.
- **One step ends a start.** Whatever writes the end of a start into the session's record fails the first message with the same reason, so the two never disagree. When `cmod serve` starts, it looks at each start it left open. One whose program is gone ends in that same step.
- **The key is the session's own.** Two senders that pick the same id for two sessions send two messages.
- **The queue never delivers the first message,** because the program already has it. It is `sent` until the session's first turn opens or its start ends.
- **A session with no cmod plugin** opens its first turn too, and the index hears of it.
- **Another computer:** both calls go to the server that holds the session, as today, and the id goes along.

1. **One Precedent?** Yes, Stripe's idempotency keys, which a Board post copies already.
2. **Do the Modules' Precedents still hold?** Yes. Docker's `inspect` answers for a container that never started, with its error.
3. **First principles:** a message, and the record of a session. Each is stored once.
4. **Does today's code support it?** Yes. The queue has the key, and the record has the start and its end.
5. **One call for each action?** Yes, the ones of today.

### Decision

none

## The mod library, `core`

### Capabilities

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
+ - A mod author can send a message or start a session again after a lost answer, and it happens once.
+ - A mod author can read the first prompt of a session that did not start, with the reason.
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
  - A mod author can send a person's answer from an artifact, and draw each one they gave. (not built)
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
  sessions.get(id)
~   a session that did not start answers, with its end { reason: 'lost' } and why
+ session.send({ type, text, id })     the same id again answers the first message
  sessions.start({ id, prompt })
~   a session that did not start starts again, with this call's prompt, agent, model, and folder
    one that runs or starts, with the same prompt or none, is answered as today
+   one that runs or starts, with another prompt, rejects: session <id> started with another
+   first message, so this one was not sent. session.send sends it.
~ session.mail()                       holds the first prompt too, as its first message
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
+ - An app can read the first prompt of a session that did not start, with the reason.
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

`cmod/Sessions` takes the same `id` in `send`, and answers the same for a session that did not start. No command changes.

### Depends on

As today.

## Related work

Decisions: [0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), one record for each session.
Designs: [slow-start](../slow-start/design.md) writes the record before the start.

## Overlaps

The one app gets sessions of its own later. This is small, and these calls are what the web app needs now.

## Plan

1. `send` with an `id`. The web app can use it alone.
2. The first prompt as a message, and the failed start.

## Verification

In `core/tests/runtime/interfaces.test.ts` and `cli/tests/serve-sessions.test.ts`, each red first:

- One message sent twice with one id: one message, one turn, and the same answer twice. Also with `cmod serve` killed between the two.
- The same id to two sessions: two messages.
- A start with an id and a prompt whose program exits at once: `get` answers the session with its end and the reason, and its first message is failed and holds the prompt.
- `cmod serve` killed after a start, and the program gone before it is back: `mail()` reads the first message as failed, with the reason and the prompt, and `get` gives the same reason.
- The same start again: one session, which gets the prompt once.
- The same id again after the failure, with another prompt and another model: the program gets the new prompt and the new model, and the first message reads the new prompt.
- The same id again while the session runs, with another prompt: it rejects, no second program starts, and the first message is unchanged. With the same prompt it answers the session.
- A start that works: its first message is taken once its first turn opens, and the prompt is in the conversation once.

## Done when

- Those tests pass on GitHub.
- In a real session, a message sent twice with one id is in the conversation once.
- The web app's design runs on both calls.

## Revisions

- 1: the first.
- 3: a start that fails while `cmod serve` is down fails its first message too, and the first prompt of a failed start is a listed Capability.
- 2: a second start says what runs. Revision 1 gave the session its old words, and lost the ones a person had changed.
