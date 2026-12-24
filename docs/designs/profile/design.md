# Every agent of a session runs on the profile that session runs on

## Request

> create a new setup in your repo; a new profile if you will (be careful to set it up in a way that doesn't require a new login OR you can copy a login file because I'll be going to bed)
>
> then set things up there in whichever way you see fit – using our building blocks but changing them freely
> <cite>Jordan, 12-24</cite>

Each agent that a session on the new profile starts runs on that profile, with the login he has.

## Related requests

> make it so a systme restart will "just work" - things should restore identically, there should be no odd & weird states, and things should be RELIABLE
> <cite>Jordan, 12-06</cite>

> take a look at this & figure out why our settings are transient.
>
> make sure we STAY harness & client agnostic
> <cite>Jordan, 12-19</cite>

> THERE SHOULD BE FUCKIGN ABSTRACTION & ONLY THE FUKCING PLUGIN KNOW S ABOUT CLAUDE CODE.
> <cite>Jordan, 12-19</cite>

> No. This still ends up with me manually switchign between profiles. I want to avoid the repeated /login commands
> <cite>Jordan, 09-30, on one profile for each account</cite>

> agents SHOULD have a live link to their instructions
> <cite>Jordan, 12-21</cite>

> I should be able to start sessions wherever, I should be able to continue them wherever, I should be able to freely move sessions as I need them to.
> <cite>Jordan, 11-10</cite>

> – agents (folder based)
> – roles (which I'm not sure we have instructions for but we should start to + roles should get frontmatter & everything)
> <cite>Jordan, 12-24, on the blocks of the new setup</cite>

## Problem

Jordan tries a new version of our instructions in one session, which runs on a Claude Code profile of its own. Each agent that session starts gets today's instructions, so he can't try the new ones with a team. On 12-24 an agent started from the new profile named the usual `CLAUDE.md` as its first file.

### Cause

`cmod serve` starts every session, with its own environment and what the harness's adapter answers. Neither holds the profile of the session that asked, so Claude Code takes the usual one. A resume, a restart, and a message to an ended session start it the same way.

With it taken away: a session started by hand with the profile's three variables names the profile's `CLAUDE.md` first.
With it back: the same agent, started through `cmod sessions start`, names the usual one.

## Why

He can judge a new version of our instructions on real work, with several agents, while everybody else keeps the usual one.

## Goal

> I hate the system as it is & I'm happy to overspend on this as long as I get something I can actually ENJOY using.
> <cite>Jordan, 12-24</cite>

## Current state

A session on another profile works alone. What it starts, and the session itself after a restart, runs on the usual profile, and nothing says so.

## Solution

cmod keeps the profile a session runs on in that session's record. It starts the session's agents on it, and starts the session itself on it again.

## User's perspective

- He starts one session on the new profile, and its whole team follows the new instructions.
- That holds after a restart, an update, and a night.
- He logs in nowhere.
- A project's own agent gets the new roles too, so no agent mixes the old and the new text.
- He starts and moves such a session on every computer that has the profile, as any other.
- A session on the usual profile starts as it does today.
- One limit: a computer without the profile refuses the session and says so. The session then stays where it runs.

## UX

1. He starts a session on the new profile.
2. It starts an engineer. The engineer reads the new instructions.
3. cmod releases both overnight. In the morning he writes to one, and it is still on the new instructions.
4. He moves it to devbox. It goes on there, on devbox's copy of the new instructions.

No screen changes.

## Architecture

```mermaid
flowchart TB
  session["A session on a profile: new, its adapter tells the profile"]
  serve["cmod serve: starts, resumes, and restarts sessions"]
  record["The session's record: new, the profile"]
  adapter["Claude Code's adapter: new, turns a profile into a launch and its agents"]
  child["The started or resumed session, on the same profile"]
  session --> serve
  serve --> record
  record -->|"its own, or its parent's"| serve
  serve -->|"launch, with the profile"| adapter
  adapter --> child
```

1. **One Precedent?** VS Code's Profiles, whole: a window runs on one profile, a new window opens on the profile of the window it came from, and a reopened one keeps its own.
2. **Does it still hold?** Yes. cmod's program already copies VS Code.
3. **First principles:** a session has one profile. It is stored once, in its record. A started agent's profile is its parent's.
4. **Does today's Architecture support it?** Yes. The permission mode already goes the same way, from the session's status to the sessions it starts.
5. **One simple call?** No call changes. Nobody passes a profile, because the session that asks has one.

- **cmod knows a profile only as a name the adapter gave.** For Claude Code the name is the folder's path under the home folder, so the same name finds the profile on every computer. The usual profile has no name, so nothing is stored for it.
- **The adapter turns it into the launch.** It sets the config folder to the profile, the login to the usual one, and the plugin folder to the usual one. An empty value for the login is what Claude Code reads as the usual login, so the adapter passes it empty.
- **All of the person's instructions come from the profile.** cmod reads the person's roles and agents from `.agents` in the home folder. For a session on a profile it reads `.agents` in the profile's folder instead, with the same files and frontmatter. A project's own `.agents` counts as today.
- **What the profile lacks is refused by name,** a named agent as well as a role that a project's agent lists. The usual one would bring today's instructions back unseen.
- **A start on another computer and a move carry the profile's name,** and that computer uses its own copy. One without the folder refuses, and says which folder. It does so before anything moves, so the session keeps running where it is.
- **The adapter lists the running sessions of each profile a record names,** because Claude Code keeps that list in the profile's folder.
- **A session on the usual profile** makes no new read and no new call.

The types stand in `core/src/session/session.ts` and `core/src/claude-code/types.ts`.

## The cmod program, `cli`

### Capabilities

```diff
  ## Mods
  - A person can install, update, and remove a plugin.
  - A person can see every plugin they have, and what cmod set up for each.
  - A person can turn a plugin off and on again.
  - A person can try a mod before they install it.
  - A person can change a mod's options and hotkeys, and give it a secret.
  - A person can see every failure of their mods.
  - A mod author can create a mod.
  - A mod author can work on a mod in the sessions of its own folder.
  - A mod author can try a build of a mod in one session.
  - A mod author can start a session with every other plugin off.
  - A mod author can check a mod, and gets a fix for each failure.
  - A mod author can publish a mod.
  - A mod author can run a program of the mod for every session.
  ## Sessions
  - A person can find, search, and read every session.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
+ - A person can have every agent of a session run on the profile that session runs on.
  - A person can send a session a message.
  - A person's message enters its session once, also when the session restarts, crashes, or ends. (not built)
  - A person can stop a session's turn, end the session, restart it, and delete it.
  - A person can restart a session and still have one of it.
  - A person can keep reading a session that has finished its work.
  - A person can move a session to another computer.
  - A person can change a session's title, model, effort, agent, color, and tags.
  - A person can shorten a session's conversation.
  - A person can keep a session on screen in a terminal.
  - A person can keep a session open in any tab until they close it. (not built)
  - A person can read why a session ended.
  - A person can see which session started another.
  - A person can turn a subagent into a session of its own.
  - A person can read what a session cost and did.
  - A person can see what work cost by Board task, agent, project, or day.
  - An agent can do all of this too.
  - An agent can see which session it runs in.
  - An agent can wait for a session, and follow what happens in it.
  - An agent can use a tool, a screen, or the terminal of another session.
  - An agent can reload a session's plugins and Skills.
  - An agent can script sessions in TypeScript.
  - An app can keep a copy of a session, and bring it back.
  ## The Board
  - A person can post, reply, react, and send files.
  - A person can open any picture of the Board.
  - A person can read a thread as a tree of its replies.
  - A person can group threads in channels, and save a view of them.
  - A person can hand a task to an agent, and see who has it.
  - A person can close any thread, as completed or as not planned, and open it again.
  - A person can schedule a post.
  - A person can see what waits for their answer.
  - A person can see which posts they have not opened.
  - A person can choose which threads reach their inbox, and clear any of them.
  - A person can post in a thread, and an agent gets it.
  - An agent can do all of this too.
  - An agent can ask a person, and is woken by the answer.
  - A person has an account, and no app or agent is taken for them. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  ## The Workspace
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code. A profile copies its Profiles. Deviation: no command picks or lists profiles, because the person starts the first session of one with their harness. Deviation: VS Code's Settings Sync copies profiles between computers, and cmod does not, as it copies none of today's instructions. Whoever releases a profile puts it on each computer.

### API

```
  cmod install
  cmod list
  cmod update
  cmod remove
  cmod enable
  cmod disable
  cmod try
  cmod new
  cmod link
  cmod unlink
  cmod check
  cmod publish
  cmod setup
  cmod teardown
  cmod options get
  cmod options set
  cmod options unset
  cmod hotkeys list
  cmod hotkeys set
  cmod hotkeys reset
  cmod secrets store
  cmod secrets get
  cmod secrets delete
  cmod secrets list
  cmod data
  cmod settings update
  cmod rules sync
  cmod device
  cmod roles
  cmod sessions list
  cmod sessions search
  cmod sessions read messages
  cmod sessions read turns
  cmod sessions read contexts
  cmod sessions read subagents
  cmod sessions read usage
  cmod sessions read state
  cmod sessions read mail
  cmod sessions read metadata
  cmod sessions read surfaces
  cmod sessions read commands
  cmod sessions read hooks
  cmod sessions read
  cmod sessions export
  cmod sessions import
  cmod sessions send
  cmod sessions start
  cmod sessions update
  cmod sessions open
  cmod sessions release
  cmod sessions attach
  cmod sessions current
  cmod sessions harnesses
  cmod sessions call-tool
  cmod sessions visit
  cmod sessions stop
  cmod sessions end
  cmod sessions move
  cmod sessions wait
  cmod sessions compact
  cmod sessions reload
  cmod sessions restart
  cmod sessions delete
  cmod sessions follow
  cmod sessions index
  cmod terminal screen
  cmod terminal press
  cmod terminal show
  cmod workspace
  cmod workspace close
  cmod ui list
  cmod ui draw
  cmod ui press
  cmod ui open
  cmod ui close
  cmod ui show
  cmod ui follow
  cmod log
  cmod task start
  cmod task stop
  cmod board read
  cmod board post
  cmod board reply
  cmod board versions
  cmod board move
  cmod board delete
  cmod board edit
  cmod board react
  cmod board label
  cmod board schedule
  cmod board schedule cancel|pause|resume
  cmod board schedule edit
  cmod board schedules
  cmod board upload
  cmod board download
  cmod board channels
  cmod board channels create
  cmod board channels rename
  cmod board channels archive|unarchive
  cmod board channels delete
  cmod board tasks
  cmod board tasks create
  cmod board tasks claim
  cmod board tasks renew
  cmod board tasks release
  cmod board tasks complete
  cmod board tasks fail
  cmod board tasks block
  cmod board tasks unblock
  cmod board tasks --blocked-by
  cmod board tasks cancel
  cmod board tasks reopen
  cmod board tasks assign
  cmod board inbox
  cmod board inbox mark
  cmod board inbox snooze
  cmod board inbox done
  cmod board inbox unsnooze
  cmod board inbox save
  cmod board inbox unsave
  cmod board inbox settings
  cmod board inbox follow
  cmod board inbox unfollow
  cmod board inbox catch-up
  cmod board inbox pause
  cmod board inbox resume
  cmod board inbox level
  cmod board inbox restore-follows
  cmod board tail
  cmod board wait
  cmod telemetry sum
  cmod telemetry query
  cmod telemetry commit
  cmod watch
  cmod serve
  cmod serve status
  cmod serve profile
  cmod run
  cmod program
  cmod download
```

### Depends on

The mod library, and the harness's adapter through `cmod/Harness` and `cmod/Agents`.

## The Claude Code adapter, `cmod-claude-code`

### Capabilities

No line changes:

```
In a reply:
- A person can spot a status, a key, or a change in a reply at a glance.
- A person can answer a reply by pressing a button in it.
- A person can scan a long reply by its headings, callouts, lists, and tables.
- A person can open the details of a reply only when they want them.
- A person can see what a code change adds and removes.
- A person can open the file a code block shows.
- A person can copy a code block.
- A person can see a Board file in the reply that names it.
- A person can read the title of any thread, agent, channel, or project a message names.
- A person can open a thread, a channel, or a project from the message that names it.
- A person can read a time in their own time zone.
- A person can tell who sent each message a session gets.
Below the prompt:
- A person can see how full a session's context is.
- A person can see which agent a session runs as.
- A person can see which roles a session holds.
- A person can see what a session recalls.
- A person can see how much of their Claude usage is left.
Roles:
- A person can read every role and its rules.
- A person can find what is wrong with a role or an agent.
- A person can find the folder a role lives in.
Accounts:
- A person can see the usage of each Claude account.
- A person can see when each Claude account resets.
- A person can read the log of what happened to their accounts.
- A person can open their usage dashboard.
- A person can sign in to a Claude account.
- A person can use a reset on a Claude account.
- A person can retry a Claude account that failed.
- A person can ask Claude to optimize their usage.
Sessions:
- An agent can hand work to a subagent.
- A person can drive a subagent like any other session.
- A person can restart a session while its agents work on.
- A person can start a Claude Code session as any of their agents.
- A person can find any of their Claude Code sessions.
- A person can end a Claude Code session.
- A person can fork a Claude Code session.
- A person can move a Claude Code session to another computer.
- A person can go on with an old session under its agent's newest instructions.
- A person can stop what a Claude Code session is doing.
- A person can compact a Claude Code session.
- A person can reload a Claude Code session.
- An agent can call a tool in another Claude Code session.
- A person can see what each session did and cost.
- A person can see every agent, Skill, hook, and instruction file Claude Code uses.
- A person can see which Skills only they can run.
Releases:
- A mod's author can release a mod from a workflow with no plugin installed.
```

### Precedent

Lens and k9s, with Docker's runtimes for the adapter, as today.

### API

```
- Its program, `cmod-claude-code serve`, provides `cmod/Harness` for claude-code. Its `sessions`, `changes`, and `messages` answer what each session holds, its `list` names the session a process carries, and its `capabilities` name the variable that holds a session's id. Its `plugins`, `changePlugin`, `configurePlugin`, `link`, `unlink`, `validate`, `test`, `types`, `pluginFiles`, `releaseFiles`, `changeSettings`, `hotkeys`, `bindKeys`, `linkRules`, and `configRoot` install, link, configure, and release Claude Code's plugins for cmod.
- `cmod-claude-code install` registers the program with cmod where no plugin is installed.
- Its mod in each session provides `cmod/HarnessSession`: `abort`, `compact`, `reload`, and `callTool` for that session.
- The `@cmodjs/claude-code` npm package, built from `claude-code/`: `registerMod`, `registerCmodPlugin`, `serveCmodPlugin`, `registerPermissionCheck`, and `registeredMod`, which this mod registers with Claude Code through, and the Claude Code test kit in `testing/`.
- It offers no methods to other mods.
```

`launch` and `sessions` of its `cmod/Harness`, and the lists of its `cmod/Agents`, take a profile.

### Depends on

cmod, and each mod it draws, as today.

## Related work

- [Role settings](../role-settings/design.md): both change what a start hands the adapter, in different fields.
- [One record for each session](../one-record/design.md): the profile is one more field of that record.
- [Decision 0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md): only the record says how a session starts.

## Overlaps

Where the login and the plugins live is the adapter's alone. The script that starts the first session of the new profile sets the same three variables, and keeps doing so.

## Plan

1. The adapter tells a session's profile, launches on one, lists its sessions, and reads its agents.
2. cmod keeps the profile, and passes it at each start.

## Verification

- `cli/tests/sessions.test.ts`: a session that told a profile starts an agent, and the launch holds the profile. The same after a release, a restart, a fork, and a message to it once it ended.
- The same with no profile: the launch is what it is today.
- The adapter's launch on a profile sets three variables, the login one empty, and on a folder that is gone it fails by name.
- A named agent, and a role that a project's agent lists: with both in the profile and in the usual folder, the profile's text is read. With one only in the usual folder, the start is refused.
- `cmod roles` for a session on a profile lists the profile's roles and none of the usual ones.
- A start on another computer and a move hand it the profile's name. A computer without the folder refuses both, and the moved session still runs on the first one.
- In real Claude Code, with a second profile whose `CLAUDE.md` holds a word of its own: an agent started from it answers that word, is logged in, and has cmod's plugin.

## Done when

- A session on the profile `parkerlabs` starts an agent with `cmod sessions start`, and the agent names that profile's `CLAUDE.md` as its first file, logged in.
- The agent still does after `cmod sessions end` and a message.
- `cmod sessions list --running` shows both.
- An orchestrator of a project, started from that session, holds the text of the profile's `orchestrator` role and none of today's.
- The session starts an agent on devbox that names devbox's copy of the profile's `CLAUDE.md` first, logged in. The session itself moves there and back, and does the same.

## Revisions

- 1: the first.
- 2: roles come from the profile, and a session on it starts and moves on every computer that has it. Jarvis refused 1 for both.
