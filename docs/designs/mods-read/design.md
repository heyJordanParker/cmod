# Settings and the notices of cmod have every fact they draw, in any app

## Request

Jordan, on 20 December:

> cmod should stop drawing anything in claude code

Every fact that only cmod's own screens can read today becomes a call. cmod-claude-code draws from those calls, so Jordan's Settings stay whole when cmod stops.

> (it should stop knowing about claude code fundamentally - this logic all moves & gets redesigned in cmod-claude-code)

What only Claude Code knows, such as an option an organization locks, stays with cmod-claude-code. cmod adds no call for it.

## Related requests

On 21 December, about the widgets, views, and pages of a mod:

> we're deleting ui from cmod; mods can have their own UI if they want

So cmod adds nothing to `cmod/UI`, and the place of a widget is the screen's own.

On 22 December, about cmod:

> make sure that your entire app is F*CKING FAST

So one answer of `cmod serve` serves every session, and no read of the list starts a program, also right after a change.

## Problem

cmod-claude-code has built Settings and the Log. It can't draw a mod's hotkeys, its open setup steps, the four preferences, its web app's address, or three of the four notices, because only the cmod plugin can read them. Jordan would lose each at the switch.

`cmod list --json` is the call a screen has today. It took 1.3 to 2.1 seconds on Jordan's Mac, and each session would run its own after every change.

Nearly all of that is one step: the adapter starts `claude plugin list --json`, 1.3 to 3.9 seconds. cmod's own files for all 86 plugins took 0.04 to 0.12 seconds, one plugin's 3 to 23 ms, and the hotkeys 2 to 6 ms. So the time goes to asking the harness, also when only a file of a checkout changed, which its answer does not hold.

## Why

Jordan keeps all of Settings while cmod lets go of Claude Code, and an app for another harness can draw the same.

## Goal

none

## Current state

The cmod plugin draws Settings in each session from cmod's files.

## Solution

- `cmod serve` keeps one list of the mods, and answers it at once to every mod and to `cmod list`. It asks the harness again only when the harness's own plugins changed. Each row gains whether the mod is on, linked, or removed, its hotkeys, its web apps, and what went wrong with it.
- `cmod preferences` reads and sets the four preferences.
- `mods.pendingSteps` and `mods.finishSteps` ask a running mod about its setup.

## User's perspective

`cmod list` answers sooner, and `cmod update cmod` also updates the mod that connects cmod to their harness. No screen changes until cmod-claude-code draws, and a person gives up nothing.

## UX

none on any screen. In a terminal, one command is new:

```text
$ cmod preferences
showsInstalledModErrors  off  Show errors from installed mods
servesTailnet            on   Open web apps from your other devices, through Tailscale
$ cmod preferences set servesTailnet false
```

It prints all four, with the titles Settings shows today.

`cmod update cmod`, typed or pressed in a notice, updates cmod alone today:

```diff
 $ cmod update cmod
 Updated cmod@cmod through Claude Code
+Updated cmod-claude-code@cmod-claude-code through Claude Code
```

Jordan asked for the release in which cmod stops drawing. Without the second line, it takes Settings and the Sidebar away from a person who updates cmod alone. A linked copy is skipped, and a failed update is named with exit 1, as for every plugin today.

Today's four notices keep their words and buttons, and each goes once its field of the row is empty: `buildError`, `needsCmod`, `isRemoved`, and `uninstallError`.

No UX.md changes.

## Architecture

```text
store files, each with its one writer
├── install record   cmod setup, cmod teardown + uninstallError
├── tailnet/         each program's holder
├── build-failures, plugins-changed   cmod watch
├── plugins-off      cmod serve, the mods still off after it updated cmod for them
└── preferences      - the cmod plugin   + cmod preferences

cmod serve
└── + cmod/Mods   one list per folder, always held
    ├── the harness's part   asked again when the harness's plugins change
    ├── cmod's part          one row's files read again when that row changes
    ├── cmod list --json   prints it
    └── mods.list          every mod reads it

cmod plugin, in each session
├── - reads those files for Settings
└── + cmod:screens   says whether it draws, for the switch
```

**The fault today:** only cmod's own screens know how to read the files that hold a mod's facts. The rule: `cmod serve` answers what cmod knows, the adapter answers what the harness knows, and a screen keeps only where things sit.

**What a change costs.** The list has two parts, and only the slow one asks the harness.

- **cmod's part**, the files of one mod: a save in a linked checkout, a build failure, a web app's address. Its writer tells `cmod serve`: a `Change` of `cmod/Store`, or of `cmod/Programs` from `cmod program`. `cmod/Mods` reads that one row again, in milliseconds, and asks the harness nothing.
- **The harness's part**, which plugins it has, which are on, and why one is off. `cmod/Mods` asks for it when a plugin or a checkout's `plugin.json` changed, and not at the next read. The adapter tells `changed('plugins')` for a change made in Claude Code itself.

**A read never waits for a change.** It gets the list that stands, and `Change` is told once the new one does, as VS Code's `extensions.all` and `onDidChange` do. A `cmod` command that changes a plugin ends only once the new list stands, so a read after it sees its change. Only a read right after `cmod serve` started waits, for its first list.

**Load.** 40 sessions in one folder start `claude` once per change in place of 40 times. A folder's list goes once no session runs in it.

**Setup steps** are code of the mod, with its own `isDone`, so only a session that runs the mod can answer. The two calls go from mod to mod, as `mods.isLoaded` does.

**The switch.** `cmod:screens` answers inside the session, with no `cmod serve` between. A cmod that does not know it still draws. It goes with cmod's screens.

1. **One Precedent?** Yes, VS Code. `extensions.all` and `extensions.onDidChange` are `mods.list` and `mods.onChange`, and `code --list-extensions` is `cmod list`.
2. **Do the Modules' Precedents still hold?** Yes. The shared process holds what every window reads.
3. **First principles:** the facts of a mod, each written once by the part that makes them. The list is worked out.
4. **Does today's code support it?** Yes. `listRows` makes the rows, and `cmod/Store` tells the changes.
5. **One call for each action?** Yes.

### Decision

none

## The cmod program, `cli`

### Capabilities

```diff
#### Mods

 - A person can install, update, and remove a plugin.
 - A person can see every plugin they have, and what cmod set up for each.
 - A person can turn a plugin off and on again.
 - A person can try a mod before they install it.
 - A person can change a mod's options and hotkeys, and give it a secret.
+- A person can change what cmod itself does for all their mods.
+- A person can update cmod together with the mod that connects it to their harness.
 - A person can see every failure of their mods.
 - A mod author can create a mod.
 - A mod author can work on a mod in the sessions of its own folder.
 - A mod author can try a build of a mod in one session.
 - A mod author can start a session with every other plugin off.
 - A mod author can check a mod, and gets a fix for each failure.
 - A mod author can publish a mod.
 - A mod author can run a program of the mod for every session.

#### Sessions

 - A person can find, search, and read every session.
 - A person can start a session in any folder, on any computer.
 - A person can start a session from another one's conversation.
 - A person can have every agent of a session run on the profile that session runs on.
 - A person can set once, in a role, what every agent with that role does.
 - A person can send a session a message.
 - A person's message enters its session once, also when the session restarts, crashes, or ends. (not built)
 - A person can stop a session's turn, end the session, restart it, and delete it.
 - A person can restart a session and still have one of it.
 - A person can keep reading a session that has finished its work.
 - A person can move a session to another computer.
 - A person can change a session's title, model, effort, agent, color, and tags.
 - A person can shorten a session's conversation.
 - A person can keep a session on screen in a terminal.
 - A person can keep a session open in any tab until they close it. (not built)
 - A person can read why a session ended.
 - A person can see that a session waits at a question, also one that asks before its first turn. (not built)
 - A person can see which session started another.
 - A person can turn a subagent into a session of its own.
 - A person can read what a session cost and did.
 - A person can see what work cost by Board task, agent, project, or day.
 - An agent can do all of this too.
 - An agent can see which session it runs in.
 - An agent can wait for a session, and follow what happens in it.
 - An agent can use a tool, a screen, or the terminal of another session.
 - An agent can reload a session's plugins and Skills.
 - An agent can script sessions in TypeScript.
 - An app can keep a copy of a session, and bring it back.

#### The Board

 - A person can post, reply, react, and send files.
 - A person can open any picture of the Board.
 - A person can read a thread as a tree of its replies.
 - A person can group threads in channels, and save a view of them.
 - A person can hand a task to an agent, and see who has it.
 - A person can close any thread, as completed or as not planned, and open it again.
 - A person can schedule a post.
 - A person can see what waits for their answer.
 - A person can see which posts they have not opened.
 - A person can choose which threads reach their inbox, and clear any of them.
 - A person can post in a thread, and an agent gets it.
 - A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
 - A person can set the name the Board shows for them.
 - An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
 - An agent can read any artifact and each of its versions, from any of the person's computers.
 - An agent can see its page as a picture before it publishes it.
 - A person can find a post by a word of the artifact it places.
 - An app can read only the parts of a task or an Inbox item that it draws.
 - An agent can do all of this too.
 - A person can correct a post they sent, and the agent that got it hears the correction.
 - An agent can ask a person, and is woken by the answer.
 - A person can read a question that stops a session on the Board, and answer it there. (not built)
 - A person has an account, and no app or agent is taken for them. (not built)
 - An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

 - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code's shared process and its `code` command, unchanged.

### API

Every command stays. These change:

```diff
  cmod list [--json]        answers from cmod serve
    each row
+     isEnabled       whether the harness loads it
+     isLinked        whether it runs from a checkout
+     isRemoved       whether the harness removed it and its uninstall step is still to run
+     hotkeys         { name, title, combo, default }[]
+     webApps         { program, url, reason }[]
+     changedAt       when a linked checkout last changed, or null
+     buildError      why a linked mod does not build, or null
+     needsCmod       why it is off until cmod update cmod runs, or null
+     uninstallError  why its uninstall step failed, or null
+ cmod preferences [--json]              { name, title, value }[]
+ cmod preferences set <name> <true|false>
  cmod enable, disable, install, remove, update   end once the new list stands
  cmod update cmod
+   also updates the mod of each registered harness, unless it is linked
```

### Depends on

- `@cmodjs/core`, as today.
- cmod-claude-code, for `plugins`, `hotkeys`, and a change of either.

## The mod library, `core`

### Capabilities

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
 - A mod author can offer an interface to other mods, and call theirs.
+- A mod author can read every mod on the computer, and hear when one changes.
 - A mod author can find what a text names, such as an agent or a thread, and open it.
 - A mod author can show a time as every app shows it.
 - A mod author can reach the mod's program on another computer.
 - A mod author can draw a view with no session running, and notify the person.
 - A mod author can test a mod without Claude Code.
```

### Precedent

VS Code's extension API, unchanged.

### API

Every other call stays.

```diff
  mods
    isLoaded(name: string): Promise<boolean>
+   list(options?: { folder?: string }): Promise<readonly ModRow[]>
+   onChange(listener: () => unknown): Subscription
+   pendingSteps(name: string): Promise<readonly string[]>
+   finishSteps(name: string): Promise<{ view: string } | null>
+ cmod/Mods
+   list(folder: string): ModRow[]
+   Change
```

`finishSteps` answers the view of that mod that asks its next step, for the screen to open. It answers null when no step is left. `ModRow` is the row of `cmod list --json`.

### Depends on

none

## The cmod plugin, `src`

### Capabilities

No line changes until the switch.

```diff
 - A person can show or hide the Sidebar.
 - A person can open the views of a program that runs on this computer.
 - A person can turn a mod off or on, remove it, and finish its setup.
 - A person can read the Log of every mod's failures.
 - A person can copy a failure, report it, or ask Claude to report it.
 - A person can choose to see a toast for each error of a mod they installed.
 - A person can see a session as a map of its prompts, and jump to one.
 - A person can place each mod's widgets where they want them.
 - A person can reload a session after a plugin changed.
 - A person's running session can follow a rule or a role that changed since it started.
 - A mod can reach every other session.
```

### Precedent

VS Code's workbench, until its screens go.

### API

```diff
+ cmod:screens   { isDrawn, widgets, tabs, shown }
```

`widgets` is the layout of the widgets, and `tabs` and `shown` are this session's Sidebar. The new screens read them once.

### Depends on

- `cmod serve`, for `cmod/Mods` in place of the files.

## Related work

- Decisions: [insight into agents is built on cmod](../../architecture/decisions/0008-insight-into-agents-is-built-on-cmod.md) keeps cmod to mods and sessions, which this follows.
- Designs: [cmod names no harness](../../plans/cmod-names-no-harness.md). Its last step deletes cmod's screens, and needs this first.

## Overlaps

- Whether an organization locks an option: cmod-claude-code. Every mod already reads `isLocked` from `config.list()`.
- Which plugins a session loaded, and the offer to reload: cmod-claude-code, from `changedAt` and `version`.
- Where a widget, a view, or a tab sits: the screen that draws it.

## Plan

1. `cmod/Mods`, `mods.list`, `mods.onChange`, and the new fields. `cmod list` and today's Settings read them.
2. `cmod preferences`, `mods.pendingSteps`, and `mods.finishSteps`. Today's Settings uses all three.
3. `cmod:screens`, and `cmod update cmod` with the harness's mod. cmod-claude-code can draw everything now.
4. A build of cmod that draws nothing, on a branch and never released, for Jordan's try of the new screens.

## Verification

Each red first:

- A script outside the cmod plugin reads each new field of a test mod: on, off, linked, and removed, a hotkey bound to another combo, a web app with an address and one with a reason, a changed checkout, and each of the four notices as it comes and goes.
- A file of a linked checkout is saved while the fake harness holds every `plugins` call: `mods.list` answers the new `changedAt`, and the harness hears no `plugins`. With a new version in `plugin.json`, it hears one.
- A plugin is turned off while the harness holds `plugins`: 40 reads answer at once, it hears `plugins` once, and `cmod disable` ends with the new list.
- `cmod preferences set servesTailnet false`: the holder takes its web app off the tailnet.
- A mod with two open steps: `pendingSteps` names both, and `finishSteps` opens the first.
- A home with cmod 35.2.0 and an older adapter runs `cmod update cmod`: both are new after it.

`cmod check` and both suites pass, in no more time than before.

## Done when

On an installed cmod, in a test session:

- a script reads the hotkeys, web apps, setup steps, and preferences of every mod, and what each of the four notices says
- `cmod list --json` answers in under 200 ms, also right after a linked checkout is saved and right after `cmod disable` ends
- cmod-claude-code says that no part of Settings or its notices lacks a call

## Revisions

- 3: names the cause of the 2 seconds and takes it away, where revision 2 cached it. Adds `needsCmod`, and says what `cmod update cmod` adds.
- 2: a row says whether the mod is on, linked, or removed.
- 1: the first.
