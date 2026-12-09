# Precedent

cmod's sessions and their harnesses copy Docker Engine and its OCI runtimes: https://docs.docker.com/reference/api/engine/

- `cmod serve` is `dockerd`: it holds every session's record and end, and a client only ever asks it.
- A `cmod/Harness` provider is an OCI runtime such as `runc`: it launches, lists, stops, exports, and imports the sessions of its own program, and no other part of cmod reads that program's files.
- `cmod sessions` is the `docker` command: `list` is `ps`, `list --json` and `read` are `inspect`, `wait` is `wait`, `follow` is `events`, `end` is `stop`, `open` is `start`, `delete` is `rm`, `export` and `import` are `export` and `import`, `harnesses` is `info`'s runtimes, and `--harness` is `--runtime`.
- A session's `process` is a container's `State`, and its `end` is the `State` a stopped container keeps.

- Deviation: `process.status` names the agent's turn, `starting`, `ready`, `running`, `waiting`, `stopped`, or `error`, because an agent waits on the person where a container only runs <- an app shows who needs the person
- Deviation: `wait --condition` takes any of those statuses, with `--held` and `--timeout`, where `docker wait` waits only for an exit <- an app moves a session once it settles idle
- Deviation: `export --since` writes only what changed after a cursor <- anyhost keeps every running session in R2
- Deviation: `end --message` prints a line in the session's terminal once its process ends <- the person sees why a session ended there
- Deviation: a session keeps one process. An older copy of the same id branches away, where a container never runs twice <- Claude Code 2.1.332 can run one id in two processes
