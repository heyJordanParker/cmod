# A check of a mod judges the cmod that its folder loads

## Request

> Done when: `cmod check` in a folder with an older copy than the user's either brings that copy up to date or names the step that does, and it updates no other folder's copy.
> <cite>cmod-web-ui's orchestrator, 12-25</cite>

## Related requests

none

## Problem

An agent could not release cmod-web-ui from its folder of drafts. `cmod check` said that the newest cmod it can install there is 35.5.0, while every session in that folder runs 36.0.1. Before that it spent about 3 minutes updating cmod in 39 folders, several of them gone.

### Cause

Claude Code keeps one entry for each folder a plugin was once installed for, and most of those entries stay at the version of that day. It loads the first entry in its list that applies to the folder, whatever its version or scope. An entry for a folder applies to that folder's whole git repository and each worktree of it. On Claude Code 2.1.358 a session in that folder loaded 36.0.1 from every source and read no file of 35.5.0, and `claude plugin update` for that entry answered "already at the latest version" and left it at 35.5.0.

`checkCmodFloor` in `cli/src/commands/check.ts` takes the oldest entry as the cmod that runs. So it starts an update that can't change the entry, and then fails.

## Why

A mod's release waits for this check, and the fix it names takes away what the release needs.

## Goal

none

## Current state

The check judges each folder's old entry, and `cmod update cmod` starts Claude Code once for each entry.

## Solution

An entry counts only when no entry of the same plugin listed before it applies to its folder. The check and the update both go by that.

## User's perspective

- **An agent** checks a mod in a folder with an old entry, and the check passes, because the cmod that runs there is new enough. No other folder is touched.
- **A person** runs `cmod update cmod`, and it takes seconds in place of minutes.

## UX

none

## Architecture

```text
cmod check, the cmod a mod needs
~ ├── for each source, the first entry that applies to the folder is new enough -> pass, nothing is updated
  └── it is older                                                              -> cmod update cmod

cmod update cmod
~ └── each entry that counts, and no other. With the user's copy listed first, that is one for each source
```

`isBehind` in `cli/src/commands/update.ts` asks by version, after the update ran, and goes. One function where the installed plugins are read answers which entry a folder loads, and `loadsIn`, the check, and the update use it.

1. **One Precedent?** Yes, Claude Code's own choice of the copy it loads.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the copy that runs. An entry behind it in the list never does.
4. **Does today's code support it?** Yes. The list of plugins holds each version.
5. **One call for each action?** Yes, `cmod check` and `cmod update`, unchanged.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes.

```diff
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
  - A person can find, search, and read every session.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
  - A person can have every agent of a session run on the profile that session runs on.
  - A person can set once, in a role, what every agent with that role does.
  - A person can give an agent several roles, and it gets what each of them sets.
  - A person can change in an agent's own file what its roles set.
  - A person can see which value in a role or an agent file has the wrong type.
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
  - An agent can answer the question that stops a session it started.
  - An agent can use a tool, a screen, or the terminal of another session.
  - An agent can reload a session's plugins and Skills.
  - An agent can script sessions in TypeScript.
  - An agent on another computer of the person can read and drive the sessions here.
  - An app can keep a copy of a session, and bring it back.
  - An app can read the first prompt of a session that did not start, with the reason.
  - An app can keep its own facts on a session.
  - A person can post, reply, react, and send files.
  - A person can delete a post, and read each earlier version of one.
  - A person can open any picture of the Board.
  - A person can read a thread as a tree of its replies.
  - A person can group threads in channels, and save a view of them.
  - A person can rename, hide, and delete a channel.
  - A person can move a thread to another channel.
  - A person can message one agent, apart from the channels everyone lists. (not built)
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
  - An agent can show a person options to choose from, on the page every agent uses. (not built)
  - A person can open each option for its details. (not built)
  - A person can comment on each option. (not built)
  - A person can send what they chose in an artifact straight to the agent that asked. (not built)
  - A person can look back at each answer they sent, on the page they gave it on. (not built)
  - A person can find a post by a word of the artifact it places.
  - An app can read only the parts of a task or an Inbox item that it draws.
  - An agent can do all of this too.
  - A person can correct a post they sent, and the agent that got it hears the correction.
  - An agent can ask a person, and is woken by the answer.
  - An agent can have the Board wake it about a thread at a time it picks.
  - An agent can take a task, so no other agent does the same work.
  - An agent can follow what happens on the Board.
  - An agent can try a check on a Board of its own.
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

No command changes.

### Depends on

As today.

## Related work

none

## Overlaps

none

## Plan

One change.

## Verification

In `cli/tests/`, each red first:

- The user's cmod is 36.0.1, and the mod's folder has an entry at 35.5.0: the check passes, and Claude Code is asked for no update.
- The user's cmod and the folder's entry are both too old: the check updates the user's copy, once, and passes.
- `cmod update cmod` with one user copy and three old entries asks Claude Code for one update.
- A folder's older entry stands before the user's copy: the check names it as the one that runs, and the update reaches it.
- A folder's newer entry stands after the user's copy: the update skips it.
- A worktree's entry stands after its repository's: the repository's counts for both.

## Done when

- Those tests pass on GitHub.
- `cmod check` in cmod-web-ui's folder of drafts passes on Jordan's Mac and updates nothing.

## Revisions

- 2: the first entry that applies to the folder runs, and its version decides nothing. The builder's runs on Claude Code 2.1.358 ruled out both rules of revision 1.
- 1: the first.
