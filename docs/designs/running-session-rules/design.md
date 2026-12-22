# A running session holds the rules of the installed cmod

## Problem

Jordan reads replies in Claude Code and the web app, and a reply that names a time must carry the time tag so the
time draws in his own zone. Dent's orchestrator wrote "18:00 Helsinki" and Jordan asked for the tag. Two causes: its
own instructions said "Use Helsinki time", which dent replaced, and its running session held older cmod reply rules
than the installed cmod.

Today the cmod plugin tells a session about a rule change with a note. `followRules` in `src/mod.ts` runs `cmod rules
sync` and keeps in the hooks module's memory (`applied`) the rules it last told the session about. A note carries the
difference. That memory starts as the rules on disk when the hooks module starts, whatever the session loaded.

What I observed in dent's orchestrator session:

- Its start notes at #time:2026-12-16T14:39Z, #time:2026-12-18T22:05Z, and #time:2026-12-19T18:27Z carry the cmod
  reply rules as "adds these rules from now on", 5,132 to 5,284 characters, none with the time tag line. That line
  entered `rules/replies.md` at #time:2026-12-20T03:54Z, in cmod 28.1.1.
- After #time:2026-12-19T18:27Z no note carried the time tag line, in 3 days. Its only cmod rules note in that time,
  at #time:2026-12-22T05:16Z, carries the sessions rule alone.
- Claude Code started its process again at #time:2026-12-22T13:36Z. Dent confirms its loaded `replies.md` is now
  33.6.0 and holds the time tag line.
- Which step dropped the change is not shown. Every candidate shares one defect: the plugin decides what the session
  holds from its own memory, not from what the session holds.

Source: Jordan, in a session with dent's orchestrator: "18:00 Helsinki ... we should have a dynamic tag for time
inside our claude code integration ... if you're not using it, tell project manager that we need an instruction fix".
Thread: #th_p6ordy5ykyao.

## The cmod plugin

### Capabilities

```diff
  - A mod can reach every other session through `cmod serve`, which the plugin keeps running as a service (`program` with `isService` in `mod.ts`).
+ - A person's running session holds the current text of every rule of the cmod plugin and of each mod turned on, at its start, after each compaction, and at the prompt after a rule file changes (`heldRules` in `mod.ts`).
```

### Precedent

**Claude Code's instruction files**, as the engine's `prompt.context` hook hands them over and takes them back:
`InstructionFile` has the path, the tier, and the text as loaded, and a list the hook returns is sent again for each
file whose text differs. cmod already keeps a block current with it (`addKeptCurrent` in `core/src/jobs/prompt.ts`).

```text
prompt.context input.instructionFiles   -> what the session holds
cmod rules sync, on disk                -> what the installed mods say
the hook's answer                       -> the files the session holds, with the installed text
```

No deviation.

### API changes

none. `cmod rules sync` and its `--json` answer keep their shape.

### Depends on

- Claude Code's `prompt.context` hook and `$.ui.invalidate("prompt.context")`, in the types of Claude Code 2.1.317.
- The cmod program's `cmod rules sync`, as it is today.

## Overlaps

None.

## UX changes

```diff
  A rule of a mod changes while a session runs
-   a note "The <mod> mod changed these rules, which apply from now on" enters the session
+   the session holds the new text of that rule after its next prompt, and no note appears
  A session holds rules older than the installed ones
-   it keeps them until its Claude Code process restarts
+   it holds the installed ones after its next prompt
```

## Architecture

1. **One Precedent:** Claude Code's instruction files, whole, through their own hook. Nothing bespoke or from a second
   system.
2. **It still holds for the plugin**, which already answers the engine's hooks and keeps blocks current with them.
3. **From first principles** a session needs the current text of each rule file it holds. Two facts give that: the
   files it holds, which the engine states at `prompt.context`, and the text on disk, which `cmod rules sync` lists.
   The text it must hold is worked out from them. Nothing is stored.
4. **Today's Architecture works around it.** It stores what it told the session in the hooks module's memory and
   assumes the session holds the rules on disk at the module's start. The memory goes.

What the hook does, at each `prompt.context`: for each `InstructionFile` whose path is a rule file of a mod that
`cmod rules sync` linked, it compares the loaded text with the text on disk, trimmed of its frontmatter and edges.

```text
same text                  -> the file stays as it is
different text             -> the file with the text on disk
no rule of that name now   -> the file is dropped
```

A rule file is one whose folder is the link `<config>/rules/<mod>`, or the `rules` folder of any copy of that mod's
plugin in `~/.claude/plugins/cache`, because a session that loaded an older copy holds that copy's path. Dent's old
rules came from a copy under `Developer-linked/cmod/20.18.14-…/rules`.

`prompt.context` fires when the conversation starts and after a compaction or a clear. Between them, the plugin's
existing `beforePrompt` hook already runs `cmod rules sync` and knows when a rule file changed (`watched` mtimes).
It then calls `$.ui.invalidate("prompt.context")`, so the engine asks the hook again before the next request.

Deleted from `src/mod.ts`: `applied`, `rulesNotes`, and the note `rulesNote` returns. Kept: `followRules` runs the
sync and places the links. Tests in `tests/mod.test.ts` that expect a note ("adds these rules", "no longer apply",
"changed these rules") change to expect the hook's answer.

## Verification

1. `tests/mod.test.ts`, red first. The test kit fires `prompt.context` with an `instructionFiles` list that holds an
   older `replies.md` of the cmod plugin, and the sync answers the installed text. The hook's answer holds the
   installed text. A file whose rule is gone is dropped, and an unchanged list comes back as given.
   Command: `bun test tests/mod.test.ts -t instruction`. Expected: 3 pass.
2. A rule file changes between two prompts: `$.ui.invalidate("prompt.context")` runs once, before the second prompt,
   and not when nothing changed. Same file and command.
3. Live, in a real Claude Code session: start a probe with `env -u CLAUDE_CODE_SESSION_ID cmod sessions start`,
   change a rule file of a mod linked for it, send one prompt, and ask the probe to quote that rule. Expected: the
   new text. Then leave a probe running across a `cmod update` and ask the same. Expected: the installed text.
   Command: `cmod sessions read messages <probe> --last 2`.

## Done when

- Each running orchestrator session holds the reply rules of the installed cmod after its next prompt:
  `cmod sessions search "time tag" --session <session> --context <n>` finds no older text, and dent's next reply that
  names a time uses the time tag.
- No transcript holds the note "The <mod> mod changed these rules": `cmod sessions search "changed these rules"
  --session <probe>` finds none after step 3 of Verification.

## Revisions

1. Moved from the reply #th_p6ordy5ykyao-391qpj. Its content is the same. It adds the plugin's Capabilities line, the
   rule-file matching, and the invalidation.
