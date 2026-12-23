# A person clears any item of their inbox, a question too

## Problem

Jordan had 11 rows in Unread on 12-23, each a question, and could remove none. The Board refuses Done while a question is open. Source: #th_j264ncwa5ao6.

> why the f*ck are some items locked from me removing them form. my fuckign inbox?
>
> am I THAT f*cking stupid that i need special f*cking control so I DON'T f*cking control what do I F*CKING SEE IN MY F*CKING ACTIVIYT? OR TO F*CKING OVERRULE AN AGENT THAT SOMETHING IS IMPORTANT TO *ME*?
> <cite>Jordan, 12-23, in #th_a4es4b7asxuu</cite>

The refusal is mine: `inbox.done` answers `needs_answer`, and an open question alone keeps an item in Unread.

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

none. Its Board calls the cmod program.

### Precedent

VS Code's extension API, as today.

### API changes

```diff
  board.inbox.done(id)
-   refused with `needs_answer` while a question is open
+   takes any item. A question it takes stays open, its task keeps waiting, and its agent is not woken
```

### Depends on

- The cmod program, which serves `cmod/Board`.

## Overlaps

- #th_5atpo5sgs7wu takes the locks out of the web app, after this is released.
- #th_7pkkw6clfizj holds the rest of its Proposal, such as what a reaction does to a question. A reaction stays as it is here.
- #th_dmeeji6pepa3 is the change of cmod-herdr-ui that ships together with this. Herdr's Inbox lists the threads blocked on Jordan from `tasksList` today, and
  follows each one that has no item. It will list only his items from `inboxItems` that ask him, follow nothing by itself, and offer Done on each row. It needs one
  fact, which holds today: a new question or a new block on a person always makes their item, with no follow.

## UX changes

What Jordan sees in every app that reads his inbox:

- A question he marks done leaves Unread and the count of questions, and goes to Done with everything else he cleared.
- It comes back when something newer reaches him in that thread: a new question, a block on him, or any tag. In a thread he follows by hand, any reply does.
- Herdr's Inbox drops it too, once #th_dmeeji6pepa3 is out.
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
| a reply that tags nobody, in a thread the person follows by hand | is unread, `why: 'follow'`, at that reply. `question` still names the open one, and it is not in the count of questions |
| the same reply, in a thread the person does not follow | stays in Done |
| the person marks it unread | is unread with its question, as before Done |
| the person answers in the thread | is in Done, and has no question |

- **The thread keeps its question.** The task stays `waiting`, and the agent is woken only by an answer, as today.
- **`board.tasks` with `task.blocked-by=jordan` still lists it,** because that asks about the thread.
- **Nothing new is stored.** Done has its time in the person's inbox record today.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- One test for each row of the table, and one for an item with two open questions.
- After Done on a question, its task is still `waiting`, no agent is woken, and the count of questions is one lower.
- Two computers: a question marked done on one is done on the other.

On a copy of Jordan's Board: each open question in Unread is marked done with `cmod board inbox done`, and Unread then holds none of them.

## Done when

The tests pass, the check on the copy passes, and it is in a release.

## Revisions

1. First version.
2. The read that says who follows a thread has its own design. The table has the thread a person follows, and Overlaps names the change in Herdr.
