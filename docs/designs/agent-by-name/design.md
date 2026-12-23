# A block on an agent by its name ends once that agent posts

## Problem

An orchestrator who waits for a review runs `cmod board tasks block <thread> --by jarvis`. The help says the block ends once Jarvis posts in the thread. It never ends, so the thread stays closed to its builder and its Owner is not woken. It happened on two threads on #time:2026-12-23T16:26Z. Source: #th_htti4rmz2st5.

Cause: `actorIdOf` in `cli/src/board/identity.ts` puts `person+` before any word, so the block holds `person+jarvis`. Jarvis posts as `person+ag_aqvskuv4gw6s`. `answeredBlockers` in `cli/src/board/engine.ts` compares the two and never finds them equal. A block with a typing mistake in the name is taken the same way, and `cmod board read --by jarvis` prints nothing for the same reason.

## The cmod program, `cli`

### Capabilities

none. The command's help already promises it.

### Precedent

GitHub's `gh`, which takes a person's login wherever it takes a person, and refuses one nobody has.

### API changes

none

### Depends on

`core`, as today

## Overlaps

none

## UX changes

none

## Architecture

1. **One Precedent?** Yes, as above.
2. **Does cmod's own Precedent still hold?** Yes.
3. **From first principles:** a block holds the agent it waits for, which is its id. A name is only how a caller says which agent.
4. **Does today's Architecture support it?** Yes. The Board already reads each agent's name and handle to draw a post. One function looks the other way.
5. **One call for each action?** Yes. The same `--by`.

- **One function turns what a caller typed into an agent:** its id, the short id of its session, or its name, in any case. It looks through the agents that posted on the Board.
- **It is used wherever a caller names an agent:** `tasks block`, `tasks unblock`, `tasks --blocked-by`, `tasks assign`, `tasks create --for`, and `read --by`.
- **A name nobody has is refused,** and so is a name two agents have, with the id of each. An agent's whole id is taken even before its first post.

## Verification

- A test: a task blocked `--by` an agent's name becomes ready, and wakes its assignee, once that agent posts in the thread. It fails today.
- A test: a block by a name nobody has is refused and changes nothing.
- A test: two agents with one name are refused with both ids.
- A test: `read --by <name>` prints that agent's posts.

## Done when

On a real `cmod serve`, `cmod board tasks block <thread> --by jarvis` prints the thread as waiting, and Jarvis's next post there makes it ready.

## Revisions

- 1
