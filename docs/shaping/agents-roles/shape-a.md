---
shaping: true
---

# Shape A: Ansible roles

## 1. Precedent mapping

Precedent: Ansible roles (docs.ansible.com, `playbooks_reuse_roles`), copied whole.

| Ansible | Ours |
|---|---|
| A role folder, `roles/<name>/` | A role folder, `.agents/roles/<name>/` |
| The search path: `roles/` beside the playbook, then `roles_path` (`~/.ansible/roles`). The first match wins | `<project>/.agents/roles/`, then `~/.agents/roles/`. A project role replaces a personal role of the same name |
| `meta/main.yml`: `galaxy_info.description` and `dependencies:` | `ROLE.md` frontmatter: `description:` and `dependencies:` |
| `tasks/main.yml`: what the role does | `ROLE.md` body: the role's instructions |
| `library/`: modules a role carries | `rules/`: rulebook rules a role carries |
| A play's `roles:` list, run in order | An agent's `roles:` list, applied in order |
| The play's `tasks:` run after its roles | The agent's INSTRUCTIONS.md comes after its roles' instructions |
| Dependencies run before the role. A role runs once per play | The same |
| Every task of every role runs. A play cannot drop one | Every `deny` and `ask` of every role holds. An agent cannot drop one |
| A play's roles are fixed when the playbook is parsed | A session's roles are fixed when it starts |
| `'x' is not a valid attribute for a Play` and `the role 'x' was not found in <paths>` | `cmod check` errors in the same words |

Deviations, each with the requirement it serves:

- `ROLE.md` merges `meta/main.yml` and `tasks/main.yml` into one Markdown file, as SKILL.md does. R8.
- `deny` and `ask` have no Ansible part. R4.
- `color` has no Ansible part. R5.
- No `defaults/`, `vars/`, role parameters, or `allow_duplicates`. A role is the same for every agent. R0, R3.
- No `include_role` or `import_role`. No role enters mid-run. R2, X1.
- No handlers, files, or templates. Nothing is copied onto a host.
- An Ansible `library/` module stays usable by later roles in the play. A role's rules apply only to agents that hold the role. R4.
- The folder is `.agents/`, not `.claude/`, which is Claude Code's and moves per profile with `CLAUDE_CONFIG_DIR`. `~/.agents/` already holds `orchestrator.md` and `skills/`. R6.

## 2. Jordan's UX: the files he writes

```text
~/.agents/roles/                          personal roles, every project
│                                         (dotfiles: packages/agents/roles/, stowed)
├── orchestrator/
│   ├── ROLE.md                           instructions, deny, ask, color
│   └── rules/
│       └── block-edits-in-other-projects.ts   rulebook rule for orchestrators only
├── developer/
│   └── ROLE.md
└── builder/
    └── ROLE.md
<project>/.agents/roles/<name>/ROLE.md    a project's own role, replaces a personal one
<project>/.claude/agents/<agent>/AGENT.md        lists roles: [...]
<project>/.claude/agents/<agent>/INSTRUCTIONS.md the agent's own instructions, after its roles'
```

`ROLE.md` frontmatter holds `description`, `color`, `dependencies`, `deny`, and `ask`. `deny` and `ask` take Roles 5.0.1's seven targets (`command`, `read`, `write`, `fetch`, `subagent`, `tool`, `skill`) and an optional `reason`. The body is the role's instructions.

### (a) The orchestrator role

The body is `/Users/jordan/dotfiles/packages/agents/orchestrator.md` byte for byte, with one line changed. Each heading below stands for its section's current text, unchanged.

```markdown title="~/.agents/roles/orchestrator/ROLE.md"
---
description: Owns a project's triage, designs, Decisions, and releases, and hands the code to builders.
color: blue
deny:                                   # refused, and hidden from Claude's offer
  - subagent: [engineer, designer]
    reason: Builders write the code. Brief your lane builder in its thread and @mention it.
ask:                                    # Claude Code asks Jordan before the call runs
  - write: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.rs", "**/*.py", "**/*.php"]
    reason: Builders write the code. Approve only a fix no builder can make.
---
# Orchestrator

- You are your project's orchestrator, named `<project>-orchestrator` ...
- Builders write the code. You decide what they build and judge what they return.
- Every other project has its own orchestrator ...

### Keep every piece of work as one thread in your project's channel with /board
### Never touch another project's code
### Take on new work with /plan-work
### Follow your channel, and triage it on a 30-minute tick while it holds work
### Move every thread through every stage
### Run your Board yourself, in your own session
### Design by copying one whole Precedent with /precedent
### Brief a builder in the thread's body, and hand it the thread by @mentioning it
### Judge a builder's report by running it
### Ask Jordan only what changes a Capability, the UX, or the money
### Fix the system that let a mistake through with /remember
```

The changed line is in the tick command: "in orchestrator.md" becomes "in your orchestrator role", since that file no longer exists.

A role's rulebook rule lives in its `rules/` folder, which decides its role, so it carries no `metadata.role`. rulebook names it `orchestrator/block-edits-in-other-projects`, as `plugins: { global: './rules' }` names `global/<rule>` today.

```ts title="~/.agents/roles/orchestrator/rules/block-edits-in-other-projects.ts"
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { defineRule } from '@cmodjs/rulebook'

const WRITE_TOOLS: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

function repositoryOf(path: string): string {
  for (let folder = path; dirname(folder) !== folder; folder = dirname(folder)) {
    const git = join(folder, '.git')
    if (!existsSync(git)) continue
    if (!statSync(git).isFile()) return folder
    return /^gitdir: (.*)\/\.git\/worktrees\//m.exec(readFileSync(git, 'utf8'))?.[1] ?? folder
  }
  return ''
}

export default defineRule({
  description: "Don't change another project's files as an orchestrator.",
  message: "An orchestrator changes only its own project. File a task in your channel for that project's orchestrator, as /board says.",
  files: ['**'],
  create(context) {
    const call = context.call
    if (call === undefined || !WRITE_TOOLS.has(call.tool)) return {}
    const target = String(call.input.file_path ?? call.input.notebook_path ?? '')
    const own = repositoryOf(call.cwd)
    const touched = repositoryOf(dirname(isAbsolute(target) ? target : resolve(call.cwd, target)))
    if (own !== '' && touched !== '' && touched !== own) context.report({ node: context.sourceCode.ast })
    return {}
  },
})
```

### (b) The cmod-orchestrator agent

```markdown title=".claude/agents/cmod-orchestrator/AGENT.md"
---
name: cmod-orchestrator
description: |
  cmod's orchestrator. Owns its triage, designs, Decisions, and
  releases, hands each thread to a builder, and judges what returns.
roles: [orchestrator]
color: blue
model: opus
effort: high
metadata:
  totalrecall:
    memory: project
    history: linear
---
```

```diff lang="markdown" title=".claude/agents/cmod-orchestrator/INSTRUCTIONS.md"
-@~/.agents/orchestrator.md
-
 You own orchestration and the Architecture.

 ### Start every turn from your Board inbox
 ### Move every thread through each stage on the thread
 # Facts
 (every line below the import stays as it is today)
```

### (c) A builder agent with two roles

php-sharp's real builder. The `builder` role depends on `developer`, so php-sharp-builder lists both and `developer` applies once.

```markdown title="php-sharp/.claude/agents/php-sharp-builder/AGENT.md"
---
name: php-sharp-builder
description: Builds one PHP# lane's briefed Board threads through /implement, on the test host over ssh.
roles: [developer, builder]
model: sonnet
ssh: enabled
---
```

```markdown title="php-sharp/.claude/agents/php-sharp-builder/INSTRUCTIONS.md"
You are one PHP# lane's builder. Each task you get is a post that @mentions you with `/implement` in its Board thread: run the `implement` skill on that thread and follow it exactly.
```

```markdown title="~/.agents/roles/developer/ROLE.md"
---
description: Writes code test first and lands its own commits.
color: green
deny:
  - command: [git push --force, git reset --hard]
    reason: Land with git pull --rebase and git push.
---
Write each test and watch it fail before the code that passes it, with /tdd.
Run the whole suite before each push, then `git pull --rebase` and `git push`.
```

```markdown title="~/.agents/roles/builder/ROLE.md"
---
description: Builds one lane's Board threads, one at a time, for its orchestrator.
color: cyan
dependencies: [developer]
deny:
  - command: cmod board label
    reason: Your orchestrator labels threads. Report in the thread and @mention it.
---
You own one lane. Claim the thread your orchestrator @mentions, build it, run its Done when command, and report in the thread.
```

## 3. What Jordan sees

The agent reads one section after Claude Code's own system prompt, which stays whole because AGENT.md has no body:

```text
Role: developer (Writes code test first and lands its own commits.)
<developer's body>
Role: builder (Builds one lane's Board threads, one at a time, for its orchestrator.)
<builder's body>
Agent: php-sharp-builder
<INSTRUCTIONS.md>
```

cmod-claude-code's bottom bar. The labels take no press, and shift+tab does nothing.

```text
──────────────────────────────────────────────────────────────
> _
──────────────────────────────────────────────────────────────
  php-sharp-builder  developer  builder                ctx 38%
                     (green)    (cyan)
```

cmod-claude-code's Sidebar, each session row. The row's layout belongs to th_xyvrjmudqg4r, which has not shipped.

```text
 Sessions
 ● cmod orchestrator           orchestrator
 ● php-sharp builder engine    developer builder
 ● jarvis                      (no roles)
```

The browser app's session row (`agents-nav.tsx`):

```text
┌────────────────────────────────────────────┐
│ php-sharp · 2m              ⎇ engine        │
│ php-sharp builder engine  developer builder │
│ Parser lands the match arm                  │
└────────────────────────────────────────────┘
```

The browser app's Board post (`board.tsx`), with roles recorded at post time:

```text
 (cmo)  cmod-orchestrator  orchestrator   #cmod  04:51
        Design v4: agents, roles and rules ...
```

Herdr's row (`herdr/sessions/main.js`):

```text
 php-sharp  · 2m  ⎇ engine                    ● working
 ✻ php-sharp builder engine
 [developer] [builder] (build)  Parser lands the match arm
```

A refused `deny` call, worded by Roles 5.0.1's `reasonOf` in `src/jobs/role-gates.ts`:

```text
⏺ Agent(engineer)
  ⎿  The orchestrator role refuses the engineer subagent. Builders write the code. Brief your lane builder in its thread and @mention it.
```

An `ask` call, in Claude Code's permission dialog:

```text
The orchestrator role asks before edits to **/*.ts, **/*.tsx, **/*.js, **/*.rs, **/*.py, **/*.php. Builders write the code. Approve only a fix no builder can make.
```

A refused rulebook rule, formatted by rulebook's `engine/src/report.ts`:

```text
Edit to /Users/jordan/Developer/anyhost/src/serve.ts refused. Fix every error, then edit again.

  1  error  orchestrator/block-edits-in-other-projects  An orchestrator changes only its own project. File a task in your channel for that project's orchestrator, as /board says.
```

A dead key or an unknown role, from `cmod check`, which exits 1:

```text
~/.agents/roles/builder/ROLE.md: 'lasts' is not a valid key for a role. Delete it. A role holds description, color, dependencies, deny, and ask.
.claude/agents/php-sharp-builder/AGENT.md: the role 'buider' was not found in <project>/.agents/roles:~/.agents/roles. Did you mean builder?
```

## 4. Mechanisms

- **A1. Role reader.** cmod core parses each `ROLE.md` in both folders. It answers `roles.list()` in `core/src/mod.ts` and a new interface, `cmod/Roles.list({ project })`, with `{ roles, problems }`, each role's agents from `core/src/runtime/listing.ts`, and a Change when a role file changes. It builds on `core/src/runtime/interfaces.ts`.
- **A2. Resolution at start.** cmod reads the agent's `roles:` through the harness's `agentType(name, cwd)` (`core/docs/session.md`), as it reads `single-instance` today, and resolves dependencies first, each role once. It holds the session's start until then, so the first call is gated. `Session`, `SessionWire` (`core/src/session/session.ts`), and `AgentInfo` gain `roles: string[]`. A subagent resolves from its own `agentType`. Role content is read at start and on `cmod sessions reload`, as a play reads roles at parse.
- **A3. Checks.** `cli/src/commands/check.ts` refuses an unknown key, an unknown role, a dependency cycle, and an `@` import in INSTRUCTIONS.md, each with its fix.
- **A4. Composition.** cmod-claude-code composes the section above through `prompt.compose` in every session's own process. Every interactive Agent call is its own cmod subagent since cmod-claude-code 0.1.19. A headless session's in-process subagent gets the section as its prompt through `agent.spawn` (6649fe37-gmb). It builds on `/Users/jordan/Developer/cmod-claude-code/src/subagents.ts`.
- **A5. Gates.** cmod-claude-code applies `deny` through `beforeOffer` and `tool.check`, and `ask` through `tool.check`, moving the matcher from claude-roles' `src/jobs/role-gates.ts` onto core's `core/src/jobs/permissions/`.
- **A6. Claude Code labels.** `roleWidget` in cmod-claude-code's `src/roles/roles.tsx` draws `Session.roles` in each role's color, and so does the Sidebar row.
- **A7. rulebook.** The engine's `Call` in `engine/src/api.ts` and the mod's `calledBy` in `src/mod.tsx` gain `roles: { name, path }[]`. rulebook loads each `<path>/rules/` as a rule folder named after the role, and runs it only on calls whose roles include it. `check --staged` and CI hold no session, so they skip role rules.
- **A8. The browser app.** `cmod-web-ui/cli/src/app/components/agents-nav.tsx` draws `Session.roles`. `screens/board.tsx` draws `author.roles: [{ name, color }]`, which cmod's Board records at post time. `screens/roles.tsx` reads `cmod/Roles.list` and turns read-only.
- **A9. Herdr.** `cmod-herdr-ui/herdr/sessions/main.js` draws a `chip` per role. anyhost's list and pulse pass `roles` through (6649fe37-gh3). Colors come from `cmod/Roles.list` through `herdr/feed.js`.
- **A10. dotfiles.** `packages/agents/orchestrator.md` moves to `packages/agents/roles/orchestrator/ROLE.md`, stowed to `~/.agents/roles/`, which every config root reads, the copywriter profile's included.

## 5. What it deletes, and the migration

Deleted:

- The claude-roles plugin: `roles/Roles`, its view, `list_roles`, `order`, `lasts`, `after`, `cycle()`, `defaultRole`, and per-session role state.
- In cmod-claude-code: the `nextRole` hotkey (shift+tab), `/role`, `/roles`, `/<role>`, and the pill's press.
- In the browser app: the role switcher and `roles/Roles` reads in `routes/sessions.ts` and `routes/roles.ts`.
- In rulebook: the `rulebook/Rules` Check ask (`src/mod.tsx:102-107`) and the `metadata: { role }` convention.
- In dotfiles: `packages/agents/hooks/agent_instructions.py` and its bindings, the `@~/.agents/orchestrator.md` import, and the INSTRUCTIONS.md 9,500-character clause of `block-long-prompts.ts`.

Migration, once:

- 19 folder agents exist today, not 18. `constructor-orchestrator` appeared at 04:27 (`ls */.claude/agents/*/AGENT.md`). The 16 that import `@~/.agents/orchestrator.md` gain `roles: [orchestrator]` in AGENT.md and lose the import line: anyhost, claude-inbox, claude-roles, cmod-claude-code, cmod-herdr-ui, cmod-web-ui, cmod-web-ui-v11, cmod, constructor, copium, dent, oneclaude, php-sharp, rulebook, totalrecall, and dotfiles. php-sharp-builder gains `roles: [developer, builder]`. jarvis and project-manager hold no roles until their owners list some.
- Role files: none to move. No `.claude/cmods/roles/` file exists under `~/Developer`, `~/dotfiles`, or `~/.claude` on this Mac, and no agent file holds `metadata.roles.role`.

## 6. Fit against each requirement

| R | Meets | The fact |
|---|---|---|
| R0 | Yes | A1 to A7 give each agent its roles' instructions and rules, then its own, for life |
| R1 | Yes | `roles: [developer, builder]` is a top-level key, and Claude Code 2.1.353 keeps an unknown key unread (6649fe37-gbq) |
| R2 | Yes | Roles resolve once at start (A2), and every switching path is deleted |
| R3 | Yes | `ROLE.md`'s body comes first, then INSTRUCTIONS.md (A4) |
| R4 | Yes | `deny` and `ask` sit in `ROLE.md`. Rulebook rules sit in the role's `rules/` folder (A7) |
| R5 | Yes | A6, A8, and A9 draw labels on all five screens. Herdr's depends on anyhost's change, agreed but not built |
| R6 | Yes | cmod core reads `.agents/roles/`. A harness adapter only composes and gates |
| R7 | Yes | Ansible roles, mapped part by part in section 1 |
| R8 | Yes | Section 2 lists every path and content, and section 3 every screen |
| R9.1 | Yes | Roles ride on rulebook's `Call`. The Check ask is deleted |
| R9.2 | Yes | One `ROLE.md` reaches every agent listing it, and `cmod/Roles.list` lists each role's agents |
| R9.3 | Yes | No hook context carries instructions (A4) |
| R9.4 | Yes | `cmod check` refuses dead keys and unknown roles with the fix (A3) |

Unknown, not verified by me:

- `prompt.compose` behavior and whether it caps size. It is cited from 6649fe37-gmb, and no cmod-claude-code code calls it today (`grep compose src` finds none).
- Whether cmod can hold a session's start until its roles resolve. Design v2 cites `startHoldMs`, which I did not trace.
- Whether rulebook can load a rule folder per call rather than per config, and how a rule there resolves `@cmodjs/rulebook`.
- Claude Code's frame around a refusal and its ask dialog. The sentences inside are exact.
- The Sidebar row layout, which th_xyvrjmudqg4r owns.
- Role files on devbox and Mac Studio. Only this Mac was searched.
