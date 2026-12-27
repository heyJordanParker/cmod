# An agent can fork a session at a message onto another configuration folder, read-only

## Request
> I need a separate proposal for what we do right now (new thread) based on the same ideas
<cite>Jordan, 2026-12-27</cite>

- "what we do right now": until infinity runs, the Context engineer reruns a session Jordan corrected, at the message before his correction, on a draft of the instructions, so Jordan picks a change from its answers. This design gives that rerun its one call.
- "the same ideas": the plan Jordan accepted names `--fork <session> --at <message>`, `--prompts <branch>`, and `--readonly`. cmod already has `--fork` and `--at`. The draft becomes a Claude Code profile, which cmod already passes to a fork's launch, so `--prompts` is `--profile`. `--readonly` lives in the draft's own `settings.json`.

## Related requests
> I NEED TO PAPROVE THE NEW PROCESS SO NO F*CKING CHANGES. JUST STOP RUNNING F*CKING SHIT FOR NOW.
<cite>Jordan, 2026-12-27</cite>

Nothing of this runs, the spike included, before his yes on the process.

> MY f*cking sessions
<cite>Jordan</cite>

The live session and every other one keep running untouched.

## Problem
The Context engineer wants to rerun a corrected session on a draft of the instructions. `cmod sessions start --fork` documents no folder for the draft, so no experiment can run. Each of about 12 unblocked faults needs one such fork.

## Why
Jordan picks an instruction change from the answers it gives on real cases he corrected, instead of a change nobody saw run.

## Goal
> agents run only the instructions you released
<cite>Jordan's accepted plan, until infinity runs</cite>

## Current state
`cmod sessions start --fork <s> --at <m>` starts on the source session's configuration folder. `--profile <folder>` reaches the launch as an unknown field (`harnessFieldsOf` in `cli/src/launch.ts`, then `task.profile` to `harness.launch` in `core/src/runtime/interfaces.ts` and `cli/src/serve.ts`), with no help line, test, or Capability line, so no agent knows it.

## Root cause
cmod's `start` help lists the fields a harness takes only as `[--<field> <value>]...`. `profile` came in for agents that run on their starter's profile (cmod-claude-code `1396c1f`), and was never named as a choice of `start`. So the call exists, and nobody can find it.

## Solution
A fork onto a draft is `cmod sessions start --fork <s> --at <m> --profile <draft folder> "<post>"`. cmod documents and tests `--profile`. The `instructions` repository builds the draft folder, read-only by its `settings.json`.

## Ways
| What is wanted | CURRENT | A: plan mode after `--` | B: deny list in the draft's settings |
|---|---|---|---|
| R0 rerun a corrected session on a draft | no | rests on R2 | yes |
| R1 every text from the draft folder | no | partly: project files and rulebook stay live | partly: the same |
| R2 the fork changes no file | no | no | yes, its completeness rests on the spike |
| R3 same plugins and login | yes | partly: plugin versions at fork time | partly: the same |
| R4 conversation up to the message | yes | yes | yes |
| R5 read with the calls that read any session | yes | yes, with `projects` linked | yes |
| R6 the live session untouched | yes | unproven | yes |
| R7 one call starts every fork | yes | yes | yes |

A says no on R2: `resumeSession` in `cli/src/launch.ts` passes no program arguments, so a fork that cmod resumes loses plan mode.

## User's perspective
The Context engineer starts each rerun with one known call and reads its answer like any session. Nothing changes for any other session.

## UX
none. The fork shows in every list like any session.

## Architecture
```mermaid
flowchart TB
  ce["Context engineer"] -->|"sessions start --fork --at --profile"| cmod["cmod sessions"]
  cmod -->|"launch with profile"| cc["cmod-claude-code"]
  cc -->|"CLAUDE_CONFIG_DIR = draft"| claude["Claude Code"]
  instr["instructions: bin/draft"] -->|"writes"| draft["draft folder and settings.json"]
  claude -->|"reads"| draft
```
Only the help line, one test, and one Capability line change in cmod. Each system keeps what it owns: cmod starts sessions, cmod-claude-code turns a profile into `CLAUDE_CONFIG_DIR`, and `instructions` owns what a draft folder holds. No check refuses an agent anything new.

1. Precedent: Langfuse experiments, where a dataset item runs on one prompt version picked by one parameter. The item is `--fork --at`, the version is `--profile`. Nothing is bespoke.
2. cmod's sessions Precedent holds: `start --fork` stays `claude --resume --fork-session`.
3. One fact, a session's configuration folder, stored once as its `profile`.
4. Today's Architecture supports it: the value already flows, and nothing works around it.
5. One call starts every fork, and `--profile` is one more choice of it, as `--cwd` is.

No data, file, or Decision is added.

### Breadboard
| # | Place | Component | Code affordance | Control | Wires Out | Returns To |
|---|---|---|---|---|---|---|
| N1 | CLI | `cli/src/commands/sessions.ts` | `start --profile` | call | N2 | |
| N2 | cmod serve | `harnessFieldsOf`, `task.profile` | launch | call | N3 | |
| N3 | cmod-claude-code | `environmentOf` | sets `CLAUDE_CONFIG_DIR` | call | | S1 |

| # | Place | Store | Description |
|---|---|---|---|
| S1 | draft folder | written by `bin/draft` | texts and `settings.json` the fork reads |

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
+- A person can start a session from another one's conversation, also on another of their profiles.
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
VS Code's extension architecture, from `cli/Module.md`. A fork stays Claude Code's `claude --resume --fork-session`. No deviation.
### API
`cli/Module.md` lists no Public API. The command line changes by one documented choice:
```diff
 cmod sessions start [<prompt>] ... [--fork <session> [--at <message>] [--device <name>] | ...]
+  [--profile <folder>]
```
### Depends on
cmod-claude-code's harness, as today.

## Related work
Decisions: [0017-this-cmod-gets-only-critical-fixes.md](/Users/jordan/Developer/cmod/docs/architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md): this stays on paper until Jordan approves the process.
Designs: [shaping.md](shaping.md) and [shape-b.md](shape-b.md).
Other projects: `instructions` builds `bin/draft <branch>`: the layout of `~/.claude/profiles/parkerlabs`, `projects` linked to `~/.claude/projects`, `claudeMdExcludes` for the live `CLAUDE.md` and rules, and `permissions.deny` for `Bash`, `Edit`, `Write`, `NotebookEdit`, and every MCP server.

## Overlaps
none

## Verification
- `cmod sessions start --help` names `--profile`.
- A new test in `cli/tests/sessions.test.ts`: a fork with `--profile /tmp/x` launches with profile `/tmp/x`.
- The held spike, after Jordan's yes: a fork onto a draft with a marker in `CLAUDE.md`, a rule, a skill, and a hook shows each marker and no live one, refuses a `Write`, and lists its tools.

## Done when
- The Context engineer reads the call in `cmod sessions start --help`.
- The spike passes, after Jordan approves the process.

## Revisions
- 1: first revision. The `--config` of the Context engineer's revision 2 is `--profile`, which exists.
