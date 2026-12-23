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
- Deviation: a middleware is an interface of the mod's program, and a session names it <- the request passes on a computer where the session often does not run.
- Deviation: a middleware that fails is left out, where the AI SDK fails the call <- a session goes on when a mod stops, as Jordan's sessions do today.

It goes into `core/Module.md` as a deviation from VS Code, which has no such API for an extension.

### API changes

```diff title="@cmodjs/core/mod.js, in a session"
+ sessions.current.middleware.add({ interface, metadata })   from the next request on
+ sessions.current.middleware.remove(interface)
+ sessions.current.middleware.list()         each one, and whether requests pass it now
+ sessions.current.middleware.onChange(listener)
```

```diff title="A middleware, an interface that a mod's program provides"
+ request(request, metadata): ModelRequest    the changed request
+ reply?(reply, metadata): void               the finished reply, with its token counts
```

```ts title="A mod that adds one line before each turn"
// in its program
provide('brief/Middleware', {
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

The types, and what holds for every harness, stand in [types.md](types.md).

- **Two mods** change one request in the order they were added. Each sees what the one before it changed. Replies reach them in reverse.
- **A subagent's requests** pass the same middlewares, and name the `subagent`.
- **Nothing carries the session's requests,** as in Claude Code without oneclaude: `add` fails and says so. So a mod never waits for calls that cannot come.

### Depends on

none

## The cmod program, `cli`

### Capabilities

none

### Precedent

Docker Engine for the adapters, as in `cli/src/harness/Precedent.md`. Nothing departs from it.

### API changes

```diff title="cmod/Harness, which an adapter provides"
+ readRequest(sent): ModelRequest | null     null when its harness did not write it
+ writeRequest(request): SentRequest
+ readReply(reply): ModelReply
```

```diff title="cmod/ModelTransport, which whoever carries a session's requests provides in that session"
+ use(middleware): void      sends the session's requests through cmod/ModelRequests, or stops when the list is empty
+ state(): the list in use   and Change, when it changes
```

```diff title="cmod/ModelRequests, which cmod serve provides on each computer"
+ request({ request }, { middleware })     read, each middleware, write
+ response({ response }, { middleware })   read, each middleware
```

Its two methods have the form that oneclaude already calls for a filter. So oneclaude's mod provides the transport with its own `addFilter`, and its pool does not change. An adapter whose harness lets it change a request can provide the transport itself, with no pool.

**When a program is away,** `cmod serve` waits for it, up to 25 seconds for the whole request. Then it leaves the middleware out, and the next requests wait no more until the program is back. An adapter that is away leaves every middleware out. One of an older version, without these methods, is not waited for. The Log names each.

The `fake` harness gets the three methods and a transport, with a form of its own, so a test proves that a mod reads no Claude Code.

### Depends on

`core`

## Overlaps

- **oneclaude's `addFilter`** gives a mod the raw request today. Once total recall has moved, no mod uses it, and oneclaude decides about its public form.
- **Messages of a conversation** stay as they are. They say what happened, and a request says what the model gets. A part's `source` uses the names that a message already has.
- **`translate` of `cmod/Harness`** reads the cost of a request from telemetry. It stays, because it never sees the request.

### What other projects do

| Project | What it does | Waits for |
| --- | --- | --- |
| cmod-claude-code | The three methods for Claude Code. total recall's patterns move there, with its saved cases as tests. | cmod's release |
| oneclaude | Its mod provides `cmod/ModelTransport`. | cmod's release |
| total recall | Its filter becomes a middleware that works on the parts, and its patterns go. | both releases, on all three computers |

Recall keeps working in between, because total recall changes last, and in one release.

## UX changes

What a person with recall on gets is in [person.md](person.md): when Claude Code changes a sentence, how long a turn waits, and what a stopped program does.

## Architecture

1. **One Precedent?** The AI SDK for requests. The adapters stay Docker's.
2. **Does it still hold?** Yes. The three deviations are named above.
3. **From first principles:** the harness alone knows its words, so its adapter alone reads and writes them. cmod calls the mods, so a mod knows neither the harness nor the pool.
4. **Does today's Architecture support it?** Yes. `cmod/Harness` has a provider for each harness, on each computer that runs the pool.
5. **One call for each action?** Yes: add a middleware, and cmod calls it.

```mermaid
sequenceDiagram
  participant P as the pool
  participant S as cmod serve
  participant A as the harness's adapter
  participant T as total recall
  P->>S: a request
  S->>A: readRequest
  A-->>S: its parts
  S->>T: request
  T-->>S: other parts
  S->>A: writeRequest
  A-->>S: the request
  S-->>P: the request
```

**Refused:** a library that total recall imports, one for each harness. It saves the two trips to the adapter, but each mod then ships every harness, and an update of Claude Code needs a release of each mod.

## Verification

- A saved request of Claude Code gives every source in [types.md](types.md), and `writeRequest` gives the same bytes. So does each of the last 200 requests that the pool saw.
- The example above changes a request of `fake`, and one of Claude Code, with the same code. Two mods change one request in their order.
- A sentence of the harness is changed in a saved request: its part comes back `unknown` and whole. A turn whose start is not recognized has the purpose `unknown`.
- A 500 KB request through the real `cmod serve` on devbox, with one middleware and without: the middle of 20 differs by less than 75 ms.
- The adapter restarts 20 times on devbox while a session works: each request goes out with its memory, and none waits over 5 seconds.
- The adapter stays away: one request waits 25 seconds, the next ones do not wait, and once it is back the middleware runs again.
- `cmod serve` restarts during each call, and each still answers.
- total recall's cache tests give the same count of cached tokens as before.
- A real session with recall on, after all releases: ten turns, a compaction, a branch, and recall turned off.

## Done when

The checks pass, and a search of total recall for `system-reminder`, `x-claude-code`, `You are Claude Code`, and `addFilter` finds nothing in its code.
