# A time reads the same in every app

## Problem

Jordan reads threads and replies in the web app, Claude Code, and Herdr, and one time reads differently in each. He
set the rule in #th_cy6je744hvai-34o8pj: "1. our time should use 24h format by default 2. time from today shouldn't
show the date 3. time display should, in default, be relative".

Today each app formats a time itself:

- The web app's `clock` in `cli/src/app/lib/time.ts` uses the computer's locale, so his Mac can show 12-hour times.
  `usage.tsx` does the same twice. `ago` answers "5m", with no "ago", and knows no time to come.
- Claude Code's `timeLabel` in `src/replies/references.ts` answers "today 14:30", and never a relative time.
- cmod's library defines the `time` reference in `core/src/references.ts` and formats nothing.

Thread: #th_pcwab7em4btr.

## The mod library

### Capabilities

```diff
+ - A mod can show a time as every app of cmod shows it: relative, or as a 24-hour clock time (`timeLabel`).
```

### Precedent

**GitHub's `<relative-time>` element**, whole. It takes a time and answers "5 minutes ago" or "in 2 hours", changes to
the date after 30 days, and holds the full time for a pointer. Its `format="micro"` style gives the short units.

Deviation: "5m ago" and "in 2h" use the short units with "ago" and "in", because a label sits inside a sentence.

### API changes

```diff
  @cmodjs/core/references
+   timeLabel(at: string, options?: { now?: Date; format?: 'relative' | 'clock' }): string
```

| The time is | `relative`, the default | `clock` |
| --- | --- | --- |
| under a minute away | now | 14:30 |
| 5 minutes ago | 5m ago | 14:30 |
| in 2 hours, today | in 2h | 16:30 |
| 20 hours ago, yesterday | 20h ago | yesterday 18:30 |
| 3 days ago | 3d ago | Sat 19 Dec 14:30 |
| over 30 days ago | 2 Nov | 2 Nov 14:30 |
| in another year | 2 Nov 2025 | 2 Nov 2025 14:30 |

A clock time is always 24-hour, in the reader's own zone, and a time from today never shows its date. A text that is no
time answers itself.

### Depends on

- `Intl.DateTimeFormat`, which every one of the three apps has.

## cmod-web-ui, cmod-claude-code, and cmod-herdr-ui

### Capabilities

```diff
+ - A person reads one time the same way in every app, and points at it for its date and clock time.
```

### Precedent

GitHub's `<relative-time>`, as above.

### API changes

none. Each deletes its own formatter: `clock` and `ago`, the two calls in `usage.tsx`, and `timeLabel` in
`src/replies/references.ts`.

### Depends on

- `timeLabel` of the mod library.

## Overlaps

- **How a time reads** is claimed by three apps. The mod library owns it.

## UX changes

```diff
- 2:30 PM, today 14:30, or 5m, by app
+ 5m ago, in every app
```

Pointing at a time shows `clock` with the date. Claude Code's terminal has no pointer, so it shows the relative label
alone. A label is worked out again when its message is drawn, and the web app draws the ones on screen again each
minute, as it does for `ago` today.

## Architecture

1. **One Precedent:** GitHub's `<relative-time>`.
2. **The library's Precedent holds:** it already owns the `time` reference, so its label belongs beside it.
3. **From first principles** the work needs the time and now. The label is worked out from both and stored nowhere.
4. **Today's Architecture does not support it,** because three apps own one rule. The rule moves, and they delete theirs.

One pure function in `core/src/references.ts`. The library ships first, then each app on it.

## Verification

1. `core/tests/references.test.ts`, red first: each row of the table, in `Europe/Helsinki` and in `UTC`, with a time on
   each side of midnight and of a daylight saving change.
2. `rg "toLocaleTimeString|toLocaleDateString"` finds none in the three apps' code.
3. Live on Jordan's Mac: one post's time in the web app, Claude Code, and Herdr at the same moment, one picture of each.

## Done when

- One post shows the same time label in the web app, Claude Code, and Herdr on Jordan's Mac.
- No app holds a time formatter of its own.

## Revisions

1. The first.
