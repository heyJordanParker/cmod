# Facts

- @Module.md holds what this module does and the precedent it follows.
- @Capabilities.md lists what this module lets a User do.
- Claude Code 2.1.332's `$.fs.write` truncates and writes the file in place, and serializes writes only inside one process, while it can run one session id in two processes. So each copy of the cmod plugin writes its own Log file, named by a random id `failureLog` takes once, because two copies sharing `log/<session>.json` left a shorter write followed by the longer one's tail, which no reader parses. A reader in another process can catch a Log file between that truncate and its text, so a file changed within `logSettleMs` in `core/src/records.ts`, a minute, counts as being written: Settings and `cmod log` skip it with no warning, and `cmod serve` renames only an older one it cannot read to `<name>~` at its start, as journald sets aside a corrupt journal.
