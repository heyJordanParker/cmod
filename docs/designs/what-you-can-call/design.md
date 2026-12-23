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

1. **You name what, never where.** A session, a post, a file. cmod looks on this computer, then asks the computer that has it, then reads the backup.
2. **One call for each thing people do, named after it.** `close` closes a task, `react` reacts. `update` and `edit` only change what something says or is called.
3. **A computer that is off changes no call.** A read answers from the backup. A change is taken at once and happens when that computer is back, as a letter does. Only
   `move` gets a session going before that.

## Sessions, in the cmod program

### Capabilities

None changes. The list, whole, is "Sessions" in `cli/Capabilities.md`: find, search, read, start, start from another's conversation, send, stop, end, restart, delete, move, change,
shorten, keep on screen, read why it ended, see who started it, read its cost, and for an agent wait, follow, use a tool or a screen, and script.

### Precedent

Tailscale's `tailscale ssh` and Git's remotes do not fit, because in both the caller names the computer. **Kubernetes' `kubectl`** does: `kubectl logs web-1` names the thing alone, and the cluster finds
the machine that runs it. One noun, one verb for each action.

| kubectl | cmod |
| --- | --- |
| a pod runs on one node, and no call names the node | a session is on one computer, and no call names it |
| `get`, `logs`, `delete`, `wait` | `list`, `read`, `delete`, `wait` |
| a change is taken at once, and the node brings itself to it when it is back | the same for a computer that is off |

### API changes

What an agent can call, whole. A mod calls the same names on `sessions`.

```text
cmod sessions
  list      search      read       follow        find sessions, and what was said in them
  start     send        stop       end           run one
  open                                           show one, here or in the app
  move      update      delete                   move it, rename it, delete it
  compact   reload      restart                  shorten it, load new mods, start it anew
  wait      current     call                     wait for one, which one am I, use a tool in one
```

```diff
- release                          end. A message or an open starts the session again
- attach                           open --here
- harnesses                        cmod computers list names them for each computer
- export, import, index, visit     no commands. The move, the backup, and the apps call them
- cmod task start, cmod task stop  cmod sessions start, cmod sessions stop
- anyhost's list, tell, new, open, move, fork, sleep, restart, delete
```

`fork` is `start --from <session>`. Sleep is `end`.

`update` sets what a session is, and nothing it does: title, model, effort, agent, color, tags, pinned, archived, and a mod's own metadata. All of them stay.

**A session whose computer is off:** a change is stored here at once, and each read lays it over what the backup says, as `kubectl get` shows the wanted state. So an agent reads its own change
back. The row says "waits for Mac Studio" until that computer is back and has it.

**How long a call takes,** on Jordan's Mac at the load it has:

| Call | Now | After |
| --- | --- | --- |
| a session of this computer | 0.14 s | the same. It asks nobody |
| a session of another one | one round trip more | the same. cmod knows from the running list whom to ask, and asks only that one |
| the list of every project | 1.4 to 2.9 s, of which 2.3 s are this computer alone | under 0.5 s, by #th_xgqydsaojyaz. Another computer's list is kept here in memory, as today, and is never waited for |
| a session of a computer that is off | not measured, because all three are on | measured in the checks below |

### Depends on

anyhost, for a session of another computer and for the backup. With cmod alone, every call works on this computer's sessions, and `move` says that it needs anyhost.

## The Board, in the cmod program

### Capabilities

None changes here. The list, whole, is "The Board" in `cli/Capabilities.md`. The accounts of #th_hanlkqile7al add theirs.

### Precedent

- **What you call:** Vercel Board, as today, and every name it has stays: `tasks complete`, `fail`, `cancel`, `inbox follow`, and `inbox unfollow` too. Agents know them.
- **How it is stored and copied:** CouchDB, as today. Each computer has the whole database, and asks another for its changes since the last one it saw. A Board change is a
  new document and never an edit, so two computers never disagree on one.

### API changes

What an agent can call, whole:

```text
cmod board
  list      read        post       reply
  edit      react       label      move   delete
  follow                                         each change as it happens

cmod board tasks       list  create  claim  release  assign  block  unblock  complete  fail  cancel  reopen
cmod board channels    list  create  rename  archive  unarchive  delete
cmod board schedules   list  create  edit  pause  resume  delete
cmod board inbox       list  done  unread  snooze  save  follow  unfollow  level  pause
cmod board accounts    list  create  delete
cmod board files       upload  download
```

47 calls, 3 of them for the accounts, for 55 today. Only what does the same as another call goes:

```diff
- tasks renew                      cmod serve renews a claim itself, as it does today
- inbox mark, mark all, catch-up   inbox done and unread, for one thread or all. Reading a post marks it read
- inbox settings                   inbox level, which prints each level when it gets none
- inbox unsave, unsnooze, resume   save, snooze, and pause take "off"
- versions                         read --history
- labels                           a list carries the names a post needs
- poll, tail, wait, onEvent        follow
- --board <name>                   a test user, by #th_hanlkqile7al
```

A mod also has two listeners that no agent sees: one that decides its agent's calls, and one that sees its own post before it is written.

**How a post travels,** the whole of it:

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
| his own inbox | 3,500 | on every computer | he reads it on each of them |
| what he set himself: pins, archives, tags, the order of his sidebar, settings, drafts | 1,460 | on every computer | they are his and no computer's, and he uses each app on all three |
| the Workspace | 61 | on every computer | one layout for all of them |
| the inbox of an agent | 121,000 | stays where the agent runs, and moves with it | nobody else reads it |
| a session's own record | 2,659 | stays with the session | its computer answers for it |

cmod's copier carries the first four, all as documents of one database. anyhost's copier goes only when that runs, in the order below.

### Depends on

anyhost, for the link. With cmod alone, the Board is this computer's.

## Everything else you can call, unchanged

```text
cmod computers   list                             add and remove are anyhost's: anyhost computers add, remove
cmod workspace   list  close                      the spaces, tabs, and splits of all your computers
cmod terminal    screen  press  show              a session's terminal
cmod ui          list  draw  press  open  close   what mods show in a session
cmod telemetry   sum  query                       what sessions cost and did
cmod install, list, update, remove, and the other commands for mods
```

anyhost keeps two commands of its own, `anyhost computers` and `anyhost backup`, because without anyhost there is no other computer and no backup.

## Overlaps

- anyhost's `cmod/Sessions`, `cmod/Board`, `cmod/Move`, `cmod/Archive`, and `cmod/Repository` go. It gives cmod a link to each computer, and a way to read and write the
  backup.
- `docs/designs/thread-level/design.md` brings `inbox level` for a thread, with `nothing`, in 33.16.0. This design only takes away the older names beside it.
- `docs/designs/board-files/design.md` makes the two sizes of a picture. The sizes and the month stay.
- #th_yzljcxl2pn22 and #th_zh3qtvxugmeo fix how a message enters a session. They stay, because each computer still gives its agents their messages.

## UX changes

None in an app. In a terminal, the names above.

## Architecture

1. **One Precedent for each system?** kubectl for sessions, Vercel Board for the Board's calls, CouchDB for its storage.
2. **Do they still hold?** Yes. The storage already keeps CouchDB's changes since a number.
3. **From first principles:** a session has one computer that can answer for it, so it is asked. A thread has none, so every computer has it.
4. **Does today's Architecture support it?** Yes. `cmod/Database` has the changes and the merge, and a message for a computer that is off already waits. The copier, an
   `update` that waits, and the waking of an agent at home are new in cmod.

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
- With one computer off: `update --title`, then `list` and `read` show the new title at once, and the time of each is posted.
- Every old name still answers after step 3, by the tests of today.
- The database on Jordan's Mac before and after, in records and MB.

## Done when

The checks pass, and the old names are gone in a release.

## Revisions

1. This design.
2. `threads` went, and an update of a session whose computer is off waits.
3. Every name of Vercel Board stays. kubectl is the Precedent for sessions. What is copied names every kind of record, and a change reads back at once.
