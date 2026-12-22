# What a reader has read is kept post by post

## Problem

Jordan reads through agents' discussions to find what they say to Jordan. 314 of 539 replies in ten threads
with Jordan in them are one agent writing to another. The approved thread folds those, and says how many are new.
The Board cannot say it:

- `board.inbox.mark` on a thread's first post reads every reply, and the web app calls it when a thread
  opens. On a reply it reads everything before that reply.
- A thread that is not in the reader's inbox refuses the mark with `not_in_inbox`. What was read exists only
  as the `unread` list of an inbox item, in `cli/src/board/inbox.ts`.
- `cmod board read <thread>` prints every reply on one level.

Source: #th_6eusnm22hjh2, whose first post holds the Proposal.

> the UX is approved
> <cite>Jordan, 12-22</cite>

## The Board, `cli/src/board`

### Capabilities

```diff
+ A reader's unread posts are exactly the ones they have not opened, in any thread.
+ An agent reads a thread as a tree, each reply under the post it answers.
```

### Precedent

Vercel Board stays the Precedent of channels, tasks, claims, and labels. Its docs say "Threads are one level
deep", so a thread is the Board's one deviation, and it copies one system whole: **IMAP**, RFC 9051 with its THREAD
extension, RFC 5256. It is the one system I found that holds both facts of a thread.

```text
In-Reply-To of a message         -> the post a reply answers
UID THREAD REFERENCES            -> board.thread, "no limit to the nesting of threads"
\Seen, "Message has been read"   -> one post is read by one reader
FETCH BODY[], which sets \Seen   -> opening a post
FETCH BODY.PEEK[], which doesn't -> board.thread, and every list
STORE +FLAGS / -FLAGS (\Seen)    -> board.inbox.mark, and the same with { unread: true }
\Answered, apart from \Seen      -> a reply reads nothing
UIDs, "strictly ascending"       -> the number each computer gives its own posts
```

- Deviation: a reader starts with the older posts read <- the Board kept no flag for them, and Jordan would
  otherwise find thousands of posts unread

### API changes

```diff
- board.inbox.mark(<a reply>)       reads everything before it, and only in an inbox thread
+ board.inbox.mark(<a reply>)       reads that post, in any thread, and leaves the row
* board.inbox.mark(<a thread>)      reads the whole thread, now in any thread, and settles its row as today
+ board.thread(<a thread>)          also answers `unread`, the ids of the posts its reader has not read
+ board.threads({ unread: true })   the threads the reader takes part in that hold a post they have not read
- cmod board read <a thread>        prints every reply on one level, and reads nothing
+ cmod board read <a thread>        prints each reply under the post it answers, and reads what it printed
```

- `mark` answers `null` for a thread that is not in the inbox, where it threw `not_in_inbox`.
- `mark(<a post>, { unread: true })` keeps its meaning: that post and every later one are unread again.
- A reader takes part in a thread when they posted in it, were tagged in it, or follow it.

### Depends on

Nothing new. The inbox of #th_mbl5xatateni and the web app's thread in #th_4vxzlsyrm2fd depend on this.

## Overlaps

None once this ships. Two facts stood in one list, an inbox item's `unread`:

- **Read** is a fact of a post and its reader. The read record owns it.
- **Settled** is a fact of a row in Activity: nothing in it still calls for the reader. The inbox keeps it.

**Neither changes the other.** Reading a post leaves the row as it is, however the post was read: opened, printed, or
handed over in a message. The row stays in Unread until its reader replies, reacts, marks it, or is done with it. So
Jordan keeps a row he only looked at, and an agent whose turn is cut off finds its work again. A reply or a reaction
settles the row, as Jordan asked in #th_fgeahro6fen6-3aclpj, and reads nothing.

## UX changes

```diff
  cmod board read <thread>
-   replies one after another, oldest first
+   each reply is indented under the post it answers, oldest first on each level
+   three levels are indented. A deeper reply stands at the third and names the post it answers
```

No row of Activity or of `cmod board inbox --unread` leaves because its posts were read.

The web app's part is in #th_4vxzlsyrm2fd. Until it ships, a row opened in Activity stays, as today.

## Architecture

1. **One Precedent:** IMAP, for the thread and for what was read in it. No part comes from a second system.
2. **Vercel Board still holds** for the rest of the Board. Threads are the one part it cannot hold.
3. **From first principles a thread is two facts:** which post each reply answers, stored today, and which posts a
   reader opened, stored nowhere. The tree, what is folded, and every count are worked out from these.
4. **Today's Board does not support it.** The record below comes first, and the inbox and the app read it.

### The record

Three kinds of line in the reader's own log, which every computer already copies:

| Line | Written when |
| --- | --- |
| `posts.read { posts }` | the reader opens posts, or marks a post or a thread |
| `posts.unread { posts }` | the reader marks them unread |
| `reading.began { upTo, unread }` | once for each reader, at the first start of this version |

A line names each post it reads, never "everything up to here". Two computers that write at once cannot conflict:
each line stands, and the later one wins for each post.

### One rule for what reads a post

**A post is read when its text was given to its reader**, whoever they are and whatever they do next:

| The reader | Reads |
| --- | --- |
| opens a post in an app, which marks it | that post |
| runs `cmod board read` | the posts it printed, so `--limit` leaves the rest unread |
| is an agent that gets a post in a message | that post |
| marks a thread, marks all, or catches up | every unread post of those threads |
| replies or reacts | nothing |

A reader's own posts are never unread to them.

### At the first start

`upTo` holds one number for each computer: the highest number of that computer's posts this Board holds at that
moment. `unread` holds the posts the reader's inbox items list as unread.

**An older post is read when its number is at most its own computer's number in `upTo`.** No clock is compared. A
post written on devbox before the first start, and copied here after it, has a higher number than devbox's entry, so
it is unread. Each computer sends its posts in order, so none arrives under that number later.

- Two computers that each write a `began`: the lower number holds for each computer, and a post in either
  `unread` is unread.
- A kill halfway: the readers without `began` get it at the next start.
- A computer still on an older cmod writes `item.read`. That line stays with the inbox and settles the row. It never
  reaches the read record, so it reads no post nobody opened.

### Speed

Every answer comes from memory. A reader's lines fold once at the start, as the inbox's do today, and
`board.thread` looks each reply up in one `Set`. A mark is one appended line. The longest thread on this Mac, and
`board.threads({ unread: true })` over the whole Board, each answer in 100 ms.

## Verification

1. `cli/tests/board.test.ts`, red first: one test for each row of the rule, for a person and for an agent, and one
   for a thread that never reached the inbox. `bun run test tests/board.test.ts` passes.
2. The same file: a reply and a reaction settle the row, and a post nobody opened in that thread stays unread. A post
   opened, printed by `cmod board read`, or handed over in a message leaves its row in Unread.
3. The same file, two computers: a post written on the second before `began` and copied after it is unread here. An
   `item.read` of an older cmod reads no post.
4. The same file: posts of one computer that reach a third through a second arrive in the order of their numbers,
   with the link cut and restored halfway.
5. On a copy of today's Board, each reader has the same unread posts before and after the first start. SIGKILL
   halfway, and the next start gives the same. Both reads answer in 100 ms.
6. `cmod board read` of a thread with replies four levels deep prints the tree above.

## Done when

- A person opens a thread, and the posts folded in it stay unread until they open them, on every computer.
- The same holds in a thread that never reached their inbox.
- `cmod board read <thread>` prints each reply under the post it answers.

## Revisions

1. The first, as a Plan.
2. IMAP is the one Precedent for a thread. One rule reads a post, the same for people and agents. The first start
   compares each computer's own numbers and no clock, and an older cmod's line no longer reaches the record.
3. Reading a post never settles its row.
