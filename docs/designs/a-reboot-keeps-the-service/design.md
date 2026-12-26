# After a reboot, a Linux computer's cmod still answers

## Request

none. The dotfiles orchestrator reported it on boxy, with cmod 37.1.2, on 12-26.

## Related requests

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

This one is critical: no message, no Board post, and no other computer reached the five sessions on boxy.

## Problem

boxy restarted. About 16 s after it was up, its `cmod serve` ended, and the one that took its place could not be reached. totalrecall, anyhost, and this Mac each gave up on it. cmod's service was gone from boxy, so nothing would start `cmod serve` at the next reboot either. It ended when an agent stopped that `cmod serve` by hand.

### Cause

Each session start asks systemd to start cmod's service again, and a start that is refused removes the service.

1. While boxy shut down, sessions still started. systemd refused each start of the socket, because the computer was shutting down. cmod took the refusal as a broken service and began to remove it. boxy went down in between: the socket was no longer enabled, and the service still was.
2. At boot, systemd started the service without its socket. That `cmod serve` listened by itself, and worked.
3. The first session asked for the socket. systemd refuses a socket whose service already runs. cmod removed the service again, which ended the working `cmod serve`.
4. A command found no `cmod serve` and started one, which took `serve.sock` and port 4318.
5. The next session start installed the service again. systemd first put its own socket at `serve.sock`, then failed on port 4318, and left a socket at that path that nobody listens on. The running `cmod serve` could not be reached from then on. Each later session start did the same.

**Root cause:** the decision that a service systemd did not start is removed, whether it was just installed or had worked for weeks. It stands in `startService` in `cli/src/service.ts`.

**Also causes:** step 5 needs a second decision, that cmod asks for the socket while another `cmod serve` holds its addresses. `cmod serve` ends such a holder only after the service has started, and since the socket also holds port 4318, the service never gets that far.

**Proof:** boxy's journal shows steps 1 to 3 and 5. On boxy, with two throwaway units, a socket whose second address was taken failed to start, and the server that had answered on the first address then refused every connection. A socket whose service ran was refused. With the holder stopped first, the same install on boxy brought up the socket and the service, and boxy answered.

**Decided by:** cmod's orchestrator.

## Why

An agent on a Linux computer can be reached after a reboot, with nobody there to repair it. The server that runs production is one of these computers.

## Goal

none

## Current state

A session that starts during a shutdown, or after a boot without the socket, removes cmod's service. The next one makes the running `cmod serve` unreachable.

## Solution

A refused start leaves an installed service installed. A start that finds the socket down first ends whatever holds the socket's addresses, and then starts the socket and the service.

## User's perspective

- **An agent on a Linux computer** gets its messages after a reboot.
- **A person on another computer** still reaches that computer's sessions.

## UX

none

## Architecture

```text
startService                                       cli/src/service.ts
  the start fails
  - removes the service whenever systemd holds it
  + was not installed before this call  -> removes it, as today
  + was installed                       -> keeps it, and fails with the reason

systemd.start
  the socket is not active
  - only when the unit files changed: stops the service
  + always: stops the service, ends the cmod serve that holds this store, starts the socket, starts the service
  the socket is active                  -> as today, so a working service is never stopped
```

- **Ending the holder** is `endServe` in `cli/src/harness-client.ts`, which `cmod serve` already uses to take the store over. `cli/src/commands/program.ts` hands it to `startService` only for `cmod serve` itself, because no other program's service has this second start.
- **What a session sees meanwhile:** the `cmod serve` that ends answers what it took, and a command asks the next one, as at each restart.
- **macOS** keeps its start as it is. launchd holds the addresses and the program in one unit. The rule that a refused start keeps an installed service holds there too.
- **A service that fails five times in a row** is still removed, by its own code in `cli/src/commands/program.ts`.
- **Load:** one `systemctl is-active` for each session start on Linux.

1. **One Precedent?** Yes, systemd's socket activation: the socket starts before its service, and a failed start disables nothing.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a computer that shuts down is no reason to uninstall anything.
4. **Does today's code support it?** Yes. The changed path already stops the service before the socket, and `endServe` is there.
5. **One call for each action?** Yes. No call is added.

### Decision

none

## The program, `cli`

### Capabilities

No line changes. "A person can send a session a message." is the one this repairs:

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
  - A person can find a session or a post by a word they typed with a mistake in it.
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
  - A person can force quit cmod, and every session keeps running where it is.
  - A person can find an open session whose Claude Code crashed running again by itself.
  - A person can type, prompt, and run tools while `cmod serve` is stopped. (not built)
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
  - A person can message one agent, apart from the channels everyone lists.
  - A person can see every direct message an agent writes them in their inbox, unless they set that agent to tags only or muted it.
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
  - A person can have an account that no app or agent is taken for.
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

No call or type changes for a mod or an app.

### Depends on

As today.

## Related work

Decisions: [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes. A message that does not arrive is one.
Designs: none
Other projects: none

## Overlaps

none

## Verification

Tests in `cli/tests/program.test.ts`, each red first. The fake `systemctl` learns to refuse a socket whose service runs, and one whose address is taken, as systemd did on boxy.

- An installed service whose start is refused stays installed and enabled, and the command fails with systemd's reason.
- A service that was never installed and does not start is still removed.
- A service that runs with its socket down gets its socket back, and `cmod serve` answers on `serve.sock`.
- A `cmod serve` that a command started holds `serve.sock` and the telemetry port. The service starts, and takes both.

A run with the real systemd on boxy, in a home of its own, with its own telemetry port and `XDG_CONFIG_HOME` at boxy's real one, so systemd finds the unit and boxy's own service is not touched:

1. Install the service, disable and stop its socket, and restart the service. This is boxy after its boot.
2. Install it again, as a session start does. The socket and the service are active and enabled, and `cmod sessions list` answers.
3. Remove the service, start `cmod serve` from a command, and install the service again. It answers.
4. Remove the service and the home.

The same run on 37.1.2 ends without a service at step 2.

## Done when

- The tests pass, the whole suites pass on GitHub, and the run on boxy shows both versions as written above.

## Revisions

- 1: the first.
