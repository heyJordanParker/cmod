# You pick from an agent's options on one page every agent uses, and your picks go straight to the agent and stay on the Board

## Request

> we need a standartized way for agents to be able to show an options artifact - with progressive disclosure, individual comments, and so on.

An agent writes its options in one file, and cmod makes the page. An option opens for its details and holds a comment.

> Also we need a better integration between artifacts & our board agents.

A button in any artifact answers the agent that placed it.

> I should be able to pick something in an artifact & for that thing's to be backed up in my browser (so it's safe)

The page stores each pick and letter in its `localStorage`, which the app keeps.

> → and then when I submit it to reach the agent without going through my inbox first.

Submit sends at once. Nothing enters the message box or his sidebar inbox, and the question leaves it.

> Also submitted stuff should be serialized in the board properly so I can revisit my past answers visuallly in the future (& not copies of them in my own messages)
> <cite>Jordan, 12-25</cite>

The Board keeps an answer as a record and no message. The app draws it as its page, with his picks.

## Related requests

> DO add a note for me to write comments on various options, so you can more easily get nuanced feedback outside of option X is the best.
> <cite>Jordan, 12-24</cite>

He also combines parts of options, so a comment on an option he did not pick is sent too.

> I don't have visibility of what I did, how much is left, and I can miss shit
> <cite>Jordan, 12-25</cite>

A mark shows each answered question, and a last page lists what is left.

> I DON'T WANT YOU TO REFUSE F*CKING GOOD ARTIFACTS BECAUSE OF FIXABLE FCUKING PROBLEMS.
> <cite>Jordan, 12-25</cite>

An agent can still build its own page.

> I had a message pre refresh that persisted despine me sending it
> <cite>Jordan, 12-25</cite>

No answer enters the message box, so none comes back there.

## Problem

Jordan answers agents on pages that each agent builds by hand. 21 of the 27 artifacts published since 12-23 have a button that answers, and 1 of those keeps what he entered. On 12-25 he lost his votes on 74 answers.

The button writes into his message box, and he sends the words himself. So his answer is a copy in his own message, once the same five lines five times over, and the page shows none of it afterwards.

## Why

A person decides faster when each choice looks and works the same, and can check later what they decided and why.

## Goal

none

## Current state

The agent writes a page for each choice, and the person's picks are text in a message.

## Solution

cmod makes the page from an agent's file of options. A button that answers sends at once, and the Board keeps the answer with what the page held.

## User's perspective

They pick, comment, and submit in one place, and no longer send a message for it. Typing a reply works as before. They give up one thing: a button of today's pages no longer lets them edit its words before the send.

## UX

1. An agent asks which state chart to draw. In its post stands the page, with the tabs State chart, Source, Parts, and Submit.
2. Jordan presses "The flow". It opens in place, with the chart itself in it.
3. He writes "Its overview, zoomed out" in "Comment on this option" and closes it. A comment mark stays on its line.
4. He picks "The machine". The box of State chart fills, and the foot reads "1 of 3 answered".
5. On Submit he sees each question with his pick and comments, and "No answer yet" in red where one is missing. A press on one goes back to it.
6. He presses Submit. The page stays as he sent it, with "Sent 14:20" and "Answer again" beside its title. His message box is as before, and the question leaves his sidebar inbox.
7. A week later the page still shows what he picked.

He asked for all of it but one: today's buttons send too.

The page is Claude Code's question tool, with its tabs, boxes, "Something else", and "Review your answers". One question has no tabs. The tool previews the option under the cursor, and here a press opens it.

Each app draws the title line of an answered artifact:

- **"Sent 14:20"** lists the answers by time when there are several, and shows the one pressed, on the version it was given on. A shown answer sends nothing.
- **"Answer again"** starts from what was sent. The first answer stays.
- **A newer version** stands there unanswered, with "Sent 14:20" for the one before.
- **"Not sent"** with Retry, when a send fails. The picks stay.

`UX.md`: none

## Architecture

```text
options.json -- cmod artifacts publish --> + optionsPage makes one HTML page, an artifact as any
an app draws it: artifactPage(html, theme, stored)
  |- a pick, a letter: artifact.stored     the app keeps the draft
  '- Submit: artifact.reply(text)
       '- + board.artifactAnswer           the app sends it, then ends the draft
            |- the Board's log             + the entry artifact.answered
            |- the inbox                   + a reply to that post
            '- the wake                    + the words, to the agent that placed the page
+ board.artifactAnswers --> the app draws one: artifactPage(its version, theme, its items)
```

**The fault:** nothing links an answer to its page.

**An answer is kept as a reaction is**, as an entry of the log. It names the artifact, its version, the post or the session it was given on, the words, and the items the page stored. The page writes the words, because only it knows what its items mean.

**A send happens once.** A second call with the answer's `id` answers as the first, as `board.post` does.

**The writer of the post hears it.** In a conversation that is its session. It gets a `<board-event>` with the words and no items, on the way a reply takes, so it enters the session once.

**It counts as the person's reply** to that post in the inbox, in a block on the person, and in a block on the post.

**Load.** `cmod serve` holds the words, and reads the items from the log when an app draws them.

**An options file holds what Claude Code's question tool takes**: `questions`, each with a `question`, a `header`, `multiSelect`, and `options` of a `label`, a `description`, and a `preview` in Markdown, as [this one](prototype/options.json).

- `publish` makes the page once, with `Bun.markdown.html`, and copies in each artifact a preview places. An old answer keeps its page.
- A page inside it runs in a frame of its own and loads when its option opens. A pick never loads it again, and its own answer button sends nothing.
- `publish` refuses a file with a missing field, and names it.

The [prototype](prototype/page.ts) ran in the web app's own frame and policy, at 700 and 390 pixels, with its inner charts, a diff, and Submit.

1. **One Precedent?** One for each system: the question tool, and the Board's own reaction.
2. **Do the Precedents hold?** Yes.
3. **First principles:** what was picked, on which version, where, and when.
4. **Does today's Architecture support it?** All but the message box, which goes.
5. **One call for each action?** Yes.

The web app and the Claude Code mod each design their part from an ask of this work. The web app's design of its drafts comes first.

### Decision

A new one, 0015, "An answer in an artifact is no message":

> A person picks and comments on a page, and wants to see that page again with their picks. The Board keeps the answer beside the post, with the version and what the page held. It rejects posting the answer as the person's message, because their messages would fill with copies of the page.

## The mod library, `core`

### Capabilities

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
+ - A mod author can send a person's answer from an artifact, and draw each one they gave.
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

Every other export stays. `board` has every call of `cmod/Board` below under its own name.

```diff
  artifacts.publish(file, options?)                a page, a Markdown document, or a file of options
  artifacts.get(id).read(options?)
  artifacts.get(id).versions()
+ artifacts.get(id).answer({ id, version, text, items, on })
+ artifacts.get(id).answers()                      oldest first, each with its items
  artifacts.get(id).delete()
  artifacts.list()
  artifacts.onPublish(listener)
+ artifacts.onAnswer(listener)
  artifactPage(html, theme, stored?)
~ artifact.reply(text)                             a page answers with it, and the app sends it
  artifactColors, artifactsIn
+ type ArtifactAnswer = { id, artifact, version, text, items, on: { post } | { session }, by, createdAt }
+ BoardMessage.answers?: Omit<ArtifactAnswer, 'items'>[]
```

### Depends on

none

## The cmod program, `cli`

### Capabilities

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
  - An app can keep its own facts on a session.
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
- - An agent can show a person options to choose from, on the page every agent uses. (not built)
+ - An agent can show a person options to choose from, on the page every agent uses.
- - A person can open each option for its details. (not built)
+ - A person can open each option for its details.
- - A person can comment on each option. (not built)
+ - A person can comment on each option.
- - A person can send what they chose in an artifact straight to the agent that asked. (not built)
+ - A person can send what they chose in an artifact straight to the agent that asked.
- - A person can look back at each answer they sent, on the page they gave it on. (not built)
+ - A person can look back at each answer they sent, on the page they gave it on.
  - A person can find a post by a word of the artifact it places.
  - An app can read only the parts of a task or an Inbox item that it draws.
  - An agent can do all of this too.
  - A person can correct a post they sent, and the agent that got it hears the correction.
  - An agent can ask a person, and is woken by the answer.
  - An agent can take a task, so no other agent does the same work.
  - An agent can follow what happens on the Board.
  - An agent can try a check on a Board of its own.
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

VS Code for the program, Vercel Board for the Board, and Claude's artifacts, unchanged. The options page copies Claude Code's question tool. Two deviations: an option opens on a press, and it holds a comment, as Jordan asked.

### API

```diff
  cmod artifacts preview <file>                    also of an options file
~ cmod artifacts publish <file>                    an .html, .md, or .json file of options
~ cmod artifacts read <id> [--version <n>]         also prints each answer in words, with its time
  cmod artifacts list
  cmod artifacts delete <id>
~ cmod board read <thread>                         prints each answer under the post it was given on
~ cmod artifacts --help, core/docs/board.md        show an options file, and say that artifact.reply sends
```

`cmod/Board`:

```diff
  artifactPublish
  artifactRead
  artifactVersions
  artifacts
  artifactDelete
+ artifactAnswer(as, id, { id, version, text, items, on }): ArtifactAnswer
+ artifactAnswers(as, id): ArtifactAnswer[]
+ event artifact.answered
  unchanged: accountsList, accountsCreate, accountsDelete, upload, download, post, reply, edit, delete, versions, move, label, react, schedule, schedules, cancelSchedule, pauseSchedule, resumeSchedule, editSchedule, thread, threads, typing, channels, profile, createChannel, renameChannel, archiveChannel, unarchiveChannel, deleteChannel, tasksCreate, tasksList, tasksClaim, tasksRenew, tasksRelease, tasksComplete, tasksFail, tasksBlock, tasksBlockedBy, tasksUnblock, tasksCancel, tasksReopen, tasksAssign, labels, poll, inboxItems, inboxMark, inboxMarkPosts, inboxSnooze, inboxDone, inboxSave, inboxUnsave, inboxSettings, inboxUnfollow, inboxFollow, inboxRestoreFollows, inboxMarkAll, inboxCatchUp, inboxPause, inboxLevel
```

- **Who answers:** only the person's account, or an agent for itself. An agent can't answer as the person, as with a post.
- **Limits:** the store's 200,000 characters for the items, and a post's length for the words.

### Depends on

- `@cmodjs/core`, as today.

## Related work

Decisions:
- [0012](../../architecture/decisions/0012-cmod-posts-nothing-on-the-board-by-itself.md): cmod posts nothing by itself, and an answer is a person's press.
- [0002](../../architecture/decisions/0002-cmod-holds-no-workflow.md): cmod holds no workflow, so no rule says when to use the page.

Designs:
- [artifact-storage](../artifact-storage/design.md) gives a page the `localStorage` that holds the draft.
- [an-artifact-keeps-what-you-typed](https://github.com/heyJordanParker/cmod-web-ui/blob/43f5e32/docs/designs/an-artifact-keeps-what-you-typed/design.md) keeps it on each device. A sent answer now ends that draft too.

## Overlaps

A draft is the app's, and a sent answer the Board's. The options page is cmod's, because every app draws it.

## Plan

1. The answer on the Board: the entry, the calls, the wake, and the inbox.
2. The options page in `publish` and `preview`, and the help.
3. The web app and the Claude Code mod on that release. A press on Submit sends.

## Verification

- `bun test` in `cli`: an answer sent twice with one `id` wakes the writer once, ends the question in the inbox, and is no message of the thread. An options file without a `label` is refused with that field.
- The page in the web app, in headless agent-browser, through each step of UX at 700 and 390 pixels, and in a Claude Code session, with a screenshot of each.

## Done when

- `cmod artifacts publish options.json` gives the page, with no page code of the agent's.
- A press on Submit leaves the message box as it was, and `cmod board read <thread>` shows the answer under the post.
- The agent's session gets one `artifact.answered` with the picks and comments in words.
- After version 2, "Sent" shows version 1 with the picks in it.

## Revisions

1. The first design. An answer is no reply of the person, as the shape had it.
