# Artifacts: small live widgets beside an agent's text

## Problem

An agent can show its work only as text. It can attach an HTML file to a post, and that file never changes, so nothing it makes stays current while Jordan looks at it.
Sources: #th_lhvui7obzzho-318wpj, #th_nymvatfw4quj-34ykpj, #th_o4pu3xaet72t-4e27pj.

> our artifacts should be more like live widgets […] not just file embeds. File embeds are fine but they are the exception, not the TYPICAL usecase.
> <cite>Jordan, 12-22</cite>

> make sure this proposal takes in to account that we have TWO f*cking consumers of artifacts & how can we best serve BOTH
> <cite>Jordan, 12-23</cite>

The two consumers are the web app and his terminals, which are Claude Code in Herdr. He reads agents in two places in each: a post, and a session's own conversation.

## cmod core, `core`

### Capabilities

```diff
+ - A mod author can publish, read, follow, and delete artifacts.
+ - A mod author can draw the artifacts of a post or a reply, and redraw one when it changes.
```

### Precedent

[Claude's artifacts](https://code.claude.com/docs/en/artifacts), as Claude Code publishes them.

| Claude's artifacts | cmod |
| --- | --- |
| one address for its whole life | one id for its whole life |
| publish a `.html` or `.md` file, and publish again to the same address | `cmod artifacts publish <file>`, and `--to <id>` |
| earlier versions stay readable | `cmod artifacts read <id> --version <n>` |
| a button copies a prompt back | a button fills the message box, and he sends it |
| the page runs in a sandbox | the same. It reaches no network |

Two differences. It stays on his own computers, because it has to open in his apps and work with any harness. Comments are replies in the thread.

### API changes

```diff
+ type Artifact = { id: ArtifactId; title: string; type: 'text/markdown' | 'text/html'
+   version: number; by: Author; createdAt: string; updatedAt: string }
+ artifacts.publish(file: File, options?: { title?: string; to?: ArtifactId }): Promise<Artifact>
+ artifacts.get(id).read(options?: { version?: number }): Promise<string>
+ artifacts.get(id).versions(): Promise<ArtifactVersion[]>
+ artifacts.get(id).delete(): Promise<void>
+ artifacts.list(): Promise<Artifact[]>
+ artifacts.onPublish(listener)                      hears each new version
+ artifactsIn(markdown: string): ArtifactId[]        the artifacts a post or a reply places
+ artifactPage(html: string): string                 the page as a client loads it
+ type ArtifactMessage = { type: 'artifact.reply'; text: string } | { type: 'artifact.size'; height: number }
```

### Depends on

none

## The cmod program, `cli`

### Capabilities

```diff
+ - An agent can publish a page or a Markdown document as an artifact, and update it in place.
+ - An agent can read any artifact and each of its versions, from any of the person's computers.
+ - An agent can place an artifact in a post or a reply, at the line it explains.
```

### Precedent

Claude's artifacts, as above.

### API changes

```diff
+ cmod artifacts publish <file> [--to <id>] [--title <text>]
+ cmod artifacts read <id> [--version <n>]
+ cmod artifacts list
+ cmod artifacts delete <id>
```

`rules/replies.md` gains one section:

```markdown
### Show what words cannot carry as one small live widget, beside the text about it
Write one chart, diagram, or control about one thing as an .html or .md file, publish it with `cmod artifacts publish <file>`, and place it with
`![title](artifact:<id>)` on a line of its own under the text it is about. Publish the file again with `--to <id>` when it changes.
Never: a page about several topics, the reply's own text in an artifact, a fixed height, or a second artifact for a new state.
```

### Depends on

none. cmod draws nothing. cmod-web-ui, cmod-claude-code, and cmod-herdr-ui each draw an artifact in a design of their own, #th_xzfvrvsce4zv, #th_ezclck6pcsng, and #th_2roeywfyxxxm.

## Overlaps

- A Board attachment stays a file that never changes. An artifact's versions are stored as attachments are, by `docs/designs/board-files/design.md`.
- #th_dd5qjepn2x2h changes how a post names an agent or a thread. An artifact's line is a Markdown picture and no such name.

## UX changes

None from cmod alone. What Jordan approves here, and each client then builds:

| Where the text places it | The web app | Claude Code |
| --- | --- | --- |
| while he reads | the page itself, live and whole, with no scroll bar of its own | the same |
| the page moves, or a new version comes | it changes in place, with no notification | the same, once a second at most |
| it opens | the modern loading indicator of that app, with no words | the same |
| it can't be read | one short line in its place, such as `Mac Studio is off`, and a Retry button | the same |
| he wants it large | an icon in its top right corner opens it full screen, and Escape closes it | the icon opens it full screen in the web app |
| he presses it | the button works | the same, and the page shows it at once. What he set stays |
| he types in a field of it | at once | each key shows in about 0.08 s |
| he drags in it | smooth | about 15 steps a second in a softer picture, and sharp again 0.2 s after he lets go |
| a button that answers | its text goes into the reply box, or into the session's message box in a conversation | its text goes into the prompt |

**A thread in Herdr's own sidebar** shows the page as a picture, whole and in its place in the text, and draws it again when a new version comes. A press on it opens the
thread in the web app, where the page is live. It loads and fails as above.

**A Markdown artifact** is text in all three places: a thin box headed by its title, in its place in the post, with its content drawn as that app draws the text around it.
A new version changes it in place. It needs no browser.

The loading indicator, the one line, and Retry are Jordan's words in #th_2roeywfyxxxm-32kopj, and full screen is what he approved on 12-22.

An animation is smooth in the web app. In a terminal it moves once a second, and several pages on the screen share that second. While he works in one page, the
other pages of that session stand still. A page off the screen is paused in both.

## Architecture

1. **One Precedent?** Claude's artifacts.
2. **Does it hold for both consumers?** Yes. Both show one HTML page. #th_ezclck6pcsng-4gd7pj drew one in a Claude Code reply and changed it there.
3. **From first principles:** the page is made once and each client shows it, so an agent never asks where he reads it.
4. **Does today's Architecture support it?** Yes. The Board's database copies to every computer, its files are fetched when opened, and its change stream reaches every client.

- **Placing it.** `![title](artifact:<id>)` means the same in a post and in a reply. A client asks `artifactsIn` which ones a text places.
- **What a page can do.** It runs its own scripts and calls `artifact.reply(text)`. The client puts the text into the message box beside it. Jordan reads it and sends it, so
  no page speaks as him.
- **How tall it is.** `artifactPage` adds one script that posts the content's height when it loads and when it changes. The client makes the frame that tall.
- **Storage.** Each publish is one entry of about 400 bytes in the Board's database, which every computer has. The page is a file on the computer that made it, and
  another computer fetches the versions it opens. The 13 pages agents attached so far average 9 KB.
- **Who may change one.** Any agent publishes to one. A publish built on an older version is refused and names the newest. Its author or Jordan deletes it.

**What draws a page in a terminal:** one background browser on each computer, for all its terminals, as terminal-browser runs one. It is the agent-browser session named
`artifacts`. Whichever terminal client needs a page first starts it, every client reaches it by that name, and it ends by itself once unused. So cmod runs no browser, and
neither client needs the other. Tried with two programs that share nothing but the name: 1.3 s to start it with a page, then 0.08 to 0.18 s for a picture. Measured in #th_ezclck6pcsng-4j6fpj, on Jordan's Mac at a load of 190 to 290:

- **A press reaches the page's button** in 24 ms, and what it set stays.
- **The browser** takes 110 MB and 5% of a core for one page that changes once a second, 248 MB and 11% for five, and 419 MB and 18% for ten, at the full sharpness of
  his screen.
- **Herdr's own thread view** draws such a picture between two paragraphs (#th_2roeywfyxxxm-4lhapj). Drawn over the one before it, a new picture never shows an empty box.
  Pictures once a second were not steady there, so it takes one from that browser for each version.
- **Typing:** the slowest 5% of keys take 8 to 9 ms with a page that changes once a second, as with none. At 5 a second they take 113 to 145 ms. So a session sends its terminal
  one full picture a second for all its pages together, only when a page changed, and one at once after a press.
- **Each time here ends when the terminal has the picture.** How long Herdr's window then takes to paint it is not measured, because the trials opened no window.
- **Five terminals at once,** each with a page that changes once a second: a typical key takes 2 to 3 ms, as with no page (#th_ezclck6pcsng-4k27pj).
- **While he works in a page** it gets up to 5 pictures a second, and he types in the page then and not in the prompt. At one a second a key in a field shows after 0.8 s, at
  5 after 0.08 s. A drag gets no limit and half the sharpness, which is 15 pictures a second, and one sharp picture at its end.
- **In a post of the web app** the same page draws live and whole between two paragraphs, and its button works (#th_xzfvrvsce4zv-4kbmpj). The page sets no zoom, and each
  client sets its own sharpness.

## Verification

- A test: publish a file and publish it again with `--to`. `read` prints the second, `read --version 1` the first, and `list` shows one artifact at version 2.
- A test: a publish from version 1 after version 2 exists is refused and names version 2. A delete by another agent is refused.
- Two cmod homes joined by a link: the second reads both versions, and hears one `onPublish` within a second. No inbox gains an item.
- A test: `artifactsIn` finds the same artifact in a post and in a reply, and none in a code block.
- In a real page: content that grows from 200 to 900 pixels posts each height, its frame has no scroll bar, and a press on its button posts its text.
- In each client's design: a page of a computer that is off shows one line and Retry, and Retry draws it once that computer is back.
- In cmod-claude-code's design: a letter and a drag in a page, timed in Herdr's own window on Jordan's Mac, before he is told it is done.
- In each client's design: typing with a page on screen is as fast as without one, also with pages in two terminals at once.

## Done when

An agent on one computer publishes a page twice, an agent on another reads both versions, and both clients have all they need to draw it from the released `@cmodjs/core`.
