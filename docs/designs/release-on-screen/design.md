# A released session stays open while a person has it on screen

## Problem

Jordan opens a session in Herdr, and it closes under him.

> I JUST GET F*CKING ERRORS. OR THEY AUTO FUCKING CLOSE.
> <cite>Jordan, 12-23, #th_6rozq4munlqg-4e8cpj</cite>

- total recall answers each conversation of an agent in a copy of it, a branch. A branch ends itself at the end of its turn, whoever looks at it. Its
  orchestrator read that in `src/mod.tsx`, in #th_vdjcpkiucpzj-4fgcpj.
- 26 branches ended that way from 12:20 to 13:22 UTC on 12-23. Which session closed on Jordan is not recorded.
- `release` is the call for "end this once it has nothing to do". `releasePass` in `cli/src/serve.ts` ends the session as soon as it is ready for its next
  prompt, and does not look at whether a person has it on screen. The idle release does: `mayRelease` holds a shown session for 90 s after it was last shown.

## The cmod program, `cli`

### Capabilities

```diff
+ - A person can keep reading a session that has finished its work.
```

### Precedent

tmux's `destroy-unattached`. A session with that option ends when no client is attached to it, and never under one that is.

### API changes

No signature changes. What `release` does changes:

```diff
- cmod ends the process of a session it opened, as soon as it is ready for its next prompt
+ cmod ends the process of a session it opened, once it is ready for its next prompt and no person has it on screen
  A prompt sent before then keeps the session
```

### Depends on

none

## Overlaps

- #th_vdjcpkiucpzj is total recall's part: a branch calls `sessions.current.release()` at the end of its turn, in place of ending itself.
- #th_vzjlhdcdmytx changes when a session counts as running. A released session that restarts stays released.

## UX changes

A session on Jordan's screen no longer closes when its work is done. It closes 90 s after he leaves it.

## Architecture

1. **One Precedent?** tmux's `destroy-unattached`.
2. **Does it hold for the Module?** Yes. `cmod serve` keeps sessions in terminals and ends them, as tmux's server does.
3. **From first principles:** one program decides when a session ends, and it is the one that knows who looks. A mod says only that it is done with it.
4. **Does today's Architecture support it?** Yes. `routing.shownAt` holds when a session was last shown, and Herdr reports it with `cmod/UI.show`.

- **`releasePass` asks `mayRelease` whether the session is shown,** the same check the idle release makes, with the same `releaseHoldWhileShown` option.
- **A held release is looked at again** when Herdr says the session is off the screen, and when the 90 s end.
- **Limit:** a session attached in a plain terminal, or open in the web app, reports nothing to `cmod/UI.show`, so it is released as today.

## Verification

- A test: a session is shown and released, then its turn ends. It still runs. It is hidden, 90 s pass on the test's clock, and it ends once.
- A test: a prompt that arrives in that time keeps it.
- A test: a session nobody shows ends at the end of its turn, as today.
- On Jordan's Mac, in the test Herdr: a test session is open on screen, is released, answers, and stays. It ends after the pane shows another session.

## Done when

The tests pass, and the released test session stays open in the test Herdr until it leaves the screen.

## Revisions

1. A release waits while a person has the session on screen.
