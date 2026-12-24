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

**Posts since 33.12.0.** It reached all three computers at 20:24Z. In the 20 minutes after, the median of a post that
waited alone went from 0.66 to 0.27 s, and 3 of 124 posts took over 11 s, against 54 of 549 before. New copies are
in both counts, and the cause is not measured.

The redraws of a long conversation, revision 4's part 4, left this design. In revision 4's test they grew the time
before the first listener and the time between the listeners and the post entering. They return when a real lone
post to a session at rest shows over 1 s in `askedAt` to `heardAt` or in `turnAt` to `deliveredAt`.

They stay out. A copy of a long conversation, 2,008 rows, took a post at rest in 0.73 to 0.94 s from `turnAt` to
`deliveredAt` on a quiet Mac Studio, and a new session with the same mods in 0.18 to 0.26 s. One shell hook that reads
the whole conversation, already fixed in dotfiles, took 0.42 to 0.48 s of the long one. Neither the redraws nor the
worker the mods share holds a post for seconds there, so the 7 to 11 s posts on the MacBook come with its load.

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

`cmod sessions read mail --json` answers each message's `askedAt`, `heardAt`, `beforeMail`, and `turnAt`.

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
+   heardAt?: string                  when the session started on that ask, before its first listener
+   beforeMail?: { mod, ms }[]        each listener asked, and how long its answer took
+   turnAt?: string                   when its listeners were done and no post ahead of it was left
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

Every stretch of a delivery has its own time, as Postfix logs four of them:

```text
sentAt  -> askedAt       cmod serve's wait
askedAt -> heardAt       the ask reaching the session
beforeMail               each mod's listener, by itself
turnAt, less heardAt
  and the listeners      the wait for the posts ahead
turnAt  -> deliveredAt   the post entering the session
```

`deliver` writes `askedAt` before its first call about a message, and a retry keeps it. The session keeps each
message's times by its id, beside `enteredMail`, and every ask about that message answers them. So a call that ran
out of its 30 s loses nothing, also once the post has entered, when a second ask answers `sent`. `cmod serve`
stores the times in new columns of `mail.sqlite`'s `queue` table, under `pragma user_version`.

### 3. Listeners side by side, `core/src/runtime/`

A session's plugin says at registration that it takes side-by-side asks in order. To such a session `deliver`
sends one `askMail` call for each waiting message, all at once. The session runs their listeners side by side and
takes the messages in id order. Each call has its own 30 s. An older plugin gets `askMails` as today, one post
after another, until it reloads, so `askMails` stays in this release.

A post then waits for the slowest listeners among it and the posts ahead of it, never for their sum, and posts
always enter in the order they were sent.

## The rules check before each prompt

Before each prompt enters, the cmod plugin asks for the time of every file and folder that can change a rule, 32 of
them on this Mac. It runs `cmod rules sync` when one changed, and asks all 32 again. In a traced session, with every
core of the Mac busy, the first round took 0.36 s, the sync 0.37 s, and the second round 0.14 s.

`cmod serve` already tells the plugin when a plugin is installed, updated, linked, or turned on or off, and Claude Code
tells it when a settings file changed. So the check becomes a mark: each of these sets it, for the project's settings
too, and the next prompt runs the sync only when it is set. A prompt with nothing changed asks for no file. An edit of
a rule in a linked checkout reaches the plugin as `cmod watch`'s change of that checkout. The first prompt of a session
runs the sync, as today.

A watcher of the rules inside `cmod serve` is refused. It would be a second way to hear the same changes. In 50 quiet
seconds none of the 32 changed.

## Verification

1. **The Board.** `cli/tests/board.test.ts`, red first: a second computer's older reply, label, and reaction arrive
   after a newer post. The thread reads the same as after a fresh open.
2. On a copy of today's Board, that older entry folds in under 50 ms.
3. **The burst.** A `cli/tests` test, red first: a session whose listener takes 1 s gets 10 posts at once. All are
   delivered within 2 s and enter in the order sent, also when the first listener is the slowest, each with
   `askedAt` within 0.25 s of `sentAt` and `beforeMail` 1 s. A session whose plugin does not say it takes them in
   order gets one `askMails` call.
4. **A dropped call.** A `cli/tests` test, red first: a listener of 31 s on a faked clock and one dropped call.
   The message's record shows the 31 s.
5. **Live.** 5 lone posts each to the long copy at rest, answering, and in a Bash call, with every time on every
   one.
6. **The rules check.** Tests, red first: a second prompt with nothing changed asks for no file and runs no sync. One
   after an update, after a turn of a plugin on or off in the project's settings, and after an edit of a linked
   checkout's rule runs it once, and the agent is told the new rule.
7. `bun run --cwd cli check` and `bun run --cwd core check` pass.

## Done when

- A Board entry another computer wrote earlier changes its thread without `cmod serve` reading the whole Board.
- A burst of posts to one session is delivered in the time of its slowest listeners, not their sum.
- `cmod sessions read mail <session> --json` shows each stretch of each post's delivery.

The thread stays open until Jordan's posts arrive within 0.25 s, measured after the release with part 2's times.

## Revisions

1. The first.
2. Times each listener by itself. Adds the cause of a burst and its fix.
3. Adds redraws of a long conversation as a cause of a lone slow post.
4. Measures that cause one change at a time, fixes it in the library, and lists the real posts still unexplained.
5. Drops the redraws. Adds what a session at rest, answering, and running a Bash call does with a post.
6. Times every stretch, keeps the times through a dropped call, and asks side by side only a plugin that takes
   the posts in order.
7. Reads no file for the rules before a prompt when nothing changed.
8. Measures a long conversation on a quiet Mac, and leaves its redraws out.
