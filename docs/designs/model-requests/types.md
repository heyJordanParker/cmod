# The types of a model request

[design.md](design.md) says what each call does.

```ts title="core"
type SentRequest = { path: string; headers: Record<string, string>; body: JsonValue }

type ModelRequest = {
  id: string                          // its reply carries the same one
  harness: HarnessId
  session: SessionId
  subagent?: SubagentId
  purpose: 'turn' | 'compaction' | 'count' | 'other' | 'unknown'
  turn: number                        // where the running turn starts in `prompt`
  tools: ModelTool[]
  prompt: ModelMessage[]
  cacheKey?: string                   // requests with the same key go where their shared text is cached
  settings: { model: string; reasoning?: string; effort?: string; speed?: string; toolChoice?: string }
  native: Record<string, JsonValue>   // one key for each other setting
}

type ModelMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: ModelPart[]                // empty for a message that only sets something, such as an effort
  native?: JsonValue                  // what the harness put on the message itself, such as its effort
}

type ModelPart = {
  source: PartSource
  cachedFor?: '5m' | '1h'             // the model's cache ends after this part. A mod can set it, on four parts at most
  native?: JsonValue                  // the words around it. A part without it is new
} & (
  | { type: 'text' | 'reasoning'; text: string }
  | { type: 'file'; mediaType: string; data: string; filename?: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: JsonValue }
  | { type: 'tool-result'; toolCallId: string; toolName: string; output: ModelPart[]; isError?: true }
  | { type: 'tool-change'; toolName: string; isLoaded: boolean; native: JsonValue }  // a tool was loaded or removed here
  | { type: 'other'; native: JsonValue }   // it has no text, and only the adapter reads it
)

type ModelTool = {
  name: string                        // the name its mod or its harness gave it
  mod?: string
  shownAs: string                     // the name the model sees
  isLoaded: boolean                   // false while the model has to ask for it
  native: JsonValue
}

type ModelReply = { request: string; content: ModelPart[]; usage?: ModelUsage; isFinished: boolean }
type ModelUsage = { input: number; output: number; cacheRead: number; cacheCreation: number }
```

## What the adapter answers a carrier

```ts
type AdapterAnswer =
  | { request: SentRequest; cacheKey?: string; reply: { copy: 'none' | 'whole' | 'parts'; isHeld: boolean } }
  | { answered: SentReply }                 // a mod answered it, so the model is never called
  | { failed: string }                      // a required mod could not run

type SentReply = { request: string; status: number; headers: Record<string, string>; body: string }
type ReplyPart = { request: string; index: number; event: string; isLast: boolean }
```

`reply` is the most that the mods of the list ask for together. `copy` says whether the adapter gets the reply not at all, whole at its end, or each part as it is written. `isHeld` says that the session waits until the adapter gives back the `SentReply` to send on.

## What holds for every harness

1. **An unchanged request goes out with the same bytes,** as `JSON.stringify` writes its body. Each part and each message keeps the words around it in `native`. A mod can drop a part, or move it to another message, and each tag still closes.
2. **The same parts always give the same bytes,** so the model's cache holds. That includes a part of another request, also after a mod kept it as JSON. A part joins only parts of its own block, which its `native` names by the block's content.
3. **A part that the adapter does not know** comes through whole, with the source `unknown`. The Log names it once for each version of the harness.
4. **An adapter never guesses the purpose.** It says `turn` only when it knows the part that started the turn. Otherwise the purpose is `unknown`, and `turn` is where the last message stands. The request of a tool that asks a model itself, such as a web search, is `other`.
5. **A new part has no `native`.** It goes out as its text alone, as a block of its own where the mod put it. Only in the first system message does it go where the harness takes a mod's part.
6. **A loaded tool stays where it was loaded** while the part that loaded it is in `prompt`, and its entry in `tools` goes out as it came. Once a mod drops that part, `isLoaded` decides.
7. **An answer reads the same twice.** The text in a reply equals the text of it in the next request.
8. **Nothing is kept between two calls.** So each call can be sent again, and a middleware can get one request, or one reply, twice with the same `id`.

## The source of a part

| `source.type` | What it is | What else it names |
| --- | --- | --- |
| `prompt` | what the person typed | `isMidTurn`, when they typed it while the session worked |
| `command` | a command the person ran, or what it printed | `name`, `arguments`, and `isOutput` for what it printed |
| `attachment` | a file the person named in a prompt | `path` |
| `skill` | the text of a Skill that was opened | `name` |
| `note` | what a mod added | `mod` |
| `hook` | what a hook printed that belongs to no mod | `event` |
| `mail` | a message of another session | `from`, with its session, its agent, or its process, and `id` where the harness has one |
| `report` | what a subagent answered, later or as the result of the tool that started it | `subagent`, `status` with the values of `SubagentStatus`, such as `running` for one that only started, and `title`, the task's short name, where the harness gives it |
| `instructions` | an instruction file | `path`, and `change`: `added`, `changed`, or `removed` |
| `list` | the Skills, agents, tools to load, or MCP servers | `of`, `entries` with a name and a text each, and `change` |
| `memory` | the harness's own memory | |
| `summary` | what a compaction left | |
| `state` | what the harness says of the session, such as the date or its mode | |
| `harness` | the harness's own words: its system prompt, its request for a compaction, and the line it writes above a group of parts | |
| `model` | what the model wrote: an answer, its reasoning, a tool call | |
| `tool` | what a tool returned | |
| `unknown` | what the adapter does not know | |

One message of a harness often holds several sources, such as three files and the date in one block. Each is a part of its own, and the adapter joins them again. That holds inside the `output` of a tool too, where Claude Code puts a changed `list` in a request without system messages.

`source` is for reading. The `text` of a part goes out, so a mod that shortens a `list` changes its `text`, and a change to `entries` alone does nothing.

A `list` with `change` holds only the entries that came or went.

A `tool-change` stands where the harness loaded or removed a tool, also inside the `output` of a search for tools. `isLoaded` in `tools` says what the model has at the end of the request. A mod that takes a tool out drops it from `tools`, with each `tool-change` that names it.

`toolName` is the name the model sees, as in `shownAs`, in a request and in a reply.

A mod can compare the keys of a request's `native` to name what changed since the last one, and never needs to know them. A line that the harness adds for its own billing is in there, and not in `prompt`.

## Where each need of total recall stands

| What it needs | Where it is |
| --- | --- |
| which session and subagent sent it | `session`, `subagent` |
| a turn, a compaction, or another call, and when that is not known | `purpose` |
| where the running turn starts | `turn` |
| what each part is | `source.type` |
| each instruction file, and whether it is new, changed, or gone | `instructions`, `path`, `change` |
| each list, its entries, and each later change | `list`, `entries`, `change` |
| the tools loaded since the start, and where | `isLoaded` in `tools`, and `tool-change` |
| a subagent's answer, or that it started | `report`, `status`, `title` |
| which mail it already logged | `id` of `mail` |
| the model, reasoning, effort, speed, and tool choice | `settings` |
| why a turn missed the cache | `settings`, `tools`, and the keys of the request's `native` |
| the cache marks, and how long each holds | `cachedFor` |
| the harness's own memory | `memory` |
| where a mod's own prompt goes | a `system` part with the source `note`, which the adapter puts in its place |
| the name the model sees for a mod's tool | `shownAs` |
| the way back | what its `request` returns |
| which sessions share a cache | `cacheKey` |
| which filter a session has now | `middleware.list()` and `onChange` |
