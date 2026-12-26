# What a commit or a task cost is worked out once, whole and fast

## Request

> in that dashboard we want to track our stats similar to how the php# session is tracking them - time/tokens per commit and task
> <cite>Jordan, 12-17</cite>

- "time/tokens per commit and task": one row for each, whole, that every app draws as it is.

> wait, our summaries shouldn't be logged, that makes no sense.
> <cite>Jordan, 12-24</cite>

- "our summaries shouldn't be logged": cmod records no request a mod makes, and deletes the ones it holds. So they are in no task, no commit, no agent, no project, and no day.

## Related requests

> No. Cmod is a MOD MANAGER. It's becoming a god project & putting even MORE there is stupid.
> <cite>Jordan, 12-24</cite>

This design adds no command, no store, and no Capability, and stores about a fifth of today's requests.

## Problem

Jordan reads on a project's Overview what each commit and finished task took. The numbers are wrong for some, and they come late.

- **Summaries are in them.** One task read 280.0M tokens for 12 hours, and 268.9M of them were summaries of total recall. In every sum of two days they are 428,000 of 524,000 requests.
- **A commit is in several rows.** That was so for 14 of 80 commits, so each app adds the rows up by rules of its own.
- **Work is missing, and nothing says so.** Two releases of the browser app have no row. Their agent held the claims for 6 and 5 minutes and used 1.5M and 1.8M tokens, all in turns whose prompts named another thread. cmod 36.1.0 has a row of 3.5M, and its agent used 32.6M more while it held the claim. Turns whose prompts name several threads count to `several`, which holds 65,000 requests of the last two days.
- **It is slow.** On 25 December, two days by task took 98 s, and 44 s the second time. One task alone took 87 s. A call ends at 30 s.

### Cause

Each read works out again what never changes. It has three parts:

- **The replies telemetry missed.** `missedBy` in `cli/src/telemetry.ts` reads every reply and every request of the window, matches them, and reads each session's prompts from the index to find the turns.
- **The turn of each request.** `label` finds it at the read, so the first read after a quiet day labels 120,000 rows.
- **Every request of the window** is read into the program, also for one task.

With it taken away: the rows of one task, read by their index alone, took under 1 ms on the same records, and their sum 5 ms.
With it back: the sum of that task through cmod took 87 s.

The wrong numbers come from `labelOf` in `cli/src/costs.ts`, which gives one label to a turn of several tasks, and from grouping by the set of a turn's commits.

## Why

Jordan sees what a piece of work took, and can trust it. An agent that asks gets the same answer.

## Goal

none

## Current state

The Overview and Herdr each add up rows by their own copy of the rules, and the command gives a third answer.

## Solution

cmod keeps each request with its turn when it arrives, and each turn with its tasks and commits. A sum only adds up rows. A row of a commit or a task holds the work that was for it alone. Beside it stands what it shares with others, and for a task also the work its agent did while it held the task, which counts elsewhere. A request a mod makes is not recorded.

## User's perspective

- **Jordan** sees each commit and task once. Where the cost is shared, the app can say with which. Where work is left out, the app can say how much.
- **An app** draws a row as it comes, with no rule of its own.
- **An agent** reads the same numbers from `cmod telemetry sum`.
- What they give up: what a mod's own requests to a model cost.

## UX

none. The two Overviews change in their own projects.

## Architecture

```text
  a request arrives ──> `requests`, with the id of its turn
  a reply telemetry missed, 10 minutes old ──> `requests`, marked missing
  a mod's own request ──> not kept
  a turn ──> `turns`, once: its session and start
                └─> `turn_tasks`, one row for each task its prompts name, as today
  a commit ──> `commits`: its first hash, its hash now, its session, its time
                └─> `turn_commits`, one row for each turn that made it
  a rebase ──> the hash now, in the same row of `commits`
  a read ──> the turns of the task or the commit ──> add up their requests
```

- **`requests`** loses `tasks` and `turnSession`, `turnAt`, and gains `turn`. It is indexed by `turn`, so one task or commit reads only its own rows.
- **What a task leaves out:** the Board keeps when an agent claimed a task, and when the claim ended. The turns that agent ran in between, and whose prompts do not name the task, are the row's `leftOut`. They are counted apart, never in the task's own numbers, because an agent holds several claims at once and nothing tells which one a turn was for. A task with no turn of its own has a row too, with zeros and its `leftOut`.
- **A commit's turns** are the ones of its session since the commit before it that are for the same tasks, as today. They are tied when the commit is recorded, by the commit's row and never by its hash or a time a reader gives.
- **A rebase** gives a commit a new hash and a new time. git tells cmod both hashes, and cmod changes the hash in the commit's row. Its first time and its turns stay, so its whole cost stays. Two commits joined into one end on the same hash, and the row of that hash holds the turns of both.
- **A named commit or task is whole.** `since` and `until` pick which commits a list holds, by their first time, and never cut the turns of one.
- **When it is worked out:** in one pass over the turns that changed, after telemetry was taken in and the index read the new prompts. A read waits for no pass.
- **A missed reply** gets its row once it is 10 minutes old, when telemetry can no longer bring its request. If that request comes after all, it takes the row's place.
- **Two commits of one turn** each hold that turn as `shared`, so nobody adds it twice.
- **A mod's request** is told by the harness adapter, which knows its source. `translate` answers it with the new kind `mod`, and cmod then keeps neither the request nor its trace. Every other request stays and counts, also what a web search reads for a task. This is the one ask to the project of the Claude Code adapter, and this build waits for it.
- **The records of today** get their turns and commits once, in steps of 5,000 rows, while cmod runs. The same steps ask the adapter again for each request of the kind `other`, and delete the ones a mod made with their traces. Until a day is done, a sum over it reads the old columns.

1. **One Precedent?** Yes, AWS Cost Explorer with cost allocation tags: each line of usage gets its tags once, when it is stored, a report only adds lines up, and a shared cost is shown apart.
2. **Do the Modules' Precedents still hold?** Yes. Decision 0006 stays: OpenTelemetry brings the requests.
3. **First principles:** which requests, which turn made each, and which tasks and commits a turn was for. Each is stored once. The sums are worked out.
4. **Does today's Architecture support it?** No. It stores the request and works out the rest at the read. This moves that work to where the facts arrive.
5. **One call for each action?** Yes, `sum` alone.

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
  telemetry.query(filter, options)      -> the traces and events of sessions
  telemetry.onChange(listener)          -> hears that a session's costs changed
~ telemetry.sum(filter, { by, on })     -> one row for each group
      a row holds what it holds today, and:
+     shared: { with, costUsd, input, output, cacheRead, cacheCreation, requests, activeMs }
+       in a row of one commit or one task: the work it shares with others,
+       which is in none of the row's own numbers. `with` names the others.
+     leftOut: { costUsd, input, output, cacheRead, cacheCreation, requests, activeMs }
+       in a row of one task: what its agent did while it held the task,
+       in turns that name it nowhere.
~ Request.kind                          -> 'turn', 'subagent', 'compaction', 'other', and 'mod'
+       a request of the kind `mod` is not recorded
```

### Depends on

As today.

## The cmod program, `cli`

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

`cmod telemetry sum` prints the shared part under its row: "+ 2.1M tokens shared with" and the others' names, and "+ 32.6M tokens left out, while its agent held it". Its flags stay.

### Depends on

As today.

## Related work

Decisions: [0006](../../architecture/decisions/0006-opentelemetry-carries-what-a-session-costs.md), which this keeps.
Designs: none

## Overlaps

The Overview of the browser app and Herdr's `costsOf` hold copies of these rules. cmod owns them, and both drop theirs. When the project for insight into agents exists, the repaired sum moves there with the rest of the telemetry.

## Verification

In `cli/tests/telemetry.test.ts`, each red first:

- A turn whose prompt names one task: its row holds the turn, and `shared` is absent.
- A turn whose prompt names two tasks: each row's own numbers are 0, and each `shared` holds the turn and names the other.
- A task its agent claimed, with one turn that names it and two that do not before the claim ends: the row holds the first, and `leftOut` the two. A turn before the claim and one after it are in neither.
- A task no prompt names, claimed for one turn: a row with zeros and that turn in `leftOut`.
- A commit made over two turns is one row with both. Two commits of one turn are two rows that share it.
- A commit rebased twice: the sum of its newest hash holds the turns before the first rebase, also with a `since` after them.
- Two commits joined into one: one row with the turns of both.
- A request of the kind `mod` is in no sum, and its trace is not in `query`. A web search's request is in its task.
- A reply with no request has its row after 10 minutes, once, also after a second pass. Its late request takes its place.
- A sum of one task reads no reply and no prompt.

On a copy of Jordan's records, at a load of about 100: the sums of eight commits and six tasks, asked at the same time, answer within 1 s. The sum of two days by task answers within 5 s.

## Done when

- Those tests pass on GitHub, and the two times hold on the copy.
- After the release, `cmod telemetry sum --by task --task <id>` answers within a second on Jordan's Mac for a task of today, with no summaries in it. The sum by task shows the release of cmod 36.1.0 with what it left out.

## Revisions

- 2: a task's row says what it left out, a commit keeps its cost through a rebase, and a mod's requests are not recorded, in place of the kind `other` leaving the tasks. Refused in 1: a small number that looked whole, no tie for a rebased commit, and summaries still in the cost of a day.
- 1: the first.
