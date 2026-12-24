# What Jordan asked elsewhere about where mods run

> and we want cmod to be fast with near zero footprint on the user's machine (the actual mods should use resources, not us – for everything slower we should optimize, schedule, or leave mods to use on demand)
> be careful with optimizations; those shouldn't result in capability changes or compromises – capabilities & user API stay the same and as approved
> <cite>Jordan, 10-21</cite>

> I am not convinced mods should be limited to a specific session. Are mods one per machine or one per session? do I have 30 anyhost mods active or just 1?
> what is the base architecture?
> <cite>Jordan, 11-19</cite>

> Solution 2: A mod hears its own session, as an extension hears its own window
> fine, approved; dispatch
>
>   Solution 1: cmod is VS Code's extension architecture, with a session where VS Code has a window
> okay, align that; approved dispatch
> <cite>Jordan, 11-19</cite>

Both stay. Each session keeps its own instance of each mod, and a mod hears its own session. What changes is where that instance runs.

> also the panel should likely be PERSISTENT and dynamically connect to the session; we seem to reinitialize PER session which seem architecturally wrong (it's not like mods and setup change PER session); so the fundamental networking is terrible too
> <cite>Jordan, 11-22</cite>

> Make sure this versioning hell is impossible too – having 30 terminals from various points of time open & ALL of them breaking randomly shouldn't happen.
> <cite>Jordan, 11-04</cite>

> And p95 RAM usage ON TOP of whatever Claude Code wants shoudl be sub 50Mb. Not some absurdity.
> <cite>Jordan, 11-15, about anyhost</cite>

> cmod needs to be harness agnostic
> <cite>Jordan, 12-13</cite>

> cmod should know about hooks; hooks are a universal harness tool, not a claude code tool
> the claude code adapter adapts our hooks to claude code
> <cite>Jordan, 12-21</cite>

> we're deleting ui from cmod; mods can have their own UI if they want
> <cite>Jordan, 12-21</cite>

> cmod should NOT depend on its adapters. that's what harness & client agnostic means
> <cite>Jordan, 12-22</cite>
