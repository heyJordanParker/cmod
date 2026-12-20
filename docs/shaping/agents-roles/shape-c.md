---
shaping: true
---

# Shape C: a role is a package

A role is a Claude Code plugin holding its instructions, limits, and rulebook rules. Installing it makes it available. Listing it in an agent's frontmatter makes it apply, for that agent only.

## 1. Precedent: Claude Code's plugin system

| Claude Code plugin system | Role package |
| --- | --- |
| `.claude-plugin/plugin.json`: `name`, `version`, `description`, `dependencies` | The same file. The plugin name is the role name. |
| Components by fixed name: `skills/<n>/SKILL.md`, `hooks/hooks.json` | `ROLE.md` (instructions, limits) and `rulebook/` (rules) |
| `marketplace.json` listing several plugins | `~/Developer/roles/.claude-plugin/marketplace.json` |
| `cmod install`, `cmod update`, `cmod install <name>@<version>` | The same |
| A plugin's `dependencies: [{ name, version }]` | An agent's `roles:`, same entry form |
| `<name>--v<version>` tags, `CHANGELOG.md`, `cmod publish` | Unchanged |
| `cmod link` and Reload | Live edits |

Deviations:

- **D1. Enabled per scope, applied per agent (R0, R1).** A role plugin contributes nothing Claude Code loads, so turning it on in a settings scope changes no session. cmod reads it only for sessions whose agent lists it. `cmod check` refuses any other component.
- **D2. cmod is the one host (R6, R9.1).** A role runs no code.
- **D3. Dependencies live in the agent file (R1).**
- **D4. A session pins its roles at start (R2).** A new version of a listed role reaches a running session only at Reload, as any plugin update does.
- **D5. Several roles publish from one repository (R0, R8).** Today `cmod publish` needs the mod at the repository root.
- **D6. A per-role rule folder (R4).** rulebook loads `<role>/rulebook/` only for calls whose agent holds the role.

## 2. Jordan's UX: the files he writes

```text
~/Developer/roles/                          git repository heyJordanParker/roles
├── .claude-plugin/marketplace.json         written by cmod publish
├── orchestrator/
│   ├── .claude-plugin/plugin.json
│   ├── ROLE.md                             instructions, deny, ask
│   ├── rulebook/require-done-when.ts       rule orchestrator/require-done-when
│   └── CHANGELOG.md
├── builder/                                same shape
├── remote/                                 same shape, replaces ssh: enabled
└── readonly/                               same shape, replaces readonly: true
<project>/.claude/agents/<agent>.md         one file per agent: frontmatter roles:, body
```

### (a) The orchestrator role

`~/Developer/roles/orchestrator/.claude-plugin/plugin.json`:

```json
{
  "name": "orchestrator",
  "version": "1.0.0",
  "description": "Owns a project's triage, designs, Decisions, and releases. Builders write the code.",
  "dependencies": [{ "name": "cmod", "version": ">=28.0.0" }]
}
```

`~/Developer/roles/orchestrator/ROLE.md`, its body today's `~/.agents/orchestrator.md` with the tick text renamed:

````markdown
---
description: Owns a project's triage, designs, Decisions, and releases. Builders write the code.
color: blue
deny:
  - subagent: [engineer, designer, poteto-agent]
    reason: Builders write the code. Hand the thread to your lane's builder by @mention.
  - skill: tdd
    reason: Builders run /tdd. Brief one in the thread.
ask:
  - command: cmod sessions start
    reason: Each lane's builder is long-lived. Start one only for a new lane.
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
  cmod board schedule "$thread" --every 30m --run "{ cmod board tasks <your channel> --json; cmod board tasks --for $CLAUDE_CODE_SESSION_ID --json; } 2>/dev/null | jq -s '[.[].tasks[] | select(.task.state != \"blocked\")] | length' | grep -qv '^0\$' && echo '@[person+$CLAUDE_CODE_SESSION_ID] Triage tick: run the triage tick of your orchestrator role yourself, in this session.'"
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
````

`deny` and `ask` keep Roles 5.0.1's seven targets and patterns. `~/Developer/roles/orchestrator/rulebook/require-done-when.ts` holds only for orchestrators, because only they file briefs:

```ts
import { defineRule } from '@cmodjs/rulebook'

export default defineRule({
  description: 'Give every thread you file a Done when.',
  message: 'Add a Done when with a command that fails today.',
  files: ['@board/*/new.md'],
  create(context) {
    if (!/^(#+ |\*\*)Done when/m.test(context.sourceCode.text)) context.report({ loc: { start: { line: 1, column: 0 } } })
    return {}
  },
})
```

### (b) The cmod-orchestrator agent

`/Users/jordan/Developer/cmod/.claude/agents/cmod-orchestrator.md` replaces `AGENT.md` and `INSTRUCTIONS.md`, minus the import and the stage section the role holds:

```markdown
---
name: cmod-orchestrator
description: |
  cmod's orchestrator. Owns its triage, designs, Decisions, and
  releases, hands each thread to a builder, and judges what returns.
color: blue
model: opus
effort: high
roles:
  - orchestrator
metadata:
  totalrecall:
    memory: project
    history: linear
---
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

### (c) A builder with two roles

`/Users/jordan/Developer/php-sharp/.claude/agents/php-sharp-builder.md`, where `remote` replaces `ssh: enabled`:

```markdown
---
name: php-sharp-builder
description: Builds one PHP# lane's briefed Board threads through /implement, on the test host over ssh. Started by the PHP# orchestrator for the engine, laws or speed lane.
model: sonnet
roles:
  - builder
  - remote
---
You are one PHP# lane's builder. Each task you get is a post that @mentions you with `/implement` in its Board thread: run the `implement` skill on that thread and follow it exactly.
```

### Where each rule sits

- A limit for a role: `deny` or `ask` in its `ROLE.md`.
- A rulebook rule for a role: `~/Developer/roles/<role>/rulebook/<rule>.ts`, named `<role>/<rule>`.

### How Jordan changes and publishes a role

1. `cmod link ~/Developer/roles/orchestrator` once. Sessions read each save, running ones at Reload.
2. Ship: raise `version` in `plugin.json`, add the `CHANGELOG.md` section, commit, `cmod publish orchestrator`.
3. Other machines take it at `cmod update`. `cmod install orchestrator@1.0.0` rolls back.
4. `cmod new --role reviewer` writes a new role.

## 3. What Jordan sees

cmod-claude-code's bottom bar label, which opens the Sidebar's Roles view:

```text
 orchestrator   opus · high   cmod   main

─ Roles ──────────────────────────────────────────
 orchestrator  1.0.0  from roles
   refuses the engineer, designer, poteto-agent subagent
   refuses the tdd Skill
   asks before cmod sessions start
   rulebook: orchestrator/require-done-when
```

The browser app's session row and Board author, and Herdr's row:

```text
 ● cmod-orchestrator   [orchestrator]   working   3m

 cmod-orchestrator  [orchestrator]  · 2m
 Design v2: v1 with every gap from dotfiles...

 ▸ cmod-orchestrator  [design] [orchestrator]
```

A refused call, a role rule refusing a post (rulebook's format), and a role that fails to load, which refuses every call:

```text
The orchestrator role refuses the engineer subagent. Builders write the code. Hand the
thread to your lane's builder by @mention.

Board refused. Fix every error, then send it again.

  1  error  orchestrator/require-done-when  Add a Done when with a command that fails today.

cmod cannot load the orchestrator role: ROLE.md has the unknown key "lasts". Remove it. A
role holds for the whole session.
```

## 4. Mechanisms

- **C1. Role reader.** `core/src/roles/` reads `ROLE.md` of each installed plugin, with code moved from claude-roles `src/definitions.ts` and `src/jobs/role-gates.ts`.
- **C2. Agent roles.** `core/src/runtime/listing.ts` adds `roles` to `AgentInfo`. At start, cmod pins `Session.roles` (`core/src/session/session.ts`) as name, version, and folder, before the first prompt (`startHoldMs` in `core/src/runtime/lifecycle.ts`). A subagent pins its own agent's.
- **C3. Instructions.** cmod-claude-code composes the roles' bodies, then the agent's, in `prompt.compose`, and through `agent.spawn` for a headless subagent (post -gmb).
- **C4. Limits.** cmod's permission job (`core/src/jobs/permissions/`) applies the caller's pinned deny and ask, and drops denied tools, subagents, and Skills from the offer (`core/src/runtime/before.ts`).
- **C5. Role rules.** Pinned roles and folders ride each call into rulebook's `calledBy` (`src/mod.tsx:254`) and `Call` (`engine/src/questions.ts:281`), which loads each `<folder>/rulebook/`.
- **C6. Labels.** `Session.roles` in `cmod/Sessions`, `cmod/Roles.list({ project })` with a Change, `author.roles` on posts (`cli/src/board/engine.ts`), and anyhost's pass-through (-gh3).
- **C7. Packaging.** `cmod new --role`, `cmod publish` of a hookless subfolder plugin, and `cmod check` refusing dead keys, in `cli/src/commands/`.
- **C8. `cmod roles`** prints each role and its agents, as `npm ls` does.
- **C9. Missing roles.** cmod installs a listed role at start (`cli/src/commands/install.ts`), or fails closed with the fix.

## 5. What it deletes, and the migration

Deleted: the Roles plugin and its switching. rulebook's `Check` ask and `metadata.role`. dotfiles' `agent_instructions.py`, `agent_definition.py`, and the 9,500-character limit. `~/.agents/orchestrator.md` and its 16 imports. The `AGENT.md` and `INSTRUCTIONS.md` split. `readonly: true`, `ssh: enabled`, and the `block-writes-by-readonly-agents` rule. Both clients' switchers and shift+tab.

Migration:

1. Publish orchestrator, builder, remote, and readonly from `~/Developer/roles`.
2. Merge each folder agent into one file. `ls */.claude/agents/*/AGENT.md` finds 18 in `~/Developer`, plus dotfiles-orchestrator: 16 orchestrators get `[orchestrator]`, php-sharp-builder `[builder, remote]`, jarvis and project-manager none.
3. debugger, explorer, researcher get `[readonly]`.
4. `lib/session.ts` reads `call.roles` for ssh. The rulebook glob becomes `**/.claude/agents/*.md`.
5. No role files exist here to move. devbox and Mac Studio are unchecked.

## 6. Fit check

| R | Met | Fact |
| --- | --- | --- |
| R0 | Yes | Listed, pinned (C2), applied (C3 to C5). |
| R1 | Yes | Claude Code keeps an unknown `roles:` key (-gbq part 3). |
| R2 | Yes | Pinned at start, no enter or cycle call. |
| R3 | Yes | `prompt.compose` puts role bodies first. **Unknown:** whether it keeps Claude Code's default sections beside an agent body. If not, the body stays in `INSTRUCTIONS.md`. |
| R4 | Yes | `deny`, `ask`, and `<role>/rulebook/`. **Unknown:** how rulebook resolves `@cmodjs/rulebook` in a plugin cache folder. |
| R5 | Yes | C6 reaches every client. |
| R6 | Yes, at a cost | Enforcement is cmod core. Roles install as plugins, as mods do. **Unknown:** another harness's install. |
| R7 | Yes | Claude Code's plugin system, six deviations named. |
| R8 | Yes | Sections 2 and 3 show every path and screen. |
| R9.1 | Yes | Roles pinned once and carried on the call. |
| R9.2 | Yes | `cmod roles` names every agent a role reaches. |
| R9.3 | Yes | No hook context carries instructions. |
| R9.4 | Yes | `cmod check` and session start refuse dead keys with the fix. |

**Unknown:** whether `claude plugin validate --strict` accepts a plugin of only `ROLE.md` and `rulebook/`, whether Claude Code resolves version tags for a subfolder plugin, and how long C9's install takes against the start hold.
