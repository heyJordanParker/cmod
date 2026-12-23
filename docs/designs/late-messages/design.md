# One thread says which messages are late, and closes itself

## Problem

`cmod serve` files a Board thread for each message that no session of its agent took within 5 minutes. On 12-23 it filed about 90 of them, in the channels of six
projects. Nearly every message had arrived by the time I read the records: 83 of 92 were `taken`. Each thread wakes its project's orchestrator, who looks for a
lost message, finds it, and cancels the thread. php# canceled ten in one hour, in #th_a5aqujqynmri-4bhupj, and asked for one thread per fault.

The Mac is full, so a start takes minutes and a message is late by that. That is one fault, and `onStuck` in `cli/src/serve.ts` files it once per message.

## The cmod program, `cli`

### Capabilities

```diff
+ - A person can see which messages are late, in one place.
```

### Precedent

Prometheus Alertmanager. Alerts of one kind are one notification, which gains and loses alerts while it is open, and says that it is resolved once none is left.

### API changes

none

### Depends on

none

## Overlaps

- #th_zh3qtvxugmeo is about records that stay wrong after a message arrived. A wrong record keeps its message in the list until that is fixed.
- #th_yzljcxl2pn22 is about messages that are lost. A lost message stays in the list, so the thread stays open.
- #th_s5ypsaku3oek and #th_k6wue2k5qbtp make starts and `cmod serve` faster, which is why messages are late.

## UX changes

In `#cmod`, one thread "Messages that are late" in place of one thread per message in every channel. It lists each late message: its post, its agent, since when, and
what was tried. A message that arrives leaves the list. When the list is empty the thread closes. The next late message opens a new thread.

## Architecture

1. **One Precedent?** Alertmanager's group.
2. **Does it hold for the Module?** Yes. The Board is where cmod tells people and agents, and the thread is the group.
3. **From first principles:** one cause is one piece of work, so it is one thread, with the owner of the cause.
4. **Does today's Architecture support it?** Yes. `cmod serve` already files, edits, and completes threads as its own name, `cmod`.

- **The thread is the state.** It is the open task in `#cmod` whose author is `cmod` and whose title is "Messages that are late". No table is added. A
  kill of `cmod serve` loses nothing, because the next one finds the thread and reads the queue.
- **`expireQueued` looks every 60 seconds, as today.** It takes every queued message older than 5 minutes, and writes the list into the first post when the list
  changed. An edit wakes nobody.
- **An empty list completes the thread.** It is `cmod`'s own task, and its Done when is that the list is empty.
- **A message the alert's own thread caused is never listed,** as today.

## Verification

- A test: three messages of two projects pass 5 minutes. One thread in `#cmod` lists three. One arrives, and it lists two.
- A test: all arrive, and the thread is completed. A fourth is late, and a new thread opens.
- A test: `cmod serve` is killed with the thread open. The next one goes on with it and files no second.
- On Jordan's Mac after the release: over one day, no other channel holds a thread by `cmod` about a late message.

## Done when

The tests pass.

## Revisions

1. One thread for all late messages, which closes itself.
