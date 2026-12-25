---
name: sessions
description: Talk to and drive other Claude Code sessions on any of the person's devices with the cmod command. Find one, message it, start or fork a background session on a task, stop its turn, end it, compact it, reload its plugins or skills, restart it, delete it, answer the question it is stopped at, or answer a dialog in its terminal. TRIGGER when work needs another session, such as handing off a task, asking a running session something, checking on a worker, or answering a session that is stopped at a question. DO NOT TRIGGER to search or read what past sessions did; use /cmod:search-history.
allowed-tools: Bash(cmod sessions:*), Bash(cmod terminal:*), Bash(cmod run:*)
---

# Sessions

- Every Claude Code session the person runs, on this computer and on each device cmod reaches, is one `cmod sessions` command away. cmod serve carries each command to the session's own cmod plugin, wherever it runs.
- A session id is what `cmod sessions list` prints. Inside Claude Code, `CLAUDE_CODE_SESSION_ID` names this session, and a command that names no session takes it.

## 1. Find the session

Run `cmod sessions list --running` for every session that runs now, in every project, or `cmod sessions list --every-project` for every saved one. Each line names the session's id, title, the session it forked from, whether it runs or waits on a dialog, and its device. A session id from a file or a message is the address: use it as it is.
Example: `cmod sessions list --running`

## 2. Message it

`cmod sessions send <session> "<text>"` sends a prompt, which the session answers as its next turn, and prints `Sent message <id>`, with the start of the id, the title, the project, and the device of the session it reached, and whether the message starts a turn now or waits in its mail. Check that line names the session you meant. A running session on this computer takes it at its next tool call, as Claude Code's own message between sessions. Any other session takes it once no turn runs there, or once it is resumed. `send` answers at once whatever state the receiver is in, so send it once and wrap it in no `timeout`. `--note` sends a note it reads with its next prompt instead, for a fact it should know without a turn of its own. A session that ended resumes on the prompt. A `<session>` is the full id or any start of it no other session shares. `cmod sessions read mail <session>` lists its mail with each one's state.

### Answer a message the way it arrived
A `<cmod-message from="<id>" title="<title>" agent="<agent type>" reply="…">` is answered with the command its `reply` names. A `<cross-session-message from="<address>">` is answered with the SendMessage tool to that `from` address, which Claude Code delivers to the sender. `cmod sessions wait <session> --condition ready --notify` returns at once, and cmod mails you when that session reaches ready.
Example: `cmod sessions send 4b1e9c2a --reply-to 12 "The fix is in a3f2c1."`

### Write the message so the session can act on it alone
The other session sees none of this conversation. Say what you need, why, and what to send back.
Example: `cmod sessions send 4b1e… "The parser tests fail on main since a3f2c1. Find the cause, fix it, and send me the commit."`

## 3. Start work in a background session

`cmod sessions start "<prompt>" --title "<a few words>"` starts a background session on a task, owned by this session, which hears when it ends. `--agent-type`, `--model`, `--effort`, `--cwd`, and `--device` pick its agent, model, effort, folder, and device. `--fork <session>` starts it on a copy of that session's conversation instead, `$CLAUDE_CODE_SESSION_ID` for this one, whole or through the message `--at <id>` names.

### Give a fresh session the whole task in its prompt
A started session knows nothing of this conversation. A fork knows the conversation it copies, so its prompt names only the new task.
Name the goal and the check that proves it done, such as a command and its result, and let the session choose the steps.
Example: `cmod sessions start "The parser drops a trailing comma. Fix it. Done when bun test tests/parser.test.ts passes with a test for that comma." --title "Trailing comma"`

### Wait for the wake, never poll
A session you start wakes you with a message when it answers, stops at a question, fails, or ends. So never poll it or sleep waiting for it. Reading its finished answer yourself with `cmod sessions read messages <id>` before the wake arrives cancels the wake. A message to a finished task starts a new round that wakes you again.

### Answer the question a session is stopped at
It goes on only once the question is answered. `cmod sessions answer <session> <number>` presses that choice, and `cmod sessions answer <session> "<your own words>"` declines the question and sends the session your words.

## 4. Drive it

Each command acts on the session's own cmod plugin:
- `cmod sessions stop <session>` stops its running turn, as Esc does
- `cmod sessions end <session>` ends its Claude Code and the background work it runs, now between turns or once its turn ends, keeps its conversation, and prints `ended` only once the session is gone, or fails naming the dialog it still waits on. The sessions it started finish their work, then rest until it comes back
- `cmod sessions compact [<session>] --keep "<what the summary keeps>"` compacts it once its turn ends, then prompts it to carry on
- `cmod sessions reload [<session>]` reloads its plugins and skills, and `restart` runs Claude Code's `/restart` in it by typing it in the session's terminal, at once between turns or once its turn ends, and one asked during its turn prompts it to carry on after, so a session reloads its own plugin, skill, or settings change and goes on by itself
- `cmod sessions update [<session>] --title <title> --model <model> --effort <level> --agent-type <type>` changes them in place, even in a session that waits for the person or ended: a session cmod opened reopens on the same conversation once its turn ends, and one in the person's own terminal takes the model and agent at its next resume. `--color <color>` runs `/color` in a running session, and `--goal <text>` replaces its goal
- `cmod sessions delete <session>` deletes a session that ended

## 5. Answer a dialog in its terminal

A session that waits on a dialog lists as `waiting for <dialog>`. A dialog that asks no question, so that `cmod sessions answer` refuses it, is answered in its terminal. `cmod terminal screen <session>` prints its screen, `cmod terminal press <session> "1\r"` types keys into it, where `\r` is Enter and `\e` is Esc, and `cmod terminal show <session>` shows it in a pane of the app that runs it. A session `claude --bg` started has no terminal.

### Read the screen before you press
Read the dialog with `cmod terminal screen`, decide as the person would, then press.

## 6. Automate with a script

A TypeScript script that imports `sessions` from `@cmodjs/core/mod.js` reads and acts on any session, as a mod does. Run it with `cmod run <file> [arguments…]`. It hears no session, so its `on` and `before` methods throw, and it ends once its top level has run.
Example:
  import { Prompt, sessions } from '@cmodjs/core/mod.js'
  const worker = await sessions.get(Bun.argv[2])
  const [last] = await worker.messages({ last: 1 })
  if (last?.type === 'reply' && last.text.includes('tests fail')) await worker.send({ type: Prompt, text: 'Fix the failing tests.' })
