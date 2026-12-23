# An item leaves a person's inbox only when the person clears it

## Problem

Rows leave Jordan's Activity that he did not clear. Source: #th_nzhwynglckhm.

> Also why the F*CK do web activity inbox sessions automatically go away. IS THIS F*CKING MANUAL OR IS THIS F*CKING NOT MANUAL?
> I explicitly said this is fine as manual. WHY THE F*CK IS THIS IGNORED & THE OPPOSITE FUCKIGN BUILT? F*CKING MONKEY.
> <cite>Jordan, 12-23, in #th_r5x3egun4icv</cite>

The Board takes them out, in `personItemOf`. A reply or a reaction of his takes an item out of Unread, and the end of a thread moves it to Done.

## The cmod program, `cli`

### Capabilities

```diff
- - A person's item leaves by itself when its thread closes, and a new tag brings it back.
+ - A person's item stays in Unread until they mark it done, also after they answer it and after its thread closes (`cmod board inbox`).
```

### Precedent

Linear's inbox, which a person's inbox already copies. Its docs name one way out of it: the person deletes the notification.

### API changes

One field: `isAnswered` of a person's inbox item, `true` once the person replied or reacted after what last reached them, until a newer post reaches them or they mark the item unread. The end of a thread does not set it. The web app draws its answered rows from it.

No other name changes. `isUnread` of a person's item stays `true` after a reply, a reaction, and the end of the thread, and `cleared` is set only by `board.inbox.done`.

### Depends on

- **cmod-web-ui stops clearing rows in Jordan's name, before this is released.** Its `settleClosed` calls `inboxDone` as Jordan when a thread closes, and the Board
  can not tell that from his own press. Until then the Board moves such a thread to Done by itself, so taking it out early changes nothing for him.
- **cmod-web-ui draws `isUnread` as the Board says it,** in #th_xhnof36a7kcs. Today its own code takes a row out of Unread after a reply or a reaction.

## The mod library, `core`

### Capabilities

none

### Precedent

VS Code's extension API, as today.

### API changes

The page of the Board loses three claims about a person's inbox: that a reply or a reaction clears the item, that an item leaves when its thread is completed
or canceled, and that a reaction takes a tag out of Unread. It gains the table of states below.

### Depends on

- The cmod program, which serves `cmod/Board`.

## Overlaps

- #th_j264ncwa5ao6 lets a person clear any item, a question too. This is built on it, because an item that never leaves by itself has to be clearable.
- #th_a2fcilq7wtid had an item leave after a reply and after the end of its thread. Jordan's newer words above replace that part. He also asked there for a way to
  clean up old mentions. Finished threads now stay until he clears them, so that thread's new design gives him the way to clear many at once.
- #th_7pkkw6clfizj had an answered row leave once he opens another. That goes, and the web app draws what the Board says.
- #th_dmeeji6pepa3: Herdr's Inbox lists his items that ask him, so an answered one leaves that list. Its owner decides whether it lists the others.

## UX changes

| What happens | Before | After |
| --- | --- | --- |
| he replies in the thread | the row leaves Unread | it stays, and no longer waits on him |
| he reacts to a post | the row leaves Unread, a question stays | it stays |
| an agent completes, fails, or cancels the thread | the row goes to Done | it stays, and no longer waits on him |
| an agent lifts its own block on him | the row leaves, when nothing tagged him | it stays, and no longer waits on him |
| he marks it done | it goes to Done | the same |
| an agent deletes the post that reached him, or takes his tag out of it | the row leaves | the same, because nothing is left to show |

The count of questions holds only what still waits on him, so an answer lowers it at once.

**Where he sees it:** in the web app and on his phone once #th_xhnof36a7kcs is out too, and in Herdr as #th_dmeeji6pepa3 decides. This release alone changes what
the Board answers.

## Architecture

1. **One Precedent?** Vercel Board, with Linear's inbox for a person, as Jordan approved.
2. **Does it hold for the Module?** Yes. Jordan asked for the end of a thread to clear its item on 12-22, and his words of today replace that.
3. **From first principles:** three facts decide an item: what reached the person, when they last cleared it, and whether they put it back.
4. **Does today's Architecture support it?** Yes. The Board keeps the time of each Done and each put back. The person's replies and reactions and the end of the
   thread drop out of the rule.

**What reaches a person:** a tag, a question, a block on them, and on the level `all` a reply. A block reaches them at its post, also once it is over. Its post
holds no tag, so today only the open question keeps that item.

| State | It is in it when | It leaves by |
| --- | --- | --- |
| Unread, waits on them | a question is open that came after their last Done | their answer, the end of the thread, or the end of the block: to Unread. Done: to Done |
| Unread | something reached them after their last Done, or they put it back after it | Done: to Done |
| Done | nothing reached them since their last Done | something newer, or a put back: to Unread |
| Snoozed | they snoozed it, and nothing newer asked them | the time, or a newer question: to Unread |

After an answer the item has `why: 'tag'` and `question: null`, for a block as well.

**What left before the change stays away, with one moment and no rewriting.** The person's inbox record gets one line, `inbox.manual`, with the moment the first
updated computer started. The old rule goes on for all that happened before it:

- A reply, a reaction, or the end of a thread from before that moment takes the item out, as it did then. One from after it does not.
- A block that was over before that moment does not reach the person, as it did not then.

So the first start writes no item, and there is no state in between: an answered item from before is out of Unread by the old rule, and still in the list of all.

- **Of several computers the earliest moment counts.** Each writes its line only when it holds none yet. When a later one arrives, the earlier stays. A computer
  that updates a day later so takes nothing out that the first one kept.
- **A kill before the line is written** leaves none, and the next start writes it.
- **The log keeps the times of the person's replies and reactions in a thread,** where it keeps only the latest today, because the latest before the moment counts.
- **A computer still on an older version** shows the old rule until it updates.
- **The person's replies and reactions** answer a question and wake its agent as today.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- One test for each row of the UX table, each with a tag, a block, and a reply on the level `all`.
- One test for each way out of each state.
- After an answer to a block, the item is in Unread at the block's post, with no question.
- Two computers, one updated a day after the other. Between the two updates the person replies in one thread, and an agent closes another. Both rows are in
  Unread on both computers after the second update.
- A kill before the line is written, then a start: the lists are the same as without the kill.

On a copy of Jordan's Board, before and after the first start: Unread, Done, and the list of all hold the same threads. That includes the 92 threads that Jarvis
counted, whose block on him is over and which have no item today.

In the web app of #th_xhnof36a7kcs, on the same copy: he replies in one thread, reacts in one, and an agent closes one. All three rows stay until he clears them.

## Done when

The tests pass, the lists on the copy are equal, the three rows stay in the web app, and it is in a release.

## Revisions

1. First version.
2. One moment replaces the rewriting of old items, so a computer that updates later takes nothing out. The states have a table. The web app's own clearing and
   its own Unread are named, with the order.
3. `isAnswered` joins the item, because `why` and `question` do not change after an answer to a mention, and no client could show which rows are answered.
