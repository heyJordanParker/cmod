# The checks of a model request

[design.md](design.md) is done when these pass.

- A saved request of Claude Code gives every source in [types.md](types.md), and `writeRequest` gives the same bytes. So does each of the last 200 requests that the pool saw.
- The eight requests that total recall once misread pass through the adapter and then through total recall. Each has its test in total recall's `cli/tests/filter.test.ts`, and [person.md](person.md) lists them.
- The example in the design changes a request of `fake`, and one of Claude Code, with the same code. Two mods change one request in their order.
- A sentence of the harness is changed in a saved request: its part comes back `unknown` and whole. A turn whose start is not recognized has the purpose `unknown`.
- 20 saved requests of 500 KB or more, the whole way from the pool and back on devbox, before and after, and a turn of 89 requests: none is slower than today, in the middle and for 9 of 10.
- The adapter updates during a request, 20 times: no request goes out unchanged, and the next one is read by the new version.
- The same parts give the same bytes after a restart and after an update of the adapter.
- A search of total recall finds no name of a harness. A search of every mod for one but its adapter does too.
- total recall's program stays away: one request waits 25 seconds, the next ones do not wait, and once it is back the middleware runs again.
- `cmod serve` restarts during each call, and each returns without an error. A reply that comes twice is in total recall's chat once.
- The first request passes both middlewares, in their order, after each of these: a restart, a resume, a reload of the mods, a move to another device, `/clear`, a branch, and a restart of the pool.
- The transport takes the list 5 seconds late: the turn waits for it, and its first request passes the middleware.
- Ten turns with a transport whose `use` throws, and ten with one that never answers: at most one of each ten waits.
- A mod with an entry in the kept list is turned off: no turn waits for it.
- total recall's cache tests give the same count of cached tokens as before.
- A real session with recall on, after all releases: ten turns, a compaction, a branch, and recall turned off.
- With the `fake` harness and a stand-in for the model: a mod answers a request, and the model is never called. A held reply reaches the session as the mod changed it. A part of a reply reaches the mod before the reply ends.
- A required mod is away, and the request fails with its reason. So does one whose adapter is missing. Both options are still there after a restart of the session and of the pool.
