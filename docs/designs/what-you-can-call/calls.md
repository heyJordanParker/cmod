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
- harnesses                        cmod computers list names them for each computer
- export, import, index, visit     no commands. The move, the backup, and the apps call them
- cmod task start, cmod task stop  cmod sessions start, cmod sessions stop
- anyhost's list, tell, new, open, move, fork, sleep, restart, delete
```

`stop` stops the running turn, and the session goes on. `end` ends the session once its running turn ends, or now between turns, whoever has it open. `release` says that
its work is done, and it stays while a pane shows it or it holds text the person has not sent, by #th_k7mb65gunmtl. So an agent that is done calls `release`, and never `end`.

### A tab whose computer is off

`open --here` runs in the tab Herdr opens. Today it opens the session first, and fails with "Jordans-Mac-Studio is offline". It will read the session, and draw this:

```text
  The engine builder pushes it to master when the run is green.

  ◷ Jordans-Mac-Studio is offline. You see this session as it was at 17:20. A message waits until it is on.
    Move here
  ─────────────────────────────────────────────
  › Is the run green?
```

- **Its last 50 messages** come from the backup, and the terminal scrolls through them.
- **Enter sends** as `cmod sessions send` does. The message stands over the line as `◷ Is the run green?`, and the box is empty again. Ctrl+C closes the tab, and the
  message still waits.
- **Move here** is a button, for the mouse and the keyboard. It opens the move window of anyhost with this computer chosen, by
  `cmod sessions move <session> --to <this computer>` once he confirms, and the tab then becomes the live session here.
- **The computer comes back:** the tab becomes the live session, by itself. The session gets the waiting messages in the order he sent them, so he sees them there and it
  answers. A session that sleeps is opened first.
- **He is typing at that moment:** the tab stays, and the line says `Jordans-Mac-Studio is on. Enter sends this and opens the session.` An emptied box opens it too.
- **It was moved while he looked:** the tab becomes the live session on its new computer in the same way.

`follow` in `cli/src/attach.ts` already draws an ended session and attaches once it runs. It gets the box and the backup's messages.

**Checks,** red first, in `cli/tests/attach.test.ts`: the tab of an offline session shows its messages, the line, and the box, with no error. A message sent there waits
once. When the computer is back, the tab attaches with that message in the session, and with text in the box it attaches only after Enter. A press on Move here opens the move window.

**What anyhost's session commands become:**

```diff
- anyhost fork <session>            cmod sessions start --from <session>
- anyhost sleep <session>           cmod sessions end <session>
- anyhost tell <session> <text>     cmod sessions send <session> <text>
- anyhost tell <session> --keys     cmod terminal press <session> <keys>
- anyhost resume <session>          cmod sessions open --here <session>
- anyhost show <session> <place>    cmod terminal show <session> <place>, with the same places
- anyhost new <machine> <folder>    cmod sessions start --computer <name> --cwd <folder>
- --device, on start and list       --computer
- --device, everywhere else         nothing. cmod finds the session
```

`start --computer` and `move` name a computer, because there it is what the person chooses. Without it, a session starts here. `list --computer` shows one computer's
sessions alone, and `list` shows every computer's.

`update` sets what a session is, and nothing it does:

| What | Today | After |
| --- | --- | --- |
| title, model, effort, agent, color, a mod's metadata | cmod `update` | the same |
| `--repository-url`, and `--parent ''` to take a session from its starter | cmod `update` | the same |
| pinned | two pins. Jordan's is a record of anyhost. cmod's keeps the process of a session running. This Mac has 12 of each | one pin, his. A session he pinned is never put to sleep |
| settled, snoozed until a time, archived, tags | records of anyhost, with a tool for settle and one for snooze | `--settled`, `--snoozed <time>`, `--archived`, `--tag` |
| the stage it is in | `anyhost organize` | `--stage <name>`. Which stages exist is in `anyhost config` |
| deleted | a record of anyhost, and `delete` of cmod | `delete`, and `open` brings it back from the backup, as today |
| visited | a record of anyhost | set by the apps when he opens a session. No command |

**How long a call takes,** on Jordan's Mac at the load it has:

| Call | Now | After |
| --- | --- | --- |
| a session of this computer | 0.14 s | the same. It asks nobody |
| a session of another one | one round trip more | the same. cmod knows from the running list whom to ask, and asks only that one |
| the list of every project | 1.4 to 2.9 s, of which 2.3 s are this computer alone | the same. #th_k6wue2k5qbtp and #th_xgqydsaojyaz make it faster. Another computer's list is kept here in memory, as today, and is never waited for |
| a session of a computer that is off | not measured, because all three are on | measured in the checks below |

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
cmod computers   list                             your computers, this one marked
cmod workspace   list  close                      the spaces, tabs, and splits of all your computers
cmod terminal    screen  press  show              a session's terminal
cmod ui          list  draw  press  open  close   what mods show in a session
                 show  follow                     for an app that draws them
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
- cmod device                      cmod computers list
```

anyhost keeps two commands of its own, `anyhost computers` and `anyhost backup`, because without anyhost there is no other computer and no backup. Its other commands are in
anyhost's design.
