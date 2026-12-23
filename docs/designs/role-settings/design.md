# A role file takes the settings an agent file takes

## Problem

Jordan wants backup policies he can set for a role, or for one agent, in frontmatter:

> And, again, I want CONFIGURABLE backup policies. Ones we can tweak with roles, specific agents, etc.
>
> We should be able to use frontmatter here. Or in our role files (our role files should suport frontmatter like all of our prompts). And so on.
> <cite>Jordan, 12-23, #th_t2pzmc4hizny-4myjpj</cite>

An agent file sets a mod's setting with a line at its top, such as `history: linear`. A role file has frontmatter too, but reads only `description`, `color`, `permissions`, and `metadata`. The same line there is dropped, and nothing says so. A role takes a setting only under `metadata` and the mod's name.

### Cause

`roleOf` in `core/src/runtime/agents.ts` keeps four keys and drops the rest, where `agentOf` keeps every key it does not know as `settings`.
With it: in a scratch project, `backup: { keep: 30d }` in a role is in no answer of `cmod roles --json`.
Without it: the same line in an agent's file is in that agent's `settings`.

## The cmod program, `cli`

### Capabilities

```diff
  ## Sessions
+ - A person can set once, in a role, what every agent with that role does.
```

### Precedent

Ansible, which roles copy today. A role's `defaults` hold the values each host with it gets, and a value nearer to the host wins.

### API changes

```diff
  .agents/roles/<role>.md
    description, color, permissions
-   metadata: { <mod>: { <setting>: <value> } }
+   <setting>: <value>          the same line an agent file takes

  .agents/agents/<agent>.md
    description, roles, model, effort, color, tools
    <setting>: <value>          no change
```

The values join from the first to the last, and a later one wins: the `default` role, the agent's roles in their order, then the agent's own file. A map joins key by key, so an agent can change one value of its role's policy and keep the others.

A role file that still has `metadata` is named in the errors of `cmod roles`, with the line to write, as an agent file is today. No role file on Jordan's computers has one.

### Depends on

The mod library.

## The mod library, `core`

### Capabilities

none

### Precedent

VS Code: a mod declares its settings in `package.json`, and reads one value, wherever the person set it.

### API changes

```diff
  type Role = {
    name, description, color, instructions, permissions
-   metadata: Metadata
+   settings: AgentSettings
  }

  package.json "cmod"."agentSettings"      no change: it now covers roles too
  session.settings('<mod>')                no change: it answers the joined values
```

### Depends on

none

## Overlaps

- **`metadata` in a role works today,** and `cmod roles --help` shows it. It goes, because an agent file refuses the same word, so a policy moved from a role to an agent would stop
  with an error. One form works in both.
- **#th_t2pzmc4hizny, the backup.** anyhost declares its `backup` setting in its own `package.json`, and decides what a policy can say. cmod only carries the value to it.
- **`telemetry: { keep: "14d" }`,** cmod's own setting, works in a role as soon as this ships.

## UX changes

none on a screen.

## Architecture

1. **One Precedent, whole?** Yes, Ansible for roles.
2. **Does it still hold?** Yes, and better: a role holds its values as an agent does.
3. **From first principles:** a setting has one name and one form, whoever sets it.
4. **Does today's Architecture support it?** `settingsByMod` already sorts an agent's lines by the mod that declares them. It runs on each role as well, and `resolve` joins the results as it joins `metadata` today.
5. **One simple call?** Yes, `session.settings('<mod>')`.

Nobody waits longer. A role file is read once for each catalog, as today.

`Role.metadata` goes in the same version, so it is a major one. The role list of cmod-claude-code and the web app is checked for a use of it before the push.

## Verification

Tests in `core/tests/runtime/agents.test.ts`, red first:

- A role with `backup: { keep: 30d }`, with a mod that declares `backup`: an agent with that role answers it from `settings`.
- The agent's own file says `backup: { keep: forever }`: it wins, and the role's other values stay.
- Two roles set the same key: the later one in the agent's list wins.
- A role with `metadata` is named in `errors`.
- The `default` role sets a key: every agent answers it, and a session with no agent too.

## Done when

- `cmod roles --json` in a scratch project shows a role's setting on the role.
- A real session of an agent with that role answers the setting from `session.settings`.

## Revisions

- 1: the first.
- 2: why `metadata` goes though it works, and a test of the `default` role.
