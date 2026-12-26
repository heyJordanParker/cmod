# A test run of cmod leaves nothing in the temporary folder

## Request

> Shit should be fast & not accumulate.
> <cite>Jordan, 12-26</cite>

- "not accumulate": no file of a cmod test run stays once that run ended, and a file cmod makes for somebody to look at goes after a day.

## Related requests

> I want to time everything in processor seconds, not clock seconds. In all proejcts.
> <cite>Jordan, 12-26</cite>

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

This is no fix of cmod's own behavior. The files slow every program of every project that runs in that folder, so it does not wait for the rewrite.

## Problem

A one-line Bun program works for 0.32 processor seconds in the Mac's temporary folder and for 0.03 in an empty one, because Bun lists the whole folder. It holds 208,907 entries. cmod's tests left about 3,900 of them, `cmod artifacts preview` 540, and `cmod publish` 196, which hold 10 GB.

### Cause

1. Each test file makes its folders in the computer's temporary folder and deletes them itself. Some never do, such as `observer.test.ts`, which left 1,635.
2. A test run that is stopped never reaches those deletes. Since 12-25 each run starts a shell that waits for the run's end and then deletes the homes the run listed.
3. The suite runs with `bun test --parallel`. There each worker starts that shell, and Bun kills what a worker started when the worker ends. So the shell dies before it deletes anything, and its own list file stays too: 146 of them are there.
4. `cmod artifacts preview` keeps its picture and `cmod publish --dry-run` keeps its files, because the caller looks at them. Nobody deletes them later.
5. Each preview starts a Chrome, which makes a `com.google.chrome.for.testing.` folder in the Mac's temporary folder. Chrome on a Mac ignores `TMPDIR`, and the folder stays after the browser closes.

**Root cause:** the decision that each test cleans up its own folders in the computer's temporary folder, with a cleaner that belongs to a worker and not to the run.

**Also causes:** a program that a stopped suite started can run on, because the same shell stops those.

**Proof:** a small suite run both ways on 12-26. Run plainly, stopped with SIGTERM, and killed with SIGKILL, the shell deleted the folder each time. With `--parallel=3`, 6 of 6 folders stayed. The preload runs once for each test file there, and only in the workers.

**Decided by:** cmod's orchestrator.

## Why

Every agent's Bun program that starts below that folder does a tenth of the work.

## Goal

none

## Current state

The suite and a single test file leave folders behind, and the folder grows with each run.

## Solution

A test run gets one folder. Whoever starts the run makes it, gives it to every test as `TMPDIR`, and starts the shell that deletes it when the run ends in any way. A picture of a preview and the files of a dry run go at the first such call a day later.

## User's perspective

- **An agent that runs cmod's tests** runs the same commands as today.
- **An agent that previews a page** still finds its picture where the command says, for a day.

## UX

none

## Architecture

```text
bun run test in cli
+ └── tests/run-folder.ts          makes /tmp/cmod-tests-<random>/, sets TMPDIR to it
+     ├── the run's shell          waits for the end of the run, stops what still runs in the folder, deletes it
      └── bun test --parallel
          └── a worker
              └── test-home.ts     finds TMPDIR is a run's folder, and makes its home in it
-             └── a shell for each worker, and cmod-run-<pid>.homes

bun test <one file>, in cli, core, and the root
  └── test-home.ts                 finds no run's folder, so it makes one the same way
+     └── the run's shell
```

- One function in `cli/tests/run-folder.ts` makes the folder and starts the shell. The `test` script of `cli/package.json` calls it before `bun test`, and `test-home.ts` calls it when `TMPDIR` is no run's folder yet. `TMPDIR` is set in `process.env` and with `setenv`, as `test-home.ts` sets `HOME`.
- **The folder is in `/tmp`, never in the Mac's own temporary folder.** A socket's path may hold 103 characters on a Mac. `serve.sock` in a test home has 102 today, so one more folder there would break every test that starts `cmod serve`. From `/tmp` it has 82.
- The shell is today's `cleansUpEndedRun`. It looks for the run's folder in the environment of each program, where it now looks for each listed home. `cmod-run-<pid>.homes` goes.
- `deleteTemporaryHomes` stays, because it fails a test file whose programs still run after it.
- A delete at the end of a test whose only job was to clean up goes, where the build touches that test anyway.
- `cmod artifacts preview` and `cmod publish` first delete the folders of their own kind that are older than a day.
- `cmod artifacts preview` makes a `browser` folder inside its own folder and gives it to agent-browser as `MAC_CHROMIUM_TMPDIR`, the variable Chrome on a Mac reads. It deletes `browser` with the page once the browser is closed, because Chrome leaves its folder there too. The folder has to exist first, or Chrome does not start. The preview sets it and not the test setup, because people run the preview outside tests.

1. **One Precedent?** Yes, constructor's test run folder: a run has one folder, handed to it as `TMPDIR`, and the run deletes it. constructor's next run deletes the folder of a killed one. Here the shell cmod already has does that at once.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a run knows when it ends, and a test that is stopped does not. So the run owns the files.
4. **Does today's code support it?** Yes. The shell and the preload exist.
5. **One call for each action?** Yes. No call is added.

The run adds one small process and one delete at its end. It takes away one shell for each worker.

### Decision

none

## The program, `cli`

### Capabilities

No line changes.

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

No call or type changes for a mod or an app.

### Depends on

As today.

## Related work

Decisions: [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes.
Designs: none
Other projects: none

## Overlaps

none

## Verification

`test-run.test.ts` in `cli`, each new case red first, with a `TMPDIR` of its own for the run it starts:

- A suite of several files run through the `test` script leaves nothing there and nothing in `/tmp`, and no program of it still runs.
- The same suite stopped with SIGTERM halfway, and killed with SIGKILL, leaves nothing.
- One test file run alone leaves nothing, from `cli` and from `core`.
- A preview and a dry run delete a folder of their kind that is two days old, and keep one that is an hour old.
- A preview starts its browser with `MAC_CHROMIUM_TMPDIR` set to a folder that exists, and leaves only the picture in its own folder.

One real preview on the MacBook adds no `com.google.chrome.for.testing.` folder to the Mac's temporary folder.

The whole suites run on GitHub.

## Done when

- Those tests pass on GitHub.
- The whole `cli` suite run once on GitHub, then `ls` of its temporary folder and of `/tmp`, shows no entry of cmod's tests.
- On Jordan's MacBook no entry that cmod's tests, previews, or publishes made is older than a day.

## Revisions

- 1: the first.
- 2: a preview keeps Chrome's folder inside its own and deletes it. dotfiles found that Chrome ignores `TMPDIR`.
