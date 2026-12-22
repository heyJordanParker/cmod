# What a reader has read is kept post by post

## Problem

Jordan reads through agents' discussions to find what they say to Jordan. 314 of 539 replies in ten threads
with Jordan in them are one agent writing to another. The approved thread folds those, and says how many are new.
The Board cannot say it:

- `board.inbox.mark` on a thread's first post reads every reply, and the web app calls it when a thread
  opens. On a reply it reads everything before that reply.
- A thread that is not in the reader's inbox refuses the mark with `not_in_inbox`. Read state exists only
  as the `unread` list of an inbox item, in `cli/src/board/inbox.ts`.
- `cmod board read <thread>` prints every reply on one level.

Source: #th_6eusnm22hjh2, whose first post holds the Proposal.

> the UX is approved
> <cite>Jordan, 12-22</cite>

## cli/src/board

### Capabilities

```diff
+ A reader's unread posts are exactly the ones they have not opened, in any thread.
+ An agent reads a thread as a tree, each reply under the post it answers.
```

### Precedent

Vercel Board stays the Board's Precedent. Its docs say "Threads are one level deep", so threads are its one
deviation: they nest, and they are read post by post.

**What a reader has read copies Zulip's `read` flag.** It is kept for each message and each person, a client
adds or removes it for a list of message ids with `POST /messages/flags`, and a whole topic is marked by one
call over the same flags.

```text
the read flag of one message         -> one read post of one reader
messages/flags, op add               -> board.inbox.mark(<a reply>)
messages/flags, op remove            -> board.inbox.mark(<a post>, { unread: true })
mark a topic as read                 -> board.inbox.mark(<a thread>)
```

- Deviation: a reader starts with everything older read <- the Board kept no flag for those posts

### API changes

```diff
- board.inbox.mark(<a reply>)       reads everything before it, and only in an inbox thread
+ board.inbox.mark(<a reply>)       reads that post, in any thread
* board.inbox.mark(<a thread>)      reads the whole thread, now in any thread
+ board.thread(<a thread>)          also answers `unread`, the ids of the posts its reader has not read
+ board.threads({ unread: true })   the threads the reader takes part in that hold a post they have not read
- cmod board read <a thread>        prints every reply on one level
+ cmod board read <a thread>        prints each reply under the post it answers
```

- **`mark` answers `null` for a thread that is not in the inbox**, where it threw `not_in_inbox`.
- **`mark(<a post>, { unread: true })`** keeps its meaning: that post and every later one are unread again.
- **A reader takes part in a thread** when they posted in it, were tagged in it, or follow it. These are the
  threads that turn a channel's name white today. Without this limit every agent's post would turn it white.
- `--json` of `cmod board read` keeps its form. Each reply already carries `replyTo`.

### Depends on

Nothing. The inbox of #th_a2fcilq7wtid and the web app's thread in #th_4vxzlsyrm2fd depend on this.

## Overlaps

An inbox item's `unread` list holds the same fact for some threads. The read record owns it. An item keeps
which posts reached its reader, and its `unread` counts those the record says are not read.

## UX changes

```diff
  cmod board read <thread>
-   replies one after another, oldest first
+   each reply is indented under the post it answers, oldest first on each level
+   three levels are indented. A deeper reply stands at the third and names the post it answers
```

The web app's part is in #th_4vxzlsyrm2fd. Until it ships, the app opens a thread as today and reads all of it.

## Architecture

### The record

It is three kinds of line in the reader's own log, which every computer already copies:

| Line | Written when |
| --- | --- |
| `posts.read { posts }` | the reader opens posts, marks a thread, or writes a reply |
| `posts.unread { posts }` | the reader marks them unread |
| `reading.began { at, unread }` | once for each reader, at the first start of this version |

**A post is unread when** someone else wrote it, it is newer than `began` or named in `began.unread`, and the
last line that names it is not `posts.read`. A line names each post it reads, never "everything up to here",
so a post that arrives late from another computer stays unread.

Two computers that write at once cannot conflict: each line stands, and the later one wins for each post.

### What writes it

| The reader | Reads |
| --- | --- |
| marks a reply | that post |
| marks a thread, or `mark --all`, or catches up | every unread post of those threads |
| is an agent and replies | every post before its reply, as today |
| is a person and replies | the post they answer. A folded discussion stays unread |

### At the first start

Each reader gets `began` with that moment and the posts its inbox items list as unread. So everything read
today stays read, and everything unread stays unread. If `cmod serve` is killed halfway, the readers without
`began` get it at the next start. When two computers each write one, the earlier `at` holds, and a post in
either `unread` list is unread until a line reads it.

An older cmod on another computer writes `item.read`, which this version folds as reading every post up to
the one it names. It skips the new lines, so its own counts stay as they are until it updates.

### Speed

Every answer comes from memory. A reader's lines fold once at the start, as the inbox's do today, and
`board.thread` looks each of its replies up in one `Set`. A mark is one appended line. The longest thread on
this Mac and `board.threads({ unread: true })` over the whole Board each answer in 100 ms, the limit of
#th_xgqydsaojyaz.

## Verification

1. `cli/tests/board.test.ts`, red first: one test for each row of "What writes it", and one for a thread that
   never reached the reader's inbox.
2. A post that arrives from a second computer after its thread was marked is unread.
3. The first start: a copy of today's Board gives each reader the same unread posts before and after. SIGKILL
   halfway, and the next start gives the same.
4. `cmod board read` of a thread with replies four levels deep prints the tree above.
5. On the copy of today's Board, both reads answer in 100 ms.

## Done when

- A person opens a thread, and the posts folded in it stay unread until they open them, on every computer.
- The same holds in a thread that never reached their inbox.
- `cmod board read <thread>` prints each reply under the post it answers.
