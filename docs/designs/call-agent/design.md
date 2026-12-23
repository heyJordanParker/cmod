# A check knows which agent made a call, and who started its session

## Problem

An agent that may not write files wrote one, and an agent that may not reach other machines can. The rulebook's checks hold such an agent
back, and they cannot tell who it is. Sources: #th_f3ppstkuevd7 and #th_kgupltwm4a7z, both hit in #th_sqr5owh4xjuw.

- **A session's own call names no agent.** `beforeToolCall` in a session started with `--agent-type explorer` gets no `agentType`, though
  `core/docs/session.md` says it carries the agent the session runs. A subagent's call does carry it.
- **Nothing says that the Agent tool started a session.** Since cmod-claude-code 0.1.19 the Agent tool starts a session of its own. cmod
  stores the Agent call as `openedBy`, and gives it to no reader. `parent` does not help, because an orchestrator's builder has one too.

## The library, `core`

### Capabilities

none. "A mod can read which agent made a call" works again for a session's own calls.

### Precedent

Claude Code, whose own hooks name the agent. I started an explorer session with hooks that record what they get: `SessionStart`,
`UserPromptSubmit`, and `PreToolUse` each held `agent_type: "explorer"`.

### API changes

```diff
  type SessionData = {
    readonly startedBy?: SessionId
+   readonly openedBy?: string
  }
```

A mod reads it as `session.openedBy`, the `callId` of the Agent call that started the session, as a subagent's `openedBy` is today.

### Depends on

none

## The cmod program, `cli`

### Capabilities

```diff
+ A mod can read which tool call started a session.
```

### Precedent

cmod's own `startedBy`, which takes the same path from the session record to every reader.

### API changes

`cmod sessions list --json` and `cmod/Sessions.session` give `openedBy` for a session the Agent tool started, and leave it out for every
other.

### Depends on

none

## Overlaps

The rulebook asks `Sessions.session` on each call that changes something, 9 ms each, for the agent and for who started the session. Once
this ships, a call of an agent with nothing to check needs no question. A write by a read-only agent, an `ssh`, and a branch change still
do, because the call does not say who started the session.

## UX changes

none

## Architecture

**The agent of a call.** The conversation's state already holds the session's `agentType`. `place()` in `core/src/runtime/conversations.ts`
copies the state for each `before` listener and leaves that field out, so every reader of `where.agentType` gets nothing.

```diff
  // place() in core/src/runtime/conversations.ts
- const { context, contextOpenedAt, turn, tasks, taskTurns, openCalls } = conversation.state
+ const { agentType, context, contextOpenedAt, turn, tasks, taskTurns, openCalls } = conversation.state
- return { session, context, contextOpenedAt, ...
+ return { session, ...(agentType === undefined ? {} : { agentType }), context, contextOpenedAt, ...
```

`Place` marks `agentType` optional, so the type check could not see that it was missing. `Place` will require the key, with `undefined` for a
plain session, so leaving it out again does not compile.

**The call that started a session.** `keptFor` in `cli/src/serve.ts` reads each session's start record for `startedBy`. It will read
`openedBy` from the same record, and `sessionsData` will put it beside `startedBy`.

## Verification

- A session that runs the agent `explorer` calls a tool: a `beforeToolCall` listener gets `agentType: 'explorer'`. Fails before the change.
- A plain session calls a tool: the listener gets no `agentType`.
- A prompt and an offered tool in the same `explorer` session: their listeners get `explorer` too, because they read the same place.
- A session started with `openedBy`: `cmod sessions list --json` and `Sessions.session` give it. Fails before the change.
- A session started with `cmod sessions start` inside another session: it has `parent` and no `openedBy`.
- A real session on the built program, started with `--agent-type explorer`: a linked mod logs `explorer` for its first tool call.

## Done when

- `beforeToolCall` in a session started with `--agent-type explorer` gets `agentType: 'explorer'`, and a plain session gets none.
- `cmod sessions list --json` and `Sessions.session` give `openedBy` for a session the Agent tool started, and leave it out for every other.
