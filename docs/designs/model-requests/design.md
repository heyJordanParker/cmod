# A mod reads and changes what a session sends to the model, in any harness

## Problem

A person who turns on recall gets it only in Claude Code, and it breaks when Claude Code changes a sentence. total recall gets each request as Claude Code wrote it, and finds every part by its English words, its tags, and its headers. cmod's API turns a session's conversation into messages, and has nothing for a request. So total recall also has to know oneclaude, which hands it the requests.

> Yes to all & with a proposal in cmod on how we properly abstract your stuff so you get everything you need from cmods API to stay harness blind. Or just implementation if it already has it.
> <cite>Jordan, 12-23, #th_4wktz3dx7zzx-4r3fpj</cite>

cmod does not have it already. This is that proposal.

### Cause

Only the harness knows which words it wrote around what. Its adapter in cmod-claude-code holds that knowledge for transcripts, and total recall holds a second copy of it for requests, in about 40 patterns.

## cmod core, `core`

### Capabilities

```diff
+ - A mod author can read and change what a session sends to the model.
```

### Precedent

**Vercel's AI SDK, its [language model middleware](https://ai-sdk.dev/docs/ai-sdk-core/middleware).** An author hands over a middleware once. The SDK calls it on every request, in order with the others, with one typed prompt. The provider turns the prompt into the words of its own API. Here a mod is the middleware, and a harness's adapter is the provider.

| AI SDK | cmod |
| --- | --- |
| `wrapLanguageModel({ model, middleware: [a, b] })`, where `a` changes the request first | `sessions.current.middleware.add`, in the order of the calls |
| `transformParams` gets the params and returns them | the middleware's `request` |
| `wrapStream` sees the reply's content and usage | the middleware's `reply` |
| `params.prompt`, messages of typed parts | `request.prompt`, the same roles and part types |
| `providerOptions`, for the provider alone | `native`, for the adapter alone |

- Deviation: a part names its `source` <- a harness puts files, lists, mail, and the person's words into one message, and a mod has to tell them apart.
- Deviation: a middleware runs in the mod's program, and a session names it <- the request passes on a device where the session often does not run.
- Deviation: a middleware that fails is left out, where the AI SDK fails the call <- a session goes on when a mod stops, as Jordan's sessions do today.

It goes into `core/Module.md` as a deviation from VS Code, which has no such API for an extension.

### API changes

```diff title="@cmodjs/core/mod.js, in a session"
+ sessions.current.middleware.add({ interface, metadata })   from the next request on
+ sessions.current.middleware.remove(interface)
+ sessions.current.middleware.list()         each one, as asked for and as in use
+ sessions.current.middleware.onChange(listener)
```

```diff title="@cmodjs/core/rpc.js, in a mod's program"
+ middleware(interface, { request, reply })
+   request(request, metadata): ModelRequest    the changed request
+   reply?(reply, metadata): void               the finished reply. It can come twice, with the same id
```

```ts title="A mod that adds one line before each turn"
// in its program
middleware('brief/Middleware', {
  request: (request) => {
    if (request.purpose !== 'turn') return request
    const line = { type: 'text', text: 'Answer in one line.', source: { type: 'note', mod: 'brief' } }
    request.prompt[request.turn].content.unshift(line)
    return request
  },
})
// in the session
await sessions.current.middleware.add({ interface: 'brief/Middleware' })
```

**A mod gets typed parts and nothing else.** Its program holds no code of a harness, and names none. The harness's adapter reads the request, calls each mod with the parts, and writes the request back.

**It does all that oneclaude's filters do,** because Decision 0007 of oneclaude asks for one general API and rejects leaving out a part that no mod uses yet. The names are the AI SDK's ideas in cmod's words:

```diff
+ request(…) may return a reply           the model is then never called
+ reply(…) may return a changed reply     with `isReplyHeld` in `add`, the session waits for it
+ stream(part, metadata)                  each part of the reply while it is written
+ isRequired, in `add`                    when this mod fails, the request fails, in place of going on without it
```

One thing of a filter goes: a program outside cmod at a plain address. A mod is what cmod calls.

The types, and what holds for every harness, stand in [types.md](types.md). Where a session keeps its list, and what a turn does until it is in use, stands in [list.md](list.md).

- **Two mods** change one request in the order they were added. Each sees what the one before it changed. Replies reach them in reverse.
- **A subagent's requests** pass the same middlewares, and name the `subagent`.
- **The list stays with the conversation,** through a restart, a move, a branch, and `/clear`, and a turn starts only with that list in use.
- **Nothing carries the session's requests,** as in Claude Code without oneclaude: `list()` shows the middleware as not in use, and nothing waits.

### Depends on

none

## The cmod program, `cli`

### Capabilities

none

### Precedent

Docker Engine for the adapters, as in `cli/src/harness/Precedent.md`. Nothing departs from it.

### API changes

```diff title="cmod/Harness, which an adapter provides"
+ requests: Address     where its program takes a session's requests on this device
```

```diff title="@cmodjs/core/rpc.js, for every mod"
+ connect(interface): Connection     a connection straight to that program on this device
```

```diff title="cmod/ModelTransport, which whoever carries a session's requests provides in that session"
+ use(middleware): void      sends the session's requests to the adapter with this list, or stops when it is empty. Throws when the carrier cannot take it
+ state(): the list in use   what the carrier confirmed since the start, with each metadata, and Change
```

**A connection is direct.** `cmod serve` answers where a program listens, once. Then the two programs talk over a local socket that stays open, also while `cmod serve` restarts. Today each large call goes through `cmod serve`, which reads and writes it again on both ways. Every mod gets this, not only this API. A program on another device is still reached through cmod and anyhost.

**The adapter runs on the pool's device,** such as devbox. No session has to run there: `cmod serve` starts an adapter at the first call and keeps it while requests come, by one rule for every adapter. The session can run another version of the harness on the Mac, and each request names that version. So it reads each version of its harness that a device of the person still runs, and names what it doesn't know as `unknown`.

**The carrier calls the adapter once for each request.** oneclaude's mod provides the transport, and its filters go with their list. Its pool sends each request to the adapter alone, and reads `cacheKey` from the answer. An adapter whose harness lets it change a request can provide the transport itself, with no pool.

**When a mod's program is away,** the adapter waits for it, up to 25 seconds. Then the request goes out without that middleware, and the next ones wait no more until it is back. That limit follows Jordan's answer
in #th_wiwu4i4e445m. **An adapter that updates stops nothing:** the new program is ready before the old one stops, and the old one finishes the requests it has. Without an adapter, or with one of an older version, the middleware is left out, and the Log says so. It names each
unknown part too, once for each version of the harness.

The `fake` harness gets a parser and a transport, with a form of its own, so a test proves that a mod reads no Claude Code.

**What goes over the socket** is JSON over HTTP on a unix socket, so a carrier in any language can speak it. For each request the pool posts it, and the adapter answers with [an `AdapterAnswer`](types.md#what-the-adapter-answers-a-carrier): the request to send on or a finished reply, and what the reply then needs. A reply goes to the adapter the same way, whole or part by part.

**A required middleware fails the request when it can't run,** also when the adapter is missing or the list can't come. The pool holds `isRequired` with its list, so it knows that without the adapter.

### Depends on

`core`

## Overlaps

- **oneclaude's filters** give a mod the raw request today, and total recall is the only mod that adds one. They go in oneclaude's first release after total recall has moved. The session's list is cmod's, and the pool holds the copy it confirmed.
- **Messages of a conversation** stay as they are. They say what happened, and a request says what the model gets. A part's `source` uses the names that a message already has.
- **`translate` of `cmod/Harness`** reads the cost of a request from telemetry. It stays, because it never sees the request.

### What other projects do

| Project | What it does | Waits for |
| --- | --- | --- |
| cmod-claude-code | Its program reads and writes Claude Code's requests and calls the mods. total recall's patterns move there, with its saved cases as tests. | cmod's release |
| oneclaude | Its mod provides `cmod/ModelTransport`, its pool sends each request to the adapter, and its filters go. | cmod's release |
| total recall | Its filter becomes a middleware that works on the parts, and its patterns go. | both releases, on all three devices |

Recall keeps working in between, because total recall changes last, and in one release.

## UX changes

What a person with recall on gets is in [person.md](person.md): when Claude Code changes a sentence, what a turn costs, and what a stopped program does.

## Architecture

1. **One Precedent?** The AI SDK for requests. The adapters stay Docker's.
2. **Does it still hold?** Yes. The three deviations are named above.
3. **From first principles:** the harness alone knows its words, so its adapter alone reads and writes them. cmod calls the mods, so a mod knows neither the harness nor the pool.
4. **Does today's Architecture support it?** Yes. `cmod/Harness` has a provider for each harness, on each device that runs the pool.
5. **One call for each action?** Yes: add a middleware, and cmod calls it.

```mermaid
sequenceDiagram
  participant P as the pool
  participant A as Claude Code's adapter
  participant T as total recall
  P->>A: the request, as Claude Code wrote it
  A->>T: its parts
  T-->>A: the parts, changed
  A-->>P: the request
```

**What it costs,** for a request of 597 KB on devbox, 200 times, with the same bytes back each time:

```text
one trip to one program through cmod serve, as today    37 ms   (602 KB, middle of 20)
pool, adapter, mod, and all the way back, directly       9 ms   (9 of 10 under 11.5)
```

The prototype split and joined the texts, and read no real request of Claude Code. The mod's own work comes on top in both.

**Refused:** the parser in total recall's program. total recall would hold Claude Code's knowledge, which Jordan ruled out, and cmod's calls would stay slow for every other mod.

**Refused:** a parser that each mod ships. Every mod would then hold every harness, and an update of Claude Code would need a release of each.

## Verification

Each check stands in [checks.md](checks.md).

## Done when

The checks pass, and a search of total recall for `system-reminder`, `x-claude-code`, `You are Claude Code`, and `addFilter` finds nothing in its code.
