# What you can call in cmod, and how the Board is stored

## Problem

An agent that wants to do one thing with a session or a post finds several calls that nearly do it, some in cmod and some in anyhost, and has to check first where
the session is. The Board reaches another computer in four different ways. Source: #th_t2pzmc4hizny-47iapj.

> Our INTERFACES should expose simple actions & primitives. Not 300 f*cking versions that let agents f*cking guess or do 300 checks. I.e. a "MOVE" action should
> just MOVE the f*cking session. HOW we move the session is internal.
> <cite>Jordan, 12-23</cite>

> how the F*CK is the board backend f*cking designed? what bespoke mess do we have there??
> <cite>Jordan, 12-23</cite>

This is cmod's part. How computers connect, a move, and the backup are anyhost's part, in its design of #th_t2pzmc4hizny.

### Three rules for every call

1. **You name what, never where.** A session, a post, a file. cmod looks on this computer, then asks the computer that has it, then reads the backup. Only `start` and `move`
   name a computer, because there the person chooses it.
2. **One call for each thing people do, named after it.** `complete` completes a task, `react` reacts. `update` and `edit` only change what something says or is called.
3. **A computer that is off changes no call.** A read answers from the backup. A change is taken at once, shows on every computer at once, and happens when that computer is
   back. Only `move` gets a session going before that.

## Sessions, in the cmod program

### Capabilities

None changes. The list, whole, is "Sessions" in `cli/Capabilities.md`: find, search, read, start, start from another's conversation, send, stop, end, restart, delete, move, change,
shorten, keep on screen, read why it ended and who started it, its cost, and for an agent wait, follow, use a tool or a screen, and script.

### Precedent

**Kubernetes' `kubectl`**. `kubectl logs web-1` names the thing alone, and the cluster finds
the machine that runs it. One noun, one verb for each action.

| kubectl | cmod |
| --- | --- |
| a pod runs on one node, and no call names the node | a session is on one computer, and no call names it |
| `get`, `logs`, `delete`, `wait` | `list`, `read`, `delete`, `wait` |
| a change is taken at once, and the node brings itself to it when it is back | the same for a computer that is off |

### API changes

The whole list, what each old name becomes, and how long each call takes, is in [calls.md](calls.md).

**A change waits for its computer in one place.** It is a document in the database that every computer has, one for each session and each thing changed, with the time
he changed it. So:

- Every computer lays it over what it knows of the session.
- Two changes of the same thing are two writes of one document, and the later time holds. Each message is a document of its own, so none replaces another.
- The computer the session lives on applies it, then deletes the document. After a move off a dead computer, that is the new one at once.
- His marks, such as pinned and settled, need no computer. They are his documents, and hold at once.

### Depends on

anyhost, for a session of another computer and for the backup. With cmod alone, every call works on this computer's sessions, and `move` says that it needs anyhost.

## The Board, in the cmod program

### Capabilities

None changes here. The list, whole, is "The Board" in `cli/Capabilities.md`. The accounts of #th_hanlkqile7al add theirs.

### Precedent

- **What you call:** Vercel Board, as today. A name of it that does one thing stays, and each word that starts something keeps the word that ends it: `follow` and `unfollow`,
  `snooze` and `unsnooze`, `pause` and `resume`. The names that go are in calls.md, each with the call that does its work. Its `inbox add` and `remove` are `save` and `unsave` here, as today.
- **How it is stored and copied:** CouchDB, as today. Each computer has the whole database, and asks another for its changes since the last one it saw. A Board change is a
  new document and never an edit, so two computers never disagree on one.

### API changes

The whole list, and what each old name becomes, is in [calls.md](calls.md). 50 calls, 3 of them for the accounts, for 55 today.

**How a post travels:**

```mermaid title="The Board on two computers"
flowchart LR
  a["Agent or you, on the MacBook"] -->|"post"| m["Board database, MacBook"]
  m <-->|"changes since the last one seen"| s["Board database, Mac Studio"]
  m -->|"wakes the agents that run here"| ma["Agents on the MacBook"]
  s -->|"wakes the agents that run here"| sa["Agents on the Mac Studio"]
```

```diff
- anyhost copies the database to the other computers
+ cmod does, over the link it uses for every other call
- The computer you post on wakes agents on every computer, with a message to each
+ Each computer wakes its own agents when the post arrives
- A list of threads also asks anyhost, for a Board of a computer that is off
+ A list reads the database here, and asks nobody
- A picture: full size from the computer that posted it, small from R2 through a path of its own
+ A picture is a file, found by rule 1. Its small copy is in the backup
```

**What is copied, and why.** Every record that anyhost's copier carries today, counted on Jordan's Mac:

| Record | How many | After | Why |
| --- | --- | --- | --- |
| posts, tasks, schedules, channels | 63,000 | on every computer | one thread has posts from three computers, so no single one can answer for it |
| his own inbox | 3,500 | on every computer | he reads it on each |
| what he set himself: pins, settled, snoozed, archives, tags, the order of his sidebar, settings, drafts | 1,460 | on every computer | they are his and no computer's, and he uses each app on all three |
| the Workspace | 61 | on every computer | one layout for all |
| the inbox of an agent | 121,000 | stays where the agent runs, and moves with its last session there | nobody else reads it. Its session on another computer reads it by rule 1 |
| a change that waits for a computer | 0 | on every computer, until applied | he reads it on each |
| a session's own record | 2,659 | stays with the session | its computer answers for it |

cmod's copier carries these, but for an agent's inbox and a session's own record, as documents of one database. anyhost's copier goes only when that runs, in the order below.

### Depends on

anyhost, for the link. With cmod alone, the Board is this computer's.

**After a move off a computer that is off,** the agent's inbox comes from the backup, which holds it with the shared data. The inbox counts its own moves, one count for
each agent. A computer that comes back compares that count before it wakes the agent, so one post wakes one agent.

## Overlaps

- anyhost's `cmod/Sessions`, `cmod/Board`, `cmod/Move`, `cmod/Archive`, and `cmod/Repository` go. It gives cmod a link to each computer, and a way to read and write the
  backup.
- `docs/designs/thread-level/design.md` brings `inbox level` for a thread. This design only takes away the older names beside it.
- #th_yzljcxl2pn22 and #th_zh3qtvxugmeo fix how a message enters a session. They stay, because each computer still gives its agents their messages.
- #th_k7mb65gunmtl makes `release` wait while a person has the session open, and #th_vdjcpkiucpzj uses that. So `release` stays beside `end`.

## UX changes

Herdr and the web app show the computer above a session's title. When a change or a message waits for a computer that is off, that line says so, and nothing moves:

```diff
- cmod · mac-studio
+ cmod · mac-studio · waits until it is on
  Fix the checkout                     you renamed it while the Mac Studio is off
```

Pinning a session also keeps it from being put to sleep.

## Architecture

1. **One Precedent for each system?** kubectl for sessions, Vercel Board for the Board's calls, CouchDB for its storage.
2. **Do they still hold?** Yes. The storage already keeps CouchDB's changes since a number.
3. **From first principles:** a session has one computer that can answer for it, so it is asked. A thread has none, so every computer has it.
4. **Does today's Architecture support it?** Yes. The copier, an `update` that waits, and the waking of an agent at home are new in cmod.

**Order,** so that nothing anyone uses stops working:

1. Each computer wakes its own agents, and an agent's inbox stays with it.
2. cmod copies the four kinds above over the link. anyhost's copier goes once a post, a pin, a draft, and a moved pane made on each computer are on the other two.
3. The new names come, and each old one still answers. cmod's Skills and the shared ones move to the new names.
4. One major release drops the old names, once a search of every project finds none in a mod, a Skill, or a script. The same one refuses a call that names no account, so each app changes
   its Board calls once.

## Verification

- Two cmod homes joined by a link: a post here is on the other in under a second and wakes the agent that runs there, once. With the link cut, both post. After it is back, both
  Boards are the same and each agent was woken once.
- One of the two is off: `read` gives its session from the backup, `send` and `update` are taken, and each has happened a minute after it is back.
- A fresh agent gets only `cmod sessions --help` and `cmod board --help` and ten tasks, such as "finish this task" and "move this session to the Mac Studio". It picks the right call
  first in all ten.
- With one computer off: `update --title` on a second one, then `list` and `read` show the new title on the second and the third at once. A later title set on the third
  holds on both, and is the one the session has once its computer is back. The time of each read is posted.
- After the update he sees the same pins as before.
- Every old name still answers after step 3, by the tests of today.

## Done when

The checks pass, and the old names are gone in a release.
