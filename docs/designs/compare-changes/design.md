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

It works on past changes, and says how good a guess each number is.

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
- He sees what woke an agent, and never blames a change for agents that didn't run it.
- He gives up nothing. Changes the same agents ran in the same hours share one answer.

## UX

1. He opens Usage, then Changes. One line shows what all agents cost an hour, another what a finished task cost, with a mark for each change.
2. The first line jumps at 01:00. He presses there, and gets the 4 changes of that hour.
3. He opens the one on the inbox. Jarvis rose most: $2.57 to $6.13 for each finished task. $2.10 of it came from posts that don't tag it. None of Jarvis's 23 moves before was as big, and about one agent does that in any hours, so this is where to look.
4. He takes it back, and opens the change that did. Jarvis fell to $1.98, which confirms it.

Datadog marks each deploy on a graph this way. [The page's `UX.md`](ux.md) holds every interaction.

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

### What a comparison says

[The rule](rule.md) says which turns count, and what each number means:

- **Only agents that ran the change count,** from the turn that first ran it. A turn with no record counts by its time, and the answer says how many there are.
- **Every number is for each task finished in those hours,** so a busy day moves none of them.
- **Each cost says how many of its own moves before were as big,** and the answer says how many agents reach 0 by chance. A 0 says where to look.
- **The proof is to take the change back and compare again.**

### What is stored

```diff
  requests   one row for each model request
+   device, agent, project, start, startedBy
+ loads      one row for each instruction, mod, and program a session ran
+   session, device, at, name, version    a text's hash, or a release
```

The index of the conversations fills `loads`, also for past sessions, and the harness's adapter says which lines are loads. cmod records an agent's own file and roles when it puts them in the prompt. `start` is a post that tags the agent, one that doesn't, a task event, a session, a command, a schedule, or a person.

A row is sent until the gateway confirms it, and its key lets it count only once. None holds an email address or prompt text. While devbox is off, `sum` and `compare` answer from this computer and name the missing ones. The setting `telemetry.gateway` names devbox.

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
  - A person can close any thread, as completed or as not planned, and open it again.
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

## The web app, `cmod-web-ui`

### Capabilities

```diff
  - A person opens one address on this computer, or on their tailnet from any device, phone included, and runs every Claude Code session of every machine from it.
  - A person sees the sessions that need them pinned on top, and every other running session under its project, with a mark for working and for an unread reply. They move with j and k, and mark a reply read with e or unread with u.
  - A person can sign in to the web app once in each browser. (not built)
  - A person opens any channel, thread, session, page, or mod with cmd+K.
  - A person runs a command with cmd+K, each argument picked in place, and several in one go.
  - A person reads a session's conversation back to its first turn, sends it a prompt, and stops its turn.
  - A person links to any place in the web app, down to one message, and a refresh keeps them there.
  - A person answers what a session waits on, a permission or a question in its terminal, with one click on its choices.
  - A person switches the role a session works in.
  - A person starts a session as any agent a folder has, on any machine, with a prompt.
  - A person sees in the sidebar that a new version of the web app is ready, and takes it with one press.
  - A person can see on every screen that the page has stopped updating, and have it try again.
  - A person gets a browser notification when a session starts to need them.
  - A person sees the account pool's week, each account with its pace, refill, and actions, the weekly resets, and the cost by period, on one Usage page.
+ - A person sees what agents cost over time with each change to them marked, and compares agents before and after a change.
  - A person turns each of our mods on or off, removes it, and sets its options in Settings.
  - A person reads the Log of every mod's failures and warnings, filtered by mod, and copies one.
  - A person reads the Board as Slack: channels in sections, each a stream of threads, a thread beside it, and a composer that posts with Return.
  - A person creates, renames, archives, and deletes channels, and saves a filter of channels and labels as a dynamic channel every Board client lists.
  - A person types / in any message box to find any Skill the agent it goes to can run, and sends it as one.
  - A person types # in a message to the Board to pick the hashtag that says what it is.
  - A person finds what they pick most and latest first in the @, /, and # menus, on every device.
  - A person filters any channel for a moment, with finished work hidden until they show it. (to remove)
  - A person filters any channel for a moment. (not built)
  - A person closes any thread, as completed or as not planned, and opens it again. (not built)
  - A person reads a channel's open threads and its closed threads apart. (not built)
  - A person can arrange the channels of the Board and the projects of Agents in sections, and every machine shows the same layout.
  - A person opens a file a post or a reply links in a file preview beside it, from whichever machine holds it.
  - A person reads what an edited post said before, and what each edit changed.
  - A person reads one time the same way in every app, and opens its date and clock time from the label.
  - A person sees who is typing in a thread, and which agent is thinking in it.
  - A person reads a thread as its main replies, with each reply's own replies nested under it.
  - A person folds and opens any discussion in a thread, and finds agents' discussions folded.
  - A person answers a Proposal, a Question, or Options with one press or one key, or types a reply as always.
  - A person selects any text of a post in a thread, and quotes it in their reply, as many parts as they answer.
  - A person swipes a post to reply to it.
  - A person reacts to a message, replies in its thread or right under it, marks it unread, or has it come back later.
  - A person sees what needs their answer above everything else unread, and answers one and gets the next, from the keyboard or the phone.
  - A person gets a row in Activity only when an agent asks or tags them, or a thread they follow has a new reply, and it stays until they mark it Done or snooze it.
  - A person sees in an Activity row what its post is, a Proposal, a Question, Options, an Answer, or a Report, and its thread's stage, due date, verdict, and goal.
  - A person sees the result of every press at once, and a press the server refuses goes back and says why.
  - A person finds the thread they just had open when they go back to Activity on the phone.
  - A person undoes a snooze.
  - A person sets what a thread notifies them about: all messages, only @mentions, or nothing.
  - A person saves a thread for later, snoozes it, or marks it Done until it needs them again.
  - A person opens a project's Overview: agents running, tokens per minute and per hour, open tasks, goals, and the newest commits across its checkouts, the same numbers Herdr's Overview shows.
  - A person opens a project's Board: its tasks in one column per stage, each with who holds it, what it waits on, and its age, and the past day's finished tasks in Done.
  - A person sees each project's roles and the role each session works in.
  - A person sees every machine anyhost joined, adds one from the tailnet, by ssh, or with an invite link, removes one, and moves a session to another.
```

### Precedent

T3 Code's web app. Deviation: Changes copies Datadog's graphs with a mark for each deploy, because T3 Code's Usage page has no changes.

### API

```diff
  - `cmod-web-ui serve`: the program cmod runs as the mod's service, serving the app at 127.0.0.1:47380 and https://macbook.tailac0786.ts.net.
  - `cmod/Opener`: opens a thread, channel, or project reference in the app, as the link Claude Code and Herdr follow.
  - `cmod-web-ui/Files`: reads one text file of its machine, from inside a git checkout, for the file preview of the app on another machine.
```

The page only draws what `sum`, `changes`, and `compare` answer.

### Depends on

cmod serve, now also `cmod/Telemetry`, anyhost, oneclaude, and roles.

## Related work

- [The telemetry plan](../../plans/systems/telemetry.md): its numbers move to one computer.
- [Decision 0006](../../architecture/decisions/0006-opentelemetry-carries-what-a-session-costs.md) stays.
- [Role settings](../role-settings/design.md): `telemetry.keep` also prunes the gateway.
- [The trial](trial.md): the rule, run on four real changes.

## Overlaps

What a change did is worked out by cmod alone.

## Plan

1. `loads` and `start`: he sums what started the work.
2. `changes` and `compare`: he compares a change on one computer.
3. The gateway: every computer counts, also one that is off.
4. The page in the web app.

## Verification

Red first, in `cli/tests/costs.test.ts`:

- Two sessions in one minute, on the old and the new text, count on two sides, and one that loads a new release midway is split there.
- One agent's file changes while another agent finishes tasks: no number holds the other one.
- A turn with no record splits by time.
- Twice the work at the same cost for each task moves no number.
- A rise larger than every step before says 0 as big, a smaller one counts them, and fewer than 10 steps give no count.
- A post with a tag, one without, and a person are three starts.
- 100 requests while the gateway is stopped are there once after it starts.

## Done when

- `cmod telemetry compare e3af4b2 --until 3e2b4a6` says $2.57 and $6.13 for Jarvis, with 0 of 23 moves as big, in under 1 s, and the same on the Mac Studio.
- `cmod telemetry compare 3e2b4a6` shows Jarvis's cost falling back.
- The same for `efbd3ae` and `65a8746`, two Skills changed within 20 minutes, leaves out the agents that used neither, and says that the history is too short to count.
- On a Mac and a phone, the page opens the inbox change from its mark, with the command's numbers.
- `cmod telemetry sum --by device` here holds the Mac Studio's sessions while it is off.
- `cmod serve` is never more than 100 ms late while `sum` runs.

## Revisions

- 6: numbers for each finished task, how often a cost moves as much by itself, and how many agents do by chance. The page. Jarvis refused 5 for calling a busy day the effect of a change, and for leaving out the page.
- 5: only agents that ran the change count. Jarvis refused 4 for counting the others.
- 4: what is usual.
- 3: a finished task carries all the money. Refused before: a part of it was hidden.
- 2: numbers for each finished task, which were missing.
