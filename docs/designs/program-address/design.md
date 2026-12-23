# A session reaches a program on its own computer without asking `cmod serve`

## Problem

`cmod serve` answers every session of a computer on one thread, so each call it need not get makes every other session wait.
Source: #th_nzbbhhbyzizi, from Jordan's request in #th_2dvc6yekgv24.

A mod that keeps one copy of its data for all computers reaches its program with `ready({ device })`, wherever that program runs. In 187 minutes of
the log of `cmod serve` on Jordan's Mac, that call, `cmod/Programs.forward`, came 415 times a minute on average and 1,441 times in the worst minute.
All calls of sessions together came about 1,200 times a minute, and took 79 ms each.

Nearly all of these name the computer the session runs on. For that computer `forward` reads the program's record and returns its address, which is
what `ready()` with no device already does inside the session.

## The mod library, `core`

### Capabilities

none. "A mod author can find the devices its program runs on and reach the copy on any of them" holds as written.

### Precedent

VS Code's `env.asExternalUri`, which `core/docs/jobs.md` names for `ready({ device })`. For a program on the person's own machine it gives the address
back as it is, and only a remote one gets a forwarded port.

### API changes

none. `ready({ device })` keeps its arguments and its answer.

### Depends on

`device.read()`, the session's own computer, which the session keeps.

## Overlaps

`ready()` with no device already follows the program's record. `ready({ device })` will use the same path when `device` is this computer, so there is
one way to find a program here.

## UX changes

none

## Architecture

1. **One Precedent?** VS Code's `asExternalUri`.
2. **Does it hold for the Module?** Yes.
3. **From first principles:** who already holds an answer does not ask for it.
4. **Does today's Architecture support it?** Yes. The choice is one line in `ready` of `core/src/jobs/program.ts`.

- **`ready({ device })` with this computer's id or name reads the program's record itself,** at each call, as `ready()` does in a session that
  follows a copy. So a program that restarted on another port is found at the next request.
- **Any other computer goes to `cmod serve`,** as today.
- **A program that does not run here answers as today:** the call fails and names the program and the computer, because `ready({ device })` waits for
  no start.

## Verification

- A test makes 1,000 requests with this computer's id: no `cmod/Programs.forward` reaches `cmod serve`. It fails on `main` with 1,000.
- The program restarts on another port between two requests: the second reaches the new one.
- The program does not run here: the call fails with the same words as on `main`.
- Another computer's id: one `forward`, as today.
- In a test home with totalrecall turned on and a stand-in for the model, one session fetches and sends 100 summaries: `cmod serve` logs no `forward`.

## Done when

- 1,000 requests of a mod to its own program on the same computer make no call to `cmod serve`, a restart of the program between two of them included.
- A program on another computer is reached as today.

## Revisions

1. `ready({ device })` answers for this computer inside the session.
