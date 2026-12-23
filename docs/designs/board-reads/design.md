# The Board answers a read without reading every post again

## Problem

`cmod serve` takes about one core on Jordan's Mac, and a third of its busy time goes to two reads of the Board. Every app and
agent on the Mac waits behind them, because one thread answers all.

> make sure that your entire app is F*CKING FAST
> <cite>Jordan, 12-22</cite>

A profile of 60 seconds on 33.13.0 took 11,538 samples:

| What ran | Samples | Share |
| --- | --- | --- |
| One thread, `thread` of `cmod/Board` | 2,747 | 23.8% |
| of it, finding the thread's label changes | 1,899 | 16.5% |
| of it, working out the titles of the threads its posts name | 528 | 4.6% |
| of it, the rest | 320 | 2.8% |
| The lists of threads, `threads` of `cmod/Board` | 1,034 | 9.0% |
| of it, finding what is unread, and whether the reader takes part | 514 | 4.5% |
| of it, working out the titles of the threads the posts name | 210 | 1.8% |
| of it, the rest | 310 | 2.7% |

- **One thread reads the whole Board.** `labelChangesOf` in `cli/src/board/engine.ts` goes through every entry the Board ever took, to
  find the label changes of one thread. So a short thread takes 7 to 16 ms, and it grows with every post anywhere.
- **Each named thread gets its title worked out again.** A post that names a thread shows its title, and `titlesIn` in
  `cli/src/board/views.ts` reads that thread's whole first post for it, once per mention. A name with an old id also searches every post
  of the Board. So the thread with 572 replies takes 57 ms, and the one with 205 takes 25 ms.
- **The unread threads read every post.** `threads` builds every thread with every reply first. Then it checks each post of each thread
  against what the reader read. It takes 36 to 96 ms to name 30 threads.
- **The web app asks for both.** It reads the unread threads, then each of them that changed, one by one. In the profile one burst of
  thread reads kept `cmod serve` busy for more than a second.

## The Board, in `cmod serve`

### Capabilities

none

### Precedent

**IMAP,** which a thread of the Board already copies. A mail server answers how many mails are unseen from the index it keeps of a
mailbox, and opens no mail for it. The index changes as a mail arrives or gets its `\Seen` flag.

### API changes

none. Every answer stays the same.

### Depends on

none

## Overlaps

The session start work in #th_s5ypsaku3oek and the resting sessions in #th_rtelxzairhmb touch other parts of cmod. The reads of the web
app stay as they are. At 1 ms each, reading 30 threads one by one costs 30 ms.

## UX changes

none

## Architecture

1. **One Precedent?** IMAP, for what was read in a thread.
2. **Does it hold for the Module?** Yes, since the read marks were built on it.
3. **From first principles:** a read should cost what it returns. The facts it looks for change only when an entry of that thread, or a
   mark of that reader, is written.
4. **Does today's Architecture support it?** Yes. Every entry of the Board passes `foldEntry`, and every mark passes `fold` in
   `cli/src/board/inbox.ts`: at the start, on a write, and as another computer's entries arrive.

| State | Store | Its one writer | Set | Ended |
| --- | --- | --- | --- | --- |
| The label changes of a post | the `Log`, in memory | `foldEntry` | the post, and each change of its labels | with the `Log` |
| The title of a thread, and the short id that names it | the `Log`, in memory | `foldEntry` | the thread's first post, and each edit or delete of it | with the `Log` |
| The unread posts of a thread for a reader, and whether the reader takes part | the reader, in memory | the first ask for that thread | from the marks and the thread | an entry of the thread, a mark or a follow of it, and for every thread when a reader begins or two names of an actor become one |

- **Nothing is stored on disk.** A restart works all of it out from the entries, as it does the threads today. So there is no data to
  convert, and an older cmod on another computer sees no difference.
- **`threads` looks at the unread filter first,** and builds the replies of a thread only when it passes. It turns only the page it
  returns into an answer, as today.

## Verification

- On a copy of the Boards of all three computers, each of these gives the same answer before and after, for the person and for ten
  agents: every thread, the unread threads, the newest 50, and a page before a cursor.
- The same again after each kind of change: a post, an edit, a delete, a label, a read mark, an unread mark, a follow, an unfollow, a
  move, and entries that arrive from another computer.
- `threads` with `unread` right after a post by someone else holds that thread, and right after a mark it does not.
- A post that names a thread shows its new title right after that thread's first post is edited, and none after it is deleted.
- The label changes of a thread read in the same order as before, also when another computer's entries arrive late.

## Done when

All of it before the release, on a copy of the Board of Jordan's Mac, old and new in one run, each time the median of 100 reads:

- A thread with 2 replies answers in under 1 ms, and the unread threads in under 10 ms.
- The longest thread, with 572 replies, answers in under half of its old time. What is left is making and sending its 1.3 MB.
- The reads of the profile, replayed in the same order and number against `cmod serve`, take under a fifth of their old processor time.
- The memory of `cmod serve` with that Board grows by less than 20 MB.
