# A message is late after an hour, not after 5 minutes

## Problem

`cmod serve` files a thread for each message that no session took within 5 minutes. On 12-23 that was more than 80, and each woke an orchestrator who found that the
message had arrived. Source: #th_t424rvc3gjz5.

> why the F*CK do we have 20 of those identical fuckign posts??
> <cite>Jordan, 12-23, #th_2cjdrkgtb4pd-4g7hpj</cite>

Of 101 such messages, 100 are in the conversation they went to. Of the 72 whose time was read first, 23 had entered within 5 minutes, 45 within 15, and 4 later. So 5 minutes is an ordinary wait on a full Mac.

## cmod core, `core`

### Capabilities

none

### Precedent

Prometheus' `for:`, which holds an alert until its condition has lasted that long.

### API changes

none

### Depends on

none

## Overlaps

- #th_pia56zvvioob ends these threads, because the record it makes knows which message entered. This holds until then.

## UX changes

A channel gets a thread about a late message after an hour. A message that stays `queued` for an hour gets its thread. One that
reads `taken` and entered nowhere gets none, now or then: #th_yzljcxl2pn22 ends that loss.

## Architecture

1. **One Precedent?** Prometheus' `for:`.
2. **Does it hold?** Yes. The alert exists, and only its time changes.
3. **From first principles:** a post that nobody can act on is worse than none.
4. **Does today's Architecture support it?** Yes.

- **`stuckMs` in `core/src/runtime/interfaces.ts` becomes 1 hour,** and the thread's title and text say an hour.

## Verification

- A test: a message with no session for 59 minutes on the test's clock files nothing, and at 60 it files one thread.

## Done when

The test passes.
