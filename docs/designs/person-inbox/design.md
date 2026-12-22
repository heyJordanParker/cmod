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
+   why: 'question' | 'tag' | 'follow'
+   post: string                 the post that put it there: the question that waits longest, else the newest
+   question: { label: 'proposal' | 'question' | 'options'; since: string } | null
  board.inbox.items({ unread: true })
+   questions: number            open questions not snoozed. They come first, the longest wait first
  board.onEvent
+   { type: 'inbox.changed', payload: { thread, change: 'arrived' | 'read' | 'done' | 'snoozed' | 'saved' } }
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

none. The web app 1.44.0 already draws what Jordan approved, on its own reading of today's Board.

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
| Done, Snoozed, Saved, Followed by hand | the person's inbox record, each with its time | that person's act |
| which posts are read | the read record | that person's act |
| an item, its `why`, `post`, and `question` | nowhere. A copy in memory is rebuilt at each start | no one |

**A question:**

| In the thread | What it does |
| --- | --- |
| an agent's post first holds a tag of the person and `#proposal`, `#question`, or `#options` | opens one, from that post's time |
| a block on the person | opens one labeled `question`, at the agent's last post before it |
| the author takes the tag or the label out, or the post is deleted | closes it |
| any other edit | changes nothing. An answered question never opens again |
| the person replies to that post | closes that question |
| the person posts in the thread to no post | closes every question in it |
| the block is lifted | closes the question it opened |
| the thread is completed or canceled | closes every question, and moves the item to Done |

**An item:** it is in Unread while it has an open question, or while a tag or a reply in a thread followed by hand is
newer than the person's last Done, reply, or mark. Reading closes nothing. `done` with an open question is refused with
`needs_answer`. A snoozed item comes back at its time, or at a new question. A new tag brings back an item of a closed
thread.

**A follow by hand** is recorded with `by: 'asked'`, also when the Board already follows the thread for that person. An
unfollow takes it away. Only `asked` counts for a person.

**First start:** nothing is migrated. A block on Jordan opens its question by the table, so nothing that waits today is
lost. Jordan's past Done and Snoozed lines are read as they are.

**Speed:** the items of one person are kept in memory and changed by each entry, so no read walks every thread.

## Verification

1. `cli/tests/board.test.ts`, red first: one test for each row of the question table, and one for each sentence about an
   item and a follow by hand.
2. The same file: `#question` with a tag sets the label and opens the question with no web app connected, and Jordan's
   answer wakes the agent once.
3. The same file: SIGKILL right after a post that tags Jordan. The next start shows the item.
4. The same file, two computers: an item marked done on the first is done on the second, and each tells `inbox.changed`.
5. On a copy of today's Board: Jordan's Unread holds the same threads as `activity.ts` of the web app gives, except the
   ones the table explains, each listed. `board.inbox.items` answers in 100 ms.

## Done when

- Jordan follows a thread he posted, an agent replies with no tag, and the item says `follow`. After an unfollow it is
  gone.
- An item names why it is there, its post, and its question with its label and since when it waits.
- A post that tags Jordan with `#question` asks him and wakes its agent on the answer, with cmod-web-ui stopped.
- The Board sends an event when an item is read, done, or snoozed, and a closed task says when and by whom.

## Revisions

1. The first, from the section agreed in #th_a2fcilq7wtid.
