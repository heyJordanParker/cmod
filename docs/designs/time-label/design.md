# A time reads the same in every app

## Problem

Jordan reads threads and replies in the web app, Claude Code, and Herdr, and one time reads differently in each. He
set the rule in #th_cy6je744hvai-34o8pj: "1. our time should use 24h format by default 2. time from today shouldn't
show the date 3. time display should, in default, be relative".

Today each app formats a time itself:

| What he reads | Web app | Claude Code | Herdr |
| --- | --- | --- | --- |
| a time chip in a text | "today 14:30" (`timeChip`) | "today 14:30" (`timeLabel`) | "today 14:30" (`localTimeOf`) |
| a post's own time | 14:30 or 2:30 PM, by the computer (`clock`) | none | "5m" (`ago`) |
| a row's age | "5m", with "ago" added in some places (`ago`) | "5m" (`ago`) | "5m" (`ago`, twice) |

`cmod board` prints "5m" too. The library defines the `time` reference in `core/src/references.ts` and formats nothing.

Thread: #th_pcwab7em4btr.

## The mod library

### Capabilities

```diff
+ - A mod can show a time as every app of cmod shows it: relative, or as a 24-hour clock time (`timeLabel`).
```

### Precedent

**GitHub's `<relative-time>` element**, whole. It takes a time and answers "5 minutes ago" or "in 2 hours", changes to
the date after 30 days, and holds the full time for a pointer. Its `format="micro"` style gives the short units.

One deviation: "5m ago" and "in 2h" keep "ago" and "in" with the short units <- a label sits inside a sentence.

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
+ - A person reads one time the same way in every app, and opens its date and clock time from the label.
```

### Precedent

GitHub's `<relative-time>`, as above.

### API changes

none. Each app deletes its own functions in the table above: `timeChip`, `fromNow`, `clock`, and both `ago` in the web
app, `timeLabel` and `ago` in Claude Code, and `localTimeOf`, both `ago`, and `since` in Herdr. `cmod board` deletes its
`ago`.

### Depends on

- `timeLabel` of the mod library. Herdr runs only its own files, so cmod-herdr-ui keeps the library's built file in
  `herdr/`, and its test fails when the two differ.

## Overlaps

- **How a time reads** is claimed by the three apps and by `cmod board`. The mod library owns it.

## UX changes

| Place | Today | Once this ships |
| --- | --- | --- |
| a time chip, in all three apps | today 14:30 | 5m ago, or in 2h |
| a post's own time, web app | 14:30 or 2:30 PM | 5m ago |
| a post's own time, Herdr | 5m | 5m ago |
| a row's age, every app and `cmod board` | 5m | 5m ago |
| a clock time in Usage | 2:30 PM, by the computer | 14:30 |

- **The clock time stays one press away.** A time chip and a post's own time in the web app and Herdr open the card the
  time chip has today: the full date and time, the time in UTC, and how long ago. A pointer opens it, and a press does
  on a phone.
- **A press on a row's age still opens the row,** and a long press on the iPhone still opens the row's menu. Only a
  pointer that rests on the age shows the card.
- **In Claude Code a press on a chip shows its date and clock time in the chip,** as "2 Nov 14:30" or "today 16:30", and
  the next press shows "in 2h" again. A terminal has no card, and today that chip shows the clock time, so he keeps it.
- **A chip in Claude Code stays true after it is drawn,** however far away its time is. Its label can be up to a minute
  late.
- **What stays as it is:** the day lines between posts, the days under a chart, when a snoozed row comes back, and how
  long until a usage limit resets. None of them is the time of a thing: they are headings, a choice, and a length.

## Architecture

1. **One Precedent:** GitHub's `<relative-time>`.
2. **The library's Precedent holds:** it already owns the `time` reference, so its label belongs beside it.
3. **From first principles** the work needs the time and now. The label is worked out from both and stored nowhere.
4. **Today's Architecture does not support it,** because three apps and one command each own the rule. The rule
   moves, and they delete theirs.

One pure function in `core/src/references.ts`. The library ships first, then each app on it. The web app and Herdr draw
the labels on screen again each minute, as the web app does for `ago` today.

**Claude Code draws a chip again too.** A `ui.render` hook that reads a `mod.state` value draws again when the value
changes. cmod-claude-code ran it: a chip on screen, one scrolled away and back, one in a resumed session, and one in a
typed prompt each showed the new value. One redraw draws every row the mod styles, and costs 65 ms of CPU in a
conversation of 229 messages.

So each session runs one timer, set to the next moment any drawn chip's label changes, and moved to the end of that
minute. "5m ago" changes in a minute, "in 2h" within the hour, and "in 2d" within the day. The timer is set again after
each redraw, so a chip that read "in 2d" reads "in 23h" a day later.

| The drawn chips are | Redraws | An idle session pays |
| --- | --- | --- |
| one under an hour away | one a minute | 0.1% of a core |
| ten, all over an hour away | at most ten an hour | 0.02% of a core |
| over 30 days away, or none | none | nothing |

The mod cannot tell that a chip was scrolled away, so that chip counts as drawn.

## Verification

1. `core/tests/references.test.ts`, red first: each row of the table, in `Europe/Helsinki` and in `UTC`, with a time on
   each side of midnight and of a daylight saving change.
2. `rg "timeChip|localTimeOf|function ago|const ago|fromNow|toLocaleTimeString"` finds none in the three apps' code, and
   none in `cli/src/commands/board.ts`.
3. Live on Jordan's Mac: one chip in the web app, Herdr, and Claude Code in the same minute, and one post's time in the
   first two, one picture of each. The same post at phone size, its time pressed, and a press on a row's age.
4. In Claude Code, a chip drawn at "now" reads "2m ago" two minutes later, with no key pressed, and a press shows its
   clock time. A test with a fake clock moves an "in 2d" chip to "in 23h", "in 59m", and "now", each within a minute of
   its change. An idle session with
   that chip uses at most 0.3% of a core.

## Done when

- One chip shows the same label in the web app, Herdr, and Claude Code on Jordan's Mac, and one post's time does in the
  first two.
- No time from today shows its date, and no clock time shows AM or PM.
- A press on a time shows its full date and clock time, on the Mac and on the phone.

## Revisions

1. The first.
2. Every place that shows a time is listed, with what stays. Claude Code shows the clock time, because it draws once. The
   card with the full time stays, and a post's own time gets it.
3. Claude Code shows a relative label too, and draws it again on one timer. A press on a row's age opens the row.
4. The timer in Claude Code follows the next change of any chip, also one days away. A press on a chip there shows the
   clock time.
