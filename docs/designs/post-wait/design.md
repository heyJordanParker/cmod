# Posts stop waiting on each other, an old entry folds alone, and a message says where its wait went

## Problem

Jordan answers an agent in its thread, many times a day, and the reply reaches the agent's session late. Jordan
expects it there within 0.25 s. An idle test session takes a post in 0.17 to 0.24 s. From 18:26Z to 19:21Z on
12-22, 18 posts to the busiest session took over 11 s.

**What holds a post for seconds, reproduced.**

- **A burst.** `cmod serve` asks a session about all its waiting posts in one `askMails` call, and the session runs
  their `beforeMail` listeners one post after another. With a 2 s listener, 10 posts sent at once arrived after 12
  to 76 s. Past 30 s `cmod serve` drops the call, logs nothing, and asks again.

**Lone posts to a copy of a conversation of 11,345 messages, all installed mods loaded, 5 posts in each state.** "Delivered" is `mail.sqlite`'s `deliveredAt`. "Seen" is when the text entered the conversation.

| The session | Load | Delivered | Seen |
| --- | --- | --- | --- |
| at rest | 40 | 50 to 81 ms, once 1.06 s | 18 to 51 ms, its turn within 0.6 s |
| answering, no tool call | 35 | 19 to 49 ms | 30 to 42 s, when the answer ended |
| running a Bash call | 87 | 0.30 to 1.19 s | all 5 within 10 ms of the call ending |

**A busy session holds a post until Claude Code next calls the model.** cmod holds a post that arrives during a turn
and adds it to the next tool result, or starts a turn with it once the turn ends. Claude Code allows nothing sooner:
`$.prompt.submit` with `wait: false` also enters "after the tool calls under way", and nothing enters a response
being written. That is Jordan's "when its turn ends or whenever it can".

**Real posts, cause not found.** From 18:30Z to 20:00Z, 13 posts sent alone have a `deliveredAt` over 11 s after
`sentAt`, 8 of them to a busy session. A busy test session is delivered within 1.2 s, so being busy does not explain
them. Nothing records what a real post waited for, or where the 1.06 s post at rest spent its last second. Part 2
records it.

The redraws of a long conversation, revision 4's part 4, left this design. It returns when part 2 shows that wait in
a real post.

This design does not start a new copy sooner: that is #th_f5aziemhgbtm. Source: #th_3knsmjd2x6br.

## The cmod program, `cli/`

### Capabilities

none

### Precedent

VS Code stays the program's Precedent. Each part here copies one system for one fact:

- The Board's database already follows **CouchDB**, whose view engine updates its index from the documents changed
  since its last refresh: https://docs.couchdb.org/en/stable/intro/overview.html
- The message queue already follows **SMTP** and **Postfix**. SMTP PIPELINING sends each command without waiting
  for the one before: https://www.rfc-editor.org/rfc/rfc2920. Postfix logs where each delivery waited:
  https://www.postfix.org/postconf.5.html#delay_logging_resolution_limit
  - Deviation: times on the message, not in a log line <- `cmod sessions read mail` already answers its times

### API changes

`cmod sessions read mail --json` answers each message's `askedAt` and `beforeMail`.

### Depends on

`@cmodjs/core`, as today.

## The mod library, `core/`

### Capabilities

none

### Precedent

VS Code's extension API stays the Precedent. No deviation.

### API changes

```diff
  type Mail
    sentAt: string
+   askedAt?: string                  when cmod serve first asked the running session about it
+   beforeMail?: { mod, ms }[]        each listener asked, and how long its answer took
    deliveredAt?: string
```

### Depends on

`@cmodjs/core`'s session plugin, as today.

## Overlaps

none

## UX changes

none

## Architecture

1. **One Precedent** for each fact: CouchDB for the Board's late entry, SMTP for the queue.
2. **All still hold** once this ships.
3. **From first principles** a post waits for `cmod serve` and its own listeners.
4. **Today's code does not support it.** It reads every entry back to place one, and answers a session's posts as one
   call.

### 1. A late entry, `cli/src/board/engine.ts`

`cmod serve` keeps the key of each folded entry beside `log.entries`, which stays in key order.

```text
entries newer than the newest key  -> folded at the end, as today
an older entry of a thread         -> placed by its key, and that thread folds again from memory
an older entry of a channel        -> the whole Board folds again, as today
```

The thread folds into an empty log from its own entries and every channel entry, so a renamed or deleted channel
still applies. Nothing is read from the database, where today this takes 1.3 to 2.5 s.

### 2. Where a post waited, `core/src/runtime/`

`deliver` writes `askedAt` before its first call to the session about a message, and a retry keeps it. The session
already times each listener. Its answer to `askMail` now carries those times, and `cmod serve` stores them in two
new columns of `mail.sqlite`'s `queue` table, under `pragma user_version`.

```text
sentAt  -> askedAt                        cmod serve's wait
beforeMail                                each mod's listener, by itself
askedAt -> deliveredAt, less beforeMail   the time the session spent on other work
```

### 3. Each post by itself, `core/src/runtime/`

`deliver` sends one `askMail` call for each waiting message, all at once, and `askMails` goes away. The session runs
their listeners side by side and takes the messages in id order. `cmod serve` marks each delivered when its own call
answers, and each call has its own 30 s.

A post then waits for the slowest listeners among it and the posts ahead of it, never for their sum. A session
still on an older plugin can take two posts of a burst out of order until it reloads.

## Verification

1. **The Board.** `cli/tests/board.test.ts`, red first: a second computer's older reply, label, and reaction arrive
   after a newer post. The thread reads the same as after a fresh open.
2. On a copy of today's Board, that older entry folds in under 50 ms.
3. **The burst.** A `cli/tests` test, red first: a session whose listener takes 1 s gets 10 posts at once. All are
   delivered within 2 s and enter in id order, each with `askedAt` within 0.25 s of `sentAt` and `beforeMail` 1 s.
4. **Live.** 5 lone posts each to the long copy at rest, answering, and in a Bash call, with `askedAt` and
   `beforeMail` on every one.
5. `bun run --cwd cli check` and `bun run --cwd core check` pass.

## Done when

- A Board entry another computer wrote earlier changes its thread without `cmod serve` reading the whole Board.
- A burst of posts to one session is delivered in the time of its slowest listeners, not their sum.
- `cmod sessions read mail <session> --json` shows each message's wait in `cmod serve`, and each listener's time.

The thread stays open until Jordan's posts arrive within 0.25 s, measured after the release with part 2's times.

## Revisions

1. The first.
2. Times each listener by itself. Adds the cause of a burst and its fix.
3. Adds redraws of a long conversation as a cause of a lone slow post.
4. Measures that cause one change at a time, fixes it in the library, and lists the real posts still unexplained.
5. Drops the redraws. Adds what a session at rest, answering, and running a Bash call does with a post.
