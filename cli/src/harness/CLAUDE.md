# Facts

- @Precedent.md holds the system the sessions and their harnesses copy, and each deviation.
- Only this folder reads or writes a harness's own files, records, and environment variables, except `history.ts`, which still reads Claude Code's transcripts for the conversation index. `cmod serve` and every command reach a harness through `cmod/Harness` alone, as `dockerd` reaches `runc`.
