# How does a Board event reach a T3 thread?

## Context and goal

Find an operation that submits an Agent message to an existing thread without becoming an answer to a human question. Acceptance requires the address, access method, dispatch mode and observables.

## Observations

- Installed T3 v0.1.18. Running `t3 thread show "$T3CODE_THREAD_ID" --messages 0 --json` returned a matching threadId, running status and zero pending requests. No session import is needed.
- `t3 thread send --help` says a message answers a pending question. In the local T3 reference f2d080af0f, apps/server/src/cli/thread.ts:1314–1418 explicitly answers first. A prior status read leaves a race. `t3 workflow list --json` reported Workflows disabled. WorkflowAgentThreads.ts:173–199 can continue an existing thread only with that facility enabled.
- `t3 mcp url --json` located the installed server. An unauthenticated tools/list returned 401. Its OAuth discovery documents advertised registration, authorization, token and revocation endpoints and S256. docs/user/outside-agents.md describes OAuth, the permission ceiling and 30-day sign-ins. Read-only access cannot send.
- apps/server/src/mcp/OrchestratorMcpService.ts:4640–4716 passes createdBy agent and mode queue to ThreadManagementService.ts:1091–1185. That selects queue_after_active without answering a question. Request IDs are scoped to the authorized session. WebSocket message.dispatch uses user attribution.
- No live authorization, Agent message, approval or setting change was made. These are source and read-only checks. The real queue, interruption, replay and reauthorization cases remain release tests. Never claim exactly-once across authorizations.

## Conclusion

Use the external MCP queue operation directly. The Agent’s inbox remains authoritative while T3 is unreachable.
