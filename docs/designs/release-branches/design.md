# A version is released from its own branch

## Problem

A finished fix waits for every other commit on `main`, or ships together with commits nobody has checked. Builders push to `main` before
their work is checked, and GitHub releases cmod only from what is pushed to `main`. Source: #th_ot2rza6rwzek.

Why this state can exist: `.github/workflows/release.yml` runs on `main` alone, so one branch is both where work gathers and what ships.
GitLab Flow keeps the two apart.

## The cmod repository, `.github/workflows`

### Capabilities

An orchestrator releases a finished fix while other pushed work is still being checked.

### Precedent

GitLab Flow's release branches, as [the shared release design](https://github.com/heyJordanParker/dotfiles/blob/00b0d0e/docs/designs/releases-need-no-second-verdict/design.md)
sets for every project. The workflow copies rulebook's, which released rulebook 0.18.4 from `release-0.18.4`.

### API changes

```diff
  .github/workflows/release.yml
- on: push to main
+ on: push to release-*, except a push that changes only .claude-plugin/marketplace.json
+ fails when the branch is not named release-<its version>
+ fails when npm has a newer version, because npm calls the last one published the latest
+ releases on GitHub first and on npm second, so a refused tag leaves npm untouched
+ its last step, after npm, puts the version's marketplace.json on main, where Claude Code reads which version is newest
- the step that leaves the release to main's run when main's workflows changed

  .github/workflows/test.yml
+ on: push to main, except a push that changes only .claude-plugin/marketplace.json
```

The release checks out with a deploy key, `RELEASE_DEPLOY_KEY`, because GitHub refuses the workflow's own token a tag whose workflows
differ from those on `main`. rulebook uses the same. cmod has neither the key nor the secret today, so the build's first step makes them:
a key pair of cmod's own, its public half a deploy key of the repository with write access, its private half the secret.

A run that stops partway runs again and does only what is missing, because the `version` job asks GitHub and npm what the version still
needs. The plugin and the program come from GitHub alone, so a
version npm does not have yet still installs. Until the last step, `main` lists the version before.

```diff
  .gitattributes
+ CHANGELOG.md merge=keep
```

A checkout that defines no `keep` driver merges `CHANGELOG.md` as text, as today. Only the release's cherry-pick defines it.

### Depends on

- Nothing. 33.14.0, #th_u3d7gflqi3wq, waits for this change and is the first version released from a branch. `main` holds 00c28e90 since
  03:26Z on 12-23, a commit of #th_3knsmjd2x6br, whose proof is still open, so `main` can not release 33.14.0 without it.

## Overlaps

- `cmod publish` pushes the branch it runs on, so it needs no change. A mod that releases from its default branch works as today.
- `site.yml` builds the docs after a run named Release completes. It still does, once for each release instead of once for each push. It
  takes the docs from the newest version tag that `main` contains, and a version on its own branch is not in `main`, so it will take the
  newest tag of all: `git tag --list 'v*' --sort=-version:refname`.
- npm trusts `release.yml` by its file name, which stays.
- `release`, the branch that holds what Users run, moves as today, inside `cmod publish`.

## UX changes

none

## Architecture

```
main            A --- B(unfinished) --- C(finished) --- marketplace.json + version
                                         \ cherry-pick          ^
release-33.14.0 v33.13.0 -------------- C' --- version commit --+--> npm, GitHub, `release`
```

The `/release` Skill gets the steps in this order:

1. Start `release-<version>` at the last version's tag.
2. Cherry-pick the commits of each thread under `Ships:`, oldest first, with
   `git -c merge.keep.driver=true cherry-pick --empty=drop <commits>`. No thread's line in `CHANGELOG.md`
   stops another's. A pick can still bring its line along, because Git asks the driver only when both sides changed the file.
3. A clash in any other file is resolved on the branch, keeping only the lines the picked commit itself adds or changes. The fix waits for
   another thread only when those lines call code the branch lacks, which `tsc` or the fix's own tests show there.
4. Raise the version, take `CHANGELOG.md` back to the tag's, write the version's section from the shipped threads' lines on `main`, and
   run the gate there.
5. Push the branch. The workflow runs every suite on it and releases it.
6. On `main`, raise the version and move the shipped lines from Unreleased to the version's section.

GitHub runs the workflow file of the pushed branch, and the tag of 33.13.0 holds the old one, which answers only to `main`. So the first
release branch, 33.14.0's, picks this change's commit before any fix. Every later branch starts at a tag that holds it. No release ships `.github`.

`/release` loses its rule that a breaking commit stays off `main` until its major version ships. Its reason was that `main` held what a
patch could release. A finished breaking commit goes to `main` like any other, and a patch leaves it out by not picking it. The rule to
raise the major version for a release that holds one stays.

`main` still runs every suite on every push, and releases nothing.

## Verification

### Known already

Tried on clones of cmod, from the tag of 33.13.0:

- Post delivery without the roles fix: every commit applies with the `keep` driver, `tsc` passes, and so do its 10 delivery tests.
- The fix that names the agent of a call, without post delivery: `cli/Capabilities.md` and `cli/src/serve.ts` clash. With only the fix's own
  lines kept, `tsc` and the fix's own `serve` test pass, so it needs nothing of post delivery.

### Before any version is public

The whole workflow runs on a public copy of the repository, `cmod-release-trial`, with its own deploy key. cmod's code is public already, and
GitHub runs a public repository's workflows free. The copy holds only what cmod's `main` and tags hold, plus the trial's own commits. Its Site
and Claude Code workflows are off. Only its two npm steps differ, and run `npm publish --dry-run`. `cmod publish` takes the repository from `origin`, so its tags, release, and branches are the copy's own.
There:

- With an unfinished commit on `main`, `release-<version>` holding one finished fix goes out whole: the GitHub release has every file, the
  version's commit does not contain the unfinished one, `marketplace.json` on `main` names the version, and its `cmod` for this Mac runs
  and prints it.
- A workflow edited on `main` after the branch was cut does not stop the tag.
- A run stopped after the GitHub release, then run again, finishes and releases nothing twice.
- A branch whose name is not its version fails, names both, and publishes nothing.
- A push to `main` runs the suites and releases nothing.

npm's trust in `release.yml` from a `release-*` branch is what the copy cannot show. rulebook 0.18.4 was published that way.

### With the first version

`gh release view`, `npm view`, and `cmod update cmod` on this Mac show the version, and the site's docs are its own.

## Done when

A finished fix of cmod is published from a `release-<version>` branch while `main` holds an unfinished commit, and that commit is not in the
version.
