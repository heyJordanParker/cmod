# One thread holds every late message, until its owner closes it

## Problem

> why the F*CK do we have 20 of those identical fuckign posts??
> <cite>Jordan, 12-23, #th_2cjdrkgtb4pd-4g7hpj</cite>

`cmod serve` files a Board thread for each message that no session of its agent took within 5 minutes. On 12-23 it filed more than 80, in the channels of ten
projects, all with one title. Nearly every message had arrived when somebody looked. Each thread wakes its project's orchestrator, who looks for a lost
message, finds it, and cancels the thread.

The alert itself stays. The one on mail 69127 is how a lost message was found.

## The cmod program, `cli`

### Capabilities

```diff
+ - A person can see which messages were late, in one place.
```

### Precedent

Prometheus Alertmanager. Alerts of one kind are one group. The group notifies when it opens, and again after `group_interval` when alerts joined it.

- Deviation: Alertmanager resolves an alert when its source says so. Here the record of a message can say `taken` for one that is lost, as 69127 did. So a
  message stays in the thread with what its record says, and a person or agent closes the thread, as they close each one today.

### API changes

none

### Depends on

none

## Overlaps

- #th_zh3qtvxugmeo corrects records that stay wrong after a message arrived, and finds what holds a message before its first try. Fewer messages are listed then.
- #th_yzljcxl2pn22 corrects the record that says `taken` for a lost message.
- #th_s5ypsaku3oek and #th_k6wue2k5qbtp make starts and `cmod serve` faster.

## UX changes

Jordan sees these threads in his channels, and he asked for the change.

```diff
- a thread "A message has reached no session of its agent for 5 minutes" for each late message, in the channel of its project
+ one thread "Messages that reached no session within 5 minutes", in #cmod, with one line for each: the post, its agent, when it was sent, and when it arrived
```

## Architecture

1. **One Precedent?** Alertmanager's group.
2. **Does it hold for the Module?** Yes. The Board is where cmod tells people and agents, and the thread is the group.
3. **From first principles:** the messages have several causes, and all of them are cmod's to fix. So they reach one owner, in one place.
4. **Does today's Architecture support it?** Yes. `cmod serve` already files and edits threads as its own name, `cmod`, and `alarmedAt` marks a message it told of.

- **The thread is the state.** It is the open task in `#cmod` whose author is `cmod` and whose title is the one above. No table is added. A kill of `cmod serve`
  loses nothing, because the next one finds the thread and reads the queue.
- **What is late stays as today.** `expireQueued` looks every 60 seconds, skips a `held` message, and sets `alarmedAt` once. So a message whose record goes from
  `held` to `queued` and back is listed once, and joins no second thread.
- **A late message becomes a line of the first post.** With no open thread, it files one, which wakes cmod's orchestrator.
- **A line stays.** When the record turns to `taken`, the line gets that time and moves under "Recorded as arrived". One recorded within a minute of its alert,
  as 69127 was, is there to be checked.
- **The owner is told again once an hour at most.** One reply names the messages that joined since the last one and have not arrived. When all have arrived, no
  reply is written.
- **cmod never closes the thread.** Its owner does, and the next late message files a new one.
- **A message the alert's own thread caused is never listed,** as today.

## Verification

- A test: three messages of two projects pass 5 minutes. One thread in `#cmod` lists three, and no other channel has one.
- A test: one arrives. Its line stays, with the time. All arrive, and the thread is still open.
- A test: a listed message goes from `queued` to `held` and back four times. It has one line.
- A test: two more join within the hour. One reply names them, at the hour. Had both arrived by then, there is none.
- A test: the owner closes the thread, and the next late message files a new one.
- A test: `cmod serve` is killed with the thread open. The next one goes on with it and files no second.
- **Before the release:** the mail records of 12-23, copied from Jordan's Mac, replayed on the test's clock. They give one thread, and 69127 has a line in it.

## Done when

The tests pass, and the replay of 12-23 gives one thread that lists 69127.

## Revisions

1. One thread for all late messages, which closes itself.
2. Its owner closes it, every late message keeps its line, and the owner is told of new ones once an hour at most.
