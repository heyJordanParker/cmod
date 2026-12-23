# A mod reads and changes what a session sends to the model, in any harness

## Problem

A person who turns on recall gets it only in Claude Code, and it breaks when Claude Code changes a sentence. total recall gets each request as Claude Code wrote it, and finds every part by its English words, its tags, and its headers. cmod's API turns a session's conversation into messages, and has nothing for a request.

> Yes to all & with a proposal in cmod on how we properly abstract your stuff so you get everything you need from cmods API to stay harness blind. Or just implementation if it already has it.
> <cite>Jordan, 12-23, #th_4wktz3dx7zzx-4r3fpj</cite>

cmod does not have it already. This is that proposal.

### Cause

Only the harness knows which words it wrote around what. Its adapter in cmod-claude-code already holds that knowledge for transcripts, and total recall holds a second copy of it for requests, in about 40 patterns.

## cmod core, `core`

### Capabilities

```diff
+ - A mod author can read and change what a session sends to the model.
```

### Precedent

**Vercel's AI SDK, its [language model middleware](https://ai-sdk.dev/docs/ai-sdk-core/middleware).** A middleware gets each request as one typed prompt, changes it, and gives it back. The provider turns it into the words of its own API. So one middleware works with every model, "in a language model agnostic way". Here a mod is the middleware, and a harness's adapter is the provider.

| AI SDK | cmod |
| --- | --- |
| `params.prompt`, messages of typed parts | `request.prompt`, the same roles and part types |
| `transformParams` gets the params and returns them | `read` gives the request, and `write` takes it back |
| `wrapStream` sees the reply's content and usage | `readReply` gives both |
| `providerOptions` of a part, for its provider alone | `native` of a part, for its adapter alone |

- Deviation: a part names its `source` <- a harness puts files, lists, mail, and the person's words into one message, and a mod has to tell them apart.
- Deviation: the mod calls `read` and `write` itself, where the AI SDK calls the middleware <- the pool that sends the request calls the mod, often on a computer where the session does not run.

It goes into `core/Module.md` as a deviation from VS Code, which has no such API for an extension.

### API changes

```diff title="@cmodjs/core/mod.js"
+ modelRequests.read(sent)              the request in parts, or null when no harness here wrote it
+ modelRequests.write(request)          the same request in the harness's own words
+ modelRequests.readReply(harness, reply)  the finished reply in the same parts, with its token counts
```

`sent` is `{ path, headers, body }`, as it goes over the wire, and `harness` is the request's own. The types stand in [types.md](types.md).

```ts title="A mod that adds one line before each turn"
const request = await modelRequests.read(sent)
if (request === null || request.purpose !== 'turn') return sent
const line = { type: 'text', text: 'Answer in one line.', source: { type: 'note', mod: 'brief' } }
request.prompt[request.turn].content.unshift(line)
return modelRequests.write(request)
```

**What holds for every harness:**

1. **An unchanged request comes back with the same bytes,** as `JSON.stringify` writes its body. Each part and each message keeps the words around it in `native`, so nothing is written anew. A mod can drop a part, or move it to another message, and each tag still closes.
2. **The same parts always give the same bytes,** so the model's cache holds. That includes a part of another request, also after a mod kept it as JSON. `write` joins a part only with parts of its own block, which its `native` names by the block's content.
3. **A part that the adapter does not know** comes through whole, with the source `unknown`. The Log names it once for each version of the harness.
4. **A new part has no `native`.** `write` sends its text alone, with no words around it, as a block of its own where the mod put it. Only in the first system message does it go where the harness takes a mod's part.
5. **A loaded tool stays where it was loaded** while the part that loaded it is in `prompt`, and its entry in `tools` goes out as it came. Once a mod drops that part, `isLoaded` decides.
6. **An answer reads the same twice.** The text that `readReply` gives equals the text that `read` gives for it in the next request.
7. **Nothing is kept between two calls.** So each call can be sent again.

### Depends on

none

## The cmod program, `cli`

### Capabilities

none

### Precedent

Docker Engine for the adapters, as in `cli/src/harness/Precedent.md`. Nothing departs from it.

### API changes

```diff title="cmod/Harness, which an adapter provides"
+ readRequest(sent): ModelRequest | null
+ writeRequest(request: ModelRequest): SentRequest
+ readReply(reply: JsonValue[]): ModelReply
```

`read` asks the adapters of the computer it runs on. An adapter answers null to a request its harness did not write. `write` and `readReply` go to the adapter of the harness they name.

- **An adapter is not connected yet:** `cmod serve` waits for each adapter installed there, as `localHarnesses` in `cli/src/serve.ts` does today. `read` answers null only when all of them looked. After 25 seconds it fails and names the missing one, because systemd on devbox starts a program again only after 10.
- **`cmod serve` restarts during a call:** `modelRequests` sends the call again, within the same 25 seconds.

The `fake` harness gets all three, with a form of its own, so a test proves that a mod reads no Claude Code.

An adapter of an older version has no such method. Then `read` fails with the version it needs, and never answers null.

### Depends on

`core`

## Overlaps

- **Messages of a conversation** stay as they are. They say what happened, and a request says what the model gets. A part's `source` uses the names that a message already has, such as `from` for mail and the id of a subagent.
- **`sessions.current.compact()`, `skills.list()`, and a session's `harness`** stay. total recall moves to them in its own thread.
- **`translate` of `cmod/Harness`** reads the cost of a request from telemetry. It stays, because it never sees the request.

### What other projects do

| Project | What it does | Waits for |
| --- | --- | --- |
| cmod-claude-code | The three methods for Claude Code. The patterns move there from total recall, with its saved cases as tests. | cmod's release |
| total recall | Its filter works on the parts, and its patterns go. | cmod-claude-code's release |

The computer that runs the pool needs both programs. devbox has them today.

Recall keeps working in between, because total recall changes last, and in one release.

## UX changes

none

## Architecture

1. **One Precedent?** The AI SDK for requests. The adapters stay Docker's.
2. **Does it still hold?** Yes. Both deviations are named above.
3. **From first principles:** the harness alone knows its words, so the harness's adapter alone reads and writes them.
4. **Does today's Architecture support it?** Yes. `cmod/Harness` has a provider for each harness, on each computer that runs the pool.
5. **One call for each action?** Yes: read a request, write it, read its reply.

```mermaid
sequenceDiagram
  participant P as the pool
  participant T as total recall
  participant A as the harness's adapter
  P->>T: a request
  T->>A: read
  A-->>T: its parts
  T->>A: write, with other parts
  A-->>T: the request
  T-->>P: the request
```

**What it costs.** I sent requests between two programs through `cmod serve`, 20 each. This Mac had a load between 60 and 140 on 12 cores, and devbox a load of 1 on 4:

| Computer | Size | There and back, middle | 9 of 10 under |
| --- | --- | --- | --- |
| Mac | 508 KB | 16 ms | 41 ms |
| Mac | 994 KB | 20 ms | 24 ms |
| devbox | 602 KB | 37 ms | 47 ms |
| devbox | 1178 KB | 63 ms | 116 ms |

Each step of a turn needs two trips, so it waits about 35 ms longer on the Mac and 75 ms on devbox. The adapter's own work has a budget of 10 ms, and total recall loses the same work. A session that turned recall off pays it too, because total recall takes its tools out there.

**Refused:** a library that total recall imports, one for each harness. It saves the trips, but each mod then ships every harness, and an update of Claude Code needs a release of each mod.

## Verification

- A saved request of Claude Code gives every source in [types.md](types.md), and `write` gives the same bytes. So does each of the last 200 requests that the pool saw on one computer.
- The same mod code passes both tests with `fake`.
- A sentence of the harness is changed in a saved request: its part comes back `unknown` and whole, and the Log names it.
- `read` and `write` of a 500 KB request, through the real `cmod serve`: the middle of 20 stays under 50 ms on the Mac and 100 ms on devbox.
- `cmod serve` restarts during each of the three calls, and each still answers. With an adapter that is not connected, `read` waits, then fails, and never answers null.
- A part of one request, kept as JSON, gives the same bytes in another request.
- A tool loaded in the running turn leaves `tools` unchanged, and one whose message was dropped goes into `tools`.
- total recall's cache tests give the same count of cached tokens as before.
- A real session with recall on, after all three releases: ten turns, a compaction, and a branch.

## Done when

The checks pass, and a search of total recall's `cli/src` for `system-reminder`, `x-claude-code`, and `You are Claude Code` finds nothing.
