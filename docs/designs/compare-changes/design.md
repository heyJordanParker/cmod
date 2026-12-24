# What a change did to our agents

## Problem

Jordan and his agents change the agents' instructions many times a day, 74 times in one day (#th_265ohfes2yf6), and nobody can read afterwards what a change did. One change took Jarvis and the project manager from about $32 to $100 an hour for a night, and an agent found it by chance. Sources: #th_4rphzgkpn5yi and #th_7nsgv6cw4jqd.

> yes, I requested about 300 times that we need proper telemetry so we can check how things changed after the fact. or at least have a better guess.
> <cite>Jordan, 12-24, #th_265ohfes2yf6-50h3pj</cite>

> we can build our own if it doesn't work & just model it. I just want to be able to analyze our f*cking changes & understand them after the fact
> <cite>Jordan, 12-24, #th_4rphzgkpn5yi-51n4pj</cite>

Today cmod records each model request with its cost, tokens, and time. Three things are missing:

- which version of the instructions the agent had loaded
- what started the turn, as a thing one can sum by
- one place: each computer has its own file, and one that is off is missing from every answer

## The cmod program, `cli`

### Capabilities

```diff
  ## Sessions
  - A person can read what a session cost and did.
  - A person can see what work cost by Board task, agent, project, or day.
+ - A person can compare what agents cost and did before and after a change.
+ - A person can see what started an agent's turns, and what each kind cost.
+ - A person can read what every computer's sessions cost, also of a computer that is off.
```

### Precedent

**OpenTelemetry**, as today, now with its Collector: each computer has an agent that receives and keeps, and one gateway holds what all of them send. The agent queues while the gateway is away. The version of what ran is an attribute of each record, as `service.version` is there.

- Deviation: the version is one per loaded instruction file, not one per service <- an agent loads about 10 files, and each changes on its own.

### API changes

```diff
  cmod telemetry sum      [--by <key>]...
-   keys: task, agent, project, commit, session, model, kind, day
+   keys: task, agent, project, commit, session, model, kind, day, start, device
-   --every-device
  cmod telemetry query    unchanged. Spans stay on their computer, and --every-device asks each
  cmod telemetry commit   unchanged
+ cmod telemetry compare <commit> [--agent <agent>] [--project <channel>] [--until <time>] [--json]

  cmod/Telemetry, and `telemetry` for a mod
    query, onChange       unchanged
    sum(filter, { by })   answers for every computer
+   compare(commit, filter)
```

`sum` answers for every computer without a flag, because the gateway holds them all. `--every-device` on `sum` is still taken, and changes nothing.

**`start`** is one of: a post that tags the agent, a post that does not, a task event, another session, a background command, a schedule, a person.

**`compare`** takes a commit of the repository it runs in:

1. It lists the instruction files the commit changed, and the hash of each version of them.
2. A turn is *after* when its session had loaded the commit's version of one of them or a later one, and *before* when it had loaded only older ones. The clock decides nothing, because agents run on with the old text until they load the new one.
3. The time after ends at the next commit that changes one of the same files, or now. The time before is as long.
4. It answers for each agent: turns an hour, dollars an hour, dollars and tokens a turn, minutes a turn, and the same for each `start`. It also answers dollars per finished task, with the share of dollars that names a task on each side. When the two shares differ by more than 10 points, it leaves dollars per task out and says why.
5. It names every other commit to a file these agents load in that time, because one of those can be the cause too.

A commit that changes no instruction file, such as a tool's, is split by its time, and the answer says so.

### Depends on

The mod library, git, and the Network link to the computer that holds the gateway.

## Overlaps

- **`--every-device` of `sum`** asked each computer in turn. The gateway replaces it.
- **#th_pia56zvvioob and #th_7yeqklrzhwgr** decide where the Board is kept. Nothing here depends on that: telemetry is not Board data, and it is not in the Store.
- **oneclaude's Usage page data** counts the account pool's usage by period. It stays, because it holds what the accounts have left, which telemetry does not know.

## UX changes

A Changes page in the web app, asked of cmod-web-ui with a prototype. It is pushed last.

## Architecture

1. **One Precedent, whole?** Yes, OpenTelemetry with its Collector.
2. **Does it still hold?** Yes, and one deviation goes: `docs/plans/systems/telemetry.md` says each device answers for its own data "where OpenTelemetry hands it to a backend".
3. **From first principles:** three facts are stored once each: a request, what started its turn, and which text a session loaded when. The comparison is worked out from them.
4. **Does today's Architecture support it?** The request is there. `queue.turnAt` in `mail.sqlite` already ties a message to its turn, for 4,249 of 4,896 messages since #time:2026-12-23T12:00Z. The loaded text is in each conversation, and nothing reads it.
5. **One simple call?** Yes, `compare`.

### What is stored

```diff
  requests   one row for each model request
+   device, agent, project, start, startedBy    set when its turn is labelled, as `tasks` is today
+ loads      one row for each instruction file a session loaded
+   session, at, path, version                  the hash of its text without frontmatter
```

`loads` is filled from the conversations by the index that already reads them, so one way covers live and past sessions, and the harness's adapter says which lines are loads. The version is a hash, and git is asked only in `compare`.

**The gateway** is `cmod serve` on devbox, which is always on and costs nothing more. Each computer sends its new `requests` and `loads` rows every 10 seconds, with the last row number the gateway confirmed, so a lost answer sends them again and a row's key keeps it from counting twice. A computer that was off sends on when it is back. The gateway is a setting of cmod, `telemetry.gateway`, and a person with one computer sets none.

Spans stay on their computer: they are 0.9 GB a day here, hold account ids, and answer no comparison. No email address or prompt text is in a row that is sent.

**When devbox is off,** `sum` and `compare` answer from this computer's own rows and name what is missing.

### Load

- A row takes about 170 bytes before its indexes, and this Mac wrote 536,393 on 12-23, so about 90 MB a day. 92% are the small model's requests of total recall. devbox has 54 GB free. A role's `telemetry.keep` prunes rows there too.
- `sum` over 4 hours takes 14 s here today, and builder 1 found cmod serve late in the minutes it ran (#th_3knsmjd2x6br-53axpj). Labelling moves to the index's worker, so `sum` and `compare` only read, and neither runs on the main thread.
- The trial below read one night in 15 s with no index. With the rows stored, the goal is under 1 s.

### Decision

`0008-one-computer-holds-what-every-session-cost.md`: Every computer sends its model requests and loaded instruction versions to one gateway, and spans stay where they were made. It rejects asking each computer at read time, because one that is off is then missing, and Loglane, because its license allows no business use and its comparison has no cost.

`docs/plans/systems/telemetry.md` and the line of `README.md` that says telemetry is never backed up stay true for spans.

### Order

1. `loads`, `start`, and the labels in the worker. Past sessions fill in.
2. `compare` on one computer.
3. The gateway, and `sum` for every computer.
4. The page in the web app.

## Trial on real data

The inbox change, `e3af4b2` in dotfiles, until its fix, `3e2b4a6`:

- Every load but one of its files in those sessions matched a version in git.
- 23 turns still ran on the old text after it went live, the last 57 minutes later. A split by the clock counts them as after.
- Jarvis's turns from a post that does not tag it went from 4.8 to 36.8 an hour, and its cost from $24 to $74 an hour.
- That one line leads to the cause the retro needed hours to find.

`Domain.md` is a symlink in the repository, so a changed file is followed to its target.

## Verification

Tests red first, in `cli/tests/telemetry.test.ts` and `cli/tests/costs.test.ts`:

- Two sessions, one with the old text and one with the new, at the same minute: one turn on each side.
- A session that loads the new text in the middle: its turns split there.
- A turn from a post that tags its agent, one from a post that does not, and one a person typed: three values of `start`.
- The gateway is stopped, 100 requests are made, it starts: all 100 are there once.
- A commit with shares of 87% and 14%: no dollars per task, and the reason.

## Done when

- `cmod telemetry compare e3af4b2` in dotfiles prints Jarvis's and the project manager's numbers on both sides, with posts that tag nobody as the largest rise, in under 1 s.
- The same command gives the same numbers on the Mac Studio.
- A session run on the Mac Studio is in `sum --by device` on this Mac after the Mac Studio is off.
- cmod serve is never more than 100 ms late while `sum` runs.

## Revisions

- 1: the first.
