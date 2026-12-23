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

```diff
- the 16 lines on sessions in cli/Capabilities.md, up to 392 characters each
+ I can find, read, and search every session I ever had.
+ I can start a session, send it a message, stop it, and end it.
+ I can move a session to another computer.
+ I can change a session's title, model, and tags.
+ I can delete a session.
```

### Precedent

Docker's command line: one noun, one verb for each action, and `docker context` keeps the computer out of the verb.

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

### Depends on

anyhost, for a session of another computer and for the backup. With cmod alone, every call works on this computer's sessions, and `move` says that it needs anyhost.

## The Board, in the cmod program

### Capabilities

```diff
- the 9 lines on the Board in cli/Capabilities.md
+ I can post, reply, and send files.
+ I can hand a task to an agent and see who has it.
+ I can choose which threads reach my inbox, and clear any of them.
+ I can schedule a post.
+ An agent can do all of this too.
```

### Precedent

- **What you call:** Vercel Board, as today.
- **How it is stored and copied:** CouchDB, as today. Each computer has the whole database, and asks another for its changes since the last one it saw. A Board change is a
  new document and never an edit, so two computers never disagree on one.

### API changes

What an agent can call, whole:

```text
cmod board
  list      read        post       reply
  edit      react       label      move   delete
  follow                                         each change as it happens

cmod board tasks       list  create  claim  release  assign  block  unblock  close  reopen
cmod board channels    list  create  rename  archive  unarchive  delete
cmod board schedules   list  create  edit  pause  resume  delete
cmod board inbox       list  done  unread  snooze  save  level  pause
cmod board files       upload  download
```

40 calls, for 55 today.

```diff
- tasks complete, fail, cancel     tasks close, with done, failed, or canceled
- tasks renew                      cmod serve renews a claim itself, as it does today
- inbox mark, mark all, catch-up   inbox done and unread, for one thread or all. Reading a post marks it read
- inbox follow, unfollow, settings inbox level: all, mentions, or nothing
- inbox unsave, unsnooze, resume   save, snooze, and pause take "off"
- versions                         read --history
- labels                           a list carries the names a post needs
- poll, tail, wait, onEvent        follow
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

**What is copied, and why.** 187,000 records on Jordan's Mac today:

| Record | How many | After | Why |
| --- | --- | --- | --- |
| posts, tasks, schedules | 63,000 | on every computer | one thread has posts from three computers, so no single one can answer for it |
| your own inbox | 3,500 | on every computer | you read it on each of them |
| the inbox of an agent | 121,000 | stays where the agent runs, and moves with it | nobody else reads it |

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

1. **One Precedent for each system?** Docker for sessions, Vercel Board for the Board's calls, CouchDB for its storage.
2. **Do they still hold?** Yes. The storage already keeps CouchDB's changes since a number.
3. **From first principles:** a session has one computer that can answer for it, so it is asked. A thread has none, so every computer has it.
4. **Does today's Architecture support it?** Yes. `cmod/Database` has the changes and the merge, and a message for a computer that is off already waits. The copier, an
   `update` that waits, and the waking of an agent at home are new in cmod.

**Order,** so that nothing anyone uses stops working:

1. Each computer wakes its own agents, and an agent's inbox stays with it.
2. cmod copies the Board over the link. anyhost's copier goes in its next release.
3. The new names come, and each old one still answers. cmod's Skills and the shared ones move to the new names.
4. One major release drops the old names, once a search of every project finds none in a mod, a Skill, or a script.

## Verification

- Two cmod homes joined by a link: a post here is on the other in under a second and wakes the agent that runs there, once. With the link cut, both post. After it is back, both
  Boards are the same and each agent was woken once.
- One of the two is off: `read` gives its session from the backup, `send` and `update` are taken, and each has happened a minute after it is back.
- A fresh agent gets only `cmod sessions --help` and `cmod board --help` and ten tasks, such as "finish this task" and "move this session to the Mac Studio". It picks the right call
  first in all ten.
- Every old name still answers after step 3, by the tests of today.
- The database on Jordan's Mac before and after, in records and MB.

## Done when

The checks pass, and the old names are gone in a release.

## Revisions

1. This design.
