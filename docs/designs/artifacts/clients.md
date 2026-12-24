# How each client shows an artifact

The web app, Claude Code, and Herdr build this from [design.md](design.md), each in a design of its own.

## A page in any client

- **Its colors.** `artifactPage` sets T3 Code's names, such as `--background` and `--chart-1`, from the theme the client gives.
- **How tall it is.** `artifactPage` adds a script that posts the content's height, and the client makes the frame that tall.
- **A page sized by its window is refused.** Its frame grows to the height the page posts, so `100vh` in its CSS would grow without end. `publish` and `preview`
  refuse the units `vh`, `svh`, `lvh`, `dvh`, `vb`, and `vmax` in a page's styles, as T3 Code does, and name the one they found. Text, comments, and URLs that hold such
  a word pass.
- **Its font.** `artifactPage` sets `:where(body){font-family:system-ui,sans-serif}`, so a page that names no font matches its app, and one that names a font keeps it.
- **Full screen.** In the web app the page's own frame grows and shrinks back, so nothing loads twice. A terminal's page runs in another browser, so it starts over there.

## A page in a terminal

**What draws a page in a terminal:** a background browser of the client that shows it, never another's. cmod-claude-code runs one for all terminals of the computer, with a tab for each page. A page he pressed or typed in keeps its tab while its session runs. Any other closes once it is off the screen. The browser ends with its last tab, by no timer, and a page opens again after it dies. cmod-herdr-ui starts one only to take the picture of a new version.

Measured in #th_ezclck6pcsng-4j6fpj and #th_ezclck6pcsng-4k27pj, on Jordan's Mac at a load of 190 to 290:

- **A press reaches the page's button** in 24 ms.
- **The browser** takes 110 MB and 5% of a core for one page, and 419 MB and 18% for ten.
- **Typing** is as fast as with no page at one picture a second, and slow at five. So a session sends one picture a second for all its pages, only when one changed. A page he works in gets up to five.

Herdr's own paint is not measured, because the trials opened no window.

## Tests

Each client's design tests its own part:

- Every client: Retry draws a page once its computer is back, and typing is as fast with a page as without one, also with two terminals.
- The web app: what he pressed stays pressed in full screen and after it.
- cmod-claude-code: a filter he set is still set after he scrolls away and back. A page opens again after its browser dies. A letter and a drag are timed in Herdr's own window on his Mac before he is told it is done.
- The web app and cmod-claude-code: a page shows the app's own colors, and takes the new ones when he switches between light and dark.
- `artifactPage`: a page that names no font draws in the system's font, and one that names its own keeps it.
