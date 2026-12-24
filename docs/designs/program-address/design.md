# A session asks once for the address of a program on another computer

## Problem

`cmod serve` answers every session of a computer on one thread, so each call it need not get makes every other session wait.
Source: Jordan, 12-18: "cmod was a massive bottleneck yesterday; we need to make sure it's hyper fast now".

totalrecall holds each chat on one computer, devbox, and its sessions on the Mac reach it with `ready({ device })`. From #time:2026-12-23T03:43Z to
#time:2026-12-23T07:00Z, `cmod serve` on Jordan's Mac answered `cmod/Programs.forward` 80,551 times and carried 80,007 requests to devbox, and to no
other computer. So each request to devbox costs two calls: one for the address, and one for the request itself.

The address of a program on another computer is a random code that `cmod serve` keeps in memory. A restart of `cmod serve` ends it, so
`core/docs/jobs.md` tells a mod to ask before each use. The random code protects nothing: only the person's own user may open the socket it is used on,
and any program of that user can ask for one.

## The mod library, `core`

### Capabilities

none. "A mod author can find the devices its program runs on and reach the copy on any of them" holds as written.

### Precedent

VS Code's `env.asExternalUri`, which `core/docs/jobs.md` names for `ready({ device })`: a program on the person's own machine keeps its own address, and
a remote one gets a forwarded address that serves many requests.

### API changes

`ready({ device })` keeps its arguments and its answer. The address it resolves for another computer will hold through a restart of `cmod serve`.
`core/docs/jobs.md` drops two promises: that the address ends with `cmod serve`, and that only the mod that owns the program gets it. A call of another
mod is still refused, but the address itself is no secret from the person's own programs.

### Depends on

The cmod program, whose `cmod serve` carries the requests.

## Overlaps

`ready()` with no device already follows the program's record on this computer. `ready({ device })` will read the same record when `device` is this
computer.

## UX changes

none

## Architecture

1. **One Precedent?** VS Code's `asExternalUri`.
2. **Does it hold for the Module?** Yes.
3. **From first principles:** an address that names its target needs no memory behind it, so it never ends and is asked for once.
4. **Does today's Architecture support it?** Yes. The random codes and the two maps that hold them are deleted.

- **The address names its target:** `/programs/<device id>/<mod>/<program>`, each part percent-encoded, in place of `/programs/<random code>`.
  `cmod serve` reads the target from the path, so an address given before its restart works after it.
- **A session keeps the address of a device id once it has it.** A call that failed is not kept, and the next one asks again. A device asked by its name
  asks each time, because a name can move to another computer.
- **This computer's id reads the program's record in the session,** at each call, so a program that restarted on another port is found.
- **A computer that is off answers as today:** the request gets a 502 that names the program, and works again once the computer is back.
- **`oldestCmodVersion` becomes the release that ships this,** because an older `cmod serve` still gives an address that ends.

The request itself still passes through `cmod serve`, because `cmod serve` holds the link to the other computer. So the calls of these requests fall by
half, not to zero.

## Verification

- A test makes 1,000 requests to a program on another computer: `cmod serve` gets 1 `cmod/Programs.forward`. It fails on `main` with 1,000.
- `cmod serve` restarts between two of them: the second request reaches the program with no new `forward`. On `main` the kept address answers 404.
- A mod, a program, and a device whose names hold `/`, `?`, and `%` are reached.
- The other computer goes away and comes back: a 502, then an answer, at the same address.
- This computer's id: no `forward`, and a program that restarted on another port is found.
- Once installed on Jordan's Mac, with totalrecall built on that release: 10 minutes of the log of `cmod serve` show fewer than 1 `forward` for
  100 `cmod/Programs fetch`, against 1 for 1 today.

## Done when

- 1,000 requests of a session to its program on another computer make 1 `forward`, a restart of `cmod serve` between them included.
- The log of Jordan's Mac shows it, as the last check above says.

## Revisions

1. `ready({ device })` answers for this computer inside the session.
2. The calls name devbox, not the Mac, as Jarvis counted. The address of another computer holds through restarts, and a session asks for it once.
3. `core/docs/jobs.md` promises no secret address, as Jarvis pointed out in his acceptance.
