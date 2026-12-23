# The types of a model request

[design.md](design.md) says what each call does.

```ts title="core"
type SentRequest = { path: string; headers: Record<string, string>; body: JsonValue }

type ModelRequest = {
  harness: HarnessId
  session: SessionId
  subagent?: SubagentId
  purpose: 'turn' | 'compaction' | 'count' | 'other'
  turn: number                        // where the running turn starts in `prompt`
  tools: ModelTool[]
  prompt: ModelMessage[]
  native: JsonValue                   // the rest, such as the model. Only the adapter reads it
}

type ModelMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: ModelPart[]
  native?: JsonValue                  // what the harness put on the message itself, such as its effort
}

type ModelPart = {
  source: PartSource
  isCached?: true                     // the model's cache ends after this part
  native?: JsonValue                  // the words around it. A part without it is new
} & (
  | { type: 'text' | 'reasoning'; text: string }
  | { type: 'file'; mediaType: string; data: string; filename?: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: JsonValue }
  | { type: 'tool-result'; toolCallId: string; toolName: string; output: ModelPart[]; isError?: true }
  | { type: 'other'; native: JsonValue }   // it has no text, and only the adapter reads it
)

type ModelTool = {
  name: string                        // the name its mod or its harness gave it
  mod?: string
  shownAs: string                     // the name the model sees
  isLoaded: boolean                   // false while the model has to ask for it
  native: JsonValue
}

type ModelReply = { content: ModelPart[]; usage?: ModelUsage; isFinished: boolean }
type ModelUsage = { input: number; output: number; cacheRead: number; cacheCreation: number }
```

## The source of a part

| `source.type` | What it is | What else it names |
| --- | --- | --- |
| `prompt` | what the person typed | `isMidTurn`, when they typed it while the session worked |
| `command` | a command the person ran, or what it printed | `name`, `arguments`, and `isOutput` for what it printed |
| `attachment` | a file the person named in a prompt | `path` |
| `skill` | the text of a Skill that was opened | `name` |
| `note` | what a mod added | `mod` |
| `hook` | what a hook printed that belongs to no mod | `event` |
| `mail` | a message of another session | `from`, with its session, its agent, or its process |
| `report` | what a subagent answered | `subagent`, `status` |
| `instructions` | an instruction file | `path`, and `change`: `added`, `changed`, or `removed` |
| `list` | the Skills, agents, tools to load, or MCP servers | `of`, `entries` with a name and a text each, and `change` |
| `memory` | the harness's own memory | |
| `summary` | what a compaction left | |
| `state` | what the harness says of the session, such as the date or its mode | |
| `harness` | the harness's own words: its system prompt, its request for a compaction, and the line it writes above a group of parts | |
| `model` | what the model wrote: an answer, its reasoning, a tool call | |
| `tool` | what a tool returned | |
| `unknown` | what the adapter does not know | |

One message of a harness often holds several sources, such as three files and the date in one block. Each is a part of its own, and `write` joins them again.

`source` is for reading. `write` sends the `text` of a part, so a mod that shortens a `list` changes its `text`, and a change to `entries` alone does nothing.

A `list` with `change` holds only the entries that came or went. A tool that was loaded in the middle of a session has `isLoaded: true` in `tools`, wherever the harness says so. `isLoaded` decides what the model gets: a tool stays loaded when a mod drops the message that loaded it.

## Where each need of total recall stands

| What it needs | Where it is |
| --- | --- |
| which session and subagent sent it | `session`, `subagent` |
| a turn, a compaction, or another call | `purpose` |
| where the running turn starts | `turn` |
| what each part is | `source.type` |
| each instruction file, and whether it is new, changed, or gone | `instructions`, `path`, `change` |
| each list, its entries, and each later change | `list`, `entries`, `change` |
| the tools loaded since the start | `tools`, `isLoaded` |
| the harness's own memory | `memory` |
| where a mod's own prompt goes | a `system` part with the source `note`, which `write` puts in its place |
| the name the model sees for a mod's tool | `shownAs` |
| the way back | `write` |
