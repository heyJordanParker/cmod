## B: A draft is a Claude Code profile

The draft folder is one more Claude Code profile. cmod already starts a fork on a profile. No new flag, API field, or adapter call. The read-only rule and the leak guards live in the draft's `settings.json`.

```text
cmod sessions start --fork <session> --at <message> --profile /tmp/<thread>/<draft> "<the post>"
```

### From nothing

- Which instructions a session reads is one fact: its Claude Code config folder. Claude Code owns it, and cmod keeps it per session as `profile`.
- What the folder holds is owned by `instructions` (`bin/draft`, X7).
- What the fork may not do is a property of the folder, so it holds after cmod releases and resumes the fork. Arguments after `--` don't: `resumeSession` (`cmod/cli/src/launch.ts`) passes no `args`.
- The conversation is the source's, stored in one `projects/` folder that every profile reads.

### From the Precedent

- Langfuse experiments: a dataset item runs on a prompt version picked by one parameter of the run. Nothing else of the app changes. Here the item is `--fork --at`, and the version is `--profile`.
- Claude Code: `CLAUDE_CONFIG_DIR` picks the user instructions, and `claudeMdExcludes` keeps other CLAUDE.md files out ([memory docs](https://code.claude.com/docs/en/memory)).

### From our own projects

- `~/.claude/profiles/parkerlabs` is already such a folder: `current -> releases/0.4.0`, `projects -> ~/.claude/projects`, and `claudeMdExcludes` for `~/.claude/CLAUDE.md` and `~/.claude/rules/**`. Kept as it is. A draft copies its layout.
- cmod: `task.profile` reaches `harness.launch` (`core/src/runtime/interfaces.ts` ~1931, `cli/src/serve.ts` 355-356). `cmod sessions start` already hands `--profile` through as an unknown field (`harnessFieldsOf`, `cli/src/launch.ts`; `cli/src/commands/sessions.ts` 639). Kept, and documented.
- cmod's agents and roles on a profile come from `<profile>/.agents` (`cli/src/agents.ts` 135). Kept.
- cmod-claude-code: `environmentOf` (`cli/src/profile.ts`) sets `CLAUDE_CONFIG_DIR`, keeps the usual login, and keeps the plugin folder of `~/.claude`. `fork` copies the chain up to `--at`. `launch` passes `--system-prompt-snapshot off`. All kept.

### Parts

| Part | Mechanism | Flag |
|------|-----------|------|
| B1 | **The call. Builds: cmod.** `--profile <whole path>` on `--fork` becomes a documented flag in `cli/src/commands/sessions.ts`: one line of `start` help, one test that the fork's launch gets the folder, and the `cli/Capabilities.md` line "A person can start a session from another one's conversation, also on another of their profiles." The value already flows today (read from code, not run). A relative path resolves against home (`profileRoot`), so the call gives a whole path. | |
| B2 | **The draft folder. Builds: `instructions`, in `bin/draft <branch>`.** It copies the parkerlabs profile layout: `CLAUDE.md`, `principles`, `rules`, `skills`, `agents`, `hooks`, `Domain.md`, `.agents` linked into the draft's worktree; `projects` linked to `~/.claude/projects` (without it `--resume` finds no conversation, because `fork` writes beside the source); `plugins/synced` as parkerlabs keeps it; a copy of `~/.claude.json` as `.claude.json`, so no first-run question; the draft's `settings.json`. | |
| B3 | **The draft's `settings.json`. Builds: `instructions`, in `bin/draft`.** Starts from the live settings on that branch (same `enabledPlugins`, `pluginConfigs`, `env`, including `ANTHROPIC_BASE_URL`). Adds `claudeMdExcludes` for the live `CLAUDE.md` and `rules`, and rewrites each `~/.claude` or `~/.agents` path in hooks and settings to the draft folder. | |
| B4 | **Read-only. Builds: `instructions`, in the same `settings.json`.** `permissions.deny`: `Bash`, `Edit`, `Write`, `NotebookEdit`, `Monitor`, `Workflow`, `CronCreate`, `RemoteTrigger`, `SendMessage`, and one `mcp__<server>` entry per server and mod tool server. Deny rules hold under `bypassPermissions`, which the fork inherits from its parent. | ⚠️ the list is a blocklist: a tool a plugin adds later is not on it. How to prove it complete is a spike: list the fork's tools. |
| B5 | **Spike before build. Runs: cmod, after Jordan approves.** One fork onto a draft holding a marker line in `CLAUDE.md`, one rule, one skill, one hook. Read the fork: the markers show, live ones don't, a `Write` is refused. | ⚠️ nothing here was run. Interactive launches on a profile work (parkerlabs has its own `history.jsonl`), but a resume onto one is unproven. |

cmod-claude-code builds nothing.

### Fit

| R | Met | Why |
|---|-----|-----|
| R0 | ✅ | One call per case and idea, at any message of a session on this computer. |
| R1 | ⚠️ | Claude Code reads user texts from the draft, and B3 shuts out the live ones. Three limits: texts already in the conversation stay (R4); a project's own `CLAUDE.md` and `.agents` stay live, so a draft can't change an orchestrator's agent file until it moves into `instructions`; `~/.config/rulebook` is outside the config folder. Proven only by B5. |
| R2 | ⚠️ | B4 denies every writing tool we can name, also after a resume, whatever the draft's text says. Completeness rests on the B5 tool list. |
| R3 | ⚠️ | Same login, and the same plugin folder and enabled list, so all forks of one experiment match each other. The versions are those installed when the fork starts, not those the live session loaded before an update: nothing records those today. |
| R4 | ✅ | `fork` copies the chain ending at `--at`, and nothing after it. |
| R5 | ✅ | The transcript lands in the shared `projects/`, and cmod keeps the fork's profile, so `cmod sessions read` reads it like any session. |
| R6 | ✅ | A profile changes only the fork's environment. No live file is written, except the fork's own transcript in the shared `projects/`. |
| R7 | ✅ | `cmod sessions start --fork`, with the profile every start already takes. Revision 2's `--config` is not built: it would be a second name for `profile`. |

### Boundaries

The draft folder is built by `instructions` (X7). No session without `--profile` changes (X8). Claude Code only (X9). A source on another computer is out: the call runs where the source's conversation is.
