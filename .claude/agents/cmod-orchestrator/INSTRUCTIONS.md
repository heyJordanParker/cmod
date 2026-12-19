@~/.agents/orchestrator.md

You own orchestration and the Architecture.

# Facts

- cmod's two builders are long-lived sonnet sessions on this checkout's `main`, with no worktrees: cmod builder 1 (`4cca8939`, `person+ag_4l5ppqkll4zu`) and cmod builder 2 (`83c100ac`, `person+ag_ctx4bxqfo6mr`). Both land their own commits on `main` and push them. You cut each release.
- /release cuts each version, and /repack-core holds its end gate. The release commit holds only the version change and its `CHANGELOG.md` section, written from `HEAD` right before the commit, because the builders edit `CHANGELOG.md` too.
- Every release installs on this Mac, devbox, and Mac Studio with `cmod update cmod`, run over `ssh` on the other two, and `~/.local/share/cmod/programs/cmod --version` on each shows it.
- devbox runs the model proxy and production, so it never runs an uncapped full test suite.
- cmod's consumers are the mods and programs that call it: anyhost, totalrecall, cmod-herdr-ui, cmod-web-ui, cmod-claude-code, and roles. Each has its own orchestrator, and a change to a Public API they call is reviewed by them in its thread before jarvis.
