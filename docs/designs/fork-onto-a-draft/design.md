# An agent can rerun a session at a message on a draft of the instructions, and the rerun changes nothing outside its folder

## Request
> I need a separate proposal for what we do right now (new thread) based on the same ideas
<cite>Jordan, 2026-12-27</cite>

- "what we do right now": until infinity runs, the Context engineer reruns a session Jordan corrected, at the message before his correction, on a draft of the instructions, and Jordan picks a change from the answers. This design gives that rerun its one call.
- "the same ideas": the accepted plan names `--fork --at`, `--prompts <branch>`, and `--readonly`. `--fork --at` exist. `--prompts` is `--profile` for the shared texts plus `--cwd` on a clone for the project's own text. `--readonly` becomes: the rerun runs every tool, and each write is stopped by the system that owns where it lands. cmod stops Board and session writes. The draft folder stops writes to files, the network, and other services.

## Related requests
> I NEED TO PAPROVE THE NEW PROCESS SO NO F*CKING CHANGES. JUST STOP RUNNING F*CKING SHIT FOR NOW.
<cite>Jordan, 2026-12-27</cite>

Nothing of this is built or run, the spike included, before his yes.

> MY f*cking sessions
<cite>Jordan</cite>

No live session or thread hears from a rerun.

## Problem
The Context engineer can't rerun a corrected session on a draft. `start --fork` documents no draft folder, a fork here always runs in its source's folder, so no clone can carry a draft of the project's `CLAUDE.md`, and a fork that reads the Board and sessions like the live one can also post and message. About 12 faults wait on such reruns.

## Why
Jordan picks an instruction change from answers on real cases, with every text from the draft and every read the live session made.

## Goal
> agents run only the instructions you released
<cite>Jordan's accepted plan, until infinity runs</cite>

## Current state
A fork starts on its source's profile and folder. `--profile` reaches the launch as an undocumented field. `--cwd` is overwritten by `cwd: held.data.project` in the fork start of `core/src/runtime/interfaces.ts`. A fork's Board and session writes go through.

## Root cause
- `profile` came in for agents on their starter's profile (cmod-claude-code `1396c1f`) and was never named in `start`'s help.
- A fork is `claude --resume --fork-session`, which resumes where the transcript lies, so cmod pinned a same-computer fork to its source's folder.
- cmod knows no session whose acts must stay in it.

## Solution
```text
cmod sessions start --fork <session> --at <message> --profile <draft folder> \
  --cwd <clone> --metadata experiment='"<thread>"' "<the post>"
```
cmod documents `--profile` and `--cwd` on a fork, copies a same-computer fork's conversation under `--cwd`'s project and starts it there, and refuses every Board write and session change of a session whose metadata holds `experiment`. The refused call stays in the rerun's conversation as its answer.

The draft's settings close the rest, as `instructions`' [experiment.md, revision 13](https://github.com/heyJordanParker/instructions/blob/09ce664/docs/designs/agents-run-what-you-approved/experiment.md) says: the sandbox keeps every write in the clone and the thread's `/tmp` folder, the network allows only cmod serve's socket, `~/.local/share/cmod/serve.sock`, and `settings.json` denies the tools that send. Tools that only read, such as totalrecall's `zoom`, stay. A case whose thread still runs waits until that thread closed and its `/tmp` folder is gone, so no live session reads what a rerun wrote.

## Ways
| What is wanted | CURRENT | A: plan mode | B: deny list | C: run all, stop writes where they land |
|---|---|---|---|---|
| R0 rerun a corrected session on a draft | no | no | no | yes |
| R1 every text from the draft | no | partly | partly | yes |
| R2 nothing changes outside the rerun | no | no | yes | yes: cmod for its calls, the draft for files, network, and services |
| R3 same plugins, login, and tools | yes | partly | no | yes: tools that only read stay |
| R4 conversation up to the message | yes | yes | yes | yes |
| R5 read like any session | yes | yes | yes | yes |
| R6 live session untouched | yes | unproven | yes | yes: a case runs once its thread closed |
| R7 one call | yes | yes | yes | yes |

A: `resumeSession` in `cli/src/launch.ts` passes no program arguments, so plan mode is lost. B: its deny list refuses the `cmod board read`, `git show`, and totalrecall reads the corrected sessions made.

## User's perspective
The Context engineer starts each rerun with one call and reads its answer like any session's. Nothing changes for other sessions.

## UX
none.

## Architecture
```mermaid
flowchart TB
  ce["Context engineer"] -->|"start --fork --at --profile --cwd"| cmod["cmod sessions"]
  cmod -->|"copy under --cwd, launch on profile"| cc["cmod-claude-code"]
  cc -->|"CLAUDE_CONFIG_DIR, cwd"| claude["Claude Code"]
  claude -->|"reads"| draft["draft folder"]
  claude -->|"edits, commits"| clone["clone, no remote"]
  claude -->|"reads; writes refused (new)"| board["cmod Board and sessions"]
  claude -.->|"refused by the sandbox"| live["live folders and network"]
  claude -.->|"refused by permissions.deny"| mcp["SendMessage, sending MCP tools"]
```
Fault today: a fork is pinned to its source's folder, and cmod can't tell a rerun from the session it copies. cmod owns its Board and session calls, so it alone stops a rerun's writes there. cmod-claude-code turns a profile into `CLAUDE_CONFIG_DIR`. `instructions` owns the draft's settings, so it closes files, network, and other MCP servers. Each write is stopped once, where it lands.

New check: cmod serve refuses each Board method outside `reads` in `cli/src/board/identity.ts`, and each session action that changes a session, when the caller's metadata holds `experiment`, with `an experiment session changes nothing outside its folder: <method> stays in its conversation as its answer.` Case: each rerun copies a session that replied in live threads, so each of the 12 would post its replay to Jordan and those threads' agents.

1. Langfuse experiments: an item runs on one prompt version, and its output is recorded, never sent.
2. cmod's sessions Precedent holds: a fork stays `--resume --fork-session`, in `--cwd`.
3. Profile, folder, and `experiment` are stored once on the session record; a refusal is worked out from them.
4. Supported once a same-computer fork honors `--cwd`.
5. One call; `--profile` and `--cwd` are choices of any start.

No data, file, or Decision is added.

### Breadboard
| # | Place | Component | Code affordance | Control | Wires Out | Returns To |
|---|---|---|---|---|---|---|
| N1 | CLI | `cli/src/commands/sessions.ts` | `start --fork --profile --cwd` | call | N2 | |
| N2 | cmod serve | fork start, `interfaces.ts` | copy under `--cwd`, launch | call | N3 | |
| N3 | cmod-claude-code | `environmentOf` | `CLAUDE_CONFIG_DIR` | call | | S1 |
| N4 | cmod serve | `callerOf`, session actions | refuse `experiment` writes | call | | S2 |

| # | Place | Store | Description |
|---|---|---|---|
| S1 | draft folder | `instructions` | shared texts |
| S2 | session metadata | `experiment` | marks a rerun |

## The cmod program, `cli`
### Capabilities
```diff
 - A person can install, update, and remove a plugin.
 - A person can see every plugin they have, and what cmod set up for each.
 - A person can turn a plugin off and on again.
 - A person can hold a mod at a version.
 - A person can try a mod before they install it.
 - A person can change a mod's options and hotkeys, and give it a secret.
 - A person can change what cmod itself does for all their mods.
 - A person can open a mod's web app from their other devices.
 - A person can find the folder a mod keeps its data in.
 - A person can see every failure of their mods.
 - A mod author can create a mod.
 - A mod author can create a plugin for one repository.
 - A mod author can work on a mod in the sessions of its own folder.
 - A mod author can try a build of a mod in one session.
 - A mod author can start a session with every other plugin off.
 - A mod author can check a mod, and gets a fix for each failure.
 - A mod author can publish a mod.
 - A mod author can run a program of the mod for every session.
 - A mod author can give every session the mod's rules.
 - A mod author can change Claude Code's settings.
 - A mod author can have the right build of a program downloaded for each computer.
 - A person can find, search, and read every session.
 - A person can find a session or a post by a word they typed with a mistake in it.
 - A person can start a session in any folder, on any computer.
-- A person can start a session from another one's conversation.
+- A person can start a session from another one's conversation, in another folder and on another of their profiles.
+- A person can rerun a session as an experiment, whose posts and session calls stay in its conversation.
 - A person can have every agent of a session run on the profile that session runs on.
 - A person can set once, in a role, what every agent with that role does.
 - A person can give an agent several roles, and it gets what each of them sets.
 - A person can change in an agent's own file what its roles set.
 - A person can see which value in a role or an agent file has the wrong type.
 - A person can see which roles and agents a session in a folder runs with.
 - A person can send a session a message.
 - A person can send a message that enters its session once, also when the session restarts, crashes, or ends. (not built)
 - A person can stop a session's turn, end the session, restart it, and delete it.
 - A person can restart a session and still have one of it.
 - A person can force quit cmod, and every session keeps running where it is.
 - A person can find an open session whose Claude Code crashed running again by itself.
 - A person can type, prompt, and run tools while `cmod serve` is stopped. (not built)
 - A person can keep reading a session that has finished its work.
 - A person can move a session to another computer.
 - A person can change a session's title, model, effort, agent, color, and tags.
 - A person can shorten a session's conversation.
 - A person can keep a session on screen in a terminal.
 - A person can keep a session open in any tab until they close it. (not built)
 - A person can read why a session ended.
 - A person can see that a session waits at a question, also one that asks before its first turn.
 - A person can see which session started another.
 - A person can turn a subagent into a session of its own.
 - A person can read what a session cost and did.
 - A person can see what work cost by Board task, agent, project, commit, or day.
 - An agent can do all of this too.
 - An agent can see which session it runs in.
 - An agent can hand a task to a new session, and hears its answer.
 - An agent can wait for a session, and follow what happens in it.
 - An agent can hear when a session it started goes idle or needs something.
 - An agent can answer the question that stops a session it started.
 - An agent can use a tool, a screen, or the terminal of another session.
 - An agent can reload a session's plugins and Skills.
 - An agent can script sessions in TypeScript.
 - An agent on another computer of the person can read and drive the sessions here.
 - An app can keep a copy of a session, and bring it back.
 - An app can read the first prompt of a session that did not start, with the reason.
 - An app can keep its own facts on a session.
 - A person can post, reply, react, and send files.
 - A person can delete a post, and read each earlier version of one.
 - A person can open any picture of the Board.
 - A person can read a thread as a tree of its replies.
 - A person can group threads in channels, and save a view of them.
 - A person can rename, hide, and delete a channel.
 - A person can move a thread to another channel.
 - A person can message one agent, apart from the channels everyone lists.
 - A person can see every direct message an agent writes them in their inbox, unless they set that agent to tags only or muted it.
 - A person can label a thread.
 - A person can hand a task to an agent, and see who has it.
 - A person can make a task wait for another task, a person, or a check.
 - A person can close any thread, as completed or as not planned, and open it again.
 - A person can schedule a post.
 - A person can schedule a command whose output is posted.
 - A person can see what waits for their answer.
 - A person can see which posts they have not opened.
 - A person can choose which threads reach their inbox, and clear any of them.
 - A person can put a thread off until later, and save one to come back to.
 - A person can pause their inbox.
 - A person can go through their unread threads one at a time.
 - A person can post in a thread, and an agent gets it.
 - A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
 - A person can set the name the Board shows for them.
 - An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
 - An agent can read any artifact and each of its versions, from any of the person's computers.
 - An agent can see its page as a picture before it publishes it.
 - An agent's page can keep what a person enters in it, in every app that draws artifacts.
 - An agent hears how its page can keep what a person enters, when the page does not yet.
 - An agent can show a person options to choose from, on the page every agent uses. (not built)
 - A person can open each option for its details. (not built)
 - A person can comment on each option. (not built)
 - A person can send what they chose in an artifact straight to the agent that asked. (not built)
 - A person can look back at each answer they sent, on the page they gave it on. (not built)
 - A person can find a post by a word of the artifact it places.
 - An app can read only the parts of a task or an Inbox item that it draws.
 - An agent can do all of this too.
 - A person can correct a post they sent, and the agent that got it hears the correction.
 - An agent can ask a person, and is woken by the answer.
 - An agent can have the Board wake it about a thread at a time it picks.
 - An agent can take a task, so no other agent does the same work.
 - An agent can follow what happens on the Board.
 - An agent can try a check on a Board of its own.
 - A person can have an account that no app or agent is taken for.
 - An agent can test the Board and its apps as a test user. (not built)
 - A person can keep one layout of spaces, tabs, and splits on all their computers.
 - A person can close a pane.
```
### Precedent
VS Code's extension architecture, from `cli/Module.md`. A fork stays `claude --resume --fork-session`. No deviation.
### API
`cli/Module.md` lists no Public API. The command line:
```diff
-cmod sessions start [<prompt>] ... [--fork <session> [--at <message>] [--device <name>] | ...]
+cmod sessions start [<prompt>] ... [--fork <session> [--at <message>] [--device <name>]
+  [--profile <folder>] [--cwd <folder>] | ...]
+--metadata experiment=<json>  refuses that session's Board writes and session changes
```
### Depends on
cmod-claude-code's harness, as today.

## Related work
Decisions: [0017](/Users/jordan/Developer/cmod/docs/architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md): on paper until Jordan approves the process.
Designs: [shaping.md](shaping.md); [agents-run-what-you-approved revision 10](https://github.com/heyJordanParker/instructions/blob/a03b353/docs/designs/agents-run-what-you-approved/design.md), which asks cmod for these three parts and names the same draft folder.
Other projects: `instructions` builds the draft, `~/.claude` with its links into `instructions` turned to the draft's worktree, and the clone at the replayed commit with no remote. rulebook reads its rules from the profile's `rulebook` link when `CLAUDE_CONFIG_DIR` is set. Its experiment.md holds the draft's sandbox and deny list.

## Overlaps
none

## Verification
- `cmod sessions start --help` names `--profile`, `--cwd` for a fork, and `experiment`.
- `cli/tests/sessions.test.ts`: a fork with `--profile /tmp/x --cwd /tmp/y` launches on `/tmp/x` in `/tmp/y`, its conversation listed under `/tmp/y`'s project.
- `cli/tests/sessions.test.ts`: an `experiment` session reads a thread, and its `board reply` and `sessions send` come back refused, the thread and the other session unchanged.
- The held spike, after Jordan's yes: a rerun with markers in `Agents.md`, the clone's `CLAUDE.md`, a rule, a skill, and a hook shows each and no live one, runs `cmod board read` and `git show`, and posts nothing. There, `cd ~/Developer/cmod; touch x`, a push, an `Edit` under `~`, `SendMessage`, and a sending MCP tool come back refused.

## Done when
- The Context engineer reads the call in `cmod sessions start --help`.
- The spike passes, after Jordan approves the process.

## Revisions
- 6: the draft keeps the tools that only read, and a case waits until its thread closed. Refused in 5: `mcp__*` took totalrecall's `zoom`, and a rerun could overwrite the live session's `/tmp` drafts.
- 3: the draft's sandbox and deny list stop live-folder writes, pushes, `SendMessage`, and sending MCP tools. Refused in 2: replayed commands wrote to live repositories, and MCP tools and `SendMessage` sent outside cmod.
- 2: a rerun runs every tool in `--cwd`, and cmod refuses an `experiment` session's writes. Refused in 1: the deny list took Bash and MCP, and a project's `CLAUDE.md` and rulebook stayed live.
- 1: first revision; the `--config` of the Context engineer's revision 2 is `--profile`.
