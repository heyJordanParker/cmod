# The Board stays the same on every computer after a slow connection

## Request

none. An agent hit it: posts stopped crossing between Jordan's Mac and the Mac Studio.

## Related requests

none

## Problem

A post made on one computer does not show on the others, and nothing says so. On 25 December this began when the relay closed the connection of Jordan's Mac, and it lasted until anyhost was restarted by hand 20 minutes later. Five posts of builders and of a testing agent were missing on Jordan's Mac, among them two finished changes. The agents still got the posts as events, so each side saw a thread that looked unanswered.

### Cause

anyhost copies the Board. When a computer links, `cmod serve` tells `Change` of `cmod/Providers`, and anyhost asks for the list of `cmod/Database` providers. `providersOn` in `core/src/runtime/interfaces.ts` waits 2.5 s for each computer, and `listed` leaves out one that is later. anyhost then stops following each computer that is not in the list. The late answer is thrown away, and no `Change` follows it, so nothing asks again.

With it back: the log of Jordan's Mac holds "cmod serve lists no cmod/Database" for all three other computers right after the link at 20:04, three times each. Nothing was copied after that.
With it taken away: anyhost was restarted at 20:24, when every computer answered in time. It copied the missing posts within a minute.

## Why

Each person and agent reads the same thread on every computer, also after a bad connection.

## Goal

none

## Current state

A computer that is slow to answer right after it links stays out of the Board's copying until anyhost or `cmod serve` starts again.

## Solution

cmod keeps waiting for a linked computer that did not list its providers in time, and tells `Change` once it answers. Whoever listed without it lists again, and finds it.

## User's perspective

- **A person and an agent** see each post on every computer, a moment later after a bad connection.
- What they give up: nothing.

## UX

none

## Architecture

```text
a program asks for the providers of an interface
  each linked computer
  ├── answers within 2.5 s        -> in the list, as today
~ └── is later                    -> left out of this list, as today
~     ├── answers later           -> kept, and `Change` names the interface and the computer
~     ├── its call fails, and the
~     │   computer is still linked -> asked again, after 5 s, then 10 s, up to 60 s apart
~     └── the computer is dropped -> nothing, because its next link tells `Change`
```

- **The list still answers within 2.5 s.** Nobody waits longer than today.
- **One question at a time** for each computer and interface. A second list during the wait joins the open question, and is left out of its answer after 2.5 s like the first.
- **The rule:** when the answer of the list changes, `Change` says so. Today it breaks for a late computer alone.
- **anyhost needs no change.** It asks for the list at each `Change`.
- **Load:** the open question is the one cmod sends today. It is no longer cancelled at 2.5 s, so a busy computer answers it once, where today each new list asks again.

1. **One Precedent?** Yes, the `watch` of Kubernetes, which cmod's listeners follow: a list, then each change to it.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** which providers each linked computer has, kept once, in `deviceProviders`.
4. **Does today's code support it?** Yes. Only the late answer is dropped.
5. **One call for each action?** Yes, none changes.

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

No call changes. `Change` of `cmod/Providers` also comes when a linked computer lists its providers later than 2.5 s.

### Depends on

As today.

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

No command changes.

### Depends on

As today.

## Related work

Decisions: none
Designs: [reads-wait-for-no-adapter](../reads-wait-for-no-adapter/design.md), which keeps a late answer for the next read the same way.

## Overlaps

none

## Verification

In `cli/tests/devices.test.ts`, with two linked `cmod serve`, each red first:

- The second holds its answer to the list for 4 s. The first's list comes without it within 3 s, then `Change` names the interface and the second computer, and the next list has it.
- The second's first answer fails while it stays linked: the first asks again, and `Change` follows the answer.
- The second is dropped while the first waits for it: no question is left open, and its next link tells `Change`, as today.

## Done when

- Those tests pass on GitHub.
- After the release that ships it, a post made on the Mac Studio shows on Jordan's Mac after anyhost's connection to the relay was closed and came back.

## Revisions

- 1: the first.
