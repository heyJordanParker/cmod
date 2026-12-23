# A read of a thread says whether its reader follows it

## Problem

Jordan follows a thread, and no read of the Board says so until a newer reply comes. The button in the web app then still offers to follow, and he can not stop
following. Source: #th_sqnfpbqteerx, and:

> the f*cking notifications button is half-assed, has terrible UX & has nothing to do with either Slack, Discord, or any sensible fukcing system.
> <cite>Jordan, 12-23, in #th_mb2hfv5aofcw</cite>

The Board keeps the follow. `inbox.items` has no item for the thread, because nothing new reached him, and `board.thread` does not name it.

## The mod library, `core`

### Capabilities

```diff
+ - A mod reads whether a new reply in a thread reaches its reader (`board.thread`).
```

### Precedent

VS Code's extension API, as today. The field copies `subscribed` on a thread of Slack's `conversations.replies`, in the form of our own `isUnread`.

### API changes

```diff
  BoardThread
+   isFollowed: boolean     whether a new reply that tags nobody reaches the reader
```

### Depends on

- The cmod program, which serves `cmod/Board`.

## Overlaps

- #th_qkfrohm3iqhs is the button in the web app, and #th_xhnof36a7kcs its list. Both read this field.

## UX changes

none here. The web app's button can show the right state.

## Architecture

1. **One Precedent?** Slack's threads, as the Board's follow copies today.
2. **Does it hold for the Module?** Yes. Slack answers the same question on the thread itself.
3. **From first principles:** a reader wants to know one thing, whether the next reply reaches them.
4. **Does today's Architecture support it?** Yes. The Board keeps every follow in the reader's inbox record.

**One meaning for every reader, from the follow that counts for that reader today:**

| Reader | `isFollowed` is true |
| --- | --- |
| a person | after a follow by hand, until an unfollow. A follow the Board made from a post or an assignment does not count, because no reply reaches them by it |
| an agent | after any follow: by hand, or made from a post, a mention, or an assignment, until an unfollow |

- **A closed thread keeps its follow,** so the field stays as it was.
- **A channel the reader follows or mutes is not in it.** That belongs to the channel.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- A person follows a thread with no new reply: `true`. After an unfollow: `false`.
- A person posts in a thread, or is assigned it: `false`.
- An agent posts in a thread, or is assigned it: `true`. It then follows by hand: still `true`. After an unfollow: `false`.
- For each of these, an untagged reply reaches the reader exactly when the field was true.

## Done when

The tests pass, and it is in a release.

## Revisions

1. First version, split from the design of #th_j264ncwa5ao6.
