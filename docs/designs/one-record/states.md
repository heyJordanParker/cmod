# The states of a session and of a message

[design.md](design.md) says where they are kept. No row waits for a time limit. The one clock is the count of crashes, as in systemd's `StartLimitBurst`.

## A session

`next()` in `core/src/session/record.ts` holds this table.

| | created | restarting | running | exited |
| --- | --- | --- | --- | --- |
| means | its start is written down | a start is owed, or its old process still has to end | its process lives | its process ended, and none is owed |
| **a start or a message comes** | joins that start | joins that start | a second start is refused, and a message waits for the next step. When an end was asked, it restarts instead | restarting, with no crashes counted |
| **its process began** | running | running. While the old process lives, no change | no change. The first process stays the one of the record | running |
| **an end or a release is asked** | noted, and ends it once its process is gone | the same | the same. A release waits while a pane shows it, it holds unsent text, it works, something runs in its background, or a message waits for it. It stays asked through each of these, also after a message that came later | no change |
| **a restart is asked** | no change | no change | restarting, and `cmod serve` ends the process | restarting |
| **a move is asked** | noted, and its first turn ends first | the same | noted. When its turn ends it takes no prompt and no mail, and the new device stores its last rows, its record, and its waiting mail. Then its process ends here, and the new device starts it | its record and waiting mail go, and it stays exited there |
| **its process ended, as asked** | exited | exited | exited | no change |
| **its process ended by the person,** exit code 0 or a closed pane | restarting | restarting, and the next process starts | exited | no change |
| **its process crashed** | restarting. The third crash in 5 minutes: exited, as lost | the same, or the next process starts when the old one ended | the same as created | no change |
| **its process is gone, and nobody saw how** | the same as a crash | the same as a crash | restarting, with no crash counted | no change |
| **its program could not start** | exited, as lost, with the reason | the same | does not happen | no change |

What it does stands beside the state, and only while it runs: `ready`, `working`, or `waiting` for the person.

**An end or a restart that is asked during a turn waits for the turn to finish,** as today, also when the session asks it for itself. Until then the session stays `running`, with
what was asked noted in its record. After a restart it goes on with its work.

**The old copy goes last.** Its process ends only once the new device says that it stored everything. A handover that fails before that drops the note, and the session, still open, takes prompts and mail again. After it, nothing starts the session on the old device, and a message that arrives there goes on to the new one under its own id. The new device starts the session once the old one says that its process ended.

**Off a device that is off,** the new one takes the record and the waiting mail from the backup, which is up to 15 minutes old. The old device gets the session's `places` document when it is back, ends its copy, and passes on each waiting message the new one lacks.

**Not heard from** is in no row. A session that is silent, or missing from Claude Code's list, keeps its state.

## A message

| | waiting | entered |
| --- | --- | --- |
| means | it is stored, and the conversation doesn't hold it | the conversation holds it, under its id |
| **the session takes its next step, or is ready** | the oldest one is handed to Claude Code, which puts it into its next request. It stays waiting | no change |
| **the conversation's file holds it,** as a row that was sent | entered | no change |
| **the turn ends, and Claude Code still holds it back** | the next turn starts for it at once | no change |
| **the session's process ends, at any moment** | the conversation is read first. It holds it: entered. It doesn't: waiting, and the next start gets it | no change |
| **the session has exited** | the session starts for it | no change |
| **the session can't start** | it waits. One post names the reason, for all that wait | no change |
| **a mod sends it to another session of the agent** | waiting, for that session | does not happen |
| **a mod drops it, its sender takes it back, or the session is deleted** | gone, and its sender is told | no change |
| **the same message is sent again,** with the same key | no change | no change |

There is no state between the two, so a message can't be stuck in one.

**Only the file's own row counts.** Claude Code takes a message and then either sends it, and stores a row under the message's id, or holds it back, and stores that it did. Two runs show why nothing earlier will do. A message handed over during a session's last answer was never sent, though a step was reported after it, so no turn read it. And a session killed right after its request went out kept no trace of the message in its file.

**What the person types in Claude Code's own box** is a prompt of that program, and never was a message. **What the person types in the web app's box** is a message, and passes this table. Claude Code may hold a copy of it while the session works. It stays `waiting` until the conversation holds it.

## What the promise does not cover

- **The person resumes a session in a second terminal.** Claude Code starts that process, and cmod can't refuse it. Both run. The record keeps the first while it lives, and only
  that one gets messages. Once it ends, the second becomes the one of the record.
- **A session is moved off a device that is off.** A message it got in the last 15 minutes before that can enter it a second time, because the backup still holds it as waiting. And its old copy can run too, when somebody opens it there before that device has caught up. Once it has, it ends its copy.
