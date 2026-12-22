# A post waits for its own `beforeMail` listeners only, and its message says where its wait went

## Problem

Jordan answers an agent in its thread, many times a day, and the reply reaches the agent's session late. Jordan
expects it there within 0.25 s. An agent that waits on a reply does nothing until it arrives.

What a post waited for, measured on Jordan's Mac on 12-22:

| Step | Measured |
| --- | --- |
| A running test session, idle | 0.17 s and 0.24 s from send to taken |
| A new copy of an agent | 13.5 s, most of it Claude Code starting |
| A running agent's session, at the median | 0.43 s from 17:30Z to 18:00Z, 0.62 s after 19:03Z |
| `cmod serve` refolding the whole Board | 1.3 to 2.5 s. Of 50,298 entries, reading the database takes 1.2 to 2.2 s |
| Messages that bounced between sessions | up to 809 s, from 18:05Z to 18:26Z. Fixed: such a message fails once |

The posts this design must explain, from 18:26Z to 19:21Z:

- 18 posts to the busiest running session took over 11 s, up to 73 s.
- Posts to two to four sessions took over 11 s in the same minute, at 18:44Z, 18:55Z, 18:57Z, and 19:19Z.

**One cause of a burst, reproduced.** `cmod serve` asks a session about all its waiting posts in one `askMails`
call, and the session runs their `beforeMail` listeners one post after another. One test session whose listener
takes 2 s, sent 10 posts at once at a load of 89 to 178, got them after 12, 46, 50, 57, 62, 70, 74, 75, 76, and 76 s.

- Each post waits for the listeners of every post before it.
- Past 30 s `cmod serve` drops the whole call, logs nothing, and asks about each post again.
- `deliveredAt` is written when the whole call answers, though the session takes each post right after its own
  listeners. So it overstates a batched post's wait.

**Load alone does not make a listener take 30 s.** At a load of 56 to 89 on 12 cores, a listener that reads from
`cmod serve` twice took 15 to 400 ms. At 85, 20 ms of CPU work took 25 ms at the median and 162 ms at most.

**One cause of a lone slow post, reproduced: a long conversation redrawing.** In a copy of a conversation of 11,345
messages, at loads of 61 to 81, each post sent alone:

| What the session did | Posts waited |
| --- | --- |
| At rest | 0.05 to 0.16 s |
| Wrote a state key that rows read, 10 times a second | 2.9, 3.1, 3.6, 4.1, and 8.6 s |
| At rest again | 0.07 and 0.08 s |

A conversation of 2 rows with the same writes stayed at 0.06 to 0.13 s. A write to a key that no row reads redraws
nothing. Claude Code draws on the thread that also answers every mod's calls, so a listener waits while it draws.
A frequent writer is cmod-claude-code's thread titles and links, filed as #th_sfherl6apuci.

**Not explained.** This is not yet shown in the busiest session itself, whose two `beforeMail` hooks average 1.0 and
1.1 s. Why several sessions slow down in the same minute, nothing records.

This design does not start a new copy sooner: that is #th_f5aziemhgbtm. Source: #th_3knsmjd2x6br.

## The cmod program, `cli/`

### Capabilities

none

### Precedent

VS Code stays the program's Precedent. Each part here copies one system for one fact:

- The Board's database already follows **CouchDB**, whose view engine updates its index from the documents changed
  since its last refresh: https://docs.couchdb.org/en/stable/intro/overview.html
- The message queue already follows **SMTP** and **Postfix**. SMTP PIPELINING sends each command without waiting
  for the one before, and answers them in order: https://www.rfc-editor.org/rfc/rfc2920. Postfix logs where each
  delivery waited: https://www.postfix.org/postconf.5.html#delay_logging_resolution_limit
  - Deviation: times on the message, where Postfix writes a log line <- `cmod sessions read mail` already answers
    each message's times

### API changes

`cmod sessions read mail --json` answers each message's `askedAt` and `beforeMail`.

### Depends on

`@cmodjs/core`, as today.

## The mod library, `core/`

### Capabilities

none

### Precedent

VS Code's extension API stays the Precedent.

### API changes

```diff
  type Mail
    sentAt: string
+   askedAt?: string                  when cmod serve first asked the running session about it
+   beforeMail?: { mod, ms }[]        each listener asked, and how long its answer took
    deliveredAt?: string
```

### Depends on

Nothing new.

## Overlaps

none

## UX changes

none

## Architecture

1. **One Precedent** for each system: CouchDB for the Board's late entry, SMTP for the queue. No part is bespoke.
2. **Both still hold** once this ships.
3. **From first principles** a thread is the fold of its own entries and the channels' entries, in one order. A
   post's wait is `cmod serve`'s time and its own listeners' times. Nothing in it belongs to another post.
4. **Today's code does not support it.** It reads every entry back to place one, and it answers a session's posts as
   one call.

### 1. A late entry, `cli/src/board/engine.ts`

`cmod serve` keeps the key of each folded entry beside `log.entries`, which stays in key order.

```text
entries newer than the newest key  -> folded at the end, as today
an older entry of a thread         -> placed by its key, and that thread folds again from memory
an older entry of a channel        -> the whole Board folds again, as today
```

The thread folds into an empty log from its own entries and every channel entry, so a renamed or deleted channel
still applies. Nothing is read from the database.

### 2. Where a post waited, `core/src/runtime/`

`deliver` writes `askedAt` before its first call to the session about a message, and a retry keeps it. The session
already times each listener for `cmod sessions read hooks`. Its answer to `askMail` now carries those times, and
`cmod serve` stores them. `mail.sqlite`'s `queue` table gets both columns under `pragma user_version`.

```text
sentAt  -> askedAt       cmod serve's wait
beforeMail               totalrecall, cmod-claude-code (the Claude Code app), or any other mod, each by itself
askedAt -> deliveredAt   the session's wait
```

A listener's time runs from the call to its answer, so it includes waiting for a busy session to run it. A session
that is busy shows every listener slow. One slow listener shows alone.

### 3. Each post by itself, `core/src/runtime/`

`deliver` sends one `askMail` call for each waiting message, all at once, and `askMails` goes away. The session runs
their listeners side by side and takes the messages in id order. `cmod serve` marks each delivered when its own call
answers, and each call has its own 30 s.

A post then waits for the slowest listeners among it and the posts ahead of it, never for their sum. A session
still on an older plugin can take two posts of a burst out of order until it reloads.

### 4. Redraws, `core/docs/ui.md`

A write to a state key that any of a mod's styles read calls `$.ui.invalidate('ui.render')`, which redraws every row
the mod styles. Claude Code's call takes no row, so the library cannot redraw only the rows that changed. The
library keeps redrawing at once, because a slower redraw would delay what every mod shows. `core/docs/ui.md` says
under Styles that such a write costs a redraw of the whole conversation, so a mod writes it once for values that
arrive together. cmod-claude-code's writer is its own work, in #th_sfherl6apuci.

## Verification

1. **The Board.** `cli/tests/board.test.ts`, red first: a second computer's older reply, label, and reaction arrive
   after a newer post. The thread reads the same as it does after a fresh open.
2. On a copy of today's Board, that older entry folds in under 50 ms, where it takes 1.3 to 2.5 s today.
3. **The burst.** One `cli/tests` test, red first: a session whose listener takes 1 s gets 10 posts at once. All are
   delivered within 2 s and enter in id order, where today the last takes over 10 s.
4. The same test: each message shows `askedAt` within 0.25 s of `sentAt`, and `beforeMail` with that mod at 1 s.
5. `bun run --cwd cli check` and `bun run --cwd core check` pass.

## Done when

- A Board entry another computer wrote earlier changes its thread without `cmod serve` reading the whole Board.
- A burst of posts to one session is delivered in the time of its slowest listeners, not their sum.
- `cmod sessions read mail <session> --json` shows each message's wait in `cmod serve`, and each listener's time.

The thread's 0.25 s is not met while a session's listeners take longer, or while a long conversation redraws.
`beforeMail` names the slow listener.

## Revisions

1. The first.
2. Times each listener by itself. Adds the reproduced cause of a burst and its fix, one call for each post.
3. Adds the reproduced cause of a lone slow post, redraws of a long conversation, and where each part of it goes.
