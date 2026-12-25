# You pick from an agent's options on one page every agent uses, and your picks go straight to the agent and stay on the Board

## Request

> we need a standartized way for agents to be able to show an options artifact - with progressive disclosure, individual comments, and so on.

An agent writes its options in one file, and each app draws it the same way. An option opens for its details and holds a comment.

> Also we need a better integration between artifacts & our board agents.

A button in any artifact answers the agent that placed it.

> I should be able to pick something in an artifact & for that thing's to be backed up in my browser (so it's safe)

The app keeps each pick and letter as a draft, as it keeps a reply he is writing.

> → and then when I submit it to reach the agent without going through my inbox first.

Submit sends at once. Nothing enters the message box or his sidebar inbox, and the question leaves it.

> Also submitted stuff should be serialized in the board properly so I can revisit my past answers visuallly in the future (& not copies of them in my own messages)
> <cite>Jordan, 12-25</cite>

The Board keeps an answer as a record and no message. The app draws the options again with his picks.

## Related requests

[His earlier words](related-requests.md) ask for a comment on each option, a view of what is left, both the web app and Claude Code, an artifact inside another, and no refusal of a good page. This design keeps to each.

## Problem

Jordan answers agents on pages that each agent builds by hand. 21 of the 27 artifacts published since 12-23 have a button that answers, and 1 of those keeps what he entered. On 12-25 he lost his votes on 74 answers.

The button writes into his message box, and he sends the words himself. So his answer is a copy in his own message, and the page shows none of it afterwards.

## Why

A person decides faster when each choice looks and works the same, and can check later what they decided and why.

## Goal

none

## Current state

The agent writes a page for each choice, and the person's picks are text in a message.

## Solution

Options are a third type of artifact, beside a page and a Markdown document. The agent writes the questions, each app draws them with the parts it already has, and the Board keeps the answer.

## User's perspective

They pick, comment, and submit in one place, and no longer send a message for it. Typing a reply works as before. They give up one thing: a button of today's pages no longer lets them edit its words before the send.

## UX

**In the web app,** as the [prototype](prototype/page.ts) shows:

1. An agent asks which state chart to draw. Its post holds the options, with the tabs State chart, Source, Parts, and Submit.
2. Jordan presses "The flow". It opens in place, with the chart in it, drawn as in a post.
3. He comments "Its overview, zoomed out" and closes it. A comment mark stays on its line.
4. He picks "The machine". The box of State chart fills, and the foot reads "1 of 3 answered".
5. On Submit he sees each question with his pick and comments, and "No answer yet" in red where one is missing. A press on one goes back to it.
6. He presses Submit. The options stay as he sent them, with "Sent 14:20" and "Answer again". His message box is as before, and the question leaves his sidebar inbox.

**In Claude Code,** in the reply or post that places them:

```text
 ☒ State chart   ☐ Source   ☐ Parts   ✔ Submit
 Which state chart should agents draw?
   1. The flow        ✎ Its overview, zoomed out
 ❯ 2. The machine ✔   every state, and what moves it
      ┌ the chart, as a reply draws it ┐
   3. Something else
 1 of 3 answered · ←→ question · ↑↓ option · space opens · c comments · enter picks · esc leaves
```

A press on the options gives them the keys, and Escape gives them back to the prompt, which stays as it was. "Sent 14:20" and "Answer again" stand on the title line.

**A week later** both show what he picked, on the version he answered. A newer version stands there unanswered, with "Sent 14:20" for the one before.

He asked for all of it but one: a button on an agent's own page sends too, and no longer fills his message box. The rest looks as Claude Code's question tool does, and one question has no tabs.

`UX.md`: none

## Architecture

```text
options.json -- cmod artifacts publish --> an artifact of the type options, checked and kept as it is
+ each app draws it with its own question part, and each preview as a post's Markdown
  a pick, a comment --> the app's draft
  Submit, or artifact.reply(text) of an agent's own page
    '- + board.artifactAnswer
         |- the Board's log   + the entry artifact.answered
         |- the inbox         + counts as his reply to that post
         '- the wake          + the words, to the agent that placed it
```

**The fault:** nothing links an answer to its question.

**Why no page of cmod's own:** a page in a frame can't draw what a post draws, and an agent's copy of that code broke diagrams and pictures on 12-25. Each app already draws a Markdown artifact itself. So a diagram, a picture, or an artifact in an option shows as in a post.

**An answer is kept as a reaction is**, as an entry of the log, with the artifact, its version, the post or session it was given on, and the picks and comments.

**An answer has one owner at a time.** The app's draft holds it, then the device's list of sent messages, and the Board's log once it is taken. [states.md](states.md) lists each state.

The web app's `drafts.ts` and `send.ts` are the first two already. **An agent's own page** keeps its draft after a send, as the web app's accepted design says, because the app can't know that such a page is finished.

**A send happens once.** A second call with the same `id` answers as the first, as `board.post` does.

**The agent that placed them hears it** as a `<board-event>` with the words, on the way a reply takes.

**An options file holds what Claude Code's question tool takes**: `questions`, each with a `question`, a `header`, `multiSelect`, and `options` of a `label`, a `description`, and a `preview` in Markdown, as [this one](prototype/options.json). `publish` refuses a file with a missing field, and names it.

**A session's own question holds the same data,** so each app draws both with one part, and its answer goes to the session as today. The web app's quick answers stay for a post whose choices are one line each, where a press is a reply.

**In one app.** The Board module takes the type, the answers, their event, and decision 0015. Its client folder draws the options, `screens` reads a preview's Markdown into parts, and each plugin paints them. `cmod artifacts publish` moves with the Board.

**Load.** `cmod serve` reads the picks from the log only when an app draws them.

1. **One Precedent?** One for each system: the question tool, and the Board's own reaction.
2. **Do the Precedents hold?** Yes.
3. **First principles:** what was picked, on which version, where, and when.
4. **Does today's Architecture support it?** All but the message box, which goes.
5. **One call for each action?** Yes.

### Decision

A new one, 0015, "An answer in an artifact is no message":

> A person picks and comments on a page, and wants to see it again with their picks. The Board keeps the answer beside the post, with its version, picks, and comments. It rejects posting the answer as the person's message, because their messages would fill with copies of the page.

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
+ type OptionsFile = { questions: { question, header, multiSelect?, options: { label, description?, preview? }[] }[] }
+ optionsOf(source): OptionsFile                   what an app draws, checked
+ wordsOf(options, picks)                          an answer in words, one way for every app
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

VS Code for the program, Vercel Board for the Board, and Claude's artifacts, unchanged. The options copy Claude Code's question tool. Two deviations: an option opens on a press, and it holds a comment, as Jordan asked.

### API

```diff
~ cmod artifacts preview <file>                    checks an options file, which each app draws, as with Markdown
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
- [0012](../../architecture/decisions/0012-cmod-posts-nothing-on-the-board-by-itself.md): an answer is a person's press.

Designs:
- [artifact-storage](../artifact-storage/design.md) gives a page the `localStorage` that holds the draft.
- [an-artifact-keeps-what-you-typed](https://github.com/heyJordanParker/cmod-web-ui/blob/43f5e32/docs/designs/an-artifact-keeps-what-you-typed/design.md) keeps it on each device, and stays as it is.
- [each-fact-has-one-owner](https://github.com/heyJordanParker/cmod-web-ui/blob/7d1e602/docs/designs/each-fact-has-one-owner/design.md) owns a draft and a message on its way.

## Overlaps

Each app's part for a session's question also draws the options.

## Plan

1. The type, its check, and the answer on the Board, with the wake, the inbox, and the help.
2. The web app and the Claude Code mod draw the options and send, on that release.

## Verification

- `bun test` in `cli`: an answer sent twice with one `id` wakes the writer once, ends the question in the inbox, and is no message of the thread.
- The web app in headless agent-browser, at 700 and 390 pixels, and a Claude Code session each go through every step of UX. One option holds a diagram, one a picture, and one an artifact.
- Each row of states.md, in the tests of the app that owns it.

## Done when

- `cmod artifacts publish options.json` places the options in a post, with no page code of the agent's.
- A press on Submit leaves the message box as it was, and `cmod board read <thread>` shows the answer under the post.
- The agent's session gets one `artifact.answered` with the picks and comments in words.
- After version 2, "Sent" shows version 1 with the picks in it.

## Revisions

1. The first design. An answer is no reply of the person, as the shape had it.
2. Each app draws the options itself, so an option holds what a post holds. Adds Claude Code's screen, the states of an answer, its place in one app, and a session's question.
