# A command's folder is the real one after `cd` to a variable the line sets

## Request

none. A check on releases hit it on a rehearsal of a deploy.

## Related requests

Jordan has the redesign of the checks on shell commands to answer. It asks `parseShell` to keep more of a line, and this change takes nothing from it.

## Problem

An agent rehearses a deploy in a copy of the project, with `T=/tmp/x; cd $T/scratch; bin/kamal deploy`. A check refuses it as a deploy of the real project.

### Cause

`parseShell` keeps no value of a variable. `changedFolder` in `core/src/utils/parse-shell.ts` takes the word after `cd` as it is written, so the folder of the next command is `$T/scratch`. rulebook joins that to the session's own folder, and each check then judges the project the session stands in.

## Why

A check judges a command by the folder it runs in. An agent can rehearse in a copy, and a real deploy written with a variable is judged too.

## Goal

none

## Current state

`parseShell` gives `folder: "$T/scratch"` for each of the three lines under `Done when`. An agent gets past it by writing the path twice.

## Solution

While `parseShell` walks a line, it keeps the variables the line sets to fixed text, as a shell does. It fills them in where it works out a folder, and nowhere else.

## User's perspective

1. An agent sets a variable to a path, changes into it, and runs a command.
2. A mod author's check reads the path the command really runs in.

## UX

No `UX.md` changes.

## Architecture

```text
core/src/utils/parse-shell.ts
├── ~ walk             keeps the variables beside the folder, and puts both
│                      back when a subshell closes
├── ~ finish           sets the variables of a command that only assigns,
│                      and of `export`
└── ~ changedFolder, addGit, addWrapper
                       fill the variables into the folder they change to
```

- **What fills in:** `$T` and `${T}`, in the folder of `cd`, `git -C`, and the folder option of a wrapper such as `env -C`.
- **What sets a value:** `T=/tmp/x` alone, several of them in one command, and `export T=/tmp/x`. A value may use a variable the line set before it.
- **What makes a variable unknown again:** a value with a substitution or a variable the line did not set, `unset T`, `read T`, and `for T in`. Its name then stays as it is written, as today.
- **What sets nothing after it:** `T=/tmp/x make`, which gives the value to that one command, and an assignment in a pipe, in the background, or in a closed subshell.
- **A substitution** such as `$(cd $T; ls)` starts with the variables of the line around it. The text of `bash -c` starts with none, as today.
- **`argv`, `reads`, and `writes`** keep the words as they are written.
- **Load:** one map for each line, and no file or program is read.

1. **One Precedent?** Yes, the shell's own variables, as POSIX defines them.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the folder of a command is where the shell runs it, and the shell fills the variable in first.
4. **Does today's code support it?** Yes. `walk` already carries the folder from one command to the next and puts it back after a subshell.
5. **One call for each action?** Yes.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes:

- A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
- A mod author can keep values for a session, a project, and a computer.
- A mod author can keep a mod's secrets out of its files.
- A mod author can give a person options to set.
- A mod author can draw views, pages, and widgets that every app shows.
- A mod author can show an HTML page.
- A mod author can change how a reply is drawn.
- A mod author can add a command, a tool, permission rules, a schedule, and a program.
- A mod author can read, search, and follow every session.
- A mod author can start a session, wait for one, and end one.
- A mod author can keep a list of sessions current.
- A mod author can keep something moving for as long as a person can see it.
- A mod author can reach the agent behind a session, whichever session it runs in now.
- A mod author can keep a tool, a Skill, or an agent type from an agent.
- A mod author can see what started a session.
- A mod author can use files, programs, the network, and a model.
- A mod author can do everything on the Board that a person can.
- A mod author can hear and change what an agent does on the Board.
- A mod author can draw a file of the Board where a text names it.
- A mod author can publish, read, follow, and delete artifacts.
- A mod author can draw the artifacts of a post or a reply, and redraw one when it changes.
- A mod author can offer an interface to other mods, and call theirs.
- A mod author can read every mod on the computer, and hear when one changes.
- A mod author can find what a text names, such as an agent or a thread, and open it.
- A mod author can show a time as every app shows it.
- A mod author can reach the mod's program on another computer.
- A mod author can draw a view with no session running, and notify the person.
- A mod author can test a mod without Claude Code.

### Precedent

VS Code's extension API, unchanged.

### API

No call changes. `ShellCommand.folder` holds the filled path where it held the variable's name.

### Depends on

As today.

## Related work

Decisions: none
Designs: none

## Overlaps

none

## Plan

1. The tests below, red first.
2. `walk` keeps the variables, and the three places that change a folder fill them in.

## Verification

`env -C core bun test tests/utils/parse-shell.test.ts` passes, with these tests:

- Each of these gives `/tmp/x/scratch` as the folder of `bin/kamal`. Red today:
  - `T=/tmp/x; cd $T/scratch; bin/kamal deploy`
  - `T=/tmp/x && cd "${T}/scratch" && bin/kamal deploy`
  - `export T=/tmp/x; cd $T/scratch; bin/kamal deploy`
- `T=/tmp/x; git -C $T/app push` gives `/tmp/x/app`. Red today.
- `T=/a; (T=/b); cd $T; ls` gives `/a`. Red today.
- `cd $U/a; ls`, `T=$(mktemp -d); cd $T; ls`, and `T=/a make; cd $T; ls` keep the variable's name in the folder.
- `T=/a; T=$(pwd); cd $T; ls` keeps `$T`, and never gives `/a`.

## Done when

- Those tests pass on GitHub.
- A release of cmod holds the change.

## Revisions

- 1: the first.
