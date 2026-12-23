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

On a copy of that Board with 52,997 events, old and new in the same minutes, in processor time:

| Poll | `main` | Trial of this design |
| --- | --- | --- |
| nothing new since the cursor | 279 ms | 0.0 ms |
| 20 new events | 261 ms | 12 ms |
| a page of 200 from the oldest event | 433 ms | 20 ms |
| the median page of the whole read | 445 ms | 21 ms |
| the longest page of the whole read | 809 ms | 158 ms |
| the whole read | 118 s | 6 s |

**The whole read also loses events today.** It gave 52,533 of the 52,997, and 70 of those twice. A page is sorted by time, and its cursor is a
sequence. An entry of another computer arrives late, so it has an early time and a high sequence. When a page ends near it, the cursor
skips what came between. So a program that reads the history in pages misses events today, and nothing says so.

## The Board, in `cmod serve`

### Capabilities

none

### Precedent

CouchDB, which the store of the Board copies. `_changes?since=<sequence>` reads its index by sequence from that point on, and stops at the limit.

### API changes

none in its shape. With `last`, a poll gives the same events in the same order as today. With `after`, it gives the same events in the order this
computer received them, page after page, so an event that arrived late comes in the page where it arrived. Inside one page the events stay in the
order of time, because `pollMerged` in `cli/src/board/route.ts` joins the pages of mods that way.

A reader that keeps the last state of each thread compares the time of each event, not its place. The flow numbers of the project manager are that
reader: in 4 of 2,470 threads the last event to arrive is an older `task.expired` of another computer.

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
3. **From first principles:** an event shows its message as it was at that moment. That takes the entries of its own thread up to there, and
   every rename and deletion of a channel, because those change posts and belong to no thread.
4. **Does today's Architecture support it?** Yes. The `Log` in memory holds every entry, and `foldEntry` folds any subset of them.

It keeps no new state. Each poll does this:

- **It ends when the cursor holds the newest sequence.** That is one comparison.
- **It takes the entries whose sequence is after the cursor,** by a look at each entry. The list is in the order of time and holds the entries
  of three computers, so a search by sequence would skip some. The look at 52,997 entries costs 0.2 ms.
- **With `after`, it orders them by sequence,** as CouchDB does. So a cursor stands for exactly what came before it. With `last`, it keeps the
  order of time, because the reader asks for the newest.
- **It starts with as many as the page holds,** and takes four times as many while a filter leaves the page short.
- **It folds, in the order of the `Log`, the entries of only the threads those belong to, and every entry of a channel.** It stops at the last
  one it needs.
- **It builds an answer only for events that pass the filter.** An event with no message stays in the answer, as today.

## Verification

- On copies of the Boards of all three computers, `last` of 1, 100, 1,000, and 16,000 gives the same answer in old and new code, with no filter,
  with a channel, with a label, and with `all`.
- On the same copies, the whole read in pages gives every event exactly once, and each one equals the event that old code gives for it.
- The same two on a copy where a channel with later replies and labels was renamed, and another was deleted.
- A poll from 50 cursors across the Board gives the first 200 events after each cursor that pass its filter, compared with a filter over the
  whole list of old code.
- A test with two computers: an entry that arrives late is given once to a reader whose page ends beside it. It fails on `main`.
- `cmod board wait` and `cmod board tail` get each new post while another program reads all events.

## Done when

All of it before the release, on a copy of the Board of Jordan's Mac, old and new in one run, in processor time, each the median of 20 calls:

- A poll that finds nothing new takes under 1 ms, and one that finds 20 new events under 20 ms.
- The median page of the whole read takes under 40 ms, and the longest under 250 ms.
- The whole read gives each event once, with none missing.
- The memory of `cmod serve` with that Board does not grow.

## Revisions

1. A poll reads from its cursor and stops at its page.
2. It keeps no index and searches none, folds the entries of channels, reads in the order of arrival, and measures every page.
3. It names who reads the events in order, and what that reader compares.
