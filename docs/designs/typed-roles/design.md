# An agent with several roles gets what each of them sets, and its own file overrides them

## Request

Jordan, on 25 December:

> we should still be able to define the retention per role and per agent in their frontmatter (agents override roles if there's conflict)

An agent's own line replaces what its roles set for that field.

> also we need to make our roles actually work like multiple inheritance with agents – their frontmatter would get combined and overriden by the actual agent

A role's file takes every field an agent's file takes, `model`, `effort`, `color`, and `tools` included, and the agent gets them all.

> ie. role 1 defines field 1 as test, role 2 defines files 1 as test 2, agent gets both

As he typed it, one role says `field: test` and the other `field: test 2`, and the agent gets `[test, test 2]`. Two different fields reach it both, as today. Only a field declared to hold one value, such as `model`, can't hold both.

> fields should have types.

The type of a field says how the roles' values join. A value of another type is named with its file.

## Related requests

> I want CONFIGURABLE backup policies. Ones we can tweak with roles, specific agents, etc. We should be able to use frontmatter here.

> agents to roles is 1:many; they should be defined with a list

> roles are literally different RULES per role

> roles (which I'm not sure we have instructions for but we should start to + roles should get frontmatter & everything)

## Problem

Jordan sets how agents behave once, in a role, and gives an agent several roles. Three things are lost, and nothing says so:

- Two roles set one field: the agent gets the second value, and the first is gone.
- A role sets `model`: its agents get none.
- A field has a wrong value, such as `history: 12`: the mod gets 12.

One case he has today: in parkerlabs, the role `context-engineer` sets `model: opus`, `effort: high`, and `color: purple`. Its agent has the role and sets none of them, and `cmod roles --json` prints null for all three. So that agent does not run on the model he wrote.

### Cause

- `resolve` in `core/src/runtime/agents.ts` joins with `merged`, which joins maps, and lets the later of any other two values win.
- `roleOf` keeps no field of `agentKeys` but `description`, `color`, and `permissions`.
- `declaredSettings` in `cli/src/agents.ts` keeps each declared field's name, and drops its type.

I ran `catalogOf` and `resolve` on role one with `tags: [test]`, `model: sonnet`, and `history: 12`, and role two with `tags: [test 2]`. The agent gets `tags: [test 2]`, no model, and `history: 12`, with no error.

## Why

A person writes a policy once, and builds an agent from the roles it plays.

## Goal

none

## Current state

Each agent file repeats its `model`, `effort`, and settings. An agent with two roles is safe only when they set nothing in common.

## Solution

Every field has a type, and the type says how several roles' values join. The agent's own line replaces the joined value.

| Type | Two roles set it | The agent sets it too |
| --- | --- | --- |
| a list, or a field with no declared type | every value, in the order of the roles, each once | the agent's value alone |
| a map | joined key by key, each key by these rules | the agent's keys replace theirs |
| declared as text, a number, or true or false | the later role's value, and `cmod roles` names both files | the agent's value, and no error |

A field declared as a list also takes one value: `keep: 30d` reads as a list of one.

## User's perspective

A person sets `model: opus` once in the role `orchestrator`. An agent with that role runs on it, and one line in its own file changes it.

One agent he has changes: `context-engineer` in parkerlabs starts to run on `opus` at `high` effort, with a purple badge, as its role already says. No other agent on his Mac changes. The roles `orchestrator`, `architect`, and `builder` each set a `color`, and every agent with one of them has its own.

## UX

`cmod roles` prints two new errors, where it prints the others:

```text
~/.agents/roles/builder.md sets history to 12, and totalrecall takes one of linear, branched.
The roles orchestrator and architect both set effort, so the agent dent-orchestrator runs with
architect's. Set effort in its own file.
```

No `UX.md` changes.

## Architecture

```text
.agents/roles/<role>.md ┐
.agents/agents/<agent>  ├─ catalogOf, core/src/runtime/agents.ts
package.json, each mod  ┘    + check each value against its field's type
  agentSettings: key, type     + join, once: default role, roles in order, the agent
                                 └── AgentRecord: every field already joined
                                       ├── cmod roles, the launch, a mod's agents.list()
                                       └── resolve ~ only sorts the settings by mod
```

- **The fault today:** a value joins only where a mod reads its settings, so every other reader of an agent sees its own file alone. The join moves to where the agent is read, and there is one.
- **A field's types** are JSON Schema's, as `agentSettings` declares them already: `string`, `number`, `boolean`, `array`, and `object`, with `enum`. cmod's own fields get theirs beside them: `model`, `effort`, and `color` are text, and `tools` is a list.
- **A value of the wrong type** reaches the mod as it is written, as today, and is named with its file. A mod decides what an unknown value means. anyhost reads one as `forever`, so a typing mistake deletes no session from the backup.
- **A field no mod declares** can hold several values, so two roles' texts become a list, and nothing is lost. Two maps join by key. From one role it stays as it is written.
- **`description` and `color` of a role** still describe the role where roles are shown. An agent without its own gets the later role's, and the two are never reported as a conflict, because each role has one.
- **`permissions`** join as today. Every role's `deny` and `ask` holds, and an agent's file has no such field.
- **A role holds no `roles`.** Nobody asked for a role of a role.
- **Load:** the join runs once for each read of the files, as the check of roles does today.

1. **One Precedent?** Yes, NixOS modules, in place of Ansible's roles. A system imports several modules, each option has a type, the type says how their definitions join, and the system's own definition can override them.
2. **Do the Modules' Precedents still hold?** Yes. In VS Code a mod declares its settings, with their types, in `package.json`.
3. **First principles:** the files, the type of each field, and the order. The joined agent is worked out from them.
4. **Does today's code support it?** It joins in the wrong place, and that moves.
5. **One call for each action?** Yes. `agents.list()` and `session.settings('<mod>')` answer the joined values.

It deviates twice. NixOS stops at two different texts, and here the agent still starts, on the later role's. NixOS needs a keyword to override, and here the agent's own line is enough, because he said that agents override roles.

### Decision

[0014](/Users/jordan/Developer/cmod/docs/architecture/decisions/0014-roles-join-as-nixos-modules-do.md), on `main`: roles join as NixOS modules do.

## The mod library, `core`

### Capabilities

No line changes:

```diff
  - A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
  - A mod author can keep values for a session, a project, and a computer.
  - A mod author can keep a mod's secrets out of its files.
  - A mod author can give a person options to set.
  - A mod author can draw views, pages, and widgets that every app shows.
  - A mod author can show an HTML page.
  - A mod author can change how a reply is drawn.
  - A mod author can add a command, a tool, permission rules, a schedule, and a program.
  - A mod author can read, search, and follow every session.
  - A mod author can start a session, wait for one, and end one.
  - A mod author can keep a list of sessions current.
  - A mod author can keep something moving for as long as a person can see it.
  - A mod author can reach the agent behind a session, whichever session it runs in now.
  - A mod author can keep a tool, a Skill, or an agent type from an agent.
  - A mod author can see what started a session.
  - A mod author can use files, programs, the network, and a model.
  - A mod author can do everything on the Board that a person can.
  - A mod author can hear and change what an agent does on the Board.
  - A mod author can draw a file of the Board where a text names it.
  - A mod author can publish, read, follow, and delete artifacts.
  - A mod author can draw the artifacts of a post or a reply, and redraw one when it changes.
  - A mod author can offer an interface to other mods, and call theirs.
  - A mod author can read every mod on the computer, and hear when one changes.
  - A mod author can find what a text names, such as an agent or a thread, and open it.
  - A mod author can show a time as every app shows it.
  - A mod author can reach the mod's program on another computer.
  - A mod author can draw a view with no session running, and notify the person.
  - A mod author can test a mod without Claude Code.
```

### Precedent

VS Code's extension API, unchanged.

### API

```diff
  type Role = {
    name, description, color, instructions, permissions, settings
+   model: Model | null, effort: Effort | null, tools: readonly Tool[] | null
  }
  agents.list(), agents.current     ~ each agent's fields and settings hold its roles' too
  session.settings('<mod>')           as today
  package.json "cmod"."agentSettings" as today, and its types are now checked
```

### Depends on

none

## The cmod program, `cli`

### Capabilities

```diff
  ### Mods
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
  ### Sessions
  - A person can find, search, and read every session.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
  - A person can have every agent of a session run on the profile that session runs on.
  - A person can set once, in a role, what every agent with that role does.
- - A person can give an agent several roles, and it gets what each of them sets. (not built)
- - A person can change in an agent's own file what its roles set. (not built)
- - A person can see which value in a role or an agent file has the wrong type. (not built)
+ - A person can give an agent several roles, and it gets what each of them sets.
+ - A person can change in an agent's own file what its roles set.
+ - A person can see which value in a role or an agent file has the wrong type.
  - A person can see which roles and agents a session in a folder runs with.
  - A person can send a session a message.
  - A person can send a message that enters its session once, also when the session restarts, crashes, or ends. (not built)
  - A person can stop a session's turn, end the session, restart it, and delete it.
  - A person can restart a session and still have one of it.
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
  - An agent can answer the question that stops a session it started. (not built)
  - An agent can use a tool, a screen, or the terminal of another session.
  - An agent can reload a session's plugins and Skills.
  - An agent can script sessions in TypeScript.
  - An agent on another computer of the person can read and drive the sessions here.
  - An app can keep a copy of a session, and bring it back.
  - An app can keep its own facts on a session.
  ### The Board
  - A person can post, reply, react, and send files.
  - A person can delete a post, and read each earlier version of one.
  - A person can open any picture of the Board.
  - A person can read a thread as a tree of its replies.
  - A person can group threads in channels, and save a view of them.
  - A person can rename, hide, and delete a channel.
  - A person can move a thread to another channel.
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
  - A person can find a post by a word of the artifact it places.
  - An app can read only the parts of a task or an Inbox item that it draws.
  - An agent can do all of this too.
  - A person can correct a post they sent, and the agent that got it hears the correction.
  - An agent can ask a person, and is woken by the answer.
  - An agent can take a task, so no other agent does the same work.
  - An agent can follow what happens on the Board.
  - An agent can try a check on a Board of its own.
  - A person can read a question that stops a session on the Board, and answer it there. (to remove)
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  ### The Workspace
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

No command changes. `cmod roles --help` says how roles join, and that a role takes every field an agent takes.

### Depends on

`@cmodjs/core`, as today.

## Related work

- Decisions: 0014, above.
- Designs: [role-settings](/Users/jordan/Developer/cmod/docs/designs/role-settings/design.md). This replaces its Precedent and its line "Two roles set the same key: the later one in the agent's list wins."
- [agents-and-roles](/Users/jordan/Developer/cmod/docs/plans/systems/agents-and-roles.md), the system's own file, takes the new Precedent.

## Overlaps

- anyhost decides that the longest of two roles' `keep` holds. It declares `keep` as a list, gets both values, and picks. An agent's own line leaves it one. `keep: 30` or `backup: forever` reaches it as written, and it reads both as `forever`.
- The format of all project files is a design of its own, and takes these rules.

## Plan

1. The tests below, red first.
2. The types reach `catalogOf`, and the join moves there.
3. `Role` gets its three fields, and `resolve` loses its join.
4. `cmod roles --help`, `core/docs/mod.md`, and `agents-and-roles.md`.

## Verification

`env -C core bun test tests/runtime/agents.test.ts`, each red first:

- Roles with `tags: [test]` and `tags: [test 2]`: the agent has both, in that order.
- The agent's own `tags: [mine]`: it has that alone.
- Two maps join by key, and the agent changes one key.
- A role's `model: sonnet` is its agent's model, and the agent's own `opus` wins.
- Two roles with a different `effort`: the later one, and one error that names both. With one in the agent's file there is no error.
- `field: test` and `field: test 2`, which no mod declares: the agent has both, in that order.
- `history: 12`: the mod gets 12, and `cmod roles` names the file and the allowed values.
- One value for a list field reads as a list of one.

## Done when

- Those tests pass on GitHub.
- In a scratch project, `cmod roles --json` prints an agent with both roles' values, and names a wrong type with its file.
- `cmod roles --json` in every project prints the same agents as before, but for `context-engineer` in parkerlabs, which has `opus`, `high`, and `purple`.

## Revisions

- 4: Jordan approved it. The Decision and the Capabilities stand on `main`.
- 2: a field with no declared type keeps both texts, as in his example. A wrong value reaches its mod, where revision 1 dropped it. The one agent that changes is named.
- 1: the first.
