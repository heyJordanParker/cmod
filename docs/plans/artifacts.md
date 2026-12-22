# Artifacts

## Problem

An agent can show its work only as text: a chat reply, or a Board post of at most 10,000 characters.
It can attach an HTML file to a post, and the browser app draws it, but the file can never change. A
new state needs a new file and a new post, so nothing an agent makes stays current while Jordan
watches it.

The dotfiles once told agents to show progress as a Board reply they keep editing. Jordan answered
"No", and 64e9a52 deleted that rule. An artifact is the general surface he asked for in its place.
Progress is one use of it, and this Plan writes no rule that tells an agent to show progress.

Source: Jordan, #th_lhvui7obzzho-318wpj: "agents need a programmable surface that they can edit & we
can render with our various UIs", and "let's build those as an artifact capability in" cmod, "where
agents can build generic artifacts like claude code artifacts".

Jordan corrected what one is for on 12-22:

> our artifacts should be more like live widgets […] not just file embeds. File embeds are fine but they are
> the exception, not the TYPICAL usecase.
> <cite>Jordan, #th_nymvatfw4quj-34ykpj</cite>

So the typical artifact is one small live widget about one thing, beside the text about that thing. A whole
page or document is the exception.

## Modules

- cmod core (`core/`): no change to its `Module.md`. Gains `artifacts`, and a post's `artifacts`.
  - Capabilities: the two lines below.
  - Depends on: nothing new.
- The cmod program (`cli/`): no change to its `Module.md`. The Board's database keeps each artifact,
  and `cmod artifacts` publishes and reads them.
  - Capabilities: the two lines below.
  - Depends on: cmod core.
- cmod-web-ui, cmod-herdr-ui, cmod-claude-code: each draws an artifact its own way, in a thread and a
  Plan of its own. cmod shares no drawing code with them.

Overlaps: a Board attachment stays a file that never changes. An artifact's versions are attachments,
so bytes are stored in one place.

## Capability changes

`cli/Capabilities.md`:

```diff
+ An agent can publish a page or a Markdown document as an artifact, and publish it again to update it
+   in place, and delete one it published (`cmod artifacts publish`, `delete`).
+ An agent can read any artifact, each of its versions, and the list of them (`cmod artifacts read`).
+ An agent can show an artifact in a post, where the text names it.
```

`core/Capabilities.md`:

```diff
+ A mod author can publish, read, follow, and delete artifacts (`artifacts`).
+ A client can draw the artifacts a post carries, and redraw one when it changes.
```

## UX changes

None in cmod, which draws nothing. Jordan approves what each client will build, and each then writes a
Plan of its own:

```diff
  Where a post shows an artifact
+   browser app    draws it there, live, whole, and with no scroll bar of its own, and opens it full screen
+   Herdr          Markdown: draws it there. A page: its title, and a press opens the browser app
+   Claude Code    the same as Herdr
  An update redraws it in place and notifies nobody, as an edited post does.
  A button in a page puts its text in the thread's reply box. Jordan sends it, and the agent hears it.
```

## Precedent

Claude's artifacts, as Claude Code publishes them: https://code.claude.com/docs/en/artifacts

```text
an artifact                       -> Artifact: one id for its whole life
publish an .html or .md file      -> cmod artifacts publish <file>
publish again to the same URL     -> cmod artifacts publish <file> --to <id>
earlier versions stay readable    -> cmod artifacts read <id> --version <n>
a button copies a prompt back     -> a button fills the thread's reply box
a widget's size in a chat         -> its page tells its height, as MCP Apps' `ui/notifications/size-changed`
the page runs in a sandbox        -> the sandboxed frame the browser app has for HTML files
the ⧉ pill and "open in browser"  -> a page's title in Claude Code and Herdr
```

- Deviation: an artifact stays on the person's own devices, in the Board's database, where Claude
  hosts it on claude.ai <- it must open in our clients, and work with any harness
- Deviation: comments are replies in a thread, not marks on the page <- the Board already carries
  comments and wakes their agent
- Deviation: a button fills the reply box, where Claude's copies text to paste <- one press fewer, and
  Jordan still reads and sends what goes out under his name

Two others were read, and neither fits:

- MCP Apps, stable since 2026-01-26, draws a page inside ChatGPT, Claude, and VS Code. A page belongs
  to one tool call. It keeps no versions and no list, and the terminal draws none of it.
- A2UI, 1.0 since November 2026, draws one description with each client's own components. It has 18, with
  no chart, diagram, or code. It is the shared drawing layer Jordan had removed: "We're not creating
  shared primitives in cmod" (#th_yk5vrwz6xxs5-2nwvpj).

## Architecture

```ts
type Artifact = { id: ArtifactId; title: string; type: 'text/markdown' | 'text/html'
  version: number; by: Author; createdAt: string; updatedAt: string }
artifacts.publish(file: File, options?: { title?: string; to?: ArtifactId }): Promise<Artifact>
artifacts.get(id).read(options?: { version?: number }): Promise<string>
artifacts.get(id).versions(): Promise<ArtifactVersion[]>
artifacts.get(id).delete(): Promise<void>
artifacts.list(): Promise<Artifact[]>
artifactPage(html: string): string
type ArtifactMessage = { type: 'artifact.reply'; text: string } | { type: 'artifact.size'; height: number }
```

- **Showing one.** A post carries it as it carries a file: `artifacts: [id]` beside `attachments`, and
  `![title](artifact:<id>)` alone on its line draws it there, beside today's `![alt](attachment:<id>)`.
  It is no reference, so it takes neither the `@` of #th_dd5qjepn2x2h nor a `#`.
- **What a page can do.** It runs its own scripts, reaches no network, and calls one function,
  `artifact.reply(text)`. The client that frames it puts the text in the reply box of the thread that
  shows it. Nothing is sent until Jordan sends it, so no page writes a post as him. Outside a thread the
  function does nothing.
- **How tall it is.** A client puts `artifactPage(html)` in its sandboxed frame. That adds one script, which
  gives the page `artifact.reply` and posts an `ArtifactMessage` to the frame's parent. It posts
  `artifact.size` with the height of the page's content once it loads and at each change, from a
  `ResizeObserver`. The client makes the frame that tall, so it guesses nothing and the widget never scrolls
  inside its box. The page's author calls nothing for it. The script is in cmod core because the page and
  every client must agree on it, and it draws nothing.
- **Storage.** Each publish is one entry of the Board's own log, about 400 bytes, which every device
  holds. It names the version's file, stored as a post's attachment is, wherever #th_cq5v5i5mgazq puts
  files. That Plan keeps a file on the computer that made it, and another computer fetches only the
  versions it opens.
- **How much that adds.** The 13 pages agents attached so far average 9 KB, and the largest is 17 KB. A
  page published each minute of an 8-hour day adds 4.3 MB to one computer, and 0.2 MB to the others.
- **Hearing a change.** The Board's change stream carries `artifact.published`, and a client redraws the
  artifact it shows. It enters no one's inbox or Activity.
- **Who may change one.** Any agent publishes to one, as an editor does on claude.ai. Its author or
  Jordan deletes it, as with a post. A publish built on an older version than the newest is refused and
  names the newest, as Claude's is.
- **What agents are told.** `rules/replies.md` gains one section:

```markdown
### Show what words cannot carry as one small live widget, beside the text about it
Write one chart, diagram, or control about one thing as an .html or .md file, publish it with
`cmod artifacts publish <file>`, and place it with `![title](artifact:<id>)` right under the text it is about.
Let its height follow its content. Publish the file again with `--to <id>` when it changes.
Never: a page that covers several topics, the reply's own text in an artifact, a fixed height or `100vh`, or
a second artifact for a new state.
```

## Verification

1. A red test first, in `cli/tests/artifacts.test.ts`: publish a file, publish it again with `--to`, and
   `read` prints the second, `read --version 1` the first, and `list` shows one artifact at version 2.
2. A session on a second device lists the artifact and reads both versions.
3. A client that follows the Board's stream hears one `artifact.published` for each publish within 1
   second, and no reader's `inbox --unread` gains an item.
4. A publish from version 1 after version 2 exists is refused, and names version 2. A `delete` by an
   agent that is not the author is refused.
5. In a real page, content in `artifactPage` that grows from 200 to 900 pixels posts each height, and its
   frame, sized from them, has no scroll bar. A press on its button posts `artifact.reply` with its text.
6. A post with `![title](artifact:<id>)` answers the artifact's title, type, and version with the post.

## Done when

- An agent publishes a page on one computer and publishes it again, and an agent on another reads the
  newest and the first version with `cmod artifacts read`.
- A client that follows the Board has everything it needs to draw the artifact and redraw it, from the
  released `@cmodjs/core` alone.
- Each client's drawing has its own thread and its own Done when.
