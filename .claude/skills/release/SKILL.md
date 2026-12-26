---
name: release
description: Release a new cmod version, so npm, the GitHub release, and the cmod plugin carry it and the GitHub release says what changed. Use on "release", "publish", "ship", "cut a version", and after a /commit that was asked to release. Not for a mod's own release; `cmod publish` in that mod's folder does it.
---

# Release

A person reads the GitHub release to learn what a version lets them do, and what they must change in their mod before they update. `cmod publish` writes the release's notes from the version's section of the root `CHANGELOG.md`, and refuses a version with no section. So the changelog is written before the release, by hand, for the people who use cmod.

- `.claude-plugin/plugin.json`, `package.json`, `core/package.json`, and `cli/package.json` share one version.
- Pushing `release-<version>` runs `.github/workflows/release.yml`, which runs every suite, creates the GitHub release and the tags `v<version>` and `cmod--v<version>` through `cmod publish`, publishes both npm packages, and puts the version's `marketplace.json` on `main` last. A run that stopped partway runs again and does only what is missing.
- Pushing to `main` runs every suite and releases nothing, so `main` may hold work whose proof is still open.
- A mod's `"cmod"` dependency range installs only from a `cmod--v<version>` tag on the `release` branch commit, so a release without it breaks every fresh install of a mod that names a range.

## 1. Start the release branch, and pick the finished threads onto it

In the release worktree, start `release-<version>` at the last version's tag. Then pick the commits of each thread under the release thread's `Ships:`, oldest first:

```sh
git switch -c release-<version> v<last>
git -c merge.keep.driver=true cherry-pick --empty=drop <commits>
git show v<last>:CHANGELOG.md > CHANGELOG.md
```

The second command's `keep` driver stops one thread's changelog line from blocking another's. The last command drops the lines a pick still brought along, because step 3 writes the section.

IF a pick clashes in any other file:
### Keep only the lines the picked commit itself adds or changes
Then run `tsc` and the fix's own tests on the branch. The fix waits for another thread only when they show that its lines call code the branch lacks.

### Compare the branch with `main` before you go on
`git log --oneline --cherry-pick --right-only release-<version>...origin/main` lists what stays behind. Every code commit in it belongs to a thread that is not under `Ships:`.

## 2. Raise the version

Raise the version in all three files, and `coreVersion` in `core/src/records.ts`, to the same new version.

IF a commit since the last release changes or removes anything a mod author writes: an export, a `Mod` member, a `ModDefinition` key, a `package.json` `cmod` key, a `cmod` command or flag, or what a hook answer does:
### Raise the major version, and mark the commit breaking
End the commit's body with a `BREAKING CHANGE:` paragraph, before the file tree, naming what the author changes, in one paragraph with no blank line: `BREAKING CHANGE: mod.history moved to the sessions import. Read sessions.current.messages() for mod.history.messages().`

## 3. Write the version's section of CHANGELOG.md

Add `## [<version>] - <date>` under `## [Unreleased]`, and fill it from the shipped threads' lines in `main`'s `CHANGELOG.md` and from every commit on the branch, `git log --format=%B v<last>..HEAD`.

### Write what a person can do now, never the files
Put each change under `### Added`, `### Changed`, `### Removed`, or `### Fixed`, largest effect on the person first. A breaking change goes under Changed or Removed and says what the author writes instead. Leave out file trees, test names, and internal names a mod author never types.
Example: `- mod.history is gone. Read sessions.current.messages() instead.` under `### Removed`.

## 4. Pass the gate, commit, and push

Run the /repack-core end gate and commit with /commit. Then try the new program against the last release, and `git push origin release-<version>` once it passes.

### Run the trial before the push
`bun run --cwd cli build`, then `bun .claude/skills/release/trial.ts cli/dist/cmod-darwin-arm64 <last>`. It runs both programs on a sealed copy of this Mac's mail and Board, and judges each step by its work, the processor time of every cmod process on it, plus its waits, the time on anything but a processor, so another program that takes the processor changes no verdict. It fails when an answer fails, a list of every session takes over 5 s, or a Board read over 1 s, also when the last release was as slow. The start fails at over twice the last release's. A FAIL names the step it waited longest in.

### Name the undo in the release thread
`cmod install cmod@<last>` holds a computer on the last release until `cmod update cmod`. It goes back to 34.2.0 at the earliest.

### Date the version's section with the day you push
Set `<date>` in `## [<version>] - <date>` to today's date just before the release commit, even when the section was written on an earlier day.

## 5. Watch the release to its end

In the background, run `gh run watch <run id> --exit-status; cmod board reply <thread id> "Run <run id> exited $?."` on the run the push started, so the run's end wakes you. Then fetch `main`, which brings the release bot's `marketplace.json` commit.

### Prove the release reached people
`gh release view v<version> --repo heyJordanParker/cmod` shows the changelog section. `git ls-remote origin refs/tags/cmod--v<version>` prints the same commit as `git ls-remote origin refs/heads/release`. `npm view @cmodjs/core@<version> version` and `npm view @cmodjs/cli@<version> version` print the version. The release lists `cmod-<version>.zip`, `SHA256SUMS`, and a `cmod-<os>-<arch>` build for `darwin-arm64`, `linux-arm64`, and `linux-x64`.

### Judge the list on this Mac after the update, and again 30 minutes later
The trial's home runs no Claude Code adapter, so only the real server shows what waits for it. Once `cmod update cmod` is done, `bun .claude/skills/release/trial.ts installed` judges three lists of every session, each within 5 s of work and waits. Then `cmod board inbox snooze <release thread id> --until 30m`, and run it again when the Board wakes you, because a version can pass right after its install and fail later. A FAIL goes into the release thread as a failure, and the thread that promised the speed opens again.

## 6. Bring the version to `main`

On `main`, raise the version in the same four files, and move the shipped lines of `CHANGELOG.md` from Unreleased to the version's section, as the branch has it. Commit and push. The next release starts at this version's tag.

## 7. Clear the Log

`cmod log --json` lists every failure and warning any session on this computer met, newest first, with its mod, `count`, and the versions it ran on. An entry whose `versions.cmod` is older than the newest release on this computer happened before an update and needs no fix.

### Fix each failure of `cmod` the newest cmod still meets
Find its root cause and fix it before the next release. An entry of any other mod belongs to that mod's own repository.
Never: hide a failure from the Log to quiet its toast.
