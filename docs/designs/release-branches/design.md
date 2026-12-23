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
+ its last step puts the version's marketplace.json on main, where Claude Code reads which version is newest
- the step that leaves the release to main's run when main's workflows changed

  .github/workflows/test.yml
+ on: push to main, except a push that changes only .claude-plugin/marketplace.json
```

The release checks out with a deploy key, `RELEASE_DEPLOY_KEY`, because GitHub refuses the workflow's own token a tag whose workflows
differ from those on `main`. rulebook uses the same.

### Depends on

none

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
release-33.14.1 v33.14.0 -------------- C' --- version commit --+--> npm, GitHub, `release`
```

The `/release` Skill gets the steps in this order:

1. Start `release-<version>` at the last version's tag.
2. Cherry-pick the commits of each thread under `Ships:`, oldest first. A commit that does not apply builds on unfinished work, and waits
   for it.
3. Raise the version, write its section of `CHANGELOG.md` from the branch's own commits, and run the gate there.
4. Push the branch. The workflow runs every suite on it and releases it.
5. On `main`, raise the version and move the shipped lines from Unreleased to the version's section.

`main` still runs every suite on every push, and releases nothing.

## Verification

- A push to a branch `release-<other>` whose files hold a different version: the run fails and names both, and nothing is published.
- The first finished fix after this change goes out from `release-<version>` while `main` holds an unfinished commit. `gh release view`
  shows the version, `git merge-base --is-ancestor <unfinished commit> cmod--v<version>` fails, `marketplace.json` on `main` names the
  version, and `cmod update cmod` installs it on this Mac.
- A push to `main` runs the suites and starts no release.
- After that release, the site's docs are the version's own.

## Done when

A finished fix of cmod is published from a `release-<version>` branch while `main` holds an unfinished commit, and that commit is not in the
version.
