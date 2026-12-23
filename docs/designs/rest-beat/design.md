# A session at rest reads and redraws on one beat

## Problem

The accepted design of #th_rtelxzairhmb says a line of a session at rest is at most a minute old. It can be two minutes old, and stay so while the
session rests. Source: #th_uzz4mtw6dzki.

> make sure this isn't disparate work. Those are VERY f*cking connected ideas & should share 90% of their f*cking code.
> <cite>Jordan, in #th_q5awvjdq37pw</cite>

A mod reads its data on a timer of its own, once a minute. The library lets one redraw through a minute, on another timer. When the redraw goes just
before the read, the new number waits a whole minute for the next one, and the next redraw again goes just before the next read. cmod-claude-code
measured 119.9 s and 120.2 s in two hidden sessions. One other redraw is enough to move the two timers apart.

The same design and the session page also say that a typed key keeps a session active. It does not.

This is not released yet, so no person has it.

## The mod library, `core`

### Capabilities

```diff
- - In a session at rest, a mod's lines redraw at most once a minute, and are up to date the moment a person looks at it or a turn starts in front of them.
+ - In a session at rest, a mod's timers of a minute or more and the redraw of its lines run together once a minute, and its lines are up to date the moment a person looks at it or a turn starts in front of them.
```

### Precedent

Chrome's timers of a hidden tab. It wakes them once a minute, all at the same moment.

### API changes

No signature changes. The page of `mod.every` gains this:

```diff
+ A session at rest has one beat a minute. An `every` of 60,000 ms or more runs on the last beat before it is due, so an hourly one still runs once
+ an hour. The mod's lines then redraw once those runs have settled, or after 5 seconds. For a line that is at most a minute old at rest, read its data
+ in an `every` of 60,000 ms and return the promise of the read. A shorter `every` keeps its own time, so its number can be up to `ms` older.
```

The session page loses a claim that is not true:

```diff
- in the last 30 seconds, it came on the screen, a turn ran, or a key, message, or press came
+ in the last 30 seconds, it came on the screen, a turn ran, or a message, press, or scroll came. A typed key does not count
```

### Depends on

none

## Overlaps

- #th_favgcvmnbl3r makes the usage line of cmod-claude-code read once a minute at rest with `mod.every`. It needs nothing more from cmod than this.

## UX changes

- A line whose mod reads once a minute, and gets its answer within 5 seconds, is at most about a minute old at rest. One read every 45 seconds can
  be 105 seconds old, and one whose read takes longer than 5 seconds can be 125 seconds old. No mod of ours has such a line.
- A line that rarely changes shows its change on the next beat, up to a minute later. On `main` its first change after a quiet minute shows at once.
- A person who only types into a session keeps its lines at the resting pace until he sends, presses, or scrolls. That is how `main` works today.
  Claude Code can tell a mod of each edit, but it then holds the letter until the mod answers. So cmod does not ask, because typing comes first.

## Architecture

1. **One Precedent?** Chrome, whose number the pace already has.
2. **Does it hold for the Module?** Yes. `mod.every` and the redraw are both the library's, and one file, `runtime/redraw.ts`, knows when a session rests.
3. **From first principles:** a redraw shows what was read before it. So the read goes first, and the redraw waits for it.
4. **Does today's Architecture support it?** Yes. A run of `mod.every` already gives the library the promise of its listener.

- **The first beat is the moment the session comes to rest,** and one comes every 60 seconds from then on. It is a beat like every other: it runs the
  timers due before the next one, waits for them, and redraws. Without it, a number is up to 90.7 s old in the first minute at rest. The sessions of a
  Mac come to rest at different moments, so they do not all wake at once.
- **On a beat, the library runs the timers that are due, waits for them, and redraws once** when a line changed. The first change at rest no longer
  redraws at once. It waits for the beat, as every other one.
- **A timer runs early rather than late.** One that would be due between two beats runs on the beat before it. So a timer that renews a claim
  each minute never misses it.
- **A timer under a minute runs as today,** and what it changes is drawn on the next beat.
- **A session that becomes active** draws at once, and each timer goes on from its last run.

I ran this rule with a simulated clock, 200 runs of 200 minutes each, with reads that take 0.2 to 0.8 s:

| What the mod changes | Oldest number on the screen |
| --- | --- |
| one value per read | 60.8 s |
| four values per read | 60.9 s |
| one value per read, and one other redraw, once | 60.8 s |
| one value per read, and another line each minute | 60.8 s |
| four values per read, another line each minute, and one other redraw | 60.9 s |

No run redrew more than once a minute.

## Verification

- The five rows above as tests with the test kit's clock: no number is older than 65 s. The rows with another redraw fail on today's `main`.
- An `every` of 60,000 ms and one of 90,000 ms, through rest and back: never more than their own time between two runs.
- In a hidden session at rest for 10 minutes, with a mod that reads once a minute, sets four values per read, and has a second line that changes each
  minute: no number on the screen is older than 65 s.
- A press on that session: its lines are redrawn within 100 ms.
- An `every` of 60,000 ms that last ran 40 s before the session comes to rest: it runs at that moment, and its line is drawn then.
- An hourly `every` in a session that rests for 3 hours: it runs 3 times.
- A read that never answers: the redraw goes 5 seconds after the beat.

## Done when

Every check above passes, and it is on `main` before the release that brings `isActive`.

## Revisions

1. First version.
2. The page of `mod.every` says how to get a line at most a minute old, and that an hourly timer stays hourly. The UX changes name the lines that can
   be older, and the later first change.
3. The first beat is the moment the session comes to rest, and a check covers it.
