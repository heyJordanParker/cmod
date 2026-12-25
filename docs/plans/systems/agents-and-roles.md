# Agents and Roles (cmod)

Precedent: NixOS modules. A system imports several modules, each option has a type, the type
says how their definitions join, and the system's own definition can override them.
Deviations: a role is one file, because it holds only rules and shared instructions. Two
roles that set one value differently give the later one, where NixOS stops. The agent's own
line overrides with no keyword.

## User problem

An agent's instructions and rules live in three places that disagree: the agent file, whose
body replaces Claude Code's own instructions; a dotfiles hook that injects `INSTRUCTIONS.md`
under 9,500 characters; an `@` import of `~/.agents/orchestrator.md`. No system can classify an
agent, so anyhost's backup keys retention on "does it have a parent".

Jordan's requirements:

> roles are literally different RULES per role
> agents will have a list of roles in their frontmatter
> agents to roles is 1:many; they should be defined with a list
> we also should be able to define various SHARED instructions for roles; i.e. we should be
> able to define an orchestrator role, design that & have that shared between ALL
> orchestrators BUT with their ability to extend that with custom instructions in their agent
> file
> rulebook will then support PER role rules
> I want agents to be CLASSIFIED in some SENSIBLE way & for us to have different rules based
> on that.
> roles go into my dotfiles with the rest of our global fucking prompts.
> roles are modeled against HUMAN fucking roles

## Files

- A role is one file: `dotfiles/packages/agents/roles/<role>.md`, stowed to
  `~/.agents/roles/<role>.md`. A project's own role is `<project>/.agents/roles/<role>.md`, and
  replaces a role of the same name. Frontmatter: `description`, `color`, `permissions`
  (`deny`, `ask`), `metadata` (each system's settings under its own key). Body: the shared
  instructions.
- An agent is a folder, `~/.agents/agents/<agent>/` or `<project>/.agents/agents/<agent>/`,
  holding `AGENT.md` (`description`, `roles`, `model`, `effort`, `color`, `metadata`) and
  `INSTRUCTIONS.md`.
- A session with no agent gets `~/.agents/roles/default.md`.

```markdown
---
description: Writes code from a brief and lands it
color: green
permissions:
  deny: ["Bash(git push --force:*)"]
metadata:
  cmod: { telemetry: { keep: 14d } }
  anyhost: { backup: { keep: 7d } }
---
```

## Primitives

```ts
export type RolePermissions = { readonly deny: readonly string[]; readonly ask: readonly string[] }
export type Role = {
  readonly name: string; readonly description: string; readonly color: string
  readonly instructions: string; readonly permissions: RolePermissions
  readonly metadata: Metadata
}
```

```ts
export type AgentType = {
  readonly name: string; readonly description: string; readonly roles: readonly Role[]
  readonly instructions: string; readonly model?: string; readonly effort?: string
  readonly color?: string; readonly metadata: Metadata
}
```

## Capabilities

- Define roles as files and agents as folders that list any number of roles.
- Compose each session's instructions: every role's body in the listed order, then the agent's
  `INSTRUCTIONS.md`, at start and after each compaction, delivered by the harness.
- Answer each session's agent and roles to any system, mod, script or prompt.
- Answer one system's settings for a session: `default`, then each role in order, joined by
  each field's type, then the agent's own lines.
- Draw each session's roles as labels in every client and on its Board posts.

## API

```diff
- agents.list(): Promise<AgentInfo[]>
+ agents.list(): Promise<readonly AgentType[]>
+ roles.list(): Promise<readonly Role[]>
+ Session.roles: readonly Role[]
+ Session.settings(system: string): Metadata
+ LaunchIntent.instructions?: string
+ LaunchIntent.permissions?: RolePermissions
- cmod/Harness agentType(name, cwd)
+ cmod roles [--cwd <folder>] [--json]
```

Deviations from the approved draft, each forced by the code:

- The definition type is `AgentType`, not `Agent`, and `Session.agentType` stays its name.
  `Session.agent` already names the agent id (`ag_`), which outlives the session, and a
  subagent's type, such as Claude Code's `Explore`, has no file, so every matcher matches
  the name.
- `Session.settings(system)`, not `Session.metadata(system)`, because `Session.metadata`
  already holds the session's own metadata.
- `single-instance: true` moves to `metadata: { cmod: { singleInstance: true } }`, read
  through the same settings, so the harness no longer reads agent files.

Rulebook's change, on `session.roles`: a rule names `roles` beside `files`, and runs only for
sessions holding one of them; a rule with no `roles` runs for every session.

```diff
  export default defineRule({
    files: ['@command'],
+   roles: ['engineer'],
    create(context) { ... },
  })
```

## Migration

- `~/.agents/orchestrator.md` becomes `roles/orchestrator.md` (dotfiles).
- Each project's `.claude/agents/<agent>/` moves to `.agents/agents/<agent>/`.
- The seven single-file agents in `~/.agents/agents/` become folders (dotfiles).

## Deleted

- The modes plugin (claude-roles), with shift+tab switching, `/role` and its MCP tool.
- The dotfiles hook that injects `INSTRUCTIONS.md`.
- totalrecall's agent folders.

## Verification

- An agent listing `roles: [orchestrator, reviewer]` starts with both roles' bodies, then its
  `INSTRUCTIONS.md`, in that order.
- `session.metadata('anyhost')` answers the last role's value over `default`'s.
- A project role replaces the user role of the same name.
