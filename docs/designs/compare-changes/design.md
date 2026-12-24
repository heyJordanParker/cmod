# What a change did to our agents

## Problem

Jordan and his agents change the agents' instructions many times a day, 74 times in one day, and nobody can read afterwards what a change did. One change took Jarvis and the project manager from $28 to $100 an hour for a night, and an agent found it by chance.

> we can build our own if it doesn't work & just model it. I just want to be able to analyze our f*cking changes & understand them after the fact
> <cite>Jordan, 12-24, #th_4rphzgkpn5yi-51n4pj</cite>

Today cmod records each model request with its cost, tokens, and time. Three things are missing:

- which version of its instructions and of each mod the agent ran
- what started the turn, as a thing one can sum by
- one place: each computer has its own file, and one that is off is missing from every answer

## The cmod program, `cli`

### Capabilities

```diff
  ## Sessions
  - A person can read what a session cost and did.
  - A person can see what work cost by Board task, agent, project, or day.
+ - A person can compare what agents cost, in dollars, tokens, and time, before and after a change.
+ - A person can see what each finished task cost, in dollars, tokens, and time.
+ - A person can see what started an agent's turns, and what each kind cost.
+ - A person can read what every computer's sessions cost, also of a computer that is off.
```

### Precedent

**OpenTelemetry**, as today, now with its Collector: an agent on each computer receives, and queues while the gateway is away. One gateway holds what all of them send. The version of what ran is an attribute of each record, as `service.version` is there.

- Deviation: a session has one version for each instruction file and mod it loaded, not one per service <- it loads about 10 files and 6 mods, and each changes on its own.

### API changes

```diff
  cmod telemetry sum      [--by <key>]...    for every computer
-   keys: task, agent, project, commit, session, model, kind, day
+   keys: task, agent, project, commit, session, model, kind, day, start, device, hour
+   with the tasks finished in each group
-   --every-device
  cmod telemetry query    unchanged: single events, of this computer or with --every-device
+ cmod telemetry changes  [--since <time>]   the changes to what agents run, and when
+ cmod telemetry compare  <commit> [--until <time or commit>] [--agent <agent>] [--project <channel>] [--json]

  cmod/Telemetry, and `telemetry` for a mod
    sum(filter, { by })   for every computer
+   changes({ since })
+   compare(commit, filter)
```

`query` stays the way to look inside one computer. Its events are 0.9 GB a day here and answer no comparison.

**`start`** is one of: a post that tags the agent, a post that does not, a task event, another session, a background command, a schedule, a person.

**`compare`** has one rule: a turn is *after* once its session ran a version that holds the commit, and *before* while it ran only older ones.

| The commit changes | The version a session ran | Holds the commit when |
| --- | --- | --- |
| an instruction file | the hash of the text it loaded | git has that text at the commit or later |
| a mod, such as cmod or total recall | the version the mod had when it loaded | the commit is in that release's tag |
| the cmod program | the version `cmod serve` started with | the commit is in that release's tag |

**A turn with no recorded version splits by time:** the time of the commit, or of the release that has it. The answer says how many turns split each way. So a past turn counts, and so does a change to a file that no session loads, such as one a mod reads itself.

**The answer** holds these:

- **The time after** is one day, or until now, or `--until`. The time before is as long.
- **For each agent:** turns, dollars, and tokens an hour, then dollars, tokens, and model minutes a turn, and the same for each `start`.
- **For each finished task:** all dollars, tokens, and model minutes of a side, divided by the tasks finished on it. So a turn that belongs to no task counts, and a long task is never left out. A task is on the side of the turn that finished it. The number of tasks and the median minutes from first claim to end stand with it.
- **What is usual** stands with each number: its lowest and highest day of the week before. A number inside it shows no effect.
- **Every other change of those hours** that these agents ran is named. Changes made close together share one answer, so `changes` gives no effect for each: 74 in a day would show the same one.

### Which instructions count

Every text cmod or the harness puts before an agent:

- **shared and project rules, and each CLAUDE.md:** the conversation holds each one whole when it loads
- **a Skill:** the conversation holds it when it is used
- **the agent's own file and its roles:** cmod puts them in the prompt at the start, so it records them there. For a past session, the conversation's saved prompt holds them, where there is one

### Depends on

The mod library, git, the Board's task events, and the Network link to the computer that holds the gateway.

## Overlaps

`sum --every-device` asked each computer in turn. The gateway replaces it.

## UX changes

A Changes page in the web app, from a prototype, pushed last: what a finished task cost over time, with each change marked at its time. A change opens its comparison. This is how Datadog marks a deploy on a graph.

## Architecture

1. **One Precedent, whole?** OpenTelemetry with its Collector.
2. **Does it still hold?** Yes, and one deviation goes: that each device answers for its own data.
3. **From first principles:** a request, what started its turn, and which version a session ran when are stored once each. The comparison is worked out from them.
4. **Does today's Architecture support it?** `queue.turnAt` in `mail.sqlite` ties a message to its turn. The loaded texts are in each conversation, and nothing reads them yet.
5. **One simple call?** Yes, `compare`.

### What is stored

```diff
  requests   one row for each model request
+   device, agent, project, start, startedBy    set when its turn is labelled, as `tasks` is today
+ loads      one row for each instruction file, mod, and program a session ran
+   session, device, at, name, version          a text's hash without frontmatter, or a release
```

The index that already reads the conversations fills `loads` with the texts, also of past sessions where a conversation holds them, and the harness's adapter says which lines are loads. The mod library tells cmod serve each mod's name and version when it loads in a session, and again after a reload. Git is asked only in `compare`.

**The gateway** is `cmod serve` on devbox, which is always on and costs nothing more. Each computer sends its new `requests` and `loads` rows every 10 seconds, with the last row number the gateway confirmed, so a lost answer sends them again and a row's key keeps it from counting twice. The `telemetry.gateway` setting of cmod names it.

Spans stay on their computer, because they hold account ids. No row that is sent holds an email address or prompt text.

**When devbox is off,** `sum` and `compare` answer from this computer's own rows and say which computers are missing.

### Speed

`sum` over 4 hours takes 14 s today, and `cmod serve` answers late while it runs. Labelling moves to the index's worker, and `sum` and `compare` only read, off the main thread. [trial.md](trial.md) holds the sizes, and this rule run on the night of `e3af4b2`, where it leads to the cause.

### Decision

`0008-one-computer-holds-what-every-session-cost.md`: Every computer sends its model requests and loaded instruction versions to one gateway, and spans stay where they were made. It rejects asking each computer at read time, because one that is off is then missing, and Loglane, whose license allows no business use.

### Order

1. `loads`, `start`, and the labels in the worker. Past sessions fill in.
2. `changes` and `compare` on one computer.
3. The gateway, and `sum` for every computer.
4. The page in the web app.

## Verification

Tests red first, in `cli/tests/telemetry.test.ts` and `cli/tests/costs.test.ts`:

- Two sessions at the same minute, one with the old text and one with the new: one turn on each side.
- A session that loads the new text in the middle: its turns split there. The same for a mod's release after a reload.
- A change to an agent's own file and to its role: a session started before and one after.
- A turn with no recorded version, before and after the commit: one on each side, and the answer counts both as split by time. The same for a commit to a file no session loads.
- Two tasks finished before and one after, a turn that belongs to no task on each side, and a task worked on in both: each side's whole cost divided by its finished tasks, and the last task counts where it ended.
- A week of days from $11 to $22 a task: the answer holds both beside its own number.
- A turn from a post that tags its agent, one from a post that does not, and one a person typed: three values of `start`.
- The gateway is stopped, 100 requests are made, it starts: all 100 are there once.

## Done when

- `cmod telemetry compare e3af4b2 --until 3e2b4a6` in dotfiles prints Jarvis's and the project manager's numbers on both sides, with posts that do not tag the agent as the largest rise, in under 1 s.
- The same command gives the same numbers on the Mac Studio.
- A session run on the Mac Studio is in `sum --by device` on this Mac after the Mac Studio is off.
- `cmod telemetry compare` of a change to Jarvis's own file, and of a commit in cmod, each splits by what the sessions ran.
- cmod serve is never more than 100 ms late while `sum` runs.

## Revisions

- 1: the first.
- 2: mods and programs split by the version a session ran, and numbers for each finished task.
- 3: a finished task costs a side's whole money divided by its tasks. A turn with no recorded version splits by time. No row for one mod.
- 4: what is usual, and changes close together share one answer.
