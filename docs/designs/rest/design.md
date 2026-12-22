# One pace for every session at rest

## Problem

Jordan has about 40 sessions open and looks at a few. Every mod in the others redraws at full pace, and each redraw makes
Claude Code draw that whole conversation again. In 75 seconds the parts of cmod-claude-code alone redrew 251 times across them.
Jordan's Mac runs at a load near 300, and typing waits behind that work.

> Sessions that are idle and also sessions that are not focused can tune down their redraws.
> <cite>Jordan, 12-22, #th_q5awvjdq37pw-3j01pj</cite>

> make sure this isn't disparate work. Those are VERY f*cking connected ideas & should share 90% of their f*cking code.
> <cite>Jordan, 12-22, #th_q5awvjdq37pw-3laupj</cite>

## The mod library

### Capabilities

```diff
+ - A session at rest redraws at most once a minute, for every mod, and is up to date the moment a person looks at it or a turn starts.
+ - A mod can read whether its session is at rest, and hear when that changes, to hold its own reads.
```

### Precedent

**VS Code's `window.state`,** the library's Precedent. It gives an extension `active`, false after a short time with no use, and
`onDidChangeWindowState`. How slow a session at rest runs is Chrome's rule for a hidden tab: its timers run once a minute, and it
draws the moment it is shown.

- Deviation: one value, `isAtRest`, where VS Code gives `focused` and `active` <- Jordan wants one rule, and no mod acts on the two apart

### API changes

```diff
  mod.sessions.current
+   isAtRest: boolean
+   onRestChange(listener: (isAtRest: boolean) => unknown)
```

`mod.every(ms, listener)` keeps its form. At rest it runs at most once a minute, and once at the moment the rest ends.

### Depends on

The cmod plugin, which tells each mod.

## The cmod plugin and `cmod serve`

### Capabilities

none

### API changes

`show` of `cmod/UI` keeps its form. An app sends `isVisible` for every session on its screen, each split included, not only for the
one in focus.

### Depends on

cmod-herdr-ui and cmod-web-ui, which call `show`.

## Overlaps

The usage line of cmod-claude-code had its own pace for an idle session. It is taken out, and #th_favgcvmnbl3r follows this one.

## UX changes

A clock or a count in a session that no turn runs in can be up to a minute old. A new message, a new turn, a key, or a look at the
session brings it up to date at once. A session that works on the screen draws as today.

## Architecture

1. **One Precedent?** VS Code for the API, as the whole library, and Chrome's number for the pace.
2. **Does it hold for the Module?** Yes.
3. **From first principles:** a redraw is worth its cost only when somebody sees it, or when something changed. Two facts decide that:
   whether a turn runs, and whether a person sees the session. One place has both, and one place makes every redraw.
4. **Does today's Architecture support it?** Yes. The cmod plugin of a session hears `isVisible` from `cmod serve` and runs the turn's
   hooks. Every redraw of every mod is a call of `claude.ui.invalidate('ui.render')` in `core/src/runtime`, 14 places today.

```text
at rest       =  no turn runs, and no key, message, or press came for 30 seconds
              or an app shows sessions on this computer, this session is in one of its terminals, and no app shows this one
not at rest   =  anything else, so a session in a terminal no app reports is never at rest while its turn runs
```

- **The cmod plugin decides, once per session,** and tells every mod with the call that already tells it which of its views are shown.
- **One `redraw()` in the library makes all 14 calls.** At rest it keeps one request and makes it when the minute is over. The end of the
  rest makes it at once. A request while none waits is not dropped, only later.
- **A change a person caused is never held:** a press, a hotkey, a new message, a question that waits for an answer.
- **Holding only the drawing saved nothing** when cmod-claude-code measured it, because each mod still read every change. So `every`
  slows down too, and a mod that follows other sessions reads `isAtRest`.
- **A mod gets this with its next release,** because each mod bundles its own copy of the library. Until then it runs as today.

## Verification

- A session with no turn and one with a turn that no app shows, each with a mod that asks for a redraw every second: at most 2 redraws
  in 90 seconds in each. The same mod in a session on the screen with a turn: one each second.
- The hidden session is shown: its redraw comes within 100 ms. A turn starts in the idle one: the same.
- A question opens in a hidden session: it draws at once.
- A session in a plain terminal with a turn running and no app connected draws at full pace.
- Two sessions side by side in Herdr, both with a turn: both draw at full pace.
- `cmod serve` is stopped while a session is hidden: the session goes back to full pace, and never stays at rest.

## Done when

- On Jordan's Mac, over 75 seconds with 40 sessions open, each session nobody looks at redraws at most twice, by `cmod ui follow`.
- The processor time of those sessions over the same time is measured before and after, side by side, and posted.
