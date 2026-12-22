# A pane takes a start command of any length

## Problem

Jordan's pane of jarvis showed `Released`, and died with `SyntaxError: JSON Parse error: Unterminated string`
when jarvis was woken, at #time:2026-12-22T14:27Z. jarvis runs again. The pane does not.

`wakeSupervisor` in `cli/src/supervise.ts` writes the start command to the pane as one line of JSON. The
pane parses each piece its socket gives it. Run on this Mac, a command of 8,013 bytes was read, and commands
of 20,000, 100,000, and 400,000 bytes failed at 8,192 bytes with that error. A start command carries the
agent's whole prompt, and the longest running here are 11,000 to 15,400 bytes.

Source, in #th_k63acdcfhjub:

> something crashed jarvis; post this on the board for triage
> <cite>Jordan, 12-22</cite>

## cli/src

### Capabilities

```diff
* A message wakes a sleeping session in the pane it already has, whatever the length of its agent's prompt.
```

### Precedent

**Newline-delimited JSON.** A message ends at its newline, and a reader keeps what came before until the
newline arrives. cmod reads the programs it starts this way already, in `readLines` of `cli/src/process.ts`.

### API changes

None. The sender already ends the command with a newline, so a pane opened by an older cmod is sent the
same bytes as today.

### Depends on

Nothing.

## Overlaps

None.

## UX changes

```diff
  A message wakes a session whose pane shows Released
-   the pane dies with a stack trace, and the session starts in another terminal
+   the session starts in that pane
```

## Architecture

- The pane keeps what each connection sent until its newline, then parses the line and answers.
- The sender keeps what the socket did not take, and writes it on `drain`.
- A line that is not JSON closes its connection and is reported in the pane. The pane stays open.
- A pane whose program runs still starts nothing a second time, as today.

`supervise.ts` goes once Claude Code runs outside cmod, in #th_d6ejx74gt74p. This ships before that, because
it closes panes today. A pane that is already open runs the old code until its session restarts.

## Verification

1. `cli/tests/supervise.test.ts`, red first: `cmod sessions run <session> --waiting` is sent a start command
   of 400,000 bytes, and runs it in its own terminal.
2. The same pane is sent a broken line, then a good one, and runs the good one.

## Done when

Both tests pass, and jarvis's sleeping pane starts jarvis in place on the released version.

## Revisions

1. The first.
