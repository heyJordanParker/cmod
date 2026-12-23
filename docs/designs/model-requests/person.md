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

| When | What an agent or the chat lost | With typed parts |
| --- | --- | --- |
| 12-13 | a changed effort was dropped, and the request failed | does not happen |
| 12-16 | after a restart, every later turn had no CLAUDE.md | does not happen |
| 12-23 | the lists of Skills, agents, and tools were gone from every later turn | does not happen |
| 12-23 | a corrected rule went back to its old text | does not happen |
| 12-23 | a message that arrived during a tool call was not in the chat | the session keeps it, and the chat still lacks it |
| 12-12 | a compaction wrote the whole view into the chat as the person's words, nine times | happens. The view is total recall's own text, so total recall checks for it |
| 12-22 | the text of a loaded Skill opened a new turn | happens until the adapter knows that text |
| 12-23 | a web search got the whole chat, and was logged as the person's words | happens until the adapter knows that request |

Each was fixed in total recall. Its owner compared each fix with this design by reading them, and nothing has run yet. The eight tests of those fixes run through the adapter before this ships, so the last two are known to it from the first day.

## OpenCode lets an adapter do this

I ran OpenCode 2.6.7 with a small plugin against a stand-in for the model, two turns in one session. The plugin did what recall does:

- **It changed the whole request.** The second turn reached the model with the plugin's text and the new prompt. The first turn's prompt and answer were left out, and OpenCode's instructions and the project's `AGENTS.md` stayed.
- **It read the reply** of each turn.
- **OpenCode names a request itself:** its session, whether it is a turn, a title, or a compaction, and each source of its instructions.

These are the hooks `context`, `compaction`, and `http.response` of its plugin API. So its adapter can carry the requests itself, without oneclaude. total recall itself has not run there, because the adapter does not exist yet.

## A turn takes as long as today

A request makes the same trips as today. What is new is the parsing, inside total recall's program: reading a request of 605 KB and writing it back took 1.0 ms in the middle of 40, and at most 2.3 ms for 19 of
20. total recall's own patterns, which read the same text today, go.

| A turn, of the 527 I counted | Its requests | The parsing in all |
| --- | --- | --- |
| in the middle | 3 | 3 ms |
| 9 of 10 are shorter than | 17 | 17 ms |
| the longest | 89 | 0.09 s |

**With recall off, nothing waits.** A session that never had recall sends nothing through cmod. When a person turns recall off, total recall removes its middleware. Its two tools stay in the list until the session restarts, because Claude Code cannot take a tool back, and they answer that recall is off. Today such a session still sends each request to total recall, to have the tools taken out.

## A program stops

Recall needs the programs of today, and no new one. The adapter can restart or update while a session works, because its parser is a file that total recall's program has loaded.
