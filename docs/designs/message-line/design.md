# A session knows which messages entered its conversation

## Problem

On `main`, a post that the Board or another session sends to a real session is never marked taken. `cmod serve` asks about it again every
30 seconds, and the later posts of its thread stay queued. Source: #th_3knsmjd2x6br-3xorpj. 33.13.0 does not have the fault.

- `enter` in `core/src/runtime/conversations.ts` gives a session a message in two parts: a note of the cmod plugin that holds the tagged
  text, and then a prompt that holds only the line `mailLineOf` writes, such as `Message 67086 from jarvis (d784a290) in #cmod: …`.
- A mod that reads the conversation gets the prompt as a `user` row, and never the note.
- `isShown` in `core/src/runtime/held-mail.ts` looks for a `user` row that holds the `<cmod-message>` tag with the id and the whole body.
  No row of a real session does.

The tests and the replay of #th_pq3kysbiql57 passed because their stand-in sessions put the tagged text into the `user` row.

A post that arrives inside a turn has a second fault, on `main` too. `tool.call` in `core/src/runtime/conversations.ts` reports it taken, and
only then hands it to Claude Code with the tool's result. Real Claude Code sessions, killed at each step, show what is left after a restart:

| Killed when | In the conversation after the restart |
| --- | --- |
| the text was handed to Claude Code | no |
| `session.append` answered for its row | no, because Claude Code writes the row to its file about 100 ms later |
| the row was in the conversation's file | yes |

So a post reported at either of the first two steps is lost, and its row says `taken`. The fact that it entered is kept in memory alone, so
a session that restarts before `cmod serve` heard the report answers `not here` and gets the post twice.

This corrects revision 12 of the post-delivery design, which says a post can be found by its id and not in which form or when.

## The runtime, `core/src/runtime`

### Capabilities

none. "A post of a person reaches an agent of its thread" works on a real session.

### Precedent

Amazon SQS, as the rest of the queue. A consumer ends a message by the handle it received with it, never by the message's body. Here the
line is what the conversation received, and the id is in it.

### API changes

none

### Depends on

none

## Overlaps

- `mailLineOf` in `core/src/records.ts` writes the line today, and `isShown` calls the same function, so the two can't differ.
- The session's state in `<store>/mail` keeps the ids of messages sent into a session as the person, which enter as plain text with no
  id. It stays for those alone. Every other message has its id in the conversation's file, so no second record is added.
- `rowOfLine` in `core/src/session/context/turn/message/message.ts` reads one line of that file into a row today, and the search uses it. The
  search does not use `messagesOf` in the same file. That function leaves out the line on purpose, so a message reads back once, and gives
  the note and a post inside a turn the same form.

## UX changes

none

## Architecture

**A message is taken when its row is in the conversation's file.** That file, `transcriptPath` of `$.session.info()`, is what a session
restarts from, so it is the one record of what entered. A row that is only in memory is not taken yet.

| How the message enters | The row in the file | How it is found |
| --- | --- | --- |
| A running session at rest gets it | `user`, with the words Claude Code adds and the line | The line equals one whole line of the row |
| A session starts with it | `user`, with the tagged text | A cmod message tag with its number |
| It arrives inside a turn | `hook_additional_context`, with the tagged text | A cmod message tag with its number |
| It waits in Claude Code's own prompt queue | `queued_command`, with the line | The line equals one whole line of the row |
| It is a note for the agent that starts no turn | `plugin_note`, with the mod's text | The row's `uuid`, or its text after a restart |
| It is sent as the person | `user`, with the plain text | The text after the kept anchor, as now |

1. **Handing a message over marks nothing.** `tool.call` gives the text to Claude Code, and the message stays `held`.
2. **The row marks it.** Claude Code raises `session.append` for each row, by the door `hook-context` for a post inside a turn. The session
   then waits until the file holds that row's `uuid`, and reports the message taken. That is about 100 ms.
3. **A handed text that got no row enters as a prompt.** When the turn completes and no row came, as after a stopped turn, the session
   enters the message as it does for one that found no tool call. `main` loses it there.
4. **An id this process does not know is looked up in the file,** before the session enters it and before it answers `not here`. It reads the
   file from its end back to the time the message was sent, because no row of it is older. A new message reads the last part alone.

- **The file, not `$.session.messages()`.** Its plain form leaves out the row of a post inside a turn. Its `api` form has it, and only since
  the last compaction, so a post that entered before one would enter twice.
- **The whole line, not a part of it.** `Message 28` with no subject is the start of `Message 280 from …`, so a search for the text
  inside the row finds the wrong one.
- **The row's kind decides, before its text.** Only `user`, `hook_additional_context`, and `queued_command` rows are searched for a message
  that a turn answers. Over the last 6 MB of 40 real conversations, this found the line in 215 `user` rows and the tag in 39 more, the tag in
  all 183 `hook_additional_context` rows, and nothing in 364 `plugin_note` rows, 129 `user` rows of tool results, and 113 answers.
- **A note beside a line counts once a model answers with it in the conversation,** also while the line still waits in Claude Code's prompt queue.
  Until then no turn has run for it. A tool's result or an answer that quotes the id never counts.
  A session killed between the note and the line gets the message again, so its conversation can hold the note twice, with one turn.

## Verification

- A stand-in session in `cli/tests/delivery.test.ts` holds the line and never the tagged text. Its tests fail before the change.
- Messages 28 and 280, both with no subject: each is found only by its own line.
- The released form of the plugin in real Claude Code sessions, in a home folder of their own: a post of a person, a post of an agent,
  and a message of another session, each to a session at rest, to one inside a command, and to one that starts for it. Each row becomes
  `taken`, and the next post of its thread enters.
- A real session killed after the note and before the line. After its restart the message has one turn.
- A real session killed at each step of a post inside a command: after `cmod serve` sent it, after the text was handed over, after
  `session.append` answered, after the row is in the file, and after the report. After its restart the post is in the conversation once.
- The same with `cmod serve` down for the report, and once more with a compaction between the post and the restart.
- A turn stopped after the text was handed over and before its row. The post enters once.
- A session at rest killed after its line was submitted and before the file holds it. The post enters once.

## Done when

The kill run and the replay of #th_pq3kysbiql57 pass with real sessions, before the release, and no row is left `held` after its message
entered.

## Revisions

1. A message is found by its line.
2. A message is taken when its row is in the conversation's file, so a post inside a turn survives a kill at each step.
3. The search reads the file's rows with `rowOfLine`, because `messagesOf` leaves out the line and shows the note as a message.
