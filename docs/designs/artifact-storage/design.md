# A page keeps what a person enters in it

## Request

> NO MOTHERFUCKER. ALLOW ARTIFACTS TO USE SOME SORT OF FUCKIGN STORAGE. F*CKING HELL. THE ARTIFACT IS F*CKING USEFUL, YOUR F*CKING ARCHITECTURE F*CKING KNEECPS IT.

A page gets a working `localStorage`, the storage every website uses.

> I DON'T WANT YOU TO REFUSE F*CKING GOOD ARTIFACTS BECAUSE OF FIXABLE FCUKING PROBLEMS. FUKCING IDIOT.
> <cite>Jordan, 12-25</cite>

`cmod artifacts publish` refuses no page for this.

## Related requests

> FOR FUCKS SAKE. I JUST LOST A FUCKTON OF WORK.
> <cite>Jordan, 12-25</cite>

> make sure this proposal takes in to account that we have TWO f*cking consumers of artifacts & how can we best serve BOTH
> <cite>Jordan, 12-23</cite>

So the storage is cmod's own, and each app that draws a page gives it back what it stored.

## Problem

Jordan voted and wrote notes in a page of 74 answers. He opened another thread, came back, and all of it was gone. The page did store it with `localStorage` at each letter.

### Cause

A client draws a page in a sandboxed frame, so the page reaches nothing of the app. The browser refuses such a frame `localStorage`, and cmod's `artifactPage` gives it nothing in its place.

With it back: the page's `localStorage.setItem` throws in the sandboxed frame. With it taken away: with a store in its place, the same page unchanged kept a vote and its notes in the web app's trial.

## Why

A person can answer a long page over a day, on more than one device.

## Goal

none

## Current state

`artifactPage(html, theme)` adds the app's colors, `artifact.reply`, and the page's height. A page has nowhere to keep anything. A switch between light and dark loads the page again.

## Solution

`artifactPage` gives a page a `localStorage` that starts with what the page stored before, and tells the app everything it holds at each change. The app keeps that wherever it keeps a person's drafts. A loaded page takes new colors by a message, so it need not load again.

## User's perspective

1. An agent writes a vote page that stores each vote with `localStorage`, as on any website.
2. A person votes in it, closes it, and opens it again on their phone. The votes are there.
3. An agent publishes a page with a text field that stores nothing. It publishes, and `cmod artifacts publish` prints how to store.

## UX

No `UX.md` changes. Where a page stands belongs to the app that draws it.

## Architecture

```text
the app                                    the page, in its sandboxed frame
artifactPage(html, theme, stored)  ----->  + localStorage starts with stored
+ keeps the items  <--- artifact.stored    + at each change, with every item
+ new colors       ---- artifact.theme -->   draws in them, without loading again
```

- **A page needs nothing of ours.** It calls the browser's own `localStorage`, so each page written for a website works, and so does the vote page Jordan lost.
- **The app keeps, cmod carries.** cmod names no app and stores nothing. An app that ignores `artifact.stored` draws pages as today, and the page keeps its items until it is closed.
- **The items are plain data.** `stored` has the shape of the message's `items`, so an app hands back what it got. A `<` in them is escaped, so stored text never ends the script that holds it.
- **A limit of 200,000 characters** for each page. Over it `setItem` throws `QuotaExceededError`, as the browser's own does. An app keeps these beside a person's message drafts, in the 5 million characters a browser gives all of them.
- **Load:** one message to the app at each change a page stores. No call reaches `cmod serve`.

1. **One Precedent?** Yes, the browser's Web Storage. An app gives each page a store of its own, as a browser gives each website one.
2. **Do the Modules' Precedents still hold?** Yes. Claude's artifacts keep the versions and the sandbox.
3. **First principles:** the page knows what is worth keeping, and the app knows where a person's drafts live.
4. **Does today's code support it?** Yes. `artifactPage` already adds a script to each page and already talks to the app by messages.
5. **One call for each action?** Yes, the browser's own.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes. "A mod author can draw the artifacts of a post or a reply, and redraw one when it changes." covers it:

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

### Precedent

The browser's Web Storage for the store. VS Code's extension API otherwise, unchanged.

### API

Every other export stays.

```diff
- artifactPage(html: string, theme: ArtifactTheme): string
+ artifactPage(html: string, theme: ArtifactTheme, stored?: Readonly<Record<string, string>>): string

  type ArtifactMessage =                     a page tells its app
    | { type: 'artifact.reply'; text: string }
    | { type: 'artifact.size'; height: number }
+   | { type: 'artifact.stored'; items: Readonly<Record<string, string>> }
+ type ArtifactThemeMessage = { type: 'artifact.theme'; theme: ArtifactTheme }     an app tells a loaded page
```

- `stored` is what the page's `localStorage` holds when it loads, and is empty when left out.
- `artifact.stored` carries every item after each `setItem`, `removeItem`, `clear`, and direct write such as `localStorage.vote = 'a'`.
- `artifact.theme` gives a loaded page the same theme `artifactPage` takes. The page takes it only from the window that holds its frame.

### Depends on

none

## The cmod program, `cli`

### Capabilities

```diff
  - A person can install, update, and remove a plugin.
  - A person can see every plugin they have, and what cmod set up for each.
  - A person can turn a plugin off and on again.
  - A person can try a mod before they install it.
  - A person can change a mod's options and hotkeys, and give it a secret.
  - A person can change what cmod itself does for all their mods.
  - A person can update cmod together with the mod that connects it to their harness.
  - A person can see every failure of their mods.
  - A mod author can create a mod.
  - A mod author can work on a mod in the sessions of its own folder.
  - A mod author can try a build of a mod in one session.
  - A mod author can start a session with every other plugin off.
  - A mod author can check a mod, and gets a fix for each failure.
  - A mod author can publish a mod.
  - A mod author can run a program of the mod for every session.
  - A person can find, search, and read every session.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
  - A person can have every agent of a session run on the profile that session runs on.
  - A person can set once, in a role, what every agent with that role does.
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
  - A person can see that a session waits at a question, also one that asks before its first turn.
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
  - A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
  - A person can set the name the Board shows for them.
  - An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
  - An agent can read any artifact and each of its versions, from any of the person's computers.
  - An agent can see its page as a picture before it publishes it.
+ - An agent's page can keep what a person enters in it, in every app that draws artifacts.
+ - An agent hears how its page can keep what a person enters, when the page does not yet.
  - A person can find a post by a word of the artifact it places.
  - An app can read only the parts of a task or an Inbox item that it draws.
  - An agent can do all of this too.
  - A person can correct a post they sent, and the agent that got it hears the correction.
  - An agent can ask a person, and is woken by the answer.
  - A person can read a question that stops a session on the Board, and answer it there.
  - A person has an account, and no app or agent is taken for them. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

Claude's artifacts, unchanged.

### API

```diff
~ cmod artifacts publish <file> [--to <id>] [--from <n>] [--title <text>]
+   also prints, for a page that takes input and never names localStorage:
+   This page forgets what a person enters when it loads again. Keep it with localStorage, and publish the page again with --to <id>.
~ cmod artifacts --help
+   A page keeps what a person enters with localStorage, up to 200,000 characters.
```

A page takes input when it holds an `input`, a `textarea`, a `select`, or a `contenteditable`, or when it gives `artifact.reply` more than one fixed string. The line goes to the error output, so `--json` prints what it prints today, and the command still ends with 0.

### Depends on

- `@cmodjs/core`, as today.

## Related work

Decisions: none
Designs: [artifacts](/Users/jordan/Developer/cmod/docs/designs/artifacts/design.md) made `artifactPage` and the sandbox, which this extends.

## Overlaps

How long an app keeps a loaded page, how two devices merge what they stored, and when a new version shows belong to the app that draws it.

## Plan

1. The tests below, red first.
2. The store and the two messages in `artifactPage`, from the script the web app's trial ran.
3. The line of `publish` and of the help, `core/docs/board.md`, both `Capabilities.md`, and `CHANGELOG.md`.

## Verification

Each red first, in `core/tests/artifacts.test.ts` and the program's artifact tests:

- A page drawn with `stored` reads those items with `getItem`, as a property, by `key` and `length`.
- `setItem`, a direct write, `removeItem`, and `clear` each send every item that is left.
- Stored text that holds `</script>` comes back whole.
- An item over 200,000 characters throws `QuotaExceededError` and leaves the items as they were.
- `artifact.theme` from the parent window changes the colors, and one from any other window changes nothing.
- A page with a `textarea` and no `localStorage` publishes, and the line is printed. A page that stores prints nothing more, and neither does a page whose one button gives a fixed string.

In a real browser, in a frame with `sandbox="allow-scripts"`: the published vote page, unchanged, keeps a vote and a note after it is loaded again with what it stored.

## Done when

- Those tests pass on GitHub, and the vote page keeps its votes in the real browser.
- A release of cmod holds it, so the web app can build on it.

## Revisions

- 1: the first.
