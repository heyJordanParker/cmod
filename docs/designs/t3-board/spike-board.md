# Where does the mention stop?

## Context and goal

Locate the first wrong identity decision and the delivery decision. Acceptance requires tracing one real post and a second caller’s mention through the inbox to the destination.

## Observations

- In a temporary home running cmod 38.0.5, two posts from the same external ID produced the same person+ag_… account. Even CMOD_AS=agent+jarvis became a profile with principal person. Updating a nonexistent Session title failed.
- In the same isolated test series an eight-hex-digit handle resolved. The inbox showed one unread mention, a manual reply succeeded and serve reported “No session abcdef123456 on this computer.” No T3 turn was requested.
- Bun against cli/src/board/identity.ts reproduced isActor false and byOf rejection for agent+jarvis. The same calls accepted a person profile. In serve, route.ts maps the unrecognized caller through actingAs before byOf. An app has a name but callerOf maps its reads to the person and refuses inbox mutations.
- route.ts heard and catchUp queue ordinary wakes on the writing device only. inbox.heard appends reader records. Replaying it on the target would double-write. Existing Board database onChange also sees replicated documents. Store the selected wake once for the destination to consume.
- cli/src/commands/program.ts supports one service per installed program. core/src/runtime/interfaces.ts already has provider discovery, calls and change notifications. cli/src/adapters.ts only starts Harnesses. A Client must stay out of that list.

## Conclusion

Separate address from Session lookup once. Keep the existing event selection. Deliver the chosen event through the registered program on the bound device.
