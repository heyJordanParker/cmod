# After an update, every open tab runs the new cmod

## Request

> also we have WAY too many cmod processes running; far too many for the total # of agents we have now
> <cite>Jordan, 12-26</cite>

- **cmod processes** are the programs named `cmod` in the Mac's process list. This design is about `cmod sessions attach`, which a tab runs to show its session, and `cmod sessions run`, which older versions of cmod ran for the same purpose.
- **The total number of agents** is about 45 sessions. One tab that shows one session needs one cmod process.

## Related requests

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

His complaint about the processes is newer, and it is about this version, so this fix ships in it.

## Problem

Jordan looked at his Mac's processes and found 111 of cmod, for about 45 sessions. 67 of them showed a session in a tab and 32 were of a command cmod no longer has. They came from 19 versions, the oldest almost four days old. Up to three of them, one inside the other, showed one session.

Each one holds up to 20 MB, keeps a connection to `cmod serve`, and runs code whose faults were fixed releases ago. Many of the old ones print "Missed a change a sessions provider told" again and again.

### Cause

1. A tab runs `cmod sessions attach` for as long as it is open. An update replaces the file, and the process in the tab runs on with the old code.
2. cmod 33.12 dropped `cmod sessions run`. The processes that still ran it could not be ended without closing what the tab showed, so cmod started a `cmod sessions attach` inside each. The tab's own process, the old one, and the new one then stood in a row for one session.

**Root cause:** the decision that a tab's cmod is the same process for the tab's whole life, whatever is installed since. It stands in `cli/src/attach.ts`, and in the help of `cmod sessions attach`. `cmod serve` and `cmod watch` were decided the other way: each leaves for a newer cmod as soon as one is installed.

**Also causes:** nothing else found, in the designs of cmod and on the Board.

**Proof:** the process list holds 33.5.1 to 36.3.0 in open tabs, beside 37.1.3, which is installed. No process of `cmod serve` or `cmod watch` is older than 37.1.3.

**Decided by:** cmod's orchestrator.

## Why

A fix reaches the tabs that are open, and the number of processes follows the number of tabs.

## Goal

none

## Current state

A tab that was open before an update runs the old cmod until Jordan closes the tab.

## Solution

`cmod sessions attach` hears of a newer cmod as `cmod serve` and `cmod watch` do. It then replaces itself with the installed cmod, in the same process, so the tab stays open on its session.

## Ways

| What he wants, or has today | Replace itself in place | End, and let the app start it again | Leave only `hc attach` in the tab |
| --- | --- | --- | --- |
| No process of an older cmod stays in a tab | yes | yes | yes |
| The tab stays open, in its place, on its session | yes | no | yes |
| A half-typed prompt stays | yes | yes | yes |
| A sleeping session's tab shows its last reply, and enter opens it | yes | no | no |

- **End, and let the app start it again:** a tab closes when its program ends by itself. anyhost puts a session back only into a tab whose program was killed, and it opens a sleeping session when it does.
- **Leave only `hc attach`:** it ends with the session's process, and draws nothing for a session that has none.

Replacing in place was run in a separate herdr-core. A program in a terminal ran `hc attach`, ended it, and replaced itself. The process id stayed, the terminal stayed, and a line typed half before and half after arrived as one line. Ending `hc attach` took 5 ms. A program built with the Bun of our releases can do it too.

## User's perspective

- **Jordan** finds one cmod process for each open tab, of the version he has installed.
- Every tab stays where it is. What he typed stays.

## UX

The tab redraws once after an update, for less than a second on a quiet Mac. No screen, control, or word changes.

## Architecture

```text
an open tab
  cmod sessions attach <session>                       one process for the tab's whole life
    session runs    -> hc attach <its terminal>
    session sleeps  -> its last reply, and enter opens it
  + hears of a newer cmod
      ends hc attach, or takes its own screen down
      replaces itself: <store>/programs/cmod sessions attach <session>, same process id
      session runs    -> hc attach again
      session sleeps  -> its last reply again. It stays asleep
```

- **How it hears:** `hearServe` in `core/src/runtime/bun.ts` on `cmod/Store`'s `Change`, part `plugins`, and at each lost or new connection. `replacingCmod` in `cli/src/store.ts` says whether another version is to run. `cli/src/commands/watch.ts` does exactly this today, so a version Jordan holds the computer at is followed too.
- **How it replaces itself:** it sends `hc attach` SIGTERM, waits for its exit, puts the terminal out of raw mode, and calls `process.execve` on `<store>/programs/cmod`, the launcher that picks the version. The exit of an `hc attach` it ended itself is never read as a detach, so the tab doesn't close.
- **A sleeping session stays asleep:** a plain `cmod sessions attach` opens a session that has no process. The replaced one is told in the environment variable `CMOD_ATTACH_REPLACED=1` that it goes on, and draws the last reply instead. It takes the variable out of its own environment before it starts anything.
- **The label** `cmod.session` on the tab's terminal is left on, so no app sees the tab without its session.
- **A replacement that fails**, such as with no launcher there, is written to the Log once, and the tab goes on with the cmod it runs.
- **Between two updates** nothing polls. A new start of `cmod sessions attach` costs about 0.06 processor seconds, so an update costs about 3 on a Mac with 45 tabs.
- **`cmod program` stays as it is.** One runs for each mod's program, beside its program, and leaves with it, so none pile up.
- **`cli/src/old-panes.ts` goes.** It started the second process inside `cmod sessions run`, and no such process is left after the release. `cli/src/launch.ts` stops calling it, and so does each other caller.

1. **One Precedent?** Yes: systemd's `systemctl daemon-reexec`, which runs the installed systemd in the same process and keeps what it holds.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a tab needs one fact, the session it shows, and the program that is installed now.
4. **Does today's code support it?** Yes. `cmod serve` and `cmod watch` already decide with the same call when to leave.
5. **One call for each action?** Yes. No call is added.

### Decision

none

## The program, `cli`

### Capabilities

No line changes. "A person can keep a session on screen in a terminal." is the one this repairs:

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
  - A person can find a session or a post by a word they typed with a mistake in it.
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
  - A person can force quit cmod, and every session keeps running where it is.
  - A person can find an open session whose Claude Code crashed running again by itself.
  - A person can type, prompt, and run tools while `cmod serve` is stopped. (not built)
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
  - A person can see every direct message an agent writes them in their inbox, unless they set that agent to tags only or muted it.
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
  - A person can have an account that no app or agent is taken for.
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

No call or type changes for a mod or an app. The help of `cmod sessions attach` says that it replaces itself with a newer cmod.

### Depends on

As today.

## Related work

Decisions: [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes. Jordan's complaint came after it, and names this version.
Designs: [pane-restart](../pane-restart/design.md), a tab follows its session through a restart. Its rule about the ended process stays.
Other projects: anyhost puts a session back into a tab whose program was killed. The one-time replacement under Done when uses it, and nothing changes there.

## Overlaps

none

## Verification

Tests in `cli/tests/attach.test.ts`, each red first, with the fake `hc` and a second cmod version in the store's programs folder:

- A tab on a running session gets a newer cmod. Its process id stays, the newer cmod runs in it, `hc attach` runs again on the same terminal, and the label was never taken off.
- A tab on a sleeping session gets a newer cmod. It draws the title and the last reply again, the session has no process, and enter opens it.
- A tab whose computer is held at an older version runs that version.
- With no launcher in the store, the tab stays on its session, and the Log holds one failure.

A run in a real herdr-core of its own, never Jordan's, with two builds of cmod: half a line typed before the update and half after arrive as one line, and `q` and `ctrl+\` still end the tab.

## Done when

- The tests pass, and the whole suites pass on GitHub.
- After the release I replace the old processes in the open tabs once, one tab at a time, the sleeping ones first. Then `ps -Ao command | grep -E "cmod sessions (attach|run)"` shows one process for each open tab, and none older than the release.
- After the next update the same list shows only the new version, with nobody touching a tab.

## Revisions

- 1: the first.
