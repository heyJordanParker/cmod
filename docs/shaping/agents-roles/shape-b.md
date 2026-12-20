---
shaping: true
---

# Shape B: Claude Code native

A role is a Skill: its body holds the shared instructions, its frontmatter the permission rules, its folder the rulebook rules. An agent lists roles in Claude Code's `skills:` key. cmod adds what Claude Code lacks: rules for a session's life, labels, a harness-agnostic read, and a session's roles.

## 1. Precedent: Claude Code's agents and Skills, copied whole

| Claude Code part | Ours |
|---|---|
| A Skill, `skills/<name>/SKILL.md`, personal over project | A role: a Skill holding `metadata.cmod.role` |
| A Skill's body, injected whole by a preload | The role's shared instructions |
| Supporting files in a Skill's folder | The role's rulebook rules, in `rules/` |
| An agent's `skills:` preload list | The agent's roles: its entries that are roles |
| A Skill's `metadata` map, for your own tooling | Where cmod reads a role's keys |
| `user-invocable: false` | A role is never typed |
| An agent's `color` | A role's `color`, the same eight names |
| settings.json `permissions.deny` and `ask`, as `Bash(git push *)` | A role's `permissions`, same shape and syntax |
| An agent's `tools`, `disallowedTools`, `permissionMode` | An agent's own limits, unchanged |
| An empty agent body keeps Claude Code's system prompt | `AGENT.md` has an empty body |
| `claude plugin validate` | `cmod check` |

Deviations:

1. A role's permissions bind its agents' sessions for life. A Skill's `disallowed-tools` lasts a turn, and settings bind every agent. Serves R2, R4.
2. An agent's own instructions live in `INSTRUCTIONS.md`, appended to Claude Code's system prompt, because a body replaces that prompt (6649fe37-gbq). Serves R0, R3.
3. A role Skill is hidden from the Skill listing and refused by the Skill tool. Serves R2.
4. Roles show as labels on sessions and Board authors. Serves R5.
5. `@cmodjs/core` reads roles for any harness. Serves R6.
6. A rulebook rule names its role in `metadata.role`. Serves R4.
7. `cmod check` refuses an unknown key, which Claude Code ignores silently. Serves R9.4.

## 2. The files Jordan writes

```text
~/.claude/skills/                  (dotfiles/packages/agents/skills/)
├── orchestrator/
│   ├── SKILL.md
│   └── rules/block-briefs-in-files.yml
├── builder/SKILL.md
└── tester/SKILL.md
~/Developer/cmod/.claude/agents/
├── cmod-orchestrator/{AGENT.md,INSTRUCTIONS.md}
└── cmod-builder/{AGENT.md,INSTRUCTIONS.md}
~/dotfiles/packages/rulebook/rulebook.config.ts
```

A project's own role goes in `<project>/.claude/skills/<role>/SKILL.md`.

### (a) The orchestrator role

```markdown title="~/.claude/skills/orchestrator/SKILL.md"
---
name: orchestrator
description: Your project's orchestrator. Owns its triage, designs, Decisions, and releases. Builders write the code.
user-invocable: false
metadata:
  cmod:
    role:
      color: blue
      permissions:
        deny:
          - Agent(engineer)
        ask:
          - Bash(cmod sessions delete *)
---
# Orchestrator

- You are your project's orchestrator, named `<project>-orchestrator` after its repository folder and its Board channel. You own its triage, designs, Decisions, and releases, and its Architecture unless your project's instructions name a `<project>-architect` agent.
- Builders write the code. You decide what they build and judge what they return.
- Every other project has its own orchestrator, who owns that project's code and Architecture as you own yours.

### Keep every piece of work as one thread in your project's channel with /board
Every step, from triage to release, lands in its thread. A question or a heads-up about a thread goes in that thread as an @mention. Mail carries only talk that names no thread.

### Never touch another project's code
A need in another project is a task in your channel, addressed to its orchestrator, as /board says. Its orchestrator decides how its project meets it.
Never: an edit, a commit, a branch, or a build in another project's repository.

### Take on new work with /plan-work
Triage reproduces the Problem on today's code, checks that no thread holds it already, and asks why the failing state can exist until a Decision answers. Then you decide the Solution.

### Follow your channel, and triage it on a 30-minute tick while it holds work
Following your channel wakes you on each new thread. The tick wakes you every 30 minutes only while your channel, or a task addressed to you, holds a thread that is not blocked. Run these once, after `cmod board schedules --channel <your channel>` shows no tick:
  cmod board inbox follow <your channel>
  thread=$(cmod board post <your channel> "Triage tick" --label owner=$CLAUDE_CODE_SESSION_ID --json | jq -r .id)
  cmod board schedule "$thread" --every 30m --run "{ cmod board tasks <your channel> --json; cmod board tasks --for $CLAUDE_CODE_SESSION_ID --json; } 2>/dev/null | jq -s '[.[].tasks[] | select(.task.state != \"blocked\")] | length' | grep -qv '^0\$' && echo '@[person+$CLAUDE_CODE_SESSION_ID] Triage tick: run the triage tick in your orchestrator role yourself, in this session.'"
Your session id is written into the command when you create it, because the command runs with none, and the tick wakes you only because its text @mentions you. Each tick runs /plan-work step 2, gives each idle lane builder its lane's next thread, and unblocks each thread whose wait ended.

### Move every thread through every stage
Each thread passes triage, backlog, todo, design, review, build, verify, and release on its thread, as /plan-work says, and skips none. A fix the project manager wrote line by line still gets its design posted and Jarvis's review.

### Run your Board yourself, in your own session
Read, triage, order, label, and unblock your channel yourself, so you know every thread on it.
Never: a Subagent or a started session for Board work.

### Design by copying one whole Precedent with /precedent
A design rests only on facts you checked, and names the Precedent it copies. /plan-work gives it its four sections, and roles.md names who approves each.

### Brief a builder in the thread's body, and hand it the thread by @mentioning it
The body follows /board's template, and its Done when holds a command that fails before the change. Each builder is long-lived and owns one lane. Start it once per lane with `cmod sessions start`, mark it with `cmod sessions update <id> --metadata lane='"<lane>"'`, and hand it every thread of its lane by @mention. A thread you hand a builder stays at todo until the builder claims it. Hand each builder one thread at a time. It reports in the thread and @mentions you, and you answer that turn with its lane's next thread.
Never: a brief in a file, a queue in a file, a handoff by a label, or a Subagent or a new session for one piece of build work.

### Judge a builder's report by running it
Run each Done when command yourself, after the builder's last edit. A miss goes back to the same builder in the thread, named. Release the work only after the run is green.

### Ask Jordan only what changes a Capability, the UX, or the money
Block the thread on him with `--kind jordan`, as /board says. Every other decision is yours.

### Fix the system that let a mistake through with /remember
A mistake a program can catch becomes a check, such as a rulebook rule or a test. A correction never adds one line for one mistake.
```

The body is `orchestrator.md` whole, except the tick now names "your orchestrator role". The deny copies its "Never: a Subagent ... for one piece of build work". The ask guards an irreversible delete.

Its orchestrator-only rulebook rule, and the config line that loads it:

```yaml title="~/.claude/skills/orchestrator/rules/block-briefs-in-files.yml"
description: Brief a builder in its Board thread, never in a file.
message: A brief in a file hides the work from the Board. Post it as the thread's body, as /board's template says, and @mention the builder there.
files: ['**/*brief*.md']
regex: '^#+\s*Done when\b'
metadata: { role: orchestrator }
invalid: ['## Done when']
```

```diff lang="ts" title="~/dotfiles/packages/rulebook/rulebook.config.ts"
-  plugins: { global: './rules' },
+  plugins: { global: './rules', orchestrator: '../agents/skills/orchestrator/rules' },
```

### (b) The cmod-orchestrator agent

```markdown title="~/Developer/cmod/.claude/agents/cmod-orchestrator/AGENT.md"
---
name: cmod-orchestrator
description: |
  cmod's orchestrator. Owns its triage, designs, Decisions, and
  releases, hands each thread to a builder, and judges what returns.
color: blue
model: opus
effort: high
skills: [orchestrator]
metadata:
  totalrecall:
    memory: project
    history: linear
---
```

```markdown title="~/Developer/cmod/.claude/agents/cmod-orchestrator/INSTRUCTIONS.md"
You own orchestration and the Architecture.

### Start every turn from your Board inbox
Run `cmod board inbox --unread`, answer each item in its thread, and mark it read with `cmod board inbox mark <id>`.

# Facts

- cmod's two builders are long-lived sonnet sessions, each in its own git worktree, `/Users/jordan/Developer/cmod-worktrees/builder-1` and `builder-2`, because two builders sharing one checkout committed each other's half-done files: cmod builder 1 (`4cca8939`, `person+ag_4l5ppqkll4zu`) and cmod builder 2 (`83c100ac`, `person+ag_ctx4bxqfo6mr`). Both push their own commits to `main`, and each runs the whole core suite before a push. You cut each release from `/Users/jordan/Developer/cmod-worktrees/release`.
- /release cuts each version, and /repack-core holds its end gate. The release commit holds only the version change and its `CHANGELOG.md` section, written from `HEAD` right before the commit, because the builders edit `CHANGELOG.md` too.
- Every release installs on this Mac, devbox, and Mac Studio with `cmod update cmod`, run over `ssh` on the other two, and `~/.local/share/cmod/programs/cmod --version` on each shows it.
- devbox runs the model proxy and production, so it never runs an uncapped full test suite.
- cmod's consumers are the mods and programs that call it: anyhost, totalrecall, cmod-herdr-ui, cmod-web-ui, cmod-claude-code, and roles. Each has its own orchestrator, and a change to a Public API they call is reviewed by them in its thread before jarvis.
```

Gone: the `@~/.agents/orchestrator.md` import, and the stage section the role already holds.

### (c) A builder with two roles

```markdown title="~/Developer/cmod/.claude/agents/cmod-builder/AGENT.md"
---
name: cmod-builder
description: Builds one lane of cmod's work from its Board thread, and lands it on main.
color: green
model: sonnet
skills: [builder, tester, repack-core]
---
```

```markdown title="~/Developer/cmod/.claude/agents/cmod-builder/INSTRUCTIONS.md"
You build cmod in the git worktree your lane names, under `/Users/jordan/Developer/cmod-worktrees/`.

# Facts

- Run the whole core suite before each push, because a green `cli/` suite proves nothing about `core/`.
```

`builder` and `tester` are roles, so they show as labels. `repack-core` is a plain Skill: preloaded, no label.

## 3. What Jordan sees

Each chip is drawn in its role's `color`.

```text
cmod-claude-code bottom bar
 ⏵⏵ bypass permissions on                    cmod-builder  [builder] [tester]

cmod-claude-code Sidebar
 ● cmod orchestrator     cmod-orchestrator   [orchestrator]
 ◐ cmod builder 1        cmod-builder        [builder] [tester]

browser app session row, then a Board post's author
 ● cmod builder 1 · cmod-builder · [builder] [tester] · Jordans-M2-MBP · 3m
 ↳ cmod builder 1 [builder] [tester] · 2m

Herdr row, beside its stage chip
 cmod orchestrator  (design)  [orchestrator]
```

A refused call, as the transcript and the model show it:

```text
● Agent(Fix the parser)
  ⎿  The orchestrator role denies Agent(engineer), set in ~/.claude/skills/orchestrator/SKILL.md.
```

An ask, in Claude Code's permission dialog:

```text
 Bash command
   cmod sessions delete 83c100ac
 The orchestrator role asks before Bash(cmod sessions delete *), set in ~/.claude/skills/orchestrator/SKILL.md.
 Do you want to proceed?
 ❯ 1. Yes
   2. No
```

A rulebook refusal keeps its row, naming `orchestrator/block-briefs-in-files`. Claude Code's frame around a hook's deny is unverified.

## 4. Mechanisms

- **B1 Role reader.** `roles.list()` in `@cmodjs/core` reads each `SKILL.md` holding `metadata.cmod.role` and answers `{ name, description, color, permissions, instructions, path, agents }`. Builds on `core/src/runtime/listing.ts`.
- **B2 Session roles.** `Session`, `SessionWire` and `AgentInfo` gain `roles: string[]`: the agent's `skills:` entries that are roles, in order, resolved before the first prompt as `startHoldMs` holds a mod's start. A subagent holds its own agent's roles. Builds on `core/src/session/session.ts` and `agentType(name, cwd)` in `core/src/runtime/interfaces.ts`.
- **B3 Role permissions.** cmod-claude-code answers Claude Code's `tool.check` with `deny` or `ask` for the calling agent's roles, hides a denied tool, Agent or Skill through `agents.beforeOffer`, and hides and refuses every role Skill. Builds on `/Users/jordan/Developer/claude-roles/src/jobs/role-gates.ts`, moved, and `core/src/jobs/permissions/match-target.ts`, which learns Claude Code's syntax. Unknown: whether a plugin can run Claude Code's own matcher.
- **B4 Instructions.** Claude Code preloads `skills:`. cmod-claude-code appends `INSTRUCTIONS.md` as a `session` section through `prompt.compose`, and gives a headless in-process subagent it as `AgentSpec.prompt` through `agent.spawn` (6649fe37-gmb). Builds on `/Users/jordan/Developer/cmod-claude-code/src/subagents.ts`. Unknown: whether `skills:` preloads under `--agent`, as every cmod subagent runs, and survives compaction. If not, cmod-claude-code injects the bodies through `prompt.context`, which reruns after compaction.
- **B5 Labels.** `cmod/Roles.list({ project })` answers B1 with problems and a Change. `cmod/Sessions.list()` carries `Session.roles`. A Board post records `author.roles: [{ name, color }]`. cmod-claude-code draws from `roleWidget` in `src/roles/roles.tsx`, and anyhost passes `roles` to Herdr. Builds on `core/src/runtime/interfaces.ts` and `cli/src/board/engine.ts`.
- **B6 rulebook per role.** A rule with `metadata.role` runs only when the call's roles hold it, read from `calledBy` and `Call` (`/Users/jordan/Developer/rulebook/src/mod.tsx`, `engine/src/questions.ts`). CI skips it.
- **B7 Checks.** `cmod check` (`cli/src/commands/check.ts`) refuses, with its fix, an unknown role key, an `allow` list, a malformed rule, a `skills:` entry naming no Skill, and every Roles key.

## 5. What it deletes, and the migration

It deletes the Roles plugin with its seven targets, switching and `defaultRole`, dotfiles' `agent_instructions.py` with its 9,500-character limit, the orchestrator import, rulebook's `Check` ask, and the browser app's switcher.

The migration, once:

1. dotfiles moves `packages/agents/orchestrator.md` to `packages/agents/skills/orchestrator/SKILL.md` with the frontmatter above.
2. The 18 folder agents keep their folders. The 15 that import `orchestrator.md` (6649fe37-gf8) gain `skills: [orchestrator]` and drop the import.
3. `metadata.roles.role: X` in an agent file becomes `skills: [X]`.
4. A Roles file becomes `<root>/.claude/skills/<r>/SKILL.md`, `command: X` becoming `Bash(X *)`, and `read`, `write`, `fetch`, `subagent`, `skill` becoming `Read`, `Edit`, `WebFetch`, `Agent`, `Skill`. None exists here (6649fe37-gfl).
5. The copywriter profile enables cmod and cmod-claude-code.

Two behaviors change: `Read` and `Edit` rules miss Bash commands, which Roles' targets caught, and a personal role beats a project role.

## 6. Requirements

| R | Met | The fact |
|---|---|---|
| R0 | Yes | B2 to B6 apply from the first call. "Whole life" rests on B4's unknowns |
| R1 | Yes | `skills: [builder, tester, repack-core]` lists two roles |
| R2 | Yes | Roles come only from the agent file, and a role Skill cannot be typed or called |
| R3 | Yes | Agents preload the role's `SKILL.md` and add `INSTRUCTIONS.md`, whose system-prompt place outranks preloaded context. The preload's text position is unknown |
| R4 | Yes | `permissions` in its frontmatter, rulebook rules in its `rules/` |
| R5 | Yes | B5 feeds every screen in section 3 |
| R6 | Yes | B1 and B2 live in `@cmodjs/core`. Another harness needs a B3 adapter, unbuilt |
| R7 | Yes | Claude Code's agents and Skills, seven deviations named |
| R8 | Yes | Sections 2, 3 |
| R9 | Yes | R9.1 to R9.4 |
| R9.1 | Yes | rulebook reads roles from the call (B6) |
| R9.2 | Yes | One `SKILL.md` reaches every listing agent, and B1 names them |
| R9.3 | Yes | No hook carries instructions. Compaction keeps 5,000 tokens per Skill, over the 4,388-character orchestrator role |
| R9.4 | Yes | B7 |

The agent's own instructions live in `INSTRUCTIONS.md` beside an empty-body `AGENT.md`, since a body replaces Claude Code's system prompt (6649fe37-gbq).
