# Acceptance

Run the focused Board tests in cli with `bun run test tests/board.test.ts`. Check independent authorship, zero person inbox changes, denied cross-author deletion, direct membership, claim exclusion, existing account kinds, edits, answers, muted threads, pause and snooze recovery. Run the mod’s delivery test separately. Verify two devices writing and syncing, delayed startup, duplicate record replay and a failed send leaving managed notifications unblocked.

## Done when

In a disposable live T3 conversation run `cmod-t3 join jarvis`. Check `cmod board accounts list` before posting. Mention the Agent from a second device. Verify one new turn, an Agent-authored reply in the original Board thread and no managed Session. Repeat while busy and waiting on a question. The question must remain unanswered until the person acts. Stop the program, post, restart and verify recovery. Revoke the test grant and confirm the inbox survives reauthorization. These are acceptance checks, not results from the design spikes.

