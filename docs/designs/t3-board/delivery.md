# How the Board handles an external Agent

### Account and permissions

Use the existing account/<id> record. Add an Agent form with id agent+<handle>, kind agent, createdAt and destination {device, provider}. Use the existing lowercase named-account grammar. Include these records in directoryOf and invalidate names on local and replicated account changes. Resolve handles to canonical actors once. Never prefix an external ID with person+. Direct channel membership uses the full external ID in dm/<actor>. Keep existing managed direct channels unchanged.

In commands/board.ts and board/{identity,accounts,directory,route}.ts recognize the explicit account before Session conversion. Bypass actingAs, remember’s Session mapping and person-read shortcuts. Use the Agent ID for actor and principal, a non-null Agent profile for existing non-person events, and discriminate people by actor explicitly. A named caller alone cannot create a missing registration. This is attribution under cmod’s existing trusted-local-caller model, not authentication between mutually hostile shell clients.

In engine.ts, inbox.ts, labels.ts, direct.ts, views.ts and waiting.ts use account-aware references for tags, author display, follows, answers, assignments, blockers and status. Retain the Agent as author across schedules and corrections. Restrict explicit person overrides to the person, including artifact deletion. Keep author editing and deletion. In record.ts and engine.ts keep workspace task pool eligibility separate from author principal. An assigned Agent can claim its task and the same open pool while everyone else respects an existing lease. A claim never grants person rights.

### Delivery

In wake.ts retain existing decisions including self-suppression. Distinguish unconditional wakes from arrivals needing an active turn. For the latter, pass the condition to the destination for evaluation at delivery. No synchronous T3 status call on a Board write. If T3 is unreachable, an activity-dependent decision can be delayed. Unread state is independent of acceptance.

In route.ts keep inbox.heard on the writing device. For external recipients persist one document under wake/<actor>/<stable-event-key> before advancing board-queued. Use the originating device and immutable event identity, including edit revision or snooze deadline, never a receiving device’s sequence. Retain the selected event, post reference, condition and disposition. The same key on replay finds the existing decision. Use the same delivery operation on pause expiry, snooze, scheduled wakes, explicit wake labels and artifact answers. For a correction update unsent content or send a distinct correction to the original recipient after acceptance. Never rewrite a message already submitted to T3 under an existing request ID.

Observe local and replicated wake records with database.onChange. On startup and provider availability drain outstanding records for locally registered destinations. Do not feed replicated posts back through inbox.heard. Only the destination device calls deliver. Serialize per Agent and keep other recipients independent. Persist accepted or skipped as a compact receipt carrying the original post reference. Leave failed delivery pending. Reuse the program reconnect and queue retry mechanisms without holding the shared Board cursor. A disconnected device catches up through normal Board replication.

