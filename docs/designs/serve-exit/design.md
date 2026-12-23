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

**A command is also refused while the next `cmod serve` starts.** The service manager holds `serve.sock` between two runs, and macOS keeps at most
128 waiting connections there. Jarvis measured that the next one gets `ECONNREFUSED`. Every open session connects again in that time, so the
queue is full in seconds, and 33.14.0 took about 10 s on Jordan's Mac from its start until it took the socket.

**A command whose call is open at the exit is cut.** The closing steps of `serve` run `sessions.close()`, which closes the mail and the records,
and then `server.stop(true)`, which drops each open connection. Nothing waits for a call it already took. Jarvis dropped a small Bun server that
way, and its caller got `ECONNRESET`.

- A session waits through this. `nextLink` in `core/src/runtime/rpc.ts` holds a call until the next connection, up to `callDeadline`, and
  `reconnect` tries again meanwhile.
- A `cmod` command does not. `reachServe` in `cli/src/script.ts` asks once, and ends the command at the first `ECONNREFUSED`. That is what every
  Board command printed.

## The cmod program, `cli`

### Capabilities

none. "A person can install, update, and remove any Claude Code plugin" holds for cmod itself.

### Precedent

VS Code, which `cli/Module.md` names. When its extension host ends, `terminate` in `extHostExtensionService.ts` gives the extensions at most 5
seconds to finish, and then ends the process, whatever is still open.

For the calls around the exit: gRPC. Its `GracefulStop` takes no new call and answers the ones it took, and its wait-for-ready calls wait for the
next server. The sessions of cmod itself already wait that way.

### API changes

A `cmod` command that finds `serve.sock` and is refused waits for `cmod serve` up to `callDeadline`, and then fails as it does today. It failed at
once. With no `serve.sock` it still fails at once, because then no service holds the socket.

A call `cmod serve` had taken when it decided to exit is answered. It was cut.

### Depends on

none

## Overlaps

- The holder, `cmod program`, already sends SIGKILL to a copy 5 s after it asks it to stop. It never asks here, because `cmod serve` decides to exit
  by itself.
- `waitForServe` in `cli/src/script.ts` waits this way for `cmod sessions attach`, with no end. `reachServe` will use it with an end, so there is one
  wait.

## UX changes

none

## Architecture

1. **One Precedent?** VS Code's extension host.
2. **Does it hold for the Module?** Yes, with no new deviation.
3. **From first principles:** the process knows when its work is done, so it ends itself. Nothing else can tell a finished process from a busy one.
4. **Does today's Architecture support it?** Yes. The decision to exit has one place, `ending` in `serve`.

- **From its `exits, because` line, the closing steps get at most 5 s.** `cmod serve` writes the line once its last check ended, or after 5 s
  without it. The process then ends with `process.exit`, whether the steps finished or not.
- **When they finish sooner, it ends at once.**
- **The first closing step answers the calls it took.** From `ending` on, `cmod serve` takes no new call. It answers the ones it took, and only then
  closes the mail, the records, and the connections. A held `poll` is no call: it ends empty at once.
- **A call it did not take is sent again** to the next `cmod serve` by the caller, a command as well as a session, because nothing of it was done.
- **A call still running after the 5 s is cut,** and the command says its connection closed, as today. It is not sent again, because it may have been
  done.
- **When the 5 s pass, it logs which step had not finished,** so a slow step gets a name.
- **`reachServe` waits when the socket is there and refuses,** through `waitForServe`, until `callDeadline` passes. So a full queue makes a command
  wait, and it fails only when `cmod serve` stays away for 30 s.
- **The queue stays as it is.** macOS sets its length, and no process of cmod runs between two runs of the service to empty it.
- **Nothing is lost.** The Board, the mail, and the index are SQLite databases that commit each write before the call is answered.

## Verification

- A test starts `cmod serve`, leaves a socket and a timer open in it, and installs a newer version. The process ends within 1 s. It fails on `main`,
  where the process stays.
- A test where one closing step never finishes: the process ends 5 s after its `exits, because` line, and names that step.
- A post, a mail, and a label sent in the second before the exit are all there after the restart.
- A test with a socket whose queue is full, that nobody answers for 10 s: a Board read, a post, and `cmod sessions list` each wait and then answer.
  Each fails on `main` with `ECONNREFUSED`.
- With no `serve.sock`, a command fails at once and names the fix, as today.
- A Board read and a post, each held open by the test while `cmod serve` exits, are both answered. Each is cut on `main`.
- **An update, on each of the three computers, before the release.** The builder makes two builds of the finished commit, the second with a higher
  version. The first runs under the computer's own launchd or systemd, with its own service name and its own home, so no session of that computer
  notices. 200 connections keep coming back to it. The second build is then installed there 20 times in a row, with a Board read every 100 ms.
- **That home holds only data the test wrote,** as much of it as Jordan's Mac holds now: 183,000 Board documents and 230 MB of mail, all of it
  delivered. It holds no schedule, no session, and no other computer. A copy of a real Board or mail is never opened, because a `cmod serve` runs the
  schedules it finds and delivers the mail that waits.
- The programs `cmod serve` started end with it, as today.

## Done when

In the 20 updates on each of the three computers, from one build that holds this change to the next, with a Board read every 100 ms:

- no read is refused or cut, and the longest waits less than 20 s
- the old process ends at most 5 s after its `exits, because` line

That runs before the release, so the release can ship this thread. At the update that brings it, the old process still runs the old code. So that
release's agent watches the update on Jordan's Mac, and ends the old process by hand if it stays.

## Revisions

1. `cmod serve` ends its process after its closing steps, or after 5 s.
2. A command that is refused waits for the next `cmod serve`, as a session does.
3. It is proven before the release, by updates between two builds that hold it. A call `cmod serve` had taken is answered before it exits.
4. The proof runs on data the test writes, never on a copy of a real Board or mail.
