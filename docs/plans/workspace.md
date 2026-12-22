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
tmux server             -> cmod serve holds the Workspace
session                 -> a space
window                  -> a tab
layout                  -> a tab's tree of splits and sizes
pane                    -> a pane. It names a session, and never the terminal that draws it
attach, detach          -> an app opens or quits. The Workspace does not change
split-window, move-pane, resize-pane, kill-pane -> the operations below
```

- Deviation: the layout is stored, where tmux loses it with its server <- "my workspace setup is persistent"
- Deviation: panes show sessions of several computers <- "WHERE the session happens to live is irrelevant"
- Deviation: focus and zoom stay in each app, where tmux shares them <- two Macs open at once would take
  each other's focus

Its copies on other computers follow CouchDB, as the Board's do, in the replicated database `workspace`.

### API changes

```ts
type Pane = { id: string } & (
  | { session: string }
  | { terminal: string; computer: string; folder: string }
  | { page: { mod: string; id: string; props: JsonObject } })
type Split = { direction: 'row' | 'column'; sizes: number[]; children: (Split | Pane)[] }
type Tab = { id: string; space: string; order: number; name: string; tiling: string; root: Split | Pane }
type Space = { id: string; name: string; order: number; folder: string; computer: string; mode: string }
```

```diff
+ cmod/Workspace  get(): { spaces, tabs }, each with its revision
+                 put({ spaces?, tabs? }), each with the revision it was drawn from: the new revisions
+                 close(panes)
+                 events: Change { spaces, tabs, removed }, each with its revision
+ cmod/Archive    archive(session), unarchive(session), archived(): sessions
+                 events: Change { session, isArchived }
+ cmod workspace [--json]
+ cmod workspace close <pane>...
  cmod/Terminal.show(session, place)
-   tab, right, down: Herdr places it on one Mac
+   tab, right, down: a change of the Workspace. focus, peek, and hide stay the app's
```

- **`put` is all or nothing.** It refuses a tab or space whose revision is not the newest, and answers the
  newest.
- **`put` never loses a pane.** It refuses a change after which a pane is in no tab. Only `close` removes one.
- **The app makes each id**, a UUID, at the split and before `put`. So a `put` sent twice adds nothing.
- **An app skips its own echo.** It holds a `Change` of a tab while its own `put` of that tab is unanswered.
  Then it drops the `Change` when the revision is the one `put` answered.
- **Closing a tab is one `close` with all its panes**, and closing a space is one with all of its tabs'.
  A tab or space left empty goes in the same write.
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

**Release order:** anyhost's `cmod/Archive`, cmod, cmod-herdr-ui with its first `put` on each Mac, and then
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
```

Closing a pane still archives its session. Jordan confirmed the first two on 12-22. The third follows from
the second, and he has not seen it yet.

## Architecture

### What is stored, and by whom

| Fact | Store | Its one writer |
| --- | --- | --- |
| each space | `workspace` database, `space/<id>` | the `cmod serve` a person's app is connected to |
| each tab, with its splits, sizes, and panes | `workspace` database, `tab/<id>` | the same |
| focus, zoom, scroll | the app | the app |
| whether a session runs, and where | its session record | #th_d6ejx74gt74p |

A tab is one document, so two Macs that change two tabs never conflict.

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
| 1 | the app draws the change at once | the app draws the Workspace again when it starts, without the change |
| 2 | `put`, one write of every tab it touched | nothing to do |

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

**A shell ends:** its pane leaves, as in tmux. After a restart of the computer herdr-core brings the shell
back under the same name. After a wipe the pane opens a new shell in its folder.

**The app starts:** it reads `get()` and draws it. **It quits:** nothing is written.

**`cmod serve` is away while a person arranges panes**

| Step | Written | Killed here |
| --- | --- | --- |
| 1 | the app keeps the change, a close too, in its `docs.json`, with the revision it was drawn from | it is still there |
| 2 | `put` or `close`, when `cmod serve` answers again | sent again, and the same revision is refused as already done |

**Two Macs change one tab while cut off from each other**

| Step | Written | Killed here |
| --- | --- | --- |
| 1 | CouchDB's rule picks the same version on both | picked again |
| 2 | a session that only the other version showed gets a tab beside it | added again under the same tab id |

**The first start after the release**

| Step | Written | Killed here |
| --- | --- | --- |
| 1 | the database `workspace` is empty, so Herdr turns its `docs.json` into spaces and tabs, naming each pane's session, with each tab's tiling from anyhost's `windows/<device>.json`, and sends them in one `put` | the database is still empty, so it runs again |

The first Mac to do so sets the Workspace. A second one adds only the spaces it alone has.

## Verification

1. `cli/tests/serve.test.ts`: for every row of every operation, SIGKILL `cmod serve` after that write and
   start it. The Workspace is what the last column says.
2. In a test Herdr with two splits of different sizes: force quit cmod, then Herdr, then both, and end and
   start a session. A shot after each equals the shot before.
3. With the relay refused, close a tab of two sessions. Both are archived and ended, and the tab is gone.
4. Two test computers: change two tabs at once, then one tab while cut off. No session is missing.
5. Live: kill every cmod process and Herdr on Jordan's Mac. `cmod workspace --json` and a shot are the same
   before and after.

## Done when

Check 5 shows no difference, and check 4 shows the same Workspace on both computers.
