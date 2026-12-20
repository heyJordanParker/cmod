---
shaping: true
---

# Agents, roles and rules: Shaping

## Energy Level

Broad: Jordan asks for a rewire across cmod, cmod-claude-code, rulebook, the clients and dotfiles, with one system Precedent defining the format. The work removes a plugin (Roles), a hook (dotfiles' agent_instructions.py) and an import convention, and adds one cmod Capability.

## Requirements

| R | Requirement | Source | Status |
|---|-------------|--------|--------|
| R0 | Jordan defines a role once and lists roles on agents, and every agent runs under its roles' instructions and rules, extended by its own, for its whole life | frame Outcome | Core Goal |
| R1 | An agent lists its roles in its own file's frontmatter, many per agent | Jordan 02:12Z "agents will have a list of roles in their frontmatter", "1:many" | Must-have |
| R2 | A session's roles never change while it runs: no switching by key, command, Skill, call, or turn | Jordan 02:12Z "manual switching ... will go away", "perisstent" | Must-have |
| R3 | A role holds shared instructions every agent listing it gets, and each agent adds its own after them in its agent file | Jordan 02:12Z "SHARED instructions ... extend that with custom instructions in their agent file" | Must-have |
| R4 | A role holds its rules: what its agents may not do or must ask before doing, and rulebook rules that apply only to it | Jordan 02:12Z "define behavior & rules", "rulebook will then support PER role rules" | Must-have |
| R5 | 🟡 Roles classify agents wherever a session shows or is judged | Jordan 02:12Z; Jordan th_fxw7zpeo2in4-gwj | Must-have |
| R5.1 | 🟡 Each session's roles show as labels: cmod-claude-code's bottom bar and session list, the browser app's session rows and Board authors, Herdr's rows | Jordan 02:12Z "label those & make sure they're visible everywhere"; 02:42Z "cmod doesn't have a FUCKING SIDEBAR" | Must-have |
| R5.2 | 🟡 Another mod reads an agent's roles through a cmod API and keys its own rules on them, as anyhost keeps a builder's sessions in R2 for 30 days after the last turn | Jordan th_fxw7zpeo2in4-gwj "I want agents to be CLASSIFIED in some SENSIBLE way & for us to have different rules based on that. Likely we'll use the roles for that." | Must-have |
| R6 | Roles are cmod's own Capability, not a separate plugin, and hold for any harness cmod runs | Jordan 02:12Z "roles should move to core cmod"; cmod's harness and client agnostic norm | Must-have |
| R7 | One system Precedent defines the role and agent format | Jordan 02:12Z "needs a system precedent to define what our custom format even IS" | Must-have |
| R8 | Jordan knows every file he writes: its path, its content, and what each screen shows from it | Jordan 02:42Z "what files do I write? fucking where?" | Must-have |
| R9 | The rewire fixes the problems agents hit | project manager th_uzvthcr7dre2-gat | Must-have |
| R9.1 | No per-call asks between plugins to decide a role's rules (P1: 4,000 to 75,261 asks a minute) | P1 | Must-have |
| R9.2 | A shared behavior reaches every agent of a role, and Jordan sees which agents have it (P10, P11) | P10, P11 | Must-have |
| R9.3 | Instructions carry no hook size limit (P9: 9,500 characters, hit 7 times in a day) | P9 | Must-have |
| R9.4 | A dead or unknown key in a role or agent file is refused with its fix (P5) | P5 | Must-have |

## Boundaries

| X | Boundary |
|---|----------|
| X0 | No change to Claude Code itself; only what its plugins and agent files allow |
| X1 | No role switching of any kind, by hand or by code |
| X2 | An agent's model, effort and other launch settings (P6, P7) stay out; they are th_nyjauepum5vd's Plan |
| X3 | The CLI extension point from Jordan's 12-17 problem 1 stays out; it is th_guvdd4ccsqax |

## Shapes

- A: Ansible roles: a role is a folder of files cmod reads, and an agent lists role names
- B: Claude Code native: a role is a Skill an agent preloads, with its rules in rulebook and Claude Code's own agent keys
- C: A role is a plugin: each role ships as a mod with its instructions, permission hooks and rulebook rules, and an agent lists the role mods it runs

Each shape is sketched by its own agent in shape-a.md, shape-b.md and shape-c.md beside this file.

## Fit Check

| R | Requirement | A | B | C |
|---|-------------|:-:|:-:|:-:|
| R0 | 🟡 Define a role once, list it on agents, every agent runs under it for life | ✅ | ✅ | ✅ |
| R1 | 🟡 Roles listed in the agent file's frontmatter, many per agent | ✅ | ✅ | ✅ |
| R2 | 🟡 No switching while a session runs | ✅ | ✅ | ✅ |
| R3 | 🟡 Shared role instructions, then the agent's own | ✅ | ❌ | ❌ |
| R4 | 🟡 A role holds deny, ask and its own rulebook rules | ✅ | ✅ | ✅ |
| R5.1 | 🟡 Labels on every screen | ✅ | ✅ | ✅ |
| R5.2 | 🟡 Other mods read roles and key their rules on them | ✅ | ✅ | ✅ |
| R6 | 🟡 cmod core, any harness | ✅ | ❌ | ❌ |
| R7 | 🟡 One system Precedent | ✅ | ✅ | ✅ |
| R8 | 🟡 Every file, path and screen known | ✅ | ✅ | ✅ |
| R9.1 | 🟡 No per-call asks | ✅ | ✅ | ✅ |
| R9.2 | 🟡 Shared behavior reaches every agent of a role, visibly | ✅ | ✅ | ✅ |
| R9.3 | 🟡 No hook size limit | ✅ | ✅ | ✅ |
| R9.4 | 🟡 Dead keys refused with the fix | ✅ | ✅ | ✅ |

Notes:

- A, R3: Claude Code 2.1.353's `prompt.compose` takes an appended `session` section and keeps every engine section (`PromptComposeResult` in `types/claude-code/index.d.ts`), so role bodies and INSTRUCTIONS.md add to Claude Code's prompt with no size limit. This clears shape A's first unknown.
- A, start hold: none is needed. The first `prompt.compose` and every `tool.check` await the session's resolved roles, so no prompt or call runs before them. This clears the second unknown.
- A, R4: rulebook's engine supplies `@cmodjs/rulebook` to a rule file in any folder (`engine/src/modules.ts` in rulebook), so a rule in `~/.agents/roles/<role>/rules/` loads as one in dotfiles does. This clears the third unknown.
- B, R3: whether Claude Code preloads `skills:` under `--agent`, as every cmod subagent runs, and keeps it after compaction is unresearched. B, R6: its permissions use Claude Code's `Bash(...)` and `Agent(...)` syntax and its instructions ride Claude Code's Skill preload, which another harness lacks. B also makes a role a Skill, one name for two things.
- C, R3: its one-file agent puts the agent's instructions in the body, which replaces Claude Code's system prompt (6649fe37-gbq). C, R6: a role installs as a Claude Code plugin, and another harness's install is unknown. C also turns each role edit into a versioned release, which nothing asked for.
- R5.2, every shape: cmod answers each session's roles in `cmod/Sessions` and each role's file in `cmod/Roles`. A role's `metadata.<mod>` map holds that mod's keys, as `metadata.totalrecall` does in agent files today.

Selected: A. The Plan is `docs/plans/agents-roles.md`.
