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

This corrects revision 12 of the post-delivery design, which says a post can be found by its id and not in which form.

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
  id. It stays for those alone. Every other message has its id in the conversation, so no second record is added.

## UX changes

none

## Architecture

A message is in the conversation when a `user` row holds its line, whole, as one line of that row.

| How the message enters | What the `user` row holds | How it is found |
| --- | --- | --- |
| A running session gets it | The words Claude Code adds, and the line | The line equals one line of the row |
| A session starts with it | The tagged text | The tag's id and the body, as now |
| It arrives inside a turn | No row, because it stands beside a tool's result | `mail.mark` marks it as it enters, as now |
| It is sent as the person | The plain text | The text after the kept anchor, as now |

- **The whole line, not a part of it.** `Message 28` with no subject is the start of `Message 280 from …`, so a search for the text
  inside the row finds the wrong one.
- **The note alone does not count.** No turn has run for it. A session killed between the two parts gets the message again, so its
  conversation can hold the note twice, and the message has one turn.

## Verification

- A stand-in session in `cli/tests/delivery.test.ts` holds the line and never the tagged text. Its tests fail before the change.
- Messages 28 and 280, both with no subject: each is found only by its own line.
- The released form of the plugin in real Claude Code sessions, in a home folder of their own: a post of a person, a post of an agent,
  and a message of another session, each to a session at rest, to one inside a command, and to one that starts for it. Each row becomes
  `taken`, and the next post of its thread enters.
- A real session killed after the note and before the line. After its restart the message has one turn.

## Done when

The kill run and the replay of #th_pq3kysbiql57 pass with real sessions, before the release, and no row is left `held` after its message
entered.
