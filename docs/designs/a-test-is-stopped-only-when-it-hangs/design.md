# A test of cmod is stopped only when it hangs

## Request

> I want to time everything in processor seconds, not clock seconds.
> <cite>Jordan, 12-26</cite>

- "not clock seconds": no test passes or fails because the computer stood still for a few seconds.

## Related requests

> I do NOT want to hear any more excuses that "the mac is overloaded".
> <cite>Jordan, 12-26</cite>

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

This changes tests and nothing a person runs. They stop a builder's pushes by chance, so they do not wait for the rewrite.

## Problem

Two tests fail by chance. The text index test took 5.6 s once on GitHub and 16 to 28 ms in four other runs. The holder test failed twice on Jordan's MacBook in the first run after a build, once by its time limit and once with exit code 3.

### Cause

1. Bun stops a test after 5 s on the clock, unless its file sets another limit. 56 of the 76 test files of `cli` set 60 s, and the text index test's file sets none.
2. The holder test expects exit code 0 from a stop within 10 s of the start, and a stop answered within 5 s. When the start alone takes 10 s, the holder's wait is over, and it rightly exits with the program's own code, 3.

**Root cause:** the decision that each test file sets its own time limit, so a file that sets none is judged by 5 s on the clock. The holder test adds a clock limit of its own.

**Also causes:** every other file with no limit can fail the same way. An observer test did on 12-17.

**Proof:** the failed run says "this test timed out after 5000ms". The holder's code gives 3 only once its 10 s are over.

**Decided by:** cmod's orchestrator.

## Why

An agent that runs cmod's tests learns whether the code works, and repeats no run.

## Goal

none

## Current state

A test with no limit of its own fails when the computer stands still for 5 s.

## Solution

1. The three test commands give every test one limit of 60 s, which ends only a test that hangs.
2. The holder test expects exit code 0 only while the holder's 10 s are still running, and checks no time.

## User's perspective

- **An agent that runs cmod's tests** gets the same answer on a slow computer as on a fast one.

## UX

none

## Architecture

```text
the test commands of cli, core, and the plugin
+ bun test --timeout 60000

program.test.ts, a service's holder stays after a failed start
  starts the holder, waits for its first failed start, stops it
- expects the stop under 5 s on the clock
+ stopped within 10 s of the holder's start  -> expects exit code 0
+ stopped later, its wait was over           -> expects 0 or the program's own 3
```

- `test.yml` runs core's suite with `bun test`, so it changes to core's test command.
- A file that sets 60 s itself stays as it is, because its limit is the same one.
- `setDefaultTimeout` in the shared setup does not work: in a run of several files, Bun keeps it for the first file only.

1. **One Precedent?** Yes, Bun's own `--timeout`, one limit for a whole run.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a limit on a test exists to end one that hangs.
4. **Does today's code support it?** Yes. I ran the flag over three files, alone and with `--parallel`.
5. **One call for each action?** Yes. Each suite has its one test command.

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
Designs: [a-cleanup-test-reads-no-clock](../a-cleanup-test-reads-no-clock/design.md), which took the clock out of two other tests.
Other projects: none

## Overlaps

none

## Verification

- With a wait of 6 s put into the text index test for one run, it fails on the code of today and passes with the change. The wait is not committed.
- With 11 s put before the holder's program starts, for one run, the holder test passes.
- With the holder's wait after a failed start taken out for one run, the holder test fails.
- The whole suites take no longer than before.

## Done when

- The four checks above hold, and the whole suites pass on GitHub.

## Revisions

- 1: the first.
