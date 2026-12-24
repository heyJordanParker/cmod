# The trial of comparing a change

The inbox change, `e3af4b2` in dotfiles, until its fix, `3e2b4a6`:

- **Shared text:** every load but one of its files matched a version in git. 23 turns still ran on the old text, the last 57 minutes later.
- **An agent's own file:** 20 of the 30 newest saved prompts matched a version of the agent's file or role in git, Jarvis's own file among them. The other 10 matched none, so they would count as unknown. 53 of the 220 newest conversations hold a saved prompt.
- **A mod in past sessions:** only cmod's version is there, in the path of its rules. The other mods start with this release.
- **The cause:** Jarvis's turns from a post that does not tag it went from 4.8 to 36.8 an hour.
- **More work, or worse:** all agents cost $137 an hour before and $231 after, and finished 8.5 and 12.3 tasks an hour. A finished task took a median of $6.05, 13.1 million tokens, and 20 minutes before. The 39 started after the change took $3.34, 8.4 million, and 25 minutes. 24 more were worked on in both and are left out.

`Domain.md` is a symlink in the repository, so a changed file is followed to its target.
