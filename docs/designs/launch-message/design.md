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
   looks for it only among the messages handed to a running session, and a starting message is not one of them. **It also counts its 30 s from the moment the message was handed
   over.** Both messages were older than that before the first turn began: 69127 by 3 minutes, 69147 by 91 seconds. A session can take no message while its turn runs, so that clock
   runs out during any long turn, for every message and not only a starting one.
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

- **An end waits for each message the session has not taken,** a `starting` one too.
- **The wait is counted from the end of the turn,** because that is the first moment the session can take a message. Claude Code starts the next prompt of its queue in the same second.
  The session keeps that moment with its pending end, so asking again does not move it. A turn that starts for a message ends the wait, and its own end begins a new one.
- **30 s after the turn's end with no new turn,** the message is not with Claude Code. The session ends, and the message goes back to the queue with a try.
- **A message sent while the session stops goes out as soon as the stop is over.** `cmod serve` then delivers the session's waiting messages, which starts it again. Today
  such a message waits for the next pass over the queue, up to 3 minutes later.
- **An ended session's conversation decides.** `askHeld` searches it as a running session does: a `user` row with the message's tag and its whole body, or its line in a
  `user` or `queued_command` row. A tool's result that shows the id does not count, as in the conversation of 69127. A message sent as the person enters as plain text, so it is found as today: a `user` row after
  the time it was sent that holds its whole text.
- **A message that is not there counts a try.** It goes through `notStarted`, which waits 1, 2, 4, and then 5 minutes, and hands a post to another copy of the agent after
  the second try. After 5 minutes in no conversation, the alert of today is filed, once.

## Verification

Tests in `core/tests/runtime/interfaces.test.ts` and `cli/tests/delivery.test.ts`, red first:

- A session starts with a message, takes a post of another thread as its first turn, and ends itself in it. It answers the starting message, and then ends.
- The post of the other thread is given to the session while the first message is still `starting`.
- A session is killed with the starting message in the queue. The message is `queued` with one try, and starts the session again after a minute.
- The same, with a tool's result in the conversation that shows the message's id.
- The same turn takes 4 minutes, with the starting message 3 minutes old before it began: answered, and then the end.
- A session with a pending end and a message it never takes ends 30 s after its turn, however often it asks.
- A message sent as the person started the session and was answered before a kill: `taken`, and no second start. The same one killed before its turn: started again.
- A session is killed after a turn on the starting message, before it reported. The message is `taken`, with no second start.
- A message sent while `cmod sessions end` still runs starts the session once the end is over, with no pass over the queue in between.

In real Claude Code sessions, in a home of their own, first on 33.15.0 and then on the fix. Each run starts an ended session with one message, holds it there until a post of
another thread has begun the first turn, and lets that turn end the session after more than 60 s, as in the two that were lost:

- On 33.15.0 the starting message is lost in each of 5 runs. A run that loses none does not count, and the holding is wrong.
- On the fix, each of the 10 messages in 5 runs has one turn.
- A message sent at the moment of `cmod sessions end` has its turn within 30 s. On 34.1.0 it took 39 and 56 s.

## Done when

The tests and the runs pass, and it is in a release.

## Revisions

1. The starting message went first, before posts of other threads. That made every post wait for it.
2. The end waits for the starting message, because cmod had ended a session it had itself given a message.
3. The wait counts from the end of the turn, because no session takes a message during one. Counted from the hand-over, it had run out before both lost messages could enter.
4. A message sent during a stop goes out when the stop is over, because two real runs on 34.1.0 left it waiting for the next pass over the queue.
