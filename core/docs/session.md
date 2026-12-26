# Sessions

`sessions` reads and follows Claude Code's conversations: the one the mod runs in, every other one Claude Code saved, and a search across them. A mod never parses a transcript.

```ts
import { Prompt, sessions } from '../node_modules/@cmodjs/core/mod.js'

const prompts = (await sessions.current.messages()).filter((message) => message.type === Prompt)
```

A mod reads and acts on the session it runs in, every other session on the computer, and every session of another device a sessions provider serves to this one. It hears only the session it runs in, as a VS Code extension hears only its own window.

## The shape of a conversation

A session is one agent and its record. It runs as a series of contexts: a compaction or `/compact` ends one context and starts the next with a summary of the last. Each context holds turns: a turn starts at a prompt and ends when the agent stops. Each turn holds the messages the agent and the people and programs around it exchanged. Its subagents are the sessions it started. Each subagent's `owner` is the session that does that work, such as an `Explore` agent, with a record of its own.

```
Session                one agent and its record
├── Subagent           a session this session started
│   ├── owner          the Session doing it, with its own turns and messages
│   └── Subagent       a subagent its owner started
└── Context            from the start, or a compaction, to the next compaction
    └── Turn           from a prompt to the end of the agent's answer
        └── Message    a prompt, a reply, a tool call, and the rest
```

Every part of the record answers `search`, which finds its messages. Every part of the session the mod runs in also answers `on`, which hears what happens in it, and `before`, which changes or refuses what is about to happen in it.

## Ids

Every id is its own type, so a message id never reaches a call that takes a session id. `mod.js` exports each with a `parse`, which throws on a value that is not 1 to 128 characters with no spaces, and an `is` check:

```ts
import { SessionId } from '../node_modules/@cmodjs/core/mod.js'

const session = await sessions.get(SessionId.parse(given))
```

- `SessionId` names a session, `MessageId` a message, and `SubagentId` a subagent, which is a `SessionId` for a subagent that runs as its own session or an `AgentId` for one Claude Code runs inside this session.
- `DeviceId` names a computer, `HarnessId` the program a session runs in, and `MailId` a message between sessions.
- `NativeId` is a harness's own id for a session, and a session's `native` pairs it with its harness as a `HarnessRef`. cmod hands each session it starts its `SessionId` as the native id, and a session a harness started on its own keeps the harness's id as its `SessionId`, so the two are equal today. Pass `native.id` only to the harness itself, and every cmod call the `SessionId`.
- An id that comes from cmod, such as `message.session`, already has its type. Parse only what comes from outside, such as a command's argument.

## sessions

```ts
type Sessions = {
  readonly current: CurrentSession
  list(options?: { running?: boolean; since?: string; everyProject?: boolean; project?: string; device?: string; metadata?: Record<string, JsonValue> }): Promise<Session[]>
  harnesses(): Promise<string[]>
  start(start: SessionStart): Promise<Session>
  get(id: SessionId): Promise<Session>
  search(text: string, matcher?: Matcher<Message>, options?: { running?: boolean; since?: string; everyProject?: boolean; metadata?: Record<string, JsonValue>; before?: Message }): AsyncIterable<Message>
}
```

- `current` is the session the mod runs in. It is there from `setup` on, and follows `/clear`, `/resume`, a fork, `/cd`, and a `cd` in a Bash or PowerShell call.
- `list` lists the project's sessions, the most recent first. `everyProject` lists every project's, `running` keeps the sessions still open in a Claude Code window, in every project unless `project` names one, as `cmod sessions list --running` does, `project` lists that folder's sessions, `device` asks only the cmod serve of the device it names, by the name or id `cmod device` prints, and `since` keeps those active since a time, written as `30m`, `6h`, `2d`, `1w`, or a date such as `2026-10-01`, and `metadata` keeps the sessions whose entry under each name it gives holds every top-level key it gives with an equal JSON value, or, for a value that is no object, whose whole entry equals it. `parent` lists the sessions that session started, running and ended, each its own row, and with it no row stands for its agent. It lists this computer's sessions and those of every sessions provider a mod's program runs ([Sessions providers](#sessions-providers)).
- `harnesses` lists the harness of each `cmod/Harness` provider on this computer, such as `claude-code`, which `cmod serve` runs ([Harnesses](#harnesses)).
- `start` starts a session that no session owns, with its `title` and first `prompt`, and answers it. It answers once `cmod serve` wrote the session's record, while the session is still `starting`, and `cmod serve` then copies a fork's conversation and starts the program, as `kubectl create` answers once the object is stored. What it can refuse, such as a folder that is gone, a profile that is gone, a fork of a session with no conversation, or a claim, it refuses before it answers. A start that fails after its answer ends the session as `lost`, and the session whose process ran the start gets a `Note` that says why. With neither it opens an empty Claude Code, which names itself from the person's first prompt. `parent`, a session id on any device, makes that session its owner, which gets the new session's answer. `task`, the id of a Board task ([board.md](board.md)), hands the session that task: `cmod serve` claims it as the new session's Board profile before it launches the session, renews the claim while the session runs, completes the task with the session's last reply when the session ends or answers, and fails it with the end reason otherwise. A claim Board refuses refuses the start with Board's error. `id` starts it under that id, a UUID for Claude Code, and a start whose id already runs or has a conversation answers that session and starts nothing, so a caller that records the id first can retry. `cwd`, a whole path, picks its folder, the session's project by default, `device` the device it runs on, `harness` the harness, and `model` and the harness's settings, such as `effort` and `agentType` for Claude Code, how it runs. `metadata` becomes the mod's own entry of the new session's metadata. cmod releases its Claude Code once it idles, as its release policy says. `parent` set to this session's id starts a session this one owns, and `openedBy`, with `parent`, is the id of the parent's tool call that starts it, so what the new session costs counts to the turn that made the call. `isForeground: true`, with `parent`, marks a session the parent's turn waits on, as a foreground job of a shell: when the parent's turn ends `stopped`, as Esc ends it, `cmod serve` stops the open turn of each running foreground session the parent started, through the same `abort` that `cmod sessions stop` runs, and theirs in turn. A session with no `isForeground`, such as one `cmod sessions start --parent` made, keeps running, as a background job does, and so does a session whose turn already answered.
- `get` finds one session by its `id`, running or ended, on this computer or through any sessions provider, asking each provider for that id alone, and rejects with `no session <id> on any of your devices.` when none holds it.
- `search` yields the messages that best match `text`, in the project's sessions or, with `everyProject`, every project's, ranked as `cmod sessions search` ranks them: by BM25, prompts and replies first, the newest first among equals. When 5,000 or more messages of any session hold the words, the newest matches come instead, prompts and replies before notes, tool calls, and the rest. When the words as typed fill less than a page of 50, the messages that hold words near them follow, and each names those words in `near`. A near word has one wrong, missing, extra, or swapped letter for a typed word of 4 letters or more, and two for 8 or more, and a wrong first letter counts as two. A quoted phrase stays as typed. Its words are ANDed, any case, and OR, NOT, `-word`, `"a phrase"`, `prefix*`, and parentheses work. When fewer than 3 messages hold all the words as typed, those come first, then the messages that hold every word as typed or near, then those that hold any of the words. The test kit keeps every message holding all the words, newest first. It reads the index a page at a time as the loop asks for more, and `break` stops it. A matcher keeps the messages it matches, and `before` starts after a message, so a "load more" picks up where a loop broke. A tool call is searched by its name and the first 1,024 characters of each input value, an instruction file by its path and text, and a tool result is not searched.

```ts
const found: Message[] = []
for await (const message of sessions.search('deploy job', { type: Prompt }, { since: '1w' })) {
  found.push(message)
  if (found.length === 20) break
}
const more = sessions.search('deploy job', { type: Prompt }, { since: '1w', before: found.at(-1) })
```

- `sessions` and a listed session have no `on` and no `before` methods, because a mod hears only the session it runs in. `sessions.current` and its parts have them ([Listen](#listen-to-a-record)).

While cmod has set up a mod other than cmod, the cmod plugin indexes every conversation in the background at each session's start, so `search` waits only for what changed since. The `cmod sessions` command answers the same questions in a terminal ([commands.md](commands.md#cmod-sessions)), and a script `cmod run` runs reads and drives sessions with the same `sessions` ([commands.md](commands.md#cmod-run)).

### Sessions providers

One `cmod serve` per computer serves its sessions to every session and script on it ([commands.md](commands.md#cmod-serve)). When a mod's program provides `cmod/Devices` ([dependencies.md](dependencies.md#cmod-devices-providers-on-your-other-devices)), `cmod serve` reaches the `cmod serve` of each device it names, and that `cmod serve` provides `cmod/Sessions` for its device's sessions. A mod whose program provides the `cmod/Sessions` interface ([dependencies.md](dependencies.md#interfaces-several-mods-answer-one-name)) serves the sessions of other devices the same way. So `list`, `get`, and `search` read every device's sessions, and every action reaches them, as they reach this computer's. `cmod serve` passes a call on one session that last ran on another linked computer to that computer's `cmod serve`: `get`, `subscribe`, each read but mail, and each action but a message or a new task. It answers the call itself when the session does not run there and a program on this computer says this computer holds it, and it never passes on a call that came from another computer. A call `cmod serve` answers goes to each provider in turn, `cmod serve` first, and the first that holds the session answers it. A provider that does not hold the session throws `NotHeld` from `rpc.js`, and a call no provider holds rejects with the last provider's message, such as `No session <id> on this computer.` or `This provider holds no session <id>.`

A provider answers each session it lists with `device: { id, name }`, the computer the session runs on, in the shape `device.read()` answers ([mod.md](mod.md#device-the-computer-the-session-runs-on)). `cmod serve` names this computer, and a provider a mod's program runs names the device each of its sessions runs on. A session of a computer without a machine id has no `device`. A program on this computer that answers `session(id)` for a session decides which computer holds it, as a Kubernetes Lease names its one holder. `cmod serve` fires the session's Board schedules and keeps its threads only when that `device` is this computer. It opens a session here whose record says it last ran on another computer only when that `device` is this computer, so a moved session starts here, and the start writes this computer into the record. When a later write from the other computer wins that record while this computer runs the session, `cmod serve` writes this computer again, and only while that `device` is this computer. A rejection other than `NotHeld` leaves the holder unknown, so the schedules wait and the open is refused.

### Harnesses

A harness is the program a session runs in, such as Claude Code or Codex. Each harness on a computer has one `cmod/Harness` provider ([dependencies.md](dependencies.md#interfaces-several-mods-answer-one-name)), and the harness's mod provides `cmod/HarnessSession` in each session it runs, as pi splits its `SessionManager`, which creates, forks, and lists sessions, from the `AgentSession` of each running one: `cmod serve` runs the `program` of each mod whose `package.json` names a harness with `cmod.harness` ([install-steps.md](install-steps.md)), and the installed `cmod-claude-code` program for Claude Code while no mod does. `cmod serve` starts every session through it, a `sessions.start`, a fork, and the wake of an ended session for its mail alike, and indexes and lists a harness's sessions from the `Change` it tells.

```ts
type Harness = {
  capabilities(): { harness: string; canFork: boolean; canResume: boolean; sessionVariable?: string }
  launch(intent: LaunchIntent): LaunchSpec
  fork(source: string, options?: { at?: string; native?: string }): string
  end(session: SessionWire): { isEnded: boolean }
  question(screen: string): HarnessQuestion | null
  translate(record: Attributes): Request | null
  exportSession(native: string, to: { path: string; since?: string }): { cursor: string }
  importSession(from: { paths: string[]; cwd?: string; native?: string; title?: string }): { native: string }
  readExports(exports: string[], part: 'messages' | 'turns' | 'contexts' | 'tasks' | 'goal' | 'usage' | 'state', options?: { task?: string; turn?: string; after?: string; around?: string; surrounding?: number; context?: number; last?: number; all?: true }): unknown
  list(): (HarnessRunning & { carries?: string })[]
  sessions(): HeldSession[]
  changes(native: string, options: { after: string | null }): ChangePage
  messages(native: string, places: string[]): (Unplaced | null)[]
  state(native: string): ConversationState | null
  update(native: string, changes: { title?: string; metadata?: SessionMetadata; model?: string; effort?: string; agentType?: string }): null
  delete(native: string): null
  plugins(folder?: Folder): Plugin[]
  changePlugin(change: PluginChange): Plugin | null
  configurePlugin(plugin: Plugin, options: Record<string, string | null>): null
  link(checkout: Folder): Plugin
  unlink(checkout: Folder): boolean
  validate(checkout: Folder, use: 'link' | 'release'): Refusal | null
  test(checkout: Folder): Refusal | { hasTests: boolean }
  types(checkout: Folder): TextFile[]
  pluginFiles(checkout: Folder, use: 'link' | 'release'): TextFile[]
  releaseFiles(release: Release): TextFile[]
  changeSettings(mod: { name: string }, changes: SettingChange[]): File[]
  hotkeys(): BoundKey[]
  bindKeys(mod: { name: string }, keys: BoundKey[]): { bound: BoundKey[]; kept: BoundKey[] }
  linkRules(project: Project, mods: { name: string; folder?: Folder }[]): { linked: LinkedRules[]; placed: string[]; removed: string[]; watched: (File | Folder)[] }
  configRoot(): Folder
  events: { Change: { harness: string; native: string; part: 'discovered' | 'messages' | 'status' | 'running' | 'ended' } }
}
type HarnessSession = {
  abort(options?: { task?: string }): void
  compact(options?: { keep?: string }): void
  reload(): void
  callTool(tool: { name: string }, input: JsonValue): JsonValue
}
type Request = { model: string; kind: 'turn' | 'subagent' | 'compaction' | 'other' | 'mod'; input: number; output: number; cacheRead: number; cacheCreation: number; costUsd: number | null; durationMs: number | null }
type HarnessRunning = { native: string; pid: number; startedAt: string; status: ProcessStatus; statusSince?: string; hasBackgroundWork: boolean; waitingFor?: { dialog: string }; cwd: string; title?: string; isHosted: boolean }
type HarnessQuestion = { text: string; choices: { label: string; keys: string }[]; decline: string }
type HeldSession = { native: string; revision: string }
type ChangePage = { changes: { change: SessionChange; place: string | null }[]; requests: (Request & { id: string; task?: string; at: string; cacheCreationHour?: number; isFast?: boolean })[]; places?: string; session: SessionFacts; cursor: string; isRestart: boolean; isLast: boolean }
type SessionFacts = { title: string | null; model: string | null; color: string | null; agentType: string | null; cwd: string | null; forkedFrom: string | null; effort: string | null; metadata: SessionMetadata; goal: string | null }
type Handover = { files: { path: string; offset: number }[]; state: ConversationState; session: SessionFacts; messages: string }
type Release = { plugin: Plugin; repository: string; tag: string; archive: { url: string; sha256: string }; dependencies: { name: string; repository: string; description?: string }[] }
type LaunchIntent = { kind: 'start' | 'resume'; native: string; cwd: string; prompt?: string; title?: string; model?: string; effort?: string; agentType?: string; agent?: { name: string; description: string; color: Color | null; tools: Tool[] | null; settings: AgentSettings }; instructions?: string; permissions?: { deny: string[]; ask: string[] }; telemetry?: { endpoint: string }; parent?: string; forkedFrom?: string; metadata?: JsonValue; color?: string; options?: Record<string, string>; isBackground?: boolean; trial?: { settingsFrom: Folder } }
type LaunchSpec = { program: string; args: string[]; env: Record<string, string>; cwd: string; isDetached?: boolean }
type PluginSource = { type: 'github'; repository: string } | { type: 'folder'; folder: Folder }
type Plugin = { id: string; name: string; version: string; origin: 'builtIn' | 'installed' | 'linked' | 'session'; source: PluginSource | null; folder: Folder | null; project: Project | null; isEnabled: boolean; isAutoUpdated: boolean; errors: string[]; unsatisfied: string[]; options: Record<string, JsonValue> }
type PluginChange =
  | { type: 'install'; source: PluginSource; name?: string }
  | { type: 'install'; name: string; version?: string }
  | { type: 'update' | 'remove' | 'enable' | 'disable' | 'autoUpdate'; plugin: Plugin }
type TextFile = { path: string; text: string }
type SettingChange = { key: string; value: JsonValue; in: 'user' | 'project' | 'local'; project: Project }
type BoundKey = { combo: string; command: string }
type LinkedRules = { mod: string; folder: Folder; rules: { name: string; isGlobal: boolean; text: string }[] }
```

- A harness names every session by its own id, the `native` of each method and `Change`, and `cmod serve` turns it into the session's `SessionId`. `parent` and `forkedFrom` in a launch intent are `SessionId`s, which the harness hands to the new session's cmod plugin.
- `launch` answers the command that starts or resumes the session the intent names, and `cmod serve` runs it: in a herdr-core terminal, under the starting session's terminal when it runs in one, or, with `isDetached`, as a program that exits once its session runs and prints that session's id as its last line. The session starts under the intent's `native`, because `sessions.start` has already answered with it, and a harness that starts it under another id fails the start. `isBackground` asks for a detached command, on a computer without herdr-core.
- `model`, `effort`, and `agentType` reach every harness. `options` holds every other field of the task, which the harness takes or refuses by name. Claude Code takes `compactAt`.
- `fork` writes a copy of the session's conversation, whole or through the message `at` names, under the id `native` names or a new one, and answers the copy's id, which `cmod serve` then launches with `kind: 'resume'`. A start with an `id` and a `fork` passes that id as `native`.
- `sessions` answers every session the harness holds, running or ended, each with a `revision` that changes when its conversation does, as `docker ps --all` lists stopped containers too.
- `changes` answers what happened in one session after the `cursor` of an earlier page, or from its start with `after: null`: each message, each start and end of a turn, a context, and a subagent, each goal, and each usage. The page's `requests` list each request to the model of its changes, with its `id`, its subagent in `task`, the `at` it ran, and the cache tokens written for an hour in `cacheCreationHour` and `isFast` when it ran in the fast mode, which price it. A reply is written as several rows, so the same `id` comes again on a later page with newer counts, and the last one counts. `place` is the harness's own name of a message, null for any other change. `isLast` is false while more pages follow, and `isRestart` is true when the page starts the session again, because the harness no longer reads on from that cursor. `session` is what the conversation says of itself so far.
- `messages` reads single messages of one session again by the `place` that `changes` gave each, in the same order, null for one the harness no longer has. On the first page of a switch, `places` holds one `place` per message in one text, a line each, so a session of a million messages crosses in one string, never a list.
- `state` answers what a conversation resumes from, as the harness holds it, or `null` for a session it does not hold. A page carries no state, because the open turns of subagents make it megabytes. Each page's `session` carries the facts every list needs, with the session's `metadata` (its parent and `isHeadless` among them) and its `goal`.
- A switch to this harness gives the first `changes` of a session a `Handover` as JSON in `after`: the files the conversation is in with the offset each is read to, its `state`, its `SessionFacts`, and one line for each message, `<index in files>:<offset>:<length>:<part>`. `effort` is the effort a person chose. A session still rebuilding is handed over by no one, because its offsets do not match its state.
- `list` answers every process the harness runs now, as `docker ps` does, with the harness's own words already turned into `status`. `cmod serve` keeps that list in memory and reads it again after each `Change`, so no client reads a harness's files. `isHosted` is true for a process the harness hosts itself, such as a Claude Code background session, which `cmod serve` ends only through the harness's `end`, never by signal.
- `carries` names the session whose conversation a process runs under a new id, as the process of a resumed background session does, and `sessionVariable` names the environment variable in which a process of the harness holds the id of its session.
- `end` ends the session's process and answers whether one ended.
- `trial` asks for the command of a throwaway session, as `cmod try` starts one. The harness keeps the login and the model settings of `settingsFrom`, and leaves its own files as they were once the session ends.
- `plugins` answers every plugin the harness holds as `folder` sees them: the ones built into it, the installed ones, the linked checkouts, and the ones only this session loads. `project` is the one project a copy loads in, and `null` means every project. `folder` is `null` for a built-in plugin. `unsatisfied` names each dependency whose version it lacks. `options` holds the person's values, and never a secret.
- `changePlugin` changes one plugin and answers it as it is now, or `null` once it is removed. An `install` names a source, with `name` when the source lists several plugins, or a plugin the harness already knows, with `version` to hold it at one release. `update` puts a plugin held at one release back on its newest one. `autoUpdate` turns its updates on.
- `configurePlugin` sets each option it names, and unsets each one given as `null`.
- `link` loads a checkout as it is in its own folder, in place of the installed release there, and `unlink` puts the release back and answers whether the checkout was linked.
- `validate` answers why the harness refuses the checkout, as a link or as a release, and `null` when it takes it. `test` runs the checkout's tests that use the harness's own test kit.
- `pluginFiles` answers the text of each file the harness needs in a mod's folder, such as its manifest, and for a release its bundled code too. `releaseFiles` answers the text of each file the harness's own marketplace needs to list a mod's release, from its `repository`, `tag`, `archive`, and `dependencies`. `types` answers the API types a mod's code compiles against. Both write nothing.
- `changeSettings` changes the harness's settings for a mod and answers the file of each change, in order. With no changes it puts back every value the mod changed.
- `bindKeys` gives a mod exactly the keys it names, and none with an empty list. `kept` lists each combo that already runs something else, which stays as it is. `hotkeys` answers every combo and the command it runs now.
- `linkRules` makes a project load the rules of exactly the mods it names, which are every mod cmod has a record of and cmod itself, and answers the rules it loads as `linked`, the files it `placed` and `removed`, and the paths it `watched`. The harness finds the copy of each mod that runs, takes `folder` only for a mod a session loads from a folder, and leaves out a mod that is off. It runs no program of the harness's.
- `configRoot` answers the folder that holds the person's own files for the harness.
- A `cmod/HarnessSession` provider acts on the session it runs in, and the session's cmod plugin asks it, so none of these acts waits on the harness's program. A session with no such provider refuses them and names the mod to turn on. `abort` stops the running turn, as Esc does, or the turn of the subagent `task` names. `compact` compacts the conversation, keeping what `keep` names. `reload` reads again whatever the harness can reload in a running session, such as its plugins and skills. `callTool` runs a tool in the session and answers its output, and throws what the tool failed with.
- `cmod serve` ends a call to a harness after 30 s, and a call to `changePlugin`, `link`, `unlink`, `test`, or `types` after 600 s, because those run a program of the harness's.
- A message to the session enters through its cmod plugin, never through the harness's mod: it starts a turn in an idle session and once a turn ends, and reaches a running turn at its next tool call.
- `translate` names one telemetry record as a model request in the terms of OpenTelemetry's GenAI conventions, tokens as counts, and answers `null` for a record that is no request.
- `agent` is the agent the session runs, as [`agents.list()`](mod.md#agents-and-roles-who-an-agent-is-and-what-it-may-do) or the start defines it. `instructions` is composed by `cmod serve`: each of the agent's roles' instructions in the listed order, then the agent's own, or the `default` role's for a session with no agent. It already holds the body of the agent's file, so a harness that reads agent files itself passes on only their frontmatter. `permissions` joins every role's `deny` and `ask` rules. The harness gives both to its program at every launch and resume, so a compaction keeps them: Claude Code takes them as `--append-system-prompt` and the `permissions` of `--settings`. `cmod serve` fills `model` and `effort` from the agent when the start names none.
- `exportSession` writes the session's files to `path`, only what changed after `since` when given, and answers the cursor of the next export. The file's first line is its header, `{"format":"cmod-export","version":2,"harness":"claude-code","session":…,"roots":{…},"cwd":…}`, and `cmod serve` reads only its `format` and `harness`, so it knows which harness imports the file. Each later line names an entry, `{ name, from, length }` with `kind: 'lines'` for lines of a shared history file, and `length` bytes follow it, or `{ name, isRemoved: true }` for a file that went away since `since`. The harness owns everything after the first line. An export with `since` runs on a running session without pausing it: it writes the bytes appended since the cursor for an appended file, the whole file for a file whose modification time or size changed, and looks for the files a transcript names only in the bytes appended since the cursor, which the cursor remembers. `importSession` imports each file of `paths` in order onto this computer, with every path in the session rewritten from the exporting computer's roots to this computer's, the folder the session ran in set to `cwd` when given, a removal deleting its file, and the session placed under `native` with `title` as its name when given. `readExports` imports the files into a temporary folder, indexes them in memory, and answers what `cmod/Sessions` `read` answers for that part and options.
- `cmod/Sessions` `export(session, { to, after?, isAll? })` writes to the path `to` what a resume of the session reads, or with `isAll` every file of the session, and with `after`, a `SessionExport` an earlier export answered, only what changed since it. It answers the new `SessionExport`, `{ session, path, at, cursor }`, and `import({ paths, cwd?, id?, title? })` answers `{ session }` only once it is indexed, so an `open` or `read` right after it finds the session. `cmod serve` finds the harness: the one that runs the session for an export, and the one each file's header names for an import and for `read` with `exports`. A file is read and written on the computer whose `cmod serve` is asked.

## Session

```ts
type Session = SessionCore & { readonly native: HarnessRef }

type ProcessStatus = 'starting' | 'ready' | 'running' | 'waiting' | 'stopped' | 'error'

type SessionProcess = { readonly pid: number; readonly startedAt: string; readonly status: ProcessStatus; readonly statusSince?: string; readonly jobs: readonly SessionJob[]; readonly hasBackgroundWork: boolean }

type SessionJob = { readonly id: string; readonly type: string; readonly status: string; readonly description: string; readonly command?: string; readonly agentType?: string; readonly server?: string; readonly tool?: string; readonly name?: string; readonly startedAt?: string }

type SessionCore = {
  readonly id: SessionId
  readonly agent?: string
  readonly title: string
  readonly color?: string
  readonly project: string
  readonly repository?: string
  readonly repositoryUrl?: string
  readonly root?: string
  readonly pinned?: boolean
  readonly resting?: boolean
  readonly activity?: string
  readonly agentType?: string
  readonly roles: readonly Role[]
  readonly model: string
  readonly effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  readonly profile?: string
  readonly contextPercent?: number
  readonly parent?: SessionId
  readonly startedBy?: SessionId
  readonly openedBy?: string
  readonly isHeadless: boolean
  readonly metadata: Readonly<Record<string, JsonValue>>
  readonly cwd: string
  readonly isRunning: boolean
  readonly startedAt: string
  readonly lastAt: string
  readonly forkedFrom?: SessionId
  readonly visitedAt?: string
  readonly device?: { id: DeviceId; name: string }
  readonly process?: SessionProcess
  readonly waitingFor?: { dialog: string; tool?: string; input?: Record<string, unknown>; question?: string; choices?: string[] }
  readonly lastTurn?: { reason: 'answered' | 'stopped' | 'failed'; at: string; failure?: string; reply?: string }
  readonly openCall?: { tool: string; summary: string }
  readonly task?: BoardThread
  readonly releasePolicy: ReleasePolicy
  context(): Promise<Context>
  contexts(): Promise<Context[]>
  turn(): Promise<Turn | undefined>
  turns(options?: { last?: number }): Promise<Turn[]>
  messages(options?: { after?: string; last?: number }): Promise<Message[]>
  search(text: string, matcher?: Matcher<Message>): AsyncIterable<Message>
  send(message: { type: Prompt | Note; text: string; as?: Person | Session; task?: string; id?: string }): Promise<SendReceipt>
  mail(options?: { id?: MailId; last?: number }): Promise<Mail[]>
  subagents(): Promise<Subagent[]>
  subagent(id: string): Promise<Subagent | undefined>
  settings(system: string): Metadata
  update(changes: { title?: string; color?: string; model?: string; effort?: string; agentType?: string; metadata?: JsonValue | null; repositoryUrl?: string | null; parent?: null; profile?: string }): Promise<void>
  open(): Promise<SessionProcess>
  release(): Promise<void>
  move(options: { to: Device }): Promise<void>
  subscribe(options?: { after?: Sequence }): AsyncIterable<SessionEvent>
  compact(options?: { keep?: string }): Promise<{ runs: 'now' | 'afterTurn' }>
  callTool(call: { name: string; input: Record<string, unknown> }): Promise<ToolResult>
  usage(): Promise<Usage>
  surfaces(): Promise<Surface[]>
  commands(): Promise<CommandInfo[]>
  end(request?: { message?: string }): Promise<void>
  wait(options?: { condition?: WaitCondition[]; heldMs?: number; timeoutMs?: number }): Promise<Session>
  visit(at?: string): Promise<void>
  delete(): Promise<void>
  restart(): Promise<{ runs: 'now' | 'afterTurn' | 'atWake' }>
  reload(): Promise<{ runs: 'now' | 'afterTurn' | 'atWake' }>
}
```

- A mod never learns which harness runs a session. Every session has the same members, and a harness that cannot do one refuses it with an error naming the harness, as `reload` on a harness that cannot reload a running session does.
- `reload` reloads the session's plugins and skills, and `restart` ends the session and resumes it from its record, at once when no turn runs, or once its running turn ends, and they answer which. On a session that sleeps they run nothing and answer `{ runs: 'atWake' }`, because a session loads the current plugins and skills when it wakes, and a reload never wakes it. `restart` is `docker restart`: `cmod serve` stops the process and opens the session again with the agent type, model, and effort its record holds, in a herdr-core terminal that carries every label of the old one, so a Herdr tab keeps its place. It fails for a session that runs in no herdr-core terminal, as one `claude --bg` started or one in another terminal app. A draft the person left in the prompt box is taken out before the restart and put back, unsent, once the session is up again. A command Claude Code refuses fails the call when it runs at once, and lands in the Log when it runs after the turn. A subagent's owner has neither.

- `id` is Claude Code's session id, and a subagent owner's `id` is its subagent's id. `title` is the name the person gave it with `/rename`, or the first line of its first prompt. A resumed or forked session with no name, and a session the mod started in after its first prompt, has an empty `sessions.current.title` until `sessions.list()` reads it. `sessions.current.device` is empty until `sessions.list()` reads the current session from `cmod serve`, which names this computer, and holds from then on.
- `agent` is the session's agent id, `ag_` and 12 letters and digits, which outlives the session id as Cloudflare's `DurableObjectId` outlives an instance: `/clear`, a resume, and a restart keep it, and a fork gets a new one. `sessions.get(agent)`, `cmod sessions <agent>`, and a Board `wake=<agent>` label reach the agent's newest running session, on this computer or on any device `cmod serve` reaches, or its newest one here when none runs. A Board post by any session of the agent a thread's `wake` names wakes no session of that agent. An agent type whose `metadata` says `cmod: { singleInstance: true }` has one agent, whose id its name gives, as Cloudflare's `idFromName` does: every start of that type joins it, and `cmod serve` ends the agent's other running sessions, on this computer and on every device it reaches, with the message `<type> moved to <device>:<folder>`. A resume, `/clear`, a restart, a rename, and a compaction keep the agent where it runs. A fork runs as its source's agent type unless the start names another, and stays a new agent whenever it starts again, and an `asAgent` session ends no session of its agent.
- Outside an agent, only the agent is seen, however many `asAgent` sessions it runs, as Cloudflare lists one Durable Object however many requests run in it. A list has one row for it, the agent's newest session that no `asAgent` started. That row's `isRunning` is true while any of the agent's sessions runs, its `lastAt` is their newest activity, and its `process.hasBackgroundWork` is true while an `asAgent` session works. A `Change` of an `asAgent` session reaches the agent's own sessions and a listener whose matcher names that session, and every other listener hears a `status` change of the agent's row. Mail to an `asAgent` session from outside the agent reaches the agent, and `abort` and `end` of the agent reach its `asAgent` sessions too. `sessions.get(id)` of an `asAgent` session answers that session, and its `instance` names the agent's session.
- `color` is the color the person last picked with `/color`, such as `cyan`, and is absent when they never picked one or reset it with `/color default`. A subagent's owner has none. `sessions.current.color` follows each `/color` the person runs, and a resumed session's color holds from the mod's start, as `title` does.
- `project` is the project the session works in, and `cwd` is its working folder. For the current session both follow `/cd`, and `cwd` follows a `cd` in a Bash or PowerShell call. A session that starts again, after a restart or an end, starts in the folder it was started in or the one its last `/cd` took it to, never one a shell command moved to.
- `repository` is the repository the session works in, as GitHub names one: `host/owner/name` of the `origin` remote of the checkout its folder is in, lowercase, with `.git` dropped, so `git@github.com:Alice/Dent.git` and `https://github.com/alice/dent` both give `github.com/alice/dent`. `root` is the folder the session's checkout starts in, as `git rev-parse --show-toplevel` names it, a worktree's own folder for a worktree, so a program can move a session's paths onto another computer's checkout. `repositoryUrl` is the remote URL the key came from, as `git config` holds it, with any user and password of an `https:` URL removed and the `git@` of an ssh URL kept, such as `git@github.com:Alice/Dent.git`, which a program clones. Both are absent for a session whose folder has never been in a checkout with an `origin` remote, and `project` stays the folder the session ran in. `cmod serve` reads the session's folder again after each index update, one lookup per folder in the background, through a cache that holds a folder that named a repository for 15 minutes and one that named none for 60 seconds, and writes each session's key as its own lookup settles, so indexing, `list`, and `search` never wait on Git and a Git that never answers holds only its own folder. A folder macOS guards with a privacy prompt, which is `~/Desktop`, `~/Documents`, `~/Downloads`, `~/Library/Mobile Documents`, `/Volumes`, `/home`, `~/Library/Containers`, `~/Library/Group Containers`, and `~/.Trash` on macOS, gets no Git, no `realpath`, and no file check from `cmod serve`, because nobody answers the prompt for a launchd service. The session's own cmod plugin reads its folder instead, in the background after it registers and at each folder change, as one `git rev-parse --is-inside-work-tree --is-bare-repository`, one `git config --get remote.origin.url`, and one `git rev-parse --show-toplevel` through `$.process.run`, and sends the URL and the top level with its next `$/status`, which `cmod serve` keys through the same `repositoryOf`. A session whose Git answers nothing registers at once and keeps its last key. `cmod serve` keeps every key in `mail.sqlite`'s `repositories` table before it writes the index, and copies the table into the index at each start, so a key from `update` or from a folder that is gone survives an index rebuild. A folder in another repository moves the session to it. A folder that names no repository keeps the session's last `repository` and `repositoryUrl`, so a session keeps both after its folder moved or was deleted. A folder that is gone takes its repository's key only when Git confirms the path: the repository its nearest existing folder is in lists it as a worktree marked `prunable`, or tracks files under it. A nested clone the parent ignores is neither, so it gets none. `list` and `search` scoped to a project folder use the cached repository of that folder, and until its lookup settles, or for a guarded folder, the repository of the sessions already keyed in it. They keep every session whose `repository` equals it, plus every session that ran in that folder, and for a folder outside any repository only the sessions of that folder.
- `agentType` is the name of the agent the session runs, such as `Explore` for a subagent's owner, or the agent a session started with `claude --agent` runs. A plain session has none. `agents.get(name, project)` answers the `Agent` of a name cmod defines.
- `profile` is the folder of the profile the session runs on, under the home folder, such as `.claude/profiles/next` for Claude Code. A session on the usual profile has none. The harness's mod tells it with `update({ profile })`. cmod then starts, resumes, and restarts the session on it, starts each session it starts on it, and reads the person's roles and agents from `.agents` in that folder. A computer without the folder refuses the session by name.
- `roles` is the session's roles, in the order its agent lists them, or the `default` role for a session with no agent, as `cmod serve` read them from `~/.agents/roles/` and the project's `.agents/roles/`. A subagent's owner has none.
- `settings(system)` answers the session's settings for one system: the keys that mod declares, joined from the `default` role, then each role, then the agent's own file, as [agents and roles](mod.md#agents-and-roles-who-an-agent-is-and-what-it-may-do) says. It answers `{}` for a system none of them names. A single-instance agent sets `singleInstance: true`.
- `model` is the model the session runs on. `startedAt` and `lastAt` are ISO times. `lastAt` is the time of the last thing said or done in the session: its newest message or tool call. A row the harness writes for itself, such as an attachment, does not move it.
- `effort` is the effort level the session was launched with, from the `sessions.start` or `cmod sessions start` that launched it, and is absent for a session nobody launched through cmod. `sessions.start` takes every other launch field the harness reads in `options`, as strings, such as `{ compactAt: '300000' }`.
- `task` is the Board task its agent holds a claim on, newest claim first, whether the session was started for it with `sessions.start({ task })` or its agent claimed it with `cmod board tasks claim`, and without a claim the task the session was started for. It is read through the Board as a `BoardThread` of its first post and its newest reply, so its status and claim are the Board's, and `cmod board read` gives the whole thread. Only the agent's own session shows a claim, a branch shows none, and a lapsed claim is no claim. A session with neither has none.
- `native` names the session to its harness: `native.harness` is the program the session runs in, `claude-code` for every Claude Code session, and `native.id` the harness's own id for it ([Ids](#ids)). A sessions provider names the harness of each session it lists.
- `parent` names the session that started this one, through `sessions.start({ parent })` or `cmod sessions start`, or by a process of its own, such as a `claude -p` an agent runs to test something or a command of its schedule. `cmod serve` finds it, with mods on or off: the processes above the new one, then the session the new process carries in the environment variable its harness's adapter names, as OpenTelemetry carries a trace in `TRACEPARENT`, so a `tmux new-session` or `tuistory launch` an agent runs counts too, while that agent still runs. `cmod serve` keeps it in the session's record, from the moment a start is asked, so a session whose start failed names it too, and it moves with the session to another device. A session the person started from a terminal has none, even one whose terminal inherited an agent's environment: a `claude` typed into an interactive shell, one started with `-i`, or with no command and a terminal on its input and error, names no parent.
- `startedBy` names the session whose process ran the start, through `cmod sessions start`, `sessions.start`, or any command or program a session's process ran, and `cmod serve` keeps it even when `--parent` names another session as the parent. A session no session started, one a person started in a shell or an app started for them, has none.
- `openedBy` is the `callId` of the Agent call that started the session, as a subagent's `openedBy` is. A session no Agent call started, one a person, `cmod sessions start`, or `sessions.start` started, has none.
- `isHeadless` is true for a session Claude Code started with no person at its prompt, a `claude -p` run or the Claude Agent SDK, as Claude Code's `isInteractive` says at the session's start. Such a session takes no mail that wakes it, and the cmod plugin leaves its background Agent calls to Claude Code.
- `metadata` holds one JSON value per mod, under the mod's name, as VS Code's `NotebookDocument.metadata` holds one entry per tool. A mod sets only its own entry, with `update({ metadata })`, and reads every mod's. A session has none until a mod sets one. `harness`, `isHeadless`, and `metadata` come from the newest metadata row of the session's transcript, which the cmod plugin writes at every session's first start, a fork's included, so a resumed session, or one moved to another computer, reads them as it left them.
- `forkedFrom` names the session a `/branch` or a fork copied it from, and for a subagent's owner the session that forked it. A fork `sessions.start({ fork, parent })` starts names this session as both its `forkedFrom` and its `parent`.
- `visitedAt` is when the person last opened the session's reply, in an app or a mod that calls `visit`, as an ISO time. A reply after it is unread. A session nobody visited has none.
- `isRunning` is true while the session is open in a Claude Code window, and for a subagent's owner while its subagent runs.
- `device` is the computer the session runs on, its `id` and `name` as `device.read()` answers them ([mod.md](mod.md#device-the-computer-the-session-runs-on)). A listed session's is the one its sessions provider names ([Sessions providers](#sessions-providers)). A session of a computer without a machine id has none, and so does a subagent's `owner`. `sessions.get(subagent.id)` reads a background subagent's session with the device its store names.
- `process` is the harness process the session runs in, as every harness answers it: its `pid`, when it started as an ISO time (`startedAt`), its `status`, when the status last changed (`statusSince`), its `jobs`, and `hasBackgroundWork`. An ended session, a session whose harness records no start, and a subagent's `owner` have none. `status` is `starting` before the process says anything, `running` while a turn runs and from the moment cmod hands the session a prompt, at its start or by mail, until a turn ends after it, `waiting` while a dialog waits on the person, one before its first turn too, and `ready` between turns, and the process is `stopped` or `error` once it ends. `hasBackgroundWork` is true while a command a stopped turn left runs in the session's terminal, and while one of its background tasks has no `closedAt`. A `ready` process with no background work can be released. Its `id` is `<pid>@<startedAt>`, a `ProcessId`, `runner` is `{ kind: 'terminal', terminal }` for a process that runs in a terminal and `{ kind: 'detached' }` for any other, and `isOwned` is true for a process cmod opened, which [release](#release-an-idle-process) reaches, and false for one a person started in their own terminal.
- `jobs` is the session's background work as a shell's job table lists it, apart from the agent's own turn: each job's `id`, `type` (`shell`, `subagent`, `monitor`, `workflow`, or the raw type Claude Code names), `status`, and `description`, with `command` for a shell, `agentType` for a subagent, `server` and `tool` for a monitor or MCP task, `name` for a workflow, and `startedAt` for a subagent. The cmod plugin keeps the list from Claude Code's `background_tasks`: each Stop or SubagentStop replaces the jobs of that agent, and a `<task-notification>` that names a job's `id` removes it. A background subagent the cmod plugin tracks is a job of type `subagent`. cmod's own background watchers run in `cmod serve`, not in the session, and are no job. `hasBackgroundWork` is true while `jobs` is not empty.
- A harness maps its own words into `process.status` before `cmod serve` hears them, so no client reads them. Claude Code's `busy` is `running`, `waiting` is `waiting`, `idle` is `ready`, and `shell`, a command a stopped turn left running, is `running` with `hasBackgroundWork`, and `ready` with it once the cmod plugin hears the turn end.
- `waitingFor` is what a `waiting` session waits on. `dialog` is Claude Code's name for it, such as `permission prompt`, `input needed`, or `dialog open`. A permission prompt for a tool call adds the call's `tool` and `input`, and an `AskUserQuestion` call adds its first `question`. A question on the screen of a session in a herdr-core terminal adds its `question` and the words of each of its `choices`, as its harness's `question(screen)` reads them: the `text`, each choice's `label` and the `keys` that pick it, and the `decline` keys that turn it down. A session that asks before its first turn, which nothing has listed yet, is `waiting` with the `dialog` `a question at its start`. `cmod serve` reads its terminal every 10 seconds, and reads a `waiting` session's question before it tells the change, so the session that started the work hears of one wait.
- `cmod/Sessions` `answer(session, { question, choice })` presses the keys of one of the `choices`, counted from 0, and `answer(session, { question, text })` presses `decline` and sends the session the `text` as the person's message. It reads the screen again first, and presses no key when the screen shows no question or another one than `question`.
- `activity` is what the session's terminal reports it does while its status is `running`, as the message of an OSC 7501 working report, such as `Printing hc-events`. It is absent when the terminal reports none. A terminal's working, idle, and done reports also set `process.status` when they are newer than the harness's own `statusSince`, and a permission dialog the terminal reports sets nothing.
- `contextPercent` is how full the session's context window is, in percent, from its `usage()` after each turn. A session before its first answer has none.
- `lastTurn` is how the session's last main turn ended, as its cmod plugin hears it: `answered`, `stopped` when the person stopped it with Esc or an app's `abort`, or `failed` with the `failure` text Claude Code gave, and `at`, the ISO time it ended. An `answered` turn adds `reply`, the first line of Claude's last answer in it. A running session no cmod plugin holds takes it from its transcript: `answered`, with `reply`, once its last main turn ended. A turn stopped with Esc has no ending in its transcript until the next prompt, so only the cmod plugin's hooks hear it. A running turn and an ended session have none.
- `openCall` is the tool call the session's main agent runs now, as its cmod plugin hears it: its `tool`, such as `Bash`, and `summary`, the first line of its command, file, pattern, URL, query, question, description, or prompt. It goes away once the call returns. A `ready` session, a session between calls, and an ended session have none.
- `restore` is present on a session `cmod serve` keeps open and finds running nowhere: `cmod serve` brings it back at its next start, or when the session it is `pausedWith` registers. `continuesTurn` is true when its turn was open when it was lost, and its return continues that turn, so a list shows it working, not done. `pausedWith` names the parent whose end paused it, as a task. A running session, a released one, and one that ended on purpose have none.
- `end` is present in the data `cmod/Sessions` answers for a session that runs nowhere and that `cmod serve` kept: why it stopped running, as `reason`, `at` when, `by` the mod or command that asked for it, the `message` an `end({ message })` gave, and `exitCode` and `signal` of its process, each `null` when cmod does not know. The `reason` is `quit` when the person quit inside Claude Code with `/exit`, ctrl+c, ctrl+d, logout, `/clear`, or `/resume`, `end` when cmod ended it through `end`, `cmod sessions end`, `cmod task stop`, or a parent's `delete`, `release` when `release` or `cmod sessions release` released it, `idle` when the release policy released it, `lost` when its process went away while `cmod serve` ran and nobody asked through cmod, such as a closed terminal, a crash, or a kill, and `shutdown` when its process went away while `cmod serve` did not run, as a restart, a shutdown, or a logout does. Read `quit` and `end` as done, `release` and `idle` as asleep, and `lost` and `shutdown` as interrupted. The first end of a run is the one kept, so the `$/sessionEnd` that follows a cmod end never turns it into `quit`, and the session registering again clears it.
- `cmod/Sessions` tells a `Change` of `part: 'status'` whenever a session's `process.status`, `process.jobs`, `process.hasBackgroundWork`, `waitingFor`, `contextPercent`, `lastTurn`, or `openCall` changes, and one of `part: 'title'` when the name Claude Code records for a running session changes.
- A `Change` carries what changed, as a Kubernetes watch event carries its object, to a listener whose matcher names its part. A `running`, `title`, `metadata`, `visit`, `indexed`, or `release` Change carries `data`, the session as `get` answers it at that moment. A `release` Change comes when `update({ release })` changes the session's release policy, and only to a listener whose matcher names `release`. A `status` Change carries `status`, only `process`, `waitingFor`, `contextPercent`, `lastTurn`, and `openCall`, so a listener replaces those five fields and drops any `status` leaves out. `deleted` says the session is gone, and `messages`, `tasks`, `goal`, and `mail` change no field of the session, so they carry neither. So a listener that shows sessions lists them once at its start, listens to the parts of every field it shows, `indexed` for the `title` and `lastAt` an index pass changes, applies each payload with no `get`, and lists again only when `Session.subscribe` says it missed changes. A program lists and listens in one step with `connect().listen`'s `initial` ([dependencies.md](dependencies.md)), so it never lists separately. A Change with no payload, from an older `cmod serve` or for a session the index no longer finds, means `get`. `cmod serve` builds each payload once, only while some listener names that part.

### Release an idle process

A session's Claude Code process stays alive after its work ends and holds memory. `cmod serve` ends the process of a session it opened once the session has been idle long enough, and starts it again the moment someone opens or messages the session, as T3 Code's `ProviderSessionManager` releases the provider sessions it started. A process a person started in their own terminal is never ended by the policy: `process.isOwned` is false for it.

- `open()` answers the session's live process. A session that ended resumes first, with its model and the `settings` it started with, and the new process is `isOwned`. It fails for a session no transcript of this computer names.
- `move({ to })` moves the session to the device `to`, as the same session, as `cmod sessions move` does, through the mod that provides `cmod/Move`, anyhost, which takes the session's files from its device, or from a backup when that device is off. With no mod that provides `cmod/Move` it rejects with `No mod provides cmod/Move, so cmod cannot move session <id>. anyhost moves sessions between your devices.`
- `release()` answers once cmod records the release. cmod then ends the process of a session it opened once its `status` is `ready`, no pane of the Workspace shows it, and it holds no text a person has not sent. It records the `end` `release` when the process stops, or `idle` when the release policy stops it. A prompt sent to the session or typed in it before then cancels it. Closing the last pane that shows a session archives it, which ends it. It fails for a process `isOwned` says is not cmod's.
- `releasePolicy` says when `cmod serve` releases the session by itself: `idleAfterMs` is how long the process stays `ready` with no open, send, or show before release, or `'never'`, `holdWhileShownMs` is how long after an app last showed the session its process stays, or `false` for no hold, `maxBackgroundHoldMs` is how long a `ready` process with `hasBackgroundWork` stays, and `restingAfterMs` is how long a resting session stays after it was last shown or ready. It never releases a `running` or `waiting` process, a pinned session, or a session whose prompt box holds text.
- The policy is four options of the cmod plugin, the same for every session, which `/config` and `cmod options set cmod <option> <value>` set: `releaseIdleAfter` (`24h`, or `never`), `releaseHoldWhileShown` (`90s`, or `off`), `releaseMaxBackgroundHold` (`4h`), and `releaseRestingAfter` (`5m`). Each is a duration such as `30s`, `5m`, or `24h`. `cmod serve` reads them every 30 seconds.
- `update({ parent: null })` clears the session's parent, so it leaves its starter's tasks and mails the starter no more, and `sessions` lists it with none, whether or not it runs.
- `update({ repositoryUrl })` sets the `repository` and `repositoryUrl` of a session that has none, from any remote URL. `update({ repositoryUrl: null })` clears them when the session's folder no longer names that repository, and the folder's own key, when it names one, takes their place, so a wrong import can be undone. It rejects a key the folder names with the error below, and for a folder macOS guards it counts the key the session's own cmod plugin read as the folder's. It rejects a session that has a repository with `Session <id> already belongs to <repository>, which its folder names, so cmod sessions update leaves it.`, because the folder stays the source of truth. `cmod serve` of the computer that holds the session's index keeps it.
- `cmod/Sessions` `repository(folder)` answers `{ repository, repositoryUrl, root }` for any folder, a gone one included, or `null` when the folder names no repository and macOS does not guard it. A folder macOS guards answers `isGuarded: true`, beside any key the sessions already keyed there name, so a program skips its own Git and file reads there with cmod's list, under the same cache, and for a guarded folder or one not looked up yet from the sessions already keyed there, so a program learns a folder's repository before any session runs there.
- `update({ pinned, resting })` marks the session's agent, as `true` or `false`, and the session reads them as `pinned` and `resting`. A pinned session never releases. A resting session is one the person snoozed, settled, or archived in an app, and it releases `restingAfterMs` after it was last shown or ready. The `cmod serve` of the computer that runs the session keeps the marks, never the transcript.

```ts
const session = await sessions.get(id)
await session.update({ pinned: true })
const { isOwned } = await session.open()
```

### What brings a session back

A restart is nobody's decision to end a session, so `cmod serve` keeps each session its cmod plugin registered, and brings it back as T3 Code's restart recovery does. Only a deliberate end keeps it closed: `end`, `release`, the release policy, or the person leaving Claude Code, which the cmod plugin tells as `$/sessionEnd` with a reason other than `other`. Each records its `end` and keeps the row, and `delete` removes it. A `claude -p` run is never kept.

- At each start, `cmod serve` records the `end` `shutdown` for every kept session that has none and runs nowhere, and opens each of them and each other `shutdown` one, one at a time. It opens no session whose `end` is `quit`, `end`, `release`, `idle`, or `lost`. A session whose turn was open resumes with a prompt that says its last turn was cut short, and an idle one opens with none. After three such prompts in five minutes it opens with none.
- A session lost while `cmod serve` keeps running, as with a closed terminal or a crash, records the `end` `lost` after 60 seconds, and cmod opens it no more by itself. Its task wakes the session that started it with the status `lost` and `Its session's process went away before it answered, and nobody ended it. Message it to resume it.`, and a message to the child resumes the task. A task whose child has a `restore` never wakes, so a `shutdown` child wakes nobody.
- Ending a parent pauses each of its tasks as one job: the task keeps its status, its child's process ends, and the child's `restore` names the parent in `pausedWith`. A child that works first finishes its turn, and its background work for as long as `releaseMaxBackgroundHold` holds an idle session, and then ends with the reason `release`. A message to it in that time drops the end, and the parent registering again first means it never stops. The parent registering again reopens each of them, the running one with the prompt that continues its turn. Deleting the ended parent ends them for good.
- `cmod sessions send` and `open` to a session being restored wait for it, so no second copy starts.

### Follow a session with `subscribe`

`subscribe()` yields one ordered stream of a session's changes that an app can resume after a reconnect, as T3 Code's `subscribeThread({ afterSequence })` does, so an app polls nothing.

- The first event is `{ kind: 'snapshot', sequence, session }`: the session as it reads now. Each later event is `{ kind: 'change', sequence, part }`: `part` says what changed, one of `visit`, `running`, `tasks`, `goal`, `status`, `title`, `metadata`, `deleted`, `messages`, `indexed`, and `mail`, and the app reads that part again. A `status` change also carries `status`, the new `process`, `waitingFor`, `contextPercent`, `lastTurn`, `openCall`, and `activity`, each as the same field of `Session` reads it, and a field with no value is absent. So the app reads the session again only when `status` is absent, as it is on a change `subscribe` catches up on after a reconnect.
- `sequence` is a `Sequence`, written `<epoch>:<n>`. The epoch names one run of `cmod serve`, and `n` counts the session's changes from 1. Keep the `sequence` of the last event you handled.
- `subscribe({ after })` with the `sequence` you kept yields only the changes after it, with no snapshot, when `cmod serve` still holds all of them: it keeps the last 256 changes of each session. An `after` from another epoch, which a restarted `cmod serve` makes, or older than those 256, yields a new snapshot.
- A change `cmod serve` tells between the moment `subscribe` starts listening and the moment it answers is yielded once, and none is lost or repeated. Ending the loop removes the listener.
- `subscribe` hears the changes of the `cmod serve` that holds the session, on this computer or on another of your devices. A session that no sessions provider holds fails it with `no session <id> on any of your devices.`.

```ts
let after: Sequence | undefined
for await (const event of session.subscribe(after === undefined ? {} : { after })) {
  after = event.sequence
  if (event.kind === 'snapshot') draw(event.session)
  else if (event.status !== undefined) drawStatus(event.status)
  else await refresh(event.part)
}
```

### Wait for a status with `wait`

`wait()` resolves once the session's process reaches a status you name, as `docker wait` resolves once a container stops, so an app that moves a session once it settles idle polls nothing.

- `condition` lists the statuses to wait for, each a `process.status` (`starting`, `ready`, `running`, `waiting`, `stopped`, or `error`) or `ended`, which means the session runs no process (`isRunning: false`). It is `['ended']` when left out, as `docker wait` waits for a container that is no longer running.
- `heldMs` is how long the condition must hold with no break before `wait` resolves, `0` when left out. A status that changes before `heldMs` passes starts the count again at the next one that holds.
- `timeoutMs` is how long `wait` waits at most. When it passes, `wait` rejects with `<mod>: session <id> did not reach <condition> within <timeoutMs> ms, and its status is <status>.`
- `wait` rejects with `<mod>: session <id> ended before it reached <condition>.` when the session ends and `ended` is not in the condition.
- It resolves with the session as read when the condition held. It listens to the session's changes as `subscribe` does and reads the session once per change, and it sets only the `heldMs` and `timeoutMs` timers, so it polls nothing.

```ts
const settled = await session.wait({ condition: ['ready'], heldMs: 30_000, timeoutMs: 600_000 })
await settled.end({ message: 'Moved to devbox' })
```

### Read a record

- `subagents()` answers the subagents the session started, and `subagent(id)` one of them. `sessions.current` follows the session the mod runs in, so a listener added on it in `setup` keeps hearing across `/clear`, `/resume`, and a fork. Each subagent's `owner` reads like any session.
- `context` answers the context it is in now, and `contexts` all of them in order. A context's `turns()` answers its own.
- `turn` answers the turn running now, and nothing between turns. `turns` answers its turns in order, `last` keeping that many from the end. A turn's `messages()` answers its own.
- `messages` answers its messages in order, those of its subagents left out. `last` keeps that many from the end, and `after` starts after a message's `id`.
- `search` yields its messages that best match `text`, the way `sessions.search` does. A subagent's, a context's, and a turn's `search` find only their own.

```ts
const [last] = await sessions.current.turns({ last: 1 })
const calls = (await last?.messages() ?? []).filter((message) => message.type === ToolCall)
const explorers = (await sessions.current.subagents()).filter((subagent) => subagent.owner.agentType === 'Explore')
```

A session that has ended keeps its record, so every read works on it.

`sessions.current` adds two members for the rows Claude Code draws, `scrollTo(message, options?)` and `caption(toolCall, text)` ([ui.md](ui.md#the-conversation-s-rows)).

### Listen to a record

```ts
part.on<Event>(listener: (payload, time: { deadline: number; signal: AbortSignal }) => unknown, options?: { timeoutMs?: number }): Subscription
part.on<Event>(matcher: Matcher<payload>, listener, options?): Subscription
```

Each event has its own method, such as `onReply` or `onSubagentStart`, which runs `listener` for each new message, turn, context, subagent, or usage change, as it happens. `sessions.current`, `sessions.current.agents`, a subagent, a subagent's owner, a context, and a turn each have every `on` method, and each hears what happens inside it: an event reaches the part it happens in and every part above it.

A mod hears only the session it runs in, as a VS Code extension hears only its own window. A listed session has no `on` method, and a listener on a part of another session, such as a subagent's owner or a turn read from another session, throws `<mod>: onReply works only in a mod's own session.`, as every listener of a `cmod run` script does. A subagent's own `onSubagentEnd` still hears it end, because the subagent belongs to this session.

A session is one agent: the conversation's main agent, or the agent doing a subagent's work. An event runs up one chain:

```
Turn ──> Context ──> Session ──> that session's Subagent ──> each Subagent above
```

So:
- `sessions.current.onToolCall(…)` hears the main agent's tool calls only.
- `sessions.current.agents.onToolCall(…)` hears every agent's in the session, the main agent's and each subagent's, as a Claude Code hook does. Each payload's `task` names the subagent and is absent for the main agent, so `agents.beforePrompt({ task: /./ }, …)` hears only subagents. `agents` has every `on` and `before` method, `beforeSessionStart` included, which hears each subagent's compaction with the subagent in `task`, and its note reaches that subagent's window, and `search`.
- `subagent.onMessage(…)` hears every message of the subagent's owner and of the subagents it started, and `subagent.owner.onMessage(…)` hears the owner's alone.
- `turn.onReply(…)` hears the replies of that turn only.

A turn or a context that has ended takes no listener: its methods throw `<mod>: turn <id> has ended, so its onReply never fires. Listen on its Session.`

| Method | The listener gets | It happens in |
| --- | --- | --- |
| `onMessage` | Every new message. | Its turn |
| `onPrompt`, `onNote`, `onReply`, `onToolCall`, `onToolResult`, `onSkill`, `onInstructionFile`, `onAttachedFile`, `onNotice` | Each new message of that type. | Its turn |
| `onTurnStart`, `onTurnEnd` | The `Turn` that started or ended. | Its context |
| `onContextStart`, `onContextEnd` | The `Context` that started or ended. | The session |
| `onSubagentStart`, `onSubagentEnd` | The `Subagent` that started or ended. | Its parent subagent, or the session |
| `onUsageChange` | The session's new `Usage`. | The session |

The events arrive as Claude Code writes them.

A matcher keeps the payloads it matches. It is a partial copy of the payload: a key it names must match, and a key it leaves out matches anything. A string matches the same string, a `RegExp` matches the text it tests true on, and a list matches any one of its items. A key the payload lacks matches nothing.

```ts
import { sessions } from '../node_modules/@cmodjs/core/mod.js'

sessions.current.onToolCall({ name: /^(Edit|Write)$/ }, (call) => void (mod.state.session.edits += 1))
sessions.current.onSubagentStart({ owner: { agentType: 'Explore' } }, (subagent) => mod.log(`Exploring: ${subagent.title}`))
```

A listener that throws shows the error toast `The <method> listener failed`, such as `The onReply listener failed`. `remove()` on the `Subscription` stops the listener.

### Give a listener time

A listener gets 10 seconds. `timeoutMs` changes that, a whole number above 0 and at most `600000`. The second argument a listener gets is its `deadline`, the time it ends as `Date.now()` counts, and a `signal` that aborts then, or as soon as the person cancels the work the listener runs for, as Esc does during a tool call, so a slow call such as `http.fetch` can stop with it. Time a listener spends waiting on a call, such as `process.run`, never counts against the 10 seconds Claude Code gives a hook's own code, so a listener that waits can use its whole `timeoutMs`:

```ts
sessions.current.onTurnEnd(async (turn, { signal }) => {
  await http.fetch('https://hooks.example.com/turn', { method: 'POST', body: turn.answer ?? '', signal })
}, { timeoutMs: 30_000 })
```

A cancel stops the listener quietly. Claude Code stops the programs its `process.run` and `process.spawn` calls started, cmod goes on without its answer, and nothing it throws shows a toast.

An `on` listener that passes its time stops quietly. A `before` listener that passes its time shows the error toast, and what was about to happen goes on as it was. With `onFailure: 'refuse'`, a `before` listener that throws or passes its time refuses instead, with the error as the reason, for a gate that must hold even when it breaks. The gate holds when Claude Code stops the mod's hook too, as it does when the listener's own code runs past 10 seconds without waiting on a call, and the toast `Claude Code stopped its <hook> hook` says so. A `beforePermissionRequest` listener always refuses when it fails.

### Change what happens

```ts
part.before<Event>(listener: (payload, time) => Answer | void, options?: { timeoutMs?: number; onFailure?: 'pass' | 'refuse' }): Subscription
part.before<Event>(matcher: Matcher<payload>, listener, options?): Subscription
```

Each `before` method, such as `beforeToolCall`, runs `listener` just before something happens, and its answer changes or refuses it. Returning nothing lets it happen as it was. Each part that has `on` methods has every `before` method, and hears what is about to happen inside it, the way `on` methods do.

Every listener may await a cmod call, such as `sessions.get`, `sessions.start`, `board.post`, a provider's `ask`, or `turn.messages()`. The cmod plugin asks each listener outside its own call to the mod and takes the answer as a reply, as VS Code's extension host takes the reply to a request, so Claude Code never skips a call the listener awaits. When the person presses Esc, or the listener passes its `timeoutMs`, the cmod plugin cancels it, as LSP's `$/cancelRequest` does: its `signal` aborts and its answer counts as no answer.

| Method | The listener can answer | Covers |
| --- | --- | --- |
| `beforePrompt` | `{ text?, note?, title? }` or `{ refuse }` | A typed prompt, a mod's prompt, a command Claude Code sends as a prompt, such as a project's `/review`, and a message from another session. `note` reaches Claude beside a typed or a mod's prompt, and `title` names the session. A subagent's first prompt reaches `beforePrompt` as the subagent starts, where `note` is the only answer and the subagent reads it before its first step. To keep a subagent from starting, refuse it in `beforeSubagentStart`. A built-in command such as `/model` is never a prompt: `commands.beforeRun` hears every command ([mod.md](mod.md#commands-slash-commands)). |
| `beforeNote` | `{ text }` | A note any mod or Claude Code adds |
| `beforeSkill` | `{ text }` | A Skill as Claude Code loads it |
| `beforeInstructionFile` | `{ text }` or `{ refuse }` | A `CLAUDE.md` file as Claude Code reads it. `refuse` leaves it out |
| `beforeAttachedFile` | `{ text }` or `{ refuse }` | A file Claude Code attaches by itself, such as one the person mentions with `@` or one it puts back after a compaction. `text` replaces what Claude reads, and `refuse` leaves it out |
| `beforeReply`, `beforeNotice` | `{ text }` | The text the transcript keeps |
| `beforeToolResult` | `{ output?, isError?, note? }` | The result, after the tool ran. Here `output` is what the tool answered Claude Code, such as `{ stdout, stderr }` for Bash, and an `output` answer replaces it in the same shape, `note` adds text beside it, and `isError: true` makes Claude read it as a failure, with the note as the reason. A failed call takes only a note |
| `beforeToolCall` | `{ input?, note? }`, `{ result, note? }`, or `{ refuse }` | A tool call. `result` answers it without running the tool, in the shape the tool answers Claude Code, as `beforeToolResult`'s `output` is, such as `{ status: 'async_launched', agentId, description, prompt, outputFile }` for a background Agent call, and text for a tool with no output schema. Claude Code refuses a `result` in another shape. `note` reaches Claude with the call's result |
| `beforeSubagentStart` | `{ prompt?, title?, owner?: { agentType?, model?, cwd? }, isAsync? }` or `{ refuse }` | A subagent Claude is about to start with the Agent tool, or a session `sessions.start` starts with this session as its `parent`. `prompt` and `title` replace what Claude or the caller wrote, `owner` picks the agent that does it, its model, and its folder, and `isAsync` runs it while Claude goes on. A workflow's agent takes only `refuse` |
| `beforeTurnEnd` | `{ note }` or `{ refuse }` | The agent about to stop. `refuse` tells it it may not stop yet, and it reads the reason as an error. `note` gives it new information, which it reads at once and keeps working. On `task.owner`, it is the task about to hand back its answer |
| `beforeOffer` | `{ refuse }` | A tool, a Skill, or an agent type Claude Code is about to offer an agent. The `Offer` names its `kind`, `'tool'`, `'skill'`, or `'agentType'`, its `name`, and the `task` and `agentType` of the agent it is offered to. `refuse` keeps it from that agent: a tool leaves the agent's tool list, a Skill leaves its Skill listing and a call of it is refused with the reason, and an agent type leaves the agent listing and a start of it is refused with the reason. There is no `onOffer` |
| `beforeContextEnd` | `{ summary }` or `{ refuse }` | A compaction about to start. `summary` is the text the new context starts with, which Claude reads as one prompt, in place of the summary Claude Code's model would write, so no model runs. `refuse` keeps the context, whatever another mod answered. When several mods answer `summary`, the last one asked stands |

```ts
sessions.current.beforeToolCall({ name: 'Bash', input: { command: /\brm -rf\b/ } }, () => ({ refuse: 'Delete files one at a time.' }))
sessions.current.beforeSubagentStart({ owner: { agentType: 'Explore' } }, () => ({ owner: { model: 'haiku' } }))
sessions.current.beforeTurnEnd(async () => ((await testsPass()) ? undefined : { refuse: 'The tests fail. Fix them before you stop.' }))
```

When several listeners answer, each sees what the one before it changed, and the first `refuse` or `result` decides.

Claude Code decides when it offers, so `beforeOffer` hears each offer at these points:

- A tool is offered once to each agent before its first request, and Claude Code asks for the list again only after `invalidateOffers`. A tool refused at an offer stays out of that agent's tool list, and a call of any tool `beforeOffer` refuses is refused with the reason.
- Without `breakPromptCache`, a change of `beforeOffer`'s answers reaches an agent's tool list only at its next new thread or compaction, so a tool refused later stays listed, and ToolSearch finds it, until then.
- A Skill is offered with each Skill listing Claude Code sends an agent, and again at each call of it. Claude Code never takes back a listing it sent, so a Skill offered before a refusal stays in the agent's context, and the refusal at the call holds it.
- An agent type is offered in the agent listing, which Claude Code builds with no asking agent, so that offer carries no `task`, and again at each start, with the agent that starts it as `task`.

```ts
sessions.current.beforeOffer({ kind: 'tool', name: /^(Edit|Write)$/ }, () => ({ refuse: 'This session plans, so it changes no file.' }))
```

`sessions.current.waitUntil(promise)` keeps the session's process while the promise is pending, as `waitUntil` keeps a Cloudflare Durable Object alive: `cmod serve` counts it as background work, which the `maxBackgroundHoldMs` of the release policy bounds, and the session releases by the usual rules once the promise settles or rejects. A mod that runs its own timer for the session holds it with the timer's promise.

```ts
sessions.current.waitUntil(afterDelay(10 * 60_000, () => sessions.current.end()))
```

`sessions.current.isActive` says whether a person is looking at the session now, as VS Code's `window.state.active` does for a window, and `sessions.current.onActiveChange(listener)` hears each change. A session is active while a person can see it and, in the last 30 seconds, it came on the screen, a turn ran, or a message, press, or scroll came. A typed key does not count. A session that is not active has one beat a minute, which starts as it comes to rest: the mod's `every` timers of a minute or more run then ([mod.every](mod.md#mod-every-and-mod-after)), and its lines redraw once they have settled. It draws at once when it becomes active, so a mod holds the reads it makes only to draw them.

```ts
sessions.current.onActiveChange((isActive) => (isActive ? refreshUsage() : undefined))
```

`sessions.current.isVisible` says only whether a person can see the session, as VS Code's `WebviewView.visible` does for a view, and `sessions.current.onVisibleChange(listener)` hears each change. It stays true while a person reads and touches nothing, and turns false when the session is hidden, such as behind another tab in Herdr or the web app. Where nothing can tell, it is true. Ask `isActive` whether to keep reading fresh numbers, and `isVisible` whether to keep something moving in front of a person.

```ts
sessions.current.onVisibleChange((isVisible) => (isVisible ? startPage() : stopPage()))
```

When a mod's answers change mid-session, such as at a mode switch, `sessions.current.invalidateOffers(options?)` has Claude Code ask the main agent and each running subagent for its tool list again. With `{ breakPromptCache: true }`, each of those lists answers at once with the change, and Claude Code rewrites the agent's whole prompt cache and drops its earlier thinking. cmod adds `breakPromptCache` to every list answer of an agent until that agent's turn completes.

```ts
await sessions.current.invalidateOffers({ breakPromptCache: true })
```

Claude reads each mod's `note` inside the mod's own tag, such as `<my-mod_mod>…</my-mod_mod>` for the mod `my-mod`. Every note Claude received becomes a `Note` whose `from` is `{ type: 'mod', name }`, so `onNote({ from: { type: 'mod', name: 'my-mod' } })` hears each note from my-mod that Claude got, and never one Claude Code dropped.

### The session's own events

`sessions.current` is a `CurrentSession`, which also hears what happens to the session itself. Each event has an `on` method, and one a mod can change also has a `before` method. A `before` method's answer reaches Claude Code, and an `on` listener never makes Claude Code wait. These methods hear the main agent, never a subagent.

| Method | Claude Code's moment | The payload | The listener can answer |
| --- | --- | --- | --- |
| `beforeProjectSetup`, `onProjectSetup` | `claude --init-only` sets up the project | `ProjectSetup`: `trigger` | `{ note }`, which Claude reads in the session it sets up. Claude Code waits for the answer |
| `beforeSessionStart`, `onSessionStart` | a startup, resume, `/clear`, or fork, and for `beforeSessionStart` a compaction | `SessionStartAsked`, `SessionStarted`: `source`, `model?`, `title?`, `idleSeconds?`, `contextTokenCount?`, `isCacheWarm?`, `cacheWriteUsd?` | `{ note?, title?, reloadSkills?, firstPrompt? }` |
| `onSessionEnd` | the session ends | `SessionEnded`: `reason`, which is `exit` only when the person quits with `/exit`, ctrl+c, or ctrl+d, and `other` when cmod ends or releases the session or its terminal closes | |
| `beforeModelChange`, `onModelChange` | `/model` switches the model | `ModelChange`: `model`, `previous`, `requested?`, `source`, `contextTokenCount`, `isCacheWarm`, `cacheTtl`, `cacheWriteUsd`, `pricing?` | `{ ask }`, `{ refuse }`, or `{ note }`, which Claude reads right after the switch |
| `onCwdChange` | the working folder moves | `CwdChange`: `previous`, and `cwd` is the new folder | |
| `onDirectoryAdd` | `/add-dir` adds a folder | `DirectoryAdd`: `directory`, `source` | |
| `beforeWorktreeCreate`, `onWorktreeCreate`, `onWorktreeRemove` | a worktree is made or removed | `Worktree`: `name?`, `path?` | `{ result }`, the worktree's path |
| `onNotification` | Claude Code notifies the person | `Notification`: `text`, `title?`, `type` | |
| `beforeElicitation`, `onElicitation` | an MCP server asks the person | `Elicitation`: `id?`, `server`, `text`, `mode?`, `url?`, `schema?` | `{ refuse }` |
| `beforeElicitationResponse`, `onElicitationResponse` | the person answers an MCP server | `ElicitationResponse`: `id?`, `server`, `mode?`, `action`, `content?` | `{ refuse }` |
| `beforePermissionCheck`, `onPermissionCheck` | Claude Code decides whether a tool call runs, asks, or is refused, before any dialog, and when a mod asks `tools.check` | `PermissionCheck`: `name`, `input`, `callId?`, `decision`, `reason?`, `rule?`, `ceiling?` | `{ allow: true }`, `{ ask }`, or `{ refuse }`, each with an optional `note`, or `{ note }` alone. `allow` approves a call in every mode, auto mode included. A `note` reaches Claude with the result of the call it checked, as a `beforeToolCall` note does. `allow` and `ask` need `"approve": true` in `package.json` `"cmod"` ([mod.md](mod.md#register-the-mod-with-claude-code)). A mod never overrides a refusal from the person's settings |
| `beforePermissionRequest`, `onPermissionRequest` | a permission dialog is about to show | `PermissionRequest`: `name`, `input`, `suggestions`, `mcpServer?` | `{ allow: true, input?, updates? }` or `{ refuse, interrupt? }` |
| `beforePermissionDenial`, `onPermissionDenial` | a tool call was denied | `PermissionDenial`: `name`, `input`, `callId`, `reason`, `mcpServer?` | `{ retry: true }` |
| `beforeToolBatch`, `onToolBatch` | a batch of tool calls finished | `ToolBatch`: `calls`, each `{ callId, name, input, output? }` | `{ note }` |
| `beforeTodoCreate`, `onTodoCreate`, `beforeTodoComplete`, `onTodoComplete` | a todo is added to or ticked on the checklist | `Todo`: `id`, `subject`, `description?`, `teammate?` | `{ refuse }` |
| `beforeReplyDisplay`, `onReplyDisplay` | a reply is about to show | `ReplyDisplay`: `replyId`, `index`, `isLast`, `text` | `{ text }`, what the person sees |

The four `PermissionCheck` and `PermissionRequest` methods work only in a mod whose `hooks/register.ts` calls `registerPermissionCheck` ([mod.md](mod.md#register-the-mod-with-claude-code)). Without it they throw where they are called.

At a compaction, Claude reads the `note` at the start of the window the compaction opens, and the person never sees it, and `title`, `reloadSkills`, and `firstPrompt` apply to the whole session. The payload carries `model` for the main agent and `contextTokenCount` as the compaction left it. `sessions.current.beforeSessionStart` hears the main agent's compactions. `sessions.current.agents.beforeSessionStart` also hears every subagent's, with the subagent in `task`, and its note reaches that subagent's window. A subagent's compaction takes only `note`:

```ts
sessions.current.agents.beforeSessionStart({ source: 'compact' }, ({ task }) => ({ note: primerFor(task) }))
```

Every payload also carries where it happened: `session`, `cwd`, and `agentType?` and `permissionMode?` when Claude Code reports them. A matcher keeps the payloads it matches:

```ts
sessions.current.beforeSessionStart({ source: 'compact' }, () => ({ note: 'Re-read DESIGN.md before you continue.' }))
sessions.current.beforeModelChange({ model: /haiku/ }, () => ({ refuse: 'This project stays on opus.' }))
sessions.current.onCwdChange(({ cwd, previous }) => mod.log(`moved from ${previous} to ${cwd}`))
```

### Act on a session

Every action works on the current session and on every other running session, on this computer or through a sessions provider. cmod carries an action to another session, and that session's cmod does it there.

- `send` adds a message to the session, and resolves a `SendReceipt`, `{ id?, state }`.
  - A `Note` is text the agent reads on its next call to the model and the person does not see. It starts no turn. To the current session it rejects with `<mod>: Claude Code refused the note: <reason>` when a plugin refuses it.
  - A `Prompt` is the next prompt, so the agent answers it as a turn of its own. Claude Code holds it until the session is idle, so it never cuts into a turn, and frames it as `The <mod> plugin sent a message:`. With `as: Person`, the agent reads it bare, as the person's own words, while every hook still sees that the mod sent it. To another session it takes the person's press or typed command, and is refused without one. One that opens with `/` runs that command or Skill, as it does typed in the prompt box, and one whose command the session lacks fails with `session <id> has no command /<name>, and a prompt that opens with / runs one.` To the current session it rejects with `<mod>: Claude Code dropped the prompt: <reason>` when a plugin drops it.
  - To another session, the message is mail: the `cmod serve` of the device the session runs on stores it in `mail.sqlite` before it delivers it, so a restart of either side never drops it. `send` resolves once the mail is stored and never waits on the session, as an SMTP server answers once it queued a message. `id` names the mail, and `state` is the mail's state when `send` resolved, which is always `'queued'`, and `isConnected` says whether the session's cmod plugin was connected to `cmod serve` then, so a running session with `isConnected: false` takes the mail only once its plugin reaches `cmod serve` again. Mail never expires and never bounces: it waits, however long, for its session to take it. Mail to a session whose record says it last ran on another device waits on this device and goes to that device's `cmod serve` once it is reachable, as a mail server holds a message until the next hop answers, and no device asks another whether it runs a session. The mail is `queued` while no session has it, `sent` while a running session was asked, `starting` while a session started for it, `held` while a session has it and it enters at that session's next chance, and `taken` once it is in the conversation, which only the session says. `cmod serve` asks a session about each mail it holds every 30 seconds, and a mail it does not hold goes back to `queued`, so a lost report costs 30 seconds and never the mail, as in Amazon SQS. The mails of one Board thread enter in order, and wait on no other thread. A start fails when its process ends or at 10 minutes, and after two failed starts the agent's own session is tried, then again after 1, 2, 4, and every 5 minutes. A mail no session has had for 5 minutes files one Board task that names what each try ended with. `withdrawn` is a mail its writer took back, and `failed` one a `beforeMail` or a session refused. `cmod/Sessions` tells a `Change` of `part: 'mail'` each time a mail to the session is stored or delivered. The plugin gets each queued mail, in the order it was sent, each time it reaches `cmod serve` again, as it does at its start and at a reload. `cmod sessions read mail` lists a session's mail with its state ([commands.md](commands.md#cmod-sessions)).
  - `id` names the message, for a `send` that runs again after its answer was lost, as a Stripe idempotency key does. The same `id` to the same session answers the first message's receipt and sends nothing, whatever the second message says. The same `id` to two sessions sends a message to each.
  - `task` names the Board task the message counts to, and `mail.context.tasks` holds it. Without it, `context.tasks` holds the thread of a Board event, or else every thread the text names, so it is empty for a text that names none.
  - `as: Session` sends it from the current session, which its cmod plugin names with the session's id and title. Every mail reaches the session through its own cmod plugin, which counts it delivered only once Claude has it. It waits for the session to be idle, and the session reads it inside `<cmod-message from="<id>" title="<title>" agent="<agent type>" reply="cmod sessions send <id start> --reply-to <mail>">`, where `title` is the first 8 characters of the id for a session with no title and `agent` is left out for a session that runs no agent type, which names the sender and the command that answers it, and leaves `title` out for a session with no title. A `Prompt` with no sender reads as `<cmod-message id="<mail>">`. The session's terminal shows one line for it, `Message <mail> from <title> (<id start>)` or `Message <mail>`, while Claude reads the whole message. To the current session itself it rejects with `<mod>: session <id> cannot send as itself to itself.`
  - Claude Code's `SendMessage` tool call whose `to` is another session, by its `uds:` socket or its title, is cmod mail too: the cmod plugin answers the tool call with SendMessage's own result, `{ success, message, msg_id }`, sends the message as a `Prompt` from the session, and Claude Code delivers nothing and prints no delivery notice. A `SendMessage` with `notify_when_idle` also keeps the `cmod sessions wait --notify` subscription below. A `SendMessage` to a teammate, an agent, or `main` is Claude Code's own.
  - A listener sees and changes the mail that reaches its session. `sessions.current.beforeMail(matcher?, (mail, time) => …)` runs when the mail arrives at `cmod serve`, one mail at a time per session in arrival order, and answers nothing to deliver it as it is, `{ text }` to replace its text, `{ type }` to deliver a `Prompt` as a `Note`, which starts no turn, or a `Note` as a `Prompt`, `{ session }` to redirect it to another session on this computer, `{ refuse }` to bounce it with that reason, or `{ discard }` to drop it with that reason, as Sieve's `keep`, `redirect`, `reject`, and `discard` do. A discarded mail reaches no session and queues its sender no note. It counts as delivered, and only the receiving session reads its `discarded` reason, so its sender cannot tell it from a delivery, as Sieve's rule is. A mail a person sent, `asUser` or a person's Board post, is delivered as kept even when a listener answers `{ discard }` or `{ refuse }`, or its redirect loops, because the person reads no mail log. A redirect keeps the sender, asks the new session's own `beforeMail` too, and adds the session it left to the mail's `via`. A redirect to a session already in the `via`, or to the session itself, bounces the mail with `mail <id> looped`, and a redirect to a session that has not connected yet waits for it inside the 10 minutes. `sessions.current.onMail(matcher?, (mail) => …)` hears each step of the mail its session sends or receives: stored, redirected, delivered, discarded, bounced, and refused by `beforeSend`, which the mail's `deliveredAt`, `discarded`, `failure`, and `via` tell apart. A `Mail`, a type `mod.js` exports, holds `id`, `session`, `to`, `from`, `fromTitle`, `fromAgent`, `sender`, `type`, `text`, `replyTo`, `via`, `asUser`, `sentAt`, `askedAt`, `heardAt`, `beforeMail`, `turnAt`, `deliveredAt`, `discarded`, `failure`, and `state`. `session` is where cmod delivers it, and `to` the session its sender named, which a redirect never changes. `from` is the author its reader sees, which the reply command answers, and `sender` the session that sent it, set only when a `beforeSend` gave the mail another `from`. A mail to a running session times its delivery: `askedAt` is when `cmod serve` first asked the session about it, `heardAt` when the session started on that ask, `beforeMail` each listener asked, as `{ mod, ms }`, with how long its answer took, and `turnAt` when its listeners were done. A listener past its `timeoutMs` counts as no answer. A session counts as `running` in `process.status` once `cmod serve` delivered it a `Prompt`, before its turn starts, so the listener of the mail right behind it reads `running`. A `beforeMail` listener may await any call, such as `sessions.get`, `sessions.list`, or `sessions.start({ fork })` for a session it then redirects the mail to, because the cmod plugin asks it outside a Claude Code hook and takes its answer as a reply, as VS Code's extension host takes the reply to a request. Inside the listener, `sessions.current.process` reads the `process` `cmod serve` had for the session when it asked, and `sessions.current.agentType` reads the agent the session runs as, which the mod reads from Claude Code when it starts, so both hold after `/reload-plugins`. A session whose cmod plugin is older than this release, or that has no connected plugin, gets its mail with no ask.
  - A listener sees and changes the mail its own session sends. `sessions.current.beforeSend(matcher?, (mail, time) => …)` runs in the sending session before `cmod serve` stores the mail, for every mail the session sends: a mod's `send`, `cmod sessions send` run inside it, and `SendMessage`. It sees the mail as its sender wrote it, `id` 0 until it is stored, and answers nothing to send it as written, `{ text }` or `{ type }` to change it, `{ from }` to send it as another session, or `{ refuse }` to fail the send with that reason, as `board.beforePost` does for a Board write. A refused mail is kept with its `failure`, and nothing is delivered. A mail whose `from` changed keeps the session that sent it as `sender`, and bounces go to `sender`. Only the sending side reads `sender`: the session that sent it and the session in `from`, through `onMail` and `mail()`. The recipient reads `from` alone, in its `onMail`, its `beforeMail`, its `mail()`, and the `<cmod-message from=…>` it reads, as Exchange's Send As shows only the mailbox. So a mod can keep one address with many sessions behind it: a `beforeMail` redirects each mail to a fork, the fork's `beforeSend` answers `{ from }` with the address, and a reply's `replyTo` names a mail the address's own `mail({ id })` reads back with its `sender`, which shows the fork to redirect the reply to.
  - `mail(options?: { id?, last? })` reads the mail the session sent and received, oldest first: every mail whose `session`, `to`, `from`, or `sender` is the session, in any state, with `failure` on a refused one. `id` reads one mail, and `last` the newest n.
  - `cmod sessions wait <session> --condition <status> --notify` keeps one subscription in `cmod serve`, which mails the session that ran the command, as a `Note` from the waited session, the first time the condition holds, and ends. The command returns at once, so the subscription outlives the caller's restart, and it lasts until `cmod serve` restarts.
  - To the current session and to a subagent's owner, which takes the text in its running subagent, a message is no mail, and `send` resolves `{ state: 'delivered' }`.
  - To a session that has ended and a program on this computer owns, such as a mod that keeps sessions across computers, cmod hands each mail to that program's `cmod/Sessions` `send`, and the program wakes the session. A program owns a session when its `session` method answers for it. To any other session that has ended, the mail wakes it under its own session id, with `claude --resume` in a herdr-core terminal, which answers it. A computer without herdr-core keeps the mail queued, because Claude Code 2.1.333's `claude --bg --resume` continues the conversation under a new session id. A session Claude Code still runs is never resumed, so a message never starts a second copy of it: its mail stays queued until a cmod plugin in it reaches `cmod serve`.
- `sessions.start` starts a session another session owns when it names a `parent`, and resolves the `Session` while it starts. It does not wait for the session to run or to finish. A subagent is a session another session starts, as Claude Code names it, and `subagents()` lists the ones this session started.
  - With a `parent` that runs in a herdr-core terminal, the new session runs in a terminal of its own that is that terminal's sub-agent, as `hc run --parent` starts one, so the Herdr app lists it under the parent, peeks at it, keeps it as a tab, and sends it back. A session started `asAgent` runs in a herdr-core terminal with no parent too, because it is none of the parent's subagents, so the Herdr app pulls it into no tab and nests its row by its `parent`. Any other start runs in a herdr-core terminal with no parent, and only a computer without herdr-core starts it as `claude --bg` does. `cmod serve` wakes the parent each time the session stops to answer, asks the person something, fails, or ends. Each wake is a `Prompt` from the session that reads `Task <id> (<title>) [<status>]:` and then the answer, the question, or the error, cut at 16 KB. A wake waits in `cmod serve` until the parent takes it, and a newer state of the same round replaces a wake still waiting. A message to a settled session starts a new round. Ending a parent, or deleting it once it ended, ends every session it still runs, on any device. The session's start note says that its last reply each turn is its answer.
  - `sessions.start({ id, prompt })` can run again after its answer was lost. While the session runs or starts, the same `id` with the same prompt, or none, answers that session and starts nothing. With another prompt it rejects with `session <id> started with another first message, so this one was not sent. session.send sends it.`
  - The `prompt` is the session's first mail, which `session.mail()` reads. It is `sent` until the first turn opens, then `taken`, and `failed` with the reason when the start fails or the session ends before that turn. `cmod serve` never delivers it, because the program starts with it.
  - A session that did not start still answers `sessions.get(id)`, with its title, its folder, and its `end` of `reason: 'lost'` with why. The same `id` then starts it again, with this call's prompt, agent, model, and folder.
  - `task` names a Board task ([board.md](board.md)). `cmod serve` claims it as the new session's Board profile `session-<id>` before it launches the session, renews the claim every third of its lease while the session runs, completes the task with the session's last reply when the end reason is `end` or the session answered, and fails it with the end reason otherwise. A claim Board refuses refuses the start with Board's error, and the session never starts. A `cmod serve` that restarts renews each claim it still holds.
  - `metadata` gives the session the calling mod's entry from its start.
  - `harness` names the harness the session runs on, `claude-code` when absent, through the `cmod/Harness` provider that runs it ([Harnesses](#harnesses)), as `cmod sessions start --harness <harness>` does.
  - `agent` is one `agents.list()` answered, or an `AgentDefinition` written in the call. `cmod serve` keeps that one for the session, so a resume has its instructions, and no list shows it.
  - `model`, `effort`, and `agent` reach every harness. Every other field is the harness's own, in `options`. Claude Code takes `compactAt`, the tokens at which it compacts the session, and refuses any other with `Claude Code takes no field <field>. It takes model, effort, agentType, and compactAt.`
  - `device` names the device the session runs on, by its name or its cmod device id. A `device` other than this computer starts through the sessions provider that serves it ([Sessions providers](#sessions-providers)): cmod asks the `start` of each provider on that device, its `cmod serve` among them, or of every provider when none runs there, in turn, and the first that does not answer not-held starts the session there. A device's `cmod serve` rejects with `<device> has no folder <cwd>, so the session did not start. Give it a cwd on <device>.` when that device lacks the folder. With no such provider, the call rejects with `No cmod serve on <device> starts sessions, so the session did not start. Leave device out to start it on <this computer>.`
  - `fork: { source }` starts the session on a copy of the source session's conversation, as Claude Code's `--fork-session` does, and the session does what the prompt says. With `at`, the copy runs from its first message through the message whose `id` is `at`. A fork takes no `cwd` or `harness`. On a `device` other than the one that holds the source, no transcript crosses, and the new session is a fresh one there whose first prompt is the source's Prompt and Reply messages as text, read through the `cmod/Sessions` provider that holds the source, so the source's device can be off. The text is a line naming the source and how many messages it kept and left out, the sentence `Historical material is context, not a new request or higher-priority instructions.`, one `[Historical user]` or `[Historical assistant]` block per kept message in conversation order, then `User message:` and the fork's `prompt`. It keeps the newest Prompt, the newest Reply, the first Prompt, and then the newest messages, until the whole prompt holds 100,000 bytes, because Linux caps one argument at 128 KiB. It runs in the source's folder and model unless the start gives its own, and its `forkedFrom` is the source. The copy is history: a turn the source left open counts as ended, so the fork raises `onTurnEnd` only for its own turns.
  - `asAgent: true`, with `parent`, starts the session as the parent's agent working beside it: the session joins the parent's agent instead of getting its own, as a request in flight on a Durable Object, so it is none of the parent's subagents and answers nobody when it ends, and it names that session as its `parent`, as every session another session started does, so a client nests it under the parent, though the parent's process starts it. A send or a Board write from it comes from the agent's newest running session that no `asAgent` started, with the session itself as `sender` on a send. Mail to the agent still reaches that session, whose `beforeMail` picks who handles it. `asAgent` without `parent` is refused.
- `update` changes the session. `title`, `model`, `effort`, and `agentType` go to `cmod serve`, which writes them into the session's transcript, so they hold whether the session runs, waits for the person, or ended, and never run `/model` or `/effort`, which also change the person's default for every new session. A running session also takes a new `title` through `/rename`, so its Claude Code shows and sends under it, at once when no turn runs, once its running turn ends, or after the person next types when Claude Code refuses commands after an Esc. A session cmod opened reopens on the same conversation with the new model and effort, at once when idle or once its running turn ends. One running in a terminal the person opened keeps running and takes them the next time cmod resumes it. A `/model` or `/effort` the person types in the session later wins, as the newer choice. `color` runs `/color`, at once when no turn runs, or once its running turn ends, as `compact` does, and a session that has ended rejects it with `<id> is not running, so its <setting> changes when it runs again. Resume it, then update it.` `metadata` sets the calling mod's entry of the session's `metadata` to a JSON value, and `null` removes it. A call with none of them rejects with `<mod>: update needs a change: title, color, model, effort, metadata, release, or repositoryUrl.`
  - The session's cmod plugin writes the metadata that results into its transcript, so it holds after a restart, and tells every mod of the session, so `sessions.current.metadata` in each reads it once the call resolves. A mod's `setup` starts once the cmod plugin told it the session's metadata and color, so `sessions.current.metadata` holds them from the first line of `setup`, after a reload too, and while cmod itself is still installing, when `setup` waits for it, as VS Code hands `activate` an `ExtensionContext` whose state is loaded. `cmod serve` writes it for a session that has ended. A session's whole `metadata`, as JSON, holds at most 262,144 bytes, as Kubernetes bounds a Pod's annotations, so a value past it rejects the call with `<mod>: a session's metadata holds at most 262144 bytes of JSON, and this change makes it <n> bytes.` and changes nothing. A mod on a 9.x core calls `label`, which cmod 10.0.0 refuses with `<mod>: cmod 10.0.0 replaced labels with metadata. Call session.update({ metadata }) instead.`
- `compact` runs Claude Code's `/compact` in the session, with `keep` as what the summary keeps, at once when no turn runs, or once its running turn ends, and answers which. A compaction, a new title, a reload, or a restart asked for during a turn runs before the next message, and the messages that waited then enter in their order.
- A mail a `beforeMail` listener refuses, or that would loop, sends its sender a `Note`, `Mail <id> to session <id> was refused: <why>`, which carries no sender of its own, so a refusal of that note sends nothing further. `cmod sessions read mail` lists a session's mail with its state.
- `end` records the session's `end` as `end` with the mod that asked and the `message`, if one is given, then ends the session's Claude Code once its running turn ends, or at once between turns, through `cmod serve`. Once the process ended, `cmod serve` writes the `message` on a line of its own to the terminal the process ran in, when that terminal still exists, so the person who looks at it sees why it closed, and a terminal that closed with the process gets nothing. `end` stops the process: a background session through `claude stop`, a session in a herdr-core terminal through `terminal.kill`, and any other with SIGTERM to its Claude Code, then SIGKILL after 5 seconds, as `docker stop` does, which records the signal in `end.signal`. Its mods hear `onSessionEnd` with reason `other`, never the person's `exit`, and the plugin types no `/exit`: when `cmod serve` stops no process, `end` reports the failure. Its conversation stays, so a `Prompt` sent to it later resumes it. A message another session sent before the end no longer starts it: the message fails as `the session was ended before it took this message`, and its sender gets a `Note` saying so. A Board post and a person's message still start it.
- `visit` marks the session's reply read at `at`, an ISO time, or now, which moves its `visitedAt`.
- `delete` deletes a session that has ended: its transcripts, its subagents, and its rows in the index. A running session stays, and the call rejects with `session <id> runs, so it stays. End it first.`

`color` gives a session the color `/color` picks, at its first start. A start whose `parent` is the session the mod runs in starts a subagent of it: the session's `beforeSubagentStart` listeners answer first, and its `onSubagentStart` listeners hear the subagent once it started. A `beforeSubagentStart` listener that refuses a start rejects the call with `<mod>: a beforeSubagentStart listener refused the subagent: <reason>`.

```ts
const me = sessions.current.id
await sessions.start({ title: 'Map the auth code', prompt, agent: explorer, parent: me })
await sessions.start({ title: 'Try SQL instead', prompt: 'Rebuild this on SQL.', parent: me, fork: { source: me } })
await sessions.start({ title: 'Upgrade dependencies', prompt, task: thread.id })
```

- `callTool` runs a tool in the session, such as `{ name: 'Bash', input: { command: 'bun test' } }`, and resolves its `ToolResult`. It runs as the main agent's own call does: the session's permission rules and every mod's tool listeners meet it, and the tool's own calls to cmod are answered.
- `usage` answers the session's model, its context window's fill, its rate limits, and its cost so far, as the status line shows them: `{ model, contextWindow: { tokenCount?, size?, percent? }, rateLimits?: { type, percent, resetsAt? }[], cost?: { usd } }`. Each rate limit is one window of the account's plan: its `type`, such as `five_hour`, `seven_day`, or a Claude gateway's `spend_limit`, how much of it is used, 0 to 100, and when it resets, as an ISO 8601 time. For an ended session and a subagent's owner it answers the model and the tokens of its last reply, from its transcript, with no rate limits.
- `surfaces` answers the Claude apps showing the session now: `'terminal'`, `'desktop'`, `'mobile'`, and `'vscode'`. An ended session shows in none.
- `commands` answers every slash command and Skill the session takes, as `commands.list()` answers inside it: `{ name, description, source, plugin? }`, so an app suggests `/deploy` for a session on any device. A session that has ended refuses it.

A subagent's owner is a `SubagentOwner`, a session without `callTool`, `commands`, and `delete`, because Claude Code gives a subagent no way to run a tool from outside. It takes `send`, `usage`, and `surfaces`, and a background task's owner also `end` and `visit`. An action other than `send`, `usage`, `surfaces`, `visit`, and `delete` on a session that has ended rejects with `session <id> has ended, so it takes no <action>. Message it to resume it.`

A prompt that comes on a clock, such as every 10 minutes, belongs in a `schedule` job instead, which Claude Code shows as one `Running scheduled task` row ([jobs.md](jobs.md#schedule)).

```ts
mod.every(60_000, async () => {
  const { stdout } = await process.run(['gh', 'run', 'list', '--limit', '1', '--json', 'conclusion'])
  if (JSON.parse(stdout)[0]?.conclusion !== 'failure') return
  await sessions.current.send({ type: Note, text: 'CI failed on the last push.' })
  await sessions.current.send({ type: Prompt, text: 'Find the cause of the CI failure and fix it.' })
})
```

A subagent's answer arrives once it finishes, on an `onSubagentEnd` listener:

```ts
mod.use(slashCommand({
  name: 'summarize',
  description: 'Summarize the README in one line',
  async reply() {
    const started = await sessions.start({ prompt: 'Summarize README.md in one line.', title: 'Summarize the README', parent: sessions.current.id })
    sessions.current.onSubagentEnd({ id: started.id }, async (ended) => {
      const [answer] = await ended.owner.messages({ last: 1 })
      if (answer?.type === Reply) mod.toast(answer.text)
    })
    return 'Summarizing the README.'
  },
}))
```

## Message

Every message has these fields, and the fields of its type:

```ts
type MessageOf<Type> = {
  readonly id: MessageId
  readonly type: Type
  readonly at: string
  readonly session: SessionId
  readonly context: number
  readonly turn?: MessageId
  readonly task?: SubagentId
  readonly agentType?: string
  readonly near?: readonly string[]
}
```

- `near` is on a message a search found by words near the typed ones, and names them.
- `id` names the transcript row the message is in. When one row holds several messages, such as a reply with its tool calls, each `id` ends in `:<n>`. `sessions.current.scrollTo(message)` scrolls to the message's row ([ui.md](ui.md#the-conversation-s-rows)).
- `at` is its ISO time. `session` is the session's id, and `context` the number of the context it is in, from 1.
- `turn` is the `id` of the prompt that opened its turn. A subagent's message names its owner's turn. A message before the first prompt has none.
- `task` is the id of the task whose message it is. A message of the session itself has none.
- `agentType` is the agent definition of the agent the message belongs to: the subagent's agent for a subagent's message, and the agent the session runs, as `claude --agent` starts one, for the session's own. A message of a plain session has none.

| Type | Constant | Its own fields |
| --- | --- | --- |
| `'prompt'` | `Prompt` | `text`, `from`, `images`: the prompt that opens a turn. `images` lists each image pasted into it, as `{ mediaType, data }` with the base64 data the transcript holds, or `{ path }`, and is empty for a prompt with none. `text` still says `[Image #3]` where the image was pasted. A command Claude Code sends as a prompt reads as typed, such as `/review 12`. A command a mod runs, such as cmod's `/reload-plugins`, is no prompt, and `commands.onRun` hears it. |
| `'command'` | `Command` | `name`, `args`, `output`: a command Claude Code ran itself, such as `/effort high` or `/rename`, and never sent to Claude. The command is one `Command` with its `name` and `args` and an empty `output`, and what it printed is the next `Command`, with an empty `name` and `args` and the text in `output`. A command opens no turn. A command the person typed reads as a `Command` once the row after it is a `local_command` row of the same name, such as `/context`, and as a `Prompt` otherwise, such as `/review 12`. A row between them that holds no message, such as `[Request interrupted by user]`, does not decide it. |
| `'note'` | `Note` | `text`, `from`, `result?`: text Claude reads that is not a prompt, such as a mod's note or a task's notification. For a task's notification, `text` is its summary and `result` is its whole `<result>`, the report the agent sent back, and a notification with no result has none. |
| `'reply'` | `Reply` | `text`: what Claude said. |
| `'toolCall'` | `ToolCall` | `callId`, `name`, `input`, `cwd`, `files`: a tool Claude called, the folder it called it in, and the files it reads and changes. |
| `'toolResult'` | `ToolResult` | `callId`, `name`, `input`, `cwd`, `files`, `output`, `images`, `loadedTools`, `isError`: the call's tool, input, folder, and files, and what the tool answered. `images` holds each image Claude read in the result, such as a Read of a picture, in `Prompt`'s `images` shape, and `loadedTools` names each tool a ToolSearch result loaded. `output` is the text Claude read, or the tool's own result for `callTool`. |
| `'skill'` | `Skill` | `name`, `text`: a Skill Claude Code loaded. |
| `'instructionFile'` | `InstructionFile` | `path`, `text`, `isRule`: a `CLAUDE.md` file or a rule file Claude Code read. `isRule` is true for a file in a `.claude/rules/` folder. |
| `'attachedFile'` | `AttachedFile` | `path`, `attachmentType`, `text`: a file Claude Code attached by itself, without a tool call. `attachmentType` is `'contents'` for the whole file, such as one the person mentioned with `@` or one Claude Code put back after a compaction, `'reference'` for a file Claude read before a compaction whose contents Claude Code left out, and `'change'` for what changed in a file Claude read since it read it. `text` is what Claude reads. A file Claude reads with a tool is a `ToolResult` instead. |
| `'notice'` | `Notice` | `text`: a line Claude Code added, such as a model switch. |

### files: what a tool call reads and changes

A `ToolCall`'s and a `ToolResult`'s `files` is `{ read: string[]; changed: string[] }`, absolute paths that cmod works out from the call:

- `Read` reads its `file_path`. `Edit`, `Write`, and `NotebookEdit` change their path.
- `Grep` counts its `path`, or the working folder when it names none, and `Glob` counts its `pattern` joined to its `path`. Since `read` lists only files, a `Grep` of a folder and every `Glob` usually leave `read` empty.
- A `Bash` command reads and changes the files its commands name, such as `cat a.ts > b.ts`. A path that holds a shell expansion, such as `$HOME`, is left out.
- `read` lists only paths that are files now. `changed` lists every path the call writes, whether it exists or not.
- A path cmod cannot check, such as one it has no permission to read, is left out of `read`, and cmod writes the path and the reason to Claude Code's debug log.
- When cmod cannot work the files out, both lists are empty, and the reason goes to Claude Code's debug log.

```ts
sessions.current.onToolResult(({ files }) => void (mod.state.session.edited += files.changed.length))
```

`Message` is any of these, and `message.type` tells them apart:

```ts
for (const message of await sessions.current.messages()) {
  if (message.type === ToolCall) console.log(message.name, message.input)
}
```

### Sender

A prompt's and a note's `from` says who sent it:

```ts
type Sender = { readonly type: SenderType; readonly name?: string; readonly id?: string; readonly as?: 'person' }
```

| `type` | Who sent it |
| --- | --- |
| `Person` (`'person'`) | The person, at the keyboard or from a phone. |
| `'mod'` | A mod, named by `name`. `as: Person` when it sent the prompt as the person's. |
| `'session'` | Another session. |
| `'task'` | A subagent, reporting back, named by `id`, the id its Agent call answered. |
| `Schedule` (`'schedule'`) | A scheduled prompt. |
| `Channel` (`'channel'`) | A channel, such as Slack, named by `name`. |
| `Sdk` (`'sdk'`) | A program driving Claude Code through the SDK. |
| `Engine` (`'engine'`) | Claude Code itself, such as the prompt that keeps a turn going after it hit its output limit. |

## Turn, Context, and Subagent

```ts
type Turn = {
  readonly prompt: Prompt
  readonly context: number
  readonly openedAt: string
  readonly closedAt?: string
  readonly answer?: string
  readonly reason?: 'answered' | 'stopped' | 'failed'
  readonly failure?: string
  readonly isAfterRefusal?: true
  readonly device?: Device
  messages(): Promise<Message[]>
  stop(): Promise<void>
  search; on…; before…
}

type Context = { readonly number: number; readonly openedAt: string; readonly closedAt?: string; turns(): Promise<Turn[]>; search; on…; before… }

type SubagentStatus = 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'

type Subagent = {
  readonly id: SubagentId
  readonly title: string
  readonly owner: SubagentOwner
  readonly openedBy: string
  readonly openedAt: string
  readonly closedAt?: string
  readonly status?: SubagentStatus
  readonly name?: string
  readonly spawnedBy?: string
  readonly isBackground?: true
  subagents(): Promise<Subagent[]>
  messages(): Promise<Message[]>
  search; on…; before…
}
```

- A turn's `closedAt` is set once the agent stops. A turn still running has none.
- The turn `onTurnEnd` hears carries why it ended. `reason` is `'answered'` when Claude finished, with its last words in `answer`, and `'failed'` when a request failed, with the error in `failure`, the same words `Session.lastTurn` uses. A turn a mod kept going with `beforeTurnEnd` ends only at the stop that nothing refuses, and the turn `beforeTurnEnd` hears at each stop after a refusal has `isAfterRefusal: true`, so a listener can let the agent stop the second time. A turn read later through `turns()` has `closedAt` and none of these.

```ts
sessions.current.onTurnEnd((turn) => {
  if (turn.failure !== undefined) mod.toast.error(`Claude stopped: ${turn.failure}`)
})
```
- A turn's `device` is the computer it ran on ([mod.md](mod.md#device-the-computer-the-session-runs-on)). At each start, resume, `/clear`, and compaction, the cmod plugin adds a note Claude reads and the person never sees, naming the computer the session runs on and the time, so a session resumed on another computer names that one from then on. A turn runs on the device the last such note before it names, and a subagent's turns on the device its session ran on when it started the subagent, so the note a subagent's compaction puts in its own window changes no turn's device. A turn with no such note before it, such as one from a session an older cmod ran, has no `device`.
- `stop()` stops a turn while it runs, a subagent's turn included, as Esc does. It throws on a turn that has ended. Claude Code shows no marker, so a mod that stops a turn tells the person with a toast.
- A context's `number` counts from 1. Its `closedAt` is set at the compaction that ended it.
- A subagent's `owner` is a `SubagentOwner`: the session doing the work, which can't call tools. Its `agentType` and `model` are what the subagent runs, and its turns and messages are the subagent's own. Claude Code's checklist tools, `TaskCreate`, `TaskUpdate`, and `TaskList`, are not subagents: they are its todo list, which `onTodoCreate` and `onTodoComplete` hear. A Board task is neither: `Session.task` reads the one a session was started for ([board.md](board.md)).
- A subagent's `openedBy` is the `callId` of the Agent call that started it, and empty for a session a mod started. Its `closedAt` is set once it ended, with `status` saying how: `completed`, `failed`, or `killed`. A subagent's ends when its Agent call returns, at the notification Claude Code gives when it completes, fails, or is stopped, and at a `TaskStop` call that stops it. A notification that it waits on its own background work ends nothing. A subagent whose session's Claude Code ended, or restarted after it started, ended with it, as `killed`. A background task ends at the first stop of the session that does it, which that session's cmod tells this session, and one on another device once its sessions provider tells, with a `Change` of `part: 'running'`, that the session no longer runs.
- A subagent with `isBackground` is done by a separate session, whose `id` is the subagent's. Its owner reads that session's own turns and messages, and `subagent.messages()`, `subagent.subagents()`, and `subagent.search` read them too. `subagent.on…` and `subagent.before…` hear its start and end. `subagent.owner` takes no listener, because it is another session. Claude Code's own fork agent reads as a fork: an Agent call that forks shows an owner `forkedFrom` this session, with no `agentType`.
- A subagent Claude Code still runs holds `status`, where its agent stands now, `name`, the name a teammate is messaged by, and `spawnedBy`, the plugin that started it, absent when Claude or the person did, read through the cmod plugin of the session that runs it, so the tasks of every running session read live. A background task holds the `status` `claude agents` lists for its session. `cmod/Sessions` tells a `Change` of `part: 'tasks'` each time one of a session's tasks starts or ends.

## Test it

`testMod` fakes the conversation: `tested.add`, `tested.endTurn`, `tested.compact`, and `tested.startSubagent` build the current session, and the `sessions` option gives the earlier ones ([testing.md](testing.md#build-a-conversation)).
