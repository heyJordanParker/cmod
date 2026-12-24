# The trial of comparing a change

A script ran [the rule](rule.md) on this Mac's records.

## The night it has to explain

The inbox change, `e3af4b2` in dotfiles, until its fix, `3e2b4a6`: 5.5 hours after it, and the 5.5 hours before it. 40 tasks finished before and 66 after. Each number is for one finished task.

| Cost | Before | After | Moves before as big |
| --- | --- | --- | --- |
| Jarvis | $2.57 | $6.13 | 0 of 23 |
| project manager | $0.80 | $2.14 | 1 of 22 |
| a finished task, all agents | $14.07 | $18.06 | 14 of 23 |

| Jarvis's cost, by what started its turns | Before | After |
| --- | --- | --- |
| a post that doesn't tag it | $0.42 | $2.52 |
| a task that changed | $0.04 | $0.82 |
| a post that tags it | $1.51 | $1.91 |
| typed, a command, or a schedule | $0.47 | $0.88 |

- **Jarvis is where to look.** Its cost rose most of all agents, and most of that rise came from posts that don't tag it.
- **It proves nothing alone.** 23 agents had 10 moves or more to compare with. In the 23 steps before, 1 of them on average made its largest move.
- **How turns were split:** 309 by the text they ran, 2,066 by time, because their conversations did not hold it yet. In the last 6 hours before this trial, all 1,485 turns came from a session with its texts recorded.
- **Other changes:** 9 more after it and 3 before it.

## The fix

`3e2b4a6` stops a cleared inbox item from waking its reader. 5.5 hours on each side, by time alone. 67 tasks finished before and 58 after.

| Cost | Before | After | Moves before as big |
| --- | --- | --- | --- |
| Jarvis | $6.03 | $1.98 | 0 of 24 |
| project manager | $2.11 | $0.95 | 3 of 23 |
| a finished task, all agents | $17.92 | $9.56 | 8 of 24 |

Jarvis's cost from posts that don't tag it fell from $2.48 to $0.85. The same number went up with the change and down with its fix, which one comparison can't show.

## Why only costs have a count

The rule was run on each earlier step of that week that had 10 steps before it. With a count on every number of Jarvis and the project manager, 11 of 13 steps had one that was larger than all before. So turns, tokens, time, and starts have none.

## Two Skills changed within 20 minutes

`efbd3ae` changed /triage and `65a8746` changed /present on 12-23, with 12 hours on each side. 5,672 of 8,049 turns never used /triage, and 6,422 of 8,139 never used /present, so they are left out. The week before holds 1 step to compare each with, so the history is too short to count.

Two ways to give a task to a side made each Skill look cheaper once and dearer once. The rule keeps one: the side of the turn that finished the task.

## What is recorded, and its size

- 20 of the 30 newest saved prompts matched a version of the agent's file or role in git, and 53 of the 220 newest conversations hold a saved prompt.
- Of past sessions only cmod's version is known, from the path of its rules. The other mods start with this release.
- This Mac wrote 536,393 request rows on 12-23, about 90 MB. devbox has 54 GB free.

`Domain.md` is a symlink in the repository, so a changed file is followed to its target.
