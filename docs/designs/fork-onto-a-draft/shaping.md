# A fork onto a draft of our instructions: Shaping

## Questions

1. Add, remove, refactor, or rewrite? Add one choice to an existing call. cmod already starts a session on a Claude Code profile, another configuration folder, and a fork already keeps the profile of the session it copies. Only a fork onto a profile other than its source's is missing.
2. Which one system Precedent? Langfuse's experiments, which rerun a dataset item on a chosen prompt version, for what the experiment does. Claude Code's own `CLAUDE_CONFIG_DIR`, for how a session runs on other instructions. Each shape names its own.
3. Which project builds the Capability? cmod owns `cmod sessions start` and the `cmod/Harness` API. cmod-claude-code owns the Claude Code adapter, its `fork`, and its profiles: "A person can run a session on any of their Claude Code profiles." A change to the adapter is asked of its orchestrator.

The Modules, in order:
1. cmod's sessions, in `cli/`, and cmod-claude-code's harness adapter, in `cli/src/cmod/harness/`.
2. `cli/Capabilities.md` line "A person can start a session from another one's conversation." gains its profile. cmod-claude-code's line "A person can run a session on any of their Claude Code profiles." holds already.
3. The Context engineer, who reruns a case Jordan corrected, and Jordan, who picks from the answers.
4. No `UX.md` interaction changes: the fork shows in every list like any session.

## Energy level

A careful adjustment. One experiment runs per fault Jordan unblocks, about 12 forks, until infinity replaces this. The shape stays the smallest that gives a fork its own configuration folder.

## Requirements

| R | Requirement | Status | Source |
|---|-------------|--------|--------|
| R0 | The Context engineer forks a session Jordan corrected, at the message before his correction, onto a draft of the instructions, for each case and idea of an experiment he unblocked, until infinity runs, so Jordan picks a change from its answers instead of unseen | Core goal | "each rerun read-only on today's text and on each idea alone", the plan Jordan accepted; "I need a separate proposal for what we do right now", Jordan |
| R1 | The fork reads every text from the draft's configuration folder, its CLAUDE.md, rules, skills, agents, hooks, and settings, and none from the live one | Must-have | "Claude Code reads its CLAUDE.md, rules, skills, agents, hooks, and settings from `CLAUDE_CONFIG_DIR`", the thread; `--prompts <branch>`, the plan Jordan accepted |
| R2 | The fork changes no file, also with a draft's text that tells it to | Must-have | `--readonly`, the plan Jordan accepted |
| R3 | The fork holds every plugin the live session had, at the same versions, and runs on the same login | Must-have | "with every plugin the live session had", revision 2; "12 sessions, on the subscription", the plan Jordan accepted |
| R4 | The conversation up to the chosen message is the live session's, and nothing after it | Must-have | `--fork <session> --at <message>`, the plan Jordan accepted |
| R5 | The experiment reads each fork's answer with the calls that read any session | Must-have | "A person can find, search, and read every session.", `cli/Capabilities.md` |
| R6 | The live session and every other session keep running untouched, on their own folder | Must-have | "MY f*cking sessions", Jordan |
| R7 | A fork onto a draft is started by the one call that starts every fork | Must-have | One way, one name, first principles |

## Boundaries

- X1: No R without a quoted source, so no Capability nobody asked for.
- X2: No R for a case nobody ever hit.
- X3: The R list of the picked shape is frozen, and a change to it starts here.
- X4: The simplest shape that passes every R wins.
- X5: Every UX R passes the principle that only excellent UX ships.
- X6: The fit check names the Problem the request solves.
- X7: cmod builds no draft folder and reads no branch of `instructions`: `bin/draft <branch>` there makes the folder.
- X8: Nothing changes how a session that is no experiment loads its instructions.
- X9: No Codex: the experiment reruns Claude Code sessions only.

## Shapes

- A, in [shape-a.md](shape-a.md): the draft is a Claude Code profile, and plan mode after `--` keeps the fork read-only.
- B, in [shape-b.md](shape-b.md): the draft is a Claude Code profile, and `permissions.deny` in the draft's `settings.json` keeps the fork read-only.

- C: the draft is a Claude Code profile, the rerun runs every tool in `--cwd`, a clone with no remote that carries the project's draft text, and cmod refuses every Board write and session change of a session with `experiment` metadata.

Both found the same fact in the code: `cmod sessions start --fork` already hands `--profile` to the launch, so revision 2's `--config` would be a second name for `profile`, and is not built.

## Fit check

| R | A | B | C |
|---|---|---|---|
| R0 | ❌ rests on R2 | ❌ the deny list refuses `cmod board read`, `cmod sessions search`, `git show`, and totalrecall, which the corrected sessions ran | ✅ |
| R1 | ⚠️ project files and `~/.config/rulebook` stay live | ⚠️ the same | ✅ the clone carries the project text, rulebook reads the profile's link |
| R2 | ❌ `resumeSession` passes no args, so a resumed fork loses plan mode | ✅ | ✅ cmod refuses Board and session writes, the clone has no remote; a write to an absolute path outside the clone rests on rulebook's checks |
| R3 | ⚠️ plugin versions are those installed at fork time | ❌ Bash and MCP denied | ✅ |
| R4 | ✅ | ✅ | ✅ |
| R5 | ✅ with `projects` linked | ✅ | ✅ |
| R6 | ⚠️ unproven | ✅ | ✅ |
| R7 | ✅ | ✅ | ✅ |

## Picked: C

C answers with every read the live session made, and B answers blind (Jarvis, review of revision 1). cmod's part: `--profile` and `--cwd` on a fork, and the `experiment` refusal.

## Spike, held

One fork onto a draft with a marker in each of `CLAUDE.md`, a rule, a skill, and a hook: the markers show, the live ones don't, a `Write` is refused, and the fork's tool list is read. It runs only after Jordan approves the process in th_vj6lqfaeziuc, which he ordered: "JUST STOP RUNNING F*CKING SHIT FOR NOW."
