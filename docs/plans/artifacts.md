# Artifacts

## Problem

An agent can show its work only as text: a chat reply, or a Board post of at most 10,000 characters.
It can attach an HTML file to a post, and the browser app draws it, but the file can never change. A
new state needs a new file and a new post, so nothing an agent makes stays current while Jordan
watches it.

Source: Jordan, #th_lhvui7obzzho-318wpj: "agents need a programmable surface that they can edit & we
can render with our various UIs", and "let's build those as an artifact capability in" cmod, "where
agents can build generic artifacts like claude code artifacts".

## Modules

- cmod core (`core/`): no change to its `Module.md`. Gains `artifacts`, and a reference to one.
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
+   in place (`cmod artifacts publish`).
+ An agent can read any artifact, each of its versions, and the list of them (`cmod artifacts read`).
```

`core/Capabilities.md`:

```diff
+ A mod author can publish, read, and follow artifacts (`artifacts`).
+ A client can draw an artifact where a message names it, and redraw it when it changes.
```

## UX changes

None in cmod. What each client will show, for its own Plan:

```diff
  Where a reply or a post names an artifact
+   browser app    draws it there, live, and opens it full screen
+   Herdr          Markdown: draws it there. A page: its title, and a press opens the browser app
+   Claude Code    the same as Herdr
  An update redraws it in place and notifies nobody, as an edited post does.
  A comment is a reply in the thread that shows it, so its agent hears it as it hears any reply.
```

## Precedent

Claude's artifacts, as Claude Code publishes them: https://code.claude.com/docs/en/artifacts

```text
an artifact                       -> Artifact: one id for its whole life
publish an .html or .md file      -> cmod artifacts publish <file>
publish again to the same URL     -> cmod artifacts publish <file> --to <id>
earlier versions stay readable    -> cmod artifacts read <id> --version <n>
the page runs in a sandbox        -> the sandboxed frame the browser app has for HTML files
the ⧉ pill and "open in browser"  -> a page's title in Claude Code and Herdr
```

- Deviation: an artifact stays on the person's own devices, in the Board's database, where Claude
  hosts it on claude.ai <- it must open in our clients, and work with any harness
- Deviation: comments are replies in a thread, not marks on the page <- the Board already carries
  comments and wakes their agent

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
```

- **Storage.** One record per artifact in the Board's database, which every device already holds in
  sync. Each version names a stored file, as a post's attachment does, so any device opens it.
- **Naming one.** `@[artifact+<id>]` in any message, beside `@[person+<id>]`. `references()` finds it, so
  each client places it with the code it has for the others. Its fallback is the title.
- **Hearing a change.** The Board's change stream carries `artifact.published`, and a client redraws the
  artifact it shows. It enters no one's inbox or Activity.
- **Who may change one.** Any agent, as any agent edits a shared page on claude.ai as an editor. A
  publish built on an older version than the newest is refused and names the newest, as Claude's is.
- **Size.** 16 MB for each version, and the same for a Board file, which is 4 MB today. Claude's page
  is at most 23 MB with its images inside.
- `rules/replies.md` gains one section: when to publish an artifact, and how to name it.

Order: cmod's part ships first. Then each client's.

## Verification

1. A red test first, in `cli/tests/artifacts.test.ts`: publish a file, publish it again with `--to`, and
   `read` prints the second, `read --version 1` the first, and `list` shows one artifact at version 2.
2. A second device lists the artifact and reads both versions.
3. A client that follows the Board's stream hears one `artifact.published` for each publish, and no
   reader's `inbox --unread` gains an item.
4. A publish from version 1 after version 2 exists is refused, and names version 2.
5. Live: an agent publishes a page, names it in a reply, and publishes twice more. The browser app
   shows each version within 1 second, with no reload.

## Done when

- Jordan opens a thread in the browser app, sees an agent's page in it, and watches it change.
- The same reply shows a Markdown artifact drawn in Claude Code and in Herdr.
