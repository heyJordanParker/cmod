# A person clears any item of their inbox, a question too

## Problem

Jordan had 11 rows in Unread on 12-23, each a question, and could remove none. The Board refuses Done while a question is open. Source: #th_j264ncwa5ao6.

> why the f*ck are some items locked from me removing them form. my fuckign inbox?
>
> am I THAT f*cking stupid that i need special f*cking control so I DON'T f*cking control what do I F*CKING SEE IN MY F*CKING ACTIVIYT? OR TO F*CKING OVERRULE AN AGENT THAT SOMETHING IS IMPORTANT TO *ME*?
> <cite>Jordan, 12-23, in #th_a4es4b7asxuu</cite>

The refusal is mine: `inbox.done` answers `needs_answer`, and an open question alone keeps an item in Unread.

A second gap of the same inbox goes with it, #th_sqnfpbqteerx. Jordan follows a thread, and no read of the Board says so until a newer reply comes. The web app
then still offers to follow, and he can not stop.

## The cmod program, `cli`

### Capabilities

```diff
+ - A person marks any item of their inbox done, a question too, and it stays away until something newer reaches them (`cmod board inbox done`).
```

### Precedent

Linear's inbox, which a person's inbox already copies. A person deletes any notification there, and the issue behind it stays as it was.

### API changes

`cmod board inbox done <id>` takes an item with an open question. The error `needs_answer` is gone.

### Depends on

none

## The mod library, `core`

### Capabilities

```diff
+ - A mod reads whether a person follows a thread by hand, from the follow until the unfollow (`board.thread`).
```

### Precedent

VS Code's extension API, as today. The field copies `subscribed` on a thread of Slack's `conversations.replies`, under the form of our own `isUnread`.

### API changes

```diff
  BoardThread
+   isFollowed: boolean     whether the reader follows this thread by hand. A follow the Board made, from a post or an assignment, is not one
  board.inbox.done(id)
-   refused with `needs_answer` while a question is open
+   takes any item. A question it takes stays open, its task keeps waiting, and its agent is not woken
```

### Depends on

- The cmod program, which serves `cmod/Board`.

## Overlaps

- #th_5atpo5sgs7wu takes the locks out of the web app, after this is released.
- #th_7pkkw6clfizj holds the rest of its Proposal, such as what a reaction does to a question. A reaction stays as it is here.
- #th_xhnof36a7kcs reads `isFollowed` for the button in the web app.

## UX changes

What Jordan sees in every app that reads his inbox:

- A question he marks done leaves Unread and the count of questions, and goes to Done with everything else he cleared.
- It comes back when something newer reaches him in that thread: a new question, a block on him, or any tag.
- His answer still ends the question, whether he cleared it or not.

## Architecture

1. **One Precedent?** Vercel Board, with Linear's inbox for a person, as Jordan approved.
2. **Does it hold for the Module?** Yes. The refusal was our own addition, and Linear has none.
3. **From first principles:** a question belongs to its thread, and an item belongs to the person. Clearing one changes nothing in the other.
4. **Does today's Architecture support it?** Yes. `personItemOf` works each item out from the thread's log and the person's own acts, and Done is such an act.

**An open question the person cleared no longer decides whether the item is listed or unread.** That is every question asked at or before the last Done.

| The person marked the item done, and then | The item |
| --- | --- |
| nothing | is in Done, read, with `why: 'question'` and its question |
| a newer question, or a block on the person | is unread, `why: 'question'`, at the newer one |
| a tag that asks nothing | is unread, `why: 'tag'`, at that tag. `question` still names the open one, and it is not in the count of questions |
| the person marks it unread | is unread with its question, as before Done |
| the person answers in the thread | is in Done, and has no question |

- **The thread keeps its question.** The task stays `waiting`, and the agent is woken only by an answer, as today.
- **`board.tasks` with `task.blocked-by=jordan` still lists it,** because that asks about the thread.
- **Nothing new is stored.** Done has its time in the person's inbox record today, and a follow by hand is recorded there with `by: 'asked'`.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- One test for each row of the table, and one for an item with two open questions.
- After Done on a question, its task is still `waiting`, no agent is woken, and the count of questions is one lower.
- Two computers: a question marked done on one is done on the other.
- A thread with no new reply says `isFollowed: true` after a follow, and `false` after an unfollow, after an own post, and after an assignment.

On a copy of Jordan's Board: each open question in Unread is marked done with `cmod board inbox done`, and Unread then holds none of them.

## Done when

The tests pass, the check on the copy passes, and it is in a release.

## Revisions

1. First version.
