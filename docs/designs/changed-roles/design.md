# A role Jordan changes reaches the running sessions that hold it

## Request

> Build the builder role
> <cite>Jordan, 12-23, on the Proposal that says "You write what a builder does once, and every builder in every project follows it"</cite>

"Every builder" includes the ones that run. Each is told the role's new text at its next prompt.

## Related requests

> agents SHOULD have a live link to their instructions
> <cite>Jordan, 12-21</cite>

> agents to roles is 1:many; they should be defined with a list
> <cite>Jordan, in the design of agents and roles</cite>

> make it so a systme restart will "just work" - things should restore identically, there should be no odd & weird states, and things should be RELIABLE
> <cite>Jordan, 12-06</cite>

## Problem

Jordan writes what a builder does in one file, and the builders at work don't follow it. On 12-23, 7 of the 9 running builders had started before the role existed and did not have its text. `cmod sessions list` showed `builder` on all 9, so he was told that they held it.

### Cause

A role's text enters a session only in the launch of its process. The cmod plugin tells a running session about each changed rule file, in `followRules` in `src/mod.ts`, and that comparison never reads a role.

The event's record: the 7 builders' processes started before the role's file was written, and none was told of it since. The 2 that started after it hold it.

## Why

A correction he writes today is followed today, by builders that run for days.

## Goal

> agents SHOULD have a live link to their instructions
> <cite>Jordan, 12-21</cite>

## Current state

A changed role reaches a session once its process starts again. Until then the session works from the old text, and cmod names the role as if it held the new one.

## Solution

The cmod plugin tells a session about a changed role the way it tells it about a changed rule: a note with the new text, at the session's next prompt.

## User's perspective

- He edits a role once, and every running session that lists it follows it from its next prompt.
- The roles that cmod shows are the ones each session works from, in every turn that starts after the edit.
- No session restarts for it, so no work stops and no conversation is sent again.
- A turn that already runs ends on the old text.
- A role's `permissions` still change at the session's next start, because Claude Code takes them only there.

## UX

1. He adds a line to the builder role.
2. A post reaches "cmod builder 1". Its prompt carries a note: "Your role builder changed, and this is its text from now on:", with the role under it.
3. It works by the new line.

A session whose agent gets or loses a role is told that too: "You now hold the role builder:" with its text, or "You no longer hold the role builder."

No screen changes.

## Architecture

```mermaid
flowchart TB
  file["A role's file"]
  serve["cmod serve: reads roles, and tells each session of a change"]
  plugin["The cmod plugin in the session, new: compares its agent's roles with those the session holds"]
  state["The session's kept values, new: the text of each role it holds"]
  prompt["The session's next prompt, with a note"]
  file --> serve
  serve --> plugin
  state --> plugin
  plugin --> prompt
```

1. **One Precedent?** Claude Code's instruction files, as for rules: what a session holds is compared with what stands on disk, and a note carries the difference.
2. **Does it still hold?** Yes. A role becomes one more instruction text of the same comparison.
3. **First principles:** two facts, the text a session holds and the text that stands now. The session's side is kept with the session, and the other is read.
4. **Does today's Architecture support it?** Yes. `followRules` keeps the rules a session holds in its values, and `roles.onChange` already tells a session that a role's file changed.
5. **One simple call?** No call changes.

- **What a session holds** is each role's text as it stood when its process started. A note replaces it with the text it told.
- **A session that keeps no such value,** as every one that runs on the day this ships, is told its roles whole once. So the 7 builders get their role with no restart.
- **After a compaction** Claude Code sends the launch's text again, so a role that changed since the launch is told again.
- **The cost of a wait:** none is added. The roles are read when the session starts and when a role changes, and a prompt compares two texts in memory.

## The cmod plugin, `src`

### Capabilities

```diff
  - A person can show or hide the Sidebar.
  - A person can open the views of a program that runs on this computer.
  - A person can turn a mod off or on, remove it, and finish its setup.
  - A person can read the Log of every mod's failures.
  - A person can copy a failure, report it, or ask Claude to report it.
  - A person can choose to see a toast for each error of a mod they installed.
  - A person can see a session as a map of its prompts, and jump to one.
  - A person can place each mod's widgets where they want them.
  - A person can reload a session after a plugin changed.
- - A person's running session can follow a rule that changed since it started.
+ - A person's running session can follow a rule or a role that changed since it started.
  - A mod can reach every other session.
```

### Precedent

VS Code's workbench. A rule and a role follow Claude Code's instruction files. No new deviation.

### API

none. The plugin offers no call to other mods here.

### Depends on

The mod library: `roles.list`, `roles.onChange`, and `sessions.current`.

## Related work

- [A running session holds the rules of the installed cmod](../running-session-rules/design.md): this adds roles to its comparison.
- [Every agent of a session runs on its profile](../profile/design.md): for a session on a profile, `roles.list` answers the profile's roles, so the note does too.
- [Agents and roles](../../plans/systems/agents-and-roles.md): what a role's file holds.

## Overlaps

Claude Code's adapter gives a role's text at a launch, and the cmod plugin tells a later change. The adapter keeps the launch, and the plugin the rest.

## Plan

1. The plugin keeps and compares the roles, and the note carries the difference.

## Verification

- `tests/mod.test.ts`: a session of an agent with a role gets no note at its first prompt. After the role's text changes, its next prompt carries the new text once, and the one after it nothing.
- A role added to the agent, and one taken away, each give their note.
- A session with no kept value is told its roles whole, once.
- After a compaction, a role that changed since the launch is told again, and an unchanged one is not.
- In real Claude Code: a running session is asked for the last line of its role, the line is changed, and its next answer gives the new one with the same process id.

## Done when

- A line added to a role is in the next answer of a running session that lists it, and `cmod sessions list` shows the same process as before.
- `cmod roles` and the note give the same text.

## Revisions

- 1: the first.
