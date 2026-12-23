# A session's roles come from the folder it runs in

## Problem

5 of the 14 orchestrators running on Jordan's Mac list no roles: rulebook, dent, copium, totalrecall, and claude-inbox. A rule for
orchestrators would skip them, and nobody would see it. Source: #th_exjukqlf5v52.

- `withAgent` starts a session with the agent file it finds from the session's `cwd`.
- `withRoles` looks for the same file from the session's `project`, and from `cwd` only when `project` is empty.
- In these 5 the record names another repository as `project`, where no agent of that name exists. So the session runs as its agent, and
  cmod answers that it has no roles.

`project` names another folder than the one each of these 5 works in, while `cwd` and `root` name the right one.

## The cmod program, `cli`

### Capabilities

none. "A mod can read the roles a session holds" works again for these sessions.

### Precedent

Claude Code, which finds a session's agents from the folder it runs in. `withAgent` copies it already.

### API changes

none

### Depends on

none

## Overlaps

Any app that shows the project a session works in reads `root` or `repository`, which are right for all 5 today.

## UX changes

none

## Architecture

One rule finds the agent file of a session, when it starts and when it is read: `cwd` first, and `project` only when `cwd` is empty.

```diff
  // withRoles in cli/src/agents.ts
- const folder = session.project || session.cwd
+ const folder = session.cwd || session.project
```

This design leaves `project` as it is recorded. A search for a conversation looks there first, and then in every other folder.

## Verification

- A session whose `project` is one repository and whose `cwd` is another that holds its agent file: it lists that agent's roles. The
  test fails before the change.
- A session in a subfolder of its repository, as cmod-web-ui runs in `cli`: it lists its roles, as today.
- A session with no `cwd` on record: its roles come from `project`, as today.

## Done when

`cmod sessions list --every-project --running --json` lists `orchestrator` and `architect` for all 14 orchestrators on Jordan's Mac, with
no agent file changed.
