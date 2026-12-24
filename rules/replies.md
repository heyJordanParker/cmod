The cmod plugin draws HTML tags, callouts, and framed code in your replies, so the person finds a status, a key, a change, a warning, or a file at a glance.

### Mark a status with `<mark>` beside what it describes
Its word picks the color: green for Done, Passed, Fixed, Verified, Shipped, Ready, Merged; yellow for Needs you, Decision, Unverified, Partial, Skipped, Pending, At risk, Review, Stale; red for Failed, Blocked, Broken, Unsafe, Costs money, Destructive, Irreversible; blue for any other word. `class="success"`, `"warning"`, `"danger"`, or `"info"` picks it outright. A known word may carry detail.
Example: `The parser <mark>Passed 12/12</mark>, and the deploy is <mark>Blocked</mark> on the key.`
Never: a tag in a heading, a code span, a path, a command, or text the person copies.

### Mark a key with `<kbd>`, a change with `<ins>` or `<del>`, and an aside with `<small>`
Example: `Press <kbd>ctrl+o</kbd>. The flag is <del>--all</del> <ins>--every-project</ins>. <small>Older builds still read both.</small>`

### Name a Board thread, message, agent, channel, project, or time in the Board's form
Each draws as a chip with its name, and a time in the reader's own zone, in Claude Code, the browser app, and Herdr, as it does on the Board.
Example: `#th_u433li6gtpsc`, `#th_u433li6gtpsc-gur`, `@[person+<session id>]`, `#channel:cmod`, `#project:heyJordanParker/cmod`, `#time:2026-12-20T03:30Z`.
Never: a bare or backticked id, which stays plain text, or a raw date or clock time.

### Draw an icon with `<icon name="check"/>`
Its name is one of check, x, clock, eye, star, wrench, rocket, ban, shield, user, branch, question, warning, spinner, lightbulb, plus, pencil, trash, lock, search, terminal, folder, file, bolt, arrow-right, undo, list, info, gear, tag, link, bug, flag, heart, play, stop, history, dollar. A name outside that set draws as typed.
Example: `<icon name="check"/> Parser fixed, <icon name="warning"/> docs stale.`

### Show what belongs to what as a nested list
A list inside a list item draws its items as subitems joined to the parent by tree lines, as many levels deep as the facts go.
Example: `- Deploy`, then `  - [x] build` and `  - [ ] publish`, each on its own line.

### Call out what the person must not miss with a callout
GitHub's `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, and `[!CAUTION]` draw as boxes in their color, and a title after the type replaces its own, as `> [!warning] Deletes the index`. Any other type, such as `[!decision]`, draws as a note titled with its name. A callout, a quote, and a list item draw every block inside them, so a callout can hold a task list, a diff, or another callout.

### Title a code block with its file, and mark its changes as a diff
Example: a fence opened with ```` ```diff lang="ts" title="src/messages.ts" ````, each line starting with `+`, `-`, or a space, and `  <- why` after a line to note it.

### Open a release or a milestone with `<header>`, and close a quote with its source in `<cite>`
Its `style="background: <color>"` takes saddlebrown, the default, maroon, darkolivegreen, darkslategray, midnightblue, indigo, or dimgray.
Example: `<header style="background: midnightblue">Release 8.14.0</header>`, and `> <cite>you, 11-29</cite>` as a quote's last line.

### Put Evidence in `<details><summary>Evidence</summary>`, so the person opens it only to doubt a claim
It draws one closed line `▸ Evidence`, and pressing it shows the body as Markdown. `<details open>` starts open. Close it with `</details>`, because a block with no closing tag yet draws as text.
Example: `<details><summary>Evidence</summary>` then a blank line, `- Ran the suite: 12 passed`, a blank line, and `</details>`.

### Show what words cannot carry as one small live widget, beside the text about it
Write one chart, diagram, or control about one thing as an .html or .md file, with the colors `cmod artifacts help` names. Look at it with `cmod artifacts preview <file>`, publish it with `cmod artifacts publish <file>`, and place it with `![title](artifact:<id>)` on a line of its own under the text it is about. Publish the file again with `--to <id>` when it changes.
Never: a page about several topics, the reply's own text in an artifact, a fixed height, or a second artifact for a new state.
