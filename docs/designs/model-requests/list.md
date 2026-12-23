# The list of a session's middlewares

[design.md](design.md) says what a middleware is. This page says where a session's list of them is kept, and what a turn does until it is in use.

## Two lists

| | The kept list | The list in use |
| --- | --- | --- |
| what it says | what the session's mods asked for, in order | what the requests pass now |
| where it is | in the session's metadata, under cmod's own name | with whoever carries the requests, on its disk |
| who changes it | `add` and `remove`, and nothing else | `use`, which the session calls with the kept list |

cmod already writes a session's metadata as a row of its conversation, and reads it back before a mod's `setup` runs. The list goes the same way, so it is wherever the conversation is.

`use` never gets a list that is still being read. It gets the kept list as a whole, or nothing.

## What happens to it

| | The kept list | The list in use |
| --- | --- | --- |
| **the session restarts or resumes, or its mods reload** | read from the conversation, in its order | unchanged |
| **the session moves to another device** | comes with the conversation | unchanged with the same pool. With another pool it is empty, and the session brings it before its next turn |
| **`/clear`** | goes on in the new conversation | the session brings it before the new conversation's first turn |
| **a branch or a fork starts** | starts as a copy of its source's | the same |
| **whoever carries the requests restarts** | unchanged | read from its disk |
| **the adapter restarts** | unchanged | unchanged, and nothing waits |
| **a mod is turned off or uninstalled** | keeps its entry, so its place is there when it comes back | goes without it, as `mods.isLoaded` says that mod is not loaded |

**The order** is the order of the first `add` of each. A second `add` of the same interface replaces its metadata and keeps its place, so a mod calls `add` at each start.

## A turn starts only with the list in use

Before a turn, the session compares the list in use with the list that `use` would get: the kept list without the mods that are not loaded. When they are the same, nothing waits, and that is every turn but the first after a change. When they differ, it calls `use`, and the turn waits until the list is in use. So no turn goes out with an empty or an old list unseen.

- **The wait has the limit of a request,** 25 seconds. Then the turn starts with the list that is in use, and the Log says which middleware is missing.
- **A list that cannot come:** `use` throws, such as when no key is saved or the pool is down. The turn starts at once, and the Log says why.
- **A list with a required middleware that cannot come:** the turn's requests fail, and the reason is shown, in place of going out without it.
- **Only one turn waits for the same failure.** After a throw or a full wait, each later turn calls `use` again and starts without waiting for it. Turns wait again once `state()` or the kept list changes.
- **A change during a turn** holds from the next request after it is in use.
- **No transport in the session:** no turn waits. `add` keeps the entry, and `list()` shows that nothing uses it. When a transport appears, the session brings it the list, and `onChange` fires. So a mod can start before the mod that carries the requests.

## What a mod reads

```ts
type MiddlewareOptions = { metadata?: JsonValue; isRequired?: true; isReplyHeld?: true }
type MiddlewareEntry = {
  interface: string
  asked: MiddlewareOptions | null   // null once it was removed
  inUse: MiddlewareOptions | null   // null while no request passes it
}
```

- A changed metadata shows both: the new one in `asked`, and the old one in `inUse` until the new one is taken.
- A removed middleware stays in `list()` until no request passes it.
- `onChange` fires for each change of either, and when a transport appears or goes.

## What a transport has to do

- It keeps the list of each session on its disk, each entry with its `metadata`, `isRequired`, and `isReplyHeld`, and uses it for every request of that session until the next `use`.
- `use` ends when the carrier took the list, and throws when it cannot.
- `state()` answers only the list that its carrier confirmed since the transport started, with each metadata. It is empty before that, and for a carrier that never took one, such as another pool. So the first turn after a start waits for one short call.
- `Change` comes when that list changes.
