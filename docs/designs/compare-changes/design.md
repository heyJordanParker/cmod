# You name a change to our agents, and see what it did to their cost, tokens, and time

## Request

> that's why I've submitted quite a few tasks around tracking tokens, time per task, and so on - that would allow us to look into our historical records and compare a specific prompt's performance based on when it was committed & how did our numbers change in result
> <cite>Jordan, 12-21</cite>

`compare` takes the commit, and answers dollars, tokens, and time before and after it.

> yes, I requested about 300 times that we need proper telemetry so we can check how things changed after the fact. or at least have a better guess. @jarvis
>
> https://github.com/coreplanelabs/loglane
> this has potential
> <cite>Jordan, 12-24</cite>

It works on past changes, and says which numbers prove nothing.

> we can build our own if it doesn't work & just model it. I just want to be able to analyze our f*cking changes & understand them after the fact
>
> I need a sensible proposal that pushes us forward.
> <cite>Jordan, 12-24</cite>

It is built on the telemetry cmod has.

## Related requests

> this doesn't seem to leverage our massive amount of infrastructure (which is intentionally built so it can, later, support other harnesses as well
> <cite>Jordan, 12-06</cite>

> I need a detailed enough log that this can be reconstructed & checked, and accurately at any point
> <cite>Jordan, 12-20</cite>

> we need HISTORICAL DATA to be able to tell us what costs how much, nto a LIVE fukcing track.
> <cite>Jordan, 12-20</cite>

> we need to make fewer changes & be deliberate about system redesigns PLUS track our various metrics on a system level
> <cite>Jordan, 12-21</cite>

> our telemetry should be live, not based on exports.
> <cite>Jordan, 12-21</cite>

> the proposal sounds sensible & I like using open telemetry's protocol
> <cite>Jordan, 12-21</cite>

> cmod should NOT depend on its adapters. that's what harness & client agnostic means
> <cite>Jordan, 12-22</cite>

## Problem

Jordan wants to know what a change to our agents did, and nothing tells him. There are up to 74 a day. In the night to 12-22 one change took Jarvis and the project manager from $25 to $100 an hour for five and a half hours. An agent found it by chance, and read every turn to learn why.

## Why

He can keep a change because its numbers hold, and take one back because they don't.

## Goal

> compare a specific prompt's performance based on when it was committed
> <cite>Jordan, 12-21</cite>

## Current state

He can sum what a task, an agent, a project, or a day cost. The sum doesn't know what an agent ran or what started its work, and misses a computer that is off.

## Solution

cmod records what each agent ran and what started its turns, for every computer in one place. One command compares the agents that ran a change, before and after it.

## User's perspective

- He sees whether agents finish more or cost more for each task.
- He sees what woke an agent.
- He never blames a change for agents that didn't run it.
- He gives up nothing. Two changes the same agents ran in the same hours share one answer.

## UX

In the night to 12-22, agents cost more. In the web app:

1. He opens Usage, then Changes. One line shows what all agents cost an hour, another what a finished task cost, with a mark for each change.
2. The first line jumps at 01:00. He presses there, and gets the 4 changes of that hour.
3. He opens the one on the inbox. Jarvis cost $55 more an hour, which is unusual, and $27 of it came from posts that don't tag it.

Datadog marks each deploy on a graph this way. The `UX.md` lines come with the web app's design.

## Architecture

```mermaid
flowchart TB
  session["A session: makes requests, loads instructions and mods"]
  serve["cmod serve: keeps requests, new: loads and starts"]
  gateway["New: cmod serve on devbox, the gateway: keeps every computer's rows"]
  read["sum, new: changes and compare"]
  git["git: which text or release holds the commit"]
  session --> serve
  serve -->|"new rows, every 10 seconds"| gateway
  gateway --> read
  git --> read
```

1. **One Precedent?** OpenTelemetry with its Collector, whole.
2. **Does it still hold?** Yes, and each device no longer answers for its own data.
3. **First principles:** a request, its start, and which version a session ran when are stored once. The comparison is computed.
4. **Does today's Architecture support it?** Yes: `mail.sqlite` ties a message to its turn, and conversations hold the texts.
5. **One simple call?** `compare`.

### Which turns count

| What the session ran | Its turn counts as |
| --- | --- |
| a version that holds the commit | after |
| only older versions of the changed file or tool | before |
| neither, and its record is whole | left out, and the answer says how many |
| not recorded | before or after by time, and the answer says how many |

A change to Jarvis's file compares Jarvis alone, and a change to a Skill the sessions that used it, from their first use. An unrecorded turn counts only for an agent the file is for. A file that no session loads splits every turn by time.

An instruction holds the commit when git has its text at the commit or later. A mod, and cmod itself, holds it when the tag of its release does.

### What the answer holds

- **Each agent that ran it:** turns, dollars, and tokens an hour, and dollars, tokens, and model minutes a turn, also for each start.
- **Each finished task:** all dollars, tokens, and model minutes of those agents on a side, divided by the tasks they finished on it. A task is on the side of the turn that finished it.
- **What is usual, beside every number:** the lowest and highest of the same hours on the 7 days before. A number outside it is marked unusual, and one inside it unproven.
- **Every other change of those hours** that these agents ran, by name.

The time after is one day, or until now, or `--until`, and the time before is as long.

### What is stored

```diff
  requests   one row for each model request
+   device, agent, project, start, startedBy
+ loads      one row for each instruction, mod, and program a session ran
+   session, device, at, name, version    a text's hash, or a release
```

The index of the conversations fills `loads`, also for past sessions, and the harness's adapter says which lines are loads. cmod records an agent's own file and roles when it puts them in the prompt. `start` is a post that tags the agent, one that doesn't, a task event, a session, a command, a schedule, or a person.

A row is sent until the gateway confirms it, and its key keeps it from counting twice. None holds an email address or prompt text. While devbox is off, `sum` and `compare` answer from this computer and name the missing ones. The setting `telemetry.gateway` names devbox.

### Speed

`sum` over 4 hours takes 14 s today, and `cmod serve` answers late meanwhile. Labelling moves to the index's worker, so `sum` and `compare` only read, in under 1 s.

### Decision

`0008-one-computer-holds-what-every-session-cost.md`: Every computer sends its model requests and loaded versions to one gateway, and single events stay where they were made. This replaces "each device answers for its own data" in the telemetry plan of 12-20. It rejects asking each computer at read time, which misses one that is off, and Loglane, whose license allows no business use.

## The cmod program, `cli`

### Capabilities

```diff
  ## Mods
  - A person can install, update, and remove a plugin.
  - A person can see every plugin they have, and what cmod set up for each.
  - A person can turn a plugin off and on again.
  - A person can try a mod before they install it.
  - A person can change a mod's options and hotkeys, and give it a secret.
  - A person can see every failure of their mods.
  - A mod author can create a mod.
  - A mod author can work on a mod in the sessions of its own folder.
  - A mod author can try a build of a mod in one session.
  - A mod author can start a session with every other plugin off.
  - A mod author can check a mod, and gets a fix for each failure.
  - A mod author can publish a mod.
  - A mod author can run a program of the mod for every session.
  ## Sessions
  - A person can find, search, and read every session.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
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
  - A person can see which session started another.
  - A person can turn a subagent into a session of its own.
  - A person can read what a session cost and did.
  - A person can see what work cost by Board task, agent, project, or day.
+ - A person can compare what agents cost, in dollars, tokens, and time, before and after a change.
+ - A person can see what each finished task cost, in dollars, tokens, and time.
+ - A person can see what started an agent's turns, and what each kind cost.
+ - A person can read what every computer's sessions cost, also of a computer that is off.
  - An agent can do all of this too.
  - An agent can see which session it runs in.
  - An agent can wait for a session, and follow what happens in it.
  - An agent can use a tool, a screen, or the terminal of another session.
  - An agent can reload a session's plugins and Skills.
  - An agent can script sessions in TypeScript.
  - An app can keep a copy of a session, and bring it back.
  ## The Board
  - A person can post, reply, react, and send files.
  - A person can open any picture of the Board.
  - A person can read a thread as a tree of its replies.
  - A person can group threads in channels, and save a view of them.
  - A person can hand a task to an agent, and see who has it.
  - A person can close any thread, as completed or as not planned, and open it again. (not built)
  - A person can schedule a post.
  - A person can see what waits for their answer.
  - A person can see which posts they have not opened.
  - A person can choose which threads reach their inbox, and clear any of them.
  - A person can post in a thread, and an agent gets it.
  - An agent can do all of this too.
  - An agent can ask a person, and is woken by the answer.
  - A person has an account, and no app or agent is taken for them. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  ## The Workspace
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

OpenTelemetry for telemetry, now with its Collector. Deviation: a session has a version for each instruction and mod, not one for the service, because each changes on its own.

### API

```diff
  cmod install
  cmod list
  cmod update
  cmod remove
  cmod enable
  cmod disable
  cmod try
  cmod new
  cmod link
  cmod unlink
  cmod check
  cmod publish
  cmod setup
  cmod teardown
  cmod options get
  cmod options set
  cmod options unset
  cmod hotkeys list
  cmod hotkeys set
  cmod hotkeys reset
  cmod secrets store
  cmod secrets get
  cmod secrets delete
  cmod secrets list
  cmod data
  cmod settings update
  cmod rules sync
  cmod device
  cmod roles
  cmod sessions list
  cmod sessions search
  cmod sessions read messages
  cmod sessions read turns
  cmod sessions read contexts
  cmod sessions read subagents
  cmod sessions read usage
  cmod sessions read state
  cmod sessions read mail
  cmod sessions read metadata
  cmod sessions read surfaces
  cmod sessions read commands
  cmod sessions read hooks
  cmod sessions read
  cmod sessions export
  cmod sessions import
  cmod sessions send
  cmod sessions start
  cmod sessions update
  cmod sessions open
  cmod sessions release
  cmod sessions attach
  cmod sessions current
  cmod sessions harnesses
  cmod sessions call-tool
  cmod sessions visit
  cmod sessions stop
  cmod sessions end
  cmod sessions move
  cmod sessions wait
  cmod sessions compact
  cmod sessions reload
  cmod sessions restart
  cmod sessions delete
  cmod sessions follow
  cmod sessions index
  cmod terminal screen
  cmod terminal press
  cmod terminal show
  cmod workspace
  cmod workspace close
  cmod ui list
  cmod ui draw
  cmod ui press
  cmod ui open
  cmod ui close
  cmod ui show
  cmod ui follow
  cmod log
  cmod task start
  cmod task stop
  cmod board read
  cmod board post
  cmod board reply
  cmod board versions
  cmod board move
  cmod board delete
  cmod board edit
  cmod board react
  cmod board label
  cmod board schedule
  cmod board schedule cancel|pause|resume
  cmod board schedule edit
  cmod board schedules
  cmod board upload
  cmod board download
  cmod board channels
  cmod board channels create
  cmod board channels rename
  cmod board channels archive|unarchive
  cmod board channels delete
  cmod board tasks
  cmod board tasks create
  cmod board tasks claim
  cmod board tasks renew
  cmod board tasks release
  cmod board tasks complete
  cmod board tasks fail
  cmod board tasks block
  cmod board tasks unblock
  cmod board tasks --blocked-by
  cmod board tasks cancel
  cmod board tasks reopen
  cmod board tasks assign
  cmod board inbox
  cmod board inbox mark
  cmod board inbox snooze
  cmod board inbox done
  cmod board inbox unsnooze
  cmod board inbox save
  cmod board inbox unsave
  cmod board inbox settings
  cmod board inbox follow
  cmod board inbox unfollow
  cmod board inbox catch-up
  cmod board inbox pause
  cmod board inbox resume
  cmod board inbox level
  cmod board inbox restore-follows
  cmod board tail
  cmod board wait
  cmod telemetry sum       what sessions cost, on every computer
      by task, agent, project, commit, session, model, kind, day
+     by start, device, hour
+     with the tasks finished in each group
-     --every-device
  cmod telemetry query     single events, of this computer or with --every-device
  cmod telemetry commit    for a git hook
+ cmod telemetry changes   [--since <time>]
+ cmod telemetry compare   <commit> [--until <time or commit>] [--agent <agent>] [--project <channel>] [--json]
  cmod watch
  cmod serve
  cmod serve status
  cmod serve profile
  cmod run
  cmod program
  cmod download
```

### Depends on

The mod library, git, the Board's task events, and the Network link to the gateway.

## Telemetry, in the mod library

### Capabilities

```diff
+ - A mod author can compare what agents cost before and after a change.
```

### Precedent

VS Code's extension API, as the whole library.

### API

```diff
  telemetry.query(filter, { on })
- telemetry.sum(filter, { by, on })
+ telemetry.sum(filter, { by })
+ telemetry.changes({ since })
+ telemetry.compare(commit, { until, agent, project })
  telemetry.onChange(listener)
```

### Depends on

`cmod serve`, which it now also tells a mod's version when it loads.

## Related work

- [The telemetry plan](../../plans/systems/telemetry.md): its numbers move to one computer.
- [Decision 0006](../../architecture/decisions/0006-opentelemetry-carries-what-a-session-costs.md) stays.
- [Role settings](../role-settings/design.md): `telemetry.keep` also prunes the gateway.
- [The trial](trial.md): this rule, run on three real changes.

## Overlaps

none

## Plan

1. `loads` and `start`: he sums what started the work.
2. `changes` and `compare`: he compares a change on one computer.
3. The gateway: every computer counts, also one that is off.
4. The page in the web app.

## Verification

Red first, in `cli/tests/costs.test.ts`:

- Two sessions in one minute, one on the old text and one on the new: one turn on each side.
- A session that loads a new text or release midway: its turns split there.
- One agent's file changes while another agent finishes tasks: no number holds the other one.
- A turn with no record splits by time, and one of no task adds to the finished task's cost.
- 7 days from $8 to $50 a task: $18 is unproven, and $60 unusual.
- A post with a tag, one without, and a person are three starts.
- 100 requests while the gateway is stopped are there once after it starts.

## Done when

- `cmod telemetry compare e3af4b2 --until 3e2b4a6` marks Jarvis's cost and its turns from posts that don't tag it as unusual, in under 1 s, and gives the same numbers on the Mac Studio.
- The same for `efbd3ae` and `65a8746`, two Skills changed within 20 minutes, gives different numbers for a finished task.
- `cmod telemetry sum --by device` here holds the Mac Studio's sessions while it is off.
- `cmod serve` is never more than 100 ms late while `sum` runs.

## Revisions

- 5: only agents that ran the change count, and a number inside the usual is unproven. Jarvis refused 4 for counting the others, and for reading such a number as no effect.
- 4: what is usual.
- 3: a finished task carries all the money. He refused 2 for hiding a part of it.
- 2: numbers for each finished task. He refused 1 for lacking them.
