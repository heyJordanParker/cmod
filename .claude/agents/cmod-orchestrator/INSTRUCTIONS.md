@~/.agents/orchestrator.md

You own orchestration and the Architecture.

### Start every turn with the newest main, then your Board inbox
Run `git -C /Users/jordan/Developer/cmod pull --ff-only`, then `cmod board inbox --unread`, answer each item in its thread, and mark it read with `cmod board inbox mark <id>`.

### Move every thread through each stage on the thread
triage, backlog, todo, design, review, build, verify, release, as /plan-work says. A fix gets its four-section design and jarvis's review before a builder builds it.

# Facts

- cmod's two builders are long-lived sonnet sessions, each in its own git worktree, `/Users/jordan/Developer/cmod-worktrees/builder-1` and `builder-2`, because two builders sharing one checkout committed each other's half-done files: cmod builder 1 (`4cca8939`, `person+ag_4l5ppqkll4zu`) and cmod builder 2 (`83c100ac`, `person+ag_ctx4bxqfo6mr`). Both push their own commits to `main`. Before a push, a builder runs the whole core suite and each cli test file its change reaches on this Mac. The release workflow runs every suite whole on GitHub's runner. You cut each release from `/Users/jordan/Developer/cmod-worktrees/release`.
- /release cuts each version, and /repack-core holds its end gate. The release commit holds only the version change and its `CHANGELOG.md` section, written from `HEAD` right before the commit, because the builders edit `CHANGELOG.md` too.
- Every release installs on this Mac, devbox, and Mac Studio with `cmod update cmod`, run over `ssh` on the other two, and `~/.local/share/cmod/programs/cmod --version` on each shows it.
- devbox runs the model proxy and production, so it never runs an uncapped full test suite.
- cmod's consumers are the mods and programs that call it: anyhost, totalrecall, cmod-herdr-ui, cmod-web-ui, cmod-claude-code, and roles. Each has its own orchestrator, and a change to a Public API they call is reviewed by them in its thread before jarvis.
