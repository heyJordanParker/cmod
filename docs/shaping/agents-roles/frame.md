---
shaping: true
---

# Agents, roles and rules: Frame

## Source

> we need agents to pick agent roles
>
> this opens 2 new problems:
> 1. cmod doesn't have an extension point for CLI commands - and we need one no matter what #2 does
> 2. should agent roles be integrated in cmod directly - as a core primitive; we also have another expansion of agents (in general) inside totalrecall (that allows them to be entire folders not just a singular file) that needs capability triage

Jordan, 2026-12-17, Board thread th_vi6yvo3y32xb.

> the folder-based agents format is likely misplaces & likely should live either in cmod OR in our claude code integration OR both; depending if it's just a claude code rewiring or it is also a global rewire (and needs a system precedent to define what our custom format even IS)
>
> and the roles should move to core cmod, not a separate plugin
>
> rulebook will then support PER role rules
>
> agents will have a list of roles in their frontmatter
>
> the whole manual switching of roles will go away (shift+tab & all that); those will be perisstent, not like our old modes which we started from
>
> we want to label those & make sure they're viisble everywhere & we want to define behavior & rules for rules; we also should be able to define various SHARED instructions for roles; i.e. we should be able to define an orchestrator role, design that & have that shared between ALL orchestrators BUT with their ability to extend that with custom instructions in their agent file
>
> agents to roles is 1:many; they should be defined with a list

Jordan, 2026-12-20 02:12Z, relayed by jarvis in th_uzvthcr7dre2.

> and this fucking proposal doesn't cover the FUCKING UX. HOW do roles "carry" their rules? what is my FUCKING UX? what files do I write? fucking where?
>
> Why the FUCK is my fucking approval required before this is finished our shapign & fcukign design process? do you even have a design.md doc???

Jordan, 2026-12-20 02:42Z, Board post 6649fe37-gsz.

The twelve problems agents hit, with their threads: project manager, th_uzvthcr7dre2-gat (P1 to P12 below).

## Problem

What an agent is, what it must do, and what it may not do live in four places that disagree: an agent file whose body replaces Claude Code's own instructions, a dotfiles hook that injects INSTRUCTIONS.md under a 9,500-character limit, an @ import of one shared orchestrator file, and a Roles plugin that holds one switchable role per session and is asked by rulebook up to 75,261 times a minute. Jordan cannot see which rules and shared instructions an agent runs under, a shared edit changes every agent unseen, a shared behavior reaches only the agents whose files remember to import it, and a session falls into a role by shift+tab or by default.

## Outcome

Jordan defines a role once, as the files he writes in one place, holding the role's shared instructions and its rules; lists an agent's roles in its file; sees every session's roles as labels wherever the session shows; and every agent listing a role runs under exactly that role's instructions and rules, extended by its own, for its whole life.
