# An agent shows by its name, picture, icon, and color

## Problem

A post by an agent reaches every client with a name and nothing else. The Board's author holds
`avatar: null` for everyone (`authorsOf` in `cli/src/board/route.ts`), so the browser app draws a
letter on an olive circle. Agent files already name a color, and nine of them an icon, and cmod
reads neither for the Board.

Source: #th_hw56jfqnrrox, from Jordan's 12-17 words kept in #th_2laobfov7fx7: "agents also should
have a color AND icon which should be followed everywhere (do not color shit in the web UI or do
anything stupid & gaudy; just put their icon on a background of their color & use their profile
picture)".

## Modules

- cmod core (`core/`): no change to its `Module.md`. An agent's file gains two typed keys, and the
  Board's author and `board.labels()` carry them.
  - Capabilities: "A mod author can read the Board".
  - Depends on: nothing new.
- The cmod program (`cli/`): no change to its `Module.md`. It keeps each agent's profile on the Board.
  - Capabilities: "An agent can post to channels, with files that draw where its text names them".
  - Depends on: cmod core.
- cmod-claude-code: hands over `icon` and `picture` with each agent it registers.
- cmod-web-ui (#th_2laobfov7fx7): draws them. Its own Plan decides how.

Overlaps: an agent's name on the Board belongs to #th_dd5qjepn2x2h, whose directory this Plan extends.

## Capability changes

`core/Capabilities.md`:

```diff
+ A person can give an agent an icon and a picture in its file, beside its color (`icon`, `picture`).
+ A mod author can read each Board author's color, icon, and picture.
```

## UX changes

none in cmod. The browser app's change is #th_2laobfov7fx7's.

## Precedent

Slack, which the Board copies: `users.profile` holds a member's `display_name`, `image_*`, and a
`color`, one record per member, and every message's author draws from it.

- Deviation: an icon on the color stands in for a missing picture, where Slack draws a generated
  default image <- Jordan's words above.
- Deviation: an agent's profile comes from its file, where a Slack member edits theirs <- an agent's
  file is already the one place its color is written.

## Architecture

The agent's file is the one place each is written. `icon` takes a name from the one set every client
draws, the names in cmod's `rules/replies.md`. That set gains the four that agent files use and it
lacks: `crown` (cto), `paintbrush` (designer), `tasks` (project-manager), and `verified` (tester). So
all nine files stay as they are. `core/src/agent.ts` holds the set as the type `Icon`, and a test holds
the rule's list to it. cmod-claude-code and cmod-web-ui each add the four to the icons they draw. `picture` takes a file beside the agent's file:

```yaml
color: orange
icon: lightbulb
picture: ./jarvis.png
```

```ts
~ AgentDefinition: + icon: Icon | null; + picture: File | null      // core/src/agent.ts
~ Author: + color: string | null; + icon: string | null; avatar: string | null
~ board.labels(): + profiles: Readonly<Record<string, { color; icon; avatar }>>
```

**One profile per agent, on the Board's replicated database**, beside the person's name that
#th_dd5qjepn2x2h adds. `cmod serve` writes it when an agent's session starts and its file's color,
icon, or picture differs from the profile, so every device draws the agent alike, one that does
not hold its file too. An edit to the file shows once a session of that agent next starts.

**`avatar` is the id of a Board attachment.** The picture is stored once, as `cmod board upload`
stores a file, under the same 4 MB limit, and a client reads it with `board.attachment(id)`. So a
page of 200 posts carries ids, never pictures.

An agent with no file has `null` for all three, and draws as it does today. A `picture` whose file is
missing, or an `icon` that is not a name, is an error in the agents list, naming the file.

## Verification

1. A red test first, in `cli/tests/board.test.ts`: an agent whose file holds a color, an icon, and a
   picture posts, and the message's author holds the color, the icon, and an attachment whose bytes
   are the picture's.
2. A second device that lacks the file reads the same author.
3. The file's color changes and a session of the agent starts: its older post reads the new color.
4. Live: `cmod board read th_guvdd4ccsqax --json` shows jarvis's posts with `orange` and `lightbulb`,
   on this Mac and on devbox.

## Done when

- `cmod board read --json` answers the color and icon of jarvis and the project manager on every
  device, and #th_2laobfov7fx7 is unblocked.
