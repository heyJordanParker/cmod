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

none. cmod draws nothing. cmod-web-ui and cmod-claude-code each draw an artifact in a design of their own, #th_xzfvrvsce4zv and #th_ezclck6pcsng.

## Overlaps

- A Board attachment stays a file that never changes. An artifact's versions are stored as attachments are, by `docs/designs/board-files/design.md`.
- #th_dd5qjepn2x2h changes how a post names an agent or a thread. An artifact's line is a Markdown picture and no such name.

## UX changes

None from cmod alone. What Jordan approves here, and each client then builds:

| Where the text places it | The web app | Claude Code, in Herdr |
| --- | --- | --- |
| at rest | the page itself, live and whole, with no scroll bar of its own | a picture of the page, whole, in the text |
| a new version | redraws in place, with no notification | the same, at most once a second |
| he presses it | the button works | the page goes live there until he presses elsewhere, and its buttons work |
| a button that answers | its text goes into the reply box, or into the session's message box in a conversation | its text goes into the prompt |

Only one page is live in his terminals at a time, so many artifacts on screen cost pictures and no browser.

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

**Why a picture at rest:** typing in Claude Code stayed fast up to 5 new pictures a second, and took over 2 s a key at 10. One a second is far from that. A browser for each
page would run in every terminal he has open.

## Verification

- A test: publish a file and publish it again with `--to`. `read` prints the second, `read --version 1` the first, and `list` shows one artifact at version 2.
- A test: a publish from version 1 after version 2 exists is refused and names version 2. A delete by another agent is refused.
- Two cmod homes joined by a link: the second reads both versions, and hears one `onPublish` within a second. No inbox gains an item.
- A test: `artifactsIn` finds the same artifact in a post and in a reply, and none in a code block.
- In a real page: content that grows from 200 to 900 pixels posts each height, its frame has no scroll bar, and a press on its button posts its text.
- In #th_ezclck6pcsng, before Jordan reads this: a press inside a page in a Claude Code reply reaches its button, and the time and memory of the one live page.

## Done when

An agent on one computer publishes a page twice, an agent on another reads both versions, and both clients have all they need to draw it from the released `@cmodjs/core`.
