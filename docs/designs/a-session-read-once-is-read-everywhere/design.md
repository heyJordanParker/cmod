# A session you read once is read in every app

## Request

> "Read marks: these move to cmod, so the Herdr pane and the browser app show the same unread sessions." sure, that sounds sensible
> <cite>Jordan, 11-18</cite>

- "these move to cmod": the session's record in cmod holds the one mark, and anyhost keeps none.
- "the Herdr pane and the browser app show the same unread sessions": both read `visitedAt` of the session.

## Related requests

> me seeing it doesn't have anything to do with that; just put it on a hourly timer & don't auto-settle if I have the agent open (5 minutes after minimum, no matter if hte hour expired)
> <cite>Jordan, 12-01, on when a finished subagent settles</cite>

What shows and what is read are two facts. A session's data gives both.

> some of those states are clealy anyhsot states, are you planning on hardcoding them?
> <cite>Jordan, 11-18, on a call that set read, settled, archived, snoozed, and pinned</cite>

Only the read mark moves. The other four stay with anyhost.

> we also don't want to duplicate data in 300 places
> <cite>Jordan, 12-22</cite>

The mark is a field of the record each session already has. No second record is made.

> even though *I* started them and *I* didn't settle them and that auto-settle is off
> <cite>Jordan, 12-14, on sessions that settled by themselves</cite>

No rule of what settles changes.

## Problem

Jordan reads a session in Herdr, and the web app still shows it as unread. 98 of the 910 sessions that both lists hold are read in one and unread in the other.

### Cause

1. Herdr writes the mark into anyhost's marks. The web app writes it into `visited.json` of the computer that holds the session. Neither reads the other.
2. anyhost has kept the mark since 11-11. `cmod serve` got one of its own on 11-19, a day after Jordan agreed that the marks move to cmod. No work was filed for the move.

**Root cause:** cmod got a read mark beside the one anyhost had, and nobody decided which of the two holds it.

## Why

What he read once no longer asks for him, so a bold name always means something new.

## Goal

none

## Current state

Herdr marks a session read when it shows, and the web app when he looks at its reply. Each app shows only its own marks. Only Herdr's also hold for a computer that is off.

## Solution

cmod's record of a session holds when he last read it, and every app reads and writes that one mark.

## User's perspective

- **Jordan** reads a session in Herdr, the web app, or on his phone, and it is read in all of them.
- **A session of a computer that is off** can still be marked read or unread.
- **Nothing he read turns unread.** His marks from both places go into the one record, the newer one wins.

## UX

1. A session finished while Jordan was away, and its name is bold in both apps. He opens it in Herdr, and it is no longer bold in either.
2. He marks it unread. It is bold in both, also while it still shows, until it ends another turn there, or he leaves it and comes back.

He agreed to the one change, that both apps show the same. No control and no `UX.md` changes.

## Architecture

```mermaid title="Who writes and who reads the mark"
flowchart TB
  herdr["Herdr: knows what shows, and whether its window is in front"]
  web["Web app: knows which session its visible page shows"]
  serve["cmod serve: works out what a look marks read"]
  record["The session's record in the sessions database: visited"]
  anyhost["anyhost: copies the database to every computer, and settles by when a session last showed"]
  herdr -->|cmod/UI.show, isVisible| serve
  web -->|cmod/UI.show, isVisible| serve
  serve -->|the only writer| record
  record --> anyhost
```

```diff title="Where the mark stands"
- visited.json in the cmod store            one for each computer
- anyhost's marks                           the same fact, a second time
+ the session's record: visited { at, markedAt }
```

**The rule:** the program that keeps a session's record keeps every fact of the session that all apps show.

- **What a look is.** `cmod/UI.show` with `isVisible: true`, made as the person by `view`. The parts a call names and `isHost` say what an app draws, and mark nothing. A call that leaves `isVisible` out says nothing about the look, also when the same client sent one before. `isVisible: false` ends it, and so does the lease that already ends a client's parts.
- **What a look marks.** The session turns read when a look begins with no other look on it, and when it ends a turn during one. Between those two moments a look writes nothing, so a session he marks unread stays unread.
- **`shownAt`.** The time of the last look in any app, in memory where the session is held. After a restart of `cmod serve`, an app that still shows the session says so again within its lease.
- **Which computer writes.** The one that holds the session, as today. When it is not linked, `cmod serve` on the computer he sits at writes the record there.
- **Two writes at once.** A computer that comes back writes its session's record before it has the mark made meanwhile. Of the two versions, the computer that holds the session keeps its own, puts the mark with the newest `markedAt` on it, and drops the other, as the Workspace does.
- **His marks move over.** At its first start `cmod serve` puts each mark of `visited.json` into the record of its session, and deletes the file. anyhost then calls `visit` for each mark of its own that is newer than the session's `visitedAt`, once, and passes on each later one.
- **Load:** one message for each session on screen every 5 seconds, as anyhost sends today, and one write when a mark changes.

1. **One Precedent?** Yes. T3 Code's server keeps `lastVisitedAt` on the thread itself, and each app sends a visit. One deviation: an app says what shows, and cmod works out the visit, because a shown session also stays awake and doesn't settle.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** two facts, each stored once: when he last read a session, and when it last showed. Unread is worked out.
4. **Does today's code support it?** Yes. Each session's record is already copied to every computer, and this adds the rule for two versions of it.
5. **One call for each action?** Yes. `visit` marks, and `show` says what is on screen.

### Decision

none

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
+ - A person can see which sessions they have not read since their last turn, whichever app they read them in. (not built)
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

VS Code's shared process, as today.

### API

```diff
  cmod sessions visit [<session>] [--at <time>]
~   also for a session of a computer that is not linked
  cmod sessions list [--json]
+   each session has shownAt beside visitedAt
  cmod ui show <session> <client> [<part>]... [--host] [--visible]
~   marks nothing read, because a command is no look of the person
```

### Depends on

As today: anyhost's copy of each shared database, for the marks of another computer.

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
  type SessionData
    visitedAt?: string
+   shownAt?: string                 when the session was last on the person's screen
  cmod/Sessions
    visit(session, at?, { as })
  cmod/UI
-   show(session, client, parts, { isHost? })
+   show(session, client, parts, { isHost?, isVisible?, as? })
```

`isVisible` works today and is missing in the types. A look without `as` keeps the session awake and marks nothing.

### Depends on

As today.

## Related work

Decisions: [0011](../../architecture/decisions/0011-cmod-knows-no-mod-built-on-it.md), cmod knows no mod built on it. So anyhost hands its marks over with `visit`, and cmod never reads anyhost's.
Designs: [accounts](../accounts/design.md) gives a call its account and the act `view`. Herdr's design "A tab changes only when you change it" builds on this one.
Other projects:

- **anyhost** hands its newer marks over once, and reads the mark from the session's record from then on. Until Herdr calls cmod itself, it passes each mark that `anyhost shown` and `anyhost visit` make on to `cmod/Sessions.visit`, and keeps none. It settles by `shownAt` once Herdr and the web app send it. Then it deletes both paths, its own mark, and its `visit`.
- **Herdr** sends `isVisible` for each session on screen while its window is in front, and calls `cmod/Sessions.visit` for "Mark read" and "Mark unread".
- **The web app** sends `isVisible` for the session on its screen while its page is visible, in place of the `visit` it makes at a look. `visit` stays there for "Mark read" and "Mark unread".

The releases go out as cmod, anyhost, Herdr with the web app, and then anyhost's delete, so no mark he makes between them is lost.

**What it becomes in infinity,** the one app Jordan is deciding on: the mark on the session, what a look is, and `shownAt` carry over. The rule for two versions of a record goes, because one server holds each session there, and a call it can't take waits on the caller's computer. infinity's design has the mark and no `shownAt` yet, so it is asked for that one.

## Overlaps

- The read mark: cmod and anyhost. cmod owns it.
- When a session last showed: anyhost worked it out from terminal labels. cmod owns it, told by each app.
- Settled, archived, snoozed, and pinned: anyhost owns them, as today.

## Verification

In `cli/tests`, each red first:

- A session shown with `isVisible` as the person's look gets a `visitedAt`. The same call with parts and `isHost` alone gives none, also beside a look of the same client.
- Its `shownAt` moves with each look, also after he marked it unread.
- A session marked unread during a look stays unread at the next `show`, and turns read when its turn ends.
- With two databases that copy each other and the holding computer cut off, a mark made on the other one and a new state written on the holding one both stand after the two meet.
- `visited.json` with two marks: both sessions carry them after a start, and the file is gone.

With cmod and anyhost released and Herdr not, on Jordan's Mac: a test session that today's Herdr shows is read in `cmod sessions list --json`.

## Done when

- A test session of the Mac Studio, shown in Herdr on the MacBook, is read in `cmod sessions list --json`. One read in the web app is read in `anyhost list --json`.
- No session that both lists hold is read in one and unread in the other. Today 98 are.

## Revisions

2. anyhost passes on the marks made in Herdr until Herdr's own release, with the order of the releases and a check. The web app says what shows too. What carries over to infinity is stated. Refused in revision 1: a session open in the web app never counted as shown, a mark made between two releases was lost, and infinity was not named.
1. The first version.
