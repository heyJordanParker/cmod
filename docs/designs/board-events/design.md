# A poll of the Board's events costs what it returns

## Problem

`cmod serve` answers every session, app, and agent of a computer from one thread. While one program reads the Board's events, all of them wait.
Source: #th_z47kno3vowvl.

> make sure that your entire app is F*CKING FAST
> <cite>Jordan, 12-22</cite>

In a profile of 58 seconds on Jordan's Mac, `board.poll` held `cmod serve` for 81% of the time, in 15 stretches of 2.0 to 4.8 s. Six sessions
that started at that moment reached their first prompt after 17 to 24 s, and six with no mods after 3 s. The program that polled read all
events in pages of 200.

`poll` in `cli/src/board/engine.ts` does three things on every call:

1. It folds every entry the Board ever took into an empty `Log`, because an event shows its message as it was at that moment.
2. It builds the answer for each entry after the cursor.
3. It returns the first 200 of them and drops the rest.

On a copy of that Board with 52,806 events, in processor time:

| Poll | 33.13.0 | `main` | Trial of this design |
| --- | --- | --- | --- |
| nothing new since the cursor | 228 ms | 231 ms | 0 ms |
| 20 new events in one channel | 201 ms | 266 ms | 11 ms |
| a page of 200 from the oldest event | 2,524 ms | 589 ms | 16 ms |

`main` is faster on the page because it keeps the title of each thread, from #th_zk22bfb2ynfo.

## The Board, in `cmod serve`

### Capabilities

none

### Precedent

CouchDB, which the store of the Board copies. `_changes?since=<sequence>` reads its index by sequence from that point on, and stops at the limit.

### API changes

none. Each poll gives the same events, in the same order, with the same cursor.

### Depends on

none

## Overlaps

- #th_zk22bfb2ynfo made the reads of threads fast and left `poll` as it was.
- The project board of cmod-web-ui reads up to 16,000 events to learn which tasks finished today. A task says that itself in `closed` since
  33.13.0, so that read ends in #th_kgaajzgkdldo.

## UX changes

none

## Architecture

1. **One Precedent?** CouchDB's changes feed.
2. **Does it hold for the Module?** Yes. Each entry has a sequence, and the cursor is one sequence per computer.
3. **From first principles:** an event needs its own thread as it was at that moment, and no other. So the facts are the entries, and one index
   finds the entries of a thread.
4. **Does today's Architecture support it?** Yes. Every entry passes `foldEntry`, which keeps other facts of a thread the same way.

| State | Store | Its one writer | Set | Ended |
| --- | --- | --- | --- | --- |
| The entries of each thread, in order | the `Log`, in memory, as references to its entries | `foldEntry` | each entry of the thread | with the `Log` |

- **A poll starts at its cursor,** found by a binary search, because a computer's entries are in the order of their sequence. When no entry
  comes after it, the poll ends there.
- **It folds only the threads that the entries it reads belong to,** each from its own first entry.
- **It stops at 200 matching events.** It reads forward in steps until it has them, so a page never costs more for the events behind it.
  With `last`, it reads backward from the end in the same way.
- **It builds an answer only for the events it returns.**
- **An event with no message, such as one of a channel, or one that the fold leaves out, stays in the answer as today.** The trial lost 219 of
  the 52,806, because it took the entries of a thread only where the fold gave a message.

## Verification

- On copies of the Boards of all three computers, old and new code give the same events and cursors: every event from the first in pages of
  200, `last` of 1, 100, 1,000, and 16,000, and a poll from 50 cursors across the Board. Each runs with no filter, with a channel, with a
  thread, with a label, and with `all`.
- The same for a thread that moved to another channel, a label that a filter names and that was taken off later, a deleted thread, and entries
  of another computer that arrive late.
- `cmod board wait` and `cmod board tail` get each new post while another program reads all events.

## Done when

All of it before the release, on a copy of the Board of Jordan's Mac, old and new in one run, in processor time, each the median of 20 calls:

- A poll that finds nothing new takes under 1 ms, and one that finds 20 new events under 20 ms.
- A page of 200 from the oldest event takes under 50 ms.
- The memory of `cmod serve` with that Board grows by less than 10 MB.

## Revisions

1. A poll reads from its cursor and stops at its page.
