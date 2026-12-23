# What a person with recall gets

[design.md](design.md) says how. Nothing here changes for a session that never had recall on. On the day it ships it works in Claude Code. OpenCode follows once its adapter is built, in #th_kgrroi56rtff.

## Claude Code changes a sentence

| What changed | Today | Then |
| --- | --- | --- |
| the words around an instruction file, a list, or a notice | recall can drop it, or keep it in the wrong place, and nobody is told | the agent still reads it. A changed list can stand there twice, and a branch may pay for its instructions again. The Log names the part |
| the words that start a turn or ask for a compaction | recall can take the one for the other, and log the wrong text in the chat | the request goes out as Claude Code wrote it. The session has its own whole conversation for that request, without recall, and uses more of the accounts' limits |

**This half of the break ends:** a changed sentence no longer loses a person's instructions or damages the chat.

**This half moves to cmod-claude-code:** until its adapter knows the new sentence, recall sorts that part worse, or stands aside for that request. One release of the adapter then fixes it for every mod.

**One sentence can still fool the adapter.** The request for a compaction has no tags around it. When Claude Code rewords it, it looks like something the person typed. In a session with recall, the chat's view answers a compaction before Claude Code asks the model, so this request goes out only when that failed. A test in cmod-claude-code sends a real compaction with each new version of Claude Code, and fails when the adapter calls it a turn.

## How often it went wrong

I found no case where a reworded sentence cost anybody something. What did go wrong, eight times from 12-12 to 12-23, is that total recall lost or misread a part whose form it did not handle:

| When | What an agent or the chat lost |
| --- | --- |
| 12-12 | a compaction wrote the whole view into the chat as the person's words, nine times |
| 12-13 | a changed effort was dropped, and the request failed |
| 12-16 | after a restart, every later turn had no CLAUDE.md |
| 12-22 | the text of a loaded Skill opened a new turn |
| 12-23 | the lists of Skills, agents, and tools were gone from every later turn |
| 12-23 | a corrected rule went back to its old text |
| 12-23 | a message that arrived during a tool call was not in the chat |
| 12-23 | a web search got the whole chat, and was logged as the person's words |

Each was fixed in total recall. With this design a part of an unknown form stays in the request whole and the Log names it, so such a loss shows on the first day. How many of the eight it would have prevented was not tested.

## A turn waits longer

Each step makes two more trips to the adapter. I measured such trips through `cmod serve`, 20 of each size, on devbox, where the pool runs: 37 ms in the middle for 602 KB, and 63 ms for 1178 KB. So a step waits up to 75 ms longer. `cmod serve` calls the adapter itself, so the real number is lower than this one, which went through it twice.

I counted the requests of 527 turns of the 24 busiest main sessions, from the last hours of 12-23:

| A turn | Its requests | It waits longer by |
| --- | --- | --- |
| in the middle | 3 | 0.2 s |
| 9 of 10 are shorter than | 17 | 1.3 s |
| the longest | 89 | 6.7 s |

A step took 28 s in the middle, with its tools. So the wait is about 0.3% of a turn.

**With recall off, nothing waits.** A session that never had recall sends nothing through cmod. When a person turns recall off, total recall removes its middleware. Its two tools stay in the list until the session restarts, because Claude Code cannot take a tool back, and they answer that recall is off. Today such a session still sends each request to total recall, to have the tools taken out.

## A program stops

Recall needs one more program than today: Claude Code's adapter, beside total recall and `cmod serve`.

- **An update of the adapter:** `cmod serve` starts it again after 1 second. The session's next step waits for that, and the turn goes on with its memory. It is not the 10 seconds that systemd waits for total recall. On devbox this happened 16 times in 8 days.
- **The adapter stays away:** as Jordan decides for total recall in #th_wiwu4i4e445m. With the answer recommended there, one step waits, up to 25 seconds. Then the session works on without its memory, and gets it back when the adapter is back.
- **The adapter is too old:** the session works without its memory at once. total recall moves only after the new adapter runs on all three computers, so an update cannot cause it.
