# Precedent

cmod's sessions and their harnesses copy Docker Engine and its OCI runtimes: https://docs.docker.com/reference/api/engine/

- `cmod serve` is `dockerd`: it holds every session's record and end, and a client only ever asks it.
- A `cmod/Harness` provider is an OCI runtime such as `runc`: it launches, lists, stops, exports, and imports the sessions of its own program, and no other part of cmod reads that program's files.
- `cmod sessions` is the `docker` command: `list` is `ps`, `list --json` and `read` are `inspect`, `wait` is `wait`, `follow` is `events`, `end` is `stop`, `open` is `start`, `delete` is `rm`, `export` and `import` are `export` and `import`, `harnesses` is `info`'s runtimes, and `--harness` is `--runtime`.
- A session's `process` is a container's `State`, and its `end` is the `State` a stopped container keeps.
- A transcript rotates as a `json-file` log does: at a compaction, once the process ended or before a resume, the whole file moves to `<session>/summarized/<n>.jsonl`, and the active file keeps only what the last compaction kept, which is what Claude Code loads. A read joins the rotated files and the active one.
- A process's exit reaches `cmod serve` as a container's exit event reaches `dockerd`: the harness checks each recorded process every second and tells `ended` once it is gone, and `end` returns once the stop finished, as `docker stop` does.
- A session's program runs in a herdr-core terminal, never under a cmod program, as a container runs under `containerd-shim` and outlives `dockerd`. herdr-core keeps each ended program's exit code, and `cmod serve` reads it, also for a program that ended while `cmod serve` was down.
- A session has the restart policy `unless-stopped`: one that crashed starts again and continues its cut turn, and one the person quit, ended, or released stays asleep.
- `open` returns once the harness's terminal runs Claude Code, with the status `starting`, as `docker start` returns once the runtime started the process.
- `start -- <arguments>` passes them to the harness's program, as `docker run IMAGE [ARG...]` does.

- Deviation: a session gives up after 3 crashes in 5 minutes, where Docker retries for good <- each start costs model requests
- Deviation: `process.status` names the agent's turn, `starting`, `ready`, `running`, `waiting`, `stopped`, or `error`, because an agent waits on the person where a container only runs <- an app shows who needs the person
- Deviation: `wait --condition` takes any of those statuses, with `--held` and `--timeout`, where `docker wait` waits only for an exit <- an app moves a session once it settles idle
- Deviation: `export --since` writes only what changed after a cursor <- anyhost keeps every running session in R2
- Deviation: `end --message` prints a line in the session's terminal once its process ends <- the person sees why a session ended there
- Deviation: a session another session's process started, through any command, becomes that session's task, found through its process's parents and then its herdr-core terminal's parent, where a container has no parent <- an agent's sessions list under the agent that started them
- Deviation: the active transcript starts at the last compaction's kept messages, where a rotated log starts empty <- Claude Code resumes from the active file alone
- Deviation: a person can start a second process of a session with Claude Code's own `claude --resume`, where a container never runs twice <- cmod learns of such a process only once it runs
