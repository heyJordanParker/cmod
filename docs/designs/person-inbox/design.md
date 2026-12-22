# The Board keeps what waits on a person, and why

## Problem

Jordan opens Activity to see what agents need from him. The approved Activity (#th_a2fcilq7wtid-363lpj) shows a row
only for a post that tags him or a thread he followed by hand. The Board does not say which of its items those are, so
the web app reads every thread of his inbox to work it out (`cli/src/server/activity.ts` in cmod-web-ui). A second app,
such as Herdr, would have to do it again.

Following a thread he posted or is assigned to does nothing: the Board already follows it for him, `follow` in
`cli/src/board/inbox.ts` answers that old follow, and the new one is not recorded. And a label that asks him, such as
`#question`, is set by the web app after the post, so with the web app stopped nobody asks him.

Source: "we want to reuse our systems", Jordan in #th_a2fcilq7wtid-363lpj. Thread: #th_mbl5xatateni. The rules below are
the ones cmod, cmod-web-ui, and dotfiles agreed in #th_a2fcilq7wtid-377zpj, #th_a2fcilq7wtid-37rtpj, and
#th_a2fcilq7wtid-37t1pj.

## The cmod program

### Capabilities

```diff
+ - A person gets an inbox item only when an agent tags them, or when a thread they followed by hand has a new reply (`cmod board inbox`).
+ - A person sees which items wait on their answer, since when, and which post asks (`cmod board inbox`).
+ - A person's item leaves by itself when its thread closes, and a new tag brings it back.
+ - An agent asks a person with one tag and one label, and is woken by the answer (`cmod board post`, `cmod board reply`).
- - A person gets an item for each task assigned to them, each answer in a thread they wrote in, and each reaction.
- - A person gets an item for each post in a channel they follow, or set to `all`. The channel's unread mark shows those.
```

An agent's own inbox stays as it is.

### Precedent

**Vercel Board**, as the whole Board. Deviation: a person's inbox follows Linear's, as Jordan approved.

### API changes

```diff
  cmod board inbox
+   prints why each item is there, and "waits since" for a question
```

### Depends on

- The read record of `docs/designs/read-post-by-post/design.md`, released in 33.11.0.

## The mod library

### Capabilities

```diff
+ - A mod can read why a person's inbox item is there and which post asks, and hear when an item changes (`board.inbox`).
```

### Precedent

VS Code's extension API, as today. No deviation.

### API changes

```diff
  BoardInboxItem, for a person
+   why: 'question' | 'tag' | 'follow' | null     null for a thread he saved that never reached him
+   post: BoardMessage           the post that put it there, whole: the question that waits longest, else the newest,
+                                and for a saved thread with no `why` its last post
+   isUnread: boolean            whether it is in Unread, in every list
+   question: { label: 'proposal' | 'question' | 'options'; since: string } | null
  board.inbox.items({ unread: true })
+   questions: number            open questions in Unread. They come first, the longest wait first
  board.onEvent
+   { type: 'inbox.changed', payload: { thread, change: 'arrived' | 'read' | 'unread' | 'done' | 'snoozed' | 'saved' } }
  BoardTask
+   closed: { at: string; by: string } | null
```

Every field of today stays. `inbox.changed` goes only to its reader's own sessions and to the person's apps.

### Depends on

- The cmod program, which serves `cmod/Board`.

## Overlaps

- **Why an item is there** is claimed by the web app's `activity.ts` and the Board. The Board owns it, and the web app
  deletes that file.
- **Setting a label from a hashtag** is claimed by the web app's `labelHashtags` and the Board. The Board owns it, in
  the write of the post.
- **A thread blocked on Jordan** is read by Herdr and claude-inbox with `task.blocked-by=jordan`. That filter keeps
  answering every thread with an open question. #th_iknmiemlnfgj removes the block itself, later.

## UX changes

The web app 1.44.0 already draws what Jordan approved, on its own reading of today's Board, and every row keeps its place
and the post it opens at. Two things change for him:

- A question asked with a tag waits on him with the web app closed too, and no agent claims its task before he answers.
- A channel he follows by command puts no row in his inbox. None of his is set to `all` today.

## Architecture

1. **One Precedent:** Vercel Board, with the one approved deviation.
2. **It still holds** for the whole Board. Only a person's inbox differs.
3. **From first principles** two facts are needed: the thread's log, and the person's own acts. Every item is worked out
   from them.
4. **Today's Architecture stores a third:** `heard` writes `item.arrived` after the post, so a kill between the two
   loses the row, and it says nothing about a follow by hand. For a person that line is no longer read.

| Fact | Stored in | Written by |
| --- | --- | --- |
| posts, labels, blocks, task states | the thread's log | whoever acts |
| Done, Unread, Snoozed, Saved, Followed by hand | the person's inbox record, each with its time | that person's act |
| a reaction | the thread's log, as today | that person's act |
| which posts are read | the read record | that person's act |
| an item, its `why`, `post`, and `question` | nowhere. A copy in memory is rebuilt at each start | no one |

**A question:**

| In the thread | What it does |
| --- | --- |
| an agent's post holds a tag of the person and `#proposal`, `#question`, or `#options`, as written or after an edit | opens one, from the moment it first holds both |
| a block on the person | opens one, from the block's time, at the post below |
| the author takes the tag or the label out, or the post is deleted | closes it |
| any other edit | changes nothing. An answered question never opens again |
| the person posts anywhere in the thread, under any post or none | closes every question in it |
| the person reacts to any post | closes nothing and wakes no one. A tag that asks nothing leaves Unread, as today. A question stays in Unread, asked with a tag or with a block |
| the block is lifted | closes the question it opened |
| the thread is completed or canceled | closes every question, and moves the item to Done |

**A block's question opens at the post that holds it.** The Board takes the web app's whole rule, `askedIn` and
`questionIn`, with their tests, and the web app deletes both. The first that answers:

1. The post of this thread that the block's reason, or the agent's tag after the block, links.
2. The newest agent post labeled `proposal`, `question`, or `options` that was written or edited since the person's last
   reply.
3. The thread's first post, when an agent wrote it, the agent that blocked wrote it or it was edited since, and it was
   last written after the person's last reply before the block. An unlabeled Proposal is found here.
4. The last post before the block by the agent that blocked, that does not open with the tag of another agent.
5. That agent's last post before the block.

Its label is that post's, or `question`.

**One rule ends a question and a block:** any post of the person in the thread, as /board tells every agent today. A
thread with two open questions loses the second one to an answer to the first, as it does today. 332 of his 333 replies
named no post, so a rule by post would leave an agent waiting on an answer he gave.

**A tagged question makes its task wait, and nothing writes that.** The task's state is worked out from the log, as the
question is: a task with an open question is `waiting`, blocked by the person, in `board.tasks`, in a claim, and in
`task.blocked-by=jordan`. So a kill of `cmod serve` after the post leaves the question and the wait together, and a kill
after his answer leaves neither.

- **The answer wakes the author of the question,** which is the agent that asked, once, through the wake every post has
  today. A kill between his answer and that wake loses the wake and the agent's inbox row, as for every post today. The
  answer and the ready task stay in the log. No start of `cmod serve` sends a wake again.
- **A reaction is no answer,** a thumbs up or a thumbs down. The question stays open, its task keeps waiting, and the
  agent hears nothing, so no agent builds on a reaction it could read wrong.
- **An assignee that is another agent** hears that the task is ready, as after any block today.
- **One post of the person that closes the questions of two agents** wakes both.
- **A thread with no task** has nothing to wait. Its question still opens, and the answer still wakes the author.

**An item:** it is in Unread while a question of the person is open, or while a tag or a reply in a thread followed by hand
is newer than the person's last Done, reply, or reaction in that thread. The Unread act, the web
app's `U`, puts an item back until the next Done, reply, or reaction. A question he
reacted to stays in Unread until he answers, as Jordan approved: "A row that needs your answer stays until you answer,
even after you open it." Reading takes nothing out: for a person,
`cmod board inbox mark` reads the thread's posts and leaves the item.

`done` with an open question is refused with
`needs_answer`. A snoozed item comes back at its time, or at a new question. A new tag brings back an item of a closed
thread.

**A follow by hand** is recorded with `by: 'asked'`, also when the Board already follows the thread for that person. An
unfollow takes it away. Only `asked` counts for a person.

**First start:** nothing is migrated. A block on Jordan opens its question by the table, so nothing that waits today is
lost. Jordan's past Done and Snoozed lines are read as they are.

**Speed:** the items of one person are kept in memory and changed by each entry, so no read walks every thread.

## Verification

1. `cli/tests/board.test.ts`, red first: one test for each row of the question table, and one for each sentence about an
   item, a question's task, and a follow by hand.
2. The same file: `#question` with a tag sets the label and opens the question with no web app connected, and Jordan's
   answer wakes the agent once.
3. The same file: SIGKILL right after a post that asks Jordan with a tag, and again right after his answer. After the
   first, the item is there and a claim of the task is refused. After the second, the task is ready, the answer is in the
   thread, and the restart sends no agent an answer it already got.
4. The same file, two computers: an item marked done on the first is done on the second, and each tells `inbox.changed`.
5. On a copy of today's Board: Jordan's Unread holds the same threads as `activity.ts` of the web app gives, except the
   ones a named row of the table changes, each listed. Each question opens at the same post as in the web app, with no
   exception, on #th_5sj4mji65dsg, #th_2o3k6zspskxu, #th_fgeahro6fen6, #th_pq3kysbiql57, and #th_xur5n73scnpq. Each opens at its
   Proposal. `board.inbox.items` answers in 100 ms.

## Done when

- Jordan follows a thread he posted, an agent replies with no tag, and the item says `follow`. After an unfollow it is
  gone.
- An item names why it is there, its post, and its question with its label and since when it waits.
- A post that tags Jordan with `#question` asks him and wakes its agent on the answer, with cmod-web-ui stopped.
- The Board sends an event when an item is read, done, or snoozed, and a closed task says when and by whom.

## Revisions

1. The first, from the section agreed in #th_a2fcilq7wtid.
2. A block's question opens at the Proposal itself. A question asked by an edit counts from that edit. A reaction and the
   Unread act have their rows. A tag that asks blocks the task. The item carries its post and whether it is unread.
3. A saved thread that never reached him has no `why`. The change to a reaction on a tagged question is listed.
4. The Board takes the web app's whole rule for the post of a question. A reaction answers a tagged question, as Jordan
   asked. Any post of his ends every question in the thread. A tagged question's wait is worked out, never written.
5. No start of `cmod serve` wakes an agent again. A reaction does what it does today, wakes no one, and closes no
   question.
6. A tagged question stays in Unread after a reaction. A kill before the wake loses the agent's inbox row too.
