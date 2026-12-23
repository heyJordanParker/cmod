# The checks of a model request

[design.md](design.md) is done when these pass.

- A saved request of Claude Code gives every source in [types.md](types.md), and `writeRequest` gives the same bytes. So does each of the last 200 requests that the pool saw.
- The eight requests that total recall once misread pass through the adapter and then through total recall. Each has its test in total recall's `cli/tests/filter.test.ts`, and [person.md](person.md) lists them.
- The example in the design changes a request of `fake`, and one of Claude Code, with the same code. Two mods change one request in their order.
- A sentence of the harness is changed in a saved request: its part comes back `unknown` and whole. A turn whose start is not recognized has the purpose `unknown`.
- 20 saved requests of 500 KB or more through total recall on devbox, before and after: the middle differs by less than 5 ms, and no request makes a trip that it does not make today.
- The adapter restarts and updates while a session works: each request goes out with its memory, and the first one after the update is read by the new parser.
- total recall's program stays away: one request waits 25 seconds, the next ones do not wait, and once it is back the middleware runs again.
- `cmod serve` restarts during each call, and each returns without an error. A reply that comes twice is in total recall's chat once.
- The first request passes both middlewares, in their order, after each of these: a restart, a resume, a reload of the mods, a move to another device, `/clear`, a branch, and a restart of the pool.
- The transport takes the list 5 seconds late: the turn waits for it, and its first request passes the middleware.
- Ten turns with a transport whose `use` throws, and ten with one that never answers: at most one of each ten waits.
- A mod with an entry in the kept list is turned off: no turn waits for it.
- total recall's cache tests give the same count of cached tokens as before.
- A real session with recall on, after all releases: ten turns, a compaction, a branch, and recall turned off.
