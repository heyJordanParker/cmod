# One pace for every session at rest

## Problem

Jordan has about 40 sessions open and looks at a few. The mods in the others redraw at full pace.

> Sessions that are idle and also sessions that are not focused can tune down their redraws.
> <cite>Jordan, 12-22, #th_q5awvjdq37pw-3j01pj</cite>

> make sure this isn't disparate work. Those are VERY f*cking connected ideas & should share 90% of their f*cking code.
> <cite>Jordan, 12-22, #th_q5awvjdq37pw-3laupj</cite>

What it costs, measured on his Mac on cmod 33.13.0:

| Session | Processor time | Mods' own drawing |
| --- | --- | --- |
| Idle, no mods, empty conversation | 0.4 to 0.5% of a core | none |
| Idle, every mod, empty conversation | 1.8% | not measured |
| Idle, every mod, two of his own sessions | 2.2 to 2.3% | under 0.1%, 2 and 3 calls in 35 s |
| Working, five of his own sessions | 7 to 22% | 0.1 to 1.4%, 111 to 418 calls in 35 s |

So redraws are a small part of the cost, and this design does not promise a fast Mac. The saving is the drawing of mods in working
sessions nobody looks at, and the reads a mod makes only to draw. The rest of the cost is in #th_xgqydsaojyaz.

## The mod library

### Capabilities

```diff
+ - In a session at rest, a mod's lines redraw at most once a minute, and are up to date the moment a person looks at it or a turn starts in front of them.
+ - A mod can read whether its session is active, and hear when that changes, to hold the reads it makes only to draw.
```

### Precedent

**VS Code's `window.state`,** the library's Precedent. It gives an extension `active`, and `onDidChangeWindowState`. The pace is
Chrome's rule for a hidden tab: once a minute, and at once when it is shown.

- Deviation: an idle session on the screen also slows its lines, where Chrome slows only hidden tabs <- Jordan asked for idle
  sessions too. A view he has open there keeps its full pace.

### API changes

```diff
  mod.sessions.current
+   isActive: boolean
+   onActiveChange(listener: (isActive: boolean) => unknown)
```

`mod.every` does not change. A mod that watches the outside world for Claude runs as today, in every session.

### Depends on

The cmod plugin, which tells each mod.

## The cmod plugin and `cmod serve`

### Capabilities

none

### Precedent

none, because nothing in it is new

### API changes

none. `show` of `cmod/UI` stays as it is. `cmod serve` tells each session one more fact in the `shown` it already sends: whether a
person can see it. It sends it when the session registers, and each time the answer changes.

### Depends on

none. Two reports of the sessions on the screen exist, and both stay as they are: anyhost sends `show` with `isVisible` for each split
of the tab Herdr shows, every 5 seconds, and Herdr's Activity sends `show` with `isHost` for the session in focus.

## Overlaps

The usage line of cmod-claude-code takes its pace from this: every 30 seconds in an active session, as today, and once a minute at rest. #th_favgcvmnbl3r follows this one.
`cmod sessions update --resting` stays what it is, which is why this API says active and not resting.

## UX changes

- A clock, a count, or the usage line can be up to a minute old in a session that is idle, or that nobody looks at. The usage line is
  up to 30 seconds old today.
- A toast draws and goes at once in every session, as today.
- Accounts, Machines, Settings, and every other view that is open stays live, in an idle session too.
- A message, a turn, a press, a scroll, or a look at the session brings every line up to date at once. A typed key does not.

## Architecture

1. **One Precedent?** VS Code for the API, as the whole library, and Chrome's number for the pace.
2. **Does it hold for the Module?** Yes.
3. **From first principles:** a redraw is worth its cost only when somebody sees it. One place knows who sees a session, and one place
   makes every redraw.
4. **Does today's Architecture support it?** Yes. The cmod plugin hears `shown` from `cmod serve` and runs the turn's hooks. Every redraw of a
   mod is a call of `invalidate('ui.render')` in `core/src/runtime`.

```text
active      =  the person can see the session, and in the last 30 seconds it came on the screen, a turn ran, or a message, press,
               or scroll came
at rest     =  not active
can see it  =  an app reports this session
               or the session runs in no herdr-core terminal, so no app can report it
               or no app reports any session on this computer
```

`cmod serve` answers "can see it", because it holds the reports on its computer and the terminal of every session there.

- **A session he watches from another computer** sends no report to the `cmod serve` it runs on. When an app is open on both computers, it
  counts as unseen, and its lines are up to a minute old. No session of his is watched that way today.

| State | Store | Its one writer | Set | Ended |
| --- | --- | --- | --- | --- |
| Which app shows which session | `shownSets`, in memory of `cmod serve` | `show` of `cmod/UI` | each report | the app says so, or no report for 16 s |
| The person can see this session | `cmod serve`, told to the cmod plugin of the session | `tellShown` | its registration, each report, and the first and last report on this computer | the same three events, or `cmod serve` is gone, which counts as seen until the session registers again |
| A turn runs, and the last look, message, press, or scroll | the cmod plugin of the session | its hooks, and `shown` for a look | each event | 30 s after the last one |
| `isActive` | each mod, from the cmod plugin | the cmod plugin | at once | 30 s after the last reason ends |

- **Jordan works in his browser with Herdr beside it.** Herdr then reports nothing through anyhost, and Activity reports one session. The
  others rest, and draw at once when he returns to Herdr. His words name sessions that are not focused.
- **A report comes late on a busy Mac.** It lapses after 16 s, and rest begins 30 s after that. So one late report changes nothing.
- **He clicks an idle session.** Its report makes it visible, a look counts like a press, and every line draws at once. 30 seconds later
  it rests again.
- **A session he never opened.** It runs in a herdr-core terminal, so `cmod serve` tells it at its registration that nobody sees it.
- **A plain terminal beside Herdr.** The session runs in no herdr-core terminal, so it always counts as seen, and a turn there draws at
  full pace.
- **`cmod serve` restarts.** Every session registers again and is told its answer then, so none keeps the answer of the old one. The
  reports come back within 5 seconds. Until the first one, no app reports any session, so all count as seen.
- **One `redraw()` in the library makes every redraw call.** At rest it keeps one request and makes it when the minute is over. Becoming active
  makes it at once. Four things pass it at full pace: an open view, a
  question that waits for an answer, a press, and a toast as it comes and goes.
- **cmod-claude-code reads its pool once a minute at rest,** and at once when the session becomes active. So an account that needs him
  shows within a minute in an idle session he left on the screen. It is the one mod whose reads were
  measured as a cost, in #th_q5awvjdq37pw-38cvpj.
- **A mod gets this with its next release,** because each mod bundles its own copy of the library.

## Verification

- A mod that asks for a redraw every second, in an unseen session with a turn and in an idle one on the screen: at most 2 redraws in 90 s.
  In a session on the screen with a turn: one each second.
- An idle session is clicked, with no key and no turn: its lines are redrawn within 100 ms. A turn starts in an idle one on the screen:
  the same.
- A session in a herdr-core terminal that no app has shown since its start, while Herdr shows another: it rests.
- A turn in a plain terminal while Herdr shows another session: full pace.
- `cmod serve` restarts while a session is unseen and Herdr shows another: the unseen one rests again within 40 s.
- A mod raises a toast by itself in a session at rest: it shows, and it is gone after its 4 seconds.
- An account changes in the pool while a session on the screen is idle: the usage line shows it within 60 s.
- A question opens in an unseen session: it draws at once.
- Accounts open in an idle session: its bars move at full pace.
- No app connected, a turn runs: full pace. `cmod serve` stopped while a session is unseen: full pace.
- Reports stop for 20 s and come back: no redraw is held.
- `mod.every` at 1 s in a session at rest: it still runs each second.

## Done when

All of it before the release, on Jordan's Mac, with sessions the builder starts in a test HOME on the new build and on 33.13.0, side by
side:

- Over 75 s, each session at rest redraws a mod's lines at most twice.
- The processor time of the sessions on both builds is posted, whatever it shows.
