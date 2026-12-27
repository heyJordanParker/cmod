# Telemetry (cmod)

Precedent: OpenTelemetry. `cmod serve` receives Claude Code's OpenTelemetry export on port 4318,
records spans for its own work, and keeps both in this device's SQLite. Deviation: each device
keeps and answers for its own data, where OpenTelemetry hands it to a backend.

## User problem

Jordan reads what a past task, agent or project cost in tokens, dollars and time, and where an
agent's or cmod's time goes (as the open step timings showed where an open spends its seconds).

## Primitives

```ts
export type Attributes = Readonly<Record<string, JsonValue>>
export type Span = {
  readonly name: string; readonly parent: Span | null
  readonly device: Device; readonly session: Session | null
  readonly start: Date; readonly end: Date; readonly attributes: Attributes
}
```

```ts
export type TelemetryFilter = {
  readonly since?: Date; readonly session?: Session; readonly roles?: readonly Role[]
  readonly attributes?: Attributes
}
export type TelemetryPage = { readonly spans: readonly Span[]; readonly unreached: readonly Device[] }
```

## Capabilities

- Record traces, metrics and events of every session, turn, tool call and subagent on this
  device.
- Query by session, role or attribute, on this device or on every reachable device, through
  Extensions.
- Export to any backend that speaks OpenTelemetry's protocol.
- Keep each session's spans on its own device for `metadata('cmod').telemetry.keep` of its
  roles. Never backed up: the durable cost record is the token usage in backed-up transcripts.

## API

```diff
+ telemetry.query(filter: TelemetryFilter, options?: { on?: Device | 'every' }):
+   Promise<TelemetryPage>
+ cmod telemetry query <filter> [--role <role>] [--device <device> | --every-device]
```

## Verification

- A turn of a session produces a span tree of the turn and its tool calls.
- A query with every other device silent answers this device's spans and names the others in
  `unreached`.
- Spans older than their roles' `keep` are pruned.

## As built

- `cmod serve` listens on `127.0.0.1:4318` and takes OTLP http/json at `/v1/traces` and
  `/v1/logs`. Each log record is kept as an event, a span with no length named by its
  `event.name`. `/v1/metrics` is accepted and dropped, because every metric Claude Code exports
  is a sum of the events it also sends.
- Spans live in `telemetry.sqlite` beside `cmod.sqlite`, outside the replicated Store, so no
  device syncs or backs them up.
- The store runs in a worker of its own, `cli/src/telemetry-worker.ts`, which alone opens
  `telemetry.sqlite`, so no hook waits on its disk. A prune deletes 500 rows a transaction, and
  the calls that wait run between two steps.
- Every launch intent carries `telemetry: { endpoint }`, and the harness turns its own export on
  from it, so cmod names no harness. The cmod-claude-code plugin sets Claude Code's
  `OTEL_*` variables. A session the person opens outside cmod exports only when its harness
  plugin turns that on, which #th_tjel3u2ojqvt takes to Jordan.
- Retention runs per session as its spans arrive and every hour: spans older than the
  `telemetry.keep` of the session's roles are deleted. A session with no `keep` keeps them.
- Deviation: a span names its session by `SessionId` and its device by `{ id, name }`, because a
  page can hold thousands of spans; `sessions.get(span.session)` gives the `Session`.
- Deviation: cmod records no spans of its own work yet. It adds them when a slow cmod step needs
  one.
