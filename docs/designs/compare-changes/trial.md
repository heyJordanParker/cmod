# The trial of comparing a change

The inbox change, `e3af4b2` in dotfiles, until its fix, `3e2b4a6`: 5.5 hours after it, and the 5.5 hours before it. A script ran the design's rule on this Mac's records.

- **How turns were split:** 312 of 2,407 turns had a recorded text, and split by it. The other 2,095 split by the time of the commit, because their conversations did not hold the text yet. In the last 6 hours before this trial, all 1,485 turns came from a session with its texts recorded.
- **How wrong time is:** at least 23 turns still ran on the old text after the commit, the last 57 minutes later.
- **The cause:** Jarvis's turns from a post that does not tag it went from 4.6 to 36.8 an hour, and all its turns from 29 to 71.
- **What an hour cost:** Jarvis from $19 to $74, the project manager from $9 to $26, all agents from $107 to $223, with 312 requests that belong to no turn.
- **What a finished task cost:** 40 tasks finished before and 66 after. All money divided by them went from $15 to $18, tokens from 35 to 41 million, and model minutes from 34 to 53. The median time from claim to end went from 51 to 35 minutes.
- **What is usual:** on each of the six days before, 12-16 to 12-21, all money divided by the finished tasks was from $11 to $22. So $18 alone shows no effect. The turns from posts rose eightfold, and that led to the cause.
- **An agent's own file:** 20 of the 30 newest saved prompts matched a version of the agent's file or role in git, Jarvis's own file among them. 53 of the 220 newest conversations hold a saved prompt.
- **A mod in past sessions:** only cmod's version is there, in the path of its rules. The others start with this release.
- **Its size:** this Mac wrote 536,393 request rows on 12-23, about 90 MB. devbox has 54 GB free, and a role's `telemetry.keep` prunes rows there too.

`Domain.md` is a symlink in the repository, so a changed file is followed to its target.
