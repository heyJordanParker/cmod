# What you can call in cmod, and how the Board is stored

## Problem

An agent that wants to do one thing with a session or a post finds several calls that nearly do it, and has to check where the session is. The Board reaches another device in four ways. Source: #th_t2pzmc4hizny-47iapj.

> Our INTERFACES should expose simple actions & primitives. Not 300 f*cking versions that let agents f*cking guess or do 300 checks. I.e. a "MOVE" action should
> just MOVE the f*cking session. HOW we move the session is internal.
> <cite>Jordan, 12-23</cite>

> how the F*CK is the board backend f*cking designed? what bespoke mess do we have there??
> <cite>Jordan, 12-23</cite>

This is cmod's part. How devices connect, a move, and the backup are anyhost's part, in its design of #th_t2pzmc4hizny.

### Three rules for every call

1. **You name what, never where.** A session, a post, a file. cmod looks on this device, then asks the device that has it, then reads the backup. Only `start` and `move`
   name a device, because there the person chooses it.
2. **One call for each thing people do, named after it.** `complete` completes a task, `react` reacts. `update` and `edit` only change what something says or is called.
3. **A device that is off changes no call.** A read answers from the backup. A change is taken at once, shows on the device it was made on, and happens when that device is
   back. Only `move` gets a session going before that.

## Sessions, in the cmod program

### Capabilities

None changes. The list, whole, is "Sessions" in `cli/Capabilities.md`.

### Precedent

**Docker**, by [Decision 0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md) and [the harnesses' Precedent](../../../cli/src/harness/Precedent.md), which holds each command beside its `docker` one. One noun, one verb for each action.

Deviation: `docker` talks to the one host it is pointed at, and cmod finds the device that has the session <- "HOW we move the session is internal", Jordan, 12-23.

### API changes

The whole list, what each old name becomes, and each call's time: [calls.md](calls.md).

**A change waits for its device in one place, `mail`,** as [one-record](../one-record/design.md) says, which builds it. So:

- The device it was made on lays it over what it knows of the session.
- Of two changes of the same thing, the later time holds. Each message is a document of its own, so none replaces another.
- The device the session lives on applies it. After a move off a dead device, that is the new one at once.
- His marks, such as pinned and settled, need no device. They are his documents on every device, and hold at once.

### Depends on

anyhost, for a session of another device and for the backup. With cmod alone, every call works on this device's sessions, and `move` says that it needs anyhost.

## The Board, in the cmod program

### Capabilities

None changes here. The list, whole, is "The Board" in `cli/Capabilities.md`. The accounts of #th_hanlkqile7al add theirs.

### Precedent

- **What you call:** Vercel Board, as today. A name of it that does one thing stays, and each word that starts something keeps the word that ends it: `follow` and `unfollow`,
  `snooze` and `unsnooze`, `pause` and `resume`. The names that go are in calls.md. Its `inbox add` and `remove` are `save` and `unsave` here, as today.
- **How it is stored and copied:** CouchDB, as today. Each device has the whole database, and asks another for its changes since the last one it saw. A Board change is a
  new document and never an edit, so two devices never disagree on one.

### API changes

The whole list is in [calls.md](calls.md). 50 calls, 3 of them for the accounts, for 55 today.

**How a post travels:**

```mermaid title="The Board on two devices"
flowchart LR
  a["Agent or you, on the MacBook"] -->|"post"| m["Board database, MacBook"]
  m <-->|"changes since the last one seen"| s["Board database, Mac Studio"]
  m -->|"wakes the agents that run here"| ma["Agents on the MacBook"]
  s -->|"wakes the agents that run here"| sa["Agents on the Mac Studio"]
```

```diff
  anyhost copies the changes to the other devices, as today
- The device you post on wakes agents on every device, with a message to each
+ Each device wakes its own agents when the post arrives
- A list of threads also asks anyhost, for a Board of a device that is off
+ A list reads the database here, and asks nobody
- A picture: full size from the device that posted it, small from R2 through a path of its own
+ A picture is a file, found by rule 1. Its small copy is in the backup
```

**What is copied, and why.** Every record that anyhost's copier carries today, counted on Jordan's Mac:

| Record | How many | After | Why |
| --- | --- | --- | --- |
| posts, tasks, schedules, channels | 63,000 | on every device | one thread has posts from three devices, so no single one can answer for it |
| his own inbox | 3,500 | on every device | he reads it on each |
| what he set himself: pins, settled, snoozed, archives, tags, stages, sidebar order, settings, drafts | 1,460 | on every device | they are his and no device's, and he uses each app on all three |
| the Workspace | 61 | on every device | one layout for all |
| the inbox of an agent | 121,000 | on the device of its main session, and moves with that session | only its own sessions read it. A branch on another device reads it by rule 1 |
| a message or a change that waits for another device | 0 | on its sender's and its receiver's device | it has to get there, and no third device needs it |
| where each session is | 2,659 | on every device | each has to know whom to ask, also when that device is off |
| a session's own record | 2,659 | stays with the session | its device answers for it |
| an agent's record, new in [one-record](../one-record/design.md) | 5,557 | on every device | each has to know which agent an id names, and where its main session is |

anyhost's copier carries these, but for an agent's inbox and a session's own record. It asks each Store for the changes meant for this device, and names no database.

### Depends on

anyhost, for the link and the copying. With cmod alone, the Board is this device's.

**An agent is where its main session is,** by that session's `places` document. Only that device wakes it, and its inbox is there. From a device that is off, the inbox comes from the backup. When that device is back, it reads the document before it wakes the agent, so one post wakes one agent.

## The list of sessions, in the cmod program

### Capabilities

```diff
+ - A person can pin, settle, snooze, archive, tag, and stage a session on all their devices.
+ - A person can choose which sessions their list shows, and in which order.
```

Both work today, in anyhost. The rest of the list is cmod's already.

### Precedent

VS Code's workbench, as `cmod workspace` has it today: one saved state of what a person arranged, and every window draws from it.

### API changes

The calls are in [calls.md](calls.md#the-list-of-sessions). What the list does by itself stays as it is today:

- A session settles after the days he set, and a finished subagent leaves the list.
- A message, or a session that waits for him, ends a snooze and a settled mark.
- A session that a window shows is read, and is not put to sleep.

**His drafts, the sections of his sidebar, and what he picks most** are kept in `mod:<name>` databases of the Store, one for each app, on every device. They replace `anyhost/KeyValue`.

### Depends on

anyhost, for the copying.

## Herdr's mod, cmod-herdr-ui

### Capabilities

None changes. A person can read and message a session whose device is off, by cmod's list.

### Precedent

Herdr's own tabs, as today.

### API changes

None in cmod-herdr-ui. The screen for a session whose device is off is drawn by the design of #th_akumgsnut2pa alone: dimmed, with the session's history, the reason, and a button that moves it here, as Jordan asked in #th_xdyghop4zsx3-d6g. These calls give it what it shows:

```text
read messages     its history to the first turn, and the time of the backup it is from
device list       why the device can't be reached, and since when
send              a message he types there, which waits until the device is on
sessions move     moves it here, once he confirmed in the move window
```

- **The button opens the move window he approved,** with this device chosen, and he confirms there, as he asked for every move in #th_d6ejx74gt74p-35l2pj. No other confirmation is added.
- **A move he confirmed waits while the other device may still answer.** That is while it is on and its cmod stalls, and in its first 2 minutes of silence, by anyhost's table. The call answers with what it waits for and until when, and the window shows that where it shows a turn it waits for. When the device answers, it hands the session over. After 2 minutes of silence the session comes from the backup. He can cancel until then.
- **The device comes back,** or the session moved: its record says so, and the tab becomes the live session.

### Depends on

cmod, for the calls.

## The web app, cmod-web-ui

### Capabilities

None changes.

### Precedent

Its own session page, as today.

### API changes

None. While a session's device is off, its page keeps its message box, with the same line over it. He moves it with the page's move window, as today.

- **A message he sends** stands in the chat with a clock until the device is back.
- **He reads back to the first turn,** as in a live session.
- **What acts on a running process is not shown:** Stop, the choices of a waiting question, and the role menu.
- **The device comes back:** the page turns live by itself, and his text stays in the box.

### Depends on

cmod, for the calls.

## Overlaps

- anyhost's `cmod/Sessions`, `cmod/Board`, `cmod/Archive`, `cmod/Repository`, `anyhost/Machines`, and `anyhost/KeyValue` go. It gives cmod a link to each device, the copying, the move, and a way to read the backup.
- [one-record](../one-record/design.md) fixes how a message enters a session.
- #th_k7mb65gunmtl makes `release` wait while a person has the session open, and #th_vdjcpkiucpzj uses that. So `release` stays beside `end`.

## UX changes

The line above a session's title names its device. When a change or a message waits for a device that is off, its right end says so:

```diff
- cmod · mac-studio
+ cmod · mac-studio                  ◷ Waits, offline
  Fix the checkout                     you renamed it while the Mac Studio is off
```

A pinned session is never put to sleep. What a tab or a page shows for a session whose device is off is in the sections of Herdr's mod and the web app above.

## Architecture

1. **One Precedent for each system?** Yes, the three above.
2. **Do they still hold?** Yes.
3. **From first principles:** a session has one device that can answer for it, so it is asked. A thread has none, so every device has it.
4. **Does today's Architecture support it?** Yes. An `update` that waits, the waking of an agent at home, and the list with his marks are new in cmod.

**Order,** so that nothing anyone uses stops working:

1. Each device wakes the agents whose main session it has, and holds their inboxes.
2. The list, his marks, and `anyhost/KeyValue` move into cmod's Store. Herdr's mod and the web app draw from it once it has every call they need and is as fast as anyhost's.
3. The new names come, and each old one still answers. cmod's Skills and the shared ones move to the new names.
4. One major release drops the old names, once a search of every project finds none in a mod, a Skill, or a script. The same one refuses a call that names no account, so each app changes
   its Board calls once.

## Verification

- Two cmod homes joined by a link: a post here is on the other in under a second and wakes the agent that runs there, once. With the link cut, both post. After it is back, both
  Boards are the same and each agent was woken once.
- One of the two is off: `read` gives its session from the backup, `send` and `update` are taken, and each has happened a minute after it is back.
- A fresh agent gets only `cmod sessions --help` and `cmod board --help` and ten tasks, such as "finish this task" and "move this session to the Mac Studio". It picks the right call
  first in all ten.
- With one device off: `update --title` on a second one, then `list` and `read` show it there at once. A later title set on the third is the one the session has once its device is back. He sees the same pins as before.
- In Herdr and in the web app, with a device off: its session shows its messages, the line, and the box, with no error. A message sent there waits once, and is in the live session once the device is back. With text in the box, the tab turns live only after Enter.
- Every old name still answers after step 3, by the tests of today.

## Done when

The checks pass, and the old names are gone in a release.
