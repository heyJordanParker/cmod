# A session told to end first answers the message that started it

## Problem

A message to an agent whose session has ended starts that session, and is its first prompt. When a post of another thread becomes the first turn, the starting
message can be lost, and its record says `taken`. Source: #th_yzljcxl2pn22, mail 69127, on cmod 33.15.0.

Of the 99 messages that started a session and read `taken` on Jordan's Mac, 97 are in the conversation they were sent to. Two are not, 69127 and 69147. Both went the
same way:

1. cmod started the session with the message. While Claude Code started, a post of another thread came and became the first turn. Claude Code kept the starting message in
   its own queue, for after that turn.
2. The agent answered the post and ran `cmod sessions end` on its own session, as each copy of an agent does.
3. **cmod ended it with the message still in the queue.** An end already waits for a message on its way, since 33.4.0. `isTakingMail` in `core/src/runtime/interfaces.ts`
   looks for it only among the messages handed to a running session, and a starting message is not one of them.
4. `askHeld` found the session ended, with activity later than the message, and called the message taken.

## The runtime, `core/src/runtime`

### Capabilities

none. "A session told to end first answers a prompt on its way to it" and "A post of a person reaches an agent of its thread" hold for the message that starts a
session too.

### Precedent

Amazon SQS, as the rest of the queue. A message a consumer never confirmed is delivered again.

### API changes

none

### Depends on

none

## Overlaps

- `docs/designs/message-line/design.md` sets the rule: a message is taken when its row is in the conversation's file, and it says which rows count. This design uses that
  rule and that search for an ended session, and adds none.
- `docs/designs/post-wait/design.md` lets posts of two threads pass each other. That stays. A starting message still holds back only its own thread.
- #th_zh3qtvxugmeo is about the record of a message that did enter. It stays its own thread.

## UX changes

none

## Architecture

1. **One Precedent?** SQS.
2. **Does it hold for the Module?** Yes.
3. **From first principles:** a session that cmod gave a message has work until it answered it. Only the conversation says whether it did.
4. **Does today's Architecture support it?** Yes. Both places exist, and each misses the starting message.

- **An end waits for the starting message too.** `isTakingMail` counts a `starting` message of the session. The session takes it as its next turn, answers, and then ends.
  The wait is the one of today, 30 s at most for a message the session never takes. After that the session ends.
- **An ended session's conversation decides.** `askHeld` searches it as a running session does: a `user` row with the message's tag and its whole body, or its line in a
  `user` or `queued_command` row. A tool's result that shows the id does not count, as in the conversation of 69127.
- **A message that is not there counts a try.** It goes through `notStarted`, which waits 1, 2, 4, and then 5 minutes, and hands a post to another copy of the agent after
  the second try. After 5 minutes in no conversation, the alert of today is filed, once.

## Verification

Tests in `core/tests/runtime/interfaces.test.ts` and `cli/tests/delivery.test.ts`, red first:

- A session starts with a message, takes a post of another thread as its first turn, and ends itself in it. It answers the starting message, and then ends.
- The post of the other thread is given to the session while the first message is still `starting`.
- A session is killed with the starting message in the queue. The message is `queued` with one try, and starts the session again after a minute.
- The same, with a tool's result in the conversation that shows the message's id.
- A session is killed after a turn on the starting message, before it reported. The message is `taken`, with no second start.

In real Claude Code sessions, in a home of their own, first on 33.15.0 and then on the fix. Each run starts an ended session with one message, holds it there until a post of
another thread has begun the first turn, and lets that turn end the session:

- On 33.15.0 the starting message is lost in each of 5 runs. A run that loses none does not count, and the holding is wrong.
- On the fix, each of the 10 messages in 5 runs has one turn.

## Done when

The tests and the runs pass, and it is in a release.

## Revisions

1. The starting message went first, before posts of other threads. That made every post wait for it.
2. The end waits for the starting message, because cmod had ended a session it had itself given a message.
