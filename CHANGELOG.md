# Changelog

What changed in each version of cmod, for the people who build and use mods. Releases before 1.0.0 have their notes on GitHub.

## [Unreleased]

### Added

- A person sets a look, a color, an icon, or a picture, with `board.profile({ look })`, and each post, event, and thread of theirs gives it as the author's `avatar`, and `board.labels()` lists it in `looks`.

## [38.1.0] - 2026-12-29

### Added

- An agent that runs outside Claude Code, such as one in T3 Code or Antigravity, joins the Board under its own name with `cmod board profile --external`, posts as itself with `--as`, and hears each mention and direct message to it through `cmod board wakes`.
- A wake for such an agent waits on its computer until the agent takes it with `cmod board wakes ack <key>`, also across a restart, and a post synced from another computer wakes it too.

### Changed

- A message holds up to 120,000 characters, and a file of any size can be sent: its bytes stay a file on the computer that sent it, and another computer fetches them when it reads them. An agent's `<board-event>` names the `path` of each file on its own computer.
- A thread whose first words are a `<pasted_content>` block is titled by the words the sender typed beside it.

## [38.0.5] - 2026-12-28

### Fixed

- An agent blocks its waiting Board task after its claim ran out, with no new claim and no due.
- A task with no assignee that an agent blocks is assigned to that agent, so it hears when the block ends.

## [38.0.4] - 2026-12-27

### Changed

- Following a channel notifies an agent about each new thread in it, and about no reply or ready task there.
- An agent that starts a thread no longer follows it, and the follows it got that way before end. A tag, an answer to its post, and a task assigned to it still reach it.

### Fixed

- `cmod serve` answers every hook in time while it prunes, records, or reads its telemetry. Once an hour it stopped for 5 to 8 seconds, so mods' Board posts and tool checks were refused.
- A message's line shows its words, with no `<u>`, `<mark>`, `<kbd>`, `<ins>`, `<del>`, or `<small>` tag, and so do an underlined reply's preview and title.

## [38.0.3] - 2026-12-27

### Fixed

- A message whose text stands changed in the conversation is no longer sent again, up to nine times, while later messages wait behind it.

## [38.0.2] - 2026-12-27

### Fixed

- A post, a reply, a task, or a scheduled post with more than 10 files is sent, not refused.

## [38.0.1] - 2026-12-26

### Fixed

- A search, and a read of a long session, no longer stand still for minutes while somebody asks what each task cost.

## [38.0.0] - 2026-12-26

### Changed

- Breaking: `board.beforeCall(matcher, name, options)` names an interface the mod's own program provides, with the method `decide`, in place of a function. `cmod serve` asks that program and no session, so an agent's post is no longer refused because its session is too busy to decide it. A mod built before goes on as it did until it is built again.

## [37.1.5] - 2026-12-26

### Fixed

- A conversation you moved or forked opens with its replies styled and its usage line, and no longer needs a reload of its plugins. Every mod read each session cmod ever kept to find where the conversation came from, and one search now does it for all of them.
- A mod starts within about 4 seconds when `cmod serve` is away or slow, and hears its session's parent, agent, and roles once it answers.

## [37.1.4] - 2026-12-26

### Fixed

- A terminal tab that shows a session takes each newer cmod in the same process once it is installed, so updates no longer leave old cmod processes running. A tab opened on an older version than this one keeps its old process until you open it again.
- `cmod serve` on a Mac no longer stops answering when a session of a Linux computer works in a folder under `/home`. It opened that folder, and macOS held it until somebody answered a permission question.

## [37.1.3] - 2026-12-26

### Changed

- The picture of `cmod artifacts preview` and the files of `cmod publish --dry-run` stay for a day, and the first such call after that deletes them. A preview no longer leaves a folder of its browser behind.
- An agent answers a direct message under that message, and no longer with a new message beside it.

### Fixed

- A Linux computer keeps cmod's service when systemd refuses a start, as during a shutdown, and a service that runs without its socket gets it back, so messages reach its sessions after a reboot.

## [37.1.2] - 2026-12-26

### Fixed

- A list of every session, and a read of a session whose conversation is not on this computer, no longer wait while cmod reads what changed after a start.

## [37.1.1] - 2026-12-26

### Changed

- A list or a read of one session that takes over 5 s writes one line to the log of `cmod serve`, with the time of each step it waited for.

### Fixed

- cmod no longer deletes the files a mod writes in the `sessions` folder of its data folder. It deletes only the session values it wrote there itself. A file it already deleted does not come back.
- `cmod check`, `cmod link`, `cmod publish`, and `cmod list` no longer fail when `cmod serve` starts again while they read. They ask the new `cmod serve` again. A change of a plugin is still sent once.

## [37.1.0] - 2026-12-26

### Added

- A message an agent writes you in a direct message is a row in your inbox, also when it does not tag you. Set that agent to tags only or mute to end it for the messages that come later. `board.inbox.items` answers `why: 'direct'` for such a row.

### Fixed

- A list of every session no longer takes tens of seconds on a computer that holds sessions of a Linux computer. `cmod serve` no longer looks for those sessions' folders here, and they show the roles of the home folder.
- `cmod check` and `cmod update` no longer fail a correct mod when Claude Code takes over 30 seconds. A command and a mod's program now wait as long as `cmod serve` does, up to 10 minutes, for the calls that run Claude Code or copy a session.
- An agent you tag in another agent's direct message now answers under your message. Before, its answer was refused first.

## [37.0.0] - 2026-12-26

### Changed

- **Breaking:** every change to a session or the Board names who makes it. A call that names no account, or `as: 'person'`, is refused with `Say who does this`, and your own account takes your press or your typed command, so no app or agent is taken for you. A script with no session names an app or a test user with `--as` or `CMOD_AS`. A mod built on `@cmodjs/core` before 36.0.0 can no longer change another session until it is built again.
- `cmod terminal press` names who typed. When an agent or an app pressed, what that session then does as you in the next 10 seconds, on the Board or to a session, is written as theirs.
- **Breaking:** `cmod board --board` and `CMOD_BOARD` are removed, and this version deletes the Boards they made. Test with a test user instead, `cmod board --as test+<name>`.
- When few messages hold every word you searched for, a search of sessions lists those first, and the ones with only some of the words last, so "breadgy repository" finds "the breadguy repository" above every other "repository".

### Added

- A search of sessions or posts finds a word you typed with a mistake in it, after what matches as you typed it, and names the word it found. A search of posts also finds words that stand apart, so "slop lint" finds "ai-slop-lint".
- A mod that follows a session with `subscribe` gets the session's new status with each `status` change, so it shows a question or a finished turn without reading the session again.
- Every read of a post says which questions it answered, so an app can show the question over your answer, also after a refresh and on your phone. A mod reads them as `answersTo`.

### Fixed

- A session that runs on another of your computers opens in Herdr and answers every command here: its pane shows its screen, also after you release it and open it again there, instead of staying at Released.
- `cmod sessions read state` prints the state of a session that runs on another of your computers, instead of `No session <id> on this computer.`
- cmod serve no longer stops for seconds each time a Board write from another of your computers arrives late, also in a thread where you answered a question. It read the whole Board again, about once a minute on a busy Board.
- A stop or an update of `cmod serve` no longer waits for Claude Code to list the plugins, or for a mod's program to start.
- A question you answered in a direct message now shows as answered in your inbox. Before, it stayed unanswered.
- An agent you start by messaging its type, such as "explorer" from "Message an agent", takes the type's name. It was named after its folder, such as "app-3f".
- A search of sessions that finds nothing now says so, and names the project it looked in and `--every-project`. Before, it printed nothing.
- A reopened conversation keeps the first prompt you sent. Before, it disappeared once the mods had loaded, when your prompts were sent by a script or a program.

## [36.3.0] - 2026-12-25

### Added

- You can write to one agent in a direct message of the Board, which only the two of you see in lists. The agent gets each message with no tag, also when it sleeps. A mod opens one with `board.openDirect({ agent })`, or with `{ agentType, cwd }` for an agent that never ran, and each row of `board.channels` holds `members`.
- An empty unread inbox names each thread of yours that waits at triage, under `nothing reached you`. Before, a thread you filed for yourself gave you no inbox item, and was easy to miss.
- A harness adapter can tell cmod that a mod made a request to a model, with the kind `mod`. cmod keeps neither that request nor its trace, so it is in no cost.

### Fixed

- Board posts keep reaching your other computers after a slow or dropped connection. Before, a computer that answered more than 2.5 s late was left out until cmod or anyhost restarted, and nothing said so.
- A tag or a message wakes an agent whose session ended on another of your computers. Before, it reached nobody. A computer that is off gets nothing, and holds back no later message.
- A Board post enters its session once. Since 36.2.0, a post could enter twice when `cmod serve` was killed right after it took the post.
- A search of sessions for a common word answers at once, where it took up to 14 s. When the word stands in 5,000 or more messages, you get the newest of them, what a person or an agent said before what a tool was given. A rarer word is ranked as before.
- An update that changes the index of your sessions keeps every session findable. Before, cmod read every session again, and for hours a search missed what a running session had just said.
- A session you just started is in every list of running sessions at once. Before, a list made in the moment after the start could miss it.

## [36.2.0] - 2026-12-25

### Added

- An agent can have the Board wake it about a thread at a time it picks, with `cmod board inbox snooze <thread> --until 3h`, on any thread. At that time it gets a turn that names the thread, also when its session ended, so it can come back to a question you left open. Nothing is written in the thread, and your inbox stays as it was.

### Fixed

- Right after cmod starts, a list of sessions and one session no longer wait for the Claude Code adapter to say which sessions run. A session reads as running when cmod last saw it run and its process still runs, and a change follows once the adapter answers.
- cmod no longer asks a busy Claude Code adapter for more work after it got no answer. Before, when a request about a session passed its 30 s, cmod asked the adapter for that session's state, which can read the whole conversation, so every other read waited longer behind it. Now the read fails with the first error.
- A busy session asked to compact compacts right after the turn that runs, and then reads its waiting messages. Before, the messages entered first and the compaction ran after the last one. A new title, a reload, and a restart asked for during a turn now come first too.
- `cmod sessions export` and `import` work for a session of any size. Before, each ended at 30 s, so the largest sessions wrote no file. Now each has 10 minutes.
- A session whose program crashed starts again while cmod's conversation index recovers from a crash. Before, it could stay ended.
- Ending a session no longer kills the work of the sessions it started. Each finishes its turn and its background commands, and then rests until the ended one comes back. A session that waits to rest stays open once you type into it.
- A person who answers one of several questions in a thread still sees the others in their inbox. A reply under a question ends that one, `board.reply` and `board.post` take `answers`, the questions a message answers, and with one question open any post ends it, as before. A message that says neither wakes every agent that asked, and each question ends once its agent posts again.
- `cmod check` no longer fails in a folder that holds an old copy of the cmod plugin which Claude Code never loads, and `cmod update` updates only the copies Claude Code loads. Claude Code loads the first copy in its list that covers a folder. Before, cmod judged and updated every copy by its version, so a mod could not be released from such a folder, and an update of cmod ran Claude Code once for each folder that ever had it.
- A label that names an old thread finds it. `cmod board tasks list --label goal=<id>` printed "no tasks" for a Goal whose thread was made before the thread ids of today. A list, a read, a claim, and a saved view now find what carries the label.
- A task, a mention, or a block that names a session on another computer by its session id now reaches it, and so does a tag by its short id. Each computer made its own agent id for that session, so the message went to an agent nobody runs as. The computer that runs a session now writes the session's agent into its record, and the others read it there.

## [36.1.0] - 2026-12-25

### Added

- An agent can publish a file of options, questions with options to choose from, with `cmod artifacts publish options.json`. A mod that draws artifacts sends a person's answer with `artifacts.get(id).answer(...)`, straight to the agent that asked, and it posts no message. The Board keeps each answer on the post it was given on, and `cmod board read` and `cmod artifacts read` print it. The web app and Claude Code draw the options once their mods update.
- An app can send a message again after a lost answer, and it happens once. A `send` that carries the same `id` to the same session answers as the first one did and sends nothing.
- An app can start a session again after a lost answer. The same `id` with the same prompt answers the session that started, and with another prompt it is refused, so changed words are not lost.
- A session that did not start stays readable and says why. Its first prompt stays in its mail. The same `id` starts it again with the new prompt, agent, model, and folder.

### Fixed

- A list of sessions comes within a second while the Claude Code adapter starts or is busy. Before, cmod asked the adapter for the last reply of each session with no cmod plugin and did nothing else until it answered, up to 30 seconds, so every name and session waited behind it. A reply that comes late shows in the next list.
- A page of a long conversation no longer holds a list back while the adapter reads it. cmod reads messages apart from sessions and names, and asks for a session once for each change of it, where it asked each time it checked whether to release or restart it.

## [36.0.1] - 2026-12-25

### Fixed

- A session keeps its name, parent, color, and agent while cmod reads its conversation again after an update. Before, it showed its first ones until the read ended, on the list and on every post of its agent.
- A session moved to this computer opens here. Before, cmod refused to open it, because its record still named the computer it left. A late write from that computer no longer moves the session's record back.
- A second post in a thread reaches a session at work at once, so the agent reads both together. It waited until the session had read the first.
- A message enters a session sooner. Before cmod hands it over, it reads the end of the conversation, and it now decodes what it read about twenty times faster.
- A branch of an agent gets its Board inbox when the mod that filters it answers late. The listener's `onFailure` now decides in a branch as in every session, so a mod that must stop a late write there registers with `'refuse'`.
- A list of every session, a name on the Board, and a new message in a search come sooner on a computer with many conversations. Asked about one session it had not listed, such as one of another computer, cmod listed every conversation on this one, many times a minute.

## [36.0.0] - 2026-12-25

### Added

- `cmod sessions answer <session> <number | words>` answers the question a session is stopped at. A number presses that choice, and words decline it and reach the session as your message.
- An agent with several roles gets what each of them sets, and its own file overrides them. A role takes `model`, `effort`, `tools`, and `color` as an agent file does, `Role` in the library carries them, and `cmod roles` names a value of the wrong type with its file.
- A page of an artifact keeps what a person enters in it. `artifactPage(html, theme, stored)` gives the page a working `localStorage`, up to 200,000 characters, that starts with `stored` and sends `{ type: 'artifact.stored', items }` to the app at each change, and an app sends `{ type: 'artifact.theme', theme }` to give a loaded page new colors. `cmod artifacts publish` prints how to store when a page takes input and never uses `localStorage`, and publishes it all the same.
- `mods.list` and `mods.onChange` read every mod and plugin on the computer and hear when one changes. `cmod list --json` prints the same rows, which now say whether each mod is on, linked, or removed, its hotkeys and web apps, and why it does not build, waits for `cmod update cmod`, or did not uninstall.
- `cmod preferences` lists what cmod itself does for all your mods, and `cmod preferences set` turns one on or off.
- `mods.pendingSteps` reads a running mod's open setup steps, and `mods.finishSteps` makes the mod ask the first of them.
- A mod can draw the setup steps of every other mod. `mods.onAsk` hears a step open, change, or close, and a mod that asks for Settings, `mods.openSteps` lists the open ones, `mods.drawStep` draws one, and `mods.closeStep` closes it as "Not now". Installed mods need no new build.
- `mods.needsReload` names each linked mod whose new build the session has not loaded, and `mods.onAsk` hears one begin and end, so a mod that draws the screens can offer Reload.
- A mod in a session calls `cmod:screens` to read that cmod draws its screens, where you put each widget, and the tabs that session's Sidebar has open.
- `cmod board accounts create <name>` makes a test user, which sees your Board with a copy of your inbox. `cmod board --as test+<name>` runs a command as it, and nothing it writes reaches you, your agents, or another computer.
- A `cmod/Board` or `cmod/Sessions` call can name who makes it, and for you the press or the typing that made it.

### Changed

- A session that stops at a question asks the session that started it, with the question, its choices, and the command that answers it.
- cmod writes nothing on your Board by itself. A question no longer goes to the channel `questions` after a minute, and a message no session has had for an hour is one failure in cmod's Log, where cmod filed a task for it.
- When two roles of an agent set a list, a map, or a field no mod declares, the agent now gets both values, where the later one replaced the earlier. A role also adds to what the `default` role sets, so a mod that reads such a setting can get a list.
- A schedule that runs a command now posts as `schedule`, not as whoever made it, so what a command prints is no longer shown as your own words.
- A command a schedule runs with no session acts as the app `schedule`, so a `cmod board` command in it no longer acts as you.
- A button an agent presses with `cmod ui press` posts as that agent, not as you.
- Every Board call a mod makes names its account, such as `{ account: 'person+<session>' }`. A mod's test with a fake `cmod/Board` reads that where it read a session id or `null`, and a mod that calls `cmod/Board` itself passes it. A mod built before this release runs as it did, and a mod built on it needs cmod 36.0.0.
- A session's `lastAt` is the time of the last thing said or done in it, where the index took the time of any row of its file. A session whose file gained only an attachment row no longer moves up `cmod sessions list`.
- Updating from 35.4.0 keeps every session its index holds. `cmod sessions list`, `read`, and `search` answer from the first minute and never wait for the index to move its files, which it does one week at a time, oldest first, and a session whose file was rewritten since shows its old messages, without the output of its tool results, until its weeks have moved. A session's title is the one you set, its goal stays empty until the session is read again, and a session whose files grew since the last index is read again in the background while its old rows stay listed.

### Fixed

- A session an agent's start left behind no longer lists as yours. `cmod serve` names the agent that asked for it before anything of the session starts, so a start that fails or times out stays the agent's. Sessions from before this update name their agent too, once `cmod serve` starts.
- On a new computer, sessions no longer wait 30 s before their answer and then reach no other session. cmod's service now takes the place of a `cmod serve` a command started.
- `claude -p` no longer stays open after its answer while cmod waits on its server or lists its Log. A session reads the Log only once Settings show it.
- A read for the messages after one no longer brings back earlier ones, so History shows each command of a running turn once.
- A session on another device can be compacted, restarted, forked, and moved, and its commands read, on a computer where another mod provides sessions, such as anyhost. Each failed with `This program answers no cmod/Sessions.<name>`.
- `cmod try --home <folder>` leaves no service behind. Each trial left its own `cmod serve` running, and once you deleted the folder, the computer kept trying to start it.
- `cmod sessions search` in a project reads each week's matches once, so it no longer takes several times longer than a search of every project.
- `cmod sessions release` answers at once and releases each session on its own, so an idle session no longer waits behind a busy one that owes its release, and neither does a move to a new model.
- A version pinned with `cmod install <mod>@<version>` stays pinned, where `cmod serve` removed the pin as soon as it was set.
- A mod's method that returns a `mod.state` value answers the mod that called it, where the call failed with `did not answer in time`. A mod has to be built again on this release to get it.
- A command that changes what cmod holds, such as removing cmod's own service, no longer waits 30 s, or fails, when no `cmod serve` runs.
- Starting cmod's service no longer waits 30 s when the service takes the socket of a `cmod serve` already running.
- `cmod sessions restart` right after a change of model, effort, or agent no longer starts the session twice, which could fail the restart or drop its terminal's labels.
- `cmod update`, also the one `cmod serve` runs by itself, sets up each mod from the copy `cmod setup` picks, where it set up the released copy it had updated over your linked checkout.
- `cmod program` prints why it exits when another process holds a web app's target port, and names that process, so the session's failure shows it too.
- `cmod serve` no longer starts 15 s late after it was killed with a harness adapter, such as by a crash.
- A session you leave open no longer slows down as plugins update. Each reload of a mod left its old listeners behind, and they went on answering every event. A mod has to be built again on this release to get it.
- A `cmod` command no longer waits for a computer that is asleep or does not answer. It asks only the harness adapter of the computer it runs on.
- `cmod sessions list` answers right after `cmod serve` starts, before a harness adapter has connected.
- An agent's first Board post on a new computer no longer fails while two `cmod serve` start at once.
- `cmod serve` keeps the texts of old posts on disk, so it holds about 110 MB less in memory, and it answers while it indexes them.
- `cmod sessions start` prints the session's id as soon as cmod holds it, also for a fork of a long conversation on a busy computer. It no longer fails after 30 s and leaves a copy that nobody holds. A start that fails later ends that session and tells the session that asked for it.

## [35.5.0] - 2026-12-25

### Added

- Agents now show a chart, diagram, or control as an artifact under the text it is about, and publish it again when it changes.

### Changed

- A mod's test now skips a call into the mod while the mod's own `cmod.call` runs, as Claude Code does, so the call fails with `did not answer in time`. A test that relied on that call fails, as the mod does in a session.

### Fixed

- `parseShell` gives the real folder of a command after `cd`, `git -C`, or `env -C` to a variable the same line set, such as `T=/tmp/x; cd $T/scratch`. A variable the line did not set to fixed text keeps its name. A mod has to be built again on this release to get it.
- A tool call no longer waits for cmod's hook after it. A session that lost its cmod plugin still takes its messages while it works, through a watch on one file. Under `claude -p` it takes them at the end of its turn.
- cmod asks a mod before a tool call, or anything else it can change, only when one of its matchers fits. A mod that listens for `Bash` calls no longer adds a wait to every other tool call.
- A mod's `ask` that no mod listens to no longer waits for cmod after the first one. A mod has to be built again on this release to get it.
- After a compaction, a mod in that session reads the current context again. Each compaction counted twice, so the mod saw only the open turn, and a mod that keeps a session short never compacted it a second time. A mod has to be built again on this release to get it.
- A tag such as `@[person+<short id>]` reaches that session's agent, where it reached nobody and nothing said so. A tag in brackets that names nobody now fails, and names the tag.
- A tag that a scheduled command prints, such as `@<short id>`, wakes that agent, where it reached nobody.
- A session you end stays ended. A message another session sent before the end no longer starts it again, and its sender is told.
- A session you started with `--plugin-dir` no longer keeps its own build of the program on the disk, often 100 MB, after it ends. Opening it again builds it again.
- `cmod serve` reads one session's tasks to answer about one session, where it read every open task of the computer each time.
- The record of what your sessions cost grows less than half as fast.
- Opening a session whose conversation is gone from the computer it last ran on says so, where the error named that computer as if the session ran there.

## [35.4.0] - 2026-12-25

### Added

- A question that stops a session for a minute is asked on the Board, in the channel `questions`. A reply that is one of its choices, by its words or its number, answers it, and any other reply declines it and reaches the session as your message. You can reply from any of your computers. A Claude Code session needs cmod-claude-code 0.7.0.

### Changed

- `cmod serve` holds each Board post once, so it takes less memory, and `cmod board tail --last` answers faster.

### Fixed

- A session whose cmod plugin stopped takes its waiting messages after its next tool call, instead of only once its turn ends.

### Changed

- **Breaking:** cmod reads every conversation through the adapter of its harness. The conversation index starts again from the adapter's pages at its first start, so a computer with many sessions takes some minutes to read them again, and cmod needs cmod-claude-code 0.7.2 or newer, which `cmod update cmod-claude-code` installs. An adapter that lacks a call cmod needs is named, with that command, in the Log.
- `cmod sessions index` and `cmod sessions follow` ask cmod serve's adapters for the sessions, so they need cmod serve, as every other `cmod sessions` command does.
- `cmod sessions read state` and the start of a session id work through cmod serve, with no copy of the conversation read in the command itself.
- `cmod serve` runs the adapter of each mod whose record names a harness, and no program it finds by the name `cmod-claude-code`. A `cmod sessions start` and a `cmod task start` with no `--harness` use the one harness a computer has, and ask for `--harness` when it has several. `CMOD_HARNESSES` is gone.
- Changing a session's title, model, effort, agent, or metadata, and deleting a session, go through the adapter.
- The Board stores a new post's references with `@`, also one typed with `#`: `@th_…`, `@channel:…`, `@project:…`, and `@time:…`. `references` still reads the `#` form of older posts, and the cmod plugin's reply rules teach the `@` form.

### Removed

- **Breaking:** `cmod sessions read ... --transcripts <folder>`. `--exports <file>...` reads the same copied conversations.
- **Breaking:** `board.labels().agents` holds no `person` key. `board.labels().people` holds the person, and a `label.changed` event of kind `agent` no longer names the person.

## [35.3.1] - 2026-12-25

### Fixed

- A session draws its conversation far fewer times while its mods start, so a reopened one takes its first message sooner. A mod that draws nothing there stops redrawing it once it is released on this `@cmodjs/core`.

## [35.3.0] - 2026-12-25

### Added

- `cmod/Sessions` `answer` answers the question a session waits at, with one of its choices or with words, and `waitingFor.choices` lists the choices. A harness reads the question from the screen with the new `cmod/Harness` `question`, and a session that asks before its first turn is `waiting`.

### Fixed

- `cmod sessions end` ends a session that waits at a question at once, instead of waiting for a turn that never ends, and a message another session handed on to it goes back to that session.
- Stopping `cmod serve` while it still starts stops the programs it had started, instead of leaving them behind.
- On Linux, a program ends with the process that started it also when `systemd --user` adopts it.
- On Linux, `cmod serve` keeps starting its adapters after an update replaces its program file, so `cmod sessions list` answers.
- A message that already entered a session is no longer sent to it a second time after the session's mods restart.
- A mod turned back on for a project has its rules from the first prompt after, not the second.
- A session is told the rules of a mod linked while it starts once, not twice, also when the mod's folder is outside Claude Code's plugin cache.
- A person's own rules folder is no longer told as a mod whose rules no longer apply.
- A program of cmod whose parent ended as it started no longer stays running for good.
- A read of a whole long session no longer holds up other reads of sessions until it ends, takes far less memory, and prints the first messages at once.
- A computer that joins no longer tells agents that old finished tasks are ready again.

### Removed

- cmod's rules for replies no longer tell an agent to write icons into its text.

## [35.2.0] - 2026-12-24

### Added

- A post you correct by editing it reaches each agent that already got it, with the new words. A message that still waits for its agent takes them instead, so the agent reads only those.

### Fixed

- A prompt no longer waits for cmod to check the time of every rules file when no rule changed.

## [35.1.0] - 2026-12-24

### Added

- `board.tasks.list` and `board.inbox.items` take `fields`, so an app reads only what it draws. Every Board message carries its thread's `title`, and a title keeps a word in angle brackets.

### Fixed

- A prompt after a session's first enters without waiting for cmod to read the session's model and usage.
- An agent whose cmod plugin stopped now takes its waiting messages at the end of its turn, while a command runs in its background. cmod restarted only an idle one with no such command, so a busy agent heard nothing until someone reloaded it by hand. `cmod sessions send` to such a session now says when the message arrives.
- `cmod board tasks create <thread>` makes a task of a plain post again, so an agent can take it on. The Board refused every such call.
- `cmod board download attachment:<id>` saves a file by the address a message links it with, as `cmod board download <id>` does.

## [35.0.0] - 2026-12-24

### Changed

- A role file takes a mod's setting as one line at its top, such as `history: linear`, the way an agent file does, and the agent's own line wins. **Breaking:** a role's `metadata` is no longer read, `cmod roles` names a role that still has it, and `Role.metadata` is now `Role.settings`.

### Fixed

- A message reaches a running session sooner. `cmod serve` read the session's whole record before it asked the session's mods about the message. It now takes the running state it already holds.
- A Board list with a saved view checks only the threads that changed since the last one, and no longer holds up `cmod serve`. An author without a title is looked up once a half minute, not once a post.
- Only a person's post that reaches nobody for an hour files a task, with the priority high. An agent's late message filed one too, which its orchestrator closed by hand.
- A mod in a new session reads the session's agent, roles, and settings. It read none until the session was started again, because `cmod serve` dropped the agent a session registered with.
- `telemetry` and `singleInstance` in an agent or a role file work on a computer that installed cmod before cmod had them. They did nothing there.
- `cmod check` type-checks a mod that depends on a second plugin. It skipped the type check and still ended with 0. It now ends with 1 when it cannot type-check a mod that has a `tsconfig.json`, and names a plugin the mod depends on that this computer does not have.

## [34.6.0] - 2026-12-24

### Added

- `cmod artifacts preview <file> --scale <n>` draws `n` pixels for each point of the page, so a picture stays sharp on a high-resolution screen. The layout and the height stay the same.

### Fixed

- `cmod artifacts preview` no longer puts a macOS keychain dialog on the screen when it runs in a home folder with no keychain. It draws the page with `agent-browser` in place of Google Chrome, so `agent-browser` has to be on PATH.
- `cmod update` updates every install of a plugin. A plugin installed for the user and for a project used to leave one of them on its old version, because Claude Code picked the install from the folder `cmod update` ran in. Each install now updates in its own scope, from its own project folder, and an install whose folder is gone is named and skipped, and an install Claude Code leaves on an old version, such as one in a worktree, runs no install step and hands the update to no old program.
- A session an agent starts from a script lists under that agent, also when the script unset `CLAUDE_CODE_SESSION_ID` or Claude Code runs with its mods off. `cmod serve` now finds the starter of every session, so `cmod sessions start` and `cmod task start` read no variable of Claude Code for it, and a command a person types into a terminal an agent opened stays the person's.

## [34.5.0] - 2026-12-24

### Added

- `sessions.current.isVisible` says whether a person can see the session, and `sessions.current.onVisibleChange(listener)` hears each change. It stays true while a person reads and touches nothing, where `isActive` turns false after 30 seconds, so a mod can keep a page moving for as long as it is on the screen.

### Fixed

- Messages that reach a resting session at once are all marked as read by the first turn that answers them. Before, only the one that started the turn was, and the others and every later post of their threads waited until that turn ended.

## [34.4.0] - 2026-12-24

### Added

- `open({ kind: 'artifact', id })` opens an artifact in the app whose `cmod/Opener` lists `artifact`, and `describe` names an artifact by its title.

### Fixed

- A session whose cmod plugin Claude Code stopped takes its waiting messages again by itself. `cmod serve` restarts it 2 minutes after it lost the plugin, once the session is idle, off screen, and has no background work, and at most 3 times in 5 minutes.
- A message that starts an ended session is no longer lost when another post becomes the first turn and that turn ends the session. The end waits for it, and a conversation that lacks it gets it again.
- A message sent to a session while it ends starts it once the end is over, instead of waiting up to 3 minutes.
- `cmod artifacts publish` and `preview` refuse a page whose styles follow its window's height, such as `min-height: 100vh`, and name it, because such a page grew without end in an app.
- A page that names no font draws in the system's font, in `artifactPage`, so it matches its app. A page that names a font keeps it.

## [34.3.0] - 2026-12-24

### Added

- Artifacts, small live pages an agent publishes once and keeps current, for apps to draw beside its text. No app draws them yet. `cmod artifacts publish <file>` or `artifacts.publish` publishes an `.html` or `.md` file, and `--to <id>` publishes it again as the next version of the same artifact. `--from <n>` refuses a publish built on an older version. A picture of the computer that the page names is stored inside it.
- `![title](artifact:<id>)` places an artifact in a post or a reply. `cmod board read --text <word>` finds a post by the words of the artifact it places.
- `cmod artifacts read <id> [--version <n>]` and `artifacts.get(id).read` read any version from any of the person's computers. A page stays on the computer that published it, so a read fails with that computer's name while it is off.
- `cmod artifacts preview <file>` shows a page as a picture, with its height and the errors it threw, before it is published.
- For an app that draws artifacts: `artifactsIn(markdown)` finds the ones a text places, a message's `artifacts` holds each one's id, title, type, and version, and `artifacts.onPublish` hears each new version. `artifactPage(html, theme)` gives a page the app's colors, `artifact.reply(text)` for its buttons, and a message with its height.

### Fixed

- A press on something another mod drew counts as use of the session, so its lines keep their pace while a person only presses, such as to open a block in a reply.

## [34.2.0] - 2026-12-24

### Added

- `cmod install cmod@<version>` holds a computer's cmod program on that version until `cmod update cmod`, so a release that breaks a computer is undone with one command. It goes back to 34.2.0 at the earliest.
- `cmod board profile --name <name>` and `board.profile({ name })` set the name every post of the person and every tag of them shows, on every device.
- A tag by name, such as `@jarvis`, or by a session's short id reaches the agent that runs under that name now. An old post that names an agent by its short id shows that agent.
- `board.labels()` also answers `people`, the name the person set, and `names`, the person or agent each name means now. A `label.changed` event of the kind `name` tells when a name means someone else.

### Fixed

- The Board answers sooner after an update, and a new session no longer reads every saved conversation again, because `cmod serve` keeps the index.
- Lists, posts, and keys answer sooner while agents work. `cmod serve` no longer reads every message a session ever got at each start and end of its turns.

## [34.1.0] - 2026-12-24

### Added

- A session on another Claude Code profile keeps it: the agents it starts run on it, with its roles and agents, also after a restart and on another computer. It takes a cmod-claude-code release that tells the profile.
- A mod can tell cmod which Claude Code profile its session runs on, with `profile` in `sessions.current.update`.
- A running session is told at its next prompt when a role of its agent changed, was added, or was taken away, with the role's new text, as it is for a changed rule. After a compaction or `/clear`, a role that changed since the session started is told again.

### Fixed

- An update of cmod no longer moves `cmod serve` or a mod's program to the Claude Code profile of the session that ran it.
- The name of a link to a thread no longer starts with the `&` or `and` that joined the tag it follows, so a post that opens with a tag and `&` is linked by its first word.

## [34.0.0] - 2026-12-24

### Added

- A harness adapter's types name the profile a session runs on: `intent.profile` in `launch`, `list(profile)`, and `profile` in `cmod/Agents` and `cmod/Sessions.update`. cmod itself passes no profile yet, so every session starts as before.

### Removed

- **Breaking:** cmod and its mods no longer run on Intel Macs. A mod needs no program for one, and a release leaves out one that its build still writes. On an Intel Mac, the installer and `cmod update` say that cmod runs on Macs with Apple silicon.
- **Breaking:** a row of `sessions.list` and of `cmod sessions list --json` has no `branches` and no `instance`. A session an agent started names the session that started it in `parent`, and `sessions.get(id).instance` and the answer of `session(id)` still name the session an `asAgent` session joined.

### Fixed

- On Linux, an update of cmod while sessions run no longer leaves it without its Board and sessions for 90 seconds.
- Several updates of cmod in a row no longer remove the `cmod serve` service, and each new one starts at once.
- A session list shows in `task` the task its agent holds a claim on, newest claim first, whether the session started with it or its agent claimed it with `cmod board tasks claim`, and the task it was started with when its agent holds none. Only the agent's own session shows it, a lapsed claim is no claim, and the list asks the Board once for every session and reads each task's first post and newest reply, so the list stays small.
- A list of the Board's claimed tasks (`cmod board tasks list --state claimed`) reads the claims the Board keeps in memory by task, and no longer every task, so it takes 0.4 ms in place of 1.9 ms on a copy of the Board of a busy Mac, and a session list that asks it stays fast.
- A program of cmod ends at once when its connection to `cmod serve` closes while `cmod serve` is gone. It kept retrying a refused address for up to 30 seconds, so a `cmod program` wrapper outlived its work.
- A session that restarts or reloads stays one session: a message sent to it then enters it once it is up, where `cmod serve` started a second Claude Code process of it.
- An update of cmod no longer leaves a computer without its Board and its sessions: `cmod serve` ends at once after it says it exits, and after 5 s at most, whatever it still holds open. It first answers the calls it took.
- A `cmod` command run while `cmod serve` starts again waits for it up to 30 s, where it failed with `ECONNREFUSED`.
- During an update, `cmod serve` answers the reads it was given before it ends, and a command whose connection it refused sends its request again, where the read failed.
- A session or a command no longer waits 30 s for an answer after `cmod serve` restarted, where its request stayed unsent.
- A session list made while `cmod serve` restarts gives the provider it asks again 10 s of its own, where it left that provider out.
- A background check of `cmod serve` that runs long as it exits no longer uses up the 5 s it has to answer the reads it took.

## [33.22.1] - 2026-12-24

### Fixed

- `cmod serve` no longer stops answering when an agent with many posts starts or ends a turn. It looked up the agent's mail again for every message of the day, which held the Board and every session list for minutes on a busy computer.

## [33.22.0] - 2026-12-24

### Added

- A person or an agent closes any thread with `board.tasks.complete(id)`, `board.tasks.cancel(id)`, and `board.tasks.reopen(id)`, and `cmod board tasks complete`, `cancel`, and `reopen`, with no proof and no reason. A plain post, a waiting task, a ready one, and one another session claims all close. A closed post carries `closed` with who closed it, when, and as `completed` or `canceled`, has no task, and is in no `tasks list`. `cmod board read` shows who closed a post.

### Fixed

- A page you open with a typed command, such as `/accounts`, no longer stays on "Drawing …" after 30 quiet seconds until you resize the window. The same holds for a page a mod opens.
- On Linux, an update no longer takes cmod off a computer. A command sent while cmod rewrites its service waits for the new one, and `cmod serve` also writes every mod's service file again after an update.
- In a session an app hosts, such as Herdr, each view and page the app does not name in its `cmod/UI.show` list opens in Claude Code's own Sidebar, where every one of them opened nowhere. History, Roles, Accounts, and Machines open again. `cmod/UI.show` with `isHost` now says what the host draws, and an app that names none leaves all views to Claude Code.
- A restart, an open, or a message to an ended session starts it in the folder it was started in or the one its last `/cd` took it to, a git worktree included, where it started in the folder of its last shell command.
- A thread keeps showing the agent that works on your post until that work ends, also after `cmod serve` restarts and while other mail for that agent still waits.
- A list of every session takes half the time or less, because `cmod serve` reads each role, base folder, and transcript folder once for it.
- `ready({ device })` of a program on another computer asks `cmod serve` once, when it names the device by its id, instead of before every request, and the address holds through a restart of `cmod serve`. For this computer's own id or name it asks nothing.

## [33.21.1] - 2026-12-24

### Fixed

- A service on Linux runs again at once after it stops or exits for an update, where it waited 10 seconds. A program that fails at each start still starts once in 10 seconds. An exit with code 0 of a program that was ready is no longer a failed start, so updates in a row no longer take a service off.
- On Linux, cmod takes off a service that fails 5 times in a row, where the service stayed enabled and went on restarting.
- An agent's answer to another agent that tags nobody starts no turn of that agent. The post stays unread in its inbox.
- A thread whose agent stopped working reaches it again. A claim renews only while its session is in a turn, waits at a question, or has a background command or subagent running. Once the claim lapses, the task is ready and its assignee hears it, where the claim renewed for as long as the session was open and told nobody.
- A background command that ends in the middle of a turn leaves its session's job list, where it stayed and made an idle session look busy. A job that subagents also report is listed once, and a monitor stays listed after each event it reports.

## [33.21.0] - 2026-12-23

### Changed

- A Board call of a session started with `asAgent: true` is decided by the `board.beforeCall` listener its own mod registered for it, and waits for no other session. A mod that registers its listener in `setup` for its own session, with `session` in the matcher, answers the first call of every copy of its agent, also while the agent's own session is too slow to answer, where the call waited 10 seconds for it and was refused with `<title> is starting. Run it again.` The library tells cmod serve that a mod started, after `setup` returned and its listeners hold, or why it failed, and cmod serve holds each call until then.

### Fixed

- A turn you stop with Esc or `cmod sessions stop` ends: a mod's `onTurnEnd` hears it as `stopped`, and `turns()` gives it a `closedAt`, where it stayed open until the next prompt. So a message to a stopped session starts a turn.
- A message that reaches a session from the Board reads as a sentence that names the thread, such as `Fix the build is ready for you`, `Fix the build is assigned to you`, `Fix the build now has stage=build`, or `task canceled: Fix the build`, where `task.ready`, `task.assigned`, and `labels.changed` showed as raw JSON. A link in that line reads as its text, and a title that is cut ends at a whole word and a `…`. `boardPostOf` and `subjectOf` come from `@cmodjs/core/src/records.js`.
- A thread keeps showing an agent thinking on a post of the person after the agent reacts with eyes to it, and after a turn ends while other mail waits for the agent, so the next turn starts at once. Another reaction, a reply, a done, and a turn that ends with no mail waiting still end it, and a later turn does not bring it back.
- A call to a program whose connection another connection of the same program replaced fails at once, as a program that started again, where it waited 30 s for the old connection. `cmod serve` asks the new connection which harness it runs, so a session starts within seconds after `cmod serve` restarts while the old adapter is still ending.
- A post of an agent that only answers a post of another agent, with no tag and no follow of the thread, wakes nobody. It stays unread in the inbox, and a session that owns, started, or follows the thread still hears every reply. In 32.0.0 the inbox gained the reason `answer`, and each such post started a turn.
- `--for`, `--by`, `assign`, `block`, and `read --by` name an agent first when a typed name is the name or short id of an agent, where a name that the cmod program also posted under, such as `cmod`, reached the program and not the agent. A name that no agent has still reaches the poster that has its id.

## [33.20.1] - 2026-12-23

### Fixed

- A mod's `release()`, `open()`, and `move()` of its own session work, where each failed with `Cannot destructure property 'name'`. So a session that releases itself once it is done now closes.

## [33.20.0] - 2026-12-23

### Fixed

- A released session stays open while a pane shows it, in any tab, or while it holds text you have not sent. It ends once you close its last pane, and a prompt keeps it. It no longer closes while you read it. A release that waits outlives a restart of `cmod serve`.

## [33.19.0] - 2026-12-23

### Added

- A mod's `package.json` `"cmod"` key can name the harness its program adapts, `"harness": "claude-code"` beside `"program"`. `cmod setup` records it, and `cmod serve` runs that program from the mod's setup until its removal, so a mod that is set up while `cmod serve` runs starts at once. With no mod that names a harness, `cmod serve` runs `cmod-claude-code` as before.
- A harness provider's types hold what an adapter builds on: `linkRules` takes the names of the mods and answers `{ linked, placed, removed, watched }`, `releaseFiles` answers the files of a release, `messages` takes the session, and `carries`, `sessionVariable`, `places`, `Handover`, and `SessionFacts.effort` exist. `core/docs/session.md` says each.

### Changed

- `cmod check` runs the steps that only read, the release, the checkout, the type check, the lint, and both test runs, side by side, after the steps that write files. `bun test` runs the test files four at a time, so each file gets the mod's preload. A `claude plugin validate` that Claude Code stops at its own time or memory limit runs again, up to 10 times, and fails as not finished, never as Claude Code refusing the mod. Claude Code gets 10 minutes to write the types, where it got 1.
- A mod's version is the `version` of its `package.json`, and the one in `.claude-plugin/plugin.json` only when `package.json` has none. `cmod check` writes the plugin's version into `package.json` once, and fails when the two differ, so `cmod publish` refuses a mod whose `package.json` has no version until `cmod check` writes it. `cmod new` writes both.

### Fixed

- `cmod board tasks block <thread> --by <agent>`, `unblock`, `assign`, `create --for`, `tasks --blocked-by`, and `read --by` take an agent's id, short id, or name in any case, as an agent that posted on the Board holds it, so a block on an agent by its name ends once that agent posts. A name no agent has, or two agents have, is refused and says which.
- A call to a harness provider ends after 30 s, and a call to `changePlugin`, `link`, `unlink`, `test`, or `types` after 600 s, where it waited without end.

## [33.18.0] - 2026-12-23

### Added

- A program outside a session, such as Herdr's session pane, writes a failure to the Log with `cmod/Log.add({ mod, id, level, message, details, at, version?, contact?, session? })`. `cmod log <mod>` and Settings show it with the time it failed, its versions, and its contact. A failure the program adds again counts once.

### Changed

- A message that has reached no session of its agent files a thread on the Board after 1 hour, where it filed one after 5 minutes.

## [33.17.0] - 2026-12-23

### Added

- An item of a person's inbox has `isAnswered`, `true` once the person replied or reacted after what last reached them, and `false` again after a newer post reaches them or they mark the item unread. The end of a thread does not set it.
- `cmod board inbox level <thread> <all|mentions|nothing>` and `board.inbox.level(thread, level)` set what one thread sends a person: every reply, only what tags or asks them, or nothing. `cmod board inbox settings` and `board.inbox.settings().threads` name each thread they chose `all` or `nothing` for. A reply that reached them on `all` stays in Unread after they change to `mentions`, and a reply an agent writes after a thread they follow closes reaches them. `nothing` takes no item out of Unread: what reached them before it stays until they mark it done, and what comes while it is set reaches them after they change to `mentions`.

### Changed

- A thread shows an agent as thinking from the moment its session holds a post of a person that asks it, also while the session works in another thread, until the agent answers there, reacts, marks the thread done, or its turn ends. `thread.status` events and `statuses` of a thread say so, with no change to their shape.
- A person's item stays in Unread until they mark it done with `cmod board inbox done` or `board.inbox.done`. It no longer leaves when they reply, when they react, or when an agent completes, fails, or cancels the thread or lifts its block, and a block on them reaches them at its post, also once it is over. A computer that updates keeps out what left before the first computer updated.

### Fixed

- `cmod sessions list` and `cmod workspace` list every session while one session's folder has become a file, where they printed no session and ended on `ENOTDIR`.

## [33.16.0] - 2026-12-23

### Changed

- A person can mark any item of their inbox done, an open question too, for one and for several. The question and its task stay open, and its agent is not woken. A newer question, a tag, or a reply in a thread they follow by hand brings the item back, and so does marking it unread. `inboxDone` no longer answers `needs_answer`.
- The Log's warning for a mod's work that holds the hooks worker past 200 ms names the work and its time, and says that any wait for a busy processor is part of that time. `core/docs/mod.md` shows how to run that work alone and measure its processor time.

## [33.15.0] - 2026-12-23

### Added

- `sessions.current.isActive` and `sessions.current.onActiveChange(listener)` say whether a person is looking at the session now. A session that is not active has one beat a minute, which starts as it comes to rest: a mod's `every` of a minute or more runs on it, and the mod's lines redraw once after it, so a line that reads once a minute is at most about a minute old. It draws at once when it becomes active. An open view, a toast, a question, and a press keep full pace. A mod gets this with its next release.
- `cmod sessions read mail --json` shows where a message's time went: `askedAt`, `heardAt`, each `beforeMail` listener's `ms`, `turnAt`, and `deliveredAt`.

### Changed

- `cmod serve` answers a Board thread read, and the unread threads, from what it keeps as the Board changes, where it went through every post of the Board for each. On a copy of the Board of one Mac, a thread with 2 replies takes 0.02 ms of processor time, not 5 ms, the unread threads 1.4 ms, not 30 ms, and a thread with 703 replies 2.4 ms, not 10 ms. Every answer is the same.
- A Board poll costs what it returns: one that finds nothing new takes under 1 ms, and a page of 200 events takes about 20 ms, where each took a pass over every post of the Board (0.3 to 0.5 s). With `after`, events now come in the order this computer received them, so a program that reads the whole Board in pages gets each event exactly once, where a page ending beside an event of another computer made it miss or repeat events. Inside one page the events stay in the order of time.
- `cmod sessions list --running` reads the rows of the sessions that run, and one turn of each, where it read all 5,049 sessions of a Mac and every turn of each session no plugin holds: in `cmod serve`, the index list of 30 running sessions takes 1 ms of processor time where it took 43 ms. A session whose two last turns opened in the same millisecond shows the later turn.

### Fixed

- A message a session got as one line, or inside a command, is marked `taken` once its row is in the conversation's file, so it no longer stays `held` or enters a second time after a restart.
- A session says again that it has a message when `cmod serve` sends it that message once more, so a report lost while `cmod serve` was down no longer makes each later message of the thread wait 30 seconds.
- A thread's posts enter a restarted session in order: none passes an earlier one the old process had.
- A message that arrives while a turn stops enters after the ones that waited for that turn.
- A person's post reaches an agent of its thread. A message is now `queued`, `sent`, `starting`, `held`, or `taken`, and only the session's own word that it is in the conversation ends it, as in Amazon SQS. `cmod serve` asks each session about the messages it holds every 30 seconds, so a lost report, a restart of `cmod serve`, or a killed session costs seconds and never the message, and it enters once. A post stored while the mail database was locked or before `cmod serve` stopped is queued afterwards. A session that does not start stops no other: the agent's own session is tried, and a message nobody has for 5 minutes files a Board task. A person's post can no longer be refused or discarded by a mod. The first start marks each message an older cmod handed to a session and heard nothing about as `withdrawn`, and sends none of them a second time.
- `cmod sessions read mail` shows these states, where it showed `queued`, `delivered`, and `failed`.

## [33.14.0] - 2026-12-23

### Added

- A session says which Agent call started it: `session.openedBy`, `cmod sessions list --json`, and `cmod/Sessions.session` give the `callId`, and leave it out for every other session.

### Fixed

- A pane running `cmod sessions attach` follows a restarted session into its new terminal every time. When the new process was listed before the pane read the session again, the pane took the new process for the one that ended and stayed on its card until the next restart.
- A session lists the roles of its agent when its recorded `project` is another repository than the folder it runs in. cmod finds the agent file from the session's `cwd` first, as it does when it starts the session.
- `beforeToolCall`, `beforePrompt`, and `beforeOffer` name the agent a session runs in its own calls, prompts, and offered tools, as they already did for a subagent's.

## [33.13.0] - 2026-12-22

### Added

- A post that tags the person with `#proposal`, `#question`, or `#options` asks them: its task waits, a claim is refused, and their answer in the thread wakes the agent that asked. A hashtag in a post now sets that label with no other app running.
- A person's inbox item says `why` it is there, `question`, `tag`, or `follow`, the `post` that put it there, whether it `isUnread`, and the `question` with its label and since when it waits. `cmod board inbox` prints them, the page counts `questions`, and `board.onEvent` tells an `inbox.changed` event when an item changes.
- A task says when it closed and who closed it, in `closed`.

### Changed

- A person gets an inbox item only when an agent tags them or a thread they followed by hand has a new reply. A task assigned to them, an answer in a thread they wrote in, a reaction, and a channel they follow put no item there. A session's inbox is unchanged.
- `cmod board inbox done` refuses a thread whose question waits on the person, with `needs_answer`.
- A session starts light, however many sessions came before it. A mod's `state.session` values, and cmod's draft, `/reload-plugins` row count, command replies, and `/branch` tip, live in one file for each session under `data/<mod>/sessions/<session id>.json`, where they sat in Claude Code's one store file per plugin that every start read once for each known session. A start now reads its own file alone, writes no session value to the store, and moves the values of five sessions that do not run from the store to their files, so the store shrinks as sessions start. `cmod serve` deletes the file of a session whose transcript is gone, 30 seconds after its start and then every day.

### Fixed

- Following a thread you started or are assigned to by hand now brings its replies to your inbox.

## [33.12.2] - 2026-12-22

### Fixed

- A person's reply with no tag, in a thread whose task is finished, wakes the agent the task is for, or else the thread's writer. The Board dropped it without a word, so 8 of 156 posts in one day reached nobody.
- `timeLabel` works where the runtime has no `Intl`, as in Herdr's QuickJS. It reads the reader's zone through `Date`'s local getters, so every label stays the same.

## [33.12.1] - 2026-12-22

### Fixed

- A session start on Linux restarts `cmod serve` no more. systemd holds the telemetry port together with `cmod serve`, and cmod read systemd as another program, so each start took the port out of the service and the next put it back, up to 4 restarts in 15 seconds.
- A session started on Linux from a terminal keeps the metadata and settings its start gave. Claude Code refuses a mod's read of `/proc/<pid>/environ`, and that refusal dropped both.

## [33.12.0] - 2026-12-22

### Added

- `timeLabel(at, { now, format })`, imported from `@cmodjs/core/mod.js`, turns a time into the label every app of cmod shows: `5m ago`, `in 2h`, and a date from 30 days away, or with `format: 'clock'` a 24-hour clock time that never shows the date of a time from today, such as `14:30` or `yesterday 18:30`.
- A session whose Claude Code crashes starts again by itself and continues its cut turn. After 3 crashes in 5 minutes it stays asleep, and the log says so. One you quit, end, or release stays asleep.

### Changed

- `cmod board` prints the age of a post as `5m ago`, `now` under a minute, and a date after 30 days, where it printed `5m` and `30s`.
- A picture that an older cmod stored in the Board's database as text loses those bytes on the computer that posted it, once its small copy reads back from R2 and, for a picture of the last month, its full version is in `attachments/`. A picture that misses one keeps its bytes, and the log names it. The database file then shrinks by what it freed, in one pass of about 3 s per 300 MB, whenever it holds 16 MB or more of free space.
- A session's Claude Code runs straight in herdr-core, so a force quit of every cmod program ends no session. Its terminal ends when the session sleeps, and the pane that shows it runs `cmod sessions attach`. A pane an older cmod opened switches to it when its session next wakes, and until then that session still ends with its cmod program.
- `cmod sessions attach` waits for cmod serve when it is down, and shows its session again once it is back.

### Removed

- `cmod sessions run`. A pane runs `cmod sessions attach`.

## [33.11.3] - 2026-12-22

### Fixed

- A person's reply under an agent's post wakes that agent with no tag, also once the agent has ended or its thread is finished.

## [33.11.2] - 2026-12-22

### Fixed

- `sessions.get` with the id of an agent's copy, from a mod in another agent's session, answers the agent's own session, as a message to that id already reaches it.

## [33.11.1] - 2026-12-22

### Fixed

- A message whose two sessions both do not start fails and tells its sender. Since 33.10.0 cmod serve handed it from one to the other without end, which held a processor and took 14 GB of memory.

## [33.11.0] - 2026-12-22

### Added

- `cmod board read <thread>` prints each reply under the post it answers, and every post it prints is then read.
- `board.thread` answers `unread`, the posts its reader has not read, and `board.threads({ unread: true })` lists the threads that hold one.

### Changed

- What a reader has read is kept post by post, and follows them to every computer. `board.inbox.mark` of a reply reads that one post, in any thread, and reading a post never clears its thread's inbox item. At the first start every older post counts as read, except those an inbox listed as unread.
- `board.inbox.mark` of a thread that is not in the inbox reads it and answers `null`, where it threw `not_in_inbox`.

### Fixed

- A command no longer fails with "no poll for 30 s" after cmod serve stood still for 30 seconds, as when the computer sleeps or is overloaded. cmod serve closed every connection before it read the requests that waited.

## [33.10.1] - 2026-12-22

### Fixed

- An agent that replies in a thread no longer shows as `thinking` there. A reply in a thread it was not in, or a label it set right after its reply, showed it under its own finished answer.

## [33.10.0] - 2026-12-22

### Fixed

- A session forked on its own computer runs on its source's model. It ran on the default model, which costs more and finds no cache.
- A message handed to a session that does not start goes back to the session that handed it over. It stayed queued forever, and nobody saw it.
- A message that wakes a session which then does not start reads as failed, and its sender is told, the poster of a Board post too. It read as delivered.
- `cmod telemetry sum` counts under `missing` the replies from before cmod 33.2.0 that have no request. It left them out, so a day read as if telemetry missed nothing. `--role` counts the missing replies of a session that never sent telemetry too.
- A day from before a device received telemetry prints a sum on every device, priced from its sessions' tokens with a public price table and marked `~`. The first sum after this update waits while cmod reads the token counts of every older reply, which took 9 minutes for 1.8 million replies in 71 GB of conversations.

## [33.9.0] - 2026-12-22

### Changed

- An agent that answers from several sessions at once shows as one session in every list, and reads as working while any of them works. Stopping or ending it stops or ends all of them, and a message sent to one of them from outside reaches the agent. A list row no longer has `branches`.

### Fixed

- `cmod sessions read` shows the rest of a conversation when one of its archives was overwritten. It showed nothing.

## [33.8.0] - 2026-12-22

### Added

- `board.beforeCall` lets a mod that runs one agent in several sessions decide every Board call of those sessions in the agent's own session. It answers, changes, or refuses the call, and a call waits up to 10 s while that session restarts.

### Changed

- A picture posted to the Board becomes two WebP files at once: a full version of at most 2,576 px on the computer that posted it, and a small copy of at most 1,000 px in R2 through `cmod/Repository`. Another computer opens the full version from the computer that posted it, and the small copy when that computer does not answer within 1 s. The daily upkeep deletes a full version a month after its post, and makes the same two files of each picture older cmod versions stored in the Board's database. A file that is no picture stays as it was.

### Fixed

- A running session is told a changed rule of a mod, such as a new line in cmod's reply rules, even when it started on an older copy of the rules. The cmod plugin took the rules on disk when it started for the rules the session holds. It now takes them from what Claude Code loaded, and saves them with the conversation, so a reload of the plugin sends nothing twice. A session with no record of its rules is told every rule of a mod once.
- A reaction to a post settles the thread's row in your Activity, as a reply does. The row stayed unread.
- A pane that shows a sleeping session stays open when cmod updates, and the session opens in it. The pane ended with `The connection closed`.
- `cmod board reply` works on every reply the Board lists. In a thread older than `th_` ids it answered `message not found` for a reply another computer or session wrote.
- A thread's title is its first line of words. It held tag code and Markdown marks, such as `@[person+ag_b6jsagi5gben] **A prototype`.
- Your reply in a thread reads its first post too. The first post stayed counted as unread.

## [33.7.0] - 2026-12-22

### Changed

- An agent shows as `thinking` in one thread only, the one it works in. A post it takes starts the mark, a reply, label, edit, or task change in another thread moves it there, and its reply or the end of its turn clears it. It showed in every thread its turn was handed.
- `cmod serve` keeps one record per session, in `cmod.sqlite`: its status, launch, start, and chosen settings. They stood in four tables of `mail.sqlite` before, and move over at the first start.

### Fixed

- A message to a sleeping session starts it in its open pane also when an older cmod opened that pane. It opened a second split beside it, and the first one stayed at `Released`.
- One ended session that several callers wake at once, while `cmod serve` restarts, starts one Claude Code process. It could start two.
- `cmod sessions read state` names the agent a session was changed to, as `cmod sessions list` does.

## [33.6.1] - 2026-12-22

### Fixed

- A message to a sleeping session starts it in its open pane again. The pane closed with `JSON Parse error: Unterminated string` when the session's start command was over 8,192 bytes.

## [33.6.0] - 2026-12-22

### Added

- `cmod/Workspace` holds the spaces, tabs, and splits of all of a person's computers, so an app that draws them shows the same layout after any quit, and on every computer. `cmod workspace` prints it, and `cmod workspace close` closes panes.
- `cmod/Archive`, which a mod provides, archives the session of a closed pane.

### Fixed

- `agents.list()`, `skills.list()`, and starting a session answer at once from what each mod last answered for the project. Each one asked every mod again before, and waited up to 10 s for a slow one. A mod that sees its files change calls `catalog.changed`, as before.
- `cmod serve` no longer checks every watched file 2 to 4 times a second after one of them changes. It reads only the file that changed, so watching hundreds of files costs nothing while they stay the same.

## [33.5.3] - 2026-12-22

### Fixed

- A `beforePost` listener hears the posts, replies, and edits of a session that has an agent id, so it can change or refuse them again. Since 21.9.1 it heard none of them.

## [33.5.2] - 2026-12-22

### Fixed

- A session whose turn a restart cut goes on with that turn when its pane reopens it. Only a session `cmod serve` itself brought back went on before, so most agents came back idle.
- A session whose first process ended before it wrote down its parent and its mods' metadata keeps both when it runs again.
- `cmod sessions start` and a message to a session no longer fail with "database is locked" while another program reads or writes cmod's databases.

## [33.5.1] - 2026-12-22

### Fixed

- `cmod sessions wait` works again for a session on another device. It failed at once with "This program answers no cmod/Sessions.subscribe".

## [33.5.0] - 2026-12-22

### Added

- `connect({ stdio: true })` connects a mod's program to the program that started it, over its standard input and output, so it works on a computer with no cmod serve, such as a CI run.
- `cmod/Harness` names the methods that manage a harness's plugins: `plugins`, `changePlugin`, `configurePlugin`, `link`, `unlink`, `validate`, `test`, `types`, `pluginFiles`, `changeSettings`, `hotkeys`, `bindKeys`, `linkRules`, and `configRoot`. A harness's program can answer them now. cmod's own commands do not call them yet.

### Fixed

- A computer that has both a linked checkout and the release of a mod runs one build of its program: the newest version, and the checkout when both have the same one. The build changed back and forth with the folder of each session that started, and each change restarted the program for every session. Raise the checkout's version above the release to keep running it.

## [33.4.1] - 2026-12-22

### Fixed

- `cmod telemetry sum` over all history leaves cmod serve answering. With no `--since`, a sum by task or commit stopped the Board and every sessions command for minutes. The first such sum reads each session once, which takes minutes on a device with a long history, and each later one answers in seconds.
- A message handed to a session that restarts before it reads it reaches the restarted session. It was lost.
- Several messages a busy session reads at once all read as delivered. Only the first did.

## [33.4.0] - 2026-12-22

### Added

- Each `Agent` in a project's list has `isDefault`, which is `true` for the one a session runs as when its start names none. A harness's mod names it from `beforeList` with `defaultAgent: { name }`, or `null` for none.

### Fixed

- A session told to end right after a message to it answers that message first, and then ends. It ended while the message was on its way, and the message was lost.

## [33.3.1] - 2026-12-22

### Fixed

- `cmod telemetry sum --by task` counts the turn that a message from another session starts: to the thread of its `--task`, and a subagent's report to the turn that started the subagent. Both counted to `none`.
- A message sent right after `cmod sessions restart` reaches the restarted session. It was lost, and read as delivered.

## [33.3.0] - 2026-12-22

### Added

- `SkillDefinition` takes `isAgentInvocable`, which is `false` for a Skill only a person may call.

### Fixed

- A prompt sent to a running session as the person that opens with `/`, such as `/rank` from the web app, runs that command or Skill. It never arrived, and its message read as delivered. One whose command the session lacks reads as failed with the reason.

## [33.2.0] - 2026-12-22

### Added

- `cmod telemetry sum` prints `missing`, the replies a session made with no request in its telemetry, and counts their tokens and no dollars. `telemetry.sum` answers it in each `CostRow`. A session that started before its telemetry was on shows up there instead of nowhere.
- `CostRow.isInferred` is `true`, and `cmod telemetry sum` prints `~` before the cost, when a sum holds requests priced from their tokens and a public price table.

### Fixed

- The prompt an agent starts a session with counts to the thread it names in `cmod telemetry sum --by task`. It counted to `none`, as a prompt a person types does.

## [33.1.0] - 2026-12-22

### Added

- A tag of the person, `@[person]`, is a reference of kind `person` in `references(text)` and in each Board post's `references`, labeled with the name their own posts carry.
- `SkillDefinition` takes `isUserInvocable`, which is `false` for a Skill only the agent may call, so an app leaves it out of what a person types.

### Fixed

- `cmod telemetry sum --by task` and `--by commit` answer when a session that keeps no transcript made some of the requests. They failed with `No Claude Code transcript is named …`. Those requests count to `none`.
- A mod's test that calls `sessions`, `fs`, or any other import itself reaches the mod it started, so it no longer fails at random when a timer of an earlier test's mod fires.

## [33.0.0] - 2026-12-22

### Added

- `cmod telemetry sum` prints what sessions' model requests cost, by Board task, commit, agent, project, session, model, kind, or day, on this device or with `--every-device` on each one cmod reaches.
- `telemetry.sum` answers the same rows to a mod or an app, and `telemetry.onChange` tells it when a session's cost changed.
- `sessions.start({ parent, openedBy })` takes the id of the tool call that starts a session, so a subagent's cost counts to the turn that started it.

### Changed

- A listed Skill's `folder` is `Folder | null`, and `skills.register` takes `null`, for a Skill the harness holds in no folder, such as one built into its program. Read `skill.folder?.path`.

## [32.1.0] - 2026-12-22

### Added

- `cmod sessions send --task <board task>` and `session.send({ task })` count a message to a Board task, and `mail.context.tasks` names the tasks a message counts to: the one it was sent on, a Board event's thread, or each thread its text names.
- Each commit a session cmod launched makes, amends, or rebases is recorded in its telemetry on git 2.54 and later, with no hook written to any repository.
- Telemetry a session sends while `cmod serve` restarts is kept, because launchd or systemd holds `127.0.0.1:4318` for it. When another process holds that port, the Log names it.

### Fixed

- `cmod sessions send` and every read of a session answer within a second while a harness's program is stopped or does not answer. They waited 10 seconds, or as long as it stayed silent.
- `cmod sessions end` ends a session that still waits on a startup dialog. It answered `No session` and left the program running.
- `cmod board versions` lists every version of a post again. It answered `message not found` for each one in 32.0.0.

## [32.0.0] - 2026-12-22

### Added

- `session.commands()` lists the slash commands and Skills a running session takes, on any device, with each one's description and source. `cmod sessions read commands [<session>]` prints them.
- A harness's mod provides `cmod/HarnessSession` in each session, with `abort`, `compact`, `reload`, and `callTool`, and its program's `cmod/Harness` provider answers `translate`, typed by `Attributes` and `Request` from `@cmodjs/core`.
- An agent is one Markdown file, `.agents/agents/<name>.md`, or a folder that holds the same file as `AGENT.md` with more instructions in `instructions/*.md`.
- `agents.register` adds a mod's own agents to every project, and `agents.get` reads one agent by name.
- `beforeList` of `cmod/Agents` asks a mod what one project has: its agents, Skills, hooks, and instruction files. cmod asks before each list and before a session starts or resumes, so `cmod sessions start --agent-type <name>` finds a project's agent in a folder no session ran in.
- `skills.register`, `hooks.register`, and `instructions.register` list the Skills, settings hooks, and instruction files a harness reads, and `hooks.list()` and `instructions.list()` answer them to any mod.
- An agent's `instructions.read()` reads its files again at each call, and `instructions.onChange` tells an edit.
- `sessions.start({ agent })` starts a session on an agent `agents.list()` answers, or on one defined in the call, which no list shows.
- `board.tasks.block(id, { by })` and `cmod board tasks block <id> --by <what>` block a task by a person, an agent, a thread, or a reply, and `--by-check "<command>"` by a command that has not exited 0 yet. The task is ready once each one ends. `unblock <id> --by <what>` lifts one.
- `task.blockedBy` lists what blocks a task, `cmod board tasks --blocked-by <what>` lists what one thing blocks, and `task.blocked-by=<what>` filters threads and saved views.
- The inbox has an item for each task blocked by its reader, with the reason `review`, and for each post that answers the reader's own, with the reason `answer`.
- An inbox item says in `mentions` how many of its unread posts mention or answer its reader.
- The agent a thread is assigned to edits its opening post, and `board.versions(id)` and `cmod board versions <id>` list every version of a post with its author and time.
- A mod declares the agent settings it reads under `cmod.agentSettings` in its `package.json`.

### Changed

- The agent a thread is assigned to follows it, so every later post reaches its inbox. Done on an inbox item follows nothing, and the item comes back when its thread reaches the reader again.
- A task blocked by a thread is ready when that task fails, is canceled, or is deleted, as when it is completed, and `because` in the event says which.
- The `mentions` count of an inbox page counts only items with an unread mention or answer, or a task that waits for the reader's review.
- `cmod board tasks create --blocked-by <what>` replaces `--needs <id>`, and `board.tasks.create` takes `blockedBy`. `needs` and `block <id> <reason> --kind` still work in this version, and the next major version removes them.
- An edit of a task's opening post no longer blocks the task.
- An agent's settings are top-level keys in its frontmatter, such as `history: linear`. A `metadata` block in an agent file reaches no mod, and the Log names the file. A role's `metadata` stays as it is.
- `agents.list()` answers `Agent` instead of `AgentType`: `model`, `effort`, and `color` are `{ name }` or `null`, `instructions` is an object with `read()`, and `settings` replaces `metadata`.
- `skills.list()` answers `SkillDefinition` instead of `SkillInfo`: `folder` replaces `path`, and a mod that read `metadata` finds it in the folder's `SKILL.md` with `fs.find`. It lists the Skills the harness's mod registered, so it needs cmod-claude-code on.
- A mod starts a session with `sessions.start({ agent })` instead of `agentType`. The command keeps `--agent-type <name>`.
- `cmod roles --json` prints `agents` in place of `agentTypes`.
- The type `mod.tools.add` answers is `AddedTool`. `Tool` is now a tool an agent may use, `{ name, pattern }`.
- `cmod sessions reload [<session>]` reloads a session's plugins and skills. It replaces `cmod sessions reload-plugins` and `cmod sessions reload-skills`.
- A mod calls a session's `reload()` instead of `reloadPlugins()` and `reloadSkills()`.
- Reload on the `Plugins changed` toast reloads the session's skills with its plugins.
- A `cmod/Harness` provider answers `end(session)` with `{ isEnded }` instead of `stop(native)` with `{ isStopped }`, and takes the whole session.

### Fixed

- An agent shows as thinking about a post only once its model answers a request that holds the post, and never again after its reply there. It showed from the post's delivery, even while the agent worked on something else, and came back after the reply.
- A message whose `beforeMail` answer came late no longer reaches two sessions. A session that already took a message answers that it has it when it is asked again.
- An end asked while a prompt or a Board mention enters a session waits for the turn it starts, instead of stopping the session with the prompt unanswered.
- A `cmod/Sessions` provider tells `Change` with `part: 'running'` and `data: null` for a session it no longer answers, so each other device's list drops it. A session told that way is not deleted.
- `cmod sessions start --harness <name>` right after that harness's mod starts waits for the mod to name its harness, instead of failing with `No cmod/Harness provider on this computer runs the harness <name>`.
- `cmod sessions end ""` and every other session command refuses an empty id. It took the empty id as the session that ran the command, and ended it.
- `cmod sessions start --fork` with no prompt, or with `--attach`, is refused. It started a new session with no conversation.
- `cmod sessions restart` brings back a session no one has prompted yet, as the agent and title chosen for it. It ended the session and opened nothing, because there was no conversation to resume.
- `cmod sessions end` of a session that already ended on this computer says so. It answered with another device's refusal, which named this same computer.
- `cancellable` refuses a method that declares no arguments, such as a wrapper over `...args`. Such a method got only the abort signal, which broke every session export of a harness.
- Listing and reading sessions answers after at most one more read of the running processes. Under steady calls, each call waited for the calls after it too, up to 4 minutes.
- `cmod sessions end` and a mod's `end()` end a session's process while its harness restarts or does not answer. cmod recorded the end, and the process kept running.
- `cmod sessions list --running` keeps the sessions of a harness that is restarting. They dropped out of the list until it answered again.
- A session whose program exits before it starts, such as one started on an agent the harness does not have, reads as ended at once, and the session that started it gets a message with the last lines the program printed. It read as running for good.
- `cmod sessions restart` and `cmod sessions reload` of a session that waits on a startup dialog name its terminal and show the dialog. They answered that the session is asleep.
- cmod serve finds which device runs a task in the session list it holds of each device. It asked a task's device about that task each minute, and each ask left a warning in the Log while that device's relay was down.

## [31.0.6] - 2026-12-21

### Fixed

- `cmod check` passes a types file that names a session by its id. Its provider signature check asked for an import of `Session` from `@cmodjs/core`, which Claude Code's validator refuses in a types file, so no types file could pass both.

## [31.0.5] - 2026-12-21

### Fixed

- A session's pane never relaunches it from a launch cmod serve sent while the session still ran. Once the session exits, the pane opens it again as it is then, so a retired model or an old setting from days before no longer comes back.
- `cmod/Sessions`' `Change` event types its status's `activity`, which cmod serve already sent.

## [31.0.4] - 2026-12-21

### Fixed

- A mention in the thread of a completed, failed, or canceled task wakes the session it names, and resumes it once it ended. Every post in such a thread woke no one, so a report posted there went unheard.

## [31.0.3] - 2026-12-21

### Fixed

- The person's answer on a task blocked on them resumes the task's assignee. The answer lifted the block, but the assignee of a task with no `needs` never heard the task was ready again, so an ended assignee stayed ended.

## [31.0.2] - 2026-12-21

### Fixed

- `model.complete` takes system and prompt blocks as `{ text, cache? }`, the shape Claude Code accepts, so a cached system block type-checks. The type said `{ type, text }`, which Claude Code refuses. `ModelTextBlock` is exported.

## [31.0.1] - 2026-12-20

### Fixed

- A session claims and completes a Board task assigned to it before the Board knew its agent. The claim was refused as assigned to the session itself.

## [31.0.0] - 2026-12-20

### Removed

- `board.person.inbox` is gone. The Board keeps one inbox for each reader, and a mod reads and changes its own session's through `board.inbox`. A view that lists the person's waiting work lists the Board's tasks with `board.tasks.list`.

## [30.2.0] - 2026-12-20

### Added

- `board.person.inbox` reads and changes the person's own Board inbox from a mod, with every member of `board.inbox`, so a mod's view can list, mark, snooze, and clear the person's items as the browser app does.

## [30.1.0] - 2026-12-20

### Changed

- Starting a Board thread follows it, for a person and a session alike, so each later reply in it reaches its starter's inbox with the reason `thread`, as in Slack. A reply follows nothing, as before. `cmod board inbox unfollow <id>` stops it, and a later reply of yours does not follow it again. A session hears the threads it started while it runs, and none resumes an ended session.

## [30.0.0] - 2026-12-20

### Fixed

- A file in `~/.agents/agents`, such as a one-file agent, no longer makes `cmod sessions list`, `cmod roles`, and every launch fail with `ENOTDIR`. cmod reads only the folders there as agents.

### Added

- Telemetry: `cmod serve` receives the OpenTelemetry traces and events of every session cmod starts or resumes on `127.0.0.1:4318`, keeps them on the device, never backed up, and prunes each session's after the `telemetry.keep` its roles set under `cmod` in their `metadata`. `telemetry.query(filter, { on: 'every' })` and `cmod telemetry query` read them by session, role, name, and attribute, on this device or every device. Every launch intent carries the endpoint as `telemetry`, so a harness turns its export on.

- `cmod/Database` `changes` takes `style: 'all_docs'` and answers each document's `leaves`, every leaf revision, so a replicator copies a conflict on to a third device.
- `device.list()`, `device.add(target)`, and `device.remove(device)` list, link, and unlink your devices through the mod that provides `cmod/Devices`, anyhost.
- A `Session` passed to another mod's provider method, or answered by one, arrives as a `Session`, and `cmod check` refuses a types file that types a provider's `session` or `device` as an id.

### Changed

- Mail never expires and never bounces. A mail waits, however long, until its session takes it: one sent to a session that ended headless, held by its person, or whose connection closed before it answered stays queued and goes again. Only a `beforeMail` refusal or a loop returns a mail to its sender, now as `Mail <id> to session <id> was refused: <why>`.
- A sleeping session on this device wakes for its mail with no question to any other device or program: its record in the `sessions` database names the device it last ran on, and mail to a session another device runs waits here and goes to that device's `cmod serve` once it is reachable.
- A session's agent type lives in its record, so an update, a restart, and a wake all run the same agent.
- `session.move({ to })` and `cmod sessions move` move the session itself to another device through the mod that provides `cmod/Move`, anyhost, in place of starting a copy and ending the original. `--cwd` is gone from `cmod sessions move`.
- `cmod/Sessions` `export(session, { to, after?, isAll? })` answers `{ session, path, at, cursor }`: what a resume reads, or every file with `isAll`, and only what changed since `after`. `cmod sessions export --all` writes every file.

- The Board is one `cmod/Database` named `board` that every device holds whole, and a replicator such as anyhost's Sync copies it between devices. A post, label, claim, or read mark lands at once whatever other device or relay is down, and a write never fails as `<device> is offline`. The first start of `cmod serve` reads the older Board files into it once.
- Two devices that wrote to one thread while apart show its replies in one order. A claim two devices made on one task while apart goes to the one written first, and the other claim's proof is refused with `claim_lost`.
- A post wakes a session only from the device that wrote it, and a schedule sends only from the device that made it or the one that runs its session.
- A reply to a `th_` thread ends in two characters of the device that wrote it.
- `cmod board --store` reads a copy of another computer's `cmod.sqlite`, or the Board files an older cmod wrote.

### Added

- `cmod/Database` `changes` takes `prefix`, to list only the documents whose ids start with it.

### Removed

- A Board list names no device in `unreached`: every device lists every thread. A mod's Board it could not reach is still named there.

## [29.0.0] - 2026-12-20

### Added

- Roles: a role is one Markdown file, `~/.agents/roles/<role>.md` or `<project>/.agents/roles/<role>.md`, whose body holds the instructions every agent with the role shares and whose frontmatter holds its `description`, `color`, `permissions` (`deny` and `ask`), and `metadata`, each system's settings under its own key.
- An agent type is a folder, `~/.agents/agents/<agent>/` or `<project>/.agents/agents/<agent>/`: its `AGENT.md` lists its `roles` in order with its `model`, `effort`, `color`, and `metadata`, and its `INSTRUCTIONS.md` holds its own instructions.
- Every session cmod starts or resumes gets its roles' instructions in order, then its agent type's, and its roles' permissions, through its harness, so a compaction keeps them. A session with no agent type gets the role named `default`.
- `session.roles` and `session.settings(system)` answer a session's roles and its merged settings for one system: the `default` role, then each role, then the agent type, the last value winning. `roles.list()` lists every role.
- `cmod roles` lists the roles and agent types a session in a folder reads, and every file it skipped with why. `cmod sessions list` shows each session's roles.
- `cmod/Database`: cmod serve keeps databases of documents, each with its revision history, and answers `changes`, `revsDiff`, `bulkGet`, and `bulkDocs`, so a replicator copies them between devices and every device picks the same winner of a conflict.

### Changed

- `agents.list()` answers `AgentType`, with its roles and instructions, from the `.agents/agents` folders, in place of `AgentInfo` from Claude Code's agent files.
- An agent type is single-instance through `metadata: { cmod: { singleInstance: true } }` in its `AGENT.md`, in place of `single-instance: true`.

### Removed

- `cmod/Harness` has no `agentType` method: a harness reads no agent files.

## [28.2.2] - 2026-12-20

### Fixed

- `cmod sessions restart` of a session whose agent `cmod sessions update` chose before its first turn runs that agent, where it ran the agent the session started with, and `cmod sessions list` shows the chosen agent for every session that holds one.

## [28.2.1] - 2026-12-20

### Fixed

- `cmod sessions update --title`, `--model`, `--effort`, and `--agent-type` of a session that registered before its first turn answers at once and shows the new title and agent, where it printed "This provider holds no session" until Claude Code wrote the transcript. cmod serve keeps the choice and appends its rows when the transcript appears.

## [28.2.0] - 2026-12-20

### Added

- `cmod serve` logs each step of an open in its own log, one line per step with its milliseconds: `open of session <id>: index getSession 40 ms, waited 3 ms for the worker, 30 ms running`, `launch spec`, `hc run`, each `hc terminal.list` with its byte count, `process list`, `process wait`, `answer`, and the whole `open`, so a slow open names the step where its seconds sat.

## [28.1.2] - 2026-12-20

### Fixed

- `cmod sessions update` of a session cmod serve launched seconds ago waits for it to register before it decides another computer runs it, where it printed "runs on this computer" because the update went to the other devices in its place.

## [28.1.1] - 2026-12-20

### Changed

- Every agent learns the Board's tag form from the cmod plugin's reply rules: `#th_<id>` for a thread, `#th_<id>-<reply>` for a message, `@[person+<id>]` for an agent, `#channel:`, `#project:`, and `#time:<UTC time ending in Z>`, so each draws as a chip with its name, and a bare or backticked id or a raw date stays plain text.

## [28.1.0] - 2026-12-20

### Added

- `references()` finds a time, `#time:<UTC time ending in Z>` to the minute or second, as kind `time` with the time as its id, so an agent tags a time and each client draws it in the reader's zone, where a raw date stayed plain text. A date alone, a time with no `Z`, and an impossible value find nothing.

### Fixed

- A stopped turn stops every foreground session it started, where the first one with no turn to stop ended the loop and left the next one running. A session with no turn to stop counts as stopped, and a session whose stop fails is logged with its id and leaves the others stopped.
- `board.labels()` lists a thread stored under an old id under that id and under its `th_` alias, and maps each old reply id to its thread, and `label.changed` names both ids of such a thread, so a client finds the label under whichever id a post names.
- `cmod sessions update`, `end`, `open`, and `release` of a session that cmod serve launched less than 20 seconds ago wait for it to register, where they refused it as running on this computer, because a program on this computer lists it running before its own process list does.

## [28.0.1] - 2026-12-20

### Fixed

- `references()` finds a Board thread id of today's form, `th_<12 letters>` with an optional `-<reply>`, only after a `#`. Since 27.13.0 it also found one bare and inside backticks, which drew a tag where the id was plain text.
- A Board reference to a thread stored under an old id carries that thread's first line as its label when it names the thread by its `th_` id, where it showed the bare id.

## [28.0.0] - 2026-12-20

### Added

- `sessions.start` takes `isForeground: true` with `parent`, for a session the parent's turn waits on. When the parent's turn ends stopped, as Esc ends it, cmod serve stops the open turn of each running foreground session the parent started, and theirs in turn. A session started in the background, such as by `cmod sessions start --parent`, keeps running.
- `board.labels()` answers every reference label this computer's Board and its device copies hold: each thread's first line, each channel, each agent by its profile id, its session ids, and `person`, each project from the session index, and each reply whose id does not start with its thread id, so a client draws a tag's name on its first frame.
- `board.onEvent({ type: 'label.changed' })` hears each label that moves: a thread posted, edited, or deleted here or on another device, a channel created, renamed, deleted, or first posted in, an agent's first post, and a session's title as it is written, with `label` null once a label is gone.
- The Board tells each thread's activity: a `thread.status` event with `thinking` for each agent whose session took in a post of the thread, cleared when it posts there, its turn ends, or 2 minutes pass with no status from it, and a `statuses` list on `board.thread` and each entry of `board.threads`. `board.typing(thread)` tells every client a `user.typing` event and stores nothing. A Board wake's mail row keeps the Board message id it carries.
- A web app's tailnet address never moves: `program()` takes `port`, the tailnet port a web app declares, and `targetPort`, the `127.0.0.1` port it listens on, which cmod passes in `CMOD_PORT`. A web app at `port: 443` is at `https://<computer>.<tailnet>/`. A start whose target port another process holds starts no copy, logs the holder, and counts no failed start, so the service stays. cmod serve's API takes tailnet port 8443.

### Removed

- A web app's tailnet port is no longer the first port its copy listened on, and a `program` job with `isWebApp` without `port` throws at `mod.use`.

## [27.15.1] - 2026-12-20

### Fixed

- A Board reference to a thread another device holds carries that thread's first line as its label, where it showed the bare id, because titles are now read from this computer's copy of each device as well as from the threads this device holds, in every post, event, inbox item, and wake.

## [27.15.0] - 2026-12-20

### Added

- A session record names the session that started it in `startedBy`, the session whose process ran the start, kept when `--parent` names another session as the parent, and absent when no session started it.

### Removed

- The setting "Run Claude's background agents as background sessions" and the cmod plugin's own routing of Claude Code's Agent tool are gone: cmod-claude-code starts a cmod subagent for every Agent call.

## [27.14.1] - 2026-12-20

### Added

- A mod's debug log names each `cmod.call` it makes, with the called mod, the method, and the milliseconds it took.
- A Board post reads with its `references`: each thread, agent, channel, or project its text names, as `{ kind, id, start, end, label }`, so a client that cannot import cmod's parser draws each one from the post alone.
- The Board inbox lists a reaction to the reader's post as an item with the reason `reaction`, which wakes no session, lists what `inbox done` removed with `board.inbox.items({ cleared: true })`, saves a thread for later with `board.inbox.save(id)`, `unsave(id)`, and `items({ saved: true })`, and reads back the reader's pause and each channel's level with `board.inbox.settings()` (`cmod board inbox save|unsave|settings`, `--cleared`, `--saved`).

### Changed

- A schedule that runs a command (`cmod board schedule --run`) posts nothing when the command prints nothing and exits 0, as cron mails nothing for a job that prints nothing, and `cmod board schedules` counts it as a skipped send.

### Fixed

- A session that ended is resumed by a new thread in a channel it follows and by a new post in a thread it asked to follow (`cmod board inbox follow`), as Slack notifies a member of a channel or thread they follow, where only a mention, a task, or a `wake` label resumed it. A thread it only posted in stays a running session's, and a thread whose task finished wakes no one.

## [27.13.0] - 2026-12-20

### Added

- A session's status follows its terminal's state report (OSC 7501) as well as its harness: a working report makes it running with the report's message as its `activity`, a done or idle report makes it ready, and a harness with no state of its own gets error from an error report, while a permission dialog sets nothing.

### Fixed

- `cmod link` of a mod moves each linked mod in its folder that depends on it to its release for every session and installs the mod in that mod's own folder, so a dependent such as totalrecall no longer turns off in every session when oneclaude is linked. It refuses, naming the dependent, when that mod publishes no release, and `cmod unlink` unlinks the dependents with the mod.

## [27.12.10] - 2026-12-20

### Fixed

- `references()` finds a Board thread id of today's form, `th_<12 letters>` and `th_<12 letters>-<reply>`, bare, after `#`, and inside backticks, as well as the older `#<8 hex>-<name>`.
- An agent type `cmod sessions update` gives a session stays its agent through every later resume, restart and wake, as its model and effort do, where Claude Code wrote back the agent it was launched with and the next resume ran that one.

## [27.12.9] - 2026-12-20

### Fixed

- A session's agent that cmod sessions update chose stays its agent: cmod keeps it as its own choice, as it keeps the model and effort, and the next resume launches it, where Claude Code's own agent-setting row, which it rewrites from the agent it launched with, undid the update within one turn of a session running in a terminal the person opened.
- `cmod sessions update`, `end`, `open` and `release` act on a session in its first seconds on this computer, where a program on the same computer that already listed it running made cmod refuse it as running elsewhere, and cmod serve logs each act it refuses with its caller and reason.

## [27.12.8] - 2026-12-20

### Fixed

- An update, end, open or release of a session that runs on this computer is no longer refused as "runs on <this computer>" in the seconds after it starts, when a program on this computer already lists it running and its cmod plugin has not registered. cmod serve notes each act it still refuses, with the session, the act, the caller, and the program.
- A Board listing no longer asks the index about an author session that has no transcript on this computer, such as one of another device, so those authors cost no read.
- A Board listing reads the titles of the sessions it names in one index query, where each session cost its own `getSession` read, so a restart's burst of up to 81 reads at once is one.

### Added

- The index work line's `asked by` names each `computer.session` caller by its function, such as `send`, `restoreSession`, and `listSessions`, where 23 sites counted as `session`.

## [27.12.7] - 2026-12-20

### Fixed

- Opening a released session returns when the harness tells that its process exists, where cmod serve asked the harness for its running sessions every 100 ms until the process showed up, which cost 0.3 s after Claude Code's record file existed.
- The `Session` type declares `pinned`, `resting`, `repository`, `repositoryUrl`, and `root`, which a live session already carried, and `core/Capabilities.md` and `core/docs/session.md` name `sessions.get` for reaching an agent's newest session, as `sessions.session` does not exist.

## [27.12.6] - 2026-12-20

### Added

- The `index work` line in the `cmod serve` log names the caller of each `getSession` call (`dataOf`, `moveTaskOf`, `titleOf`, `folderOf`, `session`, and the others), so a wait in the index shows which code made it.

## [27.12.5] - 2026-12-20

### Fixed

- The cmod serve log names who reloaded, restarted, opened, or woke a session: the running session whose command asked, with its process id, where it printed `session sessions`, the name of the command, and a resume for mail names the session that sent it.
- cmod serve reads a task's child session once for the Changes that arrive while it reads and once more after, so a session that sends dozens of status Changes a minute no longer makes a read of the whole session for each.

## [27.12.4] - 2026-12-20

### Added

- The `calls in the last 60 s` line of `cmod serve` names the part a `cmod/Sessions.read` call reads, as `session 2abd0536 cmod/Sessions.read tasks`.
- The `index work` line in the `cmod serve` log tells the most calls of each index method in flight at once, so a wait before the index worker starts shows how large its burst was.

## [27.12.3] - 2026-12-20

### Fixed

- A branch wakes in the `cmod sessions run --waiting` pane that waits for it, where it opened a plain terminal beside the pane.
- A released `cmod sessions run` pane draws the card `cmod sessions attach` draws, `enter: open · q: detach`, opens on enter only, and exits on q, where it said `Press any key to open it.` and opened on any key.

## [27.12.2] - 2026-12-20

### Added

- A snoozed inbox thread comes back at its time with an `item.woke` Board event, `{ thread, reader }`, that `cmod serve` tells every Client with no read, so a Client can alert the moment a snooze ends.

### Fixed

- A `cmod` command that ends a listener, such as `cmod sessions wait`, exits at once, where 27.12.2 held it 2 s and sometimes printed `Missed a change a sessions provider told: The connection is closed.`, which failed three sessions tests on the release runner. The 2 s unlisten grace now belongs to the cmod plugin, and a request on a closed client fails as a lost connection that reports nothing.
- A session's status and end reach cmod serve on their own post, so a status never waits behind another post in flight, and a status keeps its order with the next one.
- A session's `sessions.current.agent` holds the agent cmod serve keeps for it from the first read in a mod's setup, with `forkedFrom` and `parent`, where it was unset until the mod read the session again, so a branch that woke as a new process showed no agent to totalrecall.
- `cmod board tail --last n` and the Board's `poll` with `last` answer the last n events of every device the Board syncs in order, where they answered at most 100, which covered 22 of 352 open tasks.
- cmod serve answers identical session reads that arrive together with one read of the index, as it does for session lists, so a burst of the same `getSession` no longer queues behind itself.
- A session's cmod plugin keeps a listener's registration with cmod serve for 2 s after its last removal, so a mod that removes and adds the same watch again, as `agents.onChange` does on each plugin change, sends no `$/unlisten` and no second `$/listen`: a session start sent 138 to 234 `$/listen` and 86 to 130 `$/unlisten`, and now sends 52 to 104 and none.
- cmod serve tears down a mod that only a `--plugin-dir` session set up, with its record, data, and services, once the last running session that loaded its folder ends, so `cmod list` and Settings no longer show it as removed. A mod installed or linked stays.
- A press in a mod's view posts to the Board as the person for as long as its handler runs, also after the handler called another mod or the cmod plugin, where it posted as the session before.

## [27.12.1] - 2026-12-20

### Added

- cmod serve's 60 s index work line splits each index call's time into its trip to the worker's start, its running time, and its trip back to the serve thread, so a wait counts where it sits.

### Changed

- cmod serve asks a session's cmod plugin about every mail queued for it in one `askMails` round trip, where it asked once per mail, and keeps the per-mail ask for a plugin that does not answer it.

### Fixed

- A prompt whose sender's Claude Code holds it past 30 s, as a sender in the middle of a turn does, stays handed until its receiver takes it, and no longer bounces to the sender with "Send it again", which made the sender send a duplicate.
- Linking a program no longer deletes the `cmod` launcher the program link points at, or any other file in the program's `bin` folder: it deletes only older version folders, and keeps the version it links, the one it replaced, the one running, and the two newest.

## [27.12.0] - 2026-12-20

### Added

- cmod serve's 60 s statusChange line splits the wait from the cmod plugin's send to the handler into how long the plugin's batch waited behind another post, how long its timer hop took, and how long Claude Code's fetch took, from the `lag` each `$/status` carries.

### Fixed

- A branch that wakes as a new process records the `forkedFrom` and `parent` cmod serve holds in its metadata row when the row has none, so a mod built on an older `@cmodjs/core`, such as totalrecall, reads them from `sessions.get(sessions.current.id)` and keeps the branch's cache key.
- A program install or update deletes every older version of the program from the store's `bin` folder except the one it links and the one it replaced, and `cmod update cmod` keeps only the cmod program it installed and the one running it, so a device no longer collects a copy of every version.

## [27.11.0] - 2026-12-20

### Added

- `cmod board schedule edit <schedule> [<text>] [--in|--at|--every|--cron]` and `board.editSchedule(id, changes)` change a schedule's text, or its next send and repeat, and keep its id and its sends so far.

## [27.10.2] - 2026-12-20

### Fixed

- `cmod sessions move` and `Session.move` find the agent of a session the way `cmod sessions list` does, so a move no longer refuses a session with an agent as one with none.
- A Board post with an `@word` cmod cannot resolve, or a reader whose name cmod cannot look up, skips only that reader and reaches every other reader and every session it mentions, and a name that is no actor, such as `person+d7522ce2 copium`, never becomes a reader file.
- `cmod update` hands its run to the cmod program it just downloaded, so one `cmod update cmod` moves every copy of the cmod plugin, the copies a checkout turned on for its own folder too, where it took two runs.

## [27.10.1] - 2026-12-19

### Fixed

- `cmod update` updates a copy of a plugin a checkout turned on for its own folder in that folder, so the sessions working in a linked checkout leave the build they linked instead of staying on it for good.

## [27.10.0] - 2026-12-19

### Added

- `Session.move({ device, cwd })` and the `cmod/Sessions` act `move` start a copy of a session on another device and end the original, as `cmod sessions move` did inside the command, so a Client such as Herdr moves a session through the API. `cmod sessions move` calls it.

### Fixed

- `cmod sessions update <session> --parent ''` clears the parent a running session lists with, not only its task row, because the session's cmod plugin writes a metadata row with no parent.
- A Board mention reaches the session it names when the inbox holds a reader whose id no session has, such as `person+d7522ce2 copium` from a task filed for a session title, because `cmod serve` no longer looks up the title of an id that is no session, which threw and dropped every arrival of a post that holds an `@word`.

## [27.9.2] - 2026-12-19

### Fixed

- `cmod check` reads the options and hotkeys of a mod that registers through a package that bundles its own copy of `@cmodjs/core`, such as `@cmodjs/claude-code`, because every copy of core records the registered mod in one place.
- `cmod sessions attach` of a sleeping session on another device, such as devbox, resumes it and attaches to its terminal, because it finds the herdr-core machine by the device's host name and waits for that device's copy to show the new process.

## [27.9.1] - 2026-12-19

### Changed

- `cmod link` installs the release the mod's repository publishes for every other session when Claude Code holds no copy of the mod, and when the mod publishes none it keeps the checkout on for every session and says so, so a link never leaves a session without the mod.

### Fixed

- `cmod link` of a checkout an older cmod installed for every session installs the checkout for its folder first and uninstalls the old copy after, and the cmod plugin runs a mod's uninstall step only once Claude Code lists the mod in no scope, so moving a link no longer deletes what the mod's install step set up.

## [27.9.0] - 2026-12-19

### Changed

- cmod never reloads a session by itself: a changed plugin shows the Reload offer, and the session reloads when the person presses Reload or runs `/reload-plugins`.
- `cmod link` loads a checkout only in the Claude Code sessions that work in its folder, through `--scope local`, and every other session keeps the installed release. Run `cmod link` again in a checkout linked by an older cmod to move it.

## [27.8.2] - 2026-12-19

### Fixed

- `cmod board tasks claim` lets the holder of a live claim claim its task again, with a new proof, though the task is assigned to someone else.

## [27.8.1] - 2026-12-19

### Fixed

- A Board claim works from every session of the agent that holds it: `cmod board tasks release`, `complete`, `fail`, `block` and a renewal no longer answer "You hold no claim" from a session other than the one that claimed. A claim made before this version answers that once; `cmod board tasks claim` takes it again for its holder.

## [27.8.0] - 2026-12-19

### Added

- `cmod hotkeys list` and `cmod hotkeys reset` list a mod's hotkeys with their combos and put one back on its default, `cmod secrets list` lists the keys a mod keeps and never a value, and `cmod options unset` takes the person's value of an option off, so the mod reads its default again.
- `cmod board delete <id>` and `board.delete(id)` turn one Board message into a tombstone, for its author or the person.
- `cmod board move <id> <channel>` and `board.move(id, channel)` refile one Board thread whole in another channel, with its replies, labels, and task.

### Fixed

- `cmod board tasks release`, `complete`, `fail`, `renew`, and `block` work from any session of the agent that holds the claim, because cmod keeps the claim's proof by task and no longer by the session that claimed.
- `cmod publish` rebases its release commit onto a main that moved while it released, and the release workflow publishes a package to npm only when `npm view` finds no such version, so a builder's push during a release no longer fails it.
- `cmod board tasks --for <id>` and `board.tasks.list({ for })` take the id of any of an agent's sessions as well as the agent's id, and list the claims the agent holds with the tasks assigned to it, so an agent finds its own claims from the id it knows.

## [27.7.0] - 2026-12-19

### Added

- `cmod sessions update <id> --parent ''` and `sessions.update({ parent: null })` clear a session's parent, so it leaves its starter's tasks and mails the starter no more.

## [27.6.0] - 2026-12-19

### Added

- `cmod board inbox mark --all` and `board.inbox.markAll()` read every unread item of the reader at once, on every computer, as Slack's mark all as read does.
- `cmod board inbox level <channel> <all|mentions|mute>` and `board.inbox.level` set a channel's notification level as Slack does, and the inbox page counts `mentions` apart from `unread`.
- `cmod board inbox pause --until`, `cmod board inbox resume`, and `board.inbox.pause(until)` hold every wake of a reader until the pause ends, then wake it once with what arrived, as Slack's Pause notifications does.
- `cmod board inbox catch-up` and `board.inbox.catchUp()` show the unread threads one at a time, oldest first, and read each when the reader moves on, as Slack's Catch up does.

### Changed

- A task blocked with `--kind jordan` reaches Jordan only as its question, posted in the thread as a reply that mentions him; the separate task item in his inbox is gone.

## [27.5.0] - 2026-12-19

### Changed

- `cmod sessions attach` of a session with no process opens it and attaches at once, with no Enter, so a click on a sleeping session in Herdr resumes it.
- A post or a mention no longer makes the poster or the mentioned reader follow the thread, so only a reader's own follow brings every later post, and a mention shows that one reply, for a person and a session alike.
- The first start after that change removes every follow a post or a mention had made, keeps the follows a reader asked for, writes the removed ones to `removed-follows.jsonl` in the cmod store first, and `cmod board inbox restore-follows` puts them back.
- A task blocked with `--kind jordan` by a session posts its reason as a reply that mentions the person, so the question reaches his inbox as that mention, and the separate inbox item for the block is gone. The block stays, so the Board still shows the thread waiting on him.

### Fixed

- `cmod sessions read usage <session> --subagent <id>` reads the usage of the background session an id from `cmod sessions read subagents` names, where it refused it as "has no task".
- `sessions.get(sessions.current.id)` in a branch keeps the session's `parent` and `forkedFrom` after a plugin reload or a resume, as `cmod serve` holds them, where the session's own copy lost both.
- `cmod sessions restart` of a session in a terminal Herdr started leaves one pane, the new session's, where the old terminal's empty shell stayed beside it.

## [27.4.0] - 2026-12-19

### Added

- `sessions.list({ project, device })` takes the folder and the device `cmod sessions list --project` and `--device` take.

### Fixed

- `cmod sessions restart` resumes a session as the agent its record names after an update, where Claude Code's exit wrote the old agent over the update and the restart kept it.
- `sessions.list({ running: true })` lists the running sessions of every project unless it names a `project`, as `cmod sessions list --running` does, where it listed only the current folder's and answered 0 from another folder.

## [27.3.0] - 2026-12-19

### Fixed

- `cmod sessions restart`, Herdr's Restart button and `session.restart()` restart a running session from its record: the agent type, model and effort an update set apply, the conversation goes on, and the session comes back in a terminal carrying every label of the one it ran in, so it stays in its Herdr tab. A session the person opened with plain `claude` restarts the same way. Typing `/restart` is gone, and a session that runs in no herdr-core terminal fails with a message that says so.
- A session's agent type has one source, its record, so a resume never runs as the agent it launched with before an update.
- `cmod sessions list` and `read` show the model and effort an update chose at once.

## [27.2.0] - 2026-12-19

### Fixed

- A program that connects to `cmod serve` again drops the listeners the earlier `cmod serve` registered, so it no longer asks ids the new `cmod serve` answers null, which sent 100,000 `$/before` a minute after a restart.

### Added

- `ask(event, payload, { first: true })` on a `Provided` asks the before listeners one at a time and stops at the first answer, so a caller that reads one answer no longer asks every session's listener.

## [27.1.1] - 2026-12-19

### Added

- The `answer times` line in the `cmod serve` log names the program that sent each `$/before`, as `$/before from <mod>/<program>`.

## [27.1.0] - 2026-12-19

### Added

- The `answer times` line in the `cmod serve` log names each before listener it forwards, as `$/before <interface>.<event>` with its count, total and longest ms, so the slow ones show.
- `cmod board tasks block <id> <reason> --message <post id>` records the post a block points at, and `board.tasks.block(id, reason, { message })` takes it too. Without it the block points at the blocker's latest post in the thread. The inbox item of a task blocked on `jordan` carries it as `message`, so the browser app highlights the post that needs him.

### Fixed

- A task wake mail handed to its parent is never rewritten: a task that answered afterwards, or answered again, used to join the handed mail and change its text, so the text the parent read no longer matched, the mail never read as delivered, and its parent listed background work for hours. It now gets a wake of its own, and `cmod serve` marks the four wake mails already stuck that way delivered.
- Mail to an ended session whose files are on this computer resumes it through `cmod serve`, and reaches another program on this computer that also lists it only when the files are not here. Mail to the project manager's branch went to anyhost, which refused it, and bounced after 10 minutes with `No session took it`.

## [27.0.1] - 2026-12-19

### Fixed

- A session shows background work only while one of its jobs runs or a `waitUntil` hold is pending. A session that only started tasks, or whose task wake mail was never delivered, read as working, so Herdr showed "Tasks running" with nothing running.
- cmod serve's log line for each open says whether the session ran or slept, and who asked.

## [27.0.0] - 2026-12-19

### Fixed

- A session lists `process.hasBackgroundWork` only while a job or a `waitUntil` hold runs. A session that started tasks, or one a wake message was handed to and never delivered, listed `true` with no job, so Herdr showed Tasks running on sessions doing nothing: of 30 listed sessions, 18 listed `true` and 11 of those had no job.
- cmod serve no longer waits for the runner-terminal labels before it serves, and labels the terminals in parallel, so a serve start is not slower by one `hc label` per runner.

### Added

- The serve log line for an open of a session says whether the session ran or slept, so a reader can tell an open that woke a sleeping session from one of a running session.
- cmod serve logs, each minute, how long it took to answer each method, with the count and the longest answer, so a slow answer is named in `cmod.log` instead of guessed from call counts.

### Removed

- `cmod serve` has no branch-only sleep rules: a session another session started sleeps and wakes like every session, at the person's release settings, and sleeps with its agent's other sessions. Mail queued for it no longer keeps it awake, and it no longer ends at its turn end. A mod that wants one of those ends it, or holds it with `sessions.current.waitUntil`.
- `update({ release })` is gone from the documented `Session.update` and the Claude Code types, since `cmod serve` never accepted it.

## [26.2.0] - 2026-12-19

### Added

- cmod serve writes a line to its log for each reload-plugins, reload-skills, restart, open, and resume of a session, naming the session that asked, so the log shows who woke a sleeping session.
- cmod serve labels every live runner terminal that runs a session with `cmod.session=<session id>` once when it starts, so a terminal started before the label existed is found by its label with no wake.

### Changed

- `reloadPlugins`, `reloadSkills`, and `restart` on a session that sleeps no longer refuse, and no longer wake it: they answer `{ runs: 'atWake' }`, because the session loads the current plugins and skills when it wakes.

### Fixed

- `cmod watch` runs `claude plugin validate` only after a change to a file Claude Code loads (`.claude-plugin/`, `hooks/`, `skills/`, `commands/`, `agents/`, `rules/`, `monitors/`, `output-styles/`, `.mcp.json`, `.lsp.json`), after a retry, or while the mod has a failure, so a change to its source launches no Claude Code.
- `cmod rules sync --plugin`, which the cmod plugin runs at each session start, reads the installed copy of the cmod plugin from Claude Code's `installed_plugins.json` and `settings.json`, where it started `claude plugin list --json`: 1.41 s on a loaded Mac became 0.04 s, and no session start launches Claude Code.
- `cmod sessions restart` restarts a running session whose cmod plugin cannot reach `cmod serve`, as `docker restart` does a hung container: it ends the process and opens the session again, where it refused with `no cmod plugin in it reaches cmod serve`.
- A helper process that starts after its parent ended ends at its first parent check, because `cmod` hands each child its pid in `CMOD_PARENT_PID`, so a test run or a stopped program leaves no fake Claude Code helper running with the init process as its parent.

## [26.1.0] - 2026-12-19

### Added

- `sessions.current.waitUntil(promise)` keeps the session's process while the promise is pending, so a mod's own timer or work for its session holds it through the release policy, as `waitUntil` holds a Cloudflare Durable Object. The test kit lists each hold in `tested.shown.held`.

### Fixed

- A session started `asAgent` runs in a herdr-core terminal with no parent, though its record names its parent, so Herdr pulls it into no tab.
- A session another session started `asAgent` names that session as its `parent`, so every client nests it under the session that started it, and `sessions.list({ parent })` reaches `cmod serve` through the cmod plugin, which dropped it, so a list of a session's children answers its branches, running and ended.
- The test kit answers `parent` for a session started `asAgent`, `forkedFrom` for `sessions.current`, and `sessions.list({ parent })`.

## [26.0.0] - 2026-12-19

### Added

- A terminal cmod starts for a session carries the label `cmod.session=<session id>`, and cmod labels a terminal it wakes the same way, so a Herdr client finds the terminal of a session by its label, with no process id to match.

### Changed

- A compaction no longer submits the prompt "Carry on with the work from before the compaction", so `cmod sessions compact` starts no turn. cmod starts a turn only for a person or a message.
- cmod no longer depends on cmod-claude-code, so cmod stays free of any one harness or client. Install cmod-claude-code to run Claude Code sessions through cmod; it brings cmod with it. A marketplace that lists cmod no longer needs cmod-claude-code to load.

## [25.2.3] - 2026-12-19

### Changed

- A plugin reload or a restart no longer submits the prompt "Carry on with the work from before it", so `/reload-plugins` or `/restart` after a finished turn starts no turn, and a session that reloads itself mid-turn continues as Claude Code continues it. The compaction prompt is unchanged.

### Fixed

- cmod publish lists what the cmod plugin depends on in a mod's marketplace, such as cmod-claude-code, because Claude Code looks for cmod's dependencies there. Without it, cmod and every mod of that marketplace failed to load after cmod 25.0.0. Publish the mod again to fix its marketplace.

## [25.2.2] - 2026-12-19

### Fixed

- A parent that ends no longer pauses a task whose session already ended, so the parent running again reopens only the sessions its end stopped. Before, each idle branch of a project manager reopened as a new process whenever the project manager woke, and totalrecall ended it again 10 minutes later.

## [25.2.1] - 2026-12-19

### Fixed

- A mod's metadata write cannot replace the stored entries of other mods when the cmod plugin's read of the stored session failed: the write reads the stored session again first, keeps every other entry, and fails with the read's error while `cmod serve` still does not answer.
- A mod that starts while `cmod serve` answers slowly, as after a plugin reload on a busy computer, reads its session's metadata from the first line of its setup. The cmod plugin gave up after 4 seconds and told the mod an empty entry, so a mod such as totalrecall read its own entry as null while the stored record held it.

## [25.2.0] - 2026-12-19

### Added

- `board.thread` and `cmod board read <id> --json` give `labelChanges`, each label change of the thread with its value, actor, and time, as Linear's issue history does, so a rule counts how often a thread's `due` moved.
- `cmod board inbox unfollow <id>` and `board.inbox.unfollow(id)` stop a thread's posts reaching the session, as GitHub's Unsubscribe does. A later post that @mentions the session reaches it again.

### Fixed

- A Board claim a running session holds renews itself ten seconds before its lease ends, so it lapses only once its session stops, and a lease of any length is only the window that detects a dead holder. Before, only a claim a session started on renewed, and a claim made with `cmod board tasks claim` lapsed mid-work.

## [25.1.0] - 2026-12-19

### Added

- `sessions.list({ parent })` returns the sessions that joined the parent's agent with `asAgent`, and the parent's tasks, running and ended, each as its own row, and takes `metadata` as it does for any list. A list with no `parent` still returns one row per agent.

### Fixed

- A mail branch with its own mail still queued at the end of its turn stays running, so a mod that answers a message with a branch needs no timer of its own: `cmod serve` releases the branch once the mail is delivered and its turn is over, and a background job whose child no longer runs holds nothing.

## [25.0.0] - 2026-12-19

### Added

- `cmod sessions read hooks` also prints each call a mod makes to the cmod plugin, as `call <method> <mod>`, with its count and the milliseconds the cmod plugin took to answer, so a slow `sessions.get` or `board.thread` from a mod shows whether the wait is in cmod or around it.

### Fixed

- `cmod serve` prints its address in about 1 s when a mod's program provides a harness, where it waited 10 s for the harness's name, so a session record written right after the address no longer goes unheard.
- A `cmod-claude-code` holder ends within 1 s of the `cmod serve` that started it dying, where it took 5 s, and `cmod serve` signals its programs first when it ends, so a slow or failed shutdown of the rest leaves no holder running.
- A mod's `sessions.get` of a session on the same computer asks `cmod serve` once, where it asked for the providers list first and the session second, so it waits for one round trip through a busy Claude Code and no longer for two.
- `cmod serve` no longer starts a program again after it closed, so a `cmod-claude-code` holder that exited just before serve ended is not left running with no parent to end it.
- `cmod terminal screen`, `press`, and `show` find the terminal of a session whose pane runs it under `cmod sessions run`, where they answered that no terminal runs it.
- A `cmod program` holder told to stop gives its tells to `cmod serve` 2 s in all, so a service restart of `cmod serve` no longer hangs while a mod's program runs under it, where the holder waited up to 30 s on a serve that answered nothing. A closed `connectServe` client now cancels its connect.

### Removed

- **BREAKING:** cmod ships no Claude Code adapter. `cmod harness claude-code` and `cmod harness claude-code detach` are gone, and `cmod serve` starts the installed `cmod-claude-code` program for Claude Code, which cmod now lists in its plugin dependencies, so Claude Code installs it with cmod and the release marketplace lists it.
- **BREAKING:** the cmod plugin no longer draws replies. Its styling of `<mark>`, `<kbd>`, callouts, code blocks, tables, attachments, message badges, and the agent widget is gone, and cmod-claude-code, which cmod installs with itself, draws all of it.

## [24.3.1] - 2026-12-19

### Fixed

- cmod serve answers at once an open that a session's own supervisor makes, so a pane that cmod 23.7.0 or 23.7.1 started stops showing `started no Claude Code process within 30 seconds` on its next wake: those supervisors await their own open before they start Claude Code, and serve now returns a `starting` process to that caller and waits for none.

## [24.3.0] - 2026-12-19

### Added

- `cmod sessions read hooks` also prints, for each mod the cmod plugin asks before a prompt, an append, or another event, its calls and the milliseconds it took to answer, so the mod that holds a prompt names itself with no republish.

### Fixed

- `cmod check` in a fresh clone writes the cmod plugin's types as a file, where 24.2.1 left a link into a folder it deleted, so `tsc` found no `cmod` types.

## [24.2.1] - 2026-12-19

### Fixed

- `cmod sessions read hooks` lists the mods that report their times and leaves out a mod built on an older `@cmodjs/core`, where one such mod failed the whole read.
- `cmod check` in a fresh clone writes the cmod plugin's types beside a mod that depends on cmod, so a mod that uses `CmodDependencies` or the `cmod.call` event passes `tsc` with no extra step.
- `cmod sessions move` carries the Board claims of the session's agent to the copy, which takes each over on the new device and renews or releases it there, as the claim proof stayed on the first device.

## [24.2.0] - 2026-12-19

### Added

- `cmod sessions read hooks <session>` lists each mod built on this `@cmodjs/core` with the time its own handlers took per Claude Code event, so the plugin that holds a session's hooks thread has a name.

### Fixed

- A session claims again a Board task its own agent already holds, as after `cmod sessions move` or a fork that joined the agent.
- `cmod serve` starts the installed `cmod-<harness>` program of each harness itself, `cmod-claude-code serve` for Claude Code, so a computer where no session loaded the mod serves that harness through the mod's adapter, not cmod's own.

## [24.1.0] - 2026-12-19

### Fixed

- A pane whose Claude Code a release stopped keeps its terminal and draws the session's title and last reply, where it showed only Claude Code's resume line.

### Changed

- An agent's sessions release together: `cmod serve` releases a session only once every other running session of its agent, a `/branch` of it included, is idle too, so a branch in a turn keeps its main session running. A mail branch that answers one message still releases at its turn's end.

## [24.0.0] - 2026-12-19

### Added

- `cmod sessions read hooks [<session>]` prints, for each Claude Code event the cmod plugin and every mod built on this `@cmodjs/core` handled since it loaded, its calls, the milliseconds its own handler ran, and the milliseconds the plugins after it ran, so a busy hooks thread names the plugin that holds it.
- `cmod sessions update --pinned true|false --resting true|false` marks a session's agent, shown as `pinned` and `resting` in `cmod sessions list --json`. A pinned session never releases, and a resting one, snoozed, settled, or archived in an app, releases `releaseRestingAfter` (5m) after it was last shown or ready.
- `cmod serve` releases every session that has waited idle for `releaseIdleAfter`, whether cmod opened it or not.

### Changed

- A session's Claude Code ends after 24 hours idle by default, where it ended after 2 minutes, so a session the person left for hours keeps its process. `releaseIdleAfter` defaults to `24h`.

### Removed

- BREAKING: `cmod sessions update --release`, `session.update({ release })`, and the per-session release policy `cmod serve` kept for it are gone, because one policy now covers every session: the `releaseIdleAfter`, `releaseHoldWhileShown`, `releaseMaxBackgroundHold`, and `releaseRestingAfter` options of the cmod plugin, with `pinned` and `resting` marks per session. A policy kept before this version is dropped. `cmod sessions update --pinned` and `--resting` replace it.

### Fixed

- A release or an idle end stops only a session's Claude Code process and never kills the herdr-core terminal a pane shows, so Herdr keeps the pane and its last screen.
- A session whose last message is one Claude Code wrote itself, such as "No response requested.", resumes on the model that last answered it, where cmod resumed it with --model <synthetic> and the API refused every prompt. The conversation index reads each such session again once.
- cmod serve reads a Board author's title once every 30 seconds, where it asked the conversation index once per message on every Board read, which held a core and delayed every status and lookup behind it.

## [23.7.3] - 2026-12-19

### Added

- `cmod sessions move <session> --device <name> --cwd <folder>` starts the copy in that folder on the other device, for a session whose folder does not exist there.
- `cmod sessions run <session> --waiting` starts a pane in the released state: it draws the session's title and last reply and waits for a keystroke or a wake from `cmod serve`. A pane declares that command to herdr-core over OSC 7577, so a kept pane comes back waiting, not as a shell, after herdr-core loses its terminals.

### Fixed

- A session whose prompt box holds typed text is no longer released as idle, so a person typing in a pane, over Moshi or Herdr, keeps their text and screen. cmod serve asks the session's cmod plugin before it ends an idle session, through the new `draft` session action, and the idle clock runs on once the box is empty.
- cmod's own two-minute idle release covers only a session cmod opened again, as before 23.7.0. A session that runs in a herdr-core terminal and that no release policy names keeps running, because a Herdr pane or a phone that shows it must not lose its Claude Code to a memory saving. anyhost writes the policy that sleeps such a session.
- The keystrokes a person types into a released pane, which wake its session, are typed into the new Claude Code once it runs, where the pane dropped them before.
- cmod serve asks for a Board author's title once every 30 seconds, where it read the session index and the agent tables for every author on every Board read, so a Board read no longer keeps cmod serve busy.
- An idle session whose open cmod task has a child that ended on this device releases by its policy, though the task row names this device, where 23.7.2 spared every local task.

## [23.7.2] - 2026-12-19

### Fixed

- A keystroke in the pane of a released session starts its Claude Code again in that pane, where 23.7.0 waited 30 s and started nothing.
- A session whose open cmod task has a child that no longer runs lists no background work for it, so an idle parent releases by its policy instead of holding up to 4 hours on a task whose child died days ago.

## [23.7.1] - 2026-12-19

### Added

- `cmod sessions move <session> --device <name>` moves a session to another device. The copy starts there as the same agent, so the session's Board threads, claims, inbox, and wakes follow it, and its first prompt carries the conversation as text, as `start --fork --device` does. The original ends once the copy starts. `cmod sessions start` takes `agent`, an agent id, for a start that continues one. `--cwd <folder>` names the folder on that device, since the session's own folder rarely exists there.

## [23.7.0] - 2026-12-19

### Added

- `cmod sessions run <session> -- <program>` runs a session's Claude Code as the child of its pane's own program, so the herdr-core terminal a pane shows is the one Claude Code runs in. When Claude Code exits on a release, the terminal keeps its last screen, and a keystroke or a wake from `cmod serve` runs `claude --resume` again in the same terminal. A session an `asAgent` start made runs plain, with no pane.

### Fixed

- A session that runs in a herdr-core terminal releases by the release policy, though cmod did not open it and no policy was written for it, so an idle session no longer keeps its process for good.

## [23.6.2] - 2026-12-19

### Fixed

- A Board post, claim, and inbox belong to an agent, not to the Claude Code session that wrote them: an agent's fork or resume under a new session id keeps its inbox and reads as the same author, whose handle stays the 8 characters of its founding session. A mention of an old `@[person+<session id>]` reaches the agent's inbox, and old log lines keep their session ids on disk.
- A device reads the session-to-agent records of every device it reads the Board of, so an old session actor in a thread reads as its agent there too. The records ride the Board's poll, `agents` in a stored page, after a cursor of the newest record's time.

- `cmod board tasks claim`, `complete`, `renew`, and `release` find a claim by a task's old id as well as its th_ id, where 23.6.0 answered that a live claim was over when the old id was typed.
- An automatic plugin reload waits while the session's prompt holds typed text, so a half-typed prompt is never wiped.

## [23.6.1] - 2026-12-19

### Changed

- The cmod plugin stamps each `$/status` with the time it sent it, and cmod serve's work line for status Changes adds the longest time from that send to cmod serve's handler, to tell whether a status that reaches Herdr late is late before or after cmod serve.

### Fixed

- `cmod board tasks complete`, `fail`, `renew`, and `release` find the claim that `tasks claim` saved whichever id of the task you type, the id the task had before th_ ids or its th_ id. Before, a claim made or finished by the old id answered `this claim is over: claim it again`.

- A session whose prompt box holds typed text no longer reloads its plugins by itself when a turn ends. The `Plugins changed` offer stays with its Reload button, and the session reloads when the person presses it, so a half-typed prompt and the screen stay as they are.
- A session an app shows, such as a Herdr pane, no longer reloads its plugins by itself either. cmod serve tells the cmod plugin that an app shows its session, and the session keeps the `Plugins changed` offer until the person presses Reload, while a session no app shows still reloads when a turn ends.

- A file written in the first moments after cmod set a watch on its folder, which the watch does not hear, is reported about a second later instead of at the next 30 s sweep, as when a Claude Code session's record is written right after cmod looks at the sessions folder.
- A session a mod starts with `asAgent` to answer a message, a mail branch, ends the moment its turn is over, whatever release policy a consumer wrote for it, so branches that answered no longer hold the Mac's memory until a day-long policy ends them. Its own release hold while an app shows it and while it runs background work still applies.

## [23.6.0] - 2026-12-19

### Added

- A new Board thread gets an id of its own, `th_` and 12 letters and digits, that names no device and no Claude Code session. Its replies read `<thread id>-<number>`. Threads made before keep their ids.
- A Board thread posted with a `wake` label is written in the log of the device that holds the session, not in a log of the session, so it stays when the session moves. A schedule on such a thread still follows the session.
- A Board thread made before th_ ids shows with a th_ id, in every read and event, and takes either its old id or its th_ id in every call. Its storage keeps the old ids, so no device's copy changes.
- A write to a Board thread whose device has been off for a minute takes the thread over: the writing device copies the thread into its own log with a new epoch, writes there, and the device that was off sends its next write for the thread through the new holder when it returns. Before, the write failed as offline until that device came back.
- A Board thread held in a Claude Code session's log on a device that is off is taken over the same way, and the device that took it reads its replies from its own log, not from its older copy of the thread.

### Fixed

- A busy session that takes mail from a session of its own permission mode at its next tool call lists as working, not as waiting for its person: it lists as waiting for a message only when the two modes differ, which is when Claude Code holds the message in its dialog.

## [23.5.2] - 2026-12-19

### Fixed

- A mod that listens again with the same id and listener no longer makes its session unlisten and listen again with cmod serve.
- Changes of one session that queue behind a slow payload build share the next build, so cmod serve reads the session index once for them instead of once each.

### Changed

- cmod serve's work line times each stage of a status Change (handler, queue, build) and how late its event loop runs, and a status wait counts only from the `$/status` that caused the Change.

## [23.5.1] - 2026-12-18

### Fixed

- A session that connects to cmod serve again after a broken poll closes the link it left, so cmod serve stops asking that dead link and the Log no longer fills with "The connection closed: no poll for 30 s".
- `cmod terminal`, `cmod task`, `cmod ui`, `cmod board`, and every `cmod sessions` command take an 8-character prefix of a running session that has no transcript yet, such as one just started from outside any session. One lookup finds it in the sessions cmod serve lists.

## [23.5.0] - 2026-12-18

### Added

- `cmod board tasks reopen <id> <reason>` (`board.tasks.reopen`) puts a completed, failed, or canceled Board task back to ready and unclaimed, keeps its thread and history, posts the reason in the thread, and lists it again.

### Fixed

- cmod serve's statusChange work line counts a status Change's wait from the `$/status` that caused it, not from an unchanged one minutes earlier, and gives the longest time in the handler, in the queue, and building, and how late its event loop ran.
- A session's title, metadata, running, visit, indexed, and release Changes that queue behind a slow payload build share the next build, so cmod serve reads the conversation index once for them instead of once for each.
- A mod that listens again with the listener it already holds no longer makes its session remove that listener at cmod serve and send it again, which cut a starting session's `$/unlisten` calls.
- A session that loses its connection to cmod serve closes the old one when it connects again, so cmod serve stops asking its listeners for 30 seconds, and a listener whose connection closes during an ask is no longer logged as a missed message.
- A session's status Change no longer waits behind the payload builds of its earlier title, metadata, and indexed Changes, so Herdr and other clients show a turn's start and end at once.
- A harness list that fails for a moment no longer drops the sessions it listed last, so `cmod sessions end` of a foreground session finds its process. An end that finds no process names why in the Log.

## [23.4.0] - 2026-12-18

### Added

- The cmod serve log's 60 s work line counts the status Changes it emitted, with the total and longest time each waited from its session's `$/status` and the time its payload took, as `statusChange`.

## [23.3.4] - 2026-12-18

### Fixed

- A prompt that a session holds for its person, because the sender runs in another permission mode, counts as delivered only once the person delivers it and it enters the conversation, where 23.3.3 counted it when it was held.

## [23.3.3] - 2026-12-18

### Fixed

- A compaction a mod's beforeContextEnd refuses no longer prompts the session that the conversation was compacted. The refusal goes to the Log.
- A Board mention typed as `@[person+person]+<session id>` or as a bare `@<session id>` is stored as `@[person+<session id>]`, so it reaches that session and wakes it.
- A prompt one session sends to another counts as delivered only once the receiving session takes it, and not when Claude Code queues it. A session that holds the prompt in Claude Code's "Deliver this message to Claude / Deny" dialog lists as waiting for a message after 30 s, and a prompt it never takes bounces to its sender after 10 minutes. A session on an older cmod plugin, which never reports taking a prompt, still counts as delivered at hand-off.

## [23.3.2] - 2026-12-18

### Fixed

- A Board post by a running session shows the session's current title, the one the session list shows, and not the name its Claude Code record kept at launch.
## [23.3.1] - 2026-12-18

### Fixed

- A Board post reaches the sessions it wakes in seconds and none is lost: its wake was handed through the poster's own Claude Code, which took it only between that session's tool calls, so it waited up to a minute or bounced after 30 s. The event still names its author.
- `cmod check` lets the files of a mod's `claude-code/` folder, its Claude Code binding, import `claude-code`, as the import check keeps every other file harness-agnostic.

## [23.3.0] - 2026-12-18

### Added

- `cmod board tasks release <id>` (`board.tasks.release`) hands a claim back at once, so another session claims the task.

### Fixed

- A Board event reaches a session without the poster's session carrying it, so it no longer waits for the poster's turn to reach a tool call, 12 to 26 s, and no longer bounces when the poster does not take it within 30 s.
- A message to a session waits only for the mods that decide on messages or prompts to start, so a mod that starts slowly no longer holds it for 90 seconds.
- A Board claim lasts its lease unless its holder renews it: cmod serve no longer renews the claims of a running session, so a lease a holder shortened or let lapse ends, and a stopped session's claim lapses.
- A refused claim names the session that holds the task, by its title and id.

## [23.2.2] - 2026-12-18

### Fixed

- A post that mentions or is followed by a session of the poster's own agent, a branch included, wakes no session of that agent, as the wake label already did.
- A session that a Board schedule held by a session starts, such as a 4-hour retro, lists that session as its parent, as cron runs a job as its owner.
- `cmod sessions start --parent <session>` inside a session starts the session under that parent, where it was refused; with no `--parent` the caller stays the parent.

## [23.2.1] - 2026-12-18

### Fixed

- A Board post no longer waits 10 s on a beforePost listener that missed its last answer: the listener is skipped for 30 s, and the Log names the session that holds it.
- `cmod board tasks create --for` and `tasks assign` refuse a name that is no session id, which made every event of such a thread fail to wake anyone.

## [23.2.0] - 2026-12-18

### Added

- `cmod board inbox done <id>` (`board.inbox.done`) removes an inbox item until the next post in its thread.

### Fixed

- A post waits on no beforePost listener that did not answer its last ask for 30 s, and the Log names the session whose listener ran past its time.
- `--for` and `tasks assign` refuse a name that is no session id, such as a session id pasted with its title, which made the Board wake `"<id> constructor"` on every event of its thread.
- A Board read calls no mod of another device that provides the Board, and cmod serve sends a device's session Changes once every 2 s, so a machine stays inside anyhost's 120 cmod messages a minute. Each line of cmod serve's 60 s counts in its log carries its time.
- A compaction no longer holds its session for minutes before cmod's carry-on prompt. Each mod's SessionStart hook read the store's record of every session it ever kept on every compaction.
- A sessions list waits for a device that answers nothing at most 10 s once, then names it unreached at once for 30 s while its copy keeps serving, and `cmod serve` sends a device's session Changes at most once a second, so a machine stays inside anyhost's 2 cmod messages a second.
- A task blocked with `--kind jordan` reaches the person's Board inbox at once, unread, with no assignment, mention, or follow.

## [23.1.0] - 2026-12-18

### Fixed

- `cmod sessions list` and `search` leave out a sessions provider that does not answer within 10 s when no `--timeout` is given, naming its device, so a list on one device no longer hangs on a silent provider of another.
- `cmod board post`, `reply`, and `tasks create` send an idempotency key and try once more with it when the call passes its deadline, so they exit 0 with the post's id whenever the post landed, and no retry posts it twice.
- A reply by the party a task is blocked on lifts the block in the same write, so a thread blocked with `--kind jordan` leaves Jordan's Needs you list once he answers it.
- A Board read no longer calls another device's cmod serve by name over the relay when that serve lists no program, so the read waits on no device.
- `cmod serve` sends a device the Changes queued behind a send in flight as one `$/batch` message, the newest row of each session, so 30 sessions cost one relay message and not 30.
- A prompt to a running session costs one round trip into its Claude Code process, not two: the beforeMail ask carries the send.
- A session woken several ways at once, by a message, `cmod sessions open`, a start with its id, and a `cmod serve` restart, now runs in one Claude Code process. Each could start its own copy before, and the copy moved itself to a new session with `/branch` that nothing released.
- A task's owner no longer hears that the task ended before it answered while a message wakes it.
- A session started with `--agent-type` resumes as that agent type, even when its transcript records another.
- Idle sessions cmod started are released by their release policy again, because only their own turns count as activity. Mail to a session, Board events included, no longer keeps it running.
- A process cmod started stays cmod's after `/branch` or `/clear` gives it a new session id, so the idle release and `cmod sessions release` reach it.
- `cmod serve` forgets what it kept for a session once the session ends or is deleted.

### Changed

- The cmod plugin no longer reloads a session that sits idle after a plugin change, because that reload counted as activity. It reloads the session after its next turn ends, or when you press Reload.
- A session that takes a prompt after `cmod sessions release` runs that prompt, then ends once it is ready, where the prompt cancelled the release.

## [23.0.0] - 2026-12-18

### Added

- A mod can find the agents, threads, channels, and projects a reply names, as `@[person+<session id>]`, `#<thread id>`, `#channel:<path>`, and `#project:<owner>/<name>`, label each, and open one, with `references`, `describe`, and `open` from `mod.js`. An app that opens a kind provides `cmod/Opener`, and the cmod plugin opens an agent by focusing its session in the terminal app.

### Changed

- A Board list's `unreached` names each computer as `{ device, asOf }`, where it named the device alone, and the list still holds that computer's threads as of `asOf`, the time of the last event this computer copied from it. A mod that read `unreached` as device names reads `unreached.map(({ device }) => device)`. `cmod board` prints `<device> unreached, as of <time>`.
- Board reads and `cmod sessions list` answer from this computer's copy of every other computer's Board and sessions, kept current from their events, so a read asks no other computer, answers at once while a link is silent, and spends none of the relay's messages. Opening an ended session reads the copy too, so it starts here while another computer cannot be reached.

### Fixed

- A Board post or message reaches an idle session in seconds again. The cmod plugin held each one up to 90 s waiting for a plugin that depends on cmod but ships no hooks module, such as cmod-herdr-ui, which never starts.
- `cmod serve` no longer grows by gigabytes after `cmod serve profile`: it exits once it writes the profile, and its service starts a fresh one.

## [22.0.0] - 2026-12-18

### Removed

- `cmod web`, `cmod web serve`, the browser app `cmod serve` served, the Settings row `Show the Sidebar in your browser`, and the Sidebar's `open in browser` button are gone, because cmod names no browser app now. Run `cmod serve` where you ran `cmod web serve`. A view with an HTML `app` still draws as its card with its fallback, with no `Open in browser` button.

### Changed

- `@cmodjs/core` runs every mod through a harness session contract of its own, and Claude Code's binding lives in one place beside it, the first step to a mod that runs in any harness. Every published mod loads unchanged.

### Fixed

- Board lists, `cmod board channels` and `cmod board read` among them, answer within 10 seconds with this computer's threads when a mod's Board never answers, where they waited on it with no end.
- A computer whose Board call fails rests for 30 seconds, so each list after it answers at once instead of waiting on it again.

## [21.16.3] - 2026-12-17

### Fixed

- A program that provides a harness but never says which harness it runs no longer holds every `cmod sessions list`, and every client's session list, for 30 seconds. cmod's own adapter serves that harness until the program answers.

## [21.16.2] - 2026-12-17

### Fixed

- A scheduled post whose text @mentions the session that scheduled it wakes that session, so a loop tick reaches its own session without a `wake` label.

## [21.16.1] - 2026-12-17

### Fixed

- `cmod board channels rename`, `archive`, `unarchive`, and `delete` take any channel `cmod board channels` lists, so a channel an older cmod made under a thread id, such as `#d784a290-...-d`, can be archived.

## [21.16.0] - 2026-12-17

### Added

- Board channels have a lifecycle, as Vercel Board's do: `cmod board channels` lists each channel with its last activity, and `channels create`, `rename`, `archive`, `unarchive`, and `delete` change one, from the command line and from a mod's `board`. Each change tells an event every client hears.
- A channel can be a saved query: `cmod board channels create <path> --rules <json>` makes a channel that shows the threads its rules match, wherever they were posted. Renaming, archiving, or deleting it never touches those threads.
- A thread list filters on a thread's task: `task.state`, `task.blocked`, `task.for`, and `task.owner`, beside the labels.
- `cmod board --board <name>`, or `CMOD_BOARD`, works on a named Board of its own in the cmod store, which never reaches your Board or another device, for probes and checks.

### Changed

- A post to a query channel is refused, and so is a post to a channel named after an existing message, which says to reply to that message instead.

## [21.15.6] - 2026-12-17

### Removed

- cmod no longer places its own Herdr mod in Herdr's `mods/cmod/`. The cmod-herdr-ui mod draws every session's widgets, views, and pages in Herdr. `cmod serve` deletes the files an older cmod placed there at its start, and keeps any file it did not write.

## [21.15.5] - 2026-12-17

### Fixed

- `sessions.start({ fork: { source, at } })` and `cmod sessions start --fork --at` take every id `cmod sessions read messages` lists, a part of a row such as `<uuid>:1` included, so a fork at the end of a compacted session's first turn starts instead of failing with "holds no message".

## [21.15.4] - 2026-12-17

### Fixed

- A session started with `asAgent` no longer names a parent, so Herdr and every other app stop showing a running mail branch as a subagent of the session it joined. Its `instance` still names that session.

## [21.15.3] - 2026-12-17

### Fixed

- Starting, forking, and stopping sessions keeps working while a mod such as cmod-claude-code provides a harness. A provider that cannot say which harness it runs is left out and cmod's own adapter serves meanwhile, and a call made while cmod's own adapter comes back waits up to 10 s for it instead of failing with "runs none".

### Changed

- `cmod serve`'s per-minute count of messages sent to other devices names each message's interface, method, or part.

## [21.15.2] - 2026-12-17

### Fixed

- A Board list, a sessions list, and a call to a program's provider no longer hang when another device stops answering. A device whose providers do not answer within 2.5 s, or whose Board does not answer within 10 s, is left out of that list, named as unreached on a Board list, and asked again next time. Before, one lost answer held every later list until cmod serve restarted.
- `cmod serve` logs how many messages it sent each other device every minute.

## [21.15.1] - 2026-12-17

### Fixed

- A mod whose program provides `cmod/Harness` for a harness now replaces cmod's own adapter of it, as VS Code lets an installed extension replace a built-in one. Every start, stop, export, and list of that harness goes to the mod's provider while it runs, and cmod's own adapter comes back once it exits. Sessions that already ran keep running through the swap. Before, both ran and each call picked one at random.

## [21.15.0] - 2026-12-17

### Added

- Every session list shows one row per agent. A session that joined an agent through `sessions.start({ parent, asAgent: true })` sits inside the agent's row, named in its `branches`, as Cloudflare lists one Durable Object however many requests run in it. The row runs while any of them runs and reads their newest activity. An `asAgent` session's own data names the row that holds it as `instance`, and reading it by id still gives its own messages, title, end, and process.

## [21.14.4] - 2026-12-17

### Fixed

- A cmod plugin whose poll of cmod serve fails to read connects again, where it used to stop hearing cmod serve for good while its session sent nothing, so the session took no mail or Board wake.
- `cmod serve` writes a warning to the Log for a session that runs while no cmod plugin in it has reached cmod serve for 5 minutes, naming /reload-plugins as the way back.

## [21.14.3] - 2026-12-17

### Fixed

- The row Claude Code draws for a compaction summary a mod answers stays hidden in the terminal, as Claude Code hides its own summary, and shows in the ctrl+o transcript.

## [21.14.2] - 2026-12-17

### Fixed

- A compaction summary a mod answers no longer reads as a prompt the person typed in `cmod sessions read turns`, search, and every app. The conversation index reads every session again once to apply it.

## [21.14.1] - 2026-12-17

### Fixed

- Mail cmod serve sends again after a wedged session wakes enters that session once, because each delivery carries its mail id and the cmod plugin enters an id once.

## [21.14.0] - 2026-12-17

### Changed

- A running session hears every Board post in a thread it posted in, was mentioned in, or follows, with no `wake` label, as Slack notifies a member of each reply in a thread they follow. An ended session is resumed only for a mention, a task assigned to it or made ready, or a thread labeled `wake=<its id>`. A thread whose task finished wakes no one.

### Fixed

- Mail a session does not take within 30 s, as when its hooks worker is wedged, now waits for the session and goes out once it takes mail again, instead of bouncing as failed.

## [21.13.2] - 2026-12-17

### Fixed

- A task a running session creates with `cmod board tasks create --claim` stays its own while the session runs, as one it claims with `tasks claim` does. Its claim lapsed after 15 minutes.

## [21.13.1] - 2026-12-17

### Changed

- A hold warning for a `ui.render` hook names the component it drew, such as `ui.render AbovePrompt`, so a slow Sidebar, widget area, and reply style read apart.

### Fixed

- `cmod serve` no longer writes a failure to the Log for work its own stop cut short, such as `The conversation index closed`.

## [21.13.0] - 2026-12-17

### Added

- A mod that holds a session's hooks worker past 200 ms without yielding leaves a warning in the Log naming the mod and the listener, hook, slash command, tool, draw, or provider call that held it, as Chrome's Long Tasks name the script that blocked the page. Claude Code restarts the worker, and every mod in it, after 20 s of such holds, and the Log said only that it was wedged.

## [21.12.0] - 2026-12-17

### Added

- `testMod` takes `programs`: the running copies of the mod's own `singleInstance` or `isService` programs, on this computer or on a named device. A `program` job's `devices()` lists them, `ready({ device })` addresses each, and an `http.fetch` to that address reaches the copy's `fetch`, so a mod tests how it reaches its program on another device.

## [21.11.1] - 2026-12-17

### Fixed

- `cmod publish` and `cmod check` release a mod whose only validation failure is Claude Code's warning that its name reads as one of Anthropic's own, such as cmod-claude-code. Claude Code installs a plugin of that name, and every other warning still stops the release.

## [21.11.0] - 2026-12-17

### Added

- A mod reaches its own `singleInstance` or `isService` program on another of the person's devices: `program(...).devices()` lists the devices whose copy runs, and `ready({ device })` gives an address on this computer that cmod serve forwards over its device link to the copy there, as VS Code's `asExternalUri` does. Only the mod that owns the program gets the address, no interface lists it, and no port opens on the network. The program reaches the same through `connect()`.

## [21.10.0] - 2026-12-16

### Added

- A Board claim a running session takes stays its own while the session runs: `cmod serve` renews it at a third of its lease, also after `cmod serve` restarts, and the claim lapses one lease after the session ends. Claims no longer lapse after 15 minutes in the middle of a session's work.

## [21.9.2] - 2026-12-16

### Fixed

- After `/clear` in a session cmod resumed, the old session id reads as ended. It read as running on the same process, so `cmod sessions end` on it stopped the session that replaced it.

## [21.9.1] - 2026-12-16

### Fixed

- A single-instance agent keeps one running instance through every operation. A resumed session now ends the agent's other instance, as a fresh start does, so two copies no longer run side by side.
- A fork of a session runs as the source's agent type, where it ran as the default agent, and stays its own agent when it is resumed later, where it took over the single-instance agent and ended its instance.
- An `asAgent` session started as its parent's agent type no longer ends its parent.
- An agent id reaches the agent's running session on another device. Mail to an agent that moved to another device resumed its old copy here, which ended the real instance there.
- `cmod sessions update --title` and `Session.update({ title })` rename a running session in its Claude Code too, so its prompt and the messages it sends show the new title.
- A session that `/clear` replaced keeps its task's title, where its task answers showed an empty one.
- An ended `asAgent` session no longer answers its parent, and its Board posts are authored by its agent's instance.

## [21.9.0] - 2026-12-16

### Added

- `sessions.start({ parent, asAgent: true })` starts a session as the parent's agent working beside it: it shares the parent's agent id, is none of the parent's subagents, answers nobody when it ends, and its sends come from the parent's session with itself as the sender. The test kit starts it the same way.

### Fixed

- `sessions.current.agent` holds the agent id once a lookup of the current session answered it.

## [21.8.1] - 2026-12-16

### Fixed

- `cmod board tail` no longer stops at a `task.ready` or `task.expired` event. Every Board event names an actor, and one the Board makes itself names the Board.

## [21.8.0] - 2026-12-16

### Added

- An agent type whose frontmatter says `single-instance: true` has one agent id for the person. Starting it again ends its other running session, here or on another device, with `<type> moved to <device>:<folder>` in that session's terminal, and the new session takes its mail and wakes.
- `cmod/Harness` answers `agentType(name, cwd)`, the frontmatter of an agent type as a session in that folder loads it.

## [21.7.1] - 2026-12-16

### Fixed

- A session list carries each session's agent id, as a lookup of one session does, for every session of this computer. A session another device runs keeps the agent id that device gives it.

## [21.7.0] - 2026-12-16

### Added

- Every session has an agent id, `Session.agent`, that outlives its session id: `/clear`, a resume, and a restart keep it, and a fork gets a new one. `sessions.session`, every `cmod sessions` command, and a Board `wake` label take an agent id and reach the agent's newest running session.

### Fixed

- A Board post a session makes in a thread whose `wake` names another session of the same agent, such as the session before a `/clear`, no longer wakes that agent with its own words.

## [21.6.2] - 2026-12-16

### Fixed

- A Board post, reply, or edit asks only the `beforePost` listeners of the session that writes it, so it no longer waits 10 to 40 s on each other session's listener, and `cmod board reply` no longer reports a failure for a post that landed.
- `cmod sessions start --title <title>` with no prompt inside a session opens an empty session that session owns, where it printed the usage and started nothing.

## [21.6.1] - 2026-12-16

### Fixed

- A fork started with an id, `cmod sessions start --fork <session> --id <uuid>` or `sessions.start({ fork, id })`, runs under that id, live and in `testMod`, so a mod names the fork before it runs.

## [21.6.0] - 2026-12-16

### Added

- `cmod sessions update <session> --agent-type <type>` changes the agent a session runs as, and `update({ agentType })` from a mod does the same: an idle session cmod opened reopens on the same conversation as that agent, and any other takes it at its next resume, so a session moves onto a new agent file and keeps its conversation and Board threads.

## [21.5.2] - 2026-12-16

### Fixed

- A provider method that returns a `mod.state` value answers another mod with its plain copy, where Claude Code refused the answer and the caller saw `<mod> did not answer in time`.
- A provider method whose answer holds a function or a symbol, or that throws, rejects the caller with its own message, naming the field Claude Code cannot pass.
- `testMod`'s `fire` of another mod's call to a provided method copies the answer as Claude Code does, so a test fails where the live call would.

## [21.5.1] - 2026-12-16

### Fixed

- The cmod plugin steps aside from reply styling for a cmod-claude-code run from its checkout with `--plugin-dir` too, once that mod starts.

## [21.5.0] - 2026-12-16

### Added

- While cmod-claude-code is loaded in a session, the cmod plugin draws none of its reply styles, sender badges, or agent badge there and passes every block on to it, and draws them again once a reload leaves cmod-claude-code off, so /plugin swaps between the two.

## [21.4.1] - 2026-12-16

### Fixed

- An app view shows its page in the browser app, where 21.4.0 drew the browser's broken-page icon because the browser app's page did not allow its own `/apps` frames. The host page and the app's page may be framed only by the browser app.

## [21.4.0] - 2026-12-16

### Added

- A mod's app acts as an MCP App: its page answers `ui/initialize`, calls its own mod's tools with `tools/call` and gets each `CallToolResult` back, opens an `https:` link with `ui/open-link`, and hears `ui/notifications/resources/updated` when the mod's page changed. The browser app serves each app at `/apps/<session>/<mod>/<view>`, a host page that holds the page as its own document with its own policy.

### Changed

- An app's page runs in its own document, so its inline scripts run under its own policy and no longer carry the browser app's nonce.

### Fixed

- A message from another session that arrives while the session is mid-turn reads as that session's message inside the running turn, as Claude Code draws it, where the conversation index stored it as the person's prompt opening a new turn. The index reads every session again once, so the browser app draws it as its badge row.

## [21.3.1] - 2026-12-16

### Fixed

- A command rule sees git's `-c` and `--config-env` settings, which stay in the parsed command as git takes them, so a rule can refuse `git -c core.hooksPath=/dev/null commit`, and a `git commit` rule still matches that line.
- The browser app's focus view reads as the terminal's: the sender badge draws at the conversation's size, a mod's prompt shows under `› Prompt from the <mod> plugin`, a turn's hidden count leaves out the calls a fold holds, and a fold reads as Claude Code's, such as `Ran 1 shell command` or `Read 2 files, ran 1 shell command`, and never draws empty.

## [21.3.0] - 2026-12-16

### Added

- A mod shows one HTML page as a view or page: `mod.resources.add({ uri: 'ui://<mod>/<path>', read })` returns the page in MCP Apps' `resources/read` shape, and `mod.views.add({ id, title, app: 'ui://<mod>/<path>', fallback })` shows it. The browser app runs the page live in a sandboxed iframe, and Claude Code's Sidebar and Herdr draw a card with the title, the `fallback` text, and an Open in browser button. `changed()` on what `add` returns makes every app read the page again.
- `cmod/UI` `readResource(session, uri)` reads a mod's page, and its `Change` tells `{ part: 'resources', uri }` when the page changed.

## [21.2.3] - 2026-12-16

### Fixed

- A Board wake from another session draws as the poster's badge, the channel, and the post's first line in a live session, where it drew the raw `<board-event>` because Claude Code appends a notice after a message from another session.

## [21.2.2] - 2026-12-16

### Fixed

- `cmod sessions wait` right after `cmod sessions open` waits on the process open started, which reads as `starting` until Claude Code records itself, where it failed at once with `ended before it reached`, so an app that opens a sleeping session and waits for it no longer errors while the session starts.

## [21.2.1] - 2026-12-16

### Fixed

- A Board post by another running session wakes the labeled session as that session's message, so the woken session's chat shows the poster's badge, the channel, and the post's first line, where it showed plain text under "Prompt from the cmod plugin". A person's post and a session's own scheduled post still arrive from the Board.
- The browser app's Conversation tab draws a message from another session as its badge row and a Board wake as its one line, where both showed their raw tags, and its focus view shows what the terminal's focus view shows: prompts, other sessions' messages, folded tool runs, replies, commands with their output, and the hidden count on the turn's end line.
- `cmod board tasks <channel>` lists that channel's open tasks, as its help shows, where it failed with `cmod board tasks has no command <channel>`.

## [21.2.0] - 2026-12-16

### Added

- The browser app's Conversation tab follows the session's chat in the terminal: mail and Board wakes draw as the same rows, a run of tool calls folds into one `Called <n> tools` row that opens to each call and its result, a slash command shows its output row with a mod's element reply drawn as its element, notices show, and each turn ends with `Worked for <time> · done <time>`. In focus view it shows prompts, replies, and a `<n> messages hidden` row that opens the rest.
- `cmod/UI` `row(session, message, at)` draws one message's row as the session's chat draws it, through the mods' `Prompt`, `Notice`, and `CommandOutput` styles and a command's element reply, for any app that shows a conversation.

## [21.1.3] - 2026-12-16

### Fixed

- `cmod board tasks` ends each blocked task's line with who it waits on and why, as `· jordan: <reason>`, and `cmod board read` shows the same on the task's line, so a person sees which waits are theirs without `--json`. The `--json` shape is unchanged.

## [21.1.2] - 2026-12-16

### Fixed

- Markdown a mod draws through another mod's styles, such as a command's reply in its toast, no longer shows as typed, with `- [x]` and `<mark>` raw, for the first frame. It stays empty until the style answers and then draws styled, and it shows as Claude Code draws markdown only when the style failed to draw it.

## [21.1.1] - 2026-12-16

### Fixed

- Markdown another mod draws through cmod's styles, such as a command's reply in its row and in the toast while a turn runs, now draws its task list as Nerd Font circles and its `<mark>` as a rounded pill with the word's icon, in a terminal with Nerd Font symbols, as a reply does. It drew plain boxes and square pills.
- The 21.1.0 notes said a Board post that wakes a session shows the poster's agent badge. It shows the poster's title or a person's name, the channel, and the post's first line, as text: Claude Code draws a prompt the cmod plugin sends under its own label, and runs no plugin's styles on that row.

## [21.1.0] - 2026-12-16

### Changed

- A Board post that wakes a session now shows as one line, as a message from another session does: the poster's agent badge and title, or a person's name, then ` in #<channel>` and the post's first line. Claude still reads the whole event.

### Fixed

- A slash command that answers with an element now draws the element in its output row, between turns and after a resume. Claude Code puts the plugin's name before the reply's text in that row, and cmod now finds the reply whatever comes before it.
- A `Markdown` element in a command's element reply now draws through the markdown styles, in its row and in the toast while a turn runs, as it does in a pane.
- The test kit draws a `CommandOutput` row with the mod's name before the text, as Claude Code does, so a mod's tests meet the row Claude Code sends.

## [21.0.3] - 2026-12-16

### Fixed

- `cmod sessions start` in a fresh git checkout inside a trusted folder now starts the session. Claude Code asks to trust a repository's root even when a folder above it is trusted, so cmod records trust for that checkout instead of waiting forever on the trust dialog.

## [21.0.2] - 2026-12-16

### Fixed

- A session whose repository `cmod sessions update --repository-url` sets now keeps its checkout root, read from the session's own folder, so an app lists it in its worktree and subfolder instead of at the repository's top. A session update keyed with no root gets it at the next start of `cmod serve`.

## [21.0.1] - 2026-12-15

### Fixed

- A task's answer that wakes the session that started it now names the agent the task runs as, as `agent="researcher"` in its `<cmod-message>`, as every other session's message does.

## [21.0.0] - 2026-12-15

### Changed

- `mod.toast.promise` returns the toast's id, as every other toast does, and takes an `id` in its messages. A mod can now replace or end a loading toast it started through `promise`. It no longer returns `{ unwrap() }`: await the task itself for its value.

### Removed

- `Widget.area` is gone. It named the area a widget last drew in, which went stale while the widget was hidden. A widget's `render` still reads the area it draws in as `context.area`.

Every mod built on an older `@cmodjs/core` keeps running on this cmod unchanged, because each mod bundles its own library.

## [20.22.3] - 2026-12-15

### Fixed

- A mod whose start fails before it reaches Claude Code no longer holds the session. Every transcript row, prompt, and call that waited for that mod's start waited until Claude Code gave up on the hook, 40 seconds each. They now pass it by at once, as for any mod that failed.

## [20.22.2] - 2026-12-15

### Fixed

- `cmod sessions update --model` works on a session in its first seconds. It failed with "runs on <this computer>, so this computer keeps no title, model, or effort for it" when the session's cmod plugin had not yet connected and a program that owns sessions, such as anyhost, listed it running.
- `cmod sessions restart` keeps the message you were typing. It typed /restart after your draft and sent both to Claude as one prompt. cmod now takes the draft out of the prompt box before it types /restart, and puts it back, unsent, once the session is up again.

## [20.22.1] - 2026-12-15

### Fixed

- A task's answer reaches the session that started it when cmod stops the task right after its turn, as `cmod sessions update --model` does to reopen it. The answer bounced with "connection closed before it answered $/message". cmod serve now finishes the messages a session is sending before it stops it, for at most 30 seconds, and hands any it sends meanwhile to the receiver directly.
- `cmod sessions open` during cmod's reopen of a session for a new model answers with the new Claude Code, so an app that opens and then waits no longer sees the old one end. It answered with the old process, which ended moments later.

## [20.22.0] - 2026-12-15

### Added

- `cmod sessions update --model <model> --effort <level>`, and `model` and `effort` in a mod's `session.update`, change a session's model and effort in place, keeping its conversation. A session cmod opened reopens on the new model at once when idle, or once its running turn ends. A session running in a terminal you opened keeps running, and takes the new model the next time cmod resumes it, as `update` says. A `/model` or `/effort` typed in the session afterwards wins, as the newer choice. cmod never runs `/model` or `/effort`, which also change your default for every new session.

### Fixed

- `cmod sessions update --title` renames a session that waits for you after an Esc. It failed with "the session was stopped and nobody has sent input since", because it ran `/rename` in the session. cmod serve now writes the title into the session's transcript, for running and ended sessions alike.
- A session cmod resumes reads the newest title, model, and effort written into its transcript, though the conversation index had not yet caught up.

## [20.21.16] - 2026-12-15

### Fixed

- `cmod watch` no longer misses a file made in a linked checkout within 2 seconds of the last change, as right after a build. Such a change offered Reload up to 30 seconds late.

## [20.21.15] - 2026-12-15

### Fixed

- A folder cmod serve watches that does not exist yet, such as Claude Code's sessions folder on a new computer or a new project's transcript folder, is listed again at each look until it exists, so a session or transcript made in it shows within half a second. It could take up to 30 seconds when the file system sent no event.

## [20.21.14] - 2026-12-15

### Fixed

- A session's new transcript, and any other file cmod serve expects before it exists, is seen within half a second of its first write, even when the file system sends no event for it. It could take up to 30 seconds, so a new session's first messages showed late in lists, search, and the browser app.
- A mod that styles markdown, such as the inbox, no longer logs "did not hear which mods style markdown: … did not answer in time" when it tells cmod its parts, as at a reload. cmod sent the mod which mods style markdown back inside the mod's own call, which Claude Code skips. The mod reads the same list in cmod's answer.

## [20.21.13] - 2026-12-15

### Fixed

- Every session keyed to a repository before 20.21.12 now carries `root` too. `cmod serve` reads each one's checkout once at its start, so an app places old sessions under the right checkout, worktrees and subfolders included.
- A session in the browser app no longer drops out of Needs you when its status changes while the app reads the session list. The newer status wins over the list read that started before it.
- A mod that is still installing when a provider it listens to tells a change now gets that change once it has installed, and the Log records no "A provider listener failed" or "Missed a change a sessions provider told" for it.
- A session whose folder is gone, and whose repository has no checkout on the computer, no longer logs "cmod serve missed a message between sessions, programs, and devices" at every start of `cmod serve`. A resume of such a session says that its folder is gone.

## [20.21.12] - 2026-12-15

### Added

- Every session carries `root`, the folder its checkout starts in, as `git rev-parse --show-toplevel` names it, a worktree's own folder for a worktree. A session keeps it once its folder is gone, and a session in a folder macOS guards gets it from its own cmod plugin.
- `cmod/Sessions` `repository(folder)` answers `root` beside the key, and `isGuarded: true` for a folder macOS guards, so a program skips its own Git and file reads there with cmod's list.
- `cmod sessions update --repository-url ''`, and `update({ repositoryUrl: null })`, clear a session's repository when its folder no longer names it, so a wrong import can be undone. A repository the folder names is still refused.

## [20.21.11] - 2026-12-15

### Fixed

- A new cmod no longer rebuilds the conversation index from nothing. It changes the index in place, so after an update every session's messages, turns, and tasks read as they did, and mods that read their session's tasks at their start no longer run past Claude Code's 10 s.
- A session read again whole, after cmod changes how it reads transcripts or after Claude Code rewrites one, keeps answering with its earlier messages, turns, and tasks until the new read is done. A very long session is read in steps, so it holds up no other session's reads.
- A row of widgets draws at once, and each widget shows as soon as its own drawing lands, so one slow or hung widget no longer holds the others back. The Dashboard works the same way.
- A widget whose mod failed to build, or does not answer, keeps its last drawing, writes one `drew nothing` entry to the Log per run of misses, and draws fresh at the first frame its mod answers. It no longer makes Claude Code redraw in a loop.
- A plugin reload drops only the widgets of the mods it turned off. A mod still starting keeps its widgets, and neither case writes to the Log.
- The `The <area> row drew without its widgets` warning is gone, because no row waits on a widget anymore.
- `cmod/Sessions` types carry `repository`, `repositoryUrl`, `update`'s `repositoryUrl`, and the `repository(folder)` method, which `cmod serve` already answered.
- cmod's file watch no longer lists every root when one watched folder's name starts another's, such as `root-1` and `root-10`.

## [20.21.10] - 2026-12-15

### Added

- A session's project is its repository. `cmod sessions list --project` and `cmod sessions search --project` match every session of the folder's repository, whatever checkout or worktree it ran in, so a renamed or deleted checkout keeps its history. The key is the `origin` remote's host, owner, and name, with ssh and https alike, and a folder outside any repository matches on its path as before.
- Every session carries `repository` and `repositoryUrl`, and a session keeps them once its folder is renamed or deleted. A stored URL never holds a token.
- `cmod sessions update --repository-url <url>` sets the repository of a session that has none, and refuses one that has a repository.
- A message to an ended session whose folder is gone resumes it in a checkout of its repository.
- A session's own cmod plugin reads its repository, so a checkout under `~/Documents` or `~/Desktop` gets its key without a privacy prompt, and `cmod serve` never runs Git in a folder macOS guards.
- A slash command's reply can carry an `element` beside its `text`. The row draws the element once the mod runs, and Claude Code stores and draws the readable `text` before then, so a resumed session never shows raw data.
- An `immediate` command answered while Claude works shows its reply at once as a toast titled with the command. Claude Code holds the command's row until the turn ends, and the toast leaves when the row lands.
- `Provided.ready` resolves once callers can list the provider: once cmod serve holds a program's provider, and once the cmod plugin holds a mod's parts that list it.

### Changed

- `cmod options get` with no `--project` also skips projects inside `~/Library/Containers`, `~/Library/Group Containers`, and `~/.Trash`, as it skips the other folders macOS guards.

## [20.21.9] - 2026-12-15

### Fixed

- A mod that starts while cmod is still installing waits for it, so its `setup` reads the session's real metadata instead of none.
- A call to another mod that is still installing waits for it and goes out again each second until it answers, up to the call's 30 s deadline, instead of failing with `<mod> is installing`.
- The cmod plugin tells a mod that is still installing each session change once it installed, passes a prompt or an offer on without it, and writes none of those waits to the Log.
- A read through the cmod plugin answers even when the render that asked for it was superseded. Before, the render's abort closed the session's whole connection to cmod serve.
- cmod serve tells a session's status change written right after its start, which it missed until the next change, so the browser app showed a session that waited for the person as still running.
- A cmod process that ends stops its own calls to herdr-core, which outlived it before.

## [20.21.8] - 2026-12-15

### Fixed

- A task that answered stays answered when its session runs a command that is no turn, such as the Reload cmod runs in an idle session. Its later end no longer tells the parent "Its session ended before it answered." A prompt sent to the task still opens its next round.

## [20.21.7] - 2026-12-15

### Fixed

- A widget whose draw its mod did not answer in time keeps its last drawing and draws its new state at the next frame. It kept the old drawing until the mod changed it again, so a progress row could stay empty.
- An idle session that cannot read its status from cmod serve waits for the next idle check instead of reloading its plugins at once. A pressed Reload still runs at once.
- `settle` in the test kit waits until the cmod plugin heard each widget, view, and page whose drawing a state change changed.

## [20.21.6] - 2026-12-14

### Fixed

- A cmod run with another home on the same computer, such as a mod's development home, no longer replaces the person's own cmod serve service. Each cmod store outside the account's home gets its own service name, and a session whose service name runs another store's service loads its own again.
- A second cmod serve on the same cmod store exits and names the process that already serves it, also when the service manager starts it.

## [20.21.5] - 2026-12-14

### Fixed

- A message from another session draws its sender's badge whatever kind of delivery Claude Code stamped on it. A message Claude Code marked as unclassified, relayed, or a coordinator's drew the sender as plain bold text.
- The agent widget's label reads `agent` in the same dim color as the other widgets' labels, with no colon.

## [20.21.4] - 2026-12-14

### Added

- `cmod sessions list` and `cmod sessions search` take `--timeout <duration>`. A device that has not answered by then is left out and named on stderr, so a hook with a short limit gets this computer's sessions in time.

### Fixed

- A session list or search no longer waits for a device whose link is down. It leaves that device out at once, where it waited up to 30 seconds while the device relinked.
- cmod serve uses less CPU while idle. It keeps the open tasks in memory instead of reading them for every status change. Its files watch checks only the files it already knows every 400 ms, and lists every watched folder only at its start, when the folders change, on a new file, and every 30 seconds.
- A one-shot `cmod` command, such as `cmod sessions list`, leaves no listener in cmod serve.
- cmod serve's log names each `cmod` command that calls it by its command, process, and version, and counts its files watch each minute.

## [20.21.3] - 2026-12-14

### Fixed

- `cmod ui open` and `cmod ui close` now show and hide the view as a mod's own request does, and `cmod ui open` answers `{ isPlaced }` instead of `null`, where it added a tab nobody saw.
- `cmod serve` builds each interface's listener list once and again only when a listener comes or goes, where it built it anew for every event and every file scan.

### Changed

- A message from another session now draws its sender as one badge, in its agent type's color and icon with the session's own title, or a neutral badge when it has no known type, where it drew the type as a badge before the title and a session with no type drew only the title.

## [20.21.2] - 2026-12-14

### Fixed

- A program that provides an interface `cmod serve` itself listens to, such as `cmod/Board`, now hears its `provide` answered only once `cmod serve` hears its events, so a Board event the program tells right after it starts reaches every listener, where `cmod serve` could still be subscribing and drop it.
- `cmod sessions list` lists a session another session started, with its parent, even when nobody typed in it, where a session whose only prompts were `cmod sessions send` mail, or that got none, vanished from the list once it ended and listed with no parent while it ran.

## [20.21.1] - 2026-12-14

### Fixed

- A `cmod/Sessions` Change that `cmod serve` kept while no listener named its part now reaches a listener that resumes from before it with its `data` or `status`, as a live one does, where a listener that came back after a restart got it bare and had to read the session.
- A mod's call to a provider now reaches it only after every listener the mod added to that interface before the call holds, so `board.onEvent` then `board.post`, or `beforeCheck` then `check`, no longer loses the first event or answer.
- A program that asks `cmod serve` to listen again with the same cursor no longer gets every kept event a second time.

## [20.21.0] - 2026-12-14

### Added

- `cmod serve profile <minutes>` makes the running `cmod serve` write a CPU profile of itself to `profiles/serve-<start>.txt` in the cmod store once that time passes, through `profileServeUntil` in `preferences.json`, with no change to its service unit.

### Fixed

- A program's `connect().listen` with no `initial` now gets `onMissed`, then every event `cmod serve` still keeps, when `cmod serve` restarted or dropped the events after its cursor, because every event of every interface now takes its number from one counter that `events.json` in the cmod store keeps growing across restarts, where each interface's numbers restarted at 1 and a listener missed the new process's first events with no signal.
- `cmod ui follow` says `missed` when `cmod serve` says it no longer holds the events after the cursor, instead of when two numbers in a row skip one, so its cursor's numbers now jump between events.

## [20.20.1] - 2026-12-14

### Changed

- A `cmod/Sessions` `Change` another provider, such as anyhost, tells without its `data` or `status` now reaches every listener that names its part with the payload, which `cmod serve` reads once from that provider, so a burst of such Changes no longer makes every session read each session back.
- `cmod serve`'s calls line in its log ends with every caller's calls totaled by method, so a method many callers make is never cut from it.

## [20.20.0] - 2026-12-14

### Added

- A program's `connect().listen` takes `initial`, `onMissed`, and `onSynced`. With `initial`, `cmod serve` tells a `running` `Change` with `data` for each session the scope lists, then `onSynced`, then every later `Change`, so a program keeps a list of sessions current from one stream with no read per change. After a `cmod serve` restart, or once more than 500 `Change`s passed while it was away, the listener gets `onMissed` and its starting set again, where before it silently missed those changes.

### Fixed

- A session an agent starts through tmux, tuistory, or another program that holds no session lists under that agent, where it had no parent. A `claude` a person types into a terminal still lists with none, even when that terminal inherited an agent's environment.

## [20.19.1] - 2026-12-14

### Added

- A program's `connect()` `listen` takes `{ matcher }` as a fourth argument, so a program that listens to `cmod/Sessions` `Change` with a matcher naming parts hears each `Change` with its `data` or `status` payload and reads no session after it.

## [20.19.0] - 2026-12-14

### Added

- A `cmod/Sessions` listener whose matcher names `release` hears a `release` Change carrying the session's `data` each time `update({ release })` changes its release policy, so a client keeps a session's release current with no read.
- `cmod serve`'s per-minute call log names the mod that asked for each session read, and its index work log gives each method's running time beside its time in the queue.

### Changed

- `cmod options get <mod>` with no `--project` skips a project inside `~/Desktop`, `~/Documents`, `~/Downloads`, `~/Library/Mobile Documents`, or `/Volumes`, names it in the new `unread` field of `--json` and on stderr, and reads it only when `--project` names it.

### Fixed

- macOS no longer asks to access a session's folder, such as Downloads, when a session ends or resumes, because cmod reads the folder Claude Code recorded as it is.

## [20.18.20] - 2026-12-14

### Fixed

- A Board schedule that comes due while `cmod serve` shuts down no longer posts without waking its session. `cmod serve` stops the Board's schedules before anything else, and the next `cmod serve` sends the missed slot once and wakes the session.

## [20.18.19] - 2026-12-14

### Fixed

- A mod a test session loads from `--plugin-dir` binds its hotkeys again when that session reads its own config folder, such as a temporary `CLAUDE_CONFIG_DIR` or `HOME`. Only the person's own `~/.claude/keybindings.json`, which every session reads, stays untouched by a `--plugin-dir` copy.

## [20.18.18] - 2026-12-14

### Changed

- A session reloads its plugins by itself once an update lands and it has been idle for two minutes: no turn ran and nothing changed in its prompt box. A session that works or has text being typed keeps its `Plugins changed` offer until it goes quiet, and a half-typed prompt stays across the reload.

## [20.18.17] - 2026-12-14

### Fixed

- A command copied from a code span in a reply pastes as the words it shows. Code spans and status pills drew their spaces as no-break spaces, so a shell read a pasted command as one word.
- A session list made while `cmod serve` restarts waits for a sessions provider on another device to link again, where 20.18.16 waited 30 seconds and then left it out.

## [20.18.16] - 2026-12-14

### Fixed

- A session list made while `cmod serve` restarts lists every sessions provider. A provider's answer lost in the restart is asked for again once the provider is back, where 20.18.15 skipped that provider with a warning and returned a short list.

## [20.18.15] - 2026-12-14

### Fixed

- `cmod serve` starts again on macOS. launchd binds a service's socket at its own path and renames it onto `serve.sock`, so 20.18.14's check that `serve.sock` still named the held socket always failed there, each start of `cmod serve` exited, and the service was removed after five. The check now compares the path with the held socket's own name.

## [20.18.14] - 2026-12-14

### Fixed

- `cmod serve`'s service keeps `serve.sock` held whichever session writes it. A session still on an older cmod plugin wrote the service without its socket, and a newer one wrote it back, so each start of a session restarted `cmod serve`.
- A `cmod serve` that exits right after it starts, such as one stopped during its first second, is started again. Its service waited for good on a call through its own held socket, which only its next copy could answer, so every call hung.
- `cmod serve`'s work log names the browser app's own calls as `browser app`, where 20.18.13 left them out.

## [20.18.13] - 2026-12-14

### Changed

- An index pass reads only the transcripts a change named, so a busy session with a thousand subagent transcripts costs `cmod serve` about half a millisecond per pass instead of 12 to 15.
- `cmod serve`'s work log names its 15 busiest callers each minute, as `<caller> <method> <n>×`, so the cost of every session and program that calls it shows by name.
- A call made while `cmod serve` restarts, for an update or after a crash, now waits and is answered, where it failed at once with `there is no socket`. launchd or the systemd user manager holds `serve.sock` across every restart, so every `cmod sessions` command and every session's cmod plugin connects to the same path. A mod's `program({ isService: true, socket })` gets the same restart with no gap.

### Fixed

- A view's or page's `open()` sent outside a press, such as from a tool, now waits until the cmod plugin has the request, even when another update was waiting to go out. It used to resolve before, so `fakes.ui.openPart` could not delay it.

## [20.18.12] - 2026-12-14

### Added

- A `cmod/Sessions` `Change` now carries what changed to a listener whose matcher names its part: `data`, the session as `get` answers it, for `running`, `title`, `metadata`, `visit`, and `indexed`, and `status`, its five status fields, for `status`. A mod that shows sessions applies each Change with no `get` and no list, so 20 sessions running the same mod cost `cmod serve` one read per change instead of 20.
- `testMod` can delay or hold back a view's or page's `open()` with `fakes.ui.openPart`, so a test sees what its mod does while the Sidebar is slow or keeps the view hidden.

### Changed

- The browser app redraws a session's status and details from each Change, with no read of the session.
- `cmod serve`'s work log names the session payloads it built as `changeData`.

## [20.18.11] - 2026-12-14

### Added

- Claude Code's Sidebar lists the computer views of the service programs on this computer as tabs, and draws and presses them, and the Herdr dock lists each program's mod as a place beside the session.
- A computer view's `notify(text)` tells the person something with no session running. The browser app shows it as a system notification once the person allows notifications, and every app hears it as a `cmod/UI` `Notify`.

### Fixed

- On a phone, a session opened from the browser app's list stays open. 20.18.10 went back to the list on the next redraw.
- `cmod serve` reads the session list once for identical asks that arrive while it reads it, such as one from each session's mod after a session starts, and answers them all from that read.

## [20.18.10] - 2026-12-14

### Fixed

- The browser app works on a phone. A narrow screen shows the list of sessions or the open session, with a `‹ Sessions` button back to the list, where it used to draw the page seven screens wide with the open session off to the right.
- `cmod serve` reads only the rows of the sessions an index pass names, and finds a named session's transcript without listing its whole project folder, so a pass over the busiest sessions takes about 26 ms instead of 38 ms.
- An app that asks for the views of a session no cmod plugin holds gets its answer from one lookup, where `cmod serve` used to list every running session to word the refusal.

## [20.18.9] - 2026-12-14

### Added

- `cmod serve` writes the conversation index's work to its log once a minute, each kind of call with its count and time, and nothing in a minute with no work. So a person who sees cmod serve busy can read what kept it busy.

## [20.18.8] - 2026-12-14

### Fixed

- `cmod serve` spends a seventh of the CPU it did keeping the conversation index current. A pass over a session with a thousand subagent transcripts compared each indexed file with each of them, about 250 ms a pass on this Mac, and now takes about 40 ms.

## [20.18.7] - 2026-12-14

### Fixed

- `cmod serve` exits at once when it stops, and stops a plugin update it started. It used to stay running until that update ended, up to a minute, so its service could not start the newer cmod serve and every session's messages failed meanwhile.
- The browser app no longer shows its hidden ⌘K list beside the open view.

## [20.18.6] - 2026-12-14

### Fixed

- A program that waits on purpose before it serves runs again, such as totalrecall's, which serves only on the computer that holds its pool. 20.18.4 stopped any copy not ready 90 seconds after its start, and removed such a service after 5 tries. The start timeout now applies only when `cmod program --start-timeout <seconds>` asks for it.
- The browser app lists a service program's computer views under This computer. 20.18.5 looked for them among providers that name no computer, and every provider names one.

## [20.18.5] - 2026-12-14

### Added

- A mod's service program draws computer views with `connect().views.add`, which the browser app shows under This computer with no Claude Code session running, such as an inbox read from a phone on the tailnet. Each app reaches them through `cmod/UI` at `computer:<mod>`.
- The browser app opens any session or view with ⌘K or Ctrl+K, a list you filter by typing and pick with the arrow keys and Enter.
- A `Button` in the browser takes an arrow key, Backspace, Delete, or a punctuation mark as its `hotkey`. Claude Code's terminal keeps taking only a digit, a letter, or a punctuation mark, and draws such a button with no hotkey.

## [20.18.4] - 2026-12-14

### Fixed

- A mod's program that never becomes ready no longer waits for good. Its holder stops a copy that has not printed its address or provided an interface 90 seconds after its start, as systemd's start timeout does, and `cmod program --start-timeout <seconds>` sets another limit. A service counts that as a failed start.
- A program that provides an interface while `cmod serve` restarts gets its instance record. The holder asks `cmod serve` every 5 seconds until the copy provides, where one failed ask left it unrecorded and every session waiting.
- A newly installed cmod stops each holder an older cmod started whose program never got ready, so the next session starts the program again on the new cmod.
- A service is removed after 5 failed starts in a row, and a run that ends ready starts the count again, so a service that fails now and then is no longer removed.
- `cmod list` shows a service its holder removed as `stopped`, with the reason, until a session applies it again.
- Each session checks the holder of each mod's program once a minute instead of every 5 seconds. Each check cost Claude Code about 3 ms in every session, and with six mods running programs that was most of an idle session's CPU.

## [20.18.3] - 2026-12-14

### Fixed

- A widget that changes redraws only the place it sits in. A widget below the prompt that changed also redrew the row above the prompt and every open view, which doubled an idle session's redraws.

## [20.18.2] - 2026-12-14

### Fixed

- A mod's service, `cmod serve` included, is no longer removed by a session whose start found its program restarting. A session now applies the service and goes on, and the service's own holder removes a service only when its program fails to start 5 times within 60 seconds, a run that exits before it is ready or within 10 seconds counting as a failed start, and writes that failure to the Log. One session's 15-second wait removed the `cmod serve` every session shares 26 times in 19 minutes, and every session lost cmod serve each time.
- A session that loses `cmod serve` tries again after 1, 2, 4, 8, 16, then at most 30 seconds, each at a random point below that bound, so 30 sessions no longer reconnect together every 2 seconds.
- `cmod serve` writes why it exits, a signal, a newer cmod, or its parent ending, to its log.

## [20.18.1] - 2026-12-14

### Fixed

- An `Svg` with a `fallback` draws the fallback in Claude Code's terminal. Claude Code 2.1.346 hands the terminal a table that holds `Svg`, and draws an `Svg` there as nothing, so 20.18.0 drew neither. cmod now draws in each Claude Code surface only the elements Claude Code declares for it.
- An element with no `fallback` that an app does not draw draws nothing in its place, and the rest of the widget, view, or page draws, as before 20.18.0. 20.18.0 blanked the whole part in that case and wrote a Log warning, which would have blanked every view that draws an `Svg` for the desktop app with nothing for the terminal.

## [20.18.0] - 2026-12-14

### Added

- Every element takes `fallback`: the element an app draws in its place when it does not draw that kind, or `'drop'` to draw nothing there, as an Adaptive Card's `fallback` does.
- The browser app colors code by its language, or by its file's extension, with highlight.js, the highlighter Claude Code uses, in `Code` elements and in Markdown code blocks.

### Fixed

- An element whose kind the session's element table lacks no longer fails the whole view with `draw is not a function`.
- The browser app and Herdr no longer print "The browser draws no …" or "Herdr draws no …".

## [20.17.17] - 2026-12-13

### Fixed

- A widget whose render returns nothing no longer leaves a warning in the Log. An empty render is the mod's own answer, such as a count with nothing to count, so 20.17.16 logged a warning for every such widget in every session.

## [20.17.16] - 2026-12-13

### Fixed

- A widget that draws nothing now leaves a warning in the Log, naming the widget, the area, and why: its mod did not list it, its mod was still installing, its render returned nothing, or it drew what Claude Code refuses. A widget that drew before warns once each time it goes blank. A widget that has never drawn warns once if it still has no drawing 30 seconds after cmod first asked for it. Before, a blank widget left no record, so only the person looking at the screen could tell.
- A row whose widgets took longer than Claude Code waits for a frame leaves a warning naming those widgets, because Claude Code then draws the row without them.
- A session following a program another session holds no longer reads the program's missing instance file every 5 seconds while the program has not started. It reads the file when `cmod serve` says it changed, or when a lease check finds a new one.

## [20.17.15] - 2026-12-13

### Added

- A `beforeMail` listener can answer `{ discard: '<reason>' }` to drop a mail it has no use for, such as a duplicate, as Sieve's `discard` does. The mail reaches no session, queues its sender no note, and leaves no Log line. Its sender sees it delivered, and only the receiving session reads the reason as the mail's `discarded`, in `mail()`, `onMail`, and `cmod sessions read mail`. A mail a person sent is delivered as kept even when a listener discards it. Before, the only way to stop a mail was `{ refuse }`, which bounced a note to a sender that did nothing wrong.

## [20.17.14] - 2026-12-13

### Fixed

- A `mod.state` write that waited on another Claude Code's store lock no longer lands over a newer value another session wrote meanwhile. The waiting write is dropped, and the other session's value stands.
- A `mod.state` write the store still refuses when the session ends leaves a `Could not keep state.<key>` failure in the Log, instead of vanishing.
- `cmod setup` of a folder Claude Code does not list as installed binds none of the mod's hotkeys, because no session loads that folder and `keybindings.json` outlives it. `cmod link` and `cmod install` bind them.

## [20.17.13] - 2026-12-13

### Fixed

- A mod's `mod.state` value is no longer lost when another Claude Code holds the store's lock. A write still refused after cmod's retries used to be dropped with a `Could not keep state.<key>` failure, so other sessions read the old value. cmod now keeps the newest value of each key and writes it again every 5 seconds until it lands. A mod gets the fix when it rebuilds on this `@cmodjs/core`.

## [20.17.12] - 2026-12-13

### Fixed

- A mod Claude Code loads only from `claude --plugin-dir <checkout>` no longer writes its hotkeys into `keybindings.json`. That file serves every session and outlives the test, so a test mod's default combo kept running a command no other session has. `cmod link` loads a checkout as installed and binds its hotkeys.

## [20.17.11] - 2026-12-13

### Fixed

- A button or field in a mod's view or page that calls cmod, such as saving the session's metadata or sending a message, works. Claude Code skipped the cmod plugin while it was still running the press it handed the mod, so the handler failed with `cmod did not answer in time`. The press now ends when the handler first calls cmod, and that call goes out once the press returned. A mod gets the fix when it rebuilds on this `@cmodjs/core`.
- The test kit runs a view's press as the cmod plugin's own call to the mod, as Claude Code does, so a test sees a handler that calls cmod fail the way a session does.

## [20.17.10] - 2026-12-13

### Fixed

- A message `cmod sessions send` sends from inside a session names the sender's agent in its header too. Only a mod's own send named it.
- The sessions rule and Skill say to answer a `<cross-session-message>` with the SendMessage tool to its `from` address. They said `cmod sessions send <id>`, but that `from` is a socket address, so the reply failed with `no session uds:…`.

## [20.17.9] - 2026-12-13

### Added

- A prompt another mod delivers draws in the transcript as one row, the mod's badge then the prompt's first line, as a message from another session draws. A mod gives its badge an icon and a color with `"icon"` and `"color"` in its `package.json` `"cmod"`.
- A message's header names the sender's agent beside its session title, as `agent="cto"`, and names a session with no title by the start of its id. A mail keeps the agent as `fromAgent`, which `cmod sessions read mail` shows.

### Changed

- The sessions rule and `cmod sessions send --help` tell a sender that the receiver sees its title and agent on every message, so a message carries no "From <name>." line.

## [20.17.8] - 2026-12-13

### Fixed

- The test kit's `subscribe` yields a `metadata` or `title` change after the session's metadata or title changes, as `cmod serve` does. A mod that resyncs on a metadata change can now test it with `testMod`.
- The docs list `metadata` among the parts a `subscribe` change names. `Session.subscribe` already yielded it, but the list left it out.

## [20.17.7] - 2026-12-13

### Fixed

- A session keeps every mod's views, widgets, and markdown styles when Claude Code restarts the cmod plugin alone, as it does after updating a plugin by itself. The cmod plugin now asks each loaded mod for its parts when it starts. Before, a mod that did not restart with it lost its views and widgets until its own next start.

## [20.17.6] - 2026-12-13

### Fixed

- A mod's `setup` reads the session's metadata and color from its first line, after a reload too. It read `{}` there for seconds, so a mod that chose its behavior from the metadata at setup, such as totalrecall choosing its filter, chose wrong after every restart. A mod gets this once it bundles `@cmodjs/core` 20.17.6.
- `cmod task stop`, `cmod task start --from`, and a Board `wake=` label take the start of a session's id, as `cmod sessions` does. A short id stopped nothing, failed the fork, or labeled a thread that woke nobody.

## [20.17.5] - 2026-12-13

### Fixed

- `cmod ui` and `cmod terminal` take the start of a session's id, as `cmod sessions` does. With a short id they answered that no such session runs on the computer, even for a running session.

## [20.17.4] - 2026-12-13

### Fixed

- `mods.isLoaded` answers true for a mod that runs, even after the cmod plugin restarted alone while an update rewrote the plugin files. The cmod plugin now asks such a mod for its parts instead of answering false until the mod restarted, which kept a running mod's features off for over an hour.

## [20.17.3] - 2026-12-13

### Fixed

- A prompt from one running session to another goes through Claude Code's own channel between sessions again, so it arrives as one folded row that names its sender, and the cmod plugin draws that row with the sender agent's colored badge and icon. Since 20.0.0 every such prompt arrived as a `Prompt from the cmod plugin` row with the raw `Message <id> from <title> (<id>): …` line under it, which no plugin can restyle, because Claude Code never runs a plugin's hooks on a row its own prompt made. 20.17.2's redraw is gone, as it could not change that row. A note, a mail from outside a session, and a prompt Claude Code cannot route still reach the receiver through its own cmod plugin.

## [20.17.2] - 2026-12-13

### Fixed

- A message from another session draws as one line again, the sender's badge, its title, and the message, instead of a `Prompt from the cmod plugin` row and the raw `Message <id> from <title> (<id>): …` line. Claude Code skips the cmod plugin's own drawing of a row its own prompt made, and since 20.17.0 nothing drew the row again; cmod now draws it again as the message's turn starts.

## [20.17.1] - 2026-12-13

### Fixed

- An idle session asks cmod serve for news every 4 minutes instead of every 8 seconds. cmod serve holds the session's request open and answers it the moment a message comes, so nothing arrives later than before.
- cmod writes each rewrite and removal of a mod's service to that service's log, with the session that did it and why, so a service that restarts again and again shows its cause.

## [20.17.0] - 2026-12-13

### Added

- The Agent widget shows the agent a session runs as, such as `agent: cto`, as a badge in the agent's color, below the prompt. Move or hide it in cmod's Widgets in Settings.
- An agent's badge, in the Agent widget and on another session's message, shows the icon its definition names in `icon:`, as Cursor's agents and skills do, such as `icon: crown`.
- `Badge` takes `color`, any Claude Code color, for a label that names a kind rather than a status.

### Changed

- `Badge` draws as a pill filled with its color, with round caps where the terminal has a Nerd Font, as Herdr and GitHub draw labels.

### Fixed

- A widget that changes, such as a usage bar that polls, no longer repaints every message of the conversation in every session. cmod redraws only its widget rows, the Sidebar, and the turn rows that show a changed widget.

## [20.16.3] - 2026-12-13

### Fixed

- A widget whose mod is busy when cmod draws it again after a change no longer writes `The <widget> widget of <mod> drew nothing: <mod> did not answer in time` to the Log. cmod draws it at the next repaint instead, as it did before 20.16.0.

## [20.16.2] - 2026-12-13

### Fixed

- cmod serve asks herdr-core for the terminal of a running session once, instead of every 2 seconds a list ran, and finds the mail still waiting through an index instead of reading every mail each minute.

## [20.16.1] - 2026-12-13

### Fixed

- cmod serve reads one session's kept row and its waiting tasks when it shows that session, instead of every session's, which took most of its time while sessions worked, and finds a session's mail through indexes instead of reading every mail.

## [20.16.0] - 2026-12-13

### Fixed

- An idle session no longer repaints its whole conversation when a mod's widget tells it changed. cmod draws the widget again first and repaints only when the drawing differs, so a session with a long conversation and only cmod idles under 1% of a core.
- A change to a mod's state repaints Claude Code's rows only when one of the mod's styles read that value, instead of on every change of a mod that has a style. A mod gets this once it builds on `@cmodjs/core` 20.16.0.
- `cmod sessions start --fork` passes the arguments after `--` and `--disable-plugins` to the fork, as a start does.
- cmod serve reads the release and parent of every listed session in two queries per list instead of two per session, answers each poll with each message's text written once, checks a program's exit without running `ps`, and walks a process's parents with one `ps` run.

## [20.15.6] - 2026-12-13

### Fixed

- A session keeps its last reply after its plugins reload, through every status its reloaded cmod plugin tells until its next turn starts. 20.15.5 kept it only for the first status, and the next one, such as a context update, dropped it.

## [20.15.5] - 2026-12-13

### Fixed

- A session keeps its last reply through a `/reload-plugins` too. 20.15.4 kept it only when the cmod plugin reloaded between statuses, and the reload's own turn cleared it first.
- cmod serve hears a change to `plugins-changed` through `cmod/Store`, which every writer of it tells, instead of watching the whole cmod store folder, which cost each cmod serve one more file watch.

## [20.15.4] - 2026-12-13

### Fixed

- A session keeps its last reply in the browser app and `cmod sessions list` after its plugins reload, so an unread reply stays under Replied. cmod serve kept the reply only as long as the cmod plugin that told it, so every `/reload-plugins` moved each replied session to Idle with no reply.

## [20.15.3] - 2026-12-13

### Fixed

- A session's last reply lists as its first line's text with all of its markdown taken away too: list and task markers, bold, italic, code marks, links, table pipes, and code fences, beside the tags, quote marks, callout types, and heading marks 20.15.1 took away.

## [20.15.2] - 2026-12-13

### Fixed

- `cmod sessions reload-plugins` and `restart` of an idle session no longer fail with `The connection closed: the client left its poll`. The reload restarted the cmod plugin that was to answer, so the session reloaded and the command still failed. The cmod plugin now answers first, and the command prints `Session <id> runs /<command> now.`
- A file a mod's `fs.onChange` or `agents.onChange` watches that changes right after the watch starts is heard. cmod serve now answers the watch only once it has read the files under it, so a change in that moment no longer counted as a file it found at the start.

## [20.15.1] - 2026-12-13

### Fixed

- A session's last reply lists as plain text in the browser app, Herdr, and `cmod sessions list`: its first line without the tags, quote marks, callout type, or heading marks the reply draws with, so a reply that starts with `<mark>Shipped</mark>` lists as `Shipped`.

## [20.15.0] - 2026-12-13

### Fixed

- A cmod serve that stops after a newer one started no longer deletes the newer one's `serve.sock` and `serve.json`, which left every `cmod` command failing until the service restarted. Bun removes a server's socket path at its stop even after another server bound it, so cmod serve now binds its socket under its own name and renames it into place.
- `cmod check` counts only the copies of cmod that load in the mod's folder, so an older copy installed for another project no longer holds a release back. cmod serve's plugin check also leaves copies installed for one project alone.

### Added

- `cmod sessions list --device <name>` asks only that device's cmod serve, as `docker -H` asks one daemon, so an app lists this computer's sessions with no call to other devices.

## [20.14.0] - 2026-12-13

### Fixed

- The browser app draws a reply as the terminal does: callouts, inline tags such as `<del>` and `<ins>`, and every mod's markdown style. It drew every reply as plain markdown, so a callout showed `[!IMPORTANT]` and its tags as text.
- A view, page, or widget an app draws through `cmod/UI` draws its `Markdown` elements through the session's styles too, in the browser app, Herdr, and `cmod ui draw`.

### Added

- `cmod/UI` `markdown(session, text, { columns, surface, key })` draws a text through the session's markdown styles, for an app that shows replies.

## [20.13.0] - 2026-12-13

### Fixed

- An idle session no longer burns a fifth of a core. Every session polled each installed plugin's Skill folders through Claude Code twice a second, about 1,400 file calls a second, so 30 open sessions kept several cores busy and every session drew slowly. `skills.onChange` now hears Claude Code's own Skill changes, and one `cmod serve` follows every file a mod's `fs.onChange` or `agents.onChange` watches from the computer's file events. Measured on one Mac: an idle session with only cmod went from 24.5% to 0.7% of a core.
- `fs.onChange`, `agents.onChange`, and `skills.onChange` cost a session nothing while no file changes. A mod gets this once it updates to this `@cmodjs/core`.
- Inline tags draw styled in a callout's title and in a quote's source, so `> [!IMPORTANT] Ready at <del>11:00</del> <ins>12:00</ins>` no longer shows the tags as text.
- A change to the installed plugins checks which mods need a newer cmod once, in `cmod serve`, instead of every session running `cmod list` and `claude plugin list` at once.
- `cmod sessions wait --condition ended` returns within about a second of a Claude Code process that died, and `cmod sessions end` returns once its stop finished.
- `cmod sessions end` exits 0 once the session's process ended, and names each of its tasks on a device it no longer reaches as a warning, as `unreached` with `--json`.

### Added

- `cmod sessions start --disable-plugins` turns off every installed plugin but cmod and the `--plugin-dir` folders for that session, and arguments after `--` go to Claude Code, such as `-- --debug-file /tmp/probe.log`.
- A session that another session's process starts, through any command, becomes that session's task, found through the process's parents and its herdr-core terminal's parent.

### Changed

- `cmod sessions open` returns once herdr-core runs Claude Code, with the status `starting`, instead of waiting about 3 seconds for Claude Code to record itself. The process keeps that id once Claude Code records it.
- `cmod sessions import` records where the conversation's last compaction starts as it writes, so the first open on that computer reads no whole transcript.
- The test kit's `Button` draws its children in place of its label, as Claude Code does.
- A mod built on this `@cmodjs/core` needs cmod 20.13.0, whose `cmod serve` follows its file watches. `cmod check` writes the range.

## [20.12.0] - 2026-12-12

### Changed

- Opening a compacted session no longer reads its whole history. cmod follows each transcript as it grows, and once the session's process ends it moves the summarized rows aside in about 10 ms on a 129 MB transcript, by linking the transcript into `<session>/summarized/` and writing a new one from what the last compaction kept. So a session is already small before it is opened, or exported for a move to another computer.
- `cmod sessions open` looks for Claude Code's process every 100 ms until it starts, instead of waiting for the next change cmod hears, so it returns sooner after Claude Code records its process.

## [20.11.2] - 2026-12-12

### Fixed

- `cmod sessions release`, and the Restart of an app that runs it, stops a session that runs in a herdr-core terminal again. herdr-core removes such a terminal as its program ends and answers the kill with `was removed`, which cmod read as a failure.
- One release that fails no longer fails every later release until `cmod serve` restarts.

## [20.11.1] - 2026-12-12

### Fixed

- A resume moves the summarized rows of the transcript Claude Code opens, in the folder of the session's working directory. A session whose id also had an older transcript in another project folder kept its whole transcript, so `cmod sessions open`, `attach`, and `restart` read it all again.

## [20.11.0] - 2026-12-12

### Changed

- A compacted session that cmod resumes opens from its last compaction. Before Claude Code opens it, cmod moves the rows that compaction summarized into `summarized.jsonl` beside the transcript, so Claude Code reads only what that compaction kept, and `cmod sessions read`, `search`, `export`, and `start --fork` still hold the whole conversation.

## [20.10.0] - 2026-12-12

### Added

- A Board message carries files. `board.upload({ data, name })` stores a file of up to 4 MB and answers `{ id, name, type, size }`, a post, reply, task, or schedule carries up to 10 in `attachments`, and `board.download(id)` reads one back from whichever computer stored it. `cmod board post` and `reply` take `--attach <path>`, and `cmod board upload` and `cmod board download` do the same from a shell.
- A file draws where a message names it. `![alt](attachment:<id>)` or `[name](attachment:<id>)` alone on its line is the new `Attachment` markdown block, and the cmod plugin draws it there: a PNG as the picture, a text, code, or JSON file as its text, Markdown as Markdown, and Mermaid as a `mermaid` block that a diagram style draws. A mod styles `Attachment` to draw other types.

### Changed

- A Board post, reply, edit, label, or reaction that a person's press or typed command runs acts as the person, so a person's answer in a session's `wake` thread wakes that session. It acted as the session, which wakes nothing.
- `cmod harness claude-code` takes about a tenth of the CPU it took. It listed Claude Code's 8,000-entry session folder and stat'ed every finished subagent's transcript twice a second, and now lists the folder only when it changes and stats only transcripts written in the last minute.
- A session cmod starts in a herdr-core terminal takes the terminal with it when it ends, as `docker run --rm` does, so finished terminals no longer pile up.

### Fixed

- A long reply no longer freezes the session while mods style it. Each mod that styles markdown parsed the whole reply again on every redraw, about 100 to 300 ms for a 20,000-character reply, once another styling mod split it into blocks. Each mod now keeps every parse by its text, and a block a style leaves wholly to Claude Code goes back as one run with the text around it, so a style that draws nothing of its own costs what no style costs.
- A message another session sends reads as one row in the transcript: the sender's agent as a badge, its title, and the message's first line, as a peer message does. It drew as two lines, `Prompt from the cmod plugin` and `Message <id> from <sender>`.
- cmod sees every Claude Code process on Linux. It compared Claude Code's start time of a process, which Linux records as clock ticks since boot, with the time `ps` prints, so on Linux no session had a process: none was released, stopped, or shown as running.
- A session cmod starts that never registers, such as one stuck on a dialog, is stopped after 5 minutes, and the Log keeps its terminal's last screen. It ran until someone killed it.
- cmod's own tests no longer leave herdr-core daemons and test programs running after they end.
- A mod's `providers()` list, its provider listeners, its tells, and its read of the tasks it listens under wait while the cmod plugin is still starting, up to 30 seconds, instead of failing with `cmod is installing. Try again when it's ready.`, and a mod no longer logs a refused tell of its widgets, views, and pages, which the cmod plugin asks for at its start. A mod gets this once it builds on this core.

## [20.9.3] - 2026-12-11

### Fixed

- A session starts its mods faster. The cmod plugin read every mod's folders, records, services, and Log again each time a mod told its parts, about six times while a session started, even with Settings closed. It now reads them once at its start and again only while Settings shows. In a forked session the first prompt came about 5 seconds sooner.

## [20.9.2] - 2026-12-11

### Fixed

- A session `cmod sessions start --fork` started keeps its source's session values, such as the mode modes keeps. The cmod plugin found a fork's source only by matching its newest messages against each session's newest turn, which a fork cmod started could miss, so its mods started with none of the source's values. It now names the source the fork was started from first.
- `cmod sessions start --fork <session> --plugin-dir <folder>` loads each folder in the fork, as `cmod sessions start --plugin-dir` does, so a mod can be measured in a fork on its checkout. It takes no `--device`, because the folders are this computer's.

## [20.9.1] - 2026-12-11

### Fixed

- A forked session's mods keep its source's session values while the cmod plugin is still starting. A mod asked the cmod plugin for the fork's source once, and the cmod plugin refused while it started, so in a busy fork a mod such as modes started without the source's values. A mod now asks again every second while the cmod plugin starts, for a minute at most, as a client retries a 503.

## [20.9.0] - 2026-12-11

### Added

- `cmod check` and `cmod watch` check that Claude Code loads a mod's checkout as `cmod link` and `claude --plugin-dir` load it. A hooks module that imports a package by name passes in the release, whose bundle inlines the package, but Claude Code refuses it in a checkout, so a linked mod ran in no session while `cmod check` passed. `cmod check` now fails with Claude Code's reason, and `cmod watch` shows it as a failure in the sessions inside the checkout and in the Log, as it shows a checkout that does not build.

## [20.8.3] - 2026-12-11

### Fixed

- Every mod of a forked session loads its state in about a second. The cmod plugin found a fork's source by reading the newest turn of every session that ever ran, one stored value at a time, so on a computer with a thousand sessions each mod of a fork waited about a minute before its setup, and a slow mod held the fork's first mail for 90 seconds. Each session now keeps its newest turn as the name of a stored key, which one list of the keys finds.
- A fork raises `onTurnEnd` only for its own turns. A turn the source left open came over with the copy and ended when the fork's first turn started, so a mod that ends a session at its turn's end ended the fork before it answered.

## [20.8.2] - 2026-12-11

### Fixed

- A forked session's first mail waits for every mod of the session again. cmod serve delivers mail queued for a fork the moment the fork's cmod plugin connects, which came before the cmod plugin's setup set up its hold, so the mail went out at once and the fork answered it before its mods started. Mail that comes that early now waits for the cmod plugin's setup, then for every mod to start, as connections to a socket-activated service queue until it is ready.

## [20.8.1] - 2026-12-11

### Fixed

- A session's first mail waits for every mod the session loaded, even one whose hooks Claude Code loads seconds after the session starts. The cmod plugin asks such a mod every 2 seconds until it answers, starts, or fails, and gives the mail after 90 seconds at most, naming the mod that held it. Before, Claude Code's at-once answer for a mod not loaded yet counted as a mod that never would, so the mail went out without it.

## [20.8.0] - 2026-12-11

### Added

- `testMod` takes a `mail` option with mail `cmod serve` already holds, such as a reply another session sent, and `raise.beforeMail` keeps the arriving mail as the listener answered it, redirected with its `via` or refused with its `failure`, so a test reads a mod's routing from each session's `mail()`.

### Fixed

- A mod tells the cmod plugin it started only once the cmod plugin holds every listener its setup added, so a session's first prompt, such as the mail a fork starts on, runs every mod's `beforeSend`, `beforePrompt`, and `onTurnEnd`. Before, the start could reach the cmod plugin ahead of the mod's `before` listeners, and the mail went out without them.

## [20.7.0] - 2026-12-11

### Added

- `mod.js` exports the `Mail` type, the payload of `beforeMail`, `beforeSend`, and `onMail`, and what `Session.mail()` returns.

### Fixed

- A session cmod just started, such as a fork a `beforeMail` redirects mail to, no longer runs its first mail before its mods started. A mod whose hook ran past Claude Code's 10 s budget while it started now holds the mail until it starts, where only a mod whose hooks never loaded lets it through at once.
- In `testMod`, a mail the tested session sends passes the mod's own `beforeSend` first, so its `from`, `text`, and `type` answers reach the stored mail, and `Session.mail()` reads every mail whose `session`, `to`, `from`, or `sender` names the session, as in a live session.
- `cmod list` shows each plugin built into Claude Code as `built into Claude Code`, where it said its folder `undefined` was missing, and `cmod update` leaves those plugins to Claude Code's own updates, where it failed on each one.
- A session cmod starts in a herdr-core terminal no longer inherits cmod's program variables either.

## [20.6.1] - 2026-12-11

### Fixed

- A session cmod starts no longer inherits `CMOD_MOD`, `CMOD_PROGRAM`, `CMOD_DATA`, `CMOD_CACHE`, or the tailnet variables of `cmod serve`, so a process that session runs never reads cmod's program variables as its own.

## [20.6.0] - 2026-12-11

### Added

- `sessions.current.beforeSend(matcher?, listener)` sees each mail the mod's session sends, before cmod stores it: a mod's `send`, `cmod sessions send` run inside the session, and `SendMessage`. It answers nothing to send it as written, `{ text }` or `{ type }` to change it, `{ from }` to send it as another session, or `{ refuse }` to fail the send with that reason.
- A mail sent with another `from` keeps the session that wrote it as `sender`, and its bounces go there. Only the sending side reads `sender`. The recipient reads `from` alone, so a mod can keep one address with many sessions behind it.
- `Mail.to` names the session the sender addressed, which a redirect never changes.
- `session.mail({ id?, last? })` reads a session's mail: every mail it sent, received, or had redirected away, in any state.
- `beforeMail` answers `{ type }` too, so a mod delivers a prompt as a note, which starts no turn, or a note as a prompt.
- `tested.raise.beforeSend(mail)` raises `beforeSend` in a test, and a test's `session.mail()` reads the mail the mod sent.

### Fixed

- `SendMessage` to another session works again. cmod answered it with text where Claude Code takes SendMessage's own `{ success, message, msg_id }`, so every call failed, and the mail now carries the calling session as its sender.
- `SendMessage` to a session by the name Claude Code lists, `name [ref]`, reaches it as cmod mail. A name two running sessions share, or any SendMessage while cmod cannot list the sessions, goes to Claude Code's own delivery instead of failing or reaching the wrong session.
- Right after an update, sessions no longer log `Lock file is already being held` for `state.global` or for the check of mods that need a newer cmod. Setting `mod.state.global` to the value already stored, from this session or another, writes nothing, so 30 sessions that set the same value at once no longer fight over Claude Code's store lock.

## [20.5.0] - 2026-12-11

### Added

- A status badge in a reply is a rounded pill with the word's icon when your terminal has Nerd Font symbols, and a square chip without one. A badge draws code, keys, icons, bold, italic, strikethrough, links, and skills inside it, and code and keys keep their own chips there.
- A reply draws `<icon name="check"/>` as an icon, in Nerd Font or as a plain symbol, by name.
- A nested list in a reply draws its items as subitems behind tree lines, `├──` and `└──`.
- A table in a reply whose cells hold a badge, an icon, or a skill draws each cell as written, in Claude Code's own table shape.
- A skill a reply names, such as `/commit`, draws in the color Claude Code draws a typed skill in.
- Every code block in a reply has a header with a Copy button, and an Open button when it names a file.
- A test fakes `cmod serve`'s own Board with `{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods }` in `providers`: its methods answer the mod's `board` calls, and its `tell('Event', event)` reaches every `board.onEvent` listener.

### Changed

- An Evidence block in a reply draws its summary with badges, icons, and code.
- A fake provider in `testMod`'s `providers` gives only the methods the test needs, and a call to any other method fails as it would in a session.

## [20.4.0] - 2026-12-11

### Added

- A Board label filter takes `!key` for a thread that lacks the label, and `key!=a|b` for a thread whose label is none of those values or is missing, in `cmod board threads`, `tasks`, `tasks claim --ready`, `inbox`, and the `board` import. A mod that provides `cmod/Board` for its own channels gets the filter as written.

### Changed

- A mod built on `@cmodjs/core` 20.4.0 needs cmod 20.4.0, and `cmod check` writes `>=20.4.0`, because its `before` listeners await cmod calls only on the 20.3.0 cmod plugin and its negated label filters run only in the 20.4.0 `cmod serve`. Before, `cmod check` wrote `>=20.2.0`.

### Fixed

- A session reads `running` from the moment cmod hands it a prompt, at `sessions.start` or by mail, until a turn ends after that prompt. Before, a session still loading its start prompt read `ready` for 20 seconds or more, so `cmod sessions wait --condition ready` returned before the prompt's turn began.
- Mail a `beforeMail` listener redirects to a session it just started reaches that session once it is up. Before, a fork that was still starting read as ended, so the mail woke a second copy of it, which branched away and took the mail, and the fork's parent heard that it ended before it answered.
- A fork that is still starting reads the `metadata` `sessions.start` gave it.
- The test kit's fork that `sessions.start` started as an `agentType` reads that `agentType`, as a live fork does.
- A device linked through a program's `cmod/Devices` provider, such as anyhost's, drops the moment that program stops. Before, cmod serve kept the link until it listed the devices again, and every message it tried to send meanwhile added a `carried no message` warning to the Log, hundreds at each anyhost restart.

## [20.3.1] - 2026-12-11

### Fixed

- A session that held a Board task from before 20.0.0 no longer adds a `cmod serve missed a message` warning to the Log at each session list. `cmod serve` forgets such a task once, because its id names no thread of cmod's Board.

## [20.3.0] - 2026-12-11

### Added

- Every `before` listener may await any cmod call, `beforeToolCall`, `beforePrompt`, and `beforeTurnEnd` included, such as a provider's `ask`, `turn.messages()`, or `program(...).provider(name)`. Before, such a call failed with `cmod did not answer in time`, so a rule that checked an edit or a reply stopped checking. Esc, or a listener past its `timeoutMs`, aborts the listener's `signal`.
- Mail that reaches an idle session enters only once every mod the session loaded has started, or failed to, up to 90 seconds. A mod whose hooks module did not load holds no mail. Before, the first mail of a new fork could reach Claude before the fork's mods finished their setup.
- A Board event a program's `provide('cmod/Board')` tells reaches every `board.onEvent` listener.
- A mod's `session.update({ metadata })` tells a `metadata` Change, once `cmod serve` can read the new value, so another session follows a metadata change without polling.
- `cmod board read`, `tasks`, `inbox`, and `schedules` take `--cli-input-json <json>`, an object of the query's fields, such as `{"latest":true}`, so a program reads with any field, `--store` reads included.
- `new NotHeld(id, 'thread')` names what a provider does not hold, as `This provider holds no thread <id>.`

### Fixed

- A mod that styles reply blocks fits under Claude Code's 1 MB limit for a hooks file again. `cmod publish` and `cmod check` ship `@cmodjs/core`'s markdown reader and its other vendored libraries as their own files beside the bundle.
- A fork `sessions.start({ fork })` started keeps the `metadata` it was started with, and reads its `forkedFrom` and `agentType` at once.
- The test kit's `sessions.get` of a session `sessions.start` started reads its `agentType`.
- A read of a session the index was still reading for the first time, such as one `cmod serve`'s start reads, waits for the whole session. Before, it could answer only the first part after 2 seconds.
- A `beforePrompt` listener that awaits its program's `provider(name)` in the test kit answers. Before, it waited 60 seconds.

## [20.2.0] - 2026-12-11

### Added

- A mod that provides `cmod/Board` takes posts and tasks on its own channels, such as `board.post('inbox:review', ...)`. Before, a channel with a `:` was refused. A channel no mod provides refuses the write with `No mod named <mod> provides cmod/Board, so nothing holds <channel>.`
- A `beforeMail` listener and every `board` listener may await any cmod call, such as `sessions.get`, `sessions.start({ fork })`, or `board.post`. So a listener can fork a busy session and redirect its mail there with `{ session: fork.id }`. Before, every awaited call failed with `cmod did not answer in time`, because Claude Code skips cmod while cmod's own call to the mod runs. A listener of a before point Claude Code raises during a turn, such as `beforeToolCall`, still answers inside Claude Code's hook and cannot await a cmod call.
- `tested.raise.beforeMail({ text, from })` asks a mod's `beforeMail` listeners in a test.
- `sessions.current.invalidateOffers()` makes Claude Code ask `beforeOffer` again for the main agent and each running subagent. With `{ breakPromptCache: true }`, the new tool list reaches each agent at its next request, so a tool a mode switch refused leaves the list and ToolSearch at once. Without it, the change waits for the agent's next new thread or compaction.
- `cmod board read`, `tasks`, `inbox`, and `schedules` take `--store <folder> --device <id>` to read another computer's Board from its files, such as a copy of an offline computer's cmod store. The read fires no schedule and writes nothing.
- A program on this computer that answers `cmod/Sessions` `session(id)` decides which computer holds a session, so only that computer fires the session's Board schedules. A rejection other than `NotHeld` leaves the holder unknown, and the schedules wait. Before, a computer that woke with an old copy of a transcript fired the schedules too.

### Fixed

- `sessions.current.process` reads `running` inside `beforeMail` for the mail right behind a delivered prompt. Before, it read `null`.
- `sessions.current.agentType` reads the agent the session runs as from the mod's start, after `/reload-plugins` too. Before, it stayed undefined until a SessionStart that a reload never raises.
- A tool call `beforeOffer` refuses is refused with the mod's reason. Before, Claude Code 2.1.345 asked `beforeOffer` at the call too, so a refusal at the call read as a tool Claude Code could not find.
- Ctrl+C while cmod waits for a lock always ends with `Cancelled`. Before, a Ctrl+C that landed just before cmod checked the lock's holder failed with `The operation was aborted`.
- `cmod sessions read messages` reads mail Claude Code held until a turn ended. Claude Code 2.1.345 releases such a note as plain strings, which read as an empty message.
- `cmod sessions list` lists a session that started with a typed command, such as `/prompt-audit rules/`, and titles it with the command. Before, it left the session out.
- The Board deletes the `local.db` that cmod 19 left in `board/` in the cmod store.

## [20.1.0] - 2026-12-11

### Added

- A `ToolResult` holds each image Claude read in it, in `images`, and each tool a ToolSearch result loaded, in `loadedTools`. Before, a Read of a picture and a ToolSearch result both read as an empty `output`.

### Fixed

- A Board wake reaches the woken session as a prompt from the Board, not from the session that posted, so the agent answers in the thread with `cmod board reply` instead of mailing the poster.

## [20.0.0] - 2026-12-11

### Added

- cmod's own Board. `cmod serve` keeps every channel, thread, task, schedule, and inbox on each computer, in the cmod store, and a list reaches every computer `cmod serve` reaches, naming any that did not answer in `unreached`. A thread lives on the computer where it was posted, and a thread labeled `wake=<session>` moves with that session to each device it runs on. No Board server or token is needed.
- `board.schedule` takes `cron`, and `run` with `folder` posts what a command prints at each send. `board.schedules`, `board.cancelSchedule`, `board.pauseSchedule`, and `board.resumeSchedule` list and manage them, and `cmod board schedules` and `cmod board schedule cancel|pause|resume` do the same from a shell. A schedule skips a send while the session it wakes still has the last one queued.
- `board.onEvent` hears each Board event, and `board.beforePost` sees each post, reply, and edit its session makes before it lands, and answers `{ text }`, `{ labels }`, or `{ refuse }`.
- A program can provide a channel of its own to the Board with `provide('cmod/Board', { ... })`, with only the methods it holds.
- `sessions.current.beforeOffer` hears each tool, Skill, and agent type Claude Code is about to offer an agent, the main one or a subagent, and `{ refuse }` keeps it from that agent: out of its tool list, its Skill listing, or its agent listing, and a call or start of it is refused with the reason. A subagent's `owner.beforeOffer` hears that subagent's offers.
- A note a subagent sends back when it ends names that subagent: its `from` is `{ type: 'task', id }`, with the id its Agent call answered.
- `sessions.current.beforeMail` and `onMail` let a mod see, change, redirect, or refuse the mail that reaches its session. A `beforeMail` listener answers `{ text }`, `{ session }`, or `{ refuse }`, and `onMail` hears each step of the mail: stored, redirected, delivered, and bounced.
- `Mail` has a `via` list of the sessions a redirect left, and a redirect that would enter one of them bounces the mail with `mail <id> looped`.
- A session delivered a prompt counts as `running` before its turn starts, so the `beforeMail` listener of the mail right behind it reads `running`.
- Claude Code's `SendMessage` tool call to another session, by socket or title, becomes cmod mail, so `beforeMail` and `onMail` hear it and Claude Code prints no delivery notice.
- `cmod sessions wait <session> --notify` returns at once, and `cmod serve` mails the calling session when the condition is reached.

### Changed

- `provide(name, methods)` takes any subset of the interface's methods, so a provider implements only what it holds.

### Removed

- The `tools`, `agentTypes`, and `skills` lists of `session.update`, of a subagent's `owner.update`, of `sessions.start`, and of a `beforeSubagentStart` answer's `owner`, with `session.tools`, `session.agentTypes`, and `session.skills`. Write a `beforeOffer` listener that refuses what an agent may not use instead.
- `board.request` and the `cmod/BoardHost` interface. The Board is cmod's own, so no program hosts one for it. Threads posted to a hosted Board before 20.0.0 stay on that Board.

## [19.0.4] - 2026-12-11

### Fixed

- `sessions.start({ ..., parent: sessions.current.id })` starts a subagent of the current session again: its `beforeSubagentStart` listeners can refuse, retitle, or reprompt it first, and its `onSubagentStart` listeners and `subagents()` see it once it started. Since 19.0.0 such a start skipped both, which `startTask` had done.
- `cmod sessions start` in a folder reached through a symbolic link, such as a macOS temporary folder under `/var/folders`, starts the session. Before, cmod trusted the linked path while Claude Code asked about the real one, so the session waited on Claude Code's trust question that nobody saw.
- `cmod sessions wait`, `read`, and every other lookup find a session `cmod sessions start` just launched. Before, they answered `no session` until Claude Code recorded the session a few seconds later.
- `cmod check` reads the metadata only of the files the mod releases, so a test fixture outside `package.json` `"files"` whose frontmatter is not YAML no longer fails it.

## [19.0.3] - 2026-12-11

### Fixed

- `cmod publish` moves the release branch, the one `cmod update` and Claude Code install from, only after the GitHub release holds every file. A GitHub failure in the middle of a publish now leaves people on the previous version instead of one whose program cannot download, and running `cmod publish` again finishes the release.

## [19.0.2] - 2026-12-10

### Fixed

- `cmod update cmod` installs again. 19.0.1 reached the release branch, but GitHub failed to create its release, so its cmod program could not download. 19.0.2 carries every change of 19.0.1.

## [19.0.1] - 2026-12-10

### Fixed

- A Board task a session claimed completes with the session's last reply as its result. In 19.0.0 it completed with no result once the session ended, because cmod serve read the reply from the session's last turn, which an ended session no longer has.

## [19.0.0] - 2026-12-10

### Changed

- `sessions.start({ ..., task })` hands a session a Board task. `cmod serve` claims the task as the new session's Board profile before it launches the session, renews the claim while the session runs, completes the task with the session's last reply when it ends or answers, and fails it with the end reason otherwise. A claim Board refuses refuses the start with Board's error. `Session.task` reads that task as a Board thread. Write `sessions.start({ prompt, task: thread.id })` where you wrote `startTask`, and read the answer with `board`.
- A session another session starts is a subagent, as Claude Code names it. The `Task` type is `Subagent`, `TaskId` is `SubagentId`, `goal.tasks()` is `session.subagents()`, `session.task(id)` is `session.subagent(id)`, `onTaskStart`, `beforeTaskStart`, and `onTaskEnd` are `onSubagentStart`, `beforeSubagentStart`, and `onSubagentEnd`, `tested.startTask` is `tested.startSubagent`, and `cmod sessions read tasks` is `cmod sessions read subagents`. Every wire field name keeps its old spelling, so a released core and a released cmod plugin read the same data.
- `sessions.current.goal` is now `sessions.current.agents`. It has the same `on` and `before` methods and the same `beforeSessionStart`, and hears the main agent and every subagent of the session, with each payload's `task` naming the subagent. It has no `text()`, `tasks()`, or `update`. Write `sessions.current.agents.beforeToolCall(...)` where you wrote `sessions.current.goal.beforeToolCall(...)`.
- `cmod sessions read` and `cmod sessions search` take `--subagent <id>` where they took `--task <id>`. `--task` still works there. On `cmod sessions start`, `--task` is the Board task.
- `cmod serve` keeps its mail in the `queue` table of `mail.sqlite`, and a session's parent in `sessions.parent`, and migrates an existing `mail.sqlite` in place with every row kept. Released libraries and cmod plugins keep calling the wire methods they know.

### Removed

- `Session.goal`, `CurrentSession.goal` (now `CurrentSession.agents`), the `goalChange` event, and `cmod sessions update --goal`. A mod that kept a goal for a session keeps it in its own `state.session`, and a task's goal is the Board task's text.
- `Session.startTask`. Write `sessions.start({ prompt, title, cwd, model, effort, parent: sessions.current.id })` where you wrote `startTask({ ..., isBackground: true })`, `sessions.start({ prompt, title, parent, fork: { source, at } })` where you wrote `startTask({ ..., fork: true | { at } })`, and `sessions.start({ task })` for a Board task. The `cmod/Sessions` provider method `startTask` stays, because a program that provides `cmod/Sessions` implements it.
- `Session.mail()`. Read a session's mail with `cmod sessions read mail`, and message a session with `Session.send`.

## [18.1.1] - 2026-12-10

### Fixed

- A session reaches the Board anyhost hosts. cmod serve sent its requests there without the token anyhost gave it, so every call failed with `no_project`.

## [18.1.0] - 2026-12-10

### Added

- Every session has Vercel Board: threads in channels, tasks with owners and claims, and an inbox for each person and each session. A mod imports `board` from `mod.js`, whose methods take and answer Board's own JSON shapes and act as the calling session, so a post shows that session as its author, as the Board profile `session-<session id>`. No `board` method waits: `board.poll(query)` answers one page of events at once, and a session hears new ones through its `wake` label, so a hosted Board is never held open. `cmod board <command>` runs Board's own CLI against this computer's Board as the session `CLAUDE_CODE_SESSION_ID` names, as `cmod board post general "hello"` and `cmod board read general`. Label a thread `wake=<session id>` and that session gets a `<board-event>` note for each message posted in it. `cmod serve` keeps the Board in `board/` of the cmod store, and uses the Board at the `{ url, token }` a `cmod/BoardHost` provider answers instead, once one provides.
- A session's `process.jobs` lists its background work, each shell, Monitor, subagent, and workflow with its id, type, status, and description, as a shell's `jobs -l` does, from the list Claude Code gives at each turn's end. `cmod sessions list --running --json` shows them for every session, and `hasBackgroundWork` is `jobs.length > 0`.
- A `Prompt` holds its pasted `images`, each `{ mediaType, data }` or `{ path }`, as a Messages API user message holds its `image` blocks.
- A local command, such as `/effort` or `/rename`, and its output read as `Command` messages, with `name`, `args`, and `output`, never as a prompt from the person.
- A background subagent's notification `Note` keeps its whole report as `result`, beside its summary in `text`.
- `fs.find` answers each file's whole frontmatter as `data`, parsed from YAML with its lists and maps, as gray-matter's `data` does, so a mod reads keys of its own file format, such as a mode's `tools: [Edit, Write]`, with no YAML reader of its own.
- A session limited to some `skills` no longer lists the other Skills to Claude. The cmod plugin leaves them out of each Skill listing Claude Code sends the agent, as it already leaves out tools outside `tools`.

### Fixed
- On Linux, a session that runs in two Claude Code processes now shows the newer process's title and status. Before, cmod serve could keep the older process's record.

- `<del>`, `<ins>`, `<mark>`, and `<kbd>` around a code span inside a table cell draw in a reply. Before, the table showed the raw tags.
- A task's answer reaches its parent whole. Before, a long answer reached the parent cut to its first lines.
- A session `cmod sessions start` launches lists with its `parent` at once. Before, `cmod sessions list` showed `parent: null` for about 10 seconds, until Claude Code wrote the parent into the transcript, and anyhost filed the session in the person's inbox meanwhile.
- A `cmod sessions export` its caller cancels or leaves stops copying. Before, `cmod serve` never told the harness, which copied the whole session into a file nobody read. A method a program provides takes the call's `AbortSignal` as its last argument once it is wrapped in `cancellable`, as a VS Code method takes a `CancellationToken`.

## [18.0.7] - 2026-12-10

### Fixed

- A task that answered while its session still ran background work, such as a background shell, now wakes its parent with that answer when its session ends. Before, the answer waited for the background work, and an end before it, such as the idle release, woke the parent with `Its session ended before it answered.` The task keeps the answer it holds in `mail.sqlite`, so a `cmod serve` restart keeps it too.

## [18.0.6] - 2026-12-10

### Fixed

- `cmod sessions start --plugin-dir` on the cmod checkout no longer cuts every session of the computer off from `cmod serve`. The development session started a second `cmod serve`, which took the socket from the running one, so every `cmod sessions` command hung until it was restarted. A development session of the cmod plugin now uses the computer's `cmod serve`, as VS Code's Extension Development Host shares the running shared process.
- `cmod serve` exits with `another cmod serve already answers on <socket>` while one runs, and takes over only a socket no process answers on, such as one a killed `cmod serve` left.

## [18.0.5] - 2026-12-10

### Fixed

- A tool that `cmod sessions call-tool` or `Session.callTool` runs in a session can use `fs.find`, `providers`, `sessions`, and every other part of a mod that asks the cmod plugin. Before, each of those calls failed at once with `cmod did not answer in time, so Claude Code went on without it.`, because Claude Code counted it as the cmod plugin calling itself. The tool now runs as the session's main agent calls it, so the session's permission rules and every mod's tool listeners meet it, as they meet Claude's own call.

## [18.0.4] - 2026-12-10

### Fixed

- `cmod install`, `cmod update`, and `cmod setup` say that a running session loads the mod once you press Reload in its Plugins changed toast. Before, they said a running session starts it on its own, which it never did.
- A read of a session's messages, turns, contexts, tasks, or goal answers within 2 seconds while the conversation index is busy, such as during the rebuild after an update. It answers what the index holds, and the session's new lines are saved once the index is free. A session the index has not read yet still waits for its whole first read, so it never answers part of a session. Before, a read waited for the whole session to be indexed again, which took minutes for a long session after an update and ran a mod's `beforeTurnEnd` listener past Claude Code's 10 s hook budget.

## [18.0.3] - 2026-12-10

### Fixed

- `skills.onChange` and `agents.onChange` no longer stop with `fs.onChange watches at most 2000 files` when the Skill and agent folders hold many files. They watch only the files that define a Skill or an agent, each `SKILL.md` and each agent's `.md` file, and still run within seconds of a change.
- `beforePrompt` runs once for a message from another session, at its delivery. Claude Code raises the message again as it starts the turn, and cmod asked every mod a second time there, so a mod that rewrote the text rewrote it twice. A `title` it answers at the delivery still names the session.

## [18.0.2] - 2026-12-10

### Fixed

- A turn that a message from another session starts now fires `onPrompt` and `onTurnEnd` in the session's mods, and `cmod sessions read` lists that message as a prompt from the session that sent it, which opens its turn. Mods missed every turn a message started, and `beforePrompt` was the one listener that heard it. The conversation index rebuilds once after the update to read earlier messages again.
- A `cmod sessions start --plugin-dir` session builds its mod's program with the tools the person's login shell puts on PATH, such as Bun in `~/.bun/bin`. The build ran with the `cmod serve` service's PATH and failed with `command not found`. `cmod link`, `cmod watch`, and `cmod try` build the same way.

## [18.0.1] - 2026-12-10

### Fixed

- A message to a running session whose cmod plugin has not connected yet is accepted at once, while the conversation index rebuilds after an update. It waited minutes for the index to read the whole conversation first.

## [18.0.0] - 2026-12-10

### Added

- `cmod install <mod>@<version>` puts a named release of an installed mod back in every project, as `npm install <name>@<version>` does, and `cmod update <mod>` returns it to the newest.
- `cmod sessions start --plugin-dir <folder>` starts a session that loads the folder in place of its installed copy, and `cmod sessions restart --plugin-dir <folder>` restarts one that way, keeping its conversation. In that session alone, each program the folder declares runs as its own copy built from the folder, and `providers()` and `provider(name)` reach it, while every other session keeps the installed copy and nothing is installed.
- `tools.list()`, `agents.list()`, and `skills.list()` answer what the session has, each agent type and Skill with the file that defines it and the mod's own metadata from that file, and `onChange` on each runs when that list changes, as VS Code's `extensions.all` and `onDidChange` do.
- A mod decides which tools, agent types, and Skills each agent of a session may use: `session.update({ tools, agentTypes, skills })` for the main agent, `session.task(id).update(...)` for a task's agent, the same lists on `startTask`, and a `beforeTaskStart` answer for a task another mod starts, with `null` to allow everything again. Claude never sees a tool outside its agent's list, and a subagent of a type outside it, or a Skill outside it, is refused with a reason that names what is allowed. Claude Code still lists every Skill, and lists every agent type to a subagent, so those two are refused at the call.
- `fs.find` answers a Markdown file's `description` and `body` beside its `name`, so a mod reads a Skill or an agent in one call.

### Changed

- A mod's metadata is one JSON value per mod, kept under `metadata: <mod>:` in a file's frontmatter, `/// metadata` block, or `.meta` sidecar. `metadata.read` answers `Record<string, JsonValue>`, and `metadata.update(path, (entry) => next)` returns the new value, or `undefined` to remove it, instead of changing a map of strings in place. A `<mod>.<key>: text` line an older cmod wrote reads as a string value, and the mod's next update rewrites it in the new form.
- `metadata.update` reads the file again and runs `change` again when another writer changed it in between, up to 5 times, so two sessions never overwrite each other's values.

### Fixed

- `provider(name)` of a running program that never provides the interface rejects after 60 seconds, naming the program and its state, instead of waiting for good.
- An action on a session that started in the last 20 seconds, such as `cmod sessions call-tool` right after `cmod sessions start`, waits for the session's cmod plugin to reach `cmod serve` instead of failing with `no cmod plugin in it reaches cmod serve`.
- `cmod sessions restart --plugin-dir` refuses a session another computer holds before it ends anything, because the folders are on this computer.
- A prompt the person types while Claude works now reads as their Prompt in `cmod sessions read messages` and `sessions.current.messages()`, where Claude Code's `queued_command` row left it out, and the conversation index rebuilds once on each computer to add the ones it missed.
- A resumed session no longer lists background work, or `running` tasks, for the background agents of its earlier Claude Code, which ended with that process. Each one Claude Code no longer runs ends as `killed` when the session resumes, and a task that `cmod serve` ends now carries how it ended in its `taskEnd`.
- `cmod sessions export` of a large session no longer fails with `passed its 30 s deadline` and waits until the export ends, and the Claude Code harness copies the files with asynchronous reads and writes, so `cmod serve` still lists, stops, and hears changes for every other session while one exports.

## [17.2.1] - 2026-12-10

### Fixed
- A session that a branch copied no longer lists that branch as the session it was forked from. The branch kept the original's oldest row, so the index took the copy for the original, and two sessions each named the other as their source. A session's `forkedFrom` now names only the session it copied, and the conversation index rebuilds once on each computer to correct the sessions it already holds.

## [17.2.0] - 2026-12-09

### Added
- `cmod harness fake`, a `cmod/Harness` provider for the harness `fake` that keeps each session as `harness-fake/<native>.json` in the cmod store, so a test of `cmod serve` or an app on its sessions scripts a session by writing that file and needs no Claude Code. `cmod serve` runs one adapter for each name in the new `CMOD_HARNESSES`, a comma-separated list that is `claude-code` by default, as `dockerd --add-runtime` adds a runtime, and prints its address once every one provides. `core/docs/testing.md` shows how to test against `cmod serve` with the fake.

## [17.1.0] - 2026-12-09

### Added
- `cmod sessions export <session> --output <file> [--since <cursor>] [--json]`, `cmod sessions import <file>... [--cwd <folder>] [--id <session>] [--title <title>] [--json]`, and `cmod sessions read <part> <session> --exports <file>...` move a session between computers as `docker export` and `docker import` move a container, so an app such as anyhost names a session and a file and never a harness's files. `cmod serve` picks the harness: the one that runs the session for an export, and the one the file's header names for an import and a read. `--since <cursor>` writes only the bytes appended since the export that printed the cursor, the whole of each other file that changed, and each file that went away as a removal that an import deletes, and an export never pauses a running session, so it is cheap to run every few seconds. An import puts the session under this computer's home, `--cwd`, and Claude Code folder, rewrites every path in it to match, and indexes it before it answers, so `cmod sessions open` and `cmod sessions read messages <session>` find it at once. `import --id <session> --title <title>` places the files under a new session id and names it, with no launch, for a conflicted copy of a session. `cmod/Sessions` has `export(session, { path, since? })` and `import({ paths, cwd?, id?, title? })`, and `read` takes `exports`.
- A Claude Code export holds every file the session owns: its transcript and subagent files, its file history, session environment, and tasks, each plan and pasted text its transcripts name, its lines of `history.jsonl`, and its cmod goal.

### Changed
- The export file is format `cmod-export` version 2. Its first line names the `harness` and the exporting computer's `roots`, and a version 1 file is refused.
- A `cmod/Harness` provider answers `exportSession(native, { path, since? })`, `importSession({ paths, cwd?, native?, title? })`, and `readExports(exports, part, options)`, and `snapshot` is gone.

## [17.0.0] - 2026-12-09

### Added
- `Session.wait({ condition, heldMs, timeoutMs })` and `cmod sessions wait <session> [--condition <status>[,<status>]] [--held <duration>] [--timeout <duration>] [--json]` resolve once a session's process reaches a status, or ends, as `docker wait` does, so an app that moves a session once it settles idle polls nothing. `condition` takes any `process.status` or `ended`, and is `ended` by default.
- `Session.end({ message })` and `cmod sessions end --message <text>` keep the text in the session's `end` as `message`, and once the process ended write it to the terminal the process ran in, when that terminal still exists, so the person who looks at the terminal sees why it closed. The `cmod/Sessions` `end` input is `{ message? } | null`, so a caller that sends `null` works as before. The test kit lists each end in `shown.ended`.
- `cmod sessions current [--json]` prints the id of the session that runs it, and with `--json` that session's data, and outside a session it fails with a plain sentence. A `cmod/Harness` provider answers `list()` with the processes it runs, `HarnessRunning`, and tells a `running` `Change`, so `cmod serve` reads no harness's files and a provider of any harness shows its sessions as running.

### Changed
- BREAKING: a mod's `Session` is the same for every harness. `HarnessName`, `Harnesses`, and `ClaudeCodeSession` are gone, `Session` is `SessionCore & { native }`, and `effort`, `contextPercent`, `reloadPlugins()`, and `reloadSkills()` are on every session, where a harness that cannot reload refuses with an error naming it. Instead of `session.settings`, read `session.effort`, and pass every other launch field to `startTask` in `options`, as `options: { compactAt: '300000' }`, and `startTask` takes no `name`. Instead of `session.transcriptPath`, a mod in a session reads `$.session.info()` through its own Claude Code, and `cmod/Sessions` data no longer carries `transcriptPath`, `settings`, `status`, or `statusSince`: read `process.status` and `process.statusSince`, where `busy` is `running`, `idle` is `ready`, and `shell` is `running` with `hasBackgroundWork`.

### Fixed
- A prompt sent to a session while a `cmod sessions release` check is in flight keeps the session, where the check could still stop it.

## [16.13.0] - 2026-12-09

### Added
- A reply's `<details><summary>Evidence</summary> … </details>` draws as one closed line `▸ Evidence` that opens to its Markdown body when pressed and closes when pressed again, as GitHub draws it, and `<details open>` starts open. The browser app draws a real `<details>`. A mod styles it with the new `Details` block kind.

## [16.12.2] - 2026-12-09

### Fixed
- A `cmod` command a mod runs that its session's end, a closed terminal, or a shutdown stops with SIGTERM, SIGHUP, or SIGINT goes to the Log as a warning and shows no toast, where it read as an error. A command something kills with SIGKILL stays an error.

## [16.12.1] - 2026-12-09

### Fixed
- A session no cmod plugin registered now records its `end` too, as when the release policy releases it or `cmod sessions end` stops it, where it read no end before.
- A setup, teardown, or `cmod try` cancelled with ctrl+c always prints why it stopped, where a loaded computer could end it before the line was written.

## [16.12.0] - 2026-12-09

### Fixed
- Ending or releasing a session no longer reads as the person quitting it. cmod stops the session's Claude Code with SIGTERM where it typed `/exit` before, so a mod's `onSessionEnd` hears reason `exit` only when the person quits with `/exit`, ctrl+c, or ctrl+d, and `other` when cmod ends or releases the session.
- `cmod sessions end` now ends a running session whose cmod plugin does not reach cmod serve, where it refused before.
- `cmod sessions end` and `cmod sessions release` stop every copy of a session Claude Code runs in two processes, where they stopped one.

### Added
- A session that runs nowhere reads its `end`: `reason` (`quit`, `end`, `release`, `idle`, `lost`, or `shutdown`), `at`, `by`, `exitCode`, and `signal`, in `cmod sessions read` and `cmod sessions list --json`. cmod records it before it stops the process, so no later event rewrites it, and a restart reopens only a `shutdown` session.
- A child whose process went away while cmod serve ran wakes its parent with the task status `lost`, and a message to it resumes the task.

### Changed
- The cmod plugin's `end` types no `/exit`. It asks cmod serve to stop the session, and reports the failure when cmod serve stops no process. `cmod task stop` asks cmod serve too.
- cmod serve keeps the row of a session that ended, with its `end`, and only `delete` removes it.

## [16.11.1] - 2026-12-09

### Fixed
- Listing, reading, or attaching to sessions no longer fails with `ENOENT` when a session's Claude Code record goes away with its process while cmod reads the records, as when a session is released.

## [16.11.0] - 2026-12-09

### Added
- A session cmod did not open sleeps by the release policy kept for it with `cmod sessions update <id> --release`, as a session cmod opened does. The global policy still never ends a session a person started.

### Fixed
- Sessions cmod opens at the same moment each stay cmod's to release. Before, the claims raced, one open could fail outright, and the others read `isOwned: false` and never slept.
- A session cmod opened stays cmod's while Claude Code's record of it is missing for a moment.
- `cmod sessions end` on a session whose last turn was stopped with Esc ends it at once. Before, it waited for a turn that had already ended.

## [16.10.2] - 2026-12-09

### Fixed
- A message to a task whose session ended starts the task's next round with no `[ended]` wake to its parent while the session resumes, and the session carries `restore` until it runs again, so no app starts a second copy.

## [16.10.1] - 2026-12-09

### Fixed
- A task whose parent ended while the task's turn ran still answers when that turn ends, and its answer waits for the parent's return. Before, the answer reached the parent only after the task reopened.

## [16.10.0] - 2026-12-09

### Added
- After a computer restarts, cmod serve brings back every session that was open on it, parents and tasks alike. An idle session reopens idle, and a session whose turn the restart cut goes on with that turn. A session ends only when someone ends it: cmod's end, release, or delete, or the person leaving it in Claude Code.
- A session that cmod will bring back has no process and carries `restore`, which says whether it continues a cut turn and which parent a paused task waits for, so an app never starts a second copy of it.

### Changed
- Ending a session pauses the tasks it started instead of stopping them, and the session's return brings them back, a cut turn continued. Deleting the ended session still ends its tasks for good.

## [16.9.1] - 2026-12-09

### Fixed
- A task that started a task of its own waits for that task's wake to reach it before it reports, so its parent hears its real answer instead of the reply it gave before its own task answered.
- Ending a session ends every task it started that still has a running session, an answered or failed one included. Before, an answered task's Claude Code kept running after its parent ended.

## [16.9.0] - 2026-12-09

### Added
- A background session wakes the session that started it only once its own background work and tasks end, so a parent hears the finished answer instead of a progress report.
- Tasks that finish while a wake still waits reach the parent as one message.
- A message to a finished task starts a new round, which wakes the parent again with its answer. A second answer in the same round wakes nothing new.
- Reading a finished task's answer with `cmod sessions read messages <id>` from the session that started it cancels its waiting wake.
- Ending a session with `cmod sessions end` ends every task it still runs, on any device, and ending a task's session wakes no one.
- A task's session runs in the permission mode of the session that started it, never a broader one.
- A task's session starts with a note saying its last reply goes to the session that started it, and that it starts no tasks unless its task says to.
- The /cmod:sessions Skill says to wait for a task's wake and never poll it.

## [16.8.1] - 2026-12-09

### Fixed
- A background task started on another device from a session that still runs a cmod plugin before 16.8.0 now wakes that session with its answer. Before, that device's `cmod serve` kept no task for it, and the session never heard back.
- Mail to a session that runs on another device is delivered when `cmod serve` on this computer does not know the session. Before, it stayed queued for good.
- A task that answers before its parent's `cmod serve` starts to follow it still wakes the parent.

## [16.8.0] - 2026-12-09

### Added
- A background task wakes the session that started it whenever it stops: when it answers, asks the person something, fails, or ends. The wake reads `Task <id> (<title>) [<status>]:` and then the answer, the question, or the error, cut at 16 KB, and a `Mail`'s new `task` field names the task it wakes about. A wake waits in `cmod serve` until the session takes it, however long that takes, so a session that was busy, closed, or on a dropped connection still gets every one.

### Changed
- `cmod serve` keeps every background task and follows its session, on this computer or another device, instead of each session's cmod plugin. A task on another device keeps its status through a restart of either `cmod serve` or a lost link, and its parent hears the end it missed once the link is back. `cmod sessions read tasks` lists the tasks `cmod serve` keeps, with their status.
- `startTask` with `isBackground` starts through `cmod serve`, as `cmod sessions start` does. A device no provider serves rejects with `No cmod serve on <device> starts sessions, so the session did not start.`

## [16.7.0] - 2026-12-09

### Changed
- `cmod serve` keeps each session's release policy on the computer that runs it, and `Session.update({ release })` and `cmod sessions update --release` no longer write it into the session's transcript. A policy set before this version is dropped once, so the session falls back to the global policy until it is set again.

### Fixed
- `Session.update({ release })` now works for a session whose Claude Code still runs an older cmod plugin. Before, that plugin refused it with `update takes title, color, and metadata, not release.`, so most per-session policies never applied.

## [16.6.2] - 2026-12-09

### Fixed

- Starting a session, and reading or acting on one on this computer, never waits on another device. Before, cmod listed every linked device first and waited up to 30 seconds for one it could not reach, so an app showed "Starting Claude Code…" while a plain `claude` started at once. A list across devices now skips a device not yet reached, as T3 Code skips an environment that is down.

## [16.6.1] - 2026-12-08

### Fixed

- `cmod sessions start --fork <session> --device <name>` takes `--cwd` and `--harness`, so a session in a folder the other device lacks forks onto it. Before, a fork refused both, and its start failed on that device for want of the source's folder.

## [16.6.0] - 2026-12-08

### Added

- A fork onto another device, `cmod sessions start --fork <session> --device <name>` or `startTask({ fork: true, device })`, starts a fresh session there whose first prompt carries the source's prompts and replies as text, as T3 Code's thread move does, so the source's device can be off. The history keeps the newest prompt, the newest reply, the first prompt, and then the newest messages up to 100,000 bytes, and says how many it left out. The copy runs in the source's folder and model unless the fork names its own, and the new session is `forkedFrom` the source. A fork on the source's own device still copies the conversation as `claude --resume --fork-session` does.

## [16.5.0] - 2026-12-08

### Added

- `sessions.start` and `cmod sessions start` outside Claude Code take no prompt and no title, and open an empty Claude Code that names itself from the person's first prompt.
- `sessions.start` takes `parent`, and `cmod sessions start` takes `--parent <session>`, so a session an app starts on any device for an agent belongs to that agent and mails it every answer.
- `sessions.start` takes `id`, and `cmod sessions start` takes `--id <session>`, so a caller that records the id before the start can retry it. A start whose id already runs or has a conversation answers that session and starts no second one.
- `cmod sessions start --attach` outside Claude Code starts a session and attaches the terminal to it, as `docker start --attach` does. A terminal app whose `claude` command runs it, such as Herdr, gets a session cmod releases after it idles and opens again in the same tab on a key, an open, or a message.
- `cmod sessions attach` labels its herdr-core terminal with the session, so Herdr's dock shows that session's views while the terminal is focused, on this machine or another.

## [16.4.0] - 2026-12-08

### Changed

- A background session sends every answer to the session that started it, not only its first. Its answer to a follow-up, from that session, another session, or the person typing in it, reaches the starting session as the first answer does. The first answer still ends the task.

## [16.3.0] - 2026-12-08

### Added

- `sessions.start({ title, prompt })` starts a session that no session owns and answers it. `cwd` picks its folder, the session's project by default, `device` the device it runs on, and `harness`, `model`, and the harness's settings how it runs. cmod releases its Claude Code once it idles. A `cmod/Sessions` provider answers the new method `start(task)` with the started session.
- `cmod sessions start` outside Claude Code starts a session of its own in `--cwd` or the folder the command runs in, on `--device` or this computer. Before, it refused to start anything outside a session.
- A session cmod starts in a folder Claude Code has never trusted starts at once. The Claude Code harness marks the folder trusted in Claude Code's `.claude.json`, unless it or a folder above it already is. Before, the session stopped on Claude Code's trust question in a terminal nobody watched.
- `cmod ui show <session> <client> --visible`, and `show(session, client, [], { isVisible: true })` on `cmod/UI`, say an app shows the session's screen with no view or page, such as a terminal tab, so cmod holds off releasing its Claude Code.

### Fixed

- A running session cmod did not open, such as one a person started in a Herdr tab, names its herdr-core terminal as its process's `runner`, so an app can attach to it. Before, only a session cmod started named its terminal.

## [16.2.1] - 2026-12-08

### Fixed

- `session.subscribe()` on a session that runs on another of your devices yields its changes as they happen. Before, it yielded the snapshot and the missed changes, then nothing, because it listened only to this computer's `cmod serve`.

## [16.2.0] - 2026-12-08

### Added

- `session.subscribe({ after })` yields a session's changes as one ordered stream an app resumes after a reconnect: a `snapshot` event of the session, then a `change` event for each `part` that changes, each with a `sequence`. `cmod serve` keeps the last 256 changes of each session, so an `after` it still holds replays only what the app missed, and any other `after` yields a new snapshot. `SessionEvent`, `SessionPart`, and `Sequence` come from `mod.js`, and the test kit answers `subscribe` with the snapshot.
- `cmod sessions attach <session>` is the program a pane runs for a session's whole life. It runs `hc attach` on the terminal of the session's process, and once cmod releases that process it draws the session's title and last reply, so the pane keeps the session. Enter, a message, or another app's `open` starts the process again and attaches to its new terminal, and ctrl+`\` detaches with the process still running.
- A `cmod/Sessions` provider's `Change` carries `sequence`, and the provider answers the new method `subscribe(session, after?)` with `{ sequence, changes }` or `{ sequence, snapshot, changes: [] }`.

### Fixed

- The browser app shows a new reply in a session another program provides even when the reply lands while the page still registers its listener. Before, that reply stayed off the page until something else about the session changed.

## [16.1.0] - 2026-12-08

### Added

- `cmod serve` ends the Claude Code process of a session it opened once the session has waited idle for `releaseIdleAfter` (2m), and starts it again when someone opens or messages the session. It never ends a `claude` a person started in a terminal, a process that runs a turn or waits on a dialog, one an app showed within `releaseHoldWhileShown` (90s), or one with background work for longer than `releaseMaxBackgroundHold` (4h). Set the three options in `/config` or with `cmod options set cmod releaseIdleAfter never`, each a duration such as `30s`, `5m`, or `24h`, with `never` for the first and `off` for the second.
- `session.open()` answers a session's live process, and resumes one that ended with its model and settings. `session.release()` ends the process of a session cmod opened the next time it is `ready`, and a prompt sent before then cancels it. `cmod sessions open <session>` and `cmod sessions release <session>` run them.
- `session.update({ release })` keeps a release policy for one session as milliseconds, and `null` removes it. `session.releasePolicy` is the global policy with that session's own fields over it. `cmod sessions update --release '{"idleAfterMs":"never"}'` sets it, and `cmod sessions list --json` shows it as `release`.
- `session.process` gains `id`, a `ProcessId` of `<pid>@<startedAt>`, `runner`, which says whether the process runs in a terminal or detached, and `isOwned`, true for a process cmod opened. `ReleasePolicy`, `ProcessRunner`, and `ProcessId` come from `mod.js`. A `cmod/Sessions` provider's `SessionData` gains `process.id`, `process.runner`, `process.isOwned`, and `release`, and the provider takes the `open` and `release` actions.

### Fixed

- The browser app moves a session to Replied once its turn ends, even when no cmod plugin holds the session and its open conversation read the reply first. Before, its row kept No reply yet until something else about the session changed.

## [16.0.0] - 2026-12-07

### Changed

- A session names its harness through `native`, a `HarnessRef` of `{ harness, id }`, in place of `harness`: read `session.native.harness` for `session.harness`. `native.id` is the harness's own id for the session, a `NativeId` that `mod.js` exports, equal to the session's `id` for every Claude Code session.
- A `cmod/Harness` provider names each session by its own id: `Change` carries `harness` and `native`, a launch intent names `native`, and `exportSession`, `importSession`, and `snapshot` take and answer `native`. `cmod serve` turns each into the session's id, so a harness that picks its own ids, such as one started detached, keeps them.
- A session answers what its process does in one set of words for every harness: `session.process` holds `pid`, `startedAt`, `status`, `statusSince`, and `hasBackgroundWork`, and `status` is `starting`, `ready`, `running`, `waiting`, `stopped`, or `error`. Read `session.process?.status === 'running'` for `session.status === 'busy'`, `'ready'` for `'idle'`, and `'waiting'` for `'waiting'`. `session.status` and `session.statusSince` are gone. A Claude Code session whose turn ended while a command still runs in its terminal reads `ready` with `hasBackgroundWork: true`, where it read `shell`. `hasBackgroundWork` is also true while one of the session's background tasks is open. `ProcessStatus` and `SessionProcess` come from `mod.js`.
- A session carries only the members its harness has. `transcriptPath`, `contextPercent`, `reloadPlugins`, and `reloadSkills` belong to a Claude Code session, typed as `ClaudeCodeSession`, and `Session` is the union of `Session<H>` over every `Harnesses` entry, `HarnessName` names them, so a mod that knows only Claude Code compiles as before. A `Harnesses` entry is now `{ settings, session }`, and `startTask` takes `Harnesses[H]['settings']`.
- A session keeps the settings it was launched with: `session.settings` holds the `effort`, `compactAt`, `agentType`, and `isBackground` that `startTask` or `cmod sessions start` gave it, and is `{}` for a session nobody launched through cmod.
- A `cmod/Sessions` provider's `SessionData` gains `process.status`, `process.statusSince`, `process.hasBackgroundWork`, and `settings`, and keeps `status` and `statusSince` in Claude Code's words. A provider that sends no `process.status` has it read from `status`.

## [14.0.1] - 2026-12-07

### Fixed

- A prompt to a running session that Claude Code's own messaging refuses as ended reaches it through cmod with no warning in the Log. Each such prompt logged `cmod serve missed a message between sessions, programs, and devices`, hundreds a day.

## [14.0.0] - 2026-12-07

### Changed

- Every id is its own type: `SessionId`, `MessageId`, `TaskId`, `AgentId`, `DeviceId`, `HarnessId`, and `MailId`, exported from `mod.js`. A session's, message's, task's, and device's `id`, and a message's `session`, `turn`, and `task`, carry them, so passing a message id where a session id belongs fails to compile. `sessions.get` takes a `SessionId`: write `sessions.get(SessionId.parse(id))` for an id from outside cmod, such as a command's argument. Each `parse` throws on a value that is not 1 to 128 characters with no spaces, and `is` checks one. In a test, build an expected id with `parse`, as `SessionId.parse('s1')`.
- cmod checks every id where it enters: Claude Code's hook input, each call to `cmod serve`, the conversation index, transcript file names, and each `cmod sessions` argument, so a malformed id fails there with its value named, instead of deep in a read.

## [13.2.1] - 2026-12-07

### Fixed

- `cmod sessions list` answers at once while `cmod serve` indexes. After the update to 13.2.0, the index rebuild held every list, read, and `cmod sessions send` for minutes, because the worker that answers them also wrote to the index and waited on the rebuild's lock. Lists, reads, and searches now only read, every write goes through the indexing worker, and a full index pass runs in short steps, so a read waits at most for one session's indexing.

## [13.2.0] - 2026-12-07

### Changed

- The conversation index keeps each week's messages in a file of its own, `history/<device>/<yyyy>-W<ww>.sqlite` in the cmod store, beside `history.sqlite`, which now holds the sessions, turns, contexts, and tasks. Each week holds every message's searchable text and a compressed copy of the message without tool output, so a later cmod can read a session whose transcript is on another computer. The first start of this cmod rebuilds the index, and search finds the newest sessions first while it fills in.
- A newer cmod that changes how it reads a transcript reads each session again in the background, and a session someone reads before that is read again at once.

### Fixed

- `cmod sessions` no longer fails now and then with `database is locked` while `cmod serve` indexes a session.
- A session that ended and wakes on a message resumes with the model and agent type it last ran with. It resumed with Claude Code's default model and no agent.

## [13.1.1] - 2026-12-07

### Fixed

- A new session's transcript reaches `cmod sessions list` and `search` even when macOS drops the file event for its new project folder. `cmod serve` now also checks the projects folder for new transcripts, every 400 ms in the minute after a change and every 30 s after, as it already checked each running session's transcript.
- `cmod sessions follow --running` prints every row of a session that was not running when it started. A session that started in the same millisecond as `follow` counted as already running, so `follow` printed nothing of it.
- A message from a session whose Claude Code cannot send it, such as one running an agent type without the SendMessage tool, no longer logs a warning for each message. cmod hands it to the receiving session itself, as before.

## [13.1.0] - 2026-12-07

### Added

- A session started by running `claude` from another session's shell, such as a `claude -p` an agent runs to test something, names that session as its `parent`. So an app lists it under the agent that ran it, not among the person's own sessions. A `claude` the person runs in a terminal still has no parent.

## [13.0.5] - 2026-12-07

### Fixed

- A person who turned Claude Code's agent list off with `disableAgentView` no longer gets a Log error each time a session's tasks are listed. A background task then lists without the status that list gave.

## [13.0.4] - 2026-12-07

### Fixed

- `cmod sessions end` stops a session that just started. Its cmod plugin now names its session when it asks `cmod serve` to stop it, so the stop no longer fails when Claude Code restarted the plugin, or its connection reconnected, between its registration and the end. Before, `end` fell back to typing `/exit`, which waits behind any dialog the session shows.

## [13.0.3] - 2026-12-07

### Fixed

- A session cmod starts or wakes runs with the environment the person's login shell sets, on every computer. A start on another device runs from that device's `cmod serve` service, whose environment holds no profile, and herdr-core runs a terminal's program in its own environment. So on a server where the shell profile sets `IS_SANDBOX=1` for root, Claude Code refused to start in bypass mode and the task never ran.

## [13.0.2] - 2026-12-07

### Fixed

- `cmod sessions start --device <device>` starts the session through that device's `cmod serve`. Before, another program on the device that also provides `cmod/Sessions`, such as anyhost, could take the start, answer with an id, and start nothing.
- An ended session's title or metadata update reaches `cmod sessions list` and search at once, even when the computer drops file events.

## [13.0.1] - 2026-12-07

### Fixed

- `cmod sessions start`, `--fork`, and `cmod sessions harnesses` reach Claude Code again on a computer where `cmod serve` runs as a service. 13.0.0 closed the claude-code adapter's connection whenever a call reached it between two of its polls, so it listed no harness and started nothing.

## [13.0.0] - 2026-12-07

### Added

- A harness is a program of its own that provides the `cmod/Harness` interface: `capabilities`, `launch`, `fork`, `exportSession`, `importSession`, `snapshot`, and a `Change` for each session it discovers, writes, changes status, or ends. `cmod serve` runs `cmod harness claude-code` for Claude Code, and starts, forks, and wakes every session of every harness through it. See "Harnesses" in the sessions docs.
- Every harness takes `model`, `effort`, and `agentType` when a session starts, so an app that starts agents through `cmod sessions start` or `startTask` picks the model of each one.

### Changed

- A program that runs sessions of another harness, such as Codex, provides `cmod/Harness` instead of answering `cmod/Sessions` `startTask` and `harnesses`. `cmod/Sessions` no longer has `harnesses`, and `sessions.harnesses()` and `cmod sessions harnesses` list the harness of each `cmod/Harness` provider on this computer.
- A fork answers the same task a start does, with `forkedFrom`, `model`, and `agentType`.

### Fixed

- `cmod program --service` fails for a program that exits after a few seconds at every restart, where it could count a restarted copy as started.
- `cmod serve` takes a transcript that was deleted out of `cmod sessions list` and `search` within seconds, where it waited for the next 5-minute sweep.

## [12.0.0] - 2026-12-07

### Changed

- A fork is a parameter of starting a task. `Session.fork(args)` is gone: call `session.startTask({ ...args, fork: true })`, or `fork: { at: '<message uuid>' }` to fork at a message. A fork runs in its source's folder, harness, and device, so it takes no `cwd`, `harness`, or `device`.
- `cmod sessions fork <prompt> --session <id>` is now `cmod sessions start <prompt> --fork <id>`, with `--at <message>` to fork at a message. `cmod sessions start` takes `--effort` beside `--model` and `--agent-type`.
- A send's receipt says `isConnected`, whether the session's cmod plugin was connected to `cmod serve` when the mail was stored, where it said `isHeld`.

### Fixed

- One session runs in one Claude Code process. Claude Code can resume a session that already runs in another process, and the two processes then wrote one conversation. The later process now moves itself to a fork of the session with `/branch`, and a toast names the session, the process that keeps it, and the fork.

## [11.2.0] - 2026-12-07

### Added

- A running session tells when its status last changed, as `statusSince`, and which process runs it, as `process` with its `pid` and start time. `sessions.list()`, `cmod sessions list --json`, and every `cmod/Sessions` answer carry both, so an app shows how long a session has waited or worked and acts on its process without reading Claude Code's own files. A sessions provider may leave both out.

## [11.1.1] - 2026-12-06

### Fixed

- `cmod sessions read tasks` no longer fails with `undefined is not an object` for a session that started a background task under cmod 9. A task record cmod 9 left without its start time is left out of the list.

## [11.1.0] - 2026-12-06

### Added

- The `cmod/Repository` interface, which a mod's program provides to keep whole files in storage off this computer: `list`, `read` into a path, `write` from a path, and `delete`. cmod's conversation index will move its older weeks there. See "cmod/Repository" in the dependencies docs.

## [11.0.2] - 2026-12-06

### Fixed

- `cmod serve` no longer holds a CPU core for hours. Every list of every project looked up the parent of each session that had none, about 3.5 seconds of index reads on a computer with 1,400 sessions, and the web app, Herdr, and anyhost list again after each change. A session's parent is now found once, when cmod indexes it.
- `cmod serve` stops at once when it is told to, even while the conversation index is busy. It used to close its socket and then wait for the index, so every session lost `cmod serve` until the process was killed.

## [11.0.1] - 2026-12-06

### Fixed

- `cmod sessions read messages` and `cmod sessions search` show a message another session sent to an idle session, and every other note a mod appends. 10.0.0 and 11.0.0 wrote them into the transcript but left them out of the conversation index, so read showed only the reply. The index rebuilds once.

## [11.0.0] - 2026-12-06

### Removed

- `session.update` takes no `model` or `effort`, and `cmod sessions update` refuses `--model` and `--effort`. Claude Code's `/model` and `/effort` also change the person's default model and effort for every new session, and `/model` stops on a confirmation the person must answer when the switch loses the prompt cache, so an update of one session changed every later session and could wait on nobody. Pass `model` and `effort` to `startTask` or `fork`, or `--model` and `--effort` to `cmod sessions start` and `fork`, which set them for that session alone.

## [10.0.0] - 2026-12-06

### Fixed
- Every message that reaches an idle session, or that waited for the turn to end, shows one line in the terminal, as a message during a turn already showed none since 8.15.4: `Message 8068 from Site worker (52e137af)` from another session, and `Message 8070` from a script or a shell outside any session. Claude reads the whole message beside it. The terminal drew the whole `<cmod-message>` as a `Prompt from the cmod plugin` row of 12 lines and more. A message sent as the person still enters whole as the person's own words, and `cmod sessions read messages` and `search` show and find the whole message.
- `cmod sessions read messages`, `search`, and a mod's `messages()` show every note a plugin adds to a session, such as a rule a mod reminds Claude of or a `Note` sent to a session. They showed none, because Claude Code keeps such a note in a form the conversation index skipped. The index rebuilds once, on the first run of this cmod.

### Changed
- Session metadata replaces labels. Each session holds `metadata`, one JSON value per mod under the mod's name, saved in its transcript, so it moves with the session to a resume or another computer. A mod writes `session.update({ metadata })` in place of `session.label(changes)`, reads `session.metadata` in place of `session.labels`, passes `metadata` to `startTask`, `fork`, `sessions.list`, and `sessions.search` in place of `labels`, and `null` removes its entry. A session's metadata holds at most 262,144 bytes of JSON. The cmod program takes `cmod sessions update <session> --metadata <name>=<json>|null` in place of `cmod sessions label`, `--metadata <name>=<json>` on `start`, `fork`, and `cmod task start`, and `--metadata <name>.<key>=<json>` on `list` and `search`, and `cmod sessions read metadata` prints each entry. A mod on a 9.x core that calls `label` is refused with `cmod 10.0.0 replaced labels with metadata. Call session.update({ metadata }) instead.`, and a mod on this core needs cmod 10.0.0.
- `session.update({ title, model, effort, color, metadata })` changes a session as Claude Code's `/rename`, `/model`, `/effort`, and `/color` do, and `cmod sessions update [<session>] --title --model --effort --color --metadata --goal` does it from a shell. A session that ended takes a new title and metadata. A change asked for during a turn waits for the turn to end, as `compact` does. `session.compact({ keep })` and `session.mail()` do what `cmod sessions compact` and `cmod sessions read mail` do, `startTask` and `fork` take `color`, and `fork` takes `agentType`, `model`, `effort`, and `compactAt`. `cmod sessions call-tool`, `visit`, and `read surfaces` do what `callTool`, `visit`, and `surfaces` do.
- `Turn.abort()` is `Turn.stop()`, as `cmod sessions stop` names it, and a turn ends with `reason` `'answered'`, `'stopped'`, or `'failed'` and its `failure` as text, the words `Session.lastTurn` uses, in place of `'answer'`, `'error'`, and `failure: { type, text }`.
- A mail that bounces sends its sender a note naming the mail, the session it went to, and why.

## [9.0.4] - 2026-12-06

### Fixed
- `cmod serve`, `cmod web serve`, and `cmod sessions follow` exit once the process that started them ends, as `cmod program` and `cmod watch` already did. A test run or an agent shell that died left them running for good: 32 copies of `cmod serve` held 1.9 GB on one Mac.

## [9.0.3] - 2026-12-06

### Fixed
- `cmod sessions send` to a session that ended, or that no cmod plugin holds, answers `queued` at once. It asked every device whether it ran the session, one after another, before it stored the message, so one slow device stalled the send by up to 30 s. cmod serve now asks every device at once while it delivers, forwards the message to the device that runs the session, keeps it queued while a device does not answer, and wakes the session here only once none runs it.

## [9.0.2] - 2026-12-05

### Fixed
- A mod that provides `cmod/Sessions` types its `label` and `harnesses` methods, its sessions' `harness`, `parent`, `isHeadless`, and `labels`, a `startTask` with a harness, its fields, and labels, a `fork` with labels, a list by labels, and the `indexed` change from `@cmodjs/core` alone. Each one cmod serve already sent or asked for was missing from the published types.

## [9.0.1] - 2026-12-05

### Fixed
- A session Claude Code forks from another, as `claude --resume <id> --fork-session` does, lists with its own parent, labels, and headless run. It listed with the ones of the session it copied.

## [9.0.0] - 2026-12-05

### Changed
- `SessionScope` is now `ListOptions`. A mod that imports the type by name imports `ListOptions` instead. `SearchOptions` is `ListOptions` with `before`.

### Added
- Every session names its `harness` (`claude-code`, or one another mod runs, such as Codex), its `parent` (the session that started it with a task or a fork), whether it `isHeadless` (it ran with no terminal, as `claude -p` or the SDK does), and its `labels`.
- Labels classify sessions. `session.label({ key: value })` sets one and `{ key: null }` removes it, `sessions.list({ labels })` lists only the sessions carrying them, and `cmod sessions label <session> key=value key-` does the same from the command line. Any mod reads and writes any label; a prefix such as `anyhost/` names whose a key is by convention.
- `startTask` and `fork` take `labels`, and `startTask` takes a `harness` and that harness's own fields. Claude Code's are `effort`, `compactAt` (the tokens before the session compacts), `agentType`, `name`, and `isBackground`. A mod that runs another harness adds its fields to the `Harnesses` interface. `cmod sessions start` takes `--harness`, `--label key=value`, and hands any flag it does not know to the harness, such as `--effort low`.
- `sessions.harnesses()` and `cmod sessions harnesses` list the harnesses something on this computer runs.
- Any program hands a new Claude Code session its parent, title, and labels through `CMOD_TASK` in a `--settings` layer's `env`.

### Fixed
- Mail to an ended headless session goes to the Log as a warning instead of resuming it in a terminal, so a `claude -p` run nobody opened no longer appears and notifies.
- A headless session's background Agent calls stay Claude Code's own subagents, where they used to become background sessions that mailed an answer to a session that had exited.

## [8.17.4] - 2026-12-05

### Fixed
- The Log no longer warns that it skips a file another session was writing that moment, which it read again whole at its next look. `cmod serve` leaves such a file in place too, and sets aside only one that has stayed unreadable for a minute.

## [8.17.3] - 2026-12-05

### Fixed
- The Log no longer loses a session's failures when Claude Code runs that session in two processes. Each copy of the cmod plugin keeps its own Log file, where two copies sharing one file left it unreadable, and Settings and `cmod log` skipped every failure in it.
- `cmod serve` sets aside a Log file it cannot read at its start, as `<name>~`, so `cmod log` stops printing a skip line for it on every run.

## [8.17.2] - 2026-12-04

### Fixed
- `cmod sessions search` of a common word answers in a third of the time. SQLite's full-text index ranks the matches itself and hands over the best few hundred, where every match was joined to its message before the sort: "session", with 130,049 matches, took 1.3 seconds and takes about 0.4.
- `cmod sessions search --session` takes the start of a session id, as every other command does. It failed with "No Claude Code transcript is named <start>.jsonl".

## [8.17.1] - 2026-12-04

### Fixed
- `cmod serve` keeps the conversation index's write-ahead log small while it indexes. A checkpoint that waited up to two minutes for the lock another index worker held kept every other checkpoint from running, so the log grew to 4.7 GB during the first index of 8.17.0. A checkpoint now waits at most a second.

## [8.17.0] - 2026-12-04

### Added
- `cmod sessions search` reads cass's query syntax: words are ANDed, and `OR`, `NOT`, `-word`, `"a phrase"`, `prefix*`, and parentheses work. Words that match fewer than 3 messages together match any of them instead, so a search in other words than the answer still finds it.
- `cmod sessions search --sessions` prints each session with its number of matches, and `--max-tokens <n>` stops the output at about n tokens.
- `cmod sessions read messages <session> --around <id>` prints a message with the 3 messages before and after it, or as many as `-C <n>` asks.

### Changed
- `cmod sessions search` and a mod's `sessions.search` rank the matches as cass does: by BM25, which weighs prompts and replies 3, notes 2, tool calls 1, and every other message 1.5, the newest first among equals. They printed the newest messages that held the text. The matches of several devices merge by reciprocal rank fusion. A search takes any word, where it took at least 3 characters.
- The conversation index searches a word index, about a sixth of the size of the letter-triple index it replaces and 5 to 8 times faster to write. It lives in `history.sqlite` in the cmod store, which keeps its version inside the file. A newer cmod rebuilds it, and an older one refuses it. Each `history-<n>.sqlite` is deleted, and the first `cmod serve` of this version reads every conversation into the new index.
- `cmod sessions fork --session <id>` run outside Claude Code starts a session of its own that no session owns, as `claude --resume <id> --fork-session` does, on the computer that holds the conversation. It made the fork a task of the session it copied.

### Fixed
- A subagent transcript Claude Code rewrote is read again alone. The index read the whole session again, which for a session of 3.9 GB took most of an hour.

## [8.16.2] - 2026-12-04

### Fixed
- `cmod sessions restart` and `Session.restart()` restart the session. Claude Code refuses a `/restart` a plugin runs, answering "Can't restart automatically. Type /restart at the prompt.", so cmod types `/restart` in the session's terminal through `cmod/Terminal`, as `cmod terminal press` does. A session no terminal runs, such as one `claude --bg` started, fails the restart into the Log and is not prompted to carry on.

## [8.16.1] - 2026-12-04

### Fixed
- A session that asks for `cmod sessions reload-plugins` on itself during its turn carries on after the reload. It stopped and waited when the reload left the cmod plugin running, which it does whenever the cmod plugin's own code did not change.
- `cmod sessions fork --session <id>` run inside a session makes the fork a task of that session, and a mod's `sessions.get(id).fork(...)` in the background does the same. The session it copies is only the fork's source: it gets none of the fork's mail and is never woken for it. A fork belonged to the session it copied, so its answers went there. `cmod task start --clone` takes `--from <session>` for it.

## [8.16.0] - 2026-12-04

### Added
- Agents run Claude Code's dev commands on any session cmod reaches: `cmod sessions reload-plugins`, `cmod sessions reload-skills`, and `cmod sessions restart`, and a mod runs them as `Session.reloadPlugins()`, `reloadSkills()`, and `restart()`. Each runs at once on an idle session, or once the session's turn ends. A session that asks for one during its own turn carries on by itself afterwards, across the plugin reload and the restart.
- `cmod serve` tells a `cmod/Sessions` `Change` of `part: 'indexed'` for each session it indexed, to a listener whose matcher names that part.

### Changed
- `cmod sessions list` and `cmod sessions search` answer from the conversation index alone. `cmod serve` keeps the index current by itself, within 5 seconds of a change, where each list and search first checked all 6,000 or more transcripts on the computer. A list over every project takes about 20 ms where it took about 115, and a search with fewer than 20,000 matches reads the full-text index once, so a rare word comes back in about 20 ms where it took 200.
- A short session id resolves against this computer's transcripts first, so `cmod sessions read`, `send`, and every other command that names a session by the start of its id no longer list every session of every device first.
- The `cmod` launcher finds the newest installed cmod with one sort, so every `cmod` run, including each one a session makes for a mod, starts about 13 ms sooner.

### Fixed
- `cmod sessions read turns` of a long session answers in a fraction of a second. A session with 1,417 turns and 723,000 messages took 26 seconds, because the index had no statistics for SQLite to choose its lookups by. The index now keeps them current as it grows.

## [8.15.8] - 2026-12-04

### Fixed
- `cmod sessions read state` and `cmod sessions follow` take the start of a session id, as every other `cmod sessions` command does. They said the session had no transcript on this computer.

## [8.15.7] - 2026-12-04

### Fixed
- `cmod sessions send` to a running session that no cmod plugin holds says the message waits in its mail and fails after 10 minutes, where it said the message starts a turn now. `send`'s receipt and `--json` carry `isHeld`. A session runs with no holder when its plugin lost `cmod serve` and is too old to reconnect, and Reload on its `Plugins changed` toast fixes it.
- Each different failure `cmod serve` meets keeps its own entry in `cmod log` and the Settings Log, such as each message that bounced, naming its mail and the session it was for. Every failure of one kind shared one entry, so a later one replaced what an earlier one said and seven bounces showed as one unrelated warning.
- A session whose Log file could not be read writes its next failure again. That session's failures never reached the Log, and every read of the Log warned that it skipped the file.

## [8.15.6] - 2026-12-04

### Fixed
- A session's cmod plugin reconnects to `cmod serve` after a restart even when one of its calls never got an answer. A single stalled call stopped the reconnect for good, so the session took no messages and showed in no list as held. Any call with no answer within 30 seconds now counts as lost, and the plugin connects again.
- A message no session took within 10 minutes now fails even when the receiving session has no cmod plugin connected. `cmod serve` checks its queue at its start and every minute, where it checked only when a message was sent or a session connected.
- Failures `cmod serve` meets, such as a message that bounced, now show in `cmod log` and the Settings Log. They went only to its service log file.

## [8.15.5] - 2026-12-03

### Fixed
- A message between sessions no longer stays `queued` for good. A delivery call that never answered held every later message to the same session. A session now takes a message within 30 seconds, and one it does not take shows as `failed` in `cmod sessions read mail` and in the Log, with the reason and what to do.
- A message that no session took within 10 minutes of its send fails instead of arriving hours late, so a session never acts on a stale order.
- A session that two Claude Code processes hold at once now says so in the Log, once, naming the session.

## [8.15.4] - 2026-12-03

### Fixed
- `cmod serve` no longer burns a core of CPU. The session index's write-ahead log never reset while its two workers kept reading, and grew to 4 GB, so every read searched a million pages. It now stays under 16 MB. Listing sessions no longer costs about a second of CPU per long-running session.
- A message from another session no longer sits at the bottom of a working session as a whole `Prompt from the cmod plugin` row, and no longer comes back after a restart. A message that arrives during a turn reaches Claude with the next tool result, and one that arrives after the turn's last tool call enters as a prompt once the turn ends.

## [8.15.3] - 2026-12-03

### Fixed
- Ending a session no longer logs `Could not end session <id>` in the Log. 8.15.2 cut the ended session's connection to `cmod serve` while its cmod plugin still waited on the answer to its stop request. `cmod serve` now only drops the session from the running ones and keeps the connection until it closes by itself.

## [8.15.2] - 2026-12-03

### Fixed
- A session `cmod sessions end` ended leaves `cmod sessions list --running` at once. It stayed listed as running for up to 30 seconds after the command printed `ended`, until `cmod serve` noticed the ended session's cmod plugin stopped polling.

## [8.15.1] - 2026-12-03

### Fixed
- `cmod sessions end` ends a session in a herdr-core terminal that still runs background work, such as a background shell, and stops that work, as `claude stop` already did for a `claude --bg` session. It ran `/exit`, which left the session at Claude Code's `Background work is running` dialog until a person pressed Enter, while the command said the session ended.
- `cmod sessions end` prints `Session <id> ended.` only once Claude Code's record of the session is gone, waiting up to 10 seconds, as `docker stop` waits for its container. A session that has not ended by then, or that waits on a dialog, makes the command fail with what it still waits on, so an agent that ends its workers knows which ones still run. It printed `ends now` as soon as the session was asked.

## [8.15.0] - 2026-12-02

### Added
- `cmod sessions send` names the project and device of the session it reached beside its title, and says whether the message starts a turn now, reaches the session at its next tool call or once its turn ends, or waits in its mail until the person answers a dialog. `--json` prints the mail's id, the session's title, project, device, and status, and `startsTurn`. An agent that sends a message can tell whom it reached and when the message lands. It printed only the mail id and the title.

## [8.14.4] - 2026-12-01

### Fixed
- A message to a session that ended wakes that same session, under its own id, with `claude --resume` in a herdr-core terminal, under its owner's terminal when it is a task. It woke a new session holding a copy of the conversation, because Claude Code 2.1.333 runs `claude --bg --resume` under a new id, so a subagent came back as a second agent with no parent. A computer without herdr-core keeps the message queued.
- A background task runs in a herdr-core terminal of its own whenever herdr-core is installed, with no parent terminal when the starting session runs in none, so Herdr lists it and no task runs in Claude Code's daemon. It ran with `claude --bg` whenever the starting session ran outside a herdr-core terminal. A computer without herdr-core still starts it with `claude --bg`.
- A message to a session that ended and that a program on this computer owns, such as anyhost, goes to that program's `cmod/Sessions` `send`, which wakes the session where it keeps it. cmod woke its own copy.

## [8.14.3] - 2026-12-01

### Changed
- A `Markdown` element a style draws inside its block draws through every markdown style, its own mod's first, as a `Markdown` element in a pane does. A quote or callout style that draws its body as `Markdown` now nests every other block. It drew through Claude Code's markdown alone.

### Fixed
- A callout, a quote, and a list item in a reply draw every block inside them with cmod's styles, so a callout holds a task list, a `<mark>`, a diff, or another callout. A `<mark>` in a callout showed as raw text, and a quote holding anything but paragraphs drew as Claude Code's plain quote.

## [8.14.2] - 2026-11-30

### Fixed
- A file or folder in a reply's tree, and a code block's title, is a terminal file link, which your terminal opens as it opens any file link. It opened in the browser `BROWSER` names.
- A link a control opens in the browser `BROWSER` names no longer fails with `still running after 30000ms`. cmod waited for the browser to close, and a desktop browser stays open, so cmod now starts it in the background, as Python's `webbrowser` does.
## [8.14.1] - 2026-11-30

### Added
- `Link` in `ui/elements.js` draws a link inside the `Text` of a style that draws its own prose, which a terminal opens on its own link click.

### Changed
- A `<header>` banner takes its color from its own `style="background: midnightblue"`, one of saddlebrown, maroon, darkolivegreen, darkslategray, midnightblue, indigo, and dimgray, instead of a Settings preference.
- Changed and added rows of a code diff or a tree draw on Claude Code's own diff colors with the text in the theme's color, as an Edit draws them. They drew on the dimmed diff colors in green and red text.
- A paragraph with a link draws its inline code as a chip and its link as a terminal link.

### Removed
- The banner color picker and the Callouts table in Settings. Callouts follow the theme's colors, and a type cmod does not know draws as a note titled with its name.

### Fixed
- Task lists and bullets draw Nerd Font icons in a terminal with Nerd Font symbols. A markdown style read every terminal as one without them.
## [8.14.0] - 2026-11-30

### Added
- Headings draw apart in Claude's replies: `#` between two rules in the claude color, `##` over one, `###` with a thin rule after it, and `####` bold, italic, and underlined.
- `<header>Release 8.14.0</header>` in a reply draws a banner. Settings picks its color from a few dim HTML colors.
- A code block draws a header with its `title` and language over a shaded body. Its title opens the file. A ```` ```diff lang="ts" ```` block draws each `+` and `-` line on Claude Code's diff colors, highlighted as its language.
- A `diff` block drawn as a file tree, as /show-me writes, colors each row by what it means: added rows green, removed rows red, a row holding a change in the text color, and every other row gray. Each file and folder opens when pressed.
- A `<-` note after a line of code or a tree row lines up with the others in one italic column.
- Callouts: GitHub's `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, and `[!CAUTION]` draw as boxes in their color with an icon and a title, and a title after the type replaces its own. Settings adds your own types, each with an icon, a color, and a title.
- `<progress value="3" max="5">` in a reply draws the bar the status line uses, colored by its `class` as `<mark>` is.
- A quote draws behind a bar in italics, and a `<cite>` on its last line names its source.
- Task lists draw a check circle for a done item and an open circle for the rest, and a bullet draws as a dash. `---` draws a rule across the reply. Inline code draws as a shaded chip.

### Changed
- A markdown style's drawing fills the reply's width, as Claude Code's own blocks do. It drew only as wide as its content when it opened a reply.
- The test kit lays out `flexGrow` and a Box's `height` as Claude Code does, so a test of a drawing that grows or clips reads what the person sees.
## [8.13.3] - 2026-11-30

### Fixed
- A message's badge draws in the color Claude Code gives the sender's agent: the session's `/color`, else the `color` its agent definition names, from the project's agents, your own, or a plugin's, else gray for an agent with no color, `general-purpose` included. It drew a color picked from the agent's name, so a `cto` agent whose definition says orange drew green.

## [8.13.2] - 2026-11-30

### Fixed
- cmod's own test suite no longer makes macOS ask for your password. Its secrets tests created real keychains, which macOS adds to your keychain search list, and a run that ended early left them there, so every app's keychain lookup met a locked or missing keychain and asked. The tests now answer from a fake `security` in each test home, as they already fake `launchctl` and `tailscale`, and cmod runs the `security` on its PATH.

## [8.13.1] - 2026-11-30

### Fixed
- A message from another session and the HTML tags in Claude's replies now draw in the chat. 8.13.0 drew them only in tests, because Claude Code asked the cmod plugin to draw only the rows of its own widgets, the Sidebar, and its bands. A message that waited for the session to be idle, such as one from a shell, still draws under "Prompt from the cmod plugin", because Claude Code asks no plugin to draw a prompt it submitted.

## [8.13.0] - 2026-11-30

### Added
- A message from another session draws as one line in the chat: the sender's agent as a colored badge, the session's title, and the first line of what it says, dimmed. It drew as a whole prompt of yours, tags and all. ctrl+o shows all of it.
- Claude's replies draw five HTML tags: `<mark>` as a pill colored by its word, green for Done or Passed, yellow for Needs you or Unverified, red for Failed or Blocked, `<kbd>` as a key, `<ins>` and `<del>` as added and removed text, and `<small>` as an aside. A rule the cmod plugin brings teaches Claude the tags. A table, a heading, or a quote with a tag draws the tag as plain markdown.

### Changed
- A message from a running session to another running session on the same computer, a background task's answer to its starter included, goes as Claude Code's own message between sessions, which the receiver takes at its next tool call, or starts a turn on when idle. It waited for the receiver's turn to end, and a session that works for hours held every message sent to it for hours. Claude answers it with SendMessage. A message from a shell, a note, and one to an ended session or another device go as before.

### Fixed
- Reload no longer queues `/reload-plugins` behind a running turn as a prompt that waits for the session to be idle. A cmod plugin that started during a turn, as after a hooks worker restart, heard no start of that turn and read the session as idle. Reload now reads Claude Code's own record of the session and waits for the turn's end.

## [8.12.2] - 2026-11-29

### Fixed
- A mod's tests no longer fail now and then on a busy computer. A real timer one test left running fired during a later test, and from then on that later test's mod read and wrote the earlier test's fake files, fetches, and state, so a different few tests failed each run and each passed alone. Each tested mod's code now reaches only its own fakes, whatever another tested mod runs meanwhile.

## [8.12.1] - 2026-11-29

### Fixed
- With "Run Claude's background agents as background sessions" on, a background Agent call no longer fails with `tool.call step resolved Agent with a result that does not match its output shape`. It still started the session, so Claude, reading a failure, called Agent again and started a second one. Claude now reads the launch as Claude Code's own background agent launch, and how to message, read, and end the session as a note beside it.
- A `beforeToolCall` `result` takes the tool's own result shape, as `beforeToolResult`'s `output` does, so a mod answers a tool with an output schema, such as Agent. It took only text, which Claude Code refuses for such a tool.

## [8.12.0] - 2026-11-28

### Added
- A background task started from a session that runs in a herdr-core terminal runs as that terminal's sub-agent, as `hc run --parent` starts one, so the Herdr app lists it under the session, peeks at it, keeps it as a tab, and sends it back. It started under `claude --bg`, which no Herdr terminal shows.
- "Run Claude's background agents as background sessions", in Settings, under cmod, Preferences, off by default. While it is on, each Agent call Claude runs in the background starts a background session through cmod, which any session or device messages, and Claude reads its address. A call Claude waits on, one with a name, and one in a worktree stay Claude Code's own subagents.
- A background task's first answer reaches the session that started it as a message from the task's session, as Claude Code tells a session its background agent finished. The starter learned it only by reading the task.
- Agents on your other devices reach this computer's sessions: with "Let agents on your tailnet reach your sessions" on in Settings, under cmod, Preferences, Tailscale serves cmod serve's API at `https://<computer>.<tailnet>.ts.net:<port>/rpc`. A client posts JSON-RPC 2.0 there with the token as `Authorization: Bearer <token>`, and lists, reads, messages, and starts sessions with the `cmod/Sessions` methods. `cmod serve status` prints each address and the token.
- `POST /rpc` answers one JSON-RPC request or a batch in its response, on `serve.sock` and the apps address, for a client that holds no connection.

### Changed
- cmod serve keeps the apps token among cmod's secrets, so an app or agent keeps it across restarts, and takes it as `Authorization: Bearer <token>` too.

## [8.11.2] - 2026-11-27

### Fixed
- In Herdr, the Try again button under a session that shows no views keeps its own width, where it stretched across the Sidebar.

## [8.11.1] - 2026-11-27

### Fixed
- After `/reload-plugins`, a session's mods stay on that session when the first prompt they hear is a fork's, such as `/btw`'s. They moved to the fork, so History failed with `no session <id> on any of your devices`, and the Sidebar in Herdr said the session runs no cmod plugin and to run /reload-plugins.
- History reads the conversation again when its session changes, and a failed read offers Try again, where the failure stayed on screen until the next message.
- Herdr draws the Sidebar as Zed draws its panels: plain buttons with no border, one height for buttons, fields, and rows, list rows lined up with the text beside them, space above each section, and a view's one line of text at its top, where it sat alone in the middle of the pane. A Log entry keeps Copy and Report at the end of its first line, and its line no longer turns to the terminal font.
- History's search is one field across the Sidebar, where a Find label took half of it.

## [8.11.0] - 2026-11-27

### Added
- A session tells the tool call it runs now as `openCall: { tool, summary }`, and its last answer's first line as `lastTurn.reply`, so a list of sessions shows both without reading transcripts.
- `cmod/Sessions` tells a `Change` of `part: 'title'` when a running session's title changes, so a list follows titles without polling.

### Changed
- A session still on an older cmod plugin shows no tool call and no reply line on its row in the browser app until it reloads: Thinking while it works, and No reply yet once it answered.

### Fixed
- `/history` and `/mods` register again at every session start, where Claude Code refused each as `it is the plugin's /cmod:history` and `/cmod:mods`. The Skills are now `/cmod:search-history` and `/cmod:manage-mods`.
- `cmod sessions end` stops a background session whose cmod plugin has not reached `cmod serve` yet, as right after `cmod sessions start`, where it refused with `no cmod plugin in it reaches cmod serve, so it takes no end`.
- cmod sends far fewer messages between your devices, where each change of a session on another device crossed about 21 times and could use up a relay's daily limit. A session hears another device only for a background task it runs there, and the browser app sends nothing while no page is open, and while one is, reads only what it shows: each session's row from its status, and the messages of the session you have open.
- On a Mac, `cmod serve`'s first reads of a new conversation index no longer fail with `disk I/O error`.

## [8.10.4] - 2026-11-26

### Fixed
- The end of a background session no longer logs `Could not end session <id>: cmod task stop was stopped by a signal`. The cmod plugin asks `cmod serve` to stop its session, so `claude stop` runs outside the process tree it ends.

## [8.10.3] - 2026-11-26

### Fixed
- A message from a session with no title arrives labelled without a `title` attribute, where it carried `title=""`.
- `end` and `cmod sessions end` stop a background session, one `cmod sessions start` or a mod's background task started, through Claude Code's `claude stop`. Claude Code's `/exit`, which cmod ran, left it running for good. `cmod sessions end` prints `ends now` or `ends once its turn ends`, as the session answers.
- A background session carries the title it was started with in Claude Code too, through `claude --name`, so `cmod sessions list`, Claude Code's own lists, and its terminal title show it, where they showed its first prompt or a name Claude Code chose.

## [8.10.2] - 2026-11-25

### Fixed
- A test that fires `ConfigChange` at a tested mod no longer moves the `@cmodjs/core/mod.js` imports of a later test in the same `bun test` process to that mod half a second later, which hung or broke that test's own `providers()` or `sessions` calls.

## [8.10.1] - 2026-11-25

### Fixed
- `send` to another session and `cmod sessions send` answer as soon as `cmod serve` stored the message, as an SMTP server does, where they waited for the session to take it, which lasts the whole of a running turn, as long as minutes, because Claude Code holds the prompt until then. `send` resolves `{ id, state: 'queued' }`, and `cmod sessions send` prints `Sent message <id> to session <id start> (<title>).`, where it printed `Delivered` or `Queued`. The mail turns `delivered` once the session takes it, which `cmod sessions read mail` shows, and `cmod/Sessions` tells a `Change` of `part: 'mail'` each time a session's mail is stored or delivered.
- `cmod sessions list` lists a running session from the moment Claude Code records it, before cmod indexed its transcript, and every `cmod sessions` command reaches it by the start of its id, which failed with `no session id starts with` right after `cmod sessions start` printed the id.

## [8.10.0] - 2026-11-25

### Added
- Every `cmod sessions` command takes any start of a session id that no other session shares, as git takes a commit, and an ambiguous start lists each match.
- `cmod sessions send` prints whether it delivered or queued the message, with the message's id and the start of the id and the title of the session it reached, and says why a queued message waits and when it arrives.
- A message to another session is stored until it is delivered. `cmod serve` keeps it in `mail.sqlite` before it delivers it, so a restart of either session or of `cmod serve` no longer drops it, and a session whose cmod plugin does not reach `cmod serve` gets each queued message, in order, once it does. A message from a session arrives labelled with that session's id and title and the `cmod sessions send <id> --reply-to <mail>` command that answers it. `send` resolves `{ id, state }`, `delivered` or `queued`, where it resolved nothing, `cmod sessions send` prints it, and `cmod sessions read mail` lists a session's mail with each one's state.
- `cmod sessions list --running` lists every project's running sessions unless `--project` names one.
- Bars and colored text draw with three distinct grays in Claude Code's `dark-ansi` and `light-ansi` themes, and follow a theme change and the bar-ends switch without a reload. kitty rounds bar ends.
- `cmod serve` provides `cmod/Store`, which tells a `Change { part }` each time a cmod command or session writes a file of the cmod store a session reads, and `cmod/Programs`, which tells a `Change { mod, program }` each time a program's holder writes or deletes its instance file.
- `cmod/Sessions` tells a `Change` of `part: 'messages'` each time a session's transcript changes, to a listener whose matcher names that part.

### Fixed
- A mod is active as soon as its setup returns. The replay of a SessionStart it missed, and its first-start announcement, run after, so Claude Code no longer holds the first prompt for them. On a loaded Mac, `session.start` went from 9.3 s to 1.3 s.
- The cmod plugin no longer copies the whole conversation into Claude Code's hooks worker at every turn end. In the largest sessions that copy froze the worker, and after 3 freezes Claude Code turned off every mod for the session.
- `cmod serve` no longer walks every row of a session each time it indexes a change, which kept it near 70% CPU with large sessions.
- A mod that lists providers, listens to one, or calls one inside the cmod plugin's call to it no longer fails as `cmod did not answer in time`.
- Sessions on different cmod versions no longer move `~/.claude/rules/cmod` between their copies. It links the copy Claude Code installed.
- Settings no longer asks a mod that is off for its steps.
- Under Claude Code's sandbox, a `cmod` command that reaches cmod serve names the sandbox setting that blocks its socket.
- `cmod watch` finds what changed in a linked checkout by comparing each file's modification time and size with its last look, and times each change by its file. On a loaded Mac, macOS reported many changes under the checkout's own name, and `cmod watch` dropped them, so no session offered Reload.
- `cmod sessions follow` reads a session again each time `cmod serve` tells that its messages changed, so a message macOS reported under the folder's name on a loaded Mac is no longer missed.
- Each session reads the cmod store again when `cmod serve` tells it a mod changed, the widget layout, a preference, a build failure, or the linked mods, instead of checking `store-changed` and Claude Code's `installed_plugins.json` every 500 ms.
- A session following a mod's program reads its new address as soon as the program's holder writes it, instead of at the next check of the instance file.
- `cmod serve`, `cmod watch`, and `cmod sessions follow` no longer read every file they follow every 5 seconds. They compare modification times and sizes at each file event, every 400 ms for a minute after a change, and every 30 seconds after that.
- The browser app shows a new reply or status of another device's session as soon as that device's `cmod serve` tells it.
- `cmod serve` and each web app's program follow the browser app and tailnet preferences, and `cmod serve` and `cmod watch` follow a cmod update and the linked mods, when `cmod/Store` tells them, instead of reading them every 5 seconds. A service of the computer counts as started as soon as its program writes its instance file, even while `cmod serve` is down.
- A call to a provider program that exits fails at once, naming the program, as soon as its holder tells `cmod/Programs`.
- `cmod sessions follow --running` prints a session that started after it from that session's first row, whenever it notices the session, and a resumed one from the first row of the resume. A session it noticed late lost its first rows.
- Each mod's hooks name what they handle, so Claude Code runs a mod's worker only for its own hotkey commands and the components core draws for it. A session start no longer sends every listed command to the cmod plugin's worker, and a redraw of the prompt hint, the session mode, or the status line reaches no mod's worker. A hotkey command stays out of the typeahead even when its hook fails.
- A state change tells the cmod plugin only the views, pages, and widgets whose drawing changed, at most 10 times a second per mod, and the cmod plugin draws only those again. A mod's state change asks Claude Code for no redraw while every pane of the mod is closed, so a Log write no longer redraws the screen.
- A hidden Settings asks no mod for its steps and reads no changelog. `/mods` still lists every mod on its first frame, and a mod's pending steps fill its row once the mod answers.
- `cmod serve` reads this computer at each start and writes it to `device.json` in the cmod store, and a mod's `device.read()`, `cmod device`, and the cmod plugin read it there, instead of running `uname`, `ioreg`, and `scutil` in each mod at each start. A renamed computer shows its new name after the next `cmod serve` start.
- A widget keeps its place in its row with its last drawing while it draws at a new width or after a change, where it dropped out of the row for a frame.
- A mod's view, page, or widget that draws what Claude Code refuses, such as two `Input` elements with one key, goes to the Log with the part and the rule, once, and keeps its last good drawing. Claude Code drew its own in its place and told only a `--plugin-dir` session. The test kit names the mod's own key in that failure.
- `cmod/UI` `draw` answers `null` only before a part's first drawing, and an empty `Box` for a part that drew nothing.
- Herdr's cmod panel draws a view again after it reconnects to `cmod serve`. A view whose drawing was on its way when the connection dropped stayed blank for good. A view with no drawing yet, or whose mod is still installing, shows its title with "Drawing…".
- A session started or resumed while `cmod serve` restarts gets its earlier turns once `cmod serve` is back, where it started without them. Every call made while `cmod serve` restarts waits for it until the call's 30 second deadline, instead of failing at once.
- A mod's listener on another program or device, such as a sessions provider, hears it again once that provider comes back after a `cmod serve` restart, where the Log showed `Missed a change a sessions provider told` and the listener heard nothing more for the session.
- A session logs `cmod: this session waits for cmod serve` once per outage, where it logged it every 2 seconds while `cmod serve` was down.
- Sessions no longer restart `cmod serve` and every other service by rewriting its launchd agent or systemd unit from their own environment. cmod rewrites a service only when the mod's program command, flags, `environment`, or process type change, and names Claude Code by `~/.local/bin/claude` whenever it exists.
- `cmod serve` keeps the connection of a program that polls late, such as one whose computer is loaded, for 30 seconds, where it dropped it after 8 seconds. A call to a program whose copy exited still fails at once.
- A page tab in Herdr drops its refusal and its error on its own once its session's cmod plugin holds the session again, and draws the page again, where it kept both until Try again. A page a mod opens on its own opens its Herdr tab without taking focus and leaves an open one where it is, while a page the person opens selects its tab.

## [8.9.1] - 2026-11-25

### Fixed
- `cmod sessions send` inside a session whose cmod plugin is older than 8.9.0 sends the prompt straight to the session it names, as 8.9.0 meant to, instead of failing with `which has no "sendTo" action`.

## [8.9.0] - 2026-11-25

### Added
- `cmod sessions send`, `start`, `fork`, `stop`, `end`, `compact`, and `delete` drive any session on any device cmod reaches, so Claude works with other sessions through the `cmod` command. Inside Claude Code, `send` goes from the session it runs in, so the session it reaches knows who sent it.
- `cmod terminal screen`, `press`, and `show` read, type into, and show a session's terminal.
- The cmod plugin ships four Skills: `/cmod:sessions` to talk to and drive sessions, `/cmod:history` to search and read past work, `/cmod:mods` to install, configure, and fix mods, and `/cmod:build-mod` to build one.
- `Progress` takes `buffer`, a lighter part of the track past the fill, as a usage bar draws the headroom under its expected pace. A `'neutral'` part draws gray, and a part takes a Claude Code `color` in place of a `tone`, such as `'diffRemoved'` for the part past pace of a nearly empty bar.

### Changed
- `cmod sessions list`, `search`, and `read` reach every device through cmod serve, as a mod's `sessions` import does. `list` names each session's device and whether it runs or waits on a dialog, `read messages` and `search` start each line with the message id, and `search` shows the words around each match and leaves out earlier searches.
- The terminal `Progress` splits each boundary at an eighth of a column, draws its track at the fill's height, and rounds its ends in Herdr, Ghostty, and WezTerm, whose fonts hold Nerd Font's half circles, also inside tmux. Settings, under Preferences, adds `Round the ends of bars in every terminal`, for a session over ssh, where nothing names the terminal that shows it.

### Fixed
- On a computer with no conversation index yet, `cmod serve`'s first reads no longer fail with `database is locked`, because its two index workers built the new index in the same temporary file.

### Removed
- The cmod plugin's MCP tools, `list_sessions` through `delete_session` and `compact`, are gone. Run the `cmod sessions` and `cmod terminal` commands instead, which the Skills describe.

## [8.8.4] - 2026-11-25

### Added
- `Progress` takes `sections`, parts filled left to right each in its own `tone`, and a `tone` for a one-part bar, so a usage bar draws what is used under its expected pace and what is past it in two colors in the terminal, Herdr, and the browser.

### Fixed
- A message to a session that runs on another device goes to that device, and this computer starts no copy of it. Before, a session whose transcript was on both computers, such as one moved between them, was resumed here as a second copy.
- A session that ran `/reload-plugins` reaches `cmod serve` again at once, so other sessions can message it, read it, and draw its views. Before, it stayed unreached until its next prompt.
- With Claude Code's hint hidden, the widgets below the prompt draw on one line after the permission mode, as `⏵⏵ bypass permissions on · …`. Claude Code always draws the permission mode before them, and the widgets took the full width, so the label wrapped onto a second line.
- Two messages that reach an ended session at once resume it once. The later one is refused because the resumed session runs, where before each started its own copy.

## [8.8.3] - 2026-11-24

### Fixed
- `read_screen`, `press_keys`, and `show_session` reach every session that runs in a Herdr terminal, found by its process, so a session whose cmod plugin stopped reaching `cmod serve` can still be read and sent `/reload-plugins`. Before, cmod found a session's terminal only through its cmod plugin.
- A `cmod run` script reads the messages of a session that called a tool. Before, it failed with `a cmod run script has no claude.env.home`.
- A `cmod run` script that fails exits at once with its error. Before, it hung until something killed it.
- Finding one session answers while a search of every project indexes the conversations. After an update rebuilt the index, a lookup waited behind that search for up to 10 minutes.
- Settings shows the Log 10 failures a page, with Previous and Next. The Log drew all of its newest 100 failures at once, about 900 elements, which slowed Herdr's window to about one frame a second while Settings showed.
- Herdr draws a line of block or box-drawing characters made of several styled pieces, such as a usage chart, in the terminal font on one line. Before, the pieces wrapped apart and mixed fonts, so the chart broke out of line.

## [8.8.2] - 2026-11-24

### Fixed
- The test kit puts the notes a mod gives beside a `UserPromptSubmit` or `PostToolBatch` the test fires into `shown.notes`, as Claude reads them, so a test of a `prompt` that follows the state fires a prompt and reads `shown.notes`, as testing.md shows. Since 8.8.0 such a note comes only at the next prompt or tool batch, and `shown.notes` stayed empty.

## [8.8.1] - 2026-11-24

### Fixed
- A message to a session Claude Code runs whose cmod plugin does not reach `cmod serve` is refused with that reason, `Session <id> runs, but no cmod plugin in it reaches cmod serve, so it takes no send, and cmod starts no copy of it. Run /reload-plugins in it.`, where another device answered `No session <id> on this computer.` for it. No copy of the session starts either way.

## [8.8.0] - 2026-11-24

### Fixed
- A message to another session never starts a second copy of it. A session Claude Code still runs is never resumed, where one cmod read as ended was resumed with `claude --bg --resume`, which copies a running session. When no cmod plugin in it reaches `cmod serve`, the message is refused with the reason and nothing starts.
- A message reaches its session in milliseconds. `sessions.get` and `message_session` look the session up by its id, where they listed every session of every device first, which took seconds under load and ran past the 10 s a hook has.
- A running session lists as running with its status even when Claude Code left bytes after the JSON of its session record, and a `running` list counts each session a cmod plugin holds. The status a session's cmod plugin heard last wins over an older one in Claude Code's record.
- A task's `closedAt` and `status` follow its agent. A notification that a subagent waits on its own background work no longer closes it, a notification closes the task it names even when its Agent call is gone, a `TaskStop` closes its task as `killed`, and a subagent whose Claude Code ended or restarted closes as `killed`. A task that ended reads `completed`, `failed`, or `killed`.
- The tasks of every running session read their live `status`, through that session's own cmod plugin, and `cmod/Sessions` tells a `Change` of `part: 'tasks'` each time a session's task starts or ends.
- A `prompt` job gives Claude one note with its latest text, at the next prompt or tool batch after the state changes, where it added a note for every change, and a row while the session waited, which made the conversation jump.
- A visit reaches the device that serves the session, so every device reads one `visitedAt`.
- A press in Settings answers once its change is made, so a draw right after it, through `cmod ui` or an app, shows the change.
- The Herdr panel finds the focused session when Claude Code left bytes after the JSON of its record.
- A call to a program that died between two of its polls fails within 8 seconds, where it waited out its 30 second deadline, because cmod serve held the dead connection until then.

### Added
- `cmod/Sessions` answers `session(id)`, one session by its id.
- cmod's rule tells agents to change cmod and its mods themselves, with cmod's commands and `cmod ui`, and never send the person to Settings.

## [8.7.1] - 2026-11-23

### Fixed
- The Herdr panel no longer slows the Herdr window down. It redraws only when what it shows changed, where every event of every session redrew Herdr's whole window, and it draws again only the view on screen, where every view of the session drew again on each of its mod's redraws. Choosing a tab shows the view's last drawing at once and a fresh one behind it.
- The Herdr panel finds the focused session again after one failed read of it, where it stayed on No session in focus until Herdr restarted.

## [8.7.0] - 2026-11-23

### Added
- `Panel` takes a `description` and `actions`, its buttons, and draws them as the header of a page about one thing: on its first line in the terminal, beside its title in the browser, and as a page header in Herdr.

### Changed
- Settings lists your mods, and a press opens the mod as its own page: its version and description, Turn off and Remove, then its views in Settings, Options, Hotkeys, and Changelog as sections of one page, in place of a list beside the mod with a row of tabs. cmod's own page holds Hotkeys, Widgets, Log, and Preferences the same way, and `All mods` goes back.
- History lists the prompts you sent, the newest first, 50 at a time with `Show earlier` for more, each one line with its time. Opening a prompt shows what Claude did for it. Rows no longer show how many tools ran and failed, Show and the Timeline are gone, and Find keeps the prompts that hold your text, opened down to the rows that hold it.
- The Herdr panel draws every view of the session as it lists them, and keeps each one shown while it shows the session, so switching tabs shows the view at once and a mod's view keeps its state instead of reading again. It follows T3 Code's look, as anyhost's Herdr panel does: one row of tabs in sentence case, 32-pixel rows, settings rows with the label at the left and the field at the right, and Herdr's own chevron and check icons.
- Herdr and the browser list the Dashboard only while a widget is on it.

### Fixed
- `search_sessions` names each session it finds by its title, project, device, and whether it runs, and shows the words around each match, where it showed a session id, a message id, and only a tool's name for a match inside a tool call. It leaves out earlier `search_sessions` calls, which held the searched text themselves.
- The Herdr panel no longer falls behind a busy session. A redraw that comes while a view's drawing is on its way draws that view once more after it lands, in place of dropping the drawing that landed.

## [8.6.0] - 2026-11-23

### Added
- `ListItem` draws a row of a tree: give it a `depth`, and `isOpen` with `onOpenChange` for its `▸` and `▾`. It also takes `leading` text before its label and `trailing` elements, such as a `Badge`, after it.

### Changed
- The Herdr panel draws cmod's views as Herdr's own sidebar does. History is a tree of rows with their counts as badges, in place of a column of outlined buttons. A `Panel` is a titled section in place of a card inside the panel's card. A `Select` is a menu button in place of a row of segments under its label. A field shows its label inside it. A `Badge` or `Banner` is tinted in its tone's color.

### Fixed
- The Herdr panel no longer shows `WebSocket connection is closed` under a view after it connects to `cmod serve` again. A lost connection shows only in the bar at the bottom while the panel connects again.

## [8.5.0] - 2026-11-22

### Added
- `List`, `ListItem`, `Badge`, and `Banner` in `ui/components.js`: a list of rows with a status dot, a short status in a tone's color, and a notice with its actions. `Progress` takes a `label` for screen readers.

### Changed
- Every component of `ui/components.js` reaches each app by its name and props, so each app draws it as its own control. The browser draws `Tabs` as a tab list, `Toggle` as a switch, `Progress` as a progress bar, and each other component as semantic HTML with its ARIA role. Herdr draws each as its native tabs, switch, progress bar, list, or card. Claude Code's terminal draws them as before.
- The Herdr panel stays connected to `cmod serve` over one WebSocket for as long as Herdr runs, in place of running `cmod ui` for each call. A session it showed before shows at once while it draws again, a new session shows no loading state for its first 400 ms, the selected tab stays selected across sessions, and a lost connection keeps the last drawing and connects again.
- Settings reads the mods when the session starts and again when a mod changes, so `/mods` and the Settings tab show them at once in place of `Reading your mods…`. Its sections are `Tabs`, its mods a `List`, its preferences `Toggle`s, and its notices `Banner`s. History's Show and As are choices in place of buttons that cycle.

### Fixed
- The Herdr panel never shows one session's error over another. Before, a refusal an older session's request brought back after you moved on hid the session you moved to.
- The Herdr panel and the browser show a session's views again on their own once its cmod plugin reconnects, as after `/reload-plugins`, with no press on Try again.

## [8.4.2] - 2026-11-22

### Fixed
- `cmod update` moves a computer to the new cmod. Before, it updated the cmod plugin but left the cmod program, and with it `cmod serve` and the Herdr panel, on the old version until a Claude Code session started. It now downloads the updated plugin's cmod program, and `cmod serve` starts again on it.

## [8.4.1] - 2026-11-22

### Changed
- Herdr draws cmod's views as a panel that matches Herdr's own Files and Changes panels. Its tabs stay on one row that scrolls, each cut at its width, and the session's open pages sit at the end of that row as links to their own Herdr tabs. A box with a title on its border draws as a heading above a card, a `variant: "primary"` Button as Herdr's solid button, any other Button as an outlined one, and a dim `plain` Button as a quiet list row. Text that lays out in cells, such as block-character bars or names padded with spaces, keeps the terminal font so its columns line up. A view that draws one sentence shows it centered.
- The Herdr panel keeps showing the last Claude Code session's views while you focus a terminal that runs none, in place of a sentence asking you to focus one.
- A session that cannot show its views in Herdr shows why, with a Try again button, and a session still loading shows a spinner.
- A primary button `filledButton` draws carries `variant: "primary"`, so an app that is not the terminal draws it as its primary button. The terminal draws it as before.

### Fixed
- A session whose conversation is larger than 4 MiB keeps its connection to `cmod serve`. Claude Code refuses an HTTP answer over 4 MiB, so reading such a conversation, as the History view does, dropped the cmod plugin's connection and failed with `body of <n> bytes is over the 4194304-byte limit`. `cmod serve` now sends a large answer in parts the cmod plugin joins.
- History reads a conversation once. Before, each change while it showed read the whole conversation again, 56 MB for a long session. It now reads only the messages after the last one it holds, and keeps a finished subagent's messages.

## [8.4.0] - 2026-11-22

### Changed
- `cmod publish` no longer runs the mod's tests, `tsc`, or the linter. It runs only the checks that read what the release ships, such as the layout, the steps, the options, the `cmod` dependency, and the imports, then builds the release and validates it with `claude plugin validate --strict`. Run `cmod check` on each commit, on your computer or in CI, and publish that commit: before, a release ran every test again on a commit CI had just passed, which doubled how long each release took.
- In Herdr, every cmod view copy hosts the focused session: the `mod.open:cmod` window and a dock anywhere in a layout. So a view a slash command, a hotkey, or a press opens shows in Herdr, and a dock in a layout shows its own block, whatever its layout calls its nodes. A layout no longer names the dock with `"block"`, which cmod now ignores.

### Fixed
- Herdr draws every session's views again. A view with a box that grows, the cmod plugin's own Dashboard among them, failed with `expected a number, got nil`.
- Herdr no longer fails with `this Entity has been released and can no longer be mounted` when the shown view or the focused session changes.
- Herdr shows why a session shows nothing, in place of `This session shows no views.` over a raw error: a session that runs a cmod plugin from before this `cmod serve`, or that no cmod plugin of 7.0.0 or later holds, says to run `/reload-plugins` in it. Herdr no longer shows one session's view tabs over another session's.

## [8.3.3] - 2026-11-21

### Fixed
- `cmod serve` keeps answering every session while another cmod process writes the conversation index, such as the first `cmod sessions` after an update rebuilding it. Before, serve waited for that write and refused every connection until it finished, so sessions lost their providers, devices, and actions, and the browser app stopped, for as long as an hour. Serve now reads the index on a thread of its own, and a read of the index waits for the write while everything else goes on.
- Deleting an ended session through `cmod/Sessions` also takes its turns, contexts, tasks, and search text out of the conversation index. Before, they stayed in the index for good.
- The browser app shows when the last turn of a session on another device ended, as it does for a session on this computer.

## [8.3.2] - 2026-11-21

### Fixed
- `cmod/Providers` tells a `Change` when a mod's session code in your session starts or stops providing an interface, as it does for a program. Before, a mod waiting for a provider that another mod's `provide` adds in its own `setup`, such as rulebook's `rulebook/Rules`, never heard it arrive when that mod started later or reloaded. The test kit tells the same `Change` for a fake with no `program` that starts or leaves.

## [8.3.1] - 2026-11-21

### Fixed
- `cmod/Providers`, `cmod/Sessions`, `cmod/Devices`, `cmod/Terminal`, and `cmod/UI` type-check in every mod: `@cmodjs/core` declares them. Before, `cmod check` gave a mod none of them, so `providers('cmod/Providers')` failed its type check.
- A mod keeps hearing the providers it listens to after the cmod plugin restarts by itself, as `/reload-plugins` does after a cmod update. Before, the restart dropped every provider listener until the mod restarted too.
- `ready()` of a program another session holds never answers with the address of a copy that already exited: it reads the instance file again first, and waits for the new copy when the file is gone. Before, a call right after the copy stopped could reach its closed socket.

### Added
- The test kit starts a fake provider listed with `isStarted: false` when the test calls its `start()`, so a mod tests a provider that arrives after it, and hears its `cmod/Providers` `Change`.

## [8.3.0] - 2026-11-21

### Added
- Every message names the agent it belongs to in `agentType`: a task's message its task's agent, such as `Explore`, and a session's own message the agent the session runs, as `claude --agent` starts one. A `beforePrompt` listener hears it on a task's first prompt too, so it knows which agent a prompt starts without waiting for `onTaskStart`. `cmod sessions list` and `cmod/Sessions` `sessions` name a session's `agentType` as well.
- `cmod serve` provides `cmod/Providers`, which tells a `Change { interface, device }` each time a provider of an interface starts or stops on this computer or a device it reaches. A mod or program that waits for another mod's provider listens with `onChange({ interface })` and calls `providers(name)` again, instead of polling.
- Every session and task owner names its conversation file in `transcriptPath`, the file Claude Code writes, and a task owner its own file in the session's `subagents` folder.
- A `beforePermissionCheck` listener answers a `note`, alone or with `allow`, `ask`, or `refuse`, and Claude reads it with the result of the call it checked, as it reads a `beforeToolCall` note.
- The turn `beforeTurnEnd` hears has `isAfterRefusal: true` at each stop that follows a refusal, so a listener can let the agent stop the second time instead of refusing it for good.

### Fixed
- A session that asks `cmod serve` something while `cmod serve` starts again gets its answer from the new `cmod serve`: a request the old one never received goes out again once the session connects again. Before, it failed, so a session resumed at that moment started without its earlier turns and lost its color.
- `cmod serve` runs as a service on a computer where several marketplaces list cmod and a `cmod setup` recorded one of their copies. A session on another copy ran it only while the session lasted, so the computer's sessions went unreachable from your other devices.
- `cmod serve` moves to a new cmod within 5 seconds of its download, so what a release adds to it, such as `cmod/Terminal`'s `Shown` and `Pressed`, reaches every session and program without a restart of the computer. Before, it kept running the version it started on.
- A mod's service keeps its program after the program restarts. A session still on the mod's earlier copy could take the program over at that moment, so it ran inside that session and stopped when the session ended, until the service took it back.

## [8.2.0] - 2026-11-21

### Added
- `cmod serve`'s `cmod/Terminal` tells `Shown { session, place }` after it shows a session's terminal and `Pressed { session }` after it types into one, so a program that stops idle sessions hears an agent's use of one and keeps it running.

## [8.1.0] - 2026-11-21

### Added
- In Herdr, a view a mod opens shows in Herdr's panel beside the terminal. A layout that places cmod's Herdr mod in its panel with `"block": "<its id>"` hosts the focused session: a slash command, a hotkey, or a press that opens a view or page shows the panel and selects the view, and Claude Code's own Sidebar stays closed. `cmod/UI` `show` takes `{ isHost: true }`, `cmod ui show` takes `--host`, and `Open` carries `isAsked: true` for an open the person asked for.
- Agents read, type into, and show the terminal of every session that runs in Herdr with no other mod installed: `cmod serve` provides `cmod/Terminal` for each session in a herdr-core terminal, so `read_screen`, `press_keys`, and `show_session` work there.
- `cmod sessions read <part> <session> --transcripts <folder>` reads a conversation from a copied Claude Code folder through an index of its own, so a mod that keeps another computer's transcripts answers `cmod/Sessions` `read` for it without adding it to this computer's index.

## [8.0.1] - 2026-11-21

### Fixed
- `cmod publish` writes your mod's `hooks/register.js` unminified, so Anthropic's plugin directory can read it: each hook registers on a line of its own, and no name the directory keeps for `$`, `addHook`, or a hook's third parameter is declared twice. A bundle is larger for it: a mod that uses nothing takes about a third of Claude Code's 1 MB limit for a hooks module, where it took a fifth.
- The test kit's agents carry every field Claude Code 2.1.329 gives an agent, so a mod's tests type-check against it.

## [8.0.0] - 2026-11-20

### Added
- Views and pages. `mod.views.add(view)` adds a view that shows beside the session, and `mod.pages.add(page)` adds a page that fills a window, as a VS Code View and editor. Claude Code shows both as tabs of the Sidebar: a view in a panel titled with the mod's name, and a page at the Sidebar's full width. `props.surface` names the app that draws it. A view's or page's `isOpen` reads true the moment you call `open()` and false the moment you call `close()`. `cmod new` writes a view in `src/views/`.
- Every app draws your mods' widgets, views, and pages through the `cmod/UI` interface: `widgets`, `views`, `pages`, `draw`, `press`, `open`, `close`, and `show`, with the events `Change`, `Redraw`, `Open`, and `Close`. Each session's cmod plugin answers it for its own session, and `cmod serve` sends each call to the session it names. `cmod ui list`, `draw`, `press`, `open`, `close`, `show`, and `follow` make the same calls from a terminal. A mod writes each part once, and it works in each app.
- A widget's `render` reads `context.surface`, the app that draws it.
- The browser app draws every session's views and pages through `cmod/UI`, the cmod plugin's own Dashboard, History, and Settings among them. A view or page any app shows counts as `isShown`.
- The Herdr app draws your mods' widgets, views, and pages beside its terminals, through cmod's Herdr mod, which `cmod serve` places in `mods/cmod/` of Herdr's home when Herdr is installed. It shows the session of the focused terminal. `herdr-app do mod.open:cmod` opens it as a window over any layout, and a layout places it as a block with `{ "mod": "cmod", "props": { "show": "views" } }`, or `{ "show": "widgets", "area": "belowPrompt" }` for a status bar. A page opens as a Herdr tab. A mod writes no Herdr code.
- A program provides interfaces for every session on the computer: it calls `connect()` from `@cmodjs/core/rpc.js`, then `provide` from `mod.js`. `cmod serve` holds every program's providers and carries each call to the one it names. The `Connection` `connect()` returns has `call`, `listen`, `tell`, `ask`, and `close`. A program in another language speaks the same JSON-RPC over HTTP on `serve.sock` in the cmod store.
- `NotHeld` from `@cmodjs/core/rpc.js`. A `cmod/Sessions` provider throws it for a session it does not hold, so cmod asks the next provider.
- `program(...).provider(name)` resolves with the program's provider of an interface once the program provides it, so a mod waits for a program that only provides and prints no address. Its `ready()` rejects and points at `provider(name)`. Such a program counts as started once it provides, and restarts on a new build or version as every program does.
- `cmod/Devices` connects your devices. A mod's program that links them, over ssh, a tailnet, or a relay, provides it, and names each other device with the `address` where its `cmod serve` listens, or carries that device's messages with `send` and `Message`. `cmod serve` then reaches each device's `cmod serve`: `providers(name)` lists that device's providers, each `InterfaceProvider` names its `device`, and `sessions.list`, `sessions.get`, `sessions.search`, and every action reach that device's sessions.
- `provide` returns a `Provided`, whose `tell` tells one of the interface's events to every `on` listener on that provider, and whose `ask` asks every `before` listener and resolves their answers. Both work from session code too, where only a program told events before.
- A call to a provider's method fails with `<interface>.<method> passed its 30 s deadline` after 30 seconds, as a `mod.dependencies` call does, and cancels the request it left with the provider.
- A session holds `status`, which is `busy`, `shell`, `idle`, or `waiting`, `waitingFor`, the dialog it waits on, `contextPercent`, how full its context is, `lastTurn`, how its last turn ended, and `device`, the computer it runs on. `cmod/Sessions` tells a `Change` with `part: 'status'` when one of them changes. `list_sessions` prints each session's device and what it waits on.
- `mod.cacheFolder` holds what a mod can build or download again, such as an index, outside its data folder. A mod's program gets `CMOD_DATA` and `CMOD_CACHE`, as an install step does.
- `cmod data` prints the data folder of each mod cmod set up, and `--json` prints `[{ mod, folder }]`, so a program that moves your work to another computer knows what to copy. It leaves out cache folders and secrets.
- `settings.onChange` hears a settings file change once Claude Code loaded it, so `read` answers the new values there.
- `testMod(myMod, { providers })` fakes a provider of an interface, as another mod, a program, or a program on another device, and `tested.providers[i]` tells its events, asks its `before` listeners, and takes it away with `remove()`. `tested.shown.view` reads the view the mod shows.

### Changed
- `mod.sidebar.add` is gone. Write `mod.views.add(view)` with a `ViewInit` for a part that shows beside the session, or `mod.pages.add(page)` for one that fills a window, which now draws at the Sidebar's full width with no panel around it. An id is unique across a mod's widgets, views, and pages, so give a widget and a view that shared one their own.
- `mod.settings.add` takes a `ViewInit` and returns a `View`. A `Step`'s `render` gets `ViewProps<undefined>` in place of `PageProps`.
- `Image`, `Svg`, and `Raster` need `label`, their accessible name, which replaces `alt`. Write `<Image label="…" />` where you wrote `alt`.
- `mod.provide` is gone. Import `provide` from `mod.js` beside `providers`, and call `provide(name, methods)`.
- A `program` job takes no `provides`. The program calls `connect()` from `@cmodjs/core/rpc.js` and then `provide`, and the mod waits for it with `program(...).provider(name)`.
- `settings.beforeFileChange` is now `settings.beforeChange`.
- `startTask`'s `machine` is now `device`, and so is `start_session`'s. A `beforeTaskStart` listener answers no `{ result }`: a mod's program that starts sessions on another device provides `cmod/Sessions` and answers its `startTask`.
- A program that serves another device's sessions provides `cmod/Sessions`, which replaces `cmod/SessionStore` and `cmod/Session`, and holds no listeners. It throws `NotHeld` for a session it does not hold, which a program in another language answers as the JSON-RPC error code `-32098`, and tells a `Change` with `part: 'running'` when one of its sessions stops running.
- A mod hears only the session it runs in, as a VS Code extension hears only its own window. The `on` methods of `sessions`, such as `sessions.onPrompt`, are gone, a session from `sessions.list` or `sessions.get` has no `on` or `before` methods, and a background task's `owner` takes no listener. Listen on `sessions.current` and its parts. A mod built on an older `@cmodjs/core` that listens on `sessions` hears only its own session.
- A `cmod run` script hears no session: its `on` and `before` methods throw, and it ends once its top level has run. It imports `provide` and `providers` beside `sessions`.
- Each command is a noun, then a verb. `cmod options <mod>` is now `cmod options get <mod>`, `cmod option` is `cmod options set`, `cmod secret` is `cmod secrets`, `cmod hotkey` is `cmod hotkeys set`, `cmod settings <mod>` is `cmod settings update <mod>`, and `cmod rules` is `cmod rules sync`. `cmod history` is `cmod sessions`, with `list` for `sessions`, `read <part>` for each part, and `--every-project` for `--all`. The old forms still run, left out of `cmod --help`.
- A press in the browser app reaches its handler with `surface: 'browser'`, where it was `'desktop'`. A press in the Herdr app has `surface: 'herdr'`.
- `cmod download` puts a program in `$CMOD_CACHE/bin/`, the mod's cache folder. Run a downloaded program by its name, which cmod links into its programs folder, where you wrote `${mod.dataFolder}/bin/<program>`. `$CMOD_DATA/bin/<program>`, where cmod 7 put it, links to the same file, so a mod that still runs that path keeps working. `cmod setup` moves each program cmod 7 downloaded the same way, and moves no other file in `$CMOD_DATA/bin/`.
- Every mod's secrets live as plain values in `secrets.json`, which only you can read, on macOS too, so a Mac nobody sits at never waits on a keychain prompt. A secret an older cmod sealed is opened once with the `cmod Safe Storage` key in your login keychain and written back plain.
- A mod built on `@cmodjs/core` 8.0.0 runs on cmod 8.0.0 or later, so `cmod check` writes `>=8.0.0` for its `cmod` dependency.
- A session whose cmod plugin is 7.0.0 keeps reading and acting on sessions, and warns nothing, until you press Reload.

### Fixed
- A press in the browser app runs on any control the screen still shows, however often the screen drew again since. Through 7.0.0 a press on a screen two drawings old, such as `done` on a reply, was dropped without a word. A press on a control the screen no longer shows is refused.
- Settings lists every mod the session loaded, where it listed only the mods cmod set up.

## [7.0.0] - 2026-11-19

### Added
- Claude reaches your other sessions through cmod's tools: `start_session`, `list_sessions`, `search_sessions`, `read_session`, `message_session`, `stop_session`, `end_session`, `fork_session`, and `delete_session`, and `read_screen`, `press_keys`, and `show_session` reach a session's terminal through a mod whose program provides one. The rules cmod adds for Claude tell it to use them, and never to parse transcripts itself.
- `cmod run <script>` runs a TypeScript script that imports `sessions` from `@cmodjs/core/mod.js` and reads and drives every session, with the `before` and `on` listeners a mod gets.
- Interfaces: several mods answer one name, such as `anyhost/Platform`. A mod types one on `CmodInterfaces`, provides it with `mod.provide` or a `program` job's `provides`, and a caller asks `providers(name)` for every mod and program that answers it, with typed methods and `on` and `before` events. A program serves its interfaces as JSON-RPC over its address.
- `sessions.get(id)` finds a session by id, running or ended. A `Session` gains `end()`, `visit(at?)`, `delete()`, and `visitedAt`.
- `fork` takes `isBackground: true` for a background session on a copy of the conversation, and `at` for a copy that ends at a message. cmod writes the copy itself.
- A `Prompt` sent to a session that ended resumes it in the background.
- `startTask` takes `machine`, and a `beforeTaskStart` listener answers `{ result }` with the id of a session it started itself, such as on another machine.
- A mod's program that provides `cmod/SessionStore` and `cmod/Session` serves the sessions of other machines, so `sessions.list`, `get`, `search`, every action, every listener, and the browser app reach them.
- A `program` job takes `processType`, launchd's class for a service: `Interactive` runs one you wait on at the priority of an app on a loaded Mac.
- One `cmod serve` per computer, a service of launchd's `Interactive` class, serves every session's reads, actions, and listeners on a socket only you can open, and the browser app.

### Changed
- A `before` or `on` listener on another session gets its own `timeoutMs`, up to 10 minutes, where it got 5 seconds before. A listener whose session or machine is gone stops being asked at once.
- `clone(task)` is gone. Write `fork({ ...task, isBackground: true })`.
- A mod that styles Markdown provides the `cmod/Style` interface, which cmod adds for a mod with a Markdown style, where its parts said `stylesMarkdown` before. A mod built on an older `@cmodjs/core` still counts as a styler.
- A mod built on `@cmodjs/core` 7.0.0 runs on cmod 7.0.0 or later, so `cmod check` writes `>=7.0.0` for its `cmod` dependency.
- A session whose cmod plugin is older than 7.0.0 keeps working, and reaches other sessions and the browser app once you press Reload.

### Removed
- Claude's `start_background_agent` tool is gone. `start_session` starts a background session instead.
- `cmod history follow` no longer runs in each session, and the cmod plugin's `before` folder and the `watch`, `before`, and `answer` relays are gone. `cmod serve` deletes the `before` files of sessions that ended.

## [6.3.0] - 2026-11-17

### Added
- History, a tab of the Sidebar that maps the session you are in. `meta+h` shows or hides it, and `/history` opens it. Each prompt is a row with its time and how many tools ran and failed for it, and opening one shows Claude's replies, tool calls, Skills, files read, and your mods' notes, with each subagent under the call that started it, marked `running` until it ends. Press a row to scroll the conversation to it. Find, the Show filter for prompts, tools, and errors, and the Timeline narrow it down. It follows the conversation while it is open, and the browser app shows it as a tab too.
- A hotkey a newer cmod adds binds at that cmod's first start, so `meta+h` binds on a computer whose cmod already bound `meta+0` and `meta+m`. A combo you rebound or took off stays as you left it.

## [6.2.2] - 2026-11-17

### Fixed
- The test kit draws the `Progress` element Claude Code 2.1.325 added, so a mod that type-checks against Claude Code 2.1.325 or later compiles, and a mod test that draws a `Progress` runs.

## [6.2.1] - 2026-11-17

### Fixed
- `cmod unlink` switches back to the installed copy of a mod at once. The program `cmod link` builds from your checkout now sits beside the released program instead of over it, so unlinking points the mod back at the release it already has, with no download and no moment when the mod's program is missing. Through 6.2.0, unlinking deleted both and downloaded the release again, and a mod's service could not restart until the download arrived.
- A checkout linked before 6.2.1 built over its released program. Run `cmod link` on it again, then delete `bin/<program>/<version>/<program>` in the cmod store, and its next `cmod unlink` downloads that release once.

## [6.2.0] - 2026-11-17

### Added
- `parseShell` names the command that runs each command. A `ShellCommand` from `shell.js` carries `runner`, the index in `commands` of the `sudo`, `xargs`, `find -exec`, `bash -c`, or other command that runs it, and none for a command the line's own shell runs. So a mod can tell `find . -exec rm {} \;` from `find . -name x; rm y`, and tell an `rm` your shell runs, which reaches a shell function or alias, from one another program runs, which is `/bin/rm`.

### Fixed
- A `find -exec` action reads and writes the paths the `find` starts from. `find /etc -exec rm {} +` wrote a file named `{}` in the working folder, so a `write: '/etc/**'` rule of the `permissions` job and a tool call's `files` missed it, while `find /etc -delete` was caught.

## [6.1.1] - 2026-11-16

### Fixed
- `cmod unlink` and `cmod remove` of one copy of a mod keep the mod's data and secrets while Claude Code still has another copy, such as the installed copy beside a linked checkout. They set up the copy that stays, where they used to run the uninstall step and delete the mod's data folder and secrets, which left that copy not set up and signed out. The uninstall step runs only once no copy is left.
- A linked mod whose program builds with `bun build --compile` builds once per change again. Bun 1.4.4 leaves an 89 MB `.<hash>-00000000.bun-build` file in `cli/` after every compile, `cmod watch` read that file as a new change, and rebuilt the program every few seconds, filling the disk and offering Reload over and over. cmod now deletes the file each build it runs leaves.

## [6.1.0] - 2026-11-14

### Added
- Mods' web apps open from each of your machines through Tailscale, with nothing to set up. A program a mod marks `isWebApp: true`, beside `singleInstance` or `isService`, goes on your tailnet once Tailscale is signed in with HTTPS on, at `https://<computer>.<tailnet>.ts.net:<port>/`, which stays the same across restarts, and `ready()` resolves it as `tailnetUrl`. cmod takes it off your tailnet when the program stops and when the mod is removed.
- cmod's browser app is one of them: `cmod web` prints its tailnet address, and it answers only you there, by your Tailscale login.
- A web app gets `CMOD_TAILNET_NAME` and `CMOD_TAILNET_LOGIN`, so it answers a request through your tailnet only when it comes from you, never from someone else on a work tailnet or a device you shared.
- Settings shows each web app's tailnet address on its mod's page, or why it is not on your tailnet and how to fix that. `Open web apps from your other machines, through Tailscale`, under cmod, Preferences, turns it off.

### Changed
- A mod built on `@cmodjs/core` 6.1.0 needs cmod 6.1.0 or later, because its programs run through the newer `cmod program`. `cmod check` raises the mod's `cmod` dependency to `>=6.1.0`.

## [6.0.4] - 2026-11-13

### Changed
- `cmod publish` runs the checks of `cmod check` first, and releases nothing when one fails, so a mod whose types, lint, tests, or imports fail never reaches the people who install it. Where `cmod check` would write a fix, such as the options `defineMod` declares, `cmod publish` fails that check and changes no file, `--dry-run` included. Run `cmod check`, commit what it wrote, then publish.
- `cmod check` reads the imports of only the files the release ships, so a folder your `"files"` list leaves out, such as a library beside the mod, may import `claude-code`.

## [6.0.3] - 2026-11-13

### Changed
- A mod whose setup needs you shows `Finish setting up` with the step it waits on, such as `Step 1 of 2: Sign in to GitHub` or `Enter one setting`, and a Continue button that opens it. Before, it showed `Installing`, `Waiting for your answer`, and Answer.
- `cmod setup` sets up the version Claude Code installed, your `cmod link` checkout or the copy `/plugin` installed, whatever folder it is given. A version you install through `/plugin`, older or newer, is set up as you chose. A `claude --plugin-dir` session over an installed mod runs on the installed program, so run `cmod link` to make a checkout the version your computer runs.
- The install record says which session and process asked for each setup, as `installedBy`.

### Fixed
- A session still running an older copy of a mod no longer sets your computer back to it. Before, a session left open for days put a mod's old program and service back when its plugins restarted, and the old service could break data the newer version wrote. Only a session on the version set up now writes or removes a mod's service, and a session on any other copy uses the running one.
- A step whose `isDone` check fails shows the failure and opens nothing, because a check that fails is not a step for you to do. Before, it opened the installer on that step.
- Mods that start while cmod downloads its new program are answered at once. The cmod plugin starts beside the download, and only its own runs of the cmod program wait for it. Before, every mod that called cmod during the download was refused with `cmod is installing`, and a session forked then started without the session values of the conversation it came from. While it downloads, cmod shows `Downloading the cmod program` with its progress, and a failed download shows its error once, with Retry.

## [6.0.2] - 2026-11-11

### Fixed
- A mod that starts while cmod installs no longer writes `the cmod plugin did not hear about its pages and widgets: cmod is installing` to the Log. The cmod plugin asks every mod for its pages and widgets once it starts, so nothing was lost.

## [6.0.1] - 2026-11-11

### Changed
- The mod author docs show each example as a mod named `my-mod`, the name `cmod new` uses, and write a value that stands for anything as a placeholder, such as `<mod>` or `<option>`. The help of `cmod hotkey`, `cmod option`, and `cmod secret` names `my-mod` too.

## [6.0.0] - 2026-11-11

### Added
- A `Button` takes `href` in place of `onPress` and opens that web page on your own device, in every terminal. In the terminal cmod opens it by the rule Claude Code uses for its own links: with the program `BROWSER` names, else `open` on macOS and `xdg-open` on Linux. Over ssh, or on Linux with no display, it copies the link and shows `Copied the link`, because the browser is on another computer. The desktop, phone, and VS Code apps draw an `https:` link as their own link, and the browser app draws it as a link styled as a button.
- `@cmodjs/core` exports every type its API uses, so a mod imports nothing from `claude-code`. `ui/elements.js` exports each element's props, such as `BoxProps`, `ButtonProps`, and `Color`, and `Press`, what `onPress` gets. `mod.js` exports `ProcessRunOptions`, `ProcessRunResult`, `ProcessSpawnOptions`, `Subprocess`, `HttpOptions`, `HttpResponse`, `StatOptions`, `ModelCompleteRequest`, `ModelCompleteOptions`, `ModelCompleteResult`, `Settings`, `AskOptions`, `PaneScroll`, and `PaneClose`. `register.js` exports `AddHook` and `PluginOptions`, the types of `register`'s parameters.
- `cmod check` fails a mod file that imports `claude-code`, and names where each type comes from instead. A provider's types file still adds to the module with `declare module 'claude-code'`.

### Changed
- A component returns `JSX.Element` and takes `JSX.Children`, which need no import, where it returned `RenderElement` from `claude-code`. Every `render` in the API is typed that way.
- `cmod web` opens the browser app by the same rule as a `Button` with `href`. Over ssh it prints the address and says to open it yourself.
- A mod on this `@cmodjs/core` needs cmod 6.0.0, the first whose cmod plugin opens a `Button`'s `href` on a page or widget it draws.

### Removed
- `Link` is gone from `ui/elements.js`. A control that opens a page is a `Button` with `href`, and a link inside text is a `Markdown` link. A page or widget drawn by a mod on an older `@cmodjs/core` still draws its `Link`.

## [5.13.4] - 2026-11-11

### Fixed
- A session you started with `claude --plugin-dir <checkout>` no longer shows `Plugins changed` for that checkout when you have it linked too. Claude Code reloads the checkout in that session by itself, and cmod now counts a change as loaded once the mod started again after it, whatever started it.
- A change to a checkout you linked offers Reload 35 seconds after your last change and never while Claude works, so a burst of edits shows one toast, after the turn. 35 seconds is the longest Claude Code takes to reload a `--plugin-dir` checkout by itself: it checks the folder every 30 seconds once it has gone a minute without a change. An update, install, or removal still offers Reload at once.
- The `Plugins changed` toast names each linked mod that changed, such as `notes changed. Reload to use them in this session.`

## [5.13.3] - 2026-11-11

### Changed
- A session working inside a checkout you linked with `cmod link` no longer reloads by itself when a change there builds. It shows the `Plugins changed` toast with a Reload button, as every other session does. To have your edits reload without pressing anything, start the session with `claude --plugin-dir <checkout>`: Claude Code then reloads the checkout itself between turns, in that session only.

### Fixed
- A message you type while Claude works no longer ends the turn for cmod. cmod read Claude Code's queued copy of the message as a new prompt, so a mod heard the turn end and a new one start while the turn still ran, and a waiting reload was queued mid-turn as `Prompt from the cmod plugin /reload-plugins`. The message now counts once, when it enters the conversation.
- A mod's `before` listener for notes, notices, and replies is asked once about a queued message, when it enters the conversation, where it was asked once more while the message waited in the queue.

## [5.13.2] - 2026-11-10

### Fixed
- `cmod publish` deletes the folder it builds the release in once the release is out, where every publish left one in the system's temporary folder. `--dry-run` keeps it, so the files it lists stay there to read.

## [5.13.1] - 2026-11-07

### Changed
- Every toast keeps `✕` at the right end of its first line, so a stack of toasts closes with presses in one spot, and draws its other buttons on the left, on a line under its message, with the time after them. The mod's name sits in a column 16 characters wide, so the messages and buttons of every toast line up, and a longer name shows whole. An error toast's buttons start with `Report`, then `Retry` and the fix buttons. `Hide` is now `✕`, and still keeps the same failure hidden in later sessions.

### Fixed
- A new session no longer shows `Hears nothing from session …` and `Changes nothing in session …` from every mod. cmod held each mod's subscription at a session start until its own setup finished, up to 9 seconds, and under load the subscription ran past Claude Code's 10-second hook budget. cmod now takes each subscription at once and serves it when it is set up.
- A new session on a loaded computer no longer shows `Claude Code stopped its SessionStart hook` or `stopped its cmod.call hook`. A hook that waits for a mod to start waits at most 5 seconds, half of Claude Code's 10-second budget, where it waited 9 and left the hook 1 second for its own work.
- `cmod watch` exits once the session that started it ends, so a Claude Code that crashed or was killed leaves no watcher running until the next cmod update.
- A tool call whose input Claude Code refuses, such as a Read with no `file_path`, lists no files and no longer logs `the Read call lists no files` as a warning.

## [5.13.0] - 2026-11-06

### Added
- `mod.log(text, { level: 'error' | 'warning' })` sends a failure the mod works around to the Log in Settings and `cmod log`. An error toasts only where a thrown failure would, in a session inside the mod's checkout, and a warning never toasts. Use it in place of `mod.toast.error` for such a failure, which reaches no Log and shows in every session.

### Changed
- A failure every session meets at once no longer toasts in every session. A shared program that stopped, cmod's check of the plugins, a teardown, and reading which linked mods fail to build now toast only where their author works, and every session keeps them in the Log.
- A failure caused by a call another mod did not answer, because it was installing or Claude Code stopped its hook, goes to the Log as a warning and shows no toast. The mod that did not answer logs its own failure, so one overrun no longer shows as an error from every mod that called it.
- A failure whose Log call cmod does not answer, such as while cmod installs or under heavy load, tries the Log again after 10 seconds, 1 minute, and 5 minutes, and shows its toast only if cmod still has not answered.

### Fixed
- The test kit refuses a page, pane, widget, or style whose `hover` names no `scope` and has no `Box` with a key around it, as Claude Code 2.1.318 refuses it and draws the Sidebar blank.
- An installer step redraws when its mod's state changes while it shows, such as a sign-in that finishes or a progress line. Before, it stayed drawn as it was until the person pressed Next or Finish.
- A mod's program uses less CPU while it runs. The cmod process that keeps it running checked its session every 5 seconds by starting `ps`, which cost 22.5 seconds of CPU over 8 hours. It now checks with no new process.
- `cmod options <mod>` with no `--project` runs `git` only for a project that has an `options.json` for the mod. Before, it ran `git` once for every project cmod knows of, 54 on one Mac, which took up to 11 seconds of CPU per call.

## [5.12.2] - 2026-11-05

### Fixed
- A linked mod no longer fails with `<mod> does not build: ENOENT ... lstat '.../builds/<id>.lock/<pid>'` when two cmod commands build it at once, such as `cmod watch` and an update. A cmod waiting for a lock could delete the holder's file in the moment the holder let go and took the lock again, so both built at once and the first failed when it let go.

## [5.12.1] - 2026-11-05

### Fixed
- A mod's `singleInstance` or `isService` program now restarts on a new version or a new build of its linked checkout within a few seconds, whichever cmod started its running copy. In 5.12.0 only a copy started by cmod 5.12.0 restarted, so a session open since an older cmod kept the old server running until it ended. `cmod setup`, `cmod link`, `cmod watch`, and `cmod download` now stop the running copy themselves once they change the program, and a failed install step that puts the old version back stops the new version's copy the same way. A build that writes the same bytes still restarts nothing.

## [5.12.0] - 2026-11-05

### Fixed
- A linked mod's failure, `<mod> does not build` included, now shows its toast only in a session whose project folder is the mod's checkout or inside it, where you work on the mod. Every other session keeps it in the Log, which `cmod log` and Settings' Log show, and shows no toast. Before, one broken config of a linked mod showed in every session of every project.
- One failure that reaches several listeners of a mod, such as `beforeToolCall`, `beforePrompt`, and `beforeSessionStart` failing with the same error, now shows one toast that counts the repeats beside its time, and Hide on it hides them all.
- A new session no longer shows `Could not read the tasks it listens under`, `drew nothing`, or `did not list its widgets` with `is installing. Try again when it's ready.` while cmod downloads its program or a mod runs its install. A call to cmod or to a mod that is installing now waits for the install, up to 9 seconds, as a call to a mod that is starting already did, then answers. A drawing never waits, so the prompt band and the Sidebar keep drawing while a mod installs, and cmod draws the mod's widgets and pages once it starts. When an install takes longer than 9 seconds, cmod tells the mod which mods style markdown and the session's color once it starts, Settings shows the mod without a warning, and a mod reads the tasks it listens under again at the next change, with no toast and no Log entry for the wait. A mod built on an older `@cmodjs/core` gets the wait on its calls to cmod from this cmod, and its own answers wait once it is rebuilt on this `@cmodjs/core`.
- A linked mod no longer shows `<mod> does not build` with `ENOENT: no such file or directory, lstat '~/.local/share/cmod/builds/<id>.lock/<pid>'` when you change it while its program still builds. `cmod watch` then started a second build of the same program, which took the build lock the first one still held, and whichever build ended last failed to let go of it. The second build now waits for the first, then builds your latest change.
- `cmod publish` uploads the program builds that its `SHA256SUMS` lists. Before, a `cmod watch` of the linked checkout could rebuild `cli/dist` between the hash and the upload, so a release shipped a build whose hash did not match, and cmod refused to install it on that machine. Publish now copies each build while it still holds the build lock, then hashes and uploads those copies.
- A program that fails to build shows the last five lines of its build's output, so the compiler's error appears with make's summary after it. Before, it showed only the last line, such as `make: *** [...] Error 1`.
- `<mod> does not build` no longer shows while Claude is still changing the mod. A build failure written during the session's turn waits for the turn to end, and shows only if the mod still fails to build then, because a change across several files leaves the mod unbuildable for a while between its edits.
- The browser page keeps the read and done marks you set just before `cmod web serve` stops or restarts. Before, two marks set in quick succession could be written out of order, and a stop right after a mark could lose it, so a session you had marked done came back as Replied.
- The `Plugins changed` toast names a plugin once when two of its copies changed, such as `cmod` from both its marketplace and your linked checkout, with the version the session loads at the reload. It read `cmod updated to 5.10.0, cmod updated to 5.11.0`.
- A mod's `singleInstance` program, such as a server every session shares, now restarts on the new program a few seconds after an update of the mod or a build of its linked checkout. The old copy stops before the new one starts, and every session reaches the new copy's address, a mod built on an older `@cmodjs/core` included. A build that writes the same bytes restarts nothing. Before, the copy kept the program it started with until every session closed, so a server kept raising an error its update had fixed. A program that runs as a service restarts the same way, so a build of its linked checkout now restarts it too, and `cmod setup` no longer restarts services itself, so a service restarts once per update.

## [5.11.0] - 2026-11-05

### Added
- Run every Claude Code session on your computer from one page in your browser. `open in browser` on the Sidebar's key bar, or `cmod web`, opens `http://127.0.0.1:<port>/`, which lists every running session of every project under Needs you (a permission prompt, a question, or a turn that failed or was stopped), Replied, Working, and Idle, each with why it is there, such as `Wants to run Bash: git init` or the tool it runs now. Open a session to read its conversation, type a prompt that runs in that session as yours, or stop its turn, which leaves a command Claude ran running in the session's background and says so, and use the tabs beside it for its Dashboard, pages, and Settings. `j` and `k` move, `Enter` opens, `Esc` goes back, `e` marks a reply done, and `u` marks it unread. A permission prompt or a question is still answered in the session's terminal. The page needs no sign-in, and answers only on 127.0.0.1. `open in browser` turns the page on, and Settings turns it off, under cmod, Preferences, `Show the Sidebar in your browser`.

### Fixed
- A program that runs as a service can run `cmod` commands that need Claude Code, such as `cmod options`. Before, they failed with `claude is not on PATH`, because a service has neither the session's `PATH` nor Claude Code as its parent. The service now names the Claude Code of the session that wrote it, by the path Claude Code's updates keep, such as `~/.local/bin/claude`, so a Claude Code update neither restarts the service nor leaves it pointing at a deleted version.
- A service that the computer took but could not start is removed as `cmod remove` removes it, with its unit, its systemd enable link, and its record, and the program fails with the service manager's error. Before, cmod ran the program in the session instead, and on Linux left a dangling link in `~/.config/systemd/user/default.target.wants`. A computer that does not take the service at all still runs the program while a session is open.
- A service whose program never starts within 15 seconds is removed the same way, so a broken service no longer restarts at every login. Sessions that start a mod at the same moment, as every open session does after an update, now write and load its service one at a time, and wait for `cmod setup` of the mod.
- A service that fails to start on macOS says where its error is. Its program's standard error now goes to `~/.local/share/cmod/services/<mod>/<program>.log`, which stays after cmod removes the failed service, and the error names that file. Before, it named `launchctl print`, which finds nothing once the service is removed, and the program's own error was lost. Once the log passes 1 MiB, it keeps only its newest 512 KiB, so a program that fails at every restart never fills the disk. A program that exits at once now counts as failing to start. Before, a service could report it started because its program held cmod's lock for a moment before it exited. Linux keeps the program's output in `journalctl` as before.

## [5.10.0] - 2026-11-05

### Changed
- A mod built on `@cmodjs/core` 5.10.0 runs on cmod 5.10.0 or later, which can stop a service the mod dropped. `cmod check` writes the new minimum, and a session on an older cmod updates it by itself.

### Fixed
- A service a mod no longer runs stops. When a mod's new version drops `isService` from a `program`, or renames the program, the first session that starts that version stops and deletes the old launchd agent or systemd user service, so the computer stops running a program the mod no longer ships at every login. A service the new version still runs keeps running, and a mod with no service starts as before.

## [5.9.0] - 2026-11-04

### Added
- A mod's program can run whenever you are logged in, with no Claude Code open. `program({ command, isService: true })` makes it a service of the computer: a launchd agent on macOS and a systemd user service on Linux, which starts at login and again whenever the program exits, while every session reaches the one running copy through `ready()`. The first session that starts the mod writes the service, `cmod setup` restarts it on each new version, and `cmod remove` stops and deletes it, so a mod writes no service file. Settings shows `Runs as a service of this computer` on the mod's page, and `cmod list` names the program. On a computer that does not take the service, such as a Linux machine without a systemd user session, the program runs while a session is open, as a `singleInstance` program does.

### Changed
- A mod built on `@cmodjs/core` 5.9.0 runs on cmod 5.9.0 or later, because its `isService` programs need the newer cmod program. `cmod check` writes the new minimum, and a session on an older cmod updates it by itself.

## [5.8.0] - 2026-11-04

### Fixed
- A Sidebar page whose `render` throws draws `The <title> page could not draw: <error>` in its place, and a widget that throws draws nothing. Before, the cmod plugin kept showing the page's or widget's last drawing, with buttons that looked pressable but no longer ran anything.
- A press cmod cannot deliver now shows a toast. A button from an older drawing shows `The <mod> button was from an older drawing, so nothing ran` and the page draws again, and a press the mod refuses for another reason shows its error at once, even for an installed mod. Before, both went only to the debug log or the Log, so the press was lost with no message.
- `@cmodjs/core` now takes under a fifth of Claude Code's 1 MB limit on a mod's hooks module, instead of two fifths. A mod that uses nothing went from 426,917 to 200,061 bytes, and the inbox mod from 968,696 to 529,044. Only the cmod plugin bundles the code that reads conversations and serves widgets and pages, and `cmod publish` minifies whitespace and identifiers, which `claude plugin validate --strict` accepts.
- A linked mod's program no longer runs older code than the mod. `cmod watch` builds it again, at the same version too, after a change to a file its build reads: one in `cli/`, or one its JavaScript or TypeScript entry imports, such as the mod's own `src/`. So a program such as the inbox's browser view restarts on the new build and reads the data the mod now writes. A change no program build reads builds no program. A program build that fails shows as the mod's build failure, the last program that built keeps running, and a build that writes the same program leaves its running copy alone.

## [5.7.0] - 2026-11-04

### Changed
- A session whose plugins changed no longer reloads by itself. It keeps running what it loaded and shows one `Plugins changed` toast with a Reload button, which names each plugin updated, turned on, or turned off, and updates in place as more change. Reload pressed while Claude works reloads when the turn ends. Only a session working inside a linked checkout reloads by itself after that checkout builds, so an edit to a linked mod no longer reloads every open session. The corner toasts after a reload are gone, because the offer named each change.
- Every toast takes the band's whole width, with its close button at the right end of its last line, so pressing one spot again and again closes a stack of toasts.

### Fixed
- An older session keeps hearing the other sessions after a newer cmod replaces the conversation index. Before, it showed `Stopped hearing the other sessions` for good.
- `cmod check` skips every file git ignores, such as scratch work in an ignored `docs/agents/` folder, so a file no release holds no longer fails the imports, metadata, or binaries check.
- `cmod check` keeps a minimum cmod you write in `.claude-plugin/plugin.json` above the oldest cmod your `@cmodjs/core` runs on, such as `>=5.6.0` for a mod that calls `page.focus`, and `cmod publish` releases it. Before, `cmod check` lowered it to that oldest cmod, `>=5.4.0`, and `cmod publish` refused any other range, so a mod could not require the cmod it needs. A minimum below that oldest cmod is still raised to it.
- A `beforePrompt` listener with `onFailure: 'refuse'` drops the prompt when Claude Code stops cmod's own prompt hook before the listener answered, with the mod and the stop as the reason. Before, the prompt reached Claude. A session no mod gates still lets its prompts in.
- Every other `before` listener with `onFailure: 'refuse'` holds too when Claude Code stops cmod's own hook before the listener answered: `beforeToolCall` and `beforeTaskStart` deny the call or the spawn, `beforeAttachedFile` and `beforeInstructionFile` drop the attachment, `beforeContextEnd` skips the compaction, and `beforeTurnEnd` keeps Claude working, each with the mod and the stop as the reason. A prompt, tool call, spawn, attachment, compaction, or stop that waits on cmod's setup after cmod installs itself or recovers from a failed start is refused once cmod's 9 s start limit passes, because cmod has not yet read which mods refuse it. Before, each of them went through ungated.
- A mod's release is about 35 KB smaller, and a mod that styles reply blocks with `Paragraph`, `List`, or another kind from `ui/markdown.js` about 110 KB, because `@cmodjs/core` ships the packages it bundles, the markdown reader among them, minified. So a mod that styles reply blocks fits under Claude Code's 1 MB limit on a hooks module again: the inbox mod's went from 1,084,988 to 974,028 bytes.
- A resumed session no longer waits up to 2 minutes for another cmod that holds the conversation index. cmod reads the session's earlier turns without writing the index, and a session no `before` listener gates never waits on them, so Claude Code no longer stops cmod's prompt, Stop, and transcript hooks while it waited.

## [5.6.0] - 2026-11-04

### Added
- `page.focus(key)` and `pane.focus(key)` move the keyboard once to the `Button`, `Input`, or `Select` the page or pane drew with that key, such as an answer box from the page's own `a` key. Unlike `autoFocus`, which takes the keyboard each time the Sidebar shows, the box does not take it back after the person leaves it, so the page's other keys keep working. `tested.shown.page.focusedKey()` and `tested.shown.pane.focusedKey()` name the element that holds the keyboard in a test.

### Changed
- cmod starts in about half the time, because it loads only the command it runs.

## [5.5.4] - 2026-11-03

### Fixed
- `/clear` no longer leaves `session <id> ended without clearing its before listeners` or `did not hear of a before listener` in the Log. cmod mistook the conversation it had just left for another session that had crashed.

## [5.5.3] - 2026-11-03

### Fixed
- Removing, unlinking, or turning off a mod that has widgets no longer leaves `<mod> did not list its widgets` in the Log. The automatic reload asked the mod for its widgets before it saw the mod was gone.

## [5.5.2] - 2026-11-03

### Fixed
- The cmod plugin starts without waiting to read the version of every plugin you have installed, which 5.5.1 made it do. A call between mods still waits for that read, so a mod you have installed never counts as uninstalled while cmod starts.

## [5.5.1] - 2026-11-03

### Fixed
- A mod you uninstalled or turned off no longer fills the Log. Every session it had listened to kept asking it at each tool call and logged `<mod> is not installed` each time, hundreds of times in a long session, and a resumed session did the same. cmod now forgets a mod's listeners in a session the moment the mod is gone from it, and says nothing.
- Pressing Esc no longer leaves `Could not reload the plugins` on screen for good. Claude Code holds every plugin's input after an Esc until you type, so cmod's automatic reload was refused, showed the toast, and never ran again. The reload now waits, and runs once your next turn ends.
- A session starts faster on a computer that has run many sessions: cmod reads only the listener files of sessions that still listen, where it read one file for every session that ever ran.

## [5.5.0] - 2026-11-03

### Added
- `cmod log [<mod>]` prints the Log in a terminal: each failure and warning a mod or cmod met in any session on this computer, newest first, with the versions it happened on and how often it repeated. An agent working on a mod reads what went wrong in every session without opening Settings, and `--json` gives it as data.

## [5.4.2] - 2026-11-03

### Fixed
- An idle session reloads by itself after an edit to a linked mod, or any other plugin change, when its last turn was stopped with Esc. It waited for that turn to end until the next prompt, and showed only Claude Code's `Plugins changed` notice.
- A `mod.every` run that never ends, such as one awaiting a request that never answers, writes a warning to the Log in Settings once it has gone on past three ticks and a minute. The timer skipped every tick after it with no word.

## [5.4.1] - 2026-11-03

### Fixed
- cmod sets itself up on a computer without Bun, such as a new Linux machine. The cmod plugin carries its own launcher now, where it needed Claude Code to install a package with Bun, and showed `.../@cmodjs/cli/bin/cmod is missing` on a computer without it.
- `cmod update`, `cmod list`, and every command that asks Claude Code run on a Linux machine that refuses to show cmod's parent process, such as an OrbStack machine, where they failed with `EACCES: permission denied, readlink '/proc/<pid>/exe'`.
- `cmod publish` releases a path in `cli/`, `.github/`, or `.claude/` that `package.json` `"files"` names. It left each one out without saying so.

## [5.4.0] - 2026-11-03

### Added
- `mods.isLoaded(name)` answers whether another mod runs in this Claude Code process, so a mod calls a mod it does not list, such as a sync mod the person may or may not have, only when it is there. Listing it would make Claude Code install it for everyone. A mod that calls it runs on cmod 5.4.0 or later, and `testMod` answers true for each mod its `dependencies` fakes.
- `cmod options <mod> --json` prints a mod's option values at each level: the person's `/config` values, and each project's `options.json` values, keyed by the project's git root, for every project the computer has had sessions in or each `--project` given. A mod's program that runs outside any session, such as one copy per computer, reads both levels at once.
- `cmod device --json` prints the computer as `device.read()` gives it, so a mod's program that runs over `ssh` with no Claude Code open names each computer by the same id.

## [5.3.0] - 2026-11-03

### Added
- The Log in Settings keeps cmod's warnings as well as its errors, and each entry names the versions it happened on: the mod's, its `@cmodjs/core`, the cmod plugin, the cmod program, and Claude Code. It also counts how often the failure repeated in its session and since when. Copy and Report carry the versions too, so a report says whether a failure still happens on the version that fixed it. Before, about 40 kinds of trouble, such as a mod that did not list its pages or a session that missed a before listener, went only to Claude Code's debug log, which keeps nothing once the session ends. A mod gets its warnings in the Log once it is built on this `@cmodjs/core`.

### Changed
- A `program` job with `singleInstance` costs no memory in the sessions that only use its copy. Before, every other session kept a `cmod program` process of about 30 MB waiting to take over, so 40 sessions spent about 1.2 GB. Now only the session that runs the copy keeps one, and every other session reads the copy's address from the cmod store and starts `cmod program` only to take over. A mod gets this once it is built on this `@cmodjs/core`, which needs cmod 5.3.0 or later. A test that checks the spawned `argv` now sees `cmod program <mod> --no-wait -- <command…>`, and a fake that writes `held` tests a session another session runs the copy for.

### Fixed
- A new session no longer shows `Claude Code stopped its prompt.submit hook` for every mod, with `cmod ignored its signal 2 times in a row: a runaway plugin in the hooks worker`. Claude Code restarts the hooks worker when a plugin's hook is still running 5 s after its 10 s budget, twice in a row, and the restart stops every mod's running hook. cmod waited for its own start with no limit in some hooks, such as the first prompt after a mod finished installing, and kept waiting after Claude Code gave up on the hook. Now every hook waits for the mod's start for at most 9 seconds, as a SessionStart already did, and settles within a second of Claude Code stopping it, whatever it still waits on.
- `Lock file is already being held` no longer fails a mod's state, or the cmod plugin's hook that hides a `/reload-plugins` row. Every Claude Code on the computer writes a plugin's store under one lock and gives up after about 0.7 s, so with many sessions open a write sometimes found the lock held. cmod now tries such a write again three times over a second. The failure that remains says `Could not keep state.<group>.<key>` with Claude Code's reason, instead of advice to keep only JSON in `mod.state`.
- An ended session no longer leaves the cmod plugin's reload flags in Claude Code's store, which every store write rewrites. The flags now go with the session's other values once its transcript is gone, and cmod deletes the ones earlier versions left. The first reload after the update can show one `/reload-plugins` row, because the cmod that ran it named its flag the old way.
- After `/resume` into another session, `sessions.current.id` names the resumed session at once, so a page that shows "this session" draws it right away. Before, it named the session you left until the next prompt, because Claude Code still answers the old id while the resume's SessionStart hooks run. A `before` listener that acts on its own session during that start, and the Log entry of a failure there, name the resumed session as well.
- The `cmod` program no longer loads the `.env` and `bunfig.toml` of the folder it runs in. Before, a project's `.env` changed the environment cmod ran with, and a `preload` in a project's `bunfig.toml` ran inside cmod, which runs at every session start in that project. A mod that compiles its own program with `bun build --compile` passes `--no-compile-autoload-dotenv --no-compile-autoload-bunfig` for the same reason, as the docs on shipping a program now say.

## [5.2.1] - 2026-11-01

### Fixed
- cmod 5.2.0 did not start on a computer whose Bun is older than 1.4, and every mod that calls cmod failed with it. Claude Code installs the cmod plugin's packages with the `bun` on your PATH, and Bun 1.3 and older could not read the lockfile 5.2.0 shipped, so the plugin had no packages and its setup stopped with `bootstrap exited 1`. The cmod plugin ships a lockfile every Bun reads again.
- The first session after a cmod update no longer shows `Could not read the tasks it listens under` for each mod that listens under a task while cmod installs. A mod reads the tasks when a change first reaches such a listener, which happens only once cmod is ready, and reads them again after a failed read, so the listener hears its task's subtasks for the whole session.
- A call to a mod that is not set up now says why, as in `tracer is not set up: The install step of tracer exited 1: brew: command not found.`, instead of `Its toast says why.`, so the caller's own error makes sense alone.
- A cmod run from its checkout with `--plugin-dir` binds its own hotkeys, `meta+0` and `meta+m`, instead of showing `Could not bind` twice at every start. `cmod hotkey` takes a mod's plugin folder in place of its name, as `cmod hotkey ./my-mod toggle ctrl+e`, so a mod with no install record binds its hotkeys too.

## [5.2.0] - 2026-11-01

### Added
- `cmod list --json` names each mod's folders, so a tool built on cmod, such as one that syncs mod data between computers, finds a mod's files without guessing cmod's layout. Each plugin has `folder`, the folder it runs from, which is the checkout for a linked mod, and each mod has `dataFolder`. The two are the folders a mod reads as `mod.folder` and `mod.dataFolder`.
- A mod knows which computer it runs on, and which computer ran each turn. `device.read()`, imported from `mod.js`, answers this computer's `id`, `name`, `os`, and `arch`, and `turn.device` names the computer a turn ran on, so a session resumed on another computer names the new one from then on. The id stays the same across sessions and reinstalls and never shows the computer's own machine id. On Linux cmod reads `/etc/machine-id`, then `/var/lib/dbus/machine-id`. On a computer where neither holds one, as in many devcontainers, `device.read()` rejects with a message that names both files, and the session's note names no computer. The note Claude reads at each session start, resume, `/clear`, and compaction now names the computer, and a turn from before this release has no `device`. The conversation index is `history-12.sqlite`, and cmod deletes `history-11.sqlite` and reads every conversation again.
- A mod keeps its own secrets, such as a token it got from a sign-in, apart from its files, so a tool that syncs mod data between computers never copies a key with the config. `mod.secrets.get`, `store`, and `delete` work as VS Code's `SecretStorage`, and `get` answers `undefined` for a missing secret. Every mod's secrets live in `secrets.json` in the cmod store, which only you can read. On macOS each value is encrypted with AES-256-GCM under one random key in your login keychain, the `cmod Safe Storage` item, as Chrome and VS Code keep theirs, and on Linux the values are plain, as Claude Code keeps its own login. `cmod secret store|get|delete <mod> <key>` keeps them for `mod.secrets` and for a mod's own programs, reads a value from stdin, prints it to stdout, and never takes one as an argument. `cmod teardown` deletes the secrets of a removed mod, and `testMod(mod, { secrets })` starts a test with secrets.

### Changed
- A mod built on `@cmodjs/core` 5.2.0 needs cmod 5.2.0, because `mod.secrets` runs `cmod secret`. `cmod check` writes the mod's dependency as `>=5.2.0`.
- A `testMod` conversation starts with the cmod plugin's device note, as a live session does, and `startSession` and `compact` add one each. A test that lists every message or note a mod heard sees it.

### Fixed
- `cmod link` and `cmod install <folder>` leave your `settings.json` free of this computer's folders, so you can share it between computers, such as through your dotfiles. They wrote the folder's marketplace into `settings.json` as an absolute path, such as `/Users/you/Developer`, which no other computer has. cmod now declares that marketplace in the folder's own `.claude/settings.local.json`, which stays on this computer, and adds that file to the folder's `.git/info/exclude`, so `git status` in a checkout stays clean. A linked checkout still loads in every project. A marketplace linked before this release stays in `settings.json` until you run `cmod unlink` on every checkout in its folder, then `cmod link` on each again.
- Pressing Esc no longer shows error toasts for the work you cancelled. A `before` listener whose `process.run` Claude Code stopped showed `The beforeToolCall listener failed` with `$.process.run(…) aborted`, and cmod showed `Passed the instructionFile on without a mod's answer` with `it answered deny`. A listener's `signal` now aborts when you cancel, cmod goes on without its answer, and nothing reports. A listener that passes its `timeoutMs` still shows its toast. A mod rebuilt on this `@cmodjs/core` stops its own toast, and this cmod stops its own.
- A call to a mod that is not installed fails with `<mod> is not installed. Install it in Plugins.`, as the docs say. cmod answered it with `{ deny }` as the call's value, so `mod.dependencies.<mod>.<method>()` returned that object instead of failing, and cmod read it as a mod's answer. A call to a mod that is loaded but whose hook Claude Code skipped now fails with `<mod> did not answer in time, so Claude Code went on without it.`, with no Plugins button. That includes a mod you run from its checkout with `--plugin-dir`.
- `claude --resume` no longer shows `Could not read back the mods' listeners of this session: JSON Parse error`. Since 5.1.1 the mods' `on` and `before` listeners reach cmod before it starts the session, so cmod rewrote the session's listener files while it read them back, and read them half written. After a `/reload-plugins` that restarted cmod, the same read lost the listeners of every mod that did not restart, so those mods heard nothing and changed nothing for the rest of the session. cmod now reads each file back before it writes it, and keeps every mod's listeners. A session that reads another session's `before` listeners while that session is writing them keeps that session's listeners from before and still loads every other session's, where it showed `Could not answer another session` and loaded none.
- A turn you stop with Esc ends at once, and no mod keeps it going. When you pressed Esc while Claude Code ran the turn's Stop hooks, cmod still asked every mod's `beforeTurnEnd` listener, waited on mods in other sessions for up to 8 seconds, and passed on a `refuse`, whose text Claude then read as `Stop hook feedback`. It also recorded the stopped turn as answered and marked a task session's task answered. Now cmod asks no mod once you press Esc, stops waiting on any it already asked, and refuses nothing. The stopped turn ends at your next prompt with no `reason`, as `turns()` reads it from the transcript later. A mod rebuilt on this `@cmodjs/core` gets the same in its own tests: `claudeCodeOf(tested).fire('Stop', input, {}, signal)` takes the signal Claude Code aborts on Esc.

## [5.1.1] - 2026-10-30

### Fixed
- A mod that starts while cmod is still installing hears its session once cmod is ready. cmod refused the mod's listeners with "cmod is installing", so the mod's `on` and `before` listeners, such as `beforeContextEnd`, stayed silent until the next session, and its toasts said it "Hears nothing" and "Changes nothing". cmod now keeps them while it installs and starts serving them when it is ready. This is the first session after a mod install that brings a new cmod.

## [5.1.0] - 2026-10-30

### Added
- A mod can answer a compaction with the summary itself, and no model runs. `sessions.current.beforeContextEnd(() => ({ summary }))` starts the new context with that text, which Claude reads as one prompt, in place of the summary Claude Code's model would write by rereading the whole conversation. A `refuse` from any mod still keeps the context. A mod that answers `summary` needs cmod 5.1.0, which `cmod check` writes as its dependency.

### Fixed
- A mod's first `cmod publish` into an empty GitHub repository leaves the mod's own branch as the default. GitHub made the `release` branch the default, because `cmod publish` pushes it first, so `claude plugin marketplace add` on the repository failed with `Marketplace file not found`. `cmod publish` now sets the default back to the branch that holds `marketplace.json`.

## [5.0.1] - 2026-10-29

### Fixed
- A mod that depends on cmod, or on another mod, installs on a computer without a GitHub SSH key. Claude Code looked up the dependency's version tags over SSH, failed, and stopped with `Dependency "cmod@<mod>" has no git tag satisfying >=5.0.0`. `cmod publish` and `cmod link` now list each dependency by its HTTPS address, which Claude Code reads without a key. A mod published before this release gets the fix at its next `cmod publish`.

## [5.0.0] - 2026-10-29

### Removed
- The permission system is gone. A mod reaches any host, runs any program, writes any file, changes any Claude Code setting, reads other sessions, and adds text Claude reads, with nothing declared, and the person is asked nothing at install or update. Every mod could already reach Claude Code directly from its own `hooks/register.ts`, so the checks stopped only honest authors. Delete `"permissions"` from package.json "cmod". `cmod check` fails on a mod built on `@cmodjs/core` 5.0.0 that still has it, and names the fix.
- `mod.permissions`, the `permissions` option of `testMod`, and `cmod permission` are gone, with the permission rows of the install page and Settings, the `Ask before an update adds a permission` preference, and the permissions an update toast named.

### Changed
- A mod that approves Claude's tool calls declares `"approve": true` directly in package.json "cmod", instead of inside `"permissions"`. `cmod check` writes it there when the mod's code needs it. `cmod publish` still leaves the approving code out of a mod without it, so the mod can be listed in Anthropic's plugin directory.
- `cmod check` writes a mod's `cmod` dependency as `>=` the oldest cmod its `@cmodjs/core` runs on, 5.0.0 for this release, instead of `>=` the `@cmodjs/core` version itself. A later library release raises it only when the library needs something new from cmod, so a mod no longer forces everyone onto the newest cmod.

### Fixed
- A mod that depends on another mod loads when installed from its published marketplace. Claude Code looks for a bare dependency only in the mod's own marketplace, so `cmod publish` now lists each mod the `plugin.json` depends on there, from the GitHub `repository` in that mod's installed `plugin.json`, as it lists cmod. Write the dependency bare, such as `{ "name": "oneclaude", "version": ">=0.9.0" }`, which also resolves in the marketplace `cmod link` writes. The cmod plugin keeps the copies of each plugin at one version, as it does for cmod.

Mods built on any 4.x `@cmodjs/core` keep running unchanged: cmod grants them everything they declare, without asking.

## [4.3.4] - 2026-10-29

### Fixed
- A linked mod whose `plugin.json` asks for a newer cmod than the one installed, such as after `cmod check` raised it to `>=4.3.3`, no longer stays off with nothing on screen. Claude Code turns it off at the next reload. cmod now updates itself as soon as `cmod watch` sees the edit, and checks again at each session start, and the reload after the update turns the mod back on. If no newer cmod fixes it, the `<mod> is off` toast says why, as it does for an installed mod.
- `cmod check` no longer writes a `cmod` dependency that the cmod on your machine does not meet, which turned a linked mod off in every session. Before it writes `>=` your `@cmodjs/core`, it compares that version with each cmod plugin Claude Code installed, and updates an older one as `cmod update cmod` does. When no cmod Claude Code can install is new enough, the check fails, keeps the old dependency, and says which `@cmodjs/core` to install instead, such as `Install @cmodjs/core 4.3.2 with bun add @cmodjs/core@4.3.2, then run cmod check again.` When a cmod linked from a checkout is older, the check fails too, and says to pull that checkout.
- A plugin Claude Code installed from git, such as the cmod a linked mod's marketplace lists, counts at the version its `plugin.json` holds, as Claude Code counts it, not at the version with a commit that `claude plugin list` shows, such as `4.3.3-8b9188b04241`. Before, `cmod check` judged that cmod older than 4.3.3 and failed, and the corner toast after an update read `cmod updated to 4.3.3-8b9188b04241` and waited 10 seconds without naming the permissions the update granted.
- A check `cmod check` cannot run, such as one that needs Claude Code on a machine without it, fails with the reason, such as `claude is not on PATH`, and every later check still runs. Before, `cmod check` stopped there.
- A `Markdown` element with `dimColor`, `onLinkPress`, or `pressableLinks` keeps them in every part a markdown style draws through `Default`, on a Sidebar page, in a widget, and in a pane another mod's style draws, as it already did in a mod's own pane. Before, those parts drew at full color, and Claude Code opened their links itself instead of running `onLinkPress`. A `Markdown` a style draws itself in place of `Default` keeps them too, on every surface, the mod's own pane included, unless it sets them itself. Each part without a key of its own also takes the element's `key`, the first as it is and each later one with `:1`, `:2`, and so on, because Claude Code needs a key on a `Markdown` with `onLinkPress`, so the test kit's `press(key, link)` presses a link in the first part by the key the mod wrote. Styling mods built on any 4.x `@cmodjs/core` need no change.

## [4.3.3] - 2026-10-28

### Fixed
- The test kit refuses a page, pane, widget area, or style that draws two `Input`, `Select`, `Markdown`, `Client`, `Raster`, or `Image` elements with one key, as Claude Code 2.1.312 does, with Claude Code's own text, such as `cmod: returned a tree Pane refuses: Markdown "notes/all:item-text:0" is drawn twice; each takes its own key`. Such a test passed before, while Claude Code drew the whole Sidebar blank.
- Two blocks drawn by one markdown style, such as two lists in one note, drew that style's keys twice, such as two `item-text:0`, and Claude Code refused the whole Sidebar, pane, or reply. Now cmod puts each block's place in front of every key its style draws: `<mod>/markdown:<scope>:<block>:<key>` in a page, a widget, or another mod's pane, `<scope>:<block>:<key>` in the mod's own pane, and `<block>:<key>` in a reply. `<block>` is the block's number in its markdown, and `<scope>` is the `key` of the `Markdown` element that holds it, or its number among the ones without a key. So a style's keys need be unique only within the one block it draws, and stay the same each time the block draws there, so an `Input` keeps what the person typed.
- The test kit draws a page's keys and a markdown style's keys with the prefixes the cmod plugin gives them, `<mod>/<page>:` and `<mod>/markdown:<scope>:<block>:`, so one key in a page and in its markdown style draws, as it does in a session. A `Button` press on a page gets that full key in `e.element`, as in a session. `press`, `input`, and `select` still take the key the mod wrote.
- A markdown style may call `Default` once per part, such as once per list item. In a mod's pane, each `Default` drew Claude Code's `Markdown` with the key of the `Markdown` element the pane drew, so a second `Default`, or a block with text around it, drew one key twice, and Claude Code refused the whole pane. Now the first `Default` takes that key and each later one takes it with `:1`, `:2`, and so on. A style that calls `Default` once in a block of its own draws the same tree as before.
- When a mod does not answer a draw of its page, its widget, or its markdown style, cmod reports `<what> drew nothing` to the Log, such as `The markdown style of diagrams drew nothing` with the reason. Before, the reason reached only Claude Code's debug log, while the page showed an error, the widget disappeared, or Claude Code's own markdown showed in place of the style.

## [4.3.2] - 2026-10-28

### Fixed
- `cmod check` builds the release as `cmod publish` builds it, with your `"files"` list and the bundled hooks module, and validates that release with `claude plugin validate --strict`. So a path `plugin.json` names that `"files"` leaves out, such as `"types": "./types/index.d.ts"` without `types` in `"files"`, fails `cmod check` instead of the release workflow. A `"files"` path that matches no file in the mod fails it too. The `Bundling the hooks` and `Validating with Claude Code` checks are now one check, `Building and validating the release`.
- `cmod publish` and `cmod check` print every line Claude Code's validator writes when it refuses the release, instead of only its last lines, such as `✘ Validation failed`.
- `cmod publish --dry-run` builds from the working tree, uncommitted changes included, instead of from the last commit.

## [4.3.1] - 2026-10-26

### Fixed
- Settings shows a linked mod as on while it runs. The copy `cmod link` turned off no longer marks it off.
- An unbound hotkey's combo in Settings reads `none`, instead of a sample combo that looked bound.
- After a cmod update, the `cmod watch` an older cmod started stops within seconds and the new cmod's watcher takes over, so a linked mod is no longer reported as `<mod> does not build` by an older cmod's rules. A build failure an older watcher left is checked again and goes once the mod builds.

## [4.3.0] - 2026-10-26

### Added
- A hotkey can leave out `default`, as `hotkeys: { next: { title: 'Open the next inbox item' } }`. It starts unbound, binds nothing at install and asks no consent, and Settings lists it as unbound until the person binds it there or with `cmod hotkey`.
- A Log in Settings, on cmod's page, lists the newest 100 errors of your mods from every session, newest first, each with its mod, time, and message, and `Copy` and `Report`. The same error again updates its entry.
- The switch `Show errors from installed mods`, in Settings on cmod's page under Preferences and off at first, shows every error of an installed mod as a toast again.

### Changed
- An update that adds a permission no longer stops to ask in the Install tab. cmod grants the new permission, and the update's toast names it. The switch `Ask before an update adds a permission`, in Settings on cmod's page under Preferences and off at first, brings the question back. A permission you turned off stays off across updates, and an update never asks for it again. A changed install step or a new hotkey still asks, as before. A mod set up before 4.3.0 asks as before at its next update, including for a permission you turned off, and from then on follows these rules.
- Each session reloads its plugins by itself when a plugin is installed, updated, turned on or off, removed, linked, or unlinked, once the changes have stopped for 2 seconds, so an update of many plugins reloads once. The `Plugins changed` toast and its `Reload` button are gone. A session in the middle of a turn reloads when the turn ends, and the prompt you are typing stays.
- After a reload, each plugin whose version changed shows a short toast in the corner, such as `notes updated to 1.3.0`. An update that granted a permission always has its own toast, followed by each permission it granted. More than 3 others show one toast, such as `5 plugins updated`. An edit to a linked mod keeps its version and shows nothing.
- A mod no longer shows its own `Updated to <version>` toast, because the corner toast names the new version. Its changelog stays in Settings, and the `Installed` toast stays.
- An error of a mod you installed from a marketplace goes to the Log in Settings instead of a toast. A mod you run from its checkout, linked with `cmod link` or loaded with `--plugin-dir`, still shows its errors as toasts, and so does any mod whose install or setup failed, whose program stopped, or whose button or hotkey you pressed failed. A toast keeps its form: it stays, with `Copy` and `Report`.
- An error for a permission you turned off shows no toast, and its toast's `Settings` button is gone. It goes to the Log and to Claude Code's debug log. Under a cmod older than 4.3.0 it still shows its toast.

### Fixed
- A listener under one of Claude's tasks hears that task's subtasks again after `/clear` moves it to the new session.
- A mod that uses a permission it never declared is told the declaration to add to its package.json, instead of being told to turn on a grant, so a linked mod's author sees it as a toast.

## [4.2.0] - 2026-10-26

### Added
- `isDeferred` on `tool`. `isDeferred: false` puts the tool in Claude's tool list from the first turn, so Claude calls a tool it uses in most turns without searching for it first. Left out, Claude Code keeps the tool behind ToolSearch, as before.

## [4.1.1] - 2026-10-24

### Added
- `color` on every `Session`: the color the person last picked with `/color`, such as `cyan`, absent when they never picked one or reset it. `sessions.current.color` follows each `/color` in every mod, with or without the `conversation` permission. The test kit takes it on a `FakeSession`, as it takes `title`, and `tested.type('/color cyan')` runs `/color`. The conversation index is `history-11.sqlite`, and cmod deletes `history-10.sqlite` and reads every conversation again.

### Changed
- cmod no longer runs `/reload-plugins` in your sessions. When a plugin is installed, updated, turned on or off, removed, linked, or unlinked, each session shows a `Plugins changed` toast, and its `Reload` button reloads that session only.
- The `×` that closes a Sidebar tab draws as a filled button, and the key bar of a Sidebar you are not in says to click it instead of naming a two-key shortcut.
- When Claude Code lists its commands, about 190 of them, the cmod plugin's code runs only for the hotkey commands, instead of for every one.
- A call from one mod to another runs only in the mod it calls, instead of passing through every mod in the session.
- A session no longer redraws its widget rows each time another session writes to the cmod store but leaves the widget layout as it was.
- A mod without a pane no longer redraws the whole screen each time a mod that styles markdown starts or changes its parts.

### Fixed
- Every session no longer reloads every few seconds while a mod is linked. Claude Code writes `.claude-plugin/types/` into a linked checkout each time it loads the mod, and `cmod watch` took that for an edit. `cmod watch` now skips every change to a file git ignores.
- A press on a button Claude Code had already redrawn no longer shows a `Claude Code stopped its ui.press hook` toast from every mod in the session. A mod now shows a hook failure only when its own hook failed, never when it passed on a failure from beneath it. A press on a page its mod drew before it restarted no longer shows `<mod> did not take the press`. The page draws again, and the next press works.
- A Sidebar or Settings page no longer jumps back to its top when you click into the Sidebar or its width changes. The page keeps its drawing while its mod draws it again, instead of a one-line `Drawing…` that Claude Code scrolled to the top.
- A mod's hotkey commands, such as `/cmod--sidebar`, no longer show in the slash command menu. Claude Code names a command's plugin with its marketplace, such as `cmod@cmod`, so cmod never matched them, and it lists the commands before the cmod plugin starts, so cmod now asks it to list them again once it has.
- A widget row above or below a prompt narrower than its indent no longer fails with `Box prop "width" must be a finite number between 0 and 10000`.
- An update that only drops a hotkey or a permission no longer opens a blank `Install <mod>` tab in every session. cmod now asks again only for a changed command or script file, a new hotkey or default combo, or a new permission, and lists only those. A mod you approved before this version asks nothing new either, once any `cmod` command has run before its next update. The `Install <mod>` tab now names the program a mod installs, so a consent whose only change is the program lists it.

## [4.1.0] - 2026-10-24

### Added
- A mod hands work to another agent four ways: `startTask`, a fresh subagent; `fork`, a subagent that keeps this conversation; `clone`, a new background session with a copy of this conversation; and `startTask({ isBackground: true })`, a fresh background session that keeps running after this one ends. Each returns a `Task` in this session's goal, a background one with `isBackground` and an owner that is that session, and a fork's and a clone's owner names this session in `forkedFrom`. Each works on another running session too, and a background task ends at that session's first answer.
- `place` on a widget: `side: 'right'` lands a new widget at the right of its row until you move it in Settings, and `size: 'fill'` lets it give up width when the row runs short, while every `fit` widget, the default, keeps its full width. A row stays one line, and no widget breaks a clock into "00:" and "03" or a button into one letter per line any more.
- `{ note }` in four more answers, each read by Claude: `beforeToolCall`, after the tool's result; `beforeTurnEnd` and a task's `beforeTurnEnd`, which keeps Claude working with the note; `beforeProjectSetup`; and `beforeModelChange`, after the switch. A note needs the `prompt` permission.
- `AttachedFile`, a file Claude Code attaches by itself: one you mention with `@`, one it puts back after a compaction, or a change to a file Claude read. `onAttachedFile` hears it, and `beforeAttachedFile` rewrites what Claude reads with `{ text }` or keeps it out with `{ refuse }`.
- `Raster`, `Svg`, and `Client` in `ui/elements.js`. A style gets `surface`, `columns`, and `id`, and a pane gets `surface`, so a mod draws for the app that shows it.
- `usage()` names the account's rate limits: `rateLimits: { type, percent, resetsAt? }[]`.
- `beforeTaskStart` answers `{ prompt?, title?, owner?: { agentType?, model?, cwd? }, isAsync? }`, so a mod rewrites a task's prompt, picks its agent, model, and folder, and runs a subagent while Claude goes on.
- A running task of `sessions.current` holds its `status`, its teammate `name`, and `spawnedBy`, the plugin that started it.
- Claude gets two tools from the cmod plugin: `compact`, which compacts the conversation once Claude's answer ends and then prompts Claude to carry on, and `start_background_agent`, which starts a task in a new background session.
- `cmod task start` starts a task in a new background Claude Code session, as `claude --bg` does, for the cmod plugin.
- The test kit's `tested.startTask` starts a fork with `forkedFrom` and a background task with `isBackground`, and `tested.endTurn({ … }, { task })` ends a task owner's turn.
- A fork Claude starts with its Agent tool reads as a task whose owner is `forkedFrom` the session, with no `agentType`, instead of an owner of the agent type `fork`. The conversation index rebuilds once for it.
- `fakes.session.surfaces` in the test kit fakes which Claude apps show the session. `async () => []` tests a session such as `claude -p`. `fakes.session.usage` fakes its usage.
- The test kit draws a mod's own markdown styles in its pages and widgets.
- `program({ singleInstance: true })` runs one copy of a program on the computer however many sessions load the mod, such as a server that must be the only writer of its data. Every session's `ready()` resolves that copy's address, and when the session running it ends, another open session starts a new copy and `ready()` resolves the new address. `cmod program` runs the copy and elects the session that owns it.

### Changed
- `Tabs` no longer numbers its tabs, so a page's tabs never take the Sidebar's `0` to `9`. Give a tab `hotkey: 'o'` for a key of its own, drawn as `o: Open`.
- A mod you link with `cmod link` loads into every running session without a restart. cmod lists the checkout in a marketplace it keeps in the checkout's parent folder, installs it from there, and turns off the installed copy until `cmod unlink`. A checkout an older cmod linked moves over at the next `cmod setup` or `cmod watch`. `cmod try` loads its mods with `--plugin-dir`.
- A mod's install consent, its options, and its setup steps open as its `Install <mod>` tab in the Sidebar, instead of a pane of their own. Two mods that install at once each get a tab. The `×` on the tab is Not now, and Escape hides the Sidebar while the question waits in its tab and its toast. A step's `render` gets a page's props, `params`, `isFocused`, and `columns`.
- A widget or toast change from cmod redraws only what cmod draws: the band above the prompt, the prompt hint, the mode labels, the spinner, the turn's duration line, and the Sidebar. It no longer redraws Claude Code's notices and every other row on screen, and a mod that lists a new widget redraws them once instead of twice.
- The Sidebar's tabs sit on a raised bar with Settings at its right end, and the shown tab is a raised block in the accent color. Every tab keeps its width whether it shows or not, so switching tabs moves no other tab, and every page tab has its `×`. The tabs wrap on a narrow Sidebar. A key bar at the bottom of the Sidebar names the keys that work now.
- An empty Dashboard has an `Arrange widgets` button that opens cmod's Widgets in Settings.
- The rows and buttons of cmod's Widgets in Settings wrap on a narrow Sidebar.
- Settings lists the mods in a Mods panel, the selected one highlighted, beside a panel for that mod, or above it on a narrow Sidebar. Each mod has a dot: dim when it runs, in the warning color when it needs setup, and hollow when it is off. Turn off and Remove are buttons beside the mod's version, Keep is the main button when you remove a mod, and the shown section is highlighted.
- Every Sidebar tab draws in panels that fill the Sidebar's height: the Dashboard's widgets, a mod's page in a panel titled with the mod's name, and Settings. A mod's install consent, options, and setup steps put the main button first: Accept, Next, or Finish, then Not now.
- The buttons of the Sidebar, Settings, and a mod's install page are filled blocks: the main one in the accent color, the others in the bar's gray.
- `Panel` draws its title in its top border, as `╭─ Changed files ──╮`, and is never narrower than its title.
- cmod's own `/reload-plugins` leaves no row in any session once it ends. A `/reload-plugins` you type still shows.
- An error toast shows the time it last happened beside its buttons, and its Report details carry the exact time.
- The slash command menu waits on no mod but cmod, which hides every mod's hotkey commands.
- A mod whose state changes asks cmod to redraw its widgets and Sidebar pages only when one of them draws differently, so a session no longer redraws every widget area on each state change.
- `fs.onChange` checks a path that does not exist every 2 seconds instead of every 500 ms.
- A machine runs one `cmod watch` however many sessions are open, instead of one waiting process per session.
- A Markdown element draws through every mod's markdown styles wherever it shows: in panes, pages, widgets, the Dashboard, Settings, and changelogs, as in Claude's replies.
- A mod you linked with `cmod link` reloads in every session once, after its checkout has been quiet for 2 seconds and builds, instead of on every save. An agent's half-written file no longer prints a reload row or a "does not parse" error. A change that still doesn't build after 10 seconds shows its error in one toast, which goes once it builds. A checkout linked before 4.1.0 switches over by itself in the next session you start.
- Each session checks only two files every 500 ms: cmod's `store-changed`, which every cmod writer updates, and Claude Code's `installed_plugins.json`. It hears a change to your user settings from Claude Code instead of reading the file.
- cmod adds its PATH line to Claude's Bash environment once per session, instead of once more at every start, resume, clear, and compaction.
- A loading toast spins for 10 seconds, then shows `…` and stops redrawing the prompt area.

### Fixed
- A mod that waits on its install question, was declined with Not now, or failed to install starts on its own within a second once another cmod installs it, such as `cmod install <mod> --yes` in a terminal, `cmod link`, or Accept in another session. Its `Install <mod>` tab and its toast close, and it shows Installed. Before, it kept asking for consent you had already given, or kept showing "Not installed" until your next prompt.
- Not now and Accept on a mod's `Install <mod>` tab work on the first press after the mod reloads with its question open. The tab kept the drawing of the module that reloaded, so each press failed with "is installing" until something else drew the tab again.
- A mod's install no longer stays stuck on "is installing." after its mod reloads, after a setup step fails, or after the mod fails to start once you saved its settings.
- A press on a button drawn before a mod reloaded never runs a button of the reloaded mod.
- Claude's call to a mod's tool right after the mod reloads waits for the mod to start, then answers. It failed with "registered the tool but no tool.call hook answered this call". A call while the mod installs says it is installing and when to try again.
- A Sidebar page a mod opens with `params` draws. It stayed on "Drawing <page>…", because the cmod plugin sent its own copy of the params, which could not cross to the mod.
- A mod's note after a compaction reaches Claude in the window that compaction opens, and its title, Skill reload, and first prompt apply at that compaction. Before, they waited for the next compaction. cmod's note about a mod's changed rules no longer shows as a prompt you typed.
- Installing a plugin reloads each running session once. Claude Code writes your settings and then its plugin list, and cmod reloaded again for the second write although the first reload had already loaded it.
- A widget or page that fails to draw shows one error toast, not a second "Claude Code stopped its cmod.call hook" toast for the same failure.
- Pressing a button in the Sidebar while another mod is slow to answer an earlier press no longer fails with "Claude Code stopped its ui.press hook".
- A mod that sets a Claude Code setting to the value it already has no longer rewrites `settings.json`, so the other running sessions don't reload their settings.
- `claude -p` prints Claude's answer again when a plugin changes during the run. cmod no longer reloads a session no app shows.
- A subagent's first prompt reaches `beforePrompt` listeners on its task, so a mod hears every subagent start.
- A pane the person closes, with Escape or its ✕, reports `isOpen` and `isShown` false, so the next `toggle()` opens it. Before, after Escape hid the Sidebar, the first press of `meta+0` or `meta+m` did nothing and only a second press showed it.
- Finish setup in Settings no longer fails after 10 seconds while the person fills in the step.
- A linked mod's new version runs its install step again with its new program, after `cmod link` builds it.
- A mod keeps hearing its session, and its `before` listeners keep answering, after the cmod plugin updates in a running session. Before, a cmod update in a session left every mod deaf to that session until the mod itself reloaded, so a `beforeContextEnd` listener never ran at the next compaction.
- A Sidebar or Settings page whose mod fails to draw it shows the mod's error, instead of "Drawing…" forever.
- A Sidebar page keeps its drawing, and where you scrolled it, while its mod reloads.
- The test kit draws `Svg`, gives a markdown style the surface and width the cmod plugin gives it, and keeps a task's `beforePrompt` note to its subagent in `shown.notes`.
- The test kit counts a Box's right padding in its width, and draws a Box's border and a child placed with `position: 'absolute'` and `top` over it, as Claude Code does, so `lines()` shows a `Panel` with its title in its border. `shown.pane.lines({ columns })` draws a pane at that width, as it already did for a page.
- A `beforeModelChange` note reaches Claude only after the switch it answered, never after a later one.
- Two subagents of one type started at once each get their own first prompt in `beforePrompt`.
- A linked mod that does not build is named by its own name, not its checkout folder's.
- Another mod's markdown drawing no longer flickers back to Claude Code's each time a mod's pages or widgets change.
- A hotkey or slash command that opens a Sidebar page with `void page.open()`, closes one with `void page.close()`, or opens Settings with `void mod.settings.open()` does it at once at any width, as it does when the handler returns the promise. Before, the page showed a second late, and on a terminal narrower than 144 columns it never showed. The test kit's cmod plugin now holds a page request only while its own command or press runs, as the real one does, so a test catches a request that misses it.

## [4.0.3] - 2026-10-22

### Changed
- The Sidebar's hotkey is `meta+0`, as `⌘0` shows or hides the navigator in Xcode, and Settings' hotkey is `meta+m`, for `/mods`. `ctrl+q` quits most apps, and `meta+s` is a common tmux prefix. A machine that already bound `ctrl+q` and `meta+s` keeps them, and Settings, under cmod, Hotkeys, changes them.

## [4.0.2] - 2026-10-22

### Fixed
- Every running session loads a plugin change at once, whatever made it: a `cmod` command, `/plugin`, `claude plugin`, or Claude Code's automatic update. Before, only a `cmod` command reloaded the sessions. The reload keeps the prompt cache.
- The cmod plugin now updates by itself. Claude Code updates a plugin only when its marketplace has automatic updates on, which is off for every marketplace that is not Anthropic's, so a cmod plugin stayed at the version first installed. Installing the cmod plugin, and `cmod update`, now turn on automatic updates for the `cmod` marketplace, unless you chose otherwise in `/plugin`, Marketplaces. A cmod plugin older than 4.0.2 still needs one `cmod update cmod`.

## [4.0.1] - 2026-10-21

### Fixed
- `cmod try` places a mod's rules before the session starts, so Claude has them from the first turn, also under `claude -p`, and takes them out when the session ends.
- `cmod check` reads the imports of a script whose first line is a shebang, such as a Skill's `scripts/*.mjs`, instead of failing to parse it.
- Two buttons pressed so that their handlers overlap no longer stop the mod's pages and widgets from redrawing for the rest of the session.
- A page shown again with params it drew with before keeps working buttons, and a button the mod no longer knows makes the page draw again.
- Picking another mod in Settings draws that mod's page without the last mod's params, and tells the mod which page it shows.
- A Sidebar page keeps its last drawing on screen through several redraws in a row, instead of showing "Drawing…".
- The "is off" toast leaves once Claude Code turns the mod back on.
- An update whose new hotkey defaults to a combo you rebound keeps your combo.
- Several mods that each need a newer cmod run one update at a time.

## [4.0.0] - 2026-10-21

cmod 4.0 gives every mod one place on screen, the Sidebar, with Settings inside it, hotkeys the person can change, and widgets the person places around the prompt. Every part a mod adds is one `add` call that returns the part, and every message that asks the person to do something carries a button that does it. From 4.0 on, every newer cmod runs every mod built on an older `@cmodjs/core`, so a person can run mods built on different versions side by side.

### Added
- A mod names the oldest cmod it runs on, and runs with every newer cmod. `cmod check` writes the `cmod` dependency in `.claude-plugin/plugin.json` as `>=` the `@cmodjs/core` the mod bundles, and `cmod publish` refuses any other range. A mod still on `@cmodjs/core` 3 keeps its own range.
- When a mod needs a newer cmod than Claude Code installed, or two mods' marketplaces hold different versions of cmod, cmod updates itself and reloads the mods. A mod Claude Code still turns off shows Claude Code's reason in an error toast.
- `cmod list` says why Claude Code turned a mod off, and `cmod list --json` prints the list as JSON.
- The Sidebar: one pane beside the conversation with a tab for the Dashboard, each page a mod opened, and Settings. `ctrl+q` shows or hides it, `0` to `9` switch tabs, and `×` closes a page.
- `mod.sidebar.add({ id, title, render })` adds a page, and the returned `Page` opens, toggles, closes, and scrolls it. `open({ params })` shows the page for one thing, such as a run, and `render` reads it as `props.params`.
- Settings, in the Sidebar, lists every mod with its own pages, options, permissions, hotkeys, and changelog, and turns a mod off or removes it. `meta+s` and `/mods` open it. `mod.settings.add(page)` adds a page to the mod's entry, and `mod.settings.open()` shows it.
- Hotkeys: `defineMod({ hotkeys: { toggle: { title, default: 'alt+shift+p' } } })` declares one, and `mod.hotkeys.toggle.onPress(listener)` hears it. The install question lists each combo, the person changes it in Settings, and an update keeps their combo. A page a hotkey opens shows at any terminal width.
- `cmod hotkey <mod> <hotkey> <combo>` binds a hotkey to a new combo.
- Widgets: `mod.widgets.add({ id, title, areas, render })` adds one. `areas` lists where it may draw: `AbovePrompt`, `BelowPrompt`, `Working` under the spinner, `TurnEnd` under each turn that ends, and the Sidebar's `Dashboard`. The person arranges every mod's widgets in Settings, under cmod, Widgets.
- A failure caused by a permission the person turned off has a `Settings` button that opens the mod's Permissions. A call to a mod that is not installed has a `Plugins` button, and a secret option has an `Open /config` button.
- `tested.hotkey(name)` presses a hotkey, `tested.shown.page` and `tested.shown.pane` read and press what the mod shows, `tested.lines(area)` draws widgets, and `tested.api` calls the methods `setup` returned.

### Changed
- `setup` returns the mod's API, the methods other mods call, as a VS Code extension's `activate` does. `api` in `defineMod` is gone.
- `mod.panes.add(pane)` adds a pane, and takes the plain object `definePane` took. The returned `Pane` takes `open({ params })` and has `params`, `scrollTo`, and `remove()`.
- `mod.styles.add({ kind, render })` changes how Claude Code draws a kind of row or a markdown block, in place of `mod.ui.render(place, Component)`. `render` gets the mod first, then the props with `Default`. The `Spinner` and `TurnDuration` kinds are now `Working` and `TurnEnd`.
- `mod.toast` and `mod.ask` replace `mod.ui.toast` and `mod.ui.ask`. `clipboard.write(text)`, imported from `mod.js`, replaces `mod.ui.copy`. `sessions.current.scrollTo(message)` and `sessions.current.caption(toolCall, text)` replace `mod.ui.scroll` and `mod.ui.notice`, and a page or pane scrolls with its own `scrollTo`.
- Every `on` and `before` method, `fs.onChange`, `settings.beforeFileChange`, `commands.onRun`, and `commands.beforeRun` return a `Subscription`, whose `remove()` replaces `dispose()`. `slashCommand`, `tool`, and `reserveName` return handles with `remove()` too.
- `mod.every` and `mod.after` return a `Timer` with `isRunning` and `stop()`.
- `installer` takes plain step objects, `{ id, title, render, isDone }`, and `defineMod` checks them.
- `fs.onChange` works from anywhere, not only `setup`, and for a path that does not exist yet. cmod checks the paths twice a second, and stops a call that watches more than 2000 files with an error toast.
- A mod that loads while a session runs, after `/reload-plugins` or `/plugin install`, runs its `onSessionStart` listeners before the next prompt, with the source `resume`.
- A mod reports its widgets every time it starts, so a widget it removed leaves the screen, and the widgets of a mod turned off leave at the reload that follows.
- A setup that throws keeps its stack in the error toast's `Copy the error`.
- `cmod link` says a new session loads the checkout, because Claude Code reads linked folders only when a session starts.
- A linked mod whose install steps did not change keeps running while its new version builds in the background, and the other sessions wait for that one build. A failed build's toast shows the build's own error, and the build runs again only once a file in the program's folder changes, with or without git.
- A `cmod` command that fails partway still tells running sessions to reload. A reload in a session you stopped with Escape waits for your next prompt instead of failing.
- A slash command a mod or the cmod plugin runs, such as cmod's `/reload-plugins`, is no longer a `Prompt`. Hear it with `commands.onRun`.
- `cmod install` that adds the cmod plugin says to run `/reload-plugins` once in a session that is already open, because that session has no cmod plugin yet to notice the install.
- The conversation index is `history-8.sqlite`. cmod deletes `history-7.sqlite` and reads every conversation again.
- `cmod new` writes a Sidebar page, a widget, and a hotkey that shows the page.

### Removed
- `mod.ui` is gone, with `PaneHandle`, `Disposable`, `definePane`, `defineStep`, `Place`, `PlaceProps`, `ui/define-pane.js`, and `ui/places.js`.
- `mod.settings.page` is gone. Use `mod.settings.add`.
- `"keys"` in `package.json` `"cmod"` is gone. Declare `hotkeys` in `defineMod`, and `cmod check` writes them into `package.json`.
- `/dashboard` is gone. The Dashboard is the Sidebar's first tab.
- The `statusLine` job, `jobs/status-line.js`, and `tested.shown.statuses` are gone. Add a widget.
- The `AbovePrompt`, `PromptHint`, and `SessionMode` places are gone. Move a render there to a widget in `AbovePrompt` or `BelowPrompt`.
- `tested.lines(paneId)`, `tested.press(paneId, key)`, `tested.input`, and `tested.select` are gone. Use `tested.shown.pane` or `tested.shown.page`.

### Fixed
- The row Claude Code writes when the person stops a turn, `[Request interrupted by user]`, is no longer a `Prompt`, so `onPrompt` listeners and prompt counts skip it.
- A mod runs only the cmod program the cmod plugin installed, so an older `cmod` elsewhere on PATH no longer answers it, and cmod runs the Claude Code that started it, even when `claude` is not on PATH, or the `claude` on PATH once Claude Code's updater deleted that version.
- An install question Claude Code holds back in a terminal narrower than 144 columns shows a toast with an `Answer` button that opens it.
- `cmod install` of a mod says nothing about a cmod plugin that is already installed, and turns on one the person turned off.
- A session running an older cmod refuses a request from a newer cmod in another session by name, instead of running it as a different request.

### Update a mod from 3.x

Raise `@cmodjs/core` to `^4.0.0` in `package.json`, then run `cmod check`, which writes the `cmod` dependency in `.claude-plugin/plugin.json` as `>=4.0.0`. A 3.x mod's `^3` range keeps Claude Code from updating cmod to 4.0 on a computer that has it, so release the 4.0 build of every mod you publish. Then change each call:

```diff
- api: { signatures: (input) => … },
- setup(mod) { … },
+ setup(mod) {
+   …
+   return { signatures: (input) => … }
+ },

- export const notesPane = definePane<NotesState>({ id: 'notes', title: 'Notes', render })
+ export const notesPage: PageInit<NotesState> = { id: 'notes', title: 'Notes', render }
- const pane = mod.ui.pane(notesPane)
+ const page = mod.sidebar.add(notesPage)

- mod.ui.render(AbovePrompt, ({ hasSurvey, Default }) => …)
+ mod.widgets.add({ id, title, areas: [AbovePrompt], render })
- mod.ui.render(PromptHint, ({ Default }) => …)
- mod.use(statusLine({ text: (usage) => … }))
+ mod.widgets.add({ id, title, areas: [BelowPrompt], render })
+ sessions.current.onUsageChange((usage) => void (mod.state.session.usage = usage))

- mod.ui.render(TurnDuration, ({ Default }) => <Default />)
+ mod.styles.add({ kind: TurnEnd, render: (mod, { Default }) => <Default /> })

- mod.ui.toast('Saved')
+ mod.toast('Saved')
- await mod.ui.ask('Commit?')
+ await mod.ask('Commit?')
- await mod.ui.copy(text)
+ await clipboard.write(text)
- mod.ui.notice(callId, 'checked')
+ sessions.current.caption(toolCall, 'checked')
- mod.settings.page(definePane({ … }))
+ mod.settings.add({ … })

- const watching = sessions.current.onPrompt(listener)
- watching.dispose()
+ watching.remove()
- const timer = mod.every(1000, tick)
- timer.dispose()
+ timer.stop()

- "cmod": { "keys": { "alt+n": "/notes" } }
+ hotkeys: { toggle: { title: 'Show or hide the notes', default: 'alt+n' } },
+ mod.hotkeys.toggle.onPress(() => page.toggle())

- const signIn = defineStep({ id, title, render, isDone })
+ const signIn: Step = { id, title, render, isDone }

- expect(await tested.lines(AbovePrompt, band)).toContain(…)
+ expect(await tested.lines(AbovePrompt)).toContain(…)
- expect(await tested.lines('notes')).toEqual([…])
+ expect(await tested.shown.page.lines()).toEqual([…])
- await tested.press('notes', 'save')
+ await tested.shown.page.press('save')
```

A widget draws only its own row, so its `render` takes no `Default`, and nothing draws there while Claude Code shows a survey. A page shows in the Sidebar. Keep a pane with `mod.panes.add` only when it must show on its own. Delete `src/panes/` and the `"keys"` block once nothing uses them.

Run `cmod check`. It writes the hotkeys into `package.json`. Fix the imports it names first, because a render whose import fails loses its types, and then the type check names every call left to change. Replace each message that asks the person to type a command with a `Button` that does it. When a person updates, cmod moves the key a 3.x mod bound, such as `alt+n` to `/notes`, onto the hotkey that declares that combo.

## [3.1.0] - 2026-10-18

cmod 3.1 lets Anthropic's plugin directory list a mod that hears Claude Code's permission check and only refuses.

### Changed
- `cmod publish` leaves the code that allows and asks on Claude Code's permission check out of the bundle of a mod without `"approve": true`, so a mod that only refuses, such as one that blocks `rm -rf`, holds no hook that can approve a tool call, and the plugin directory can list it.
- `cmod check` adds `"approve": true` only to a mod that allows or asks, and no longer to one that only refuses. For a mod that declares it, `cmod check` says Anthropic's plugin directory does not list a mod that approves Claude's tool calls.

## [3.0.0] - 2026-10-18

cmod 3.0 tells a mod which of its notes Claude got, gives a subagent its own note after a compaction, and keeps a mod's gates working when Claude Code stops one of its hooks.

### Added
- `sessions.current.goal.beforeSessionStart` hears the main agent's starts and every agent's compaction, a subagent's with its id in `task`, and its note reaches the window of the agent that compacted.
- Every note a mod gives Claude becomes a `Note` from that mod, so `onNote({ from: { type: 'mod', name: 'tracer' } })` hears each note of tracer's that Claude got.
- `tested.fakes.clock.now` gives a test its own time, so it can test a deadline.

### Changed
- Claude reads each mod's note inside the mod's tag, such as `<tracer_mod>…</tracer_mod>`. A test that reads what Claude Code receives, through `claudeCodeOf(tested).fire`, sees the tag. What `tested.raise` returns is the mod's own text, as before.
- `sessions.current.beforeSessionStart` hears the main agent's compaction only, and its payload carries the `model` and the `contextTokenCount` the compaction left. Read a subagent's with `sessions.current.goal.beforeSessionStart`.
- The conversation index is `history-7.sqlite`, and cmod deletes `history-6.sqlite`, so the next read indexes every mod note already in a transcript.

### Fixed
- A subagent's compaction no longer gets the main agent's compaction note. Claude Code names no agent on that SessionStart, so cmod now answers it from the compaction itself.
- When Claude Code stops a mod's hook, because the hook threw or its own code ran past 10 seconds, the toast `Claude Code stopped its <hook> hook` shows it, and every gate still holds: a `before` listener or `commands.beforeRun` listener with `onFailure: 'refuse'` refuses, a `beforePermissionRequest` listener refuses the dialog, and the `permissions` job denies the call. Before, Claude Code skipped the hook in silence and the gate let the event through.
- A `before` listener with `onFailure: 'refuse'` in another session refuses what its matcher matches when that session does not answer in time. Before, the event went through. The answers of other sessions now share one wait, so they no longer add up past the time Claude Code gives the cmod plugin's hook.
- A note a mod sends to another session is a `Note` from that mod. Before, the other session recorded it as the cmod plugin's.
- `cmod check` reads a mod's source the way it runs, so a commented-out line or a type-only import no longer fails the permission or import checks.

## [2.1.0] - 2026-10-18

### Added
- `tested.raise.beforeContextEnd({ task })` tests a mod's answer to the compaction of a task's context.
- `cmod check` fails a mod whose `src/` hears permissions while `hooks/register.ts` does not call `registerPermissionCheck`.

### Changed
- `cmod check` adds `"approve": true` only for a mod that answers the permission check, with a `before` method or the `permissions` job. A mod that only listens with `onPermissionCheck` or `onPermissionRequest` no longer asks the person to let it approve tool calls.

### Fixed
- A mod that never calls `registerPermissionCheck` carries no permission hook at all. On 2.0.1 every mod's bundle registered one that only passed the check on, and Anthropic's plugin directory refused it as unable to show that the mod leaves each permission decision with the person.
- `onPermissionCheck`, `beforePermissionCheck`, `onPermissionRequest`, `beforePermissionRequest`, and `mod.use(permissions(…))` throw where they are called when `hooks/register.ts` does not call `registerPermissionCheck`, and name the line to add. On 2.0.1 one added after `setup` heard nothing and said nothing.
- `tested.raise.beforeToolResult` hands the listener its `output` as given, so a test can give what a tool answers Claude Code, such as Edit's `structuredPatch`. On 2.0.1 it turned the output into text.

## [2.0.1] - 2026-10-17

cmod 2.0.1 fixes what mods ran into on 2.0.0 and makes cmod lighter: a prompt no longer waits on a cmod process, and nothing it reads blocks for minutes behind the conversation index.

### Fixed
- A mod that names a version range on cmod, such as `"version": "^2.0.0"`, installs on a computer without cmod. Claude Code installs a dependency's range only from a tag named `<name>--v<version>`, which cmod's releases now carry, back to 0.1.5. `cmod publish` pushes that tag on each release of your mod too, for a marketplace that lists your mod from its git repository.
- In an interactive session, a mod's listeners on its own session work again. On 2.0.0 the cmod plugin did not yet know its session when a mod set up, so it refused them for lacking the conversation grant and showed three error toasts.
- A mod that decides no permissions passes Anthropic's plugin directory check again. Only a mod that calls `registerPermissionCheck` carries the code that answers a permission.
- A `beforeSessionStart` note reaches Claude in `claude -p` and the SDK, where Claude Code runs SessionStart before mods start.
- `onInstructionFile` and `beforeInstructionFile` name the file's `path` for every instruction file Claude Code adds as it runs.
- `beforeToolCall`'s `cwd` is the folder a subagent runs in, for a task started with its own `cwd`.
- A message the conversation index is writing no longer makes a read of the running session wait up to two minutes and then fail with "database is locked". The index writes a large session in steps.
- `cmod setup`, `link`, `install`, `update`, and `try` say a mod "is already set up" when its install step has nothing to run, instead of "Installing".
- Two `before` listeners that each answer a `note` both reach Claude.

### Changed
- A prompt no longer waits for `cmod rules`. The cmod plugin runs it only when a file it reads changed, and `cmod rules --json` lists those files as `watched`.
- The cmod launcher starts faster, and frees the disk space of each older cmod build once it installs a newer one. What ran the older build runs the newer one.
- Checking whether another session still runs reads only the running sessions, once for every waiting call.
- The conversation index finds deleted transcripts with one listing per folder, and reads each transcript row once per query.
- A mod with no `state.session` does no session bookkeeping at session start.
- cmod waiting for a newer cmod checks every 10 seconds after the first minute.

## [2.0.0] - 2026-10-17

cmod 2.0 gives a mod one way to hear and change Claude Code: a named `on` or `before` method for each moment, on the part of the conversation it happens in. `mod.on` and Claude Code's raw hook inputs and answers are gone, and the docs' session.md lists every method.

### Added
- Every moment of a session is a method on `sessions.current`, with a typed payload and answer: `onSessionStart` and `beforeSessionStart` with a `note`, `beforeModelChange`, `onCwdChange`, `beforePermissionCheck` and `beforePermissionRequest`, `beforeToolBatch`, `beforeTodoCreate`, `beforeReplyDisplay`, worktrees, elicitations, and notifications.
- `commands` hears, changes, and runs every slash command, built-ins such as `/compact` included: `commands.beforeRun` rewrites a command's arguments, answers in its place, or refuses it, `commands.onRun` hears it ran, `commands.run` runs one, and `commands.list` lists them all.
- Every `on` and `before` method takes `{ timeoutMs }`, and its listener gets a `deadline` and an `AbortSignal` that aborts then. `onFailure: 'refuse'` makes a `before` gate that breaks refuse instead of letting the moment through.
- A tool call and its result list the files they read and change, as `files: { read, changed }`, Bash command lines included.
- A tool result names its call's tool and input.
- A turn that ends says why: Claude's `answer`, or a `failure` with its type. `turn.abort()` stops a running turn.
- `beforePrompt` adds a `note` beside a prompt and names the session with `title`, and a task's first prompt takes a `note` its subagent reads before its first step. `beforeToolResult` adds a `note` beside a result, or marks it an error.
- `fs.onChange` hears the files that change under a path, and `settings.beforeFileChange` refuses an edit to a settings file while the session runs.
- `mod.log(text, { to: 'transcript' })` writes a dim line the person reads in the conversation.
- `InstructionFile` has `isRule`, true for a rule file. The `Engine` sender marks Claude Code's own continuation prompt.
- The test kit raises any method with `tested.raise.<method>(payload)`, starts a new session with `tested.startSession({ source, id })`, and ends a turn with an `answer` or a `failure`.

### Changed
- A session is one agent: `sessions.current`'s listeners hear the main agent only, `sessions.current.goal` hears every agent in the session, and `task.owner` hears one subagent. A task's `owner` is a `TaskOwner`, without `startTask` and `callTool`.
- `on(Event, …)` and `before(Event, …)` are named methods: `onReply(…)` for `on(Reply, …)`, `beforeToolCall(…)` for `before(ToolCall, …)`. `sessions` has `on` methods only, and a `before` method on another session changes what happens there.
- `session.goal` is a property that follows the session, as `sessions.current` does, and `goal.text()` reads its text. Write `sessions.current.goal.tasks()` for `(await sessions.current.goal()).tasks()`.
- `search` streams: it returns an `AsyncIterable` newest first and takes a matcher. Loop with `for await` and `break` instead of `limit`, and pass `before` to continue a loop that broke.
- `search` covers what the part's listeners hear: a session's `search` its own agent's messages, its goal's every agent's, and a task's its owner's and every task below it.
- `cmod history search --goal` is `--agent`, which keeps the main agent's messages, or with `--task` that task's own.
- `ToolResult.text` is `output`, and `beforeToolResult` answers `{ output }`.
- `Document` is `InstructionFile`, `clients()` is `surfaces()`, and `usage()`'s `context: { tokens, window }` is `contextWindow: { tokenCount, size }`.
- `settings.list()` is `config.list()`, and `Setting` is `ConfigRow`.
- `startTask` takes a `title`, and `name` is the address a teammate's `SendMessage` reaches it by.
- A `slashCommand` reply's `context` is `note`.
- A built-in command such as `/model` no longer reaches `beforePrompt`: `commands.beforeRun` hears every command, and `beforePrompt` hears a command Claude Code sends as a prompt.
- A task about to end is `task.owner.beforeTurnEnd`.
- `statusLine` redraws when the usage or the mod's state changes. A line that follows a clock sets the state from `mod.every`.
- The conversation index is `history-6.sqlite`, and cmod deletes `history-5.sqlite`.
- A mod built on `@cmodjs/core` 2.0 reads conversations through the cmod plugin 2.0, so update the cmod plugin with `/plugin` before such a mod.

### Removed
- `mod.on`, the 33 hook constants such as `PreToolUse` and `Stop`, and `HookInput`, `HookAnswer`, `HookListener`, and `HookOptions`. Each hook's job is a method: `sessions.current.onToolResult` for `PostToolUse`, `sessions.current.beforeToolCall` for `PreToolUse`, `sessions.current.beforeTurnEnd` for `Stop`, `sessions.current.beforeSessionStart` for `SessionStart`, and `sessions.current.onPrompt` or `beforePrompt` for `UserPromptSubmit`.
- `beforeTaskEnd`. Use `task.owner.beforeTurnEnd`.
- `prompt`'s `when`. Add the note with `sessions.current.beforePrompt({ text: /pattern/ }, () => ({ note }))`.
- `statusLine`'s `interval`.
- `tested.fire` for Claude Code's hooks, and `TestInput`. Use `tested.raise`, and `tested.add`, `endTurn`, `compact`, `startTask`, and `startSession` to build the conversation. `fire` keeps `tool.check`, `prompt.context`, `cmod.call`, and the `ui` events.
- The `SessionEvent`, `SessionPayload`, `BeforeEvent`, `BeforeAnswer`, and `UsageChange` exports, and the event constants such as `TurnEnd` and `TaskStart`. The methods carry their payload types.

## [1.6.0] - 2026-10-16

### Added
- A mod changes one value inside a setting and leaves the rest alone: `settings.user.update({ env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:8317' } })` keeps every other variable in `env` and the file's comments. Removing the mod takes out only that value, and only while it still holds what the mod set.
- A `config` permission names a key path: `"config": ["env.ANTHROPIC_BASE_URL"]` covers that one value, and `"config": ["env"]` covers every key in `env`.

### Changed
- `settings.<source>.update` merges an object into the object already there, at every depth, instead of replacing it. `null` still removes a key, and an array or any other value still replaces it. To replace a whole object, read it and set each key you drop to `null`.
- A mod that declares a `config` permission waits for cmod 1.6.0, because an older cmod replaces the whole object.

### Fixed
- A mod whose installed folder was deleted no longer stops `cmod link` and `cmod rules` from linking every other mod's rules.
- A cmod release ships the `@cmodjs/core` and `@cmodjs/cli` it just published. The cmod plugin 1.5.1 shipped with `@cmodjs/core` 1.5.0.

## [1.5.1] - 2026-10-14

### Fixed
- `Retry` keeps the failure toast where it is while it runs. The progress shows in place of the toast's description, or of its buttons when it has none, so nothing moves until the try ends.
- While a mod's install popup waits for the person's answer, its toast no longer spins. Each spin redrew the popup, and a press that landed during a redraw was lost.
- Two builds of one checkout take turns, so a linked mod's build no longer clears the output of a `cmod publish` running at the same time.

## [1.5.0] - 2026-10-14

### Added
- `before` changes or refuses what is about to happen: rewrite or refuse a prompt, a slash command, or another session's message, rewrite a note, a Skill, a reply, a tool result, or a notice, leave out a `CLAUDE.md` file, rewrite, answer, or refuse a tool call, pick the model a task runs on or refuse it, and keep a task, a turn, or a context from ending.
- `sessions`, every session, its goal, a task, a context, and a turn each have `search`, `on`, and `before`, and each hears what happens inside it, so `turn.on(Reply, …)` hears that turn's replies and `sessions.on(Prompt, …)` hears every running session's prompts.
- Every session action works on every running session, not only the current one: `send`, `startTask`, the new `callTool`, `usage`, and the new `clients`. `usage` reads an ended session's model and tokens from its transcript.
- A task's `owner` is the session doing its work, with its own goal, turns, messages, `agentType`, and `model`. A session has `agentType`, `context()`, and `turn()`.
- `UsageChange` hears a session's new usage.
- A mod's `rules/` folder of Claude Code rules applies while the mod is on and has the `prompt` permission, and stays out of a project that turned the mod off. A rule that applies everywhere reaches a running session as a note, a rule taken out is withdrawn by a note, and the Installed toast lists the rules.
- All 33 of Claude Code's hooks are constants, among them `MessageDisplay`, `WorktreeCreate`, `PreModelSwitch`, and `TodoCreated` and `TodoCompleted` for its todo checklist. `HookAnswer` takes `displayContent` and `worktreePath`.
- A pane's handle says whether the pane `isShown` and `isFocused`.
- `settings.list()` lists every `/config` row.
- `fs` reads `$HOME` and `$CLAUDE_CONFIG_DIR` paths.
- `cmod history search --session` searches one conversation, or one task, turn, context, or goal in it. `cmod history usage` prints a session's model and tokens, and `--task` reads a task's owner like a session. `cmod rules` links the mods' rules. `cmod history follow --running` follows every running session of the project, and each one that starts later.
- `testMod`'s `startTask` takes a `parent`, to start a subtask.
- Every failure toast has `Retry` where running the step again can work, `Report`, and `Hide`. `Report` opens its choices inside the toast, with the keys on the first: ask Claude to report the failure to the mod's author, open a filled-in GitHub issue or email, or copy the error. `Hide` keeps the same failure hidden in later sessions.
- A failed install that waiting can fix retries in the background, from 2 seconds up to every 128 seconds, and clears its toast once it works: a linked checkout's failed build, once the checkout changed, and a release download that got 404 or no answer, as right after a release is published.
- A mod the person declined has an `Install` button that asks again.

### Changed
- No message sends the person to a terminal. A call to a mod that is not set up says `<mod> is not set up. Its toast says why.`, and one to a mod that is not installed says `<mod> is not installed. Add it with /plugin.`
- `cmod publish` creates the GitHub release with every file before it pushes `marketplace.json`, so no update reaches a release without its files.
- One compaction moves a context once, for the session and for each task, and `ContextEnd` reaches the mods when a session compacts.
- A guard registered by a session that ended without closing, such as a crashed one, no longer fails every later prompt. It is cleared.
- Each mod's install and consent popup is its own, so one mod no longer draws another mod's popup.
- A background install retry keeps the consent the person gave, instead of asking again.
- A task's `agentType` and `model` moved to its `owner`.
- A task's messages name their own turn.
- A matcher's `RegExp` no longer matches a key the payload lacks.
- The cmod plugin asks for the `prompt` permission, to add the notes of the mods' rules.
- The conversation index is `history-5.sqlite`, rebuilt from the transcripts on first use.
- `sessions.on` and `sessions.before` reach every running session of the current project, including those that start later, and no other project's.

## [1.0.0] - 2026-10-13

### Added
- `sessions` reads every saved conversation as contexts, turns, messages, a goal, and tasks: `sessions.current`, `sessions.list()`, and `sessions.search()`, which answers in under 0.3 s on 800,000 messages.
- `session.on` hears each new message, turn, context, task, and goal change, in this session or another running one, with a matcher on its fields. `session.send` gives another session a Prompt or a Note, and `session.startTask` starts a task beside Claude.
- `cmod history` reads sessions, turns, contexts, tasks, goals, and messages in a terminal, searches them, and `follow` streams another session's changes.
- `mod.ui.toast` draws toasts above the prompt: success, info, warning, error, loading, and promise, each with an optional action button. `mod.ui.copy` puts text on the clipboard.
- Every failure cmod catches for a mod is an error toast with a Copy button that copies the versions, the message, the whole cause chain, and the stack. A failed install has a Retry button.
- An Installed toast says what a mod adds, what its setup did, and what you allowed it. An Updated toast shows what changed since the version you had, from the mod's `CHANGELOG.md`. Neither shows on a reload or a new session.
- A mod's `CHANGELOG.md` is its release notes: `cmod publish` releases the version's section, the Updated toast shows it, and /mods has a Changelog page.
- `settings.user`, `settings.project`, and `settings.local` change Claude Code settings. The `config` permission lists the setting names a mod may change, and `cmod teardown` puts back each value the mod changed.
- `mod.ui.scroll` scrolls the transcript to a message.
- A conversation forked into a new Claude Code process keeps every mod's session values.
- A mod that failed or was declined starts on your next prompt once `cmod install <mod>` sets it up, with no `/reload-plugins`.
- `cmod new` writes a `CHANGELOG.md` and pins the cmod plugin to `^1.0.0` in `plugin.json`.

### Changed
- What Claude Code or your computer owns is an import from `mod.js`: `sessions`, `settings`, `model`, `fs`, `metadata`, `process`, and `http`. Every `Mod` member is the mod's own.
- Hooks and places are constants from `mod.js`, such as `mod.on(UserPromptSubmit, …)` and `mod.ui.render(AbovePrompt, …)`. Slots are places. The markdown places, such as `CodeBlock`, come from `ui/markdown.js`, so a mod that draws no markdown never loads the markdown reader.
- `mod.on`, `mod.ui.render`, `slashCommand`, and `tool` return a `Disposable`.
- A mod built on `@cmodjs/core` 1.0 pins the cmod plugin in `.claude-plugin/plugin.json` with `"dependencies": [{ "name": "cmod", "version": "^1.0.0" }]`, so Claude Code turns it off with a clear error beside an older cmod plugin.
- One word per idea: `type` replaces `kind`, the `agents` permission is `tasks`, `SlotProps` is `PlaceProps`, the slash command reply type is `CommandReply`, and a schedule's entry is a `ScheduledPrompt`.
- The `config` permission is a list of setting names, such as `"config": ["cleanupPeriodDays"]`, instead of `true`.
- A session value lasts as long as Claude Code keeps the conversation, instead of the 20 newest sessions.
- `cmod try` links its mods into the home it runs in, as `cmod link` does, so /mods and a mod's first-start questions set their options there too.
- The cmod plugin indexes conversations only while a mod holds the `conversation` permission, and turning that permission off stops the mod's `session.on` listeners from the next prompt.

### Removed
- `mod.fs`, `mod.process`, `mod.http`, `mod.model`, and `mod.metadata`. Import `fs`, `process`, `http`, `model`, and `metadata` from `mod.js`.
- `mod.history` and `mod.session`. Read `sessions` from `mod.js`, and `sessions.current` for the session the mod runs in.
- `mod.projectRoot` and `mod.cwd`. Read `sessions.current.project` and `sessions.current.cwd`.
- `mod.claude`, Claude Code's raw API. Each use has its own replacement: a slash command is `mod.use(slashCommand(…))`, which works after setup too, `ui.scroll` is `mod.ui.scroll`, `ui.log` is `mod.log`, and `session.id()` is `sessions.current.id`.
- `ui/slots.js`. Use the place constants from `mod.js` and the markdown places from `ui/markdown.js`.
- `mod.ui.progress`, `ProgressStep`, and `ProgressBar`. Use a loading toast and `Progress`.
- The Breaking changes list `cmod publish` built from commit messages. The changelog section replaces it.

### Fixed
- A call to another mod resolves with its answer and rejects with the reason it was refused, instead of resolving with `{ value }` or `{ deny }`.
- `cmod check` compiles mods on current Claude Code again.
- An installer step whose `isDone` throws counts as not done and shows in the installer, instead of stopping it.
- `cmod link --option` and `cmod try --option` set a linked mod's options, under the id Claude Code lists for the checkout.
- A linked checkout whose version moved past its last release sets up: setup builds its program from the checkout instead of downloading a release that does not exist.
