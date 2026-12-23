# A message that starts a session reaches it, or is sent again

## Problem

A message to an agent whose session has ended starts that session, and is its first prompt. When another message reaches the session before it, the first
one can be lost, and its record says `taken`. Source: #th_yzljcxl2pn22, mail 69127, on cmod 33.15.0.

Of the 99 messages that started a session and read `taken` on Jordan's Mac, 97 are in the conversation they were sent to. Two are not, 69127 and 69147. Both
went the same way:

1. cmod started the session with the message.
2. While Claude Code started, a post of another thread came for the same agent. The session was already registered, so cmod sent it the post, which became the
   first turn. Claude Code kept the starting message in its own queue.
3. The agent answered the post and ended its session. Claude Code took the starting message out of its queue in the same second, and no turn ran.
4. `askHeld` in `core/src/runtime/interfaces.ts` found the session ended, with activity later than the message. It called the message taken.

## The runtime, `core/src/runtime`

### Capabilities

none. "A post of a person reaches an agent of its thread" holds for the message that starts a session.

### Precedent

Amazon SQS, as the rest of the queue. A message a consumer never confirmed is delivered again.

### API changes

none

### Depends on

none

## Overlaps

- `docs/designs/message-line/design.md` sets the rule: a message is taken when its row is in the conversation's file. A running session follows it. An ended one does not
  yet.
- #th_zh3qtvxugmeo is the opposite fault, a message that entered and reads as not delivered. It stays its own thread.

## UX changes

none

## Architecture

1. **One Precedent?** SQS.
2. **Does it hold for the Module?** Yes. A `held` message of an ended session goes back to the queue today.
3. **From first principles:** activity in a session does not say which message it answered. Only the conversation says that.
4. **Does today's Architecture support it?** Yes. The starting message is in the conversation with its id, and `computer.read` reads that conversation.

- **The starting message goes first.** `deliver` sends a session nothing else while a message of it is `starting`. Today it skips only the later posts of the same
  thread. The next messages enter as soon as the first is taken.
- **An ended session's conversation decides.** `askHeld` looks for the id of the `starting` message in the messages since it was sent. When it is there, the message
  is taken. When it is not, the message goes back to `queued` and starts the session again.
- **A message sent as the person has no id in its text,** so it is found by its whole text.

## Verification

Tests in `cli/tests/delivery.test.ts`, red first:

- A session starts with one message, and a post of another thread comes before its first turn. The post is sent only after the starting message is taken.
- A session ends with later activity and without the starting message. The message starts it again, and is in the conversation once.
- A session ends after a turn on the starting message, before it could report. The message is `taken`, and no second start happens.
- The same for a message sent as the person.

In real Claude Code sessions, in a home folder of their own: two messages of two threads to one ended session, 10 times. Each of the 20 messages is in the
conversation once, in the order they were sent.

## Done when

The tests and the 10 runs pass, and it is in a release.

## Revisions

1. This design.
