# Artifacts: small live widgets beside an agent's text

## Problem

An agent can show its work only as text. It can attach an HTML file to a post, and that file never changes, so nothing it makes stays current while Jordan looks at it.
Sources: #th_lhvui7obzzho-318wpj, #th_nymvatfw4quj-34ykpj, #th_o4pu3xaet72t-4e27pj.

> our artifacts should be more like live widgets […] not just file embeds. File embeds are fine but they are the exception, not the TYPICAL usecase.
> <cite>Jordan, 12-22</cite>

> make sure this proposal takes in to account that we have TWO f*cking consumers of artifacts & how can we best serve BOTH
> <cite>Jordan, 12-23</cite>

> as long as we're getting T3 code's capability for that, I don't mind
> <cite>Jordan, 12-23, #th_o5rqkjbfjl2x-4r98pj</cite>

The two consumers are the web app and his terminals.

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
| the page runs in a sandbox | the same. It loads public scripts, fonts, and pictures, and reaches no private address |

Two differences: it stays on his computers, and comments are replies in the thread.

**It does all that [T3 Code's visual replies](https://github.com/pingdotgg/t3code/blob/main/docs/user/html-renders.md) do,** as Jordan asked. Beyond Claude's artifacts these are: the page has the colors of the app that shows it, light or dark. An agent looks at its page before it publishes. A picture from the computer is stored inside the page. Search finds a page's text.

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
+ open({ kind: 'artifact', id })                    full screen in the app whose `cmod/Opener` lists `artifact`
+ artifactPage(html: string, theme: ArtifactTheme): string    the page as a client loads it, in its colors
+ type ArtifactTheme = { appearance: 'light' | 'dark'; colors: Record<string, string> }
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
+ - An agent can see its page as a picture before it publishes it.
+ - A person can find an artifact by its text.
```

### Precedent

Claude's artifacts, as above.

### API changes

```diff
+ cmod artifacts preview <file> [--width <n>] [--light]      a picture, the height, and the page's errors
+ cmod artifacts publish <file> [--to <id>] [--title <text>]
+ cmod artifacts read <id> [--version <n>]
+ cmod artifacts list
+ cmod artifacts delete <id>
```

`rules/replies.md` gains one section:

```markdown
### Show what words cannot carry as one small live widget, beside the text about it
Write one chart, diagram, or control about one thing as an .html or .md file, with the colors `cmod artifacts preview --help` names. Look at it with `cmod artifacts preview <file>`, publish it with `cmod artifacts publish <file>`, and place it with
`![title](artifact:<id>)` on a line of its own under the text it is about. Publish the file again with `--to <id>` when it changes.
Never: a page about several topics, the reply's own text in an artifact, a fixed height, or a second artifact for a new state.
```

### Depends on

none. cmod draws nothing. Each client draws in a design of its own: #th_xzfvrvsce4zv, #th_ezclck6pcsng, and #th_2roeywfyxxxm.

## Overlaps

- An artifact's versions are stored as Board attachments are, by `docs/designs/board-files/design.md`.
- A version is read like everything else of a session: from this device, then from the one that made it, then from the backup. So the line `Mac Studio is off` stands only for a page that the backup doesn't have yet.

## UX changes

None from cmod alone. What Jordan approves here, and each client then builds:

| Where the text places it | The web app | Claude Code |
| --- | --- | --- |
| while he reads | the page itself, live and whole, with no scroll bar of its own | the same |
| the page moves, or a new version comes | it changes in place, with no notification | the same, once a second at most |
| it opens | that app's loading indicator, with no words | the same |
| it can't be read | one short line in its place, such as `Mac Studio is off`, and a Retry button | the same |
| its title | on a line above the page, with the full screen icon at its right end, as Slack names a file in a message | the same |
| he wants it large | the icon opens it full screen, and the cross or Escape closes it. What he pressed in it stays | the icon opens it full screen in the web app, from its start |
| he presses it | the button works | the same, and the page shows it at once. What he set stays |
| he types in a field of it | at once | each key shows in about 0.08 s |
| he drags in it | smooth | about 15 steps a second in a softer picture, and sharp again 0.2 s after he lets go |
| a button that answers | its text goes into the reply box, or into the session's message box in a conversation | its text goes into the prompt |

**A thread in Herdr's own sidebar** shows the page as a picture in its place, and draws it again for each new version. A press on it opens the thread in the web app.

**A Markdown artifact** is text in all three places: a thin box headed by its title and the icon, its content drawn as that app draws text. It needs no browser.

The first two states are Jordan's words in #th_2roeywfyxxxm-32kopj, and he approved full screen on 12-22. Every state is pictured in
#th_xzfvrvsce4zv-4mqopj, #th_ezclck6pcsng-4nhmpj, and #th_2roeywfyxxxm-4mh3pj.

## Architecture

1. **One Precedent?** Claude's artifacts.
2. **Does it hold for both consumers?** Yes. The page is made once, and each client shows it.
3. **Does today's Architecture support it?** Yes. The Board's database copies to every computer, its files are fetched when opened, and its change stream reaches every client.

- **Placing it.** `![title](artifact:<id>)` means the same in a post and in a reply. A client asks `artifactsIn` which ones a text places.
- **What a page can do.** It runs its own scripts and calls `artifact.reply(text)`, which fills the message box beside it. Jordan sends it.
- **Its colors.** `artifactPage` sets T3 Code's names, such as `--background` and `--chart-1`, from the theme the client gives.
- **Its preview.** The command starts headless Chrome for that one call and ends it.
- **Its text.** A publish stores the page's text with its entry, and the Board's search reads it.
- **How tall it is.** `artifactPage` adds a script that posts the content's height, and the client makes the frame that tall.
- **A page sized by its window is refused.** Its frame grows to the height the page posts, so `100vh` in its CSS would grow without end. `publish` and `preview`
  refuse the units `vh`, `svh`, `lvh`, `dvh`, `vb`, and `vmax` in a page's styles, as T3 Code does, and name the one they found. Text, comments, and URLs that hold such
  a word pass.
- **Its font.** `artifactPage` sets `:where(body){font-family:system-ui,sans-serif}`, so a page that names no font matches its app, and one that names a font keeps it.
- **Full screen.** In the web app the page's own frame grows and shrinks back, so nothing loads twice. A terminal's page runs in another browser, so it starts over there.
- **Storage.** Each publish is one entry of about 400 bytes in the Board's database, which every computer has. The page stays a file on the computer that made it.
- **Who may change one.** Any agent publishes to one. A publish built on an older version is refused and names the newest. Its author or Jordan deletes it.

What draws a page in a terminal, and what it costs, is in [clients.md](clients.md).

## Verification

- A test: publish a file and publish it again with `--to`. `read` prints the second, `read --version 1` the first, and `list` shows one artifact at version 2.
- A test: a publish from version 1 after version 2 exists is refused and names version 2. A delete by another agent is refused.
- Two cmod homes joined by a link: the second reads both versions, and hears one `onPublish` within a second. No inbox gains an item.
- A test: `open` of an artifact asks each `cmod/Opener` provider that lists `artifact`, and answers `undefined` when none does.
- A test: `artifactsIn` finds the same artifact in a post and in a reply, and none in a code block.
- A test: a page that shows a picture by its path still shows it after the file is deleted, and `--text` with a word of the page finds the post.
- In a real page: `preview` prints its picture, its height, and an error it threw. Light and dark colors both reach it.
- A test: `publish` and `preview` refuse `min-height:100vh` in a style block, a style attribute, and a style a script writes, and name it. The same words in the
  page's text, in a comment, and in an inlined picture pass.
- In a real page: one that names no font draws in the system's font, and one that names its own keeps it.
- In a real page: content that grows posts each height, its frame has no scroll bar, and a press on its button posts its text.

## Done when

An agent on one computer publishes a page twice, an agent on another reads both versions, and a client can draw it from the released `@cmodjs/core`.

## Revisions

- 16: it does all that T3 Code's visual replies do, as Jordan asked when he approved it. What only the clients need moved to [clients.md](clients.md).
- 17: `open` takes an artifact, because the full screen icon in a terminal had no call.
- 18: a page sized by its window is refused, because the web app's frame grew without end, and a page without a font gets the app's.
