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
- cmod already knows which sessions he has open. The Workspace, its own record on disk of each space, tab, and pane, names the session in every pane. Neither release
  reads it.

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

none. The Workspace is cmod's, and Herdr writes each pane it opens and closes into it today.

## Overlaps

- #th_vdjcpkiucpzj is total recall's part: a branch calls `sessions.current.release()` at the end of its turn, in place of ending itself.
- #th_vzjlhdcdmytx changes when a session counts as running. A released session that restarts stays released.

## UX changes

A session Jordan has open, in any pane or tab, no longer closes when its work is done. It ends when he closes its last pane, as every session does today. One that
holds text he has not sent stays until he sends or clears it. A session he never opened ends at once, as today.

## Architecture

1. **One Precedent?** tmux's `destroy-unattached`.
2. **Does it hold for the Module?** Yes. `cmod serve` keeps sessions in terminals and ends them, as tmux's server does.
3. **From first principles:** one program decides when a session ends, and it is the one that knows who looks. A mod says only that it is done with it.
4. **Does today's Architecture support it?** Yes. `cmod serve` holds the Workspace, and ends a session when its last pane closes.

- **`releasePass` asks two questions before it ends a session:** does a pane of the Workspace hold it, and does it hold text not sent. Either one keeps it.
- **The Workspace is on disk,** so the answer is right from the first moment after a restart of `cmod serve`. Nothing reports, and nothing expires.
- **Closing the last pane ends the session by the path of today:** the Workspace archives it, and an archived session that runs is ended.
- **`cmod/UI.show` stays as it is,** and so do its four readers: redraws, pages, reloads, and the 24 hours of the idle release.
- **A release that waits is kept in the session's record in `cmod.sqlite`,** as `releaseOnceIdle`, beside `restartOnceIdle`. A prompt clears it. `pendingRelease` in
  memory goes.
- **A release that waits is looked at again** when a pane closes, when the text is gone, and when its turn ends.
- **Limit:** a session open only in a plain terminal is in no pane, so it is released as today, unless it holds text not sent.

## Verification

- A test: a session in a pane is released, and its turn ends. It still runs after an hour on the test's clock. Its pane closes, and it ends once.
- A test: the same in a tab behind another, and in a pane beside the one with the focus.
- A test: a session in no pane, with text not sent, stays until the text is gone.
- A test: `cmod serve` is killed while a release waits. The next one keeps the session open with no app connected, and ends it once its pane closes.
- A test: a prompt that arrives in that time clears the release.
- A test: a session in no pane ends at the end of its turn, as today.
- In the test Herdr: a released test session stays in a tab behind another, and ends after its pane closes.

## Done when

The tests pass, and the released test session stays open in the test Herdr until its pane closes.

## Revisions

1. A release waits while a person has the session on screen.
2. It waits while the session has a pane in any tab, or holds text not sent, and a waiting release is kept in the session's record.
3. The Workspace says whether a session is open. `cmod/UI.show` and the 90 seconds are out of it.
