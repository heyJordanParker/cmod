# A fork onto a draft of our instructions: Frame

## Source

> I need a separate proposal for what we do right now (new thread) based on the same ideas
> <cite>Jordan, 12-27, on the proposal for versioned instructions</cite>

The plan Jordan approved for infinity names the call:

> `infinity sessions start --fork <session> --at <message> --prompts <branch> --readonly`
>
> The Context engineer proposes one experiment per fault: its cases and one post you approved, each rerun read-only on today's text and on each idea alone. Two cases and one post with three ideas are 12 sessions, on the subscription. You unblock it, and nothing more runs.
> <cite>Context engineer, the proposal Jordan accepted</cite>

The plan for right now, revision 2 of `agents-run-what-you-approved` in the instructions repository, asks cmod for it:

> cmod forks each case onto each draft, read-only, with every plugin the live session had. cmod adds the `--config` that does this.
>
> ```text
> cmod sessions start --fork <session> --at <message> --config /tmp/<thread>/<draft> \
>   "<the post>" -- --permission-mode plan
> ```
>
> `bin/draft <branch>`: the config folder of a draft, for cmod's `--config`
> <cite>Context engineer, revision 2 of agents-run-what-you-approved</cite>

The thread that asks cmod:

> Today `cmod sessions start --fork` takes no folder for the draft. Claude Code reads its CLAUDE.md, rules, skills, agents, hooks, and settings from `CLAUDE_CONFIG_DIR`, and our old trials proved that only for `claude -p`.
> Done when: the Context engineer knows which call starts such a fork, and the design names it. Nothing runs before Jordan approves the process.
> <cite>Context engineer, the thread's first post</cite>

## Problem

The Context engineer can't rerun a case Jordan corrected on a draft of the instructions, because `cmod sessions start --fork` starts the copy on the configuration folder of the session it copies, and takes no other. So no experiment runs, and Jordan picks each change to the instructions without seeing what it does, as he did by hand for two days.

## Outcome

One call forks a session at a message onto a draft's configuration folder, read-only, with the plugins and login the live session had, and the experiment reads the fork's answer like any session's.
