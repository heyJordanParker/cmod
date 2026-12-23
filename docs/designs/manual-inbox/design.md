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

Linear's inbox, which a person's inbox already copies. A notification stays there until the person deletes it. A comment of theirs, or the end of the issue,
does not take it out.

### API changes

none in names. `isUnread` of a person's item stays `true` after a reply, a reaction, and the end of the thread, and `cleared` is set only by `board.inbox.done`.

### Depends on

none

## Overlaps

- #th_j264ncwa5ao6 lets a person clear any item, a question too. This is built on it, because an item that never leaves by itself has to be clearable.
- #th_a2fcilq7wtid had an item leave after a reply and after the end of its thread. Jordan's words above replace that part.
- #th_7pkkw6clfizj had an answered row leave once he opens another. That goes, and the web app draws what the Board says.
- #th_dmeeji6pepa3: Herdr's Inbox lists his items that ask him, so an answered one leaves that list. Its owner decides whether it lists the others.

## UX changes

What Jordan sees in every app that reads his inbox:

| What happens | Before | After |
| --- | --- | --- |
| he replies in the thread | the row leaves Unread | it stays, and no longer waits on him |
| he reacts to a post | the row leaves Unread, a question stays | it stays |
| an agent completes, fails, or cancels the thread | the row goes to Done | it stays, and no longer waits on him |
| he marks it done | it goes to Done | the same |
| an agent deletes the post that reached him, or takes his tag out of it | the row leaves | the same, because nothing is left to show |

The count of questions holds only what still waits on him, so an answer lowers it at once.

## Architecture

1. **One Precedent?** Vercel Board, with Linear's inbox for a person, as Jordan approved.
2. **Does it hold for the Module?** Yes. Items that leave by themselves were our own addition.
3. **From first principles:** two facts decide an item, what reached the person, and when they last cleared it.
4. **Does today's Architecture support it?** Yes. The Board keeps the time of each Done. The person's last reply or reaction and the end of the thread
   drop out of the rule.

**An item is in Unread when something reached the person after their last Done.** A tag, a reply in a thread they follow by hand, and a question each reach them.

- **A block on a person reaches them too, also once it is over.** Its post holds no tag, so today only the open question keeps its item. The thread's log keeps when
  the last block on a person began and at which post, as it keeps when a post first held a tag. An answered block then stays in Unread at its post.
- **After an answer the item has `why: 'tag'`,** for a block as well, and `question: null`. So an app sees that nothing waits on the person.
- **A new reply in a closed thread the person follows** brings nothing back, as today. What was in Unread at the end stays.
- **The person's own posts and reactions** still answer a question and wake its agent, as today.

**What left before stays where it is.** Without more, the first start would put every thread Jordan ever answered back in Unread. So the first start of the new
version writes the old rule's result once into his inbox record:

| His item at the first start | What is written |
| --- | --- |
| in Unread | nothing |
| in Done because its thread closed | `item.done`, at the time it closed |
| read after his reply or reaction | `item.read`, at the time of that act. It stays read in the list until something newer reaches him |

- **One line, `inbox.manual`, ends that step,** written in the same append as the others. A kill before it leaves nothing written, and the next start does it all.
- **Each computer does it for the entries it holds,** and the lines reach the others as every line of his inbox does. Two computers that write the same line change
  nothing, because the later time counts and both have the same one.
- **A computer still on an older version** reads `item.done` as today and knows no `inbox.manual`. It shows the old rule until it updates.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- One test for each row of the UX table, each with a tag, a block, and a reply in a followed thread.
- After an answer to a block, the item is in Unread at the block's post, with no question.
- The first start on a Board of the older version: Unread, Done, and the read items are the same before and after. A second start writes nothing. A kill
  before the append ends, then a start, gives the same.
- Two computers with the same Board, one updated first: both end with the same Unread.

On a copy of Jordan's Board: `cmod board inbox` of the person lists the same threads in Unread, in Done, and in all, before and after the first start.

## Done when

The tests pass, the lists on the copy are equal, and it is in a release.

## Revisions

1. First version.
