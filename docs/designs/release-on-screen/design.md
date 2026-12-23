# A released session stays open while a person has it open

## Problem

Jordan opens a session in Herdr, and it closes under him.

> I JUST GET F*CKING ERRORS. OR THEY AUTO FUCKING CLOSE.
> <cite>Jordan, 12-23, #th_6rozq4munlqg-4e8cpj</cite>

- total recall answers each conversation of an agent in a copy of it, a branch. A branch ends itself at the end of its turn, whoever looks at it. Its
  orchestrator read that in `src/mod.tsx`, in #th_vdjcpkiucpzj-4fgcpj.
- 26 branches ended that way from 12:20 to 13:22 UTC on 12-23. Which session closed on Jordan is not recorded.
- `release` is the call for "end this once it has nothing to do". `releasePass` in `cli/src/serve.ts` ends the session as soon as it is ready for its next
  prompt, and asks nothing else. The idle release asks more: `mayRelease` holds a shown session for 90 s, and `hasDraft` holds one with text not sent.
- Herdr tells cmod only about the one pane with the focus. A session in the pane beside it, or in a tab behind it, reads as not shown.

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
+ cmod ends the process of a session it opened, once it is ready for its next prompt, no person has it open, and it holds no text a person has not sent
  A prompt sent before then keeps the session
```

### Depends on

- cmod-herdr-ui tells cmod every session that has a pane in any tab, with the call it already makes for the pane with the focus, `cmod/UI.show`.

## Overlaps

- #th_vdjcpkiucpzj is total recall's part: a branch calls `sessions.current.release()` at the end of its turn, in place of ending itself.
- #th_vzjlhdcdmytx changes when a session counts as running. A released session that restarts stays released.

## UX changes

A session Jordan has open, in any pane or tab of Herdr, no longer closes when its work is done. It closes 90 s after he closes it there. One that holds text he
has not sent stays until he sends or clears it.

## Architecture

1. **One Precedent?** tmux's `destroy-unattached`.
2. **Does it hold for the Module?** Yes. `cmod serve` keeps sessions in terminals and ends them, as tmux's server does.
3. **From first principles:** one program decides when a session ends, and it is the one that knows who looks. A mod says only that it is done with it.
4. **Does today's Architecture support it?** Yes. `routing.shownAt` holds when a session was last shown, and Herdr reports it with `cmod/UI.show`.

- **`releasePass` asks the two questions the idle release asks,** `mayRelease` for shown and `hasDraft` for text not sent. One function answers for both.
- **Herdr reports each session with a pane,** every 5 seconds, as it does for the one with the focus today. Closing the pane ends the report. That is tmux's
  attached client. A tab behind another keeps its report.
- **A release that waits is kept in the session's record in `cmod.sqlite`,** as `releaseOnceIdle`, beside `restartOnceIdle`, which is there today. `cmod serve`
  writes it, a prompt clears it, and after a kill of `cmod serve` the next one goes on with it. `pendingRelease` in memory goes.
- **A held release is looked at again** when a report ends, when the draft is gone, and when the 90 s end.
- **Limit:** a session open in a plain terminal or in the web app reports nothing to `cmod/UI.show`, so it is released as today, unless it holds a draft.

## Verification

- A test: a session is shown and released, then its turn ends. It still runs. Its report ends, 90 s pass on the test's clock, and it ends once.
- A test: the same with text not sent, which keeps it until the text is gone.
- A test: `cmod serve` is killed while a release waits. The next one ends the session once its report ends.
- A test: a prompt that arrives in that time keeps it.
- A test: a session nobody has open ends at the end of its turn, as today.
- In the test Herdr: a released test session stays in a pane without the focus, and in a tab behind another, for 5 minutes. It ends after its pane closes.

## Done when

The tests pass, and the released test session stays open in the test Herdr until its pane closes.

## Revisions

1. A release waits while a person has the session on screen.
2. It waits while the session has a pane in any tab, or holds text not sent, and a waiting release is kept in the session's record.
