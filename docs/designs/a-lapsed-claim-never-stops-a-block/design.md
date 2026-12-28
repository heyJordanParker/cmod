# A thread's owner blocks it after its claim ran out

## Request

> the Board takes a block only from the task's holder, my claim ran out, and a claim needs a due, which this thread may not have while it waits.
> <cite>cmod-web-ui's orchestrator</cite>

- An agent whose claim on its thread ran out blocks that thread `--by` the work it waits for, with no new claim and no due.

## Related requests

none

## Problem

cmod-web-ui waits on another thread for its review. Its claim ran out, so it ran `cmod board tasks block <its thread> --by <the other thread>`, and the Board refused it with `this claim on #<id> is over: claim it again`. A new claim needs a due, which a waiting thread may not carry, so the thread stays ready and unblocked, and every Board walk reads it as idle.

## Why

Every owner of a thread that waits can say on what, and the Board shows it waiting.

## Goal

none

## Current state

`cmod board tasks block` sends the claim the agent kept on its computer as proof whenever that file exists, also after the claim ran out. The Board checks that proof against a claim that is over, and refuses.

## Root cause

1. `block --by` in `cli/src/commands/board.ts` reads `claimOf(first)` and passes it as `proof` to `tasksBlockedBy`.
2. `claimOf` in `cli/src/board/claims.ts` returns the kept file whatever its `until`, and the file stays until a command drops it.
3. `tasksBlockedBy` in `cli/src/board/engine.ts` calls `fenced` for any proof given. `fenced` refuses with `claim_lost` once the claim is over, though `stateNow` reads the task as `ready` then.
4. Without a proof, the same call blocks a ready task, as `cli/tests/board.test.ts` does at line 425. So a lapsed claim stops a block that no claim at all would allow.
5. `tasksBlock`, for a hold on a person, has the same fence.

**Root cause:** the decision that the Board fences a block on any proof it is sent, where a proof means something only while its claim holds the task.

**Proof:** the code above. The stuck thread reads `state ready, claim null, epoch 6`.

**Decided by:** cmod's orchestrator.

## Solution

The Board fences a block only while the task is claimed. A task that is claimed now still needs the proof of its live claim. A task whose claim ran out is ready, and takes a block from its owner as a task with no claim does today, whatever proof comes with it. `tasksBlock` follows the same rule.

The task's assignee holds it through the block, as Jira's assignee stays on a blocked issue. The Board keeps the assignee, `task.for`, on the task today: a block drops only the claim. When the last blocker clears, the Board writes `task.ready` with that assignee, and the inbox hands the assignee the task again, as `cli/tests/board.test.ts` proves at line 2024. A task with no assignee is the one gap: once its block clears, nobody hears it. So a block on a task with no assignee also assigns the task to the agent that blocks it, in the same write.

| Task state | Who holds it | Who writes it | Who hears the block clear |
| --- | --- | --- | --- |
| claimed | the claim's agent, and the assignee | the claim's agent blocks, with the proof of its live claim | the assignee |
| ready, claim ran out | the assignee | the assignee, or any agent, with no proof needed | the assignee |
| ready, no assignee | nobody | any agent, which becomes the assignee | that agent, now the assignee |
| waiting | the assignee | the Board, once a blocker ends, writes `task.ready` | the assignee, through `task.ready` |

## Ways

- Drop the kept file once `until` passes, in `claimOf`: only the `cmod` command gets the fix, and any other client of the Board that sends an old proof is still refused.
- Fence only a live claim, in the engine: every client gets it, and the rule stands in one place. This one.

## User's perspective

- **Every owner of a waiting thread** blocks it in one command after its claim ran out.
- An agent that holds a live claim blocks with it as today, and no agent blocks a thread another agent holds.
- **Every owner whose block clears** gets the thread back in its inbox, ready to claim, also when nobody had assigned it the thread before it blocked it.

## UX

none

## Architecture

```text
tasksBlockedBy and tasksBlock in cli/src/board/engine.ts
- if (proof given) fenced(...) else if (claimed) refuse
+ if (stateNow(task) === 'claimed') proof given ? fenced(...) : refuse
+ write task.assigned { for: acting } beside the block when task.for is null
```

1. **One Precedent?** Yes: Jira and Linear let an issue's assignee mark it blocked at any time.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a claim's proof guards the work of whoever holds the task now. Once nobody holds it, there is nothing to guard.
4. **Does today's code support it?** Yes. `stateNow` already reads a lapsed claim as `ready`.
5. **One call for each action?** Yes.

### Decision

none

### Breadboard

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

No call or type changes.

### Depends on

As today.

## Related work

Decisions: none
Designs: none
Other projects: cmod-web-ui hit it.

## Overlaps

none

## Verification

`cli/tests/board.test.ts`, red first: an agent claims a task, its claim runs out, and `tasksBlockedBy` with that old proof blocks the task. The same for `tasksBlock`. A live claim held by another agent still refuses both.

A second test, red first: an agent blocks a task that has no assignee `--by` another thread. The task reads that agent as its assignee, and once the other thread completes, that agent's inbox holds the task as ready.

## Done when

- Those tests pass on GitHub, and a release holds them.
- An agent that blocks an unassigned task gets it back in its inbox when the block clears, in the test above.
- After the release, cmod-web-ui blocks its waiting review thread `--by` the thread it waits for, with no claim and no due, and the block holds.

## Revisions

- Revision 2: the task's assignee holds it through the block, a block on a task with no assignee assigns it to the agent that blocks it, and a table names who holds, writes, and hears each state. Revision 1 left an unassigned task with nobody to hear its block clear.
- Revision 1: the Board fences a block only while the task is claimed.
