# How a comparison counts

`compare` sums what the agents that ran a change cost before and after it, for each task they finished.

## Which turns count

| What the session ran | Its turn counts as |
| --- | --- |
| a version that holds the commit | after |
| only older versions of the changed file or tool | before |
| neither, and its record is whole | left out, and the answer says how many |
| not recorded | before or after by time, and the answer says how many |

A change to Jarvis's file compares Jarvis alone, and a change to a Skill the sessions that used it, from their first use. An unrecorded turn counts only for an agent the file is for. A file that no session loads splits every turn by time.

An instruction holds the commit when git has its text at the commit or later. A mod, and cmod itself, holds it when the tag of its release does.

## What the answer holds

- **Each agent that ran it, the largest move first, up or down:** its turns, dollars, tokens, and model minutes for each task finished in those hours, also for each start.
- **Each finished task:** all dollars, tokens, and model minutes of those agents, divided by the tasks they finished.
- **How often a cost moves as much by itself:** the same step, from one stretch of that length to the next, through the week before the change, between stretches that finished 10 tasks or more. A rise is counted against the rises, and a fall against the falls, so the harm a fix undoes never makes the fix look ordinary. Each agent's cost has this count, and the finished task's. With fewer than 10 moves it says that the history is too short.
- **How many agents reach 0 by chance:** the average in those same steps. In the night to 12-22 it was 2 of 23, so a 0 says where to look, and proves nothing.
- **Every other change of those hours** that these agents ran, by name.

A number for each finished task doesn't grow with a busy day. Turns, tokens, time, and starts explain a cost and have no count, because among 40 numbers some always look rare. What confirms it is to take the change back, or fix it, and compare again. A task counts on the side of the turn that finished it. 

## Which hours are compared

The 6 hours after the change with the 6 hours before it. A change younger than that compares the time since, with as long before. No caller picks other hours, so the command, the page, and a mod give one answer.

Six hours hold enough work and leave enough history. Of 191 changes to our instructions in one week, 190 had 10 finished tasks or more on both sides, and 161 had 10 moves to compare with. With a day on each side none had.
