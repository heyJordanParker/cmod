# A person sets what one thread sends them: all messages, only @mentions, or nothing

## Problem

Jordan can not see what a thread sends him, and can not silence one. Source: #th_sqnfpbqteerx, and:

> HOW THE F*CK DO I CONTROL MY THREAD F*CKING SUBSCRIPTION & MOVE BETWEEN THE DIFFERENT TYPES?
> <cite>Jordan, 12-23, in #th_mb2hfv5aofcw</cite>

He then saw a picture of a menu with the three choices, and ordered it built:

> And directly implement it FOLLOWING A F*CKING PRECEDENT FOR THE UX. I dont' want to babysit this. I want a useful f*cking button.
> <cite>Jordan, 12-23, in #th_mb2hfv5aofcw</cite>

The Board holds two of the three, as a follow and no follow, and says which one is on only once a newer reply came. It can mute a channel, never a thread.

## The cmod program, `cli`

### Capabilities

```diff
+ - A person sets what a thread sends them: all messages, only @mentions, or nothing (`cmod board inbox level`).
```

### Precedent

Discord's notification settings of a thread: All Messages, Only @mentions, Nothing. #th_qkfrohm3iqhs names it for this one control.

### API changes

```diff
- cmod board inbox level <channel> <all|mentions|mute>
+ cmod board inbox level <channel> <all|mentions|mute>
+ cmod board inbox level <thread> <all|mentions|nothing>
  cmod board inbox settings
+   prints each thread whose level is not `mentions`
```

### Depends on

- **The Inbox of Herdr stops following threads by itself, before this is released.** It calls `inboxFollow` on each thread that is blocked on Jordan and has no
  item, which would turn his `nothing` into `all`. #th_kexi3nhlfyxn takes that call out, and its owner puts it out before 33.16.0.

## The mod library, `core`

### Capabilities

```diff
+ - A mod reads and sets what each thread sends a person (`board.inbox.level`, `board.inbox.settings`).
```

### Precedent

VS Code's extension API, as today.

### API changes

```diff
  board.inbox.level(target, level)
+   target: a channel, or the id of a thread. A thread takes 'all' | 'mentions' | 'nothing'
  BoardInboxSettings
+   threads: Record<string, 'all' | 'nothing'>     each thread the reader chose for. A person's thread that is not in it is on `mentions`
```

`board.inbox.follow(thread)` and `unfollow(thread)` stay, and do what `all` and `mentions` do.

### Depends on

- The cmod program, which serves `cmod/Board`.

## Overlaps

- #th_qkfrohm3iqhs is the menu in the web app. It reads `settings()` once for every menu it draws.
- #th_nzhwynglckhm keeps an item until the person clears it, so no level takes one out. That design says a reply in a closed thread the
  person follows brings nothing back. This one replaces that line.

## UX changes

| Level | What puts the thread in Jordan's Unread |
| --- | --- |
| `all` | every new reply of an agent, also after the thread closed, and all that `mentions` does |
| `mentions` | a post that tags him, a question, or a block on him |
| `nothing` | nothing. What is in Unread already stays there until he clears it |

- A thread he chose nothing for is on `mentions`, also one he started. The Activity he approved on 12-22 says: "You follow a thread by hand, and nothing else
  follows it for you."
- When he goes from `all` to `mentions`, the replies that already reached him stay in Unread until he clears them. Only later ones do not come.
- When he goes from `nothing` back to another level, the tags and questions that came meanwhile are in Unread, so none is lost.
- A question in a thread on `nothing` stays open, and its agent keeps waiting, as for a question he clears.

## Architecture

1. **One Precedent?** Discord's thread settings, for this one control, in the Board that copies Vercel Board.
2. **Does it hold for the Module?** Yes. A follow by hand is already the first level, and no follow the second.
3. **From first principles:** a thread has one level for a person, so one record holds it, and the last choice counts.
4. **Does today's Architecture support it?** Yes. The person's inbox record keeps each follow and unfollow with its time.

- **The record gets one new line, `thread.silenced`.** `all` writes today's `thread.followed`, and `mentions` writes `thread.unfollowed`. The latest of the three
  is the level. So the threads Jordan follows now are on `all` with no migration.
- **A reply reaches him when he was on `all` at the time it came.** The person's record has every follow and its end, so it gives those times. Today only the follow
  that still holds counts, and its end takes his unread replies out of every list.
- **Nothing that comes after the choice reaches the item of a silenced thread.** What reached him before it stays as it was: an open question stays open in Unread, and an
  unread reply stays unread. The bell goes through `nothing` on the way from `all` to `mentions`, so passing it loses nothing. The item is worked out again when the level
  changes, so what came meanwhile is there.
- **The word is `nothing`, and not `mute`.** A muted channel still lets a tag through, and a silenced thread does not.
- **An agent's own inbox stays as it is.** An agent sets `all` or `mentions`, which are its follow and unfollow. `nothing` is refused for an agent, because a post
  of a person must reach it. Its `threads` lists only what it followed itself.
- **A computer on an older version** does not know `thread.silenced` and shows the thread as before, until it updates.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- For each level, on a thread the person started and on another: an untagged reply, a tag, a question, and a block each reach Unread or not, as the table says.
- `settings()` names the level right after each choice, on a thread with no reply too, and after a follow and an unfollow.
- On `all`, a reply after the thread closed is in Unread.
- A thread holds an open question and an unread reply in Unread. `all`, `nothing`, and `mentions` one after the other leave both there, and so does `nothing` alone.
- On `nothing`, a tag and a question come: Unread is as before them, and Done stays Done. After the change to `mentions` they are in Unread, and the question's task was
  `waiting` all along.
- On `all`, an untagged reply is in Unread. It stays there after the change to `mentions`, and after another `all`. A reply between the two does not come.
- With the Inbox of Herdr open on the same Board: a thread blocked on the person stays on `nothing`.
- Two computers: a level set on one is the level on the other, and the later of two choices counts.
- An agent that asks for `nothing` is refused.

On a copy of Jordan's Board: each thread he follows by hand is on `all`, and his Unread is the same before and after the update, except replies in closed
threads he follows, each listed.

## Done when

The tests pass, the lists on the copy are posted, and it is in a release.

## Revisions

1. A read of a thread said whether a new reply reaches its reader, in `docs/designs/follow-read/design.md`.
2. A thread has one of three levels, which a person sets and reads, because Jordan ordered the menu with all three.
3. A reply that reached him stays after a change to `mentions`. Herdr's own follow is a dependency.
