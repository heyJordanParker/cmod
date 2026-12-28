# Shaping: `tasks unblock` says what it did

## Frame

An agent runs `cmod board tasks unblock <id>` on a thread that waits on its own open question to Jordan. The Board prints `unblocked`, and the block stays, because the Board builds that block from the open question after every entry. The agent believes it is free, claims, and is refused with `blocked by person`.

## Requirements

- R0: `tasks unblock` either lifts the block or says why it can't. (project-manager's Done when)
- R1: a claim after a printed `unblocked` works. (project-manager's Done when)
- R2: an open question to Jordan keeps its block until he answers or its asker takes the question back. Dent keeps its question open on purpose, because Jordan's go gates its deploy.
- R3: one way to take a question back, which exists: take its `#question`, `#proposal`, or `#options` out of the post.

## Shapes

- A: `tasks unblock` refuses a block that an open question holds, before it writes anything, and names the post and how to close it.
- B: `tasks unblock` closes the question itself, by taking the label out of the question post.
- C: `tasks unblock` writes a new "withdrawn" record that ends the question.

## Fit check

| R | A | B | C |
| --- | --- | --- | --- |
| R0 | yes | yes | yes |
| R1 | yes | yes | yes |
| R2 | yes | no | no |
| R3 | yes | yes | no |

B changes a post the agent may not have written, and lifts a question by a command meant for blocks someone wrote. C adds a second way to take a question back, and data that only it reads.

Picked: A.
