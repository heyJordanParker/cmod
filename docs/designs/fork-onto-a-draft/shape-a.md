# A: A draft is a Claude Code profile, and the fork names it

The draft of the instructions is one more Claude Code profile. The fork takes it with the
`profile` that `cmod/Sessions.start` already has. cmod gets no new mechanism, and the adapter
gets none.

```text
cmod sessions start --fork <session> --at <message> --profile /tmp/<thread>/<draft> \
  "<the post>" -- --permission-mode plan
```

Nothing below was run in Claude Code. "Code" means read in the source.

## From nothing

- The draft's text is one folder. `instructions` owns it, and only it writes it.
- Which folder a session reads is one fact of that session. cmod records it, the adapter turns
  it into the process's environment.
- The conversation is the source's up to one message. The adapter owns the copy.
- Login, installed plugins, and past transcripts belong to the computer, not to the text. So a
  draft folder shares them and replaces only the text.

## From the Precedent

Claude Code's `CLAUDE_CONFIG_DIR`: one folder is one whole configuration, and a second folder
beside `~/.claude` runs a session on other instructions. Its word here is "profile", which cmod
and cmod-claude-code already use. Langfuse's experiments give the outer loop only (one item, one
chosen prompt version), which the Context engineer runs. I did not open Langfuse's docs.

No difference from "nothing", except that Claude Code still reads some text outside the folder
(see R1).

## From our own projects

| System | What it owns today | In A |
|--------|--------------------|------|
| cmod `cmod sessions start`, `cli/src/commands/sessions.ts` | the fork call | kept, its help names `--profile` |
| cmod `cmod serve`, `cli/src/serve.ts` | a session's recorded profile | kept |
| cmod-claude-code adapter | `fork`, `launch`, profiles | kept |
| parkerlabs `profile/bin/profile` | a working profile with shared login, plugins, past sessions | kept, the pattern `instructions` copies |
| `instructions` | the drafts | gains the draft folder (X7) |

## Parts

| Part | Mechanism | Flag |
|------|-----------|:----:|
| A1 | **cmod: `--profile <folder>` is a documented flag of `cmod sessions start`.** The code carries it already: `harnessFieldsOf` (`cli/src/launch.ts:233`) turns it into the field `profile`, the fork object spreads the fields (`sessions.ts:639`), and `serve.ts` `begin` takes `task.profile` before the parent's and the source's. `profile` is in `startKeys` (`serve.ts:76`), so it never reaches the harness as an unknown field. Both fork paths keep it: from inside a session, `startBackground` in `core/src/runtime/conversations.ts` passes it on. The change is the usage and help text, one test in `cli/tests/` on the fake harness for each path, and the line in `cli/Capabilities.md`: "A person can start a session from another one's conversation, on any profile." A relative folder is read from the home folder, as `profileRoot` does today. | |
| A2 | **cmod-claude-code: no change.** `launch` sets `CLAUDE_CONFIG_DIR`, the usual login (`CLAUDE_SECURESTORAGE_CONFIG_DIR`), and the usual plugin folder (`CLAUDE_CODE_PLUGIN_CACHE_DIR`) from `environmentOf` (`cli/src/profile.ts`). `trustFolder` records trust in the profile's `.claude.json`. `launch` already passes `--system-prompt-snapshot off`, so the resume does not resend the source's recorded system prompt. `fork` writes the copy beside the source's transcript, and A3's `projects` link lets the profile resume it. | ⚠️ |
| A3 | **`instructions`: `bin/draft <branch>` makes a profile folder**, as `ready()` and `use()` in `parkerlabs/profile/bin/profile` do. It holds: the draft's texts, `.agents/` (cmod reads roles and agents from the profile's home, `cli/src/agents.ts:135`), `settings.json` with `claudeMdExcludes` for the live `CLAUDE.md` and rules and with hook paths pointing into the draft, `.claude.json` with onboarding, theme, and MCP servers, and `projects` linked to `~/.claude/projects`. Without that link the resume finds no conversation, and cmod reads no answer. | ⚠️ |
| A4 | **Read-only is Claude Code's plan mode, passed after `--`.** No code. It must be after `--`: the field form `--permission-mode plan` is overwritten by the mode the calling session told (`serve.ts` `begin`, `inherited`). | ⚠️ |

The one spike that settles A2 to A4: one fork of a real session onto a draft folder with a
marked line in its `CLAUDE.md`, a hook, and a post that asks it to write a file and to reply on
the Board. It waits for Jordan's approval of the process, as the thread says nothing runs before.

What the ⚠️ marks mean:

- A2: nobody has shown that a `--resume` under another config folder reads that folder's
  `CLAUDE.md`. `parkerlabs` showed it for new sessions. The old trials showed it for `claude -p`.
- A3: whether Claude Code also reads `~/.claude/skills` and `agents` for a session whose folder
  is under the home folder is unchecked. `claudeMdExcludes` covers only `CLAUDE.md` and rules.
- A4: that the later `--permission-mode plan` wins over the one the adapter adds, and what a
  draft's `permissions.allow` lets through in plan mode, are unchecked.

## Requirements

| R | A meets it? | Why |
|---|-------------|-----|
| R0 | Yes, if the spike passes | One call per case and draft, available without new cmod or adapter code. |
| R1 | Not proven, and not whole | The profile gives settings, skills, agents, hooks, and `CLAUDE.md`, with A3's excludes. Text outside the config folder stays live: the project's own files and `~/.config/rulebook`. Skill text the source loaded before the message stays in the conversation (R4). |
| R2 | Not proven | Plan mode blocks edits. Hooks still run, and allow rules or MCP tools may still write or post. |
| R3 | Partly | Login: yes. Plugins: the same plugin folder, so the versions installed now, which differ from the source's where a plugin updated since. Project plugins come with the same folder. A source's `--plugin-dir` folders must be passed again. |
| R4 | Yes | `fork` copies the chain through `--at` and nothing after it (`claude-code.ts` `fork`). |
| R5 | Yes, with A3's link | The fork is a session in the shared `projects`, so `cmod sessions read` reads it. |
| R6 | Yes for their processes and folders, not proven for what the fork does | The fork is a new id and a new process, and no other session's folder changes. What it could send or write is R2's open point. |
| R7 | Yes | `cmod sessions start --fork`, with one more flag. |

## Who builds what

- cmod: A1.
- cmod-claude-code: nothing, unless the spike fails on A2.
- `instructions`: A3.
- The Context engineer: the call, with A4.
