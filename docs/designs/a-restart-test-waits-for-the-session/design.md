# The restart tests wait until cmod serve sees the session run

## Request

none. GitHub's runs of `main` on 12-26 at 00:25Z and 08:08Z failed on this test.

## Related requests

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

This changes one test and nothing a person runs. A red `main` stops every push to cmod, so it does not wait for the rewrite.

## Problem

"cmod sessions restart starts a session that ran cd in a shell command in the folder it was last given" sometimes waits its whole 60 s. The run at 08:08Z had no other failure, and the same commit had passed at 08:03Z.

### Cause

1. The test waits for the launch that a restart makes, and no launch comes.
2. `restart` answered `atWake`, which starts nothing, because `runs(session)` in `cli/src/serve.ts` was false.
3. `runs` reads the list of running sessions `cmod serve` last kept. A restart has the records read again first, but it waits at most 1 s for that and then answers from the last list. The test wrote the session's record a moment before, and `cmod serve` had not read it within that second.

**Root cause:** the decision that the test calls `restart` right after it writes the record, with nothing that says `cmod serve` has read it.

**Also causes:** the restart cases of the three other ways a session moved, which share this code. All four timed out in the run at 00:25Z, where five other tests failed too.

**Proof:** with the read of the records slowed to 1.5 s, the restart answered `atWake` and the test timed out at 60,002 ms. With the wait for `isRunning`, all 4 restart cases passed under the same slow read.

**Decided by:** cmod's orchestrator.

## Why

An agent that pushes to cmod gets a red run only for a real fault.

## Goal

none

## Current state

The test passes when `cmod serve` happens to read the record in time.

## Solution

After the test writes the record, it asks for the session until `cmod serve` says it runs, and only then restarts it. The same file already waits like this for a session that stops.

## User's perspective

- **An agent that pushes to cmod** sees this test pass each time.

## UX

none

## Architecture

```text
serve-restart.test.ts, way 'restart'
  writes .claude/sessions/3.json
+ asks cmod/Sessions.session until isRunning is true      that call reads the records again
  calls restart, and waits for the launch
```

- `cmod serve` stays as it is. A person's restart of a session that `cmod serve` has not seen yet is a session that started in the last moments, and nobody has hit that.
- No limit gets longer.

1. **One Precedent?** Yes, the wait for `isRunning` already in this file.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a test that needs a state waits for that state.
4. **Does today's code support it?** Yes. `session` reads the records again before it answers.
5. **One call for each action?** Yes. No call is added.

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

- Before the change, a restart called while `cmod serve` has not read the record answers `atWake`, and no launch comes. The build shows that once and keeps no test of it. If it shows something else, the cause is wrong and the thread comes back to design.
- After the change, `serve-restart.test.ts` passes 20 times in a row on GitHub. Run them side by side as jobs of one run on the `land/` branch, and leave that out of the commit for `main`.

## Done when

- Both checks above hold, and the whole suites pass on GitHub.

## Revisions

- 1: the first.
- 2: the builder reproduced the cause. A restart does read the records again, and waits at most 1 s for it.
