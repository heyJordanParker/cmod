# An update names each running session that stays on the old version

## Request

> why the FUCK is work being half fucking done?
> <cite>Jordan, 12-23, on a correction that waited because an agent still ran a fault that a release had fixed 9 hours before</cite>

## Related requests

> marketplace updates need a MANUAL fucking command to reload, don't they?
> <cite>Jordan, 12-19</cite>

An update reloads no session by itself. This design keeps that.

> cmod reloads every session too often
> <cite>Jordan, 12-19, quoting the line back</cite>

The list says who is behind, so a release reloads the agents that need the fix, and not every session.

## Problem

An agent releases a fix of a mod, runs `cmod update <mod>`, and reports the fix as delivered. The agents that need it run on without it. On 25 December, 24 of the 34 sessions that wrote to the Log in an evening ran a cmod older than the installed one. One of them grew to about 1.5 million tokens, because the fix that compacts it was installed and not loaded.

### Cause

Which version a session runs is known only inside that session. The cmod plugin reads it at its start for its "Plugins changed" notice and tells nobody. So `cmod update` can't name who stays behind, and its help says "Every running session loads the new version", which is false.

## Why

A released fix counts once the agents that hit the fault run it.

## Goal

none

## Current state

`cmod update` prints what it installed and ends. To learn who runs the old version, an agent reads the Log, which holds only the sessions that failed at something.

## Solution

Each session tells `cmod serve` which version of each plugin it loaded. `cmod update` ends with the running sessions of this computer that have an older one, and the command that brings each to the new one.

## User's perspective

1. An agent releases totalrecall 0.12.24 and runs `cmod update totalrecall`.
2. It reads the three sessions that still run an older one.
3. It runs `cmod sessions reload` for the one that hit the fault it fixed. The reload waits for the end of a turn, so it cuts nobody off.
4. The others keep running as they are. Each loads the new version when it next starts or somebody reloads it.

## UX

The end of `cmod update` in a terminal, after the lines it prints today:

```text
✔ Updated totalrecall@totalrecall through Claude Code
– 3 running sessions still have an older version. cmod sessions reload <session> loads the new one once its turn ends.
    1a2b3c4d  dent integrations       totalrecall 0.12.23
    5e6f7a8b  PHP# bugs lane builder  totalrecall 0.12.23
    9c0d1e2f  cmod-web-ui             totalrecall, version not known
```

- A session is named once, with each plugin of this update it is behind on.
- "version not known" is a session whose cmod is from before this change.
- With no such session it prints nothing more. The exit code stays as it is.

## Architecture

```text
the cmod plugin, in each session
  ├── reads the versions it loaded, for its notice          as today
+ └── sends them with $/registerSession, at a start and at a reload
cmod serve
+ └── keeps them as `plugins` of the session's `process`, as long as the process runs
cmod update
  ├── updates each plugin                                   as today
+ └── reads the running sessions once, and names each whose version is not the one it updated to
```

- **One source.** The versions are the ones the "Plugins changed" notice compares, so the notice and the update name the same sessions.
- **What counts as behind:** the session loads a copy this update covers, by the choice of the copy that `loadedCopy` already makes, and its version differs from that copy's. A linked plugin is never named.
- **Load:** one list of running sessions at the end of one command. The session sends nothing it did not send before but one small field.
- **When `cmod serve` does not answer,** the update says it could not read the running sessions, and exits as it would have.

1. **One Precedent?** Yes, VS Code, as the mods' system has it. "Show Running Extensions" names the version each window runs, and an updated extension waits for "Restart Extensions".
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the version is a fact of the running process, so it stands on `process` and ends with it.
4. **Does today's code support it?** Yes. Registration already runs at a start, at a reload, and when `cmod serve` comes back.
5. **One call for each action?** Yes. No call is added.

### Decision

none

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
  type SessionProcess = {
    readonly id: ProcessId
    readonly pid: number
    readonly startedAt: string
    readonly status: ProcessStatus
    readonly statusSince?: string
    readonly jobs: readonly Job[]
    readonly hasBackgroundWork: boolean
    readonly runner: ProcessRunner
    readonly isOwned: boolean
+   readonly plugins?: Readonly<Record<string, string>>   each plugin it loaded, `name@marketplace`, with its version
  }
```

It is absent for a session whose cmod is from before this change, and for a harness that tells none. `core/docs/session.md` says so. `cmod sessions list --running --json` prints it with the rest of `process`.

### Depends on

As today.

## The cmod program, `cli`

### Capabilities

No line changes. "A person can install, update, and remove a plugin." covers it.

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
  - A person can keep reading a session that has finished its work.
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
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

`cmod update [name]` prints the lines above. Its help loses "Every running session loads the new version", and says that it names each running session that has not.

### Depends on

As today.

## The cmod plugin, `src`

### Capabilities

No line changes.

```diff
  - A person can show or hide the Sidebar.
  - A person can open the views of a program that runs on this computer.
  - A person can turn a mod off or on, remove it, and finish its setup.
  - A person can change a mod's options and hotkeys.
  - A person can read what changed in each version of a mod.
  - A person can change what cmod itself does for all their mods.
  - A person can read the Log of every mod's failures.
  - A person can copy a failure, report it, or ask Claude to report it.
  - A person can choose to see a toast for each error of a mod they installed.
  - A person can see a session as a map of its prompts, and jump to one.
  - A person can place each mod's widgets where they want them.
  - A person can put widgets of their mods together on one Dashboard.
  - A person can reload a session after a plugin changed.
  - A person can see that a mod is off, does not build, or could not be uninstalled.
  - A person's running session can follow a rule or a role that changed since it started.
  - A mod can reach every other session.
```

### Precedent

As today.

### API

No call changes. It sends `plugins` when it registers its session.

### Depends on

As today.

## Related work

Decisions: [0011](../../architecture/decisions/0011-cmod-knows-no-mod-built-on-it.md), cmod knows no mod built on it.
Designs: [needs-reload](../needs-reload/design.md), which tells a screen inside one session which linked mods it still runs old.

## Overlaps

none

## Verification

In `cli/tests`, red first:

- Two running sessions register with `totalrecall` 0.1.0 and 0.2.0. An update to 0.2.0 names the first alone, with its title and version, and exits 0.
- A session that registers no `plugins` is named with "version not known". An ended session and a linked plugin are not named.

In `core/tests`:

- A session registers the versions it loaded, and after a reload the new ones.

In a real session: `cmod update <mod>` names it, `cmod sessions reload` runs in it, and the next `cmod update <mod>` does not name it.

## Done when

- After `cmod update <mod>`, each running session of this computer that has an older one is named, and none that has the new one.
- `cmod sessions list --running --json` gives the version of each plugin each session loaded.
- A release holds it.

## Revisions

- 1: the first.
- 2: whoever releases a fix reloads the agent that hit the fault, and not each session that is behind.
