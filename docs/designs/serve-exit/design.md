# `cmod serve` ends when it says it exits

## Problem

An update of cmod can leave a computer without its Board and its sessions until somebody ends the old process by hand.
Source: #th_aqlxvn3inldj.

On Jordan's Mac the update to 33.14.0 made `cmod serve` log `exits, because a newer cmod is installed`. A minute later the process still ran. It
used no processor time and listened on no socket, and every Board command failed with `ECONNREFUSED`. The rulebook session ended it with
`launchctl kickstart -k` after more than a minute, and 33.14.0 answered. On Mac Studio the same update took 2 s, and on devbox 12 s.

- `serve` in `cli/src/commands/serve.ts` had finished its work. It had closed its servers and deleted `serve.json`, its second last step. The
  last step, `index.close()`, waits for nothing.
- `cli/src/main.ts` then only sets `process.exitCode`. A process ends by itself once nothing it opened is still open. The old process still held
  the Board's database and four sockets, so it never ended.
- The service manager starts the next `cmod serve` only after the old one ends.

Which of the open things kept it is unknown. The next one a change leaves open would do the same.

## The cmod program, `cli`

### Capabilities

none. "A person can install, update, and remove any Claude Code plugin" holds for cmod itself.

### Precedent

VS Code, which `cli/Module.md` names. When its extension host ends, `terminate` in `extHostExtensionService.ts` gives the extensions at most 5
seconds to finish, and then ends the process, whatever is still open.

### API changes

none

### Depends on

none

## Overlaps

- The holder, `cmod program`, already sends SIGKILL to a copy 5 s after it asks it to stop. It never asks here, because `cmod serve` decides to exit
  by itself.
- The service manager holds `serve.sock` between two runs, so a call made in between waits for the next `cmod serve`. That works as long as the
  gap is short, and does not change.

## UX changes

none

## Architecture

1. **One Precedent?** VS Code's extension host.
2. **Does it hold for the Module?** Yes, with no new deviation.
3. **From first principles:** the process knows when its work is done, so it ends itself. Nothing else can tell a finished process from a busy one.
4. **Does today's Architecture support it?** Yes. The decision to exit has one place, `ending` in `serve`.

- **From the moment `ending` aborts, the closing steps get at most 5 s.** The process then ends with `process.exit`, whether they finished or not.
- **When they finish sooner, it ends at once.**
- **When the 5 s pass, it logs which step had not finished,** so a slow step gets a name.
- **Nothing is lost.** The Board, the mail, and the index are SQLite databases that commit each write before the call is answered.

## Verification

- A test starts `cmod serve`, leaves a socket and a timer open in it, and installs a newer version. The process ends within 1 s. It fails on `main`,
  where the process stays.
- A test where one closing step never finishes: the process ends 5 s after its `exits, because` line, and names that step.
- A post, a mail, and a label sent in the second before the exit are all there after the restart.
- The programs `cmod serve` started end with it, as today.

## Done when

On each of the three computers, at an update of cmod with a Board read every 100 ms:

- no read is refused
- the old process ends at most 5 s after its `exits, because` line

## Revisions

1. `cmod serve` ends its process after its closing steps, or after 5 s.
