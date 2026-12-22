# The Workspace is cmod's, and every app draws it

## Problem

Jordan lost his splits and window layout when he force quit cmod on 12-22. cmod holds no layout. The only
copy is Herdr's, in `docs.json` on that Mac, and it names 23 of its 38 panes by terminal. A session that
starts again gets a new terminal, so its pane pointed at nothing, and it came back as a new tab of one
pane.

> my workspace setup is persistent. I close, open, arrange windows with their splits & sessions in it;
> those persist & archive if I get rid of them. WHERE the session happens to live is irrelevant.
> <cite>Jordan, th_xdyghop4zsx3-d6g</cite>

> I'd expect this stuff to be part of our core functionality & herdr-ui to just RENDER that
> <cite>Jordan, 12-22, th_37kyfauy3a2k-34ckpj</cite>

Source: those two posts, and #th_6crzzlnbhgis.

## cmod core and the cmod program

### Capabilities

```diff
+ A person's spaces, tabs, splits, and sizes survive a quit of cmod, of the app, and of the computer.
+ A person sees the same Workspace on each computer.
+ An app can read the Workspace, hear it change, and change it (`cmod/Workspace`, `cmod workspace`).
```

### Precedent

tmux. Its server holds the layout, and each terminal only shows it.

```text
tmux server             -> the one cmod serve that writes the Workspace, for every computer
session                 -> a space
window                  -> a tab
layout                  -> a tab's tree of splits and sizes
pane                    -> a pane. It names a session, and never the terminal that draws it
attach, detach          -> an app opens or quits. The Workspace does not change
split-window, move-pane, resize-pane, kill-pane -> the operations below
```

- Deviation: the layout is stored, where tmux loses it with its server <- "my workspace setup is persistent"
- Deviation: another computer takes the writing over when the writer is gone, where tmux stops with
  its server <- "my workspace setup is persistent"
- Deviation: panes show sessions of several computers <- "WHERE the session happens to live is irrelevant"
- Deviation: focus and zoom stay in each app, where tmux shares them <- two Macs open at once would take
  each other's focus

Its copies on other computers follow CouchDB, as the Board's do, in the replicated database `workspace`.

### API changes

```ts
type Pane = { id: string } & (
  | { session: string }
  | { shell: { computer: string; folder: string } }
  | { page: { mod: string; id: string; props: JsonObject } })
type Split = { id: string; direction: 'row' | 'column'; sizes: number[]; children: (Split | Pane)[] }
type Tab = { id: string; space: string; order: number; name: string; tiling: string; root: Split | Pane }
type Space = { id: string; name: string; order: number; folder: string; computer: string; mode: string }
```

```diff
+ cmod/Workspace  get(): { spaces, tabs }, each with its revision
+                 change({ id, operations }): the new revisions, and each operation it skipped
+                 events: Change { spaces, tabs, removed }, each with its revision
+ cmod/Archive    archive(session), unarchive(session), archived(): sessions
+                 events: Change { session, isArchived }
+ cmod workspace [--json]
+ cmod workspace close <pane>...
  cmod/Terminal.show(session, place)
-   tab, right, down: Herdr places it on one Mac
+   tab, right, down: a change of the Workspace. focus, peek, and hide stay the app's
```

```ts
type Operation =
  | { type: 'addSpace'; space: Space }
  | { type: 'addTab'; tab: Tab }
  | { type: 'split'; pane: Pane; beside: string; direction: 'row' | 'column'; isBefore: boolean }
  | { type: 'move'; pane: string; to: { beside: string; direction: 'row' | 'column'; isBefore: boolean } | { tab: Tab } }
  | { type: 'resize'; split: string; sizes: number[] }
  | { type: 'update'; id: string; name?: string; order?: number; space?: string; tiling?: string }
  | { type: 'close'; panes: string[] }
```

- **An app sends what the person did, and never a whole tab.** This is tmux's way: each operation applies to
  the newest layout, so an old one is never refused, and two at once both count.
- **An operation on a pane that is gone is skipped**, and the answer names it. The app draws the Workspace
  again.
- **Only `close` removes a pane.** A tab or space left empty goes in the same write. Closing a tab is one
  `close` with all its panes.
- **The app makes each id**, a UUID, before it sends. `cmod serve` keeps the id of each app's last change, so
  one sent twice applies once.
- **An app skips its own echo.** It holds a `Change` while its own change is unanswered, then drops it when
  its revision is the one the answer named.
- **anyhost provides `cmod/Archive`**, because the archive is its own. With no provider, `close` ends the
  session and archives nothing.

### Depends on

- cmod's Database, which keeps and copies it.
- #th_d6ejx74gt74p, for a session's record and its home.
- anyhost's `cmod/Archive`.
- #th_fjiho3janvzr, which moves the archive from R2 into a replicated database. Until it ships, `close`
  fails while Cloudflare refuses the relay, and the pane stays. So the Workspace ships after it.

## cmod-herdr-ui

It draws the Workspace, in #th_37kyfauy3a2k. A session's pane runs `cmod sessions attach <session>`.

- Its own `docs.json` becomes a copy, drawn again from the Workspace whenever Herdr starts.
- It keeps focus, zoom, and a stack of subagents, which is a view of its session's pane.
- **Only a person's close calls `close`.** A pane whose program ended by itself is drawn again in place.

Depends on `cmod/Workspace`.

## anyhost

It provides `cmod/Archive`. It deletes `windows/<device>.json`, `placeTerminal`, `closeEndedTabs`,
`archiveClosed`, `attachInPlace`, and the labels `herdr.space` and `herdr.tab`.

Depends on `cmod/Workspace`, and on the Herdr release that no longer reads the file and the labels.

**Release order:** anyhost's `cmod/Archive`, cmod, cmod-herdr-ui with its first `change` on each Mac, and then
anyhost's deletions.

## Overlaps

Which computer a session lives on is the session record's. A pane never holds it.

## UX changes

```diff
  Force quitting cmod or Herdr, or restarting the Mac
-   each session comes back as a new tab of one pane
+   every space, tab, split, and size is where it was
  A session with no process
-   its pane closes
+   its pane stays: the title, Released, the last reply, and enter to open it
  A person quits Claude Code in a pane, with /exit
-   the session is archived, and its tab closes
+   the session is not archived, and its pane stays: Released, and enter to open it
  Herdr on a second Mac
-   shows that Mac's own spaces
+   shows the same Workspace
  Two Macs arranged one tab differently, while cut off from each other or before this release
-   each keeps its own
+   one version stays, and the other is a tab beside it, named after its Mac
```

Closing a pane still archives its session. Jordan confirmed the first two on 12-22. The third follows from
the second, and he has not seen it yet.

## Architecture

### What is stored, and by whom

| Fact | Store | Its one writer |
| --- | --- | --- |
| each space | `workspace` database, `space/<id>` | the writer |
| each tab, with its splits, sizes, and panes | `workspace` database, `tab/<id>` | the writer |
| the id of the last change of each app, keyed by its mod and computer | `workspace` database, `applied/<mod>/<computer>`, in the same transaction as the tabs it changed | the writer |
| which computer is the writer, and its `term` | `workspace` database, `writer` | the computer that takes over |
| which terminal runs a shell's pane | the terminal's label `cmod.pane` in herdr-core | the app that opened it |
| focus, zoom, scroll | the app | the app |
| whether a session runs, and where | its session record | #th_d6ejx74gt74p |

**The Workspace has one writer, as tmux has one server.** The other computers send it their changes, and it
applies them in turn. `cmod/Terminal.show` goes the same way. An operation can touch two tabs, so one
computer writes them all. A space's `computer` says only where its new sessions start.

### The states of a pane

A pane is in the Workspace or it is not. What it shows is read from its session's record at each draw, and
nothing about that is stored in the pane:

| Session record | The pane shows |
| --- | --- |
| `running` | the session |
| `created`, `restarting` | the last screen, and `starting` |
| `exited` | the title, the reason it ended, the last reply, and `enter: open` |
| any, on another computer | the same, drawn from there |
| its home is off | the last messages, `<computer> is off`, and the command that moves it here |

### Each operation, step by step

**Open, split, move, resize, rename**

| Step | Written | Killed here |
| --- | --- | --- |
| 1 | the app draws it at once, and keeps the operation in its `docs.json` | the app sends it when it starts |
| 2 | `change`, one write of every tab it touched | sent again, and applied once |
| 3 | the app drops the operation from `docs.json` | the same |

The same three steps hold while `cmod serve` is away: the operations wait in `docs.json`, in order.

**Close**

| Step | Written | Killed here |
| --- | --- | --- |
| 1 | each session is archived, when no other pane shows it | step 2 runs for each archived one when `cmod serve` starts. The person closes the rest again |
| 2 | the panes leave their tabs, in one write. An empty tab goes too | step 3 runs when the home reads the archive |
| 3 | the home of each archived session ends it, by the operation End | it is asked again |

Opening an archived session unarchives it first, as today.

A pane of a shell or a page has only step 2. Archiving or deleting a session anywhere else is step 1, so
its panes go the same way.

**A session stops, starts again, crashes, or moves to another computer:** nothing is written here.

**A shell ends:** its pane leaves, as in tmux, when herdr-core kept the shell's exit. A pane whose shell is
simply gone, as after a restart of the computer or a wipe, opens a new shell in its folder and labels it with
the pane's id. The pane never names a terminal, so it cannot point at nothing.

**The app starts:** it reads `get()` and draws it. **It quits:** nothing is written.

**The writer is gone**

| Step | Written | Killed here |
| --- | --- | --- |
| 1 | the computer with the change has had no link to the writer for 10 s, today's `deviceWaitMs`. It writes itself as `writer`, `term` one higher | it is the writer when it starts |
| 2 | it applies the change | sent again, and applied once |

**A writer that stalls is not gone.** Its link is up, so nobody takes over, and changes wait in each app's
`docs.json` until it answers. The app drew each change at once, so the person waits for nothing. A writer reads
`writer` before each write, and with a lower `term` than another it writes nothing and passes the change on.
The old writer reads the new `writer` when
it connects, and sends its changes there from then on. Two that took over at once have equal terms, and
CouchDB's rule picks one. So no computer that is retired, or that comes back under a new id, stops the
Workspace.

**Two versions of one tab exist**, as after two computers changed it while cut off from each other

| Step | Written | Killed here |
| --- | --- | --- |
| 1 | CouchDB's rule picks the same version on both | picked again |
| 2 | the other version, when its splits, sizes, or panes differ, becomes a tab beside it, named `<name> (from <computer>)`, with its splits and sizes. Its id comes from the revision, so it is added once | added again under the same id |

This is the one rule for every cause of two versions. It is Dropbox's conflicted copy. Nothing a person arranged is lost, and closing the extra tab archives no
session the first one shows.

**The first start after the release**

| Step | Written | Killed here |
| --- | --- | --- |
| 1 | the database `workspace` is empty, so Herdr turns its `docs.json` into spaces and tabs, naming each pane's session and taking each tab's tiling from anyhost's `windows/<device>.json`, and sends them in one `change` | the database is still empty, so it runs again |

**The ids of this one change come from what they name**, so two Macs give the same thing the same id:

- a space's from its name and folder
- a tab's from its space and the sessions in it

So a second Mac's space with the same name and folder is the same space, and its other tabs join it. A tab with
the same sessions is a second version of that tab, whether the Macs start one after the other or before either
heard the other. The rule above keeps both arrangements, or one when they are equal.

## Verification

1. `cli/tests/serve.test.ts`: for every row of every operation, SIGKILL `cmod serve` after that write and
   start it. The Workspace is what the last column says.
2. In a test Herdr with two splits of different sizes: force quit cmod, then Herdr, then both, and end and
   start a session. A shot after each equals the shot before.
3. With the relay refused, close a tab of two sessions. Both are archived and ended, and the tab is gone.
4. Two test computers: change two tabs at once, then one tab at once, 20 times. Every operation is in the
   result. Then change that tab on both while cut off. Both arrangements are there. Then retire
   the writer, and change a tab: the other computer is the writer.
   First start: two Macs that share one space start while cut off. After they meet, that space is there
   once, with both arrangements of a tab they arranged differently. Stall the writer with SIGSTOP and change a
   tab on the other computer: nobody takes over, and the change is there after SIGCONT.
5. Live: kill every cmod process and Herdr on Jordan's Mac. `cmod workspace --json` and a shot are the same
   before and after.

## Done when

Check 5 shows no difference, and check 4 shows the same Workspace on both computers.
