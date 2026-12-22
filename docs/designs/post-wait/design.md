# A write redraws only its readers, posts stop waiting on each other, and a message says where its wait went

## Problem

Jordan answers an agent in its thread, many times a day, and the reply reaches the agent's session late. Jordan
expects it there within 0.25 s. An idle test session takes a post in 0.17 to 0.24 s. From 18:26Z to 19:21Z on
12-22, 18 posts to the busiest session took over 11 s.

**What holds a post for seconds, reproduced.**

- **A burst.** `cmod serve` asks a session about all its waiting posts in one `askMails` call, and the session runs
  their `beforeMail` listeners one post after another. With a 2 s listener, 10 posts sent at once arrived after 12
  to 76 s. Past 30 s `cmod serve` drops the call, logs nothing, and asks again.
- **Redraws in a long conversation.** A write to a state value that a style reads redraws every row. Lone posts to a
  copy of a conversation of 11,345 messages, at loads of 26 to 51:

| Mods loaded | Who writes, 10 times a second | At rest | While it writes |
| --- | --- | --- | --- |
| cmod | a plain plugin | 31 to 34 ms | 61 to 397 ms |
| cmod, cmod-claude-code | a plain plugin | 32 to 39 ms | 22 to 260 ms |
| all installed | a plain plugin | 29 to 34 ms | 0.5 to 1.2 s |
| cmod | a cmod mod | 24 to 53 ms | 78 to 415 ms |
| all installed | a cmod mod | 51 ms to 1.5 s | 0.8 to 5.3 s |

  All the listeners of a post together took at most 7 ms. The time grew before the first listener started, up to
  3 s, and between the listeners and the post entering the session. Each step of a delivery waits for the drawing,
  and more mods cost more for each drawn row.
- **The first seconds of a long conversation.** cmod-claude-code measured 5 posts right after opening at 8.0 to
  2.9 s, then 0.05 to 0.08 s. Writing its chips in groups changed nothing. The step that takes the time is unknown.

**Real posts, cause not found.** From 18:30Z to 20:00Z, 13 posts sent alone waited over 11 s:

| Sent to | Posts | The session then |
| --- | --- | --- |
| The busiest session | 5 | ran a Bash call for 3 posts, was answering for 2 |
| Four other long sessions | 4 | ran a Bash call or was answering for 3, idle 21 minutes for 1 |
| Sessions of 63 to 320 messages | 4 | no message for over 2.5 hours, and no process now |

Nothing records when a listener of a real post started or ended, so the step the test shows cannot be looked for in
them. Part 2 records it. Lone posts of 5.1 and 7.8 s to sessions of about 850 messages are unexplained too.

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

`cmod sessions read mail --json` answers each message's `askedAt` and `beforeMail`. `cmod new` and `cmod check`
write the `redraw` line of part 4 into a mod's types contract.

### Depends on

`@cmodjs/core`, as today.

## The mod library, `core/`

### Capabilities

none

### Precedent

VS Code's extension API stays the Precedent. Reads are tracked as **Vue** tracks them, one property at a time:
https://vuejs.org/guide/extras/reactivity-in-depth.html

### API changes

```diff
  type Mail
    sentAt: string
+   askedAt?: string                  when cmod serve first asked the running session about it
+   beforeMail?: { mod, ms }[]        each listener asked, and how long its answer took
    deliveredAt?: string
```

`mod.state` reads and writes stay as they are.

### Depends on

Claude Code's `$.state`.

## Overlaps

none

## UX changes

none

## Architecture

1. **One Precedent** for each fact: CouchDB for the Board's late entry, SMTP for the queue, Vue for reads.
2. **All still hold** once this ships.
3. **From first principles** a post waits for `cmod serve` and its own listeners, and a write draws what it changed.
4. **Today's code does not support it.** It reads every entry back to place one, answers a session's posts as one
   call, and redraws every row for any write.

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

### 4. Redraws, `core/src/runtime/state.ts` and `ui.ts`

Today a write to a state value that a style or pane read calls `$.ui.invalidate`, which redraws every row. Claude
Code also redraws a row when a `$.state` value that row read is written, and draws that row alone.

```text
a style or pane reads mod.state   -> the library records the key, and the entry of a plain object
after it draws                    -> $.state.get of one `redraw` value for each, missing entries included
a write                           -> $.state.set of the key's `redraw` value and of each changed entry's,
                                     and no $.ui.invalidate
```

A style that reads one entry redraws only when that entry changes. A style that lists the entries redraws on any
change. No mod changes its code.

With a plain plugin in the same copy and 10 writes a second, a value one row reads drew 1 row, cost about 5 ms of
processor time, and lone posts waited 35 to 112 ms. `$.ui.invalidate` drew 73 rows, cost about 230 ms, and posts
waited 155 to 572 ms. How much of a real post's wait this removes, nothing shows yet.

The validator refuses a `$.state` value that a plugin's types contract does not declare, though Claude Code runs
it. `cmod new` writes `redraw: StateFamily<number>` there, and `cmod check` adds it to an older mod.

In a test session whose replies named 16 threads, in under a minute `anyhost` asked for 76 redraws, `cmod` for 64,
and `cmod-claude-code` for 34. cmod-claude-code's one opener for each thread is its own work, in #th_sfherl6apuci.

## Verification

1. **The Board.** `cli/tests/board.test.ts`, red first: a second computer's older reply, label, and reaction arrive
   after a newer post. The thread reads the same as after a fresh open.
2. On a copy of today's Board, that older entry folds in under 50 ms.
3. **The burst.** A `cli/tests` test, red first: a session whose listener takes 1 s gets 10 posts at once. All are
   delivered within 2 s and enter in id order, each with `askedAt` within 0.25 s of `sentAt` and `beforeMail` 1 s.
4. **The redraw.** A `core/tests` test, red first: a row reads a missing entry, the test writes it, and that row
   redraws and no other.
5. **Live.** The long copy with all installed mods, a cmod mod writing one row's entry 10 times a second: 5 lone
   posts each under 0.25 s, where today they take 0.8 to 5.3 s.
6. `bun run --cwd cli check` and `bun run --cwd core check` pass, and `cmod check` passes on a new mod.

## Done when

- A Board entry another computer wrote earlier changes its thread without `cmod serve` reading the whole Board.
- A burst of posts to one session is delivered in the time of its slowest listeners, not their sum.
- A lone post to a long conversation whose mod writes 10 times a second arrives within 0.25 s.
- `cmod sessions read mail <session> --json` shows each message's wait in `cmod serve`, and each listener's time.

The thread stays open until Jordan's posts arrive within 0.25 s, measured after the release with part 2's times.

## Revisions

1. The first.
2. Times each listener by itself. Adds the cause of a burst and its fix.
3. Adds redraws of a long conversation as a cause of a lone slow post.
4. Measures that cause one change at a time, fixes it in the library, and lists the real posts still unexplained.
