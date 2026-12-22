# A late Board entry folds its thread alone, and a message records when its session was asked

## Problem

Jordan answers an agent in its thread, many times a day, and the reply reaches the agent's session late. Jordan
expects it there within 0.25 s. An agent that waits on a reply does nothing until it arrives.

What a post waited for, measured on Jordan's Mac on 12-22:

| Step | Measured |
| --- | --- |
| A running probe session, idle | 0.17 s and 0.24 s from send to taken |
| The same probe in a tool call | 0.05 s, read at its next tool call |
| A new copy of an agent | 13.5 s: `beforeMail` asked at 0.08 s, `sessions.start` answered 2.6 s after its call |
| A running agent's session, at the median | 0.43 s from 17:30Z to 18:00Z, 0.62 s after 19:03Z |
| `cmod serve` refolding the whole Board | 1.3 to 2.5 s. Of 50,298 entries, reading the database takes 1.2 to 2.2 s and folding 0.1 to 0.3 s |
| Messages that bounced between sessions | up to 809 s, from 18:05Z to 18:26Z. Fixed: a message no session starts for fails once |

Two waits are open:

- One entry another computer wrote earlier than this one's newest makes `cmod serve` read and fold the whole Board,
  and it answers nobody meanwhile.
- A message holds `sentAt` and `deliveredAt`. The wait between them is `cmod serve`'s or the session's, and nothing
  says which. From 18:26Z to 19:13Z, 35 of 242 posts took over 11 s, 20 of them to sessions that already ran, up to
  160 s. A session answers as soon as it has a post, and `deliveredAt` is that answer, so none of the 20 sat with
  its session waiting for a tool call. No delivery timed out after 18:40Z.

This design removes the first and splits the second. It does not start a new copy sooner: that is
#th_f5aziemhgbtm. Source: #th_3knsmjd2x6br.

## The cmod program, `cli/`

### Capabilities

none

### Precedent

VS Code stays the program's Precedent. Each part here copies one system for one fact:

- The Board's database already follows **CouchDB**, whose view engine updates its index from
  the documents changed since its last refresh:
  https://docs.couchdb.org/en/stable/intro/overview.html
- The message queue already follows **Postfix**, whose log splits each delivery's wait in `delays=a/b/c/d`:
  https://www.postfix.org/postconf.5.html#delay_logging_resolution_limit
  - Deviation: two times on the message, where Postfix writes four numbers in a log line <- `cmod sessions read mail`
    already answers each message's times

### API changes

`cmod sessions read mail --json` answers each message's `askedAt`.

### Depends on

`@cmodjs/core`, as today.

## The mod library, `core/`

### Capabilities

none

### Precedent

VS Code's extension API stays the Precedent. `askedAt` is named as `sentAt`, `handedAt`, and `deliveredAt` are.

### API changes

```diff
  type Mail
    sentAt: string
+   askedAt?: string   when cmod serve first asked the running session about it
    deliveredAt?: string
```

### Depends on

Nothing new.

## Overlaps

none

## UX changes

none

## Architecture

1. **One Precedent:** CouchDB for the Board's late entry, Postfix for the message's times. No part is bespoke.
2. **Both still hold** for the database and the queue as a whole.
3. **From first principles** a thread is the fold of its own entries and the channels' entries, in one order. A
   late entry changes one thread. A delivery's wait is three times, and the middle one is stored nowhere.
4. **Today's Board does not support it.** It keeps folded entries without their place in the order, so it reads them
   all back from the database. The order stays in memory.

### A late entry, `cli/src/board/engine.ts`

`cmod serve` keeps the key of each folded entry beside `log.entries`, which stays in key order.

```text
entries newer than the newest key  -> folded at the end, as today
an older entry of a thread         -> placed by its key, and that thread folds again from memory
an older entry of a channel        -> the whole Board folds again, as today
```

The thread folds into an empty log from its own entries and every channel entry, so a renamed or deleted channel
still applies. Its messages then replace the ones in the log. Nothing is read from the database.

### When a session was asked, `core/src/runtime/interfaces.ts`

`deliver` writes `askedAt` before its first `askMail` or `send` call to the session that runs the message, and a
retry keeps it. `mail.sqlite`'s `queue` table gets the column, added under `pragma user_version`.

```text
sentAt  -> askedAt       cmod serve's wait
askedAt -> deliveredAt   the session's wait: its `beforeMail` mods, then taking the message
```

A message that arrives while an earlier one is still being taken shows that wait before `askedAt`. The earlier
message's `askedAt` and `deliveredAt` then show that the session held it. A message that wakes a session, or goes
to another computer, has no `askedAt` here.

## Verification

1. **The Board.** `cli/tests/board.test.ts`, red first: a second computer's older reply, label, and reaction arrive
   after a newer post. The thread reads the same as it does after a fresh open.
2. On a copy of today's Board, that older entry folds in under 50 ms, where it takes 1.3 to 2.5 s today.
3. **The message.** One `cli/tests` test, red first: a session whose `beforeMail` takes 1 s has `askedAt` within
   0.25 s of `sentAt`, and `deliveredAt` at least 1 s after `askedAt`.
4. `bun run --cwd cli check` and `bun run --cwd core check` pass.

## Done when

- A Board entry another computer wrote earlier changes its thread without `cmod serve` reading the whole Board.
- `cmod sessions read mail <session> --json` shows each message's wait in `cmod serve` and in its session.

The thread's 0.25 s is not met by these two parts. `askedAt` says where the rest of the wait is.

## Revisions

1. The first.
