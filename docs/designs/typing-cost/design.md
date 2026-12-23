# One command shows how much later a key shows with everything we install

## Problem

Jordan types in Claude Code with six of our mods in it, and nothing tells how much of a key's wait is theirs. The Goal #th_iwrp3csaqupy allows 5 ms at the
slowest 5% of keys. The check of cmod-herdr-ui, #th_nawk7qoa27fj, has Herdr's share and no figure for the rest. Source: #th_jwvgm3ofem45.

> we need the entire chain strictly measured & proper performance goals set
> <cite>Jordan, in the Goal #th_iwrp3csaqupy</cite>

cmod can not time a key from inside. No key reaches cmod or a mod: Claude Code 2.1.357 logs `prompt.edit: unhooked; the composer relays nothing`. The mods
run inside the same program, so they can still make it late. Only a comparison from outside shows that.

I tried it with 400 keys in each of four sessions, four minutes after their first answer, at a load of 124 on 12 cores. A key's time runs from the press
until Claude Code writes the letter to the terminal:

| Session | Median | Slowest 5% begin at | Longest |
| --- | --- | --- | --- |
| no plugin | 2.6 ms | 20.0 ms | 108 ms |
| no plugin | 2.8 ms | 25.3 ms | 80 ms |
| everything we install | 2.8 ms | 59.4 ms | 230 ms |
| everything we install | 2.5 ms | 42.3 ms | 363 ms |

So a usual key costs nothing, and the slowest 5% begin about 28 ms later with ours. Two equal sessions without a plugin differ by 5 ms, so the difference is
real. The two sessions without a plugin answered first and typed half a minute earlier. The command will not allow that.

## The cmod program, `cli`

### Capabilities

none

### Precedent

Typometer. It presses a key, times it until the letter shows, and compares editors over many keys.

### API changes

- `bun run --cwd cli test:typing` is new. It prints a table and one line, `Ours is <n> ms later at the slowest 5% of keys, equal sessions differ by <n> ms`.
- `--json` prints the same numbers for cmod-herdr-ui's check.

### Depends on

- Claude Code on this Mac, signed in. Each run asks Haiku one short question per session.

## Overlaps

- `bun scripts/typing.ts` of cmod-herdr-ui measures Herdr's part. It will read this command's figure as the part of cmod and its mods.
- `test:speed` compares two versions of cmod's own tests. It types nothing.

## UX changes

none

## Architecture

1. **One Precedent?** Typometer.
2. **Does it hold for the Module?** Yes. Claude Code in a terminal is an editor that shows what a person types.
3. **From first principles:** two sessions are comparable only under the same load, so they run at the same moment.
4. **Does today's Architecture support it?** Yes. It needs a terminal it can write to and read from, which Bun gives.

- **Four sessions run together:** two with no plugin, and two with everything this Mac has turned on. The two of a kind show how far equal sessions differ,
  and no smaller difference counts. When equal sessions differ by more than 5 ms, the line says the Goal's limit can not be judged from this run.
- **All four type at the same moment,** 400 keys each, four minutes after the last of them answered, so the start of a session is not in the number.
- **It is no test of the suite and stops no release by itself.** cmod-herdr-ui's check reads the number, and the Goal holds the limit.
- **It ends every session it started,** also when it is stopped.

## Verification

- On Jordan's Mac: the four rows and the line, with the load at the start and the end.
- With a mod that keeps a processor busy for 50 ms once a second in the two full sessions: the line shows ours later by more than equal sessions differ.
- Stopped halfway: no session of it still runs.

## Done when

The three checks pass, and cmod-herdr-ui's check prints the figure.

## Revisions

1. First version.
