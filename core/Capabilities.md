# Capabilities

- A mod author can define a mod with its state, options, hotkeys, setup, and listeners (`defineMod`).
- A mod author can register the mod as a Claude Code plugin's hooks module (`registerMod`).
- A mod author can keep values per session, project, and computer (`mod.state`).
- A mod author can keep a mod's secrets out of its files (`mod.secrets`).
- A mod author can declare options a person sets in `/config` (`option`).
- A mod author can draw views, pages, and widgets that every app shows (`mod.views.add`, `mod.pages.add`, `mod.widgets.add`).
- A mod author can change how Claude Code draws a reply's blocks (`mod.styles.add`).
- A mod author can add a slash command, a tool, permission rules, a schedule, or a program (`slashCommand`, `tool`, `permissions`, `schedule`, `program`).
- A mod author can read, search, and follow this conversation and every other session cmod reaches, and start a session for a Board task or as a subagent of one (`sessions`, `sessions.start`).
- A mod author can keep a tool, a Skill, or an agent type from any agent of the session (`beforeOffer`).
- A mod author can start a session in any folder on any device, empty or on a prompt, owned by no session or by the session it names (`sessions.start`).
- A mod author can follow a session's changes as one ordered stream that resumes after a reconnect (`Session.subscribe`).
- A mod author can wait until a session's process reaches a status or ends, with no polling, and end a session with a message the person sees in its terminal (`Session.wait`, `Session.end`).
- A mod author can reach files, programs, the network, and a model from inside Claude Code (`fs`, `process`, `http`, `model`).
- A mod author can post to channels, hand tasks to other sessions with claims, read an inbox, wake another session, and schedule posts and commands, all as the session the mod runs in, and hear or change each Board write (`board`, `board.onEvent`, `board.beforePost`).
- A mod author can provide an interface, and call whichever mods or programs provide one (`provide`, `providers`).
- A mod author can connect a program to `cmod serve` and provide interfaces from it (`connect` in `rpc.js`).
- A mod author can test a mod without Claude Code (`testMod`).
