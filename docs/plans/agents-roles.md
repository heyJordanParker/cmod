# Agents carry roles

Jordan runs about 20 agents across his projects. He needs to say once what every orchestrator, builder or developer does and may not do, see which of those roles each session runs under, and have other mods treat an agent by its role. He uses three Capabilities: a role file he writes once, a `roles:` list in each agent file, and role labels on every screen that shows a session.

Thread th_vi6yvo3y32xb. Shaping: `docs/shaping/agents-roles/`.

## Goal: Jordan defines a role once, and every agent that lists it runs under it for its whole life

### Problem: shared instructions reach an agent only through an import it must remember, under a 9,500-character limit
Solution: a role is one folder Jordan writes, `~/.agents/roles/<role>/ROLE.md` for every project, or `<project>/.agents/roles/<role>/ROLE.md`, which replaces a personal role of that name. Its body is the role's shared instructions. An agent lists `roles: [orchestrator]` in its `AGENT.md` and keeps its own instructions in `INSTRUCTIONS.md`. The agent reads, after Claude Code's own prompt, each role's name, its description, what it refuses and asks before in words, and its body, in the listed order, then its own instructions, with no size limit. `cmod roles` prints every role of a project, its agents, its rules and every problem in its files, where the Roles plugin's `list_roles` tool answered. The 9,500-character limit and the `@~/.agents/orchestrator.md` import go.

```text
~/.agents/roles/                         (dotfiles: packages/agents/roles/, stowed)
├── orchestrator/
│   ├── ROLE.md                          instructions, deny, ask, color, metadata
│   └── rules/block-edits-in-other-projects.ts
├── developer/ROLE.md
└── builder/ROLE.md                      dependencies: [developer]
<project>/.claude/agents/<agent>/AGENT.md          frontmatter, with roles: [...]
<project>/.claude/agents/<agent>/INSTRUCTIONS.md   the agent's own, after its roles'
```

### Problem: a role is a mode a session switches, by shift+tab, a command, or a default
Solution: an agent's roles come only from its `AGENT.md` and are fixed when its session starts. An edit to a role reaches each session at its next start or restart. shift+tab, `/role`, `/roles`, `/<role>`, the pill's press, the browser app's switcher, the default role, and the `lasts` and `after` keys go, with the Roles plugin.

### Problem: a role's rules are asked across plugins on every call, up to 75,261 times a minute
Solution: A role's `color` is one of the eight names an agent file's `color` takes (red, blue, green, yellow, purple, orange, pink, cyan), and each client draws each name in its light and dark value. `ROLE.md` frontmatter holds `deny` and `ask`, each a list of targets (`command`, `read`, `write`, `fetch`, `subagent`, `tool`, `skill`) with an optional `reason`. A role's rulebook rules sit in its `rules/` folder and hold only for its agents. rulebook reads the session's roles once at its start, so no plugin asks another per call.

```markdown title="~/.agents/roles/orchestrator/ROLE.md"
---
description: Owns a project's triage, designs, Decisions, and releases, and hands the code to builders.
color: blue
deny:
  - subagent: [engineer, designer]
    reason: Builders write the code. Brief your lane builder in its thread and @mention it.
---
<today's ~/.agents/orchestrator.md, word for word, with "orchestrator.md" in the tick read as "your orchestrator role">
```

A refused call reads: `The orchestrator role refuses the engineer subagent. Builders write the code. Brief your lane builder in its thread and @mention it.` A role rule refuses in rulebook's format, as `1  error  orchestrator/block-edits-in-other-projects  An orchestrator changes only its own project. ...`

### Problem: Jordan cannot see which roles a session runs under
Solution: each session's roles show as labels in each role's color: cmod-claude-code's bottom bar and session list, the browser app's session rows and Board authors, and Herdr's rows. A label takes no press. The browser app's roles screen turns read-only.

```text
  php-sharp-builder  developer  builder                ctx 38%       bottom bar
 ● php-sharp builder engine    developer builder                     session list
 cmod-orchestrator  orchestrator   #cmod  04:51                      Board author
 [developer] [builder] (build)  Parser lands the match arm           Herdr row
```

### Problem: nothing classifies an agent, so another mod cannot key a rule on its class
Solution: a role is the agent's class. Every mod reads a session's roles and every role's file from cmod, and a role's `metadata.<mod>` map holds that mod's keys, as `metadata.totalrecall` does in agent files today. Worked example: anyhost keeps a session's R2 copy for `keepDays` after its last turn when one of its roles sets it, and keeps every other session. anyhost owns the key and its rule. The rule reaches only sessions whose agent lists a role that sets `keepDays`. A session started with no agent type runs as the default agent in `settings.json`, `cto` on this Mac, whether Jordan or an agent started it: 107 of the 186 sessions active here in the last 30 days, which stay in R2 until their agent lists such a role.

```markdown title="~/.agents/roles/builder/ROLE.md"
---
description: Builds one lane's Board threads, one at a time, for its orchestrator.
color: cyan
dependencies: [developer]
metadata:
  anyhost:
    keepDays: 30
---
You own one lane. Claim the thread your orchestrator @mentions, build it, and report in the thread.
```

### Problem: a dead or misspelled key is silently ignored
Solution: `cmod check` refuses it with the fix, and cmod refuses to start or restart a session whose agent file or roles hold one, printing the same line. A running session keeps the roles it started with, so a typo in a role file never locks a session that could fix it:

```text
~/.agents/roles/builder/ROLE.md: 'lasts' is not a valid key for a role. Delete it. A role holds description, color, dependencies, deny, ask, and metadata.
.claude/agents/php-sharp-builder/AGENT.md: the role 'buider' was not found in <project>/.agents/roles or ~/.agents/roles. Did you mean builder?
```

## Architecture

Precedent: Ansible roles, copied whole. A role folder is `roles/<name>/`; the search path is the project's folder, then the personal one, first match wins; `meta/main.yml` (`description`, `dependencies`) is the frontmatter; `tasks/main.yml` is the body; `library/` is `rules/`; a play's ordered `roles:` list is the agent's `roles:`; the play's own tasks after its roles are INSTRUCTIONS.md; dependencies come first, each role once; roles are fixed when the play is parsed, here when the session starts.

Deviations: `meta/main.yml` and `tasks/main.yml` merge into one `ROLE.md`, as SKILL.md does (R8). `deny`, `ask` and `color` have no Ansible part (R4, R5.1). `metadata` stands where role variables stand, read by mods and never templated (R5.2). No `vars/`, `defaults/`, parameters, `include_role` or handlers (R0, R2). A role's `rules/` hold only for its agents, where a `library/` module serves the whole play (R4). The folder is `.agents/`, not `.claude/`, which is Claude Code's and moves with `CLAUDE_CONFIG_DIR` (R6).

Data and Public API, in `@cmodjs/core`:

```ts
type RoleGate = { target: 'command' | 'read' | 'write' | 'fetch' | 'subagent' | 'tool' | 'skill'; patterns: string[]; reason?: string }
type Role = {
  name: string; path: string; description: string; color: AgentColor; dependencies: string[]
  deny: RoleGate[]; ask: RoleGate[]; metadata: Record<string, JsonValue>; instructions: string; agents: string[]
}
roles.list({ project? }): Promise<{ roles: Role[]; problems: Problem[] }>
sessions.current.roles: readonly string[]   // dependencies first, each once
```

`cmod/Roles.list({ project })` answers the same and tells a `Change` when a role file changes. `cmod/Sessions` `SessionData` gains `roles`. A Board post records `author.roles: [{ name, color }]`.

A session's class travels with it, as a Kubernetes object carries its labels: at its start cmod writes `roles: [{ name, metadata }]`, each role's name and its `metadata` as resolved then, into the session's `cmod_session_metadata` record in its transcript (`sessionMetadataFrom` in `core/src/records.ts`). anyhost reads it there, from R2, for a session that ended or that a machine now off holds, with no role file on the reading machine.

Where each part lives:

- cmod: reads `ROLE.md` files, resolves an agent's `roles:` through `agentType(name, cwd)`, holds `Session.roles`, answers `roles.list` and `cmod/Roles`, moves the gate matcher from claude-roles' `src/jobs/role-gates.ts` into `core/src/jobs/permissions/`, and gains the role checks in `cli/src/commands/check.ts`.
- cmod-claude-code: reads the session's roles and `roles.list` once at its start and holds the composed sections for the session's life, so a role edit never changes a running session's prompt or breaks its prompt cache. `cmod/Roles`' `Change` redraws only the labels and the roles screen. It adds each role's body and INSTRUCTIONS.md as `session` sections through `prompt.compose`, whose first run awaits that one read. Every Agent call in an interactive session is its own cmod subagent session since cmod-claude-code 0.1.19, with its own agent type and its own compose. In a headless session `agent.spawn` puts the subagent's own roles' bodies and INSTRUCTIONS.md ahead of its task. `beforeOffer` drops a denied tool, subagent or Skill, and `tool.check` refuses a denied call and asks before an `ask` one, for the calling agent's type. The bottom bar's pill in `src/roles/roles.tsx` becomes one label per role; the session list's labels land with th_xyvrjmudqg4r.
- rulebook: its `Call` gains `roles: [{ name, path }]`, which its mod fills from `sessions.current.roles` and `cmod/Roles`, and it loads `<role path>/rules/` as a rule folder named after the role, cached per settings and role list, only for a call holding the role. A role rule sets its level and files in its own file, and no config names it. A role named like a config plugin is refused by rulebook with the rename. `check --staged` and CI hold no session and skip role rules. dotfiles adds `**/.agents/roles/*/ROLE.md` to the global config's files, so role bodies get the prompt checks INSTRUCTIONS.md gets.
- The browser app, Herdr and anyhost: draw and pass `roles`, and anyhost's retention rule.
- dotfiles: `packages/agents/orchestrator.md` moves to `packages/agents/roles/orchestrator/ROLE.md`.

Deleted: the claude-roles plugin; cmod-claude-code's `nextRole` hotkey and role commands; the browser app's switcher; rulebook's `rulebook/Rules` `Check` ask and the `metadata.role` convention; dotfiles' `agent_instructions.py`, the orchestrator import, and the 9,500-character clause of `block-long-prompts.ts`.

Migration, once: the 16 orchestrators that import `orchestrator.md` (15 in `~/Developer` and dotfiles-orchestrator) gain `roles: [orchestrator]` and lose the import. php-sharp-builder gains `roles: [developer, builder]`. jarvis and project-manager hold no roles until their owners list some. No Roles file exists on this Mac to move.

## Rabbit holes

- Claude Code keeps an unknown `roles:` key in an agent file unread (6649fe37-gbq).
- `prompt.compose` takes an appended `session` section and keeps every engine section, with no size limit (`PromptComposeResult` in Claude Code 2.1.353's types).
- No start hold: the first prompt and every call await the roles read, so nothing runs before them.
- rulebook's engine supplies `@cmodjs/rulebook` to a rule file in any folder (`engine/src/modules.ts`), so a rule in a role folder loads as one in dotfiles does.

## No-gos

- No role switching of any kind.
- No model, effort or launch settings in a role (th_nyjauepum5vd).
- No CLI extension point (th_guvdd4ccsqax).
- No change to Claude Code itself.

## Landing order

1. cmod: the role reader, `Session.roles`, `roles.list`, `cmod/Roles`, `roles` in `cmod/Sessions`, `author.roles`, the matcher in core, and `cmod check`.
2. cmod-claude-code (composition, gates, switching removed) and rulebook (role rule folders, the `Check` ask removed), in parallel.
3. dotfiles: the orchestrator role and the migration. Then claude-roles retires: each Mac installs cmod from cmod's own marketplace instead of the roles marketplace, which lists both today, then `claude plugin uninstall roles@roles`, then the repository is archived.
4. The labels in cmod-claude-code, the browser app and Herdr, and anyhost's retention rule.

## Verification

1. `cmod check` on an agent listing `buider` exits 1 with the unknown-role line, and on a `ROLE.md` holding `lasts` exits 1 with the dead-key line. `cmod sessions start --agent-type` that agent refuses with the same line, and a session already running keeps its roles.
2. `cmod sessions start "hi" --agent-type php-sharp-builder` in php-sharp, then `cmod sessions read <id> --json`, shows `roles: ["developer", "builder"]`.
3. That session's first request, in its `--debug-file`, carries Claude Code's sections, then the developer body, the builder body, and INSTRUCTIONS.md.
4. A cmod-orchestrator session's `Agent(engineer)` call is refused with the role's text, and its Edit of anyhost's `src/serve.ts` is refused by `orchestrator/block-edits-in-other-projects`.
5. A plain session runs no role rule, and rulebook asks no plugin per call.
6. A new session's very first call, also one made through `cmod sessions call-tool`, is refused when its role denies it (claude-roles th_3c2mvf527crc).
7. The bottom bar, the session list, the browser app's row and Board author, and Herdr's row each show the roles, in screenshots.
8. anyhost reads `roles` from the session's record in R2 for a builder session and for a session with no agent type, keeps the second, and marks its R2 copy to leave 30 days after its last turn.
