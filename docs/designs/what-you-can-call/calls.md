# What you can call in cmod

The whole list after [this design](design.md). You name what, never where. Every line starting with `-` goes, and the text beside it is what does its work.

## Sessions

What an agent can call, whole. A mod calls the same names on `sessions`.

```text
cmod sessions
  list      search      follow                   find sessions, and hear what changes in them
  read      messages    turns      contexts  subagents    what was said and done
            state                                what it is now: all that update sets, its process, and how it ended
            usage       mail                     what it cost, and the messages it got
            commands    hooks                    what a person can type in it, and how long each mod took
  start     send        stop       end           run one
  release                                        done with it: it ends once nobody has it open
  open                                           show one, here or in the app
  move      update      delete                   move it, rename it, delete it
  compact   reload      restart                  shorten it, load new mods, start it anew
  wait      current     call                     wait for one, which one am I, use a tool in one
```

```diff
- attach                           open --here
- read metadata, read surfaces     read state prints both
- update --resting                 settled, snoozed, and archived say it, and cmod reads it from them
- harnesses                        cmod device list names them for each device
- export, import, index, visit     no commands. The move, the backup, and the apps call them
- cmod task start                 cmod sessions start
- cmod task stop                  cmod sessions end
- anyhost's list, tell, new, open, move, fork, sleep, restart, delete
```

`stop` stops the running turn, and the session goes on. `end` ends the session once its running turn ends, or now between turns, whoever has it open. `release` says that
its work is done, and it stays while a pane shows it or it holds text the person has not sent, by #th_k7mb65gunmtl. So an agent that is done calls `release`, and never `end`. `cmod task stop` ends its session today, so `end` replaces it, and `stop` before it cuts a turn that still runs.

### A session whose device is off

`open --here` says that the device is off, and draws nothing in its place. Each app draws that session, as its section in [the design](design.md) says, from calls that are above:

- **`read messages`** answers from the backup, page by page to the first turn, with the same arguments as for a live session. Each answer says that it is live, or the time of the backup it is from.
- **`read mail`** answers too, also with the messages that wait for the device.
- **`send` and `move`** are taken as for any session.
- **`follow`** tells, for the sessions of every device, when a device goes off or comes back, when a waiting message entered its session, and when a session moved.

**What an app reads for it,** from `cmod/Sessions`, as every program does:

```diff
  a session's data
-   device: { id, name }
+   device: { id, name, isOnline }
  the answer of messages, mail, and turns
+   asOf: null when it is live, or the time of the backup it is from
  a message in `mail`
+   state: waiting until the conversation holds it, then entered. Dropped, with the reason, when its session was deleted or a mod refused it
  Change, for the one session a listener names
+   also when isOnline changes, when a waiting message entered, and when device changes
+ move(session, device)
```

A move is done with the `Change` whose `device` is the new one and whose `process` runs. Herdr's tab then turns live, also when somebody else moved the session.

### The list of sessions

What Herdr's mod and the web app draw, from `cmod/Sessions` and `cmod/Workspace`:

```diff
+ list, one row for each session
+   its title, last words, harness, and agent
+   its folder, repository, and folder inside it
+   its device, and whether that is on
+   what it does, since when, and whether something runs in its background
+   its last activity, and when he last looked at it
+   inbox, working, snoozed until, settled, archived, or deleted, and pinned since
+   its parent, how many of its subagents rest, and the section its rule puts it in
+ follow, the same rows as one stream
+   first the open sessions and the newest 25 settled ones, then only rows that changed
+   older ones when he scrolls
+ update, several marks and orders in one step, so his undo takes back the step
+ visit, which sessions a window shows now
- anyhost shell, list, organize, shown, config, and serve.sock
```

**What anyhost's session commands become:**

```diff
- anyhost fork <session>            cmod sessions start --from <session>
- anyhost sleep <session>           cmod sessions end <session>
- anyhost tell <session> <text>     cmod sessions send <session> <text>
- anyhost tell <session> --keys     cmod terminal press <session> <keys>
- anyhost resume <session>          cmod sessions open --here <session>
- anyhost show <session> <place>    cmod terminal show <session> <place>, with the same places
- anyhost new <machine> <folder>    cmod sessions start --device <name> --cwd <folder>
  --device, on start and list       stays
- --device, everywhere else         nothing. cmod finds the session
```

`start --device` and `move` name a device, because there it is what the person chooses. Without it, a session starts here. `list --device` shows one device's
sessions alone, and `list` shows every device's.

`update` sets what a session is, and nothing it does:

| What | Today | After |
| --- | --- | --- |
| title, model, effort, agent, color, a mod's metadata | cmod `update` | the same |
| `--repository-url`, and `--parent ''` to take a session from its starter | cmod `update` | the same |
| pinned | two pins. Jordan's is a record of anyhost. cmod's keeps the process of a session running. This Mac has 12 of each | one pin, his. A session he pinned is never put to sleep |
| settled, snoozed until a time, archived, tags | records of anyhost, with a tool for settle and one for snooze | `--settled`, `--snoozed <time>`, `--archived`, `--tag` |
| the stage it is in | `anyhost organize` | `--stage <name>`. Which stages exist is in `cmod workspace` |
| deleted | a record of anyhost, and `delete` of cmod | `delete`, and `open` brings it back from the backup, as today |
| visited | a record of anyhost | set by the apps when he opens a session. No command |

**How long a call takes,** on Jordan's Mac at the load it has:

| Call | Now | After |
| --- | --- | --- |
| a session of this device | 0.14 s | the same. It asks nobody |
| a session of another one | one round trip more | the same. cmod knows from the running list whom to ask, and asks only that one |
| the list of every project | 1.4 to 2.9 s, of which 2.3 s are this device alone | the same. #th_k6wue2k5qbtp and #th_xgqydsaojyaz make it faster. Another device's list is kept here, as today, and is never waited for. It will be on disk too, so a restart here with that device off still shows its sessions, by [one-record](../one-record/design.md) |
| a session of a device that is off | not measured, because all three are on | measured in the checks below |

## The Board

What an agent can call, whole:

```text
cmod board
  list      read        post       reply
  edit      react       label      move   delete
  tail                                           each change as it happens

cmod board tasks       list  create  claim  release  assign  block  unblock  complete  fail  cancel  reopen
cmod board channels    list  create  rename  archive  unarchive  delete
cmod board schedules   list  create  edit  pause  resume  delete
cmod board inbox       list  done  unread  snooze  unsnooze  save  unsave  follow  unfollow  level  pause  resume
cmod board accounts    list  create  delete
cmod board files       upload  download
```

50 calls, 3 of them for the accounts, for 55 today. Only what does the same as another call goes:

```diff
- tasks renew                      cmod serve renews a claim itself, as it does today
- inbox mark, mark all, catch-up   inbox done and unread, for one thread or all. Reading a post marks it read
- inbox settings                   inbox level, which prints each level when it gets none
- versions                         read --history
- labels                           a list carries the names a post needs
- poll, wait, onEvent              tail
- schedule, schedule cancel        schedules create, schedules delete
- upload, download                 files upload, files download
- inbox restore-follows            nothing. It undid one cleanup, and that is done
- --board <name>                   a test user, by #th_hanlkqile7al
```

A mod also has two listeners that no agent sees: one that decides its agent's calls, and one that sees its own post before it is written.

## Everything else

```text
cmod device      list                             your devices, this one marked
                                                  one that can't be reached says why, and since when
cmod workspace   list  close                      the spaces, tabs, and splits of all your devices
                 read  update                     what the list shows: rules, stages, project names, orders, days until settled
cmod terminal    screen  press  show              a session's terminal
cmod artifacts   preview  publish  read  list  delete   small live pages and charts beside a reply
cmod telemetry   sum  query                       what sessions cost and did
                 commit                           for a git hook
cmod roles                                        the roles and agents a session in a folder gets
cmod log                                          each mod's failures and warnings
cmod run <file>                                   a script that drives your sessions
cmod install  list  update  remove  enable  disable  try             use mods
     options  hotkeys  secrets  settings  data  rules                set them up
     new  link  unlink  watch  check  publish  setup  teardown       build them
cmod serve  program  download                     what cmod and its mods run themselves
```

```diff
- cmod ui                          nothing. Each app draws its own UI, by #th_tjel3u2ojqvt
```

anyhost keeps its own commands for adding a device and for the backup, because without anyhost there is no other device and no backup. Starting a session on another device and moving one are cmod's `start --device` and `move`.
