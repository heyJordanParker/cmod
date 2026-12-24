# What a change did to our agents

## Problem

Jordan and his agents change the agents' instructions many times a day, 74 times in one day (#th_265ohfes2yf6), and nobody can read afterwards what a change did. One change took Jarvis and the project manager from about $32 to $100 an hour for a night, and an agent found it by chance. Sources: #th_4rphzgkpn5yi and #th_7nsgv6cw4jqd.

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

**OpenTelemetry**, as today, now with its Collector: each computer has an agent that receives and keeps, and one gateway holds what all of them send. The agent queues while the gateway is away. The version of what ran is an attribute of each record, as `service.version` is there.

- Deviation: a session has one version for each instruction file and mod it loaded, not one per service <- it loads about 10 files and 6 mods, and each changes on its own.

### API changes

```diff
  cmod telemetry sum      [--by <key>]...    for every computer
-   keys: task, agent, project, commit, session, model, kind, day
+   keys: task, agent, project, commit, session, model, kind, day, start, device
-   --every-device
  cmod telemetry query    unchanged: single events, of this computer or with --every-device
  cmod telemetry commit   unchanged
+ cmod telemetry changes  [--since <time>]   the newest changes to what agents run
+ cmod telemetry compare  <commit> [--agent <agent>] [--project <channel>] [--until <time>] [--json]

  cmod/Telemetry, and `telemetry` for a mod
    query, onChange       unchanged
    sum(filter, { by })   for every computer
+   changes({ since })
+   compare(commit, filter)
```

`query` stays the way to look inside one computer. Its events are 0.9 GB a day here and answer no comparison, so those of a computer that is off are missing until it is back. The post says so.

**`start`** is one of: a post that tags the agent, a post that does not, a task event, another session, a background command, a schedule, a person.

**`compare`** has one rule: a turn is *after* once its session ran a version that holds the commit, and *before* while it ran only older ones.

| The commit changes | The version a session ran | Holds the commit when |
| --- | --- | --- |
| an instruction file | the hash of the text it loaded | git has that text at the commit or later |
| a mod, such as cmod or total recall | the version the mod had when it loaded | the commit is in that release's tag |
| the cmod program | the version `cmod serve` started with | the commit is in that release's tag |
| a rule of rulebook | none: rulebook reads a changed rule before its next check | the turn began after the commit |

- **A commit of several kinds,** such as `e3af4b2` with its text and 23 files of rulebook's checks, splits by the text, and the answer names the rules that were live from the commit on.
- **A turn whose version nothing recorded** counts on neither side. The answer gives their number.
- **The time after** ends at the next change of the same file or mod, or now. The time before is as long.
- **For each agent:** turns, dollars, and tokens an hour, then dollars, tokens, and model minutes a turn, and the same for each `start`.
- **For each finished task:** dollars, tokens, model minutes, and the minutes from its first claim to its end, as medians, beside the number of tasks finished. This tells more work from worse work. A task worked on before and after is left out and counted. When the share of dollars that names a task differs by more than 10 points between the sides, the answer says that the two can't be compared, and why.
- **Every other change of those hours** is named: each other file, mod, program, and rule that changed for these agents, because one of them can be the cause.

### Which instructions count

Every text cmod or the harness puts before an agent:

- **shared and project rules, and each CLAUDE.md:** the conversation holds each one whole when it loads
- **a Skill:** the conversation holds it when it is used
- **the agent's own file and its roles:** cmod puts them in the prompt at the start, so it records them there. For a past session they are in the conversation's saved prompt, where Claude Code kept one

### Depends on

The mod library, git, the Board's task events, and the Network link to the computer that holds the gateway.

## Overlaps

- **`--every-device` of `sum`** asked each computer in turn. The gateway replaces it.
- **#th_7yeqklrzhwgr** asks Jordan whether Telemetry becomes a system of its own on the server. This is that system: its own folder, its own database file, and the calls above. With his yes it leaves cmod whole and runs beside the Board on devbox. With a no it stays in `cmod serve` there. The records, the calls, and the place are the same in both, so nothing is built twice.
- **oneclaude's usage page** shows what each account has left, which telemetry does not know, so it stays.

## UX changes

A Changes page in the web app, asked of cmod-web-ui with a prototype. It is pushed last.

## Architecture

1. **One Precedent, whole?** OpenTelemetry with its Collector.
2. **Does it still hold?** Yes, and one deviation goes: `docs/plans/systems/telemetry.md` says each device answers for its own data.
3. **From first principles:** three facts are stored once each: a request, what started its turn, and which version a session ran when. The comparison is worked out from them.
4. **Does today's Architecture support it?** The request is there, and `queue.turnAt` in `mail.sqlite` ties a message to its turn. The loaded texts are in each conversation, and nothing reads them.
5. **One simple call?** Yes, `compare`.

### What is stored

```diff
  requests   one row for each model request
+   device, agent, project, start, startedBy    set when its turn is labelled, as `tasks` is today
+ loads      one row for each instruction file, mod, and program a session ran
+   session, device, at, name, version          a text's hash without frontmatter, or a release
```

The index that already reads the conversations fills `loads` with the texts, for live and past sessions, and the harness's adapter says which lines are loads. The mod library tells cmod serve each mod's name and version when it loads in a session, and again after a reload. Git is asked only in `compare`.

**The gateway** is `cmod serve` on devbox, which is always on and costs nothing more. Each computer sends its new `requests` and `loads` rows every 10 seconds, with the last row number the gateway confirmed, so a lost answer sends them again and a row's key keeps it from counting twice. A computer that was off sends on when it is back. The gateway is a setting of cmod, `telemetry.gateway`, and a person with one computer sets none.

Spans stay on their computer, because they hold account ids. No email address or prompt text is in a row that is sent.

**When devbox is off,** `sum` and `compare` answer from this computer's own rows and say which computers are missing.

### Load

- This Mac wrote 536,393 rows on 12-23, about 90 MB. devbox has 54 GB free, and a role's `telemetry.keep` prunes rows there too.
- `sum` over 4 hours takes 14 s today, and `cmod serve` answers late while it runs (#th_3knsmjd2x6br-53axpj). Labelling moves to the index's worker, and `sum` and `compare` only read, off the main thread.

### Decision

`0008-one-computer-holds-what-every-session-cost.md`: Every computer sends its model requests and loaded instruction versions to one gateway, and spans stay where they were made. It rejects asking each computer at read time, because one that is off is then missing, and Loglane, because its license allows no business use and its comparison has no cost.

`docs/plans/systems/telemetry.md` follows.

### Order

1. `loads`, `start`, and the labels in the worker. Past sessions fill in.
2. `changes` and `compare` on one computer.
3. The gateway, and `sum` for every computer.
4. The page in the web app.

## Trial on real data

[trial.md](trial.md) ran this on the night of `e3af4b2`. Shared text and agents' own files match versions in git, and the numbers lead to the cause: Jarvis's turns from a post that does not tag it went from 4.8 to 36.8 an hour.

## Verification

Tests red first, in `cli/tests/telemetry.test.ts` and `cli/tests/costs.test.ts`:

- Two sessions, one with the old text and one with the new, at the same minute: one turn on each side.
- A session that loads the new text in the middle: its turns split there.
- A commit in a mod: a session on the release before it and one on the release with it, at the same minute, one turn on each side. The same for a session that reloads in between.
- A change to an agent's own file and to its role: a session started before and one after.
- A turn with no recorded version: on neither side, and counted.
- A task finished on each side, and one worked on in both: tokens and minutes of the first two, and the third is counted.
- A turn from a post that tags its agent, one from a post that does not, and one a person typed: three values of `start`.
- The gateway is stopped, 100 requests are made, it starts: all 100 are there once.
- A commit with shares of 87% and 14%: no dollars per task, and the reason.

## Done when

- `cmod telemetry compare e3af4b2` in dotfiles prints Jarvis's and the project manager's numbers on both sides, with posts that do not tag the agent as the largest rise, in under 1 s.
- The same command gives the same numbers on the Mac Studio.
- A session run on the Mac Studio is in `sum --by device` on this Mac after the Mac Studio is off.
- `cmod telemetry compare` of a change to Jarvis's own file, and of a commit in cmod, each splits by what the sessions ran.
- cmod serve is never more than 100 ms late while `sum` runs.

## Revisions

- 1: the first.
- 2: mods and programs split by the version a session ran, tokens and time for each finished task, which instructions count, `changes`, and Telemetry as the system of its own in #th_7yeqklrzhwgr.
