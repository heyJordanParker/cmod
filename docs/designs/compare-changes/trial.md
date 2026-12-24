# The trial of comparing a change

A script ran the design's rule on this Mac's records.

## The night it has to explain

The inbox change, `e3af4b2` in dotfiles, until its fix, `3e2b4a6`: 5.5 hours after it, and the 5.5 hours before it. What is usual is the lowest and highest of the same hours on the 7 days before.

| | Before | After | Usual | |
| --- | --- | --- | --- | --- |
| Jarvis, dollars an hour | 19 | 74 | 0 to 16 | unusual |
| Jarvis, turns an hour | 28 | 71 | 0 to 29 | unusual |
| Jarvis, turns an hour from a post that doesn't tag it | 5 | 37 | 0 to 11 | unusual |
| Jarvis, dollars a turn | 0.67 | 1.04 | 0.21 to 1.05 | unproven |
| project manager, dollars an hour | 6 | 26 | 0 to 5 | unusual |
| all agents, dollars an hour | 103 | 218 | 27 to 146 | unusual |
| a finished task, dollars | 14 | 18 | 8 to 50 | unproven |
| a finished task, million tokens | 35 | 41 | 29 to 174 | unproven |
| a finished task, model minutes | 34 | 53 | 14 to 82 | unproven |

- **The rule points at the night, and at its cause.** Turns from posts that don't tag Jarvis rose eightfold, to more than three times the highest usual.
- **A finished task proves nothing there.** 40 finished before and 66 after.
- **How turns were split:** 309 by the text they ran, 2,066 by time, because their conversations did not hold it yet. No agent was left out, since the change holds rules that every agent loads. In the last 6 hours before this trial, all 1,485 turns came from a session with its texts recorded.
- **Other changes:** 9 more after it and 3 before it, such as the one that set the orchestrators' model 3 hours earlier.

## Two Skills changed within 20 minutes

`efbd3ae` changed /triage and `65a8746` changed /present on 12-23. 12 hours on each side, a finished task in dollars:

| | Before | After | Turns left out |
| --- | --- | --- | --- |
| /triage, all agents by time, as revision 4 did | 16.62 | 14.15 | none |
| /triage, only the agents that ran it | 7.52 | 6.56 | 5,672 of 8,049 |
| /present, all agents by time, as revision 4 did | 17.19 | 13.97 | none |
| /present, only the agents that ran it | 7.31 | 7.93 | 6,422 of 8,139 |

By time both look like a gain. Among the agents that ran them, a task got cheaper after one and dearer after the other.

## What is recorded, and its size

- 20 of the 30 newest saved prompts matched a version of the agent's file or role in git, and 53 of the 220 newest conversations hold a saved prompt.
- Of past sessions only cmod's version is known, from the path of its rules. The other mods start with this release.
- This Mac wrote 536,393 request rows on 12-23, about 90 MB. devbox has 54 GB free.

`Domain.md` is a symlink in the repository, so a changed file is followed to its target.
