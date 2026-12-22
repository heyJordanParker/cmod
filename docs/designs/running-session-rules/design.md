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
+ - A person's running session is told, at its next prompt, each rule of the cmod plugin and of each mod turned on that changed since the session loaded it (`followRules` in `mod.ts`), and a reload of the plugin tells it nothing again.
```

### Precedent

**Claude Code's instruction files**, as the engine's `prompt.context` hook hands them over: `InstructionFile` has the
path, the tier, and the text as loaded, from the files the engine read when it made the conversation's first message
(at its start, after a compaction, and after a clear). The hook only reads them. cmod already hooks `prompt.context`
(`addKeptCurrent` in `core/src/jobs/prompt.ts`). The note a rule change adds stays what it is today: a note at the
end of the conversation, which `rulesNotes` in `src/mod.ts` builds.

```text
prompt.context input.instructionFiles   -> what the session holds (the baseline)
cmod rules sync, on disk                -> what the installed mods say
the note at the end                     -> the rules whose text differs between them
```

No deviation.

### API changes

none. `cmod rules sync` and its `--json` answer keep their shape.

### Depends on

- Claude Code's `prompt.context` hook, read only, in the types of Claude Code 2.1.317.
- The cmod program's `cmod rules sync`, as it is today.
- `cmod sessions reload`, which loads a new plugin version into a running session.

## Overlaps

None.

## UX changes

```diff
  A rule of a mod changes while a session runs
    a note "The <mod> mod changed these rules, which apply from now on" enters the session at its end
+   and the note is made against the rules the session holds, never against the rules on disk when the plugin started
  A session holds rules older than the installed ones
-   it keeps them until its Claude Code process restarts
+   its next prompt carries a note with the changed rules
```

## Architecture

1. **One Precedent:** Claude Code's instruction files, read as the engine states them. Nothing bespoke or from a
   second system.
2. **It still holds for the plugin**, which already answers the engine's hooks.
3. **From first principles** a session needs the rules it holds and the rules installed. The session's side comes
   from the session. Today it comes from the plugin's memory, which starts as the rules on disk when the hooks module
   starts, whatever the session loaded.
4. **Today's Architecture works around it** at exactly that start. Only that line changes.

**What a rule change costs.** The head of the conversation is never rewritten. The hook returns `next(e)` as it
received it, so no `prompt.context` answer changes the first message and no cached prefix is lost. A rule change
costs what it costs today: one note at the end, as long as the rules that changed. After a release that touches one
rule of 5,284 characters, that is about 1,300 tokens once per session, and a session whose rules did not change gets
nothing.

**What the baseline is, and where it lives.** The baseline is the text of each rule the session holds, by mod and rule
name. It lives in `state.session.rules` of the cmod plugin, which cmod saves with the conversation. It survives every
reload of the plugin, a `--resume`, and a fork, and starts over on `/clear`, as `docs/state.md` says. The module's own
memory (`applied` in `src/mod.ts`) goes.

**What the hook does.** At each `prompt.context` it writes the instruction files under a rules folder that `cmod rules
sync` linked (`<config>/rules/<mod>`, or the `rules` folder of a plugin copy in `~/.claude/plugins/cache`) into
`state.session.rules`: the engine has just read them for the first message, so they are what the session holds. The note
a prompt carries is the rules whose text on disk differs from `state.session.rules`, as `rulesNotes` makes it today, and
the prompt then writes the disk text into `state.session.rules`. When the engine lists none (`instructionFiles`
undefined, because another hook rewrote the text) and `state.session.rules` is empty, the note holds every rule of
each mod in full, once, and writes them.

**How the sessions open today get it.** A running session runs the plugin it started with, whose memory is the
defect, and it has no `state.session.rules`. After the release is installed, the orchestrator runs `cmod sessions
reload <session>` for each running orchestrator session, the Reload the plugin already offers a person after an
update. The reloaded plugin finds `state.session.rules` empty, so its next prompt carries the rules in full once, at
the end: about 5 KB (1,300 tokens) per session, once in the life of the conversation. It writes them to
`state.session.rules`, so each later reload finds them and sends nothing. A compaction rewrites the baseline from
what the engine loaded.

Deleted from `src/mod.ts`: `applied`, and the line that starts it from the rules on disk when the module starts. Tests
in `tests/mod.test.ts` change to start from `instructionFiles` and `state.session.rules`.

## Verification

1. `tests/mod.test.ts`, red first. The test kit fires `prompt.context` with an `instructionFiles` list that holds an
   older `replies.md` of the cmod plugin, and the sync answers the installed text. The next prompt's note holds the
   changed rule and no other. With `instructionFiles` undefined, the note holds every rule once.
   Command: `bun test tests/mod.test.ts -t instruction`. Expected: 3 pass.
2. The hook's answer equals its input: the test compares them. Expected: equal.
3. Live, in a real Claude Code session: start a probe with `env -u CLAUDE_CODE_SESSION_ID cmod sessions start`,
   change a rule file of a mod linked for it, send one prompt, and read what the next request cost. Command:
   `cmod sessions read usage <probe>`. Expected: input tokens that were cached stay cached, and the new tokens are
   about the note's length.
4. Live: `cmod sessions reload <probe>` on a probe that started on the older plugin copy, then a prompt, then a second
   `cmod sessions reload <probe>` and a prompt. Expected: the first prompt carries the rules in full, and the second
   carries none. Command: `cmod sessions search "adds these rules" --session <probe>` finds one note.
5. `tests/mod.test.ts`: a reload of the plugin with `state.session.rules` set sends no note. Expected: no note.

## Done when

- Each running orchestrator session holds the reply rules of the installed cmod after its next prompt:
  `cmod sessions search "#time:" --session <session>` finds the time tag line in a note or in its start, and dent's next
  reply that names a time uses the time tag.
- No session's cached prefix is lost: step 3 of Verification.

## Revisions

1. Moved from the reply #th_p6ordy5ykyao-391qpj, with the plugin's Capabilities line and the rule-file matching.
2. Round 1 of #th_p6ordy5ykyao-3a0qpj: the hook only reads, the note stays at the end so no head is rewritten and
   the cost is stated, and open sessions get the new plugin through `cmod sessions reload`, which sends the rules in
   full once.
3. Round 2 of #th_p6ordy5ykyao-3b05pj: the baseline lives in `state.session.rules`, which a reload keeps, so the rules
   are sent in full once in a conversation's life and never again by a reload.
