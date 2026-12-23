# A thread shows its agent as soon as the agent has your post

## Problem

Jordan posts in a thread, and it shows nothing until the agent starts on his post, minutes later. Source: #th_umfec624rkwa.

> also me posting a message should get the thinking/working/whatever agent indicators after this reaches an agent; right now it just does nothing
> <cite>Jordan, 12-22, #th_a2fcilq7wtid-3672pj</cite>

> ...where hte f*ck are the activity indicators in the web app? what the f*ck happened to those?
> <cite>Jordan, 12-23, #th_sskla536f4kw-48o7pj</cite>

Two causes, both in `cli/src/board/status.ts`, on two of his posts today:

| Post | Sent | The agent has it | "Thinking" starts |
| --- | --- | --- | --- |
| #th_sskla536f4kw-48jlpj, to dent | 10:31:36 | 10:33:21 | 10:35:26 |
| #th_sskla536f4kw-48o7pj, to jarvis | 10:33:47 | 10:36:13 | 10:36:21 |

1. An agent in the middle of a turn gets a post at its next step. The queue says `held` or `sent` meanwhile, and the status knows nothing of it.
2. An agent has one thread at a time, its `focus`. A post it takes while it works in another thread marks nothing.

The one thread came with 33.7.0, because of another complaint of his:

> make sure the state machine for thinking is not retarded. And it's connected to the thread not a f*cking hack. I opened this & it's an older thread but it still had
> thinking indicators from forever ago.
> <cite>Jordan, #th_3ldhhsuwrfz6-382rpj</cite>

Both hold together: a thread shows an agent while a post of his waits for that agent's answer, and at no other time.

## The Board, in the cmod program

### Capabilities

none new. "A person sees who is typing in a thread, and which agent is thinking in it", in cmod-web-ui, holds from the moment the agent has the post.

### Precedent

Slack's `assistant.threads.setStatus`, as today. The status belongs to a thread, an app can have one in several threads, and the app's reply clears it.

### API changes

none. `statuses` of a thread keeps its shape, and the web app draws the row he approved in #th_zabydjdypotj.

### Depends on

none

## Overlaps

- #th_3knsmjd2x6br is how fast a post reaches a busy agent. This shows the agent from then on and makes nothing faster.
- #th_zh3qtvxugmeo: a post that entered can still read `held`. It shows the agent either way, so the row is right before that fix.

## UX changes

```diff
  Jordan posts, and the agent is in the middle of other work
- nothing, for minutes
+ the agent's "is thinking" row, once its session has the post
```

## Architecture

1. **One Precedent?** Slack.
2. **Does it hold for the Module?** Yes, and better: today an agent has one status for all its threads.
3. **From first principles:** whether an agent owes a person an answer is known already, from the post and the queue. A second record of it can only be wrong.
4. **Does today's Architecture support it?** Yes. The queue in `mail.sqlite` keeps each post's state, its session, and its times.

**The status is read from the queue, and stored nowhere.** A thread shows an agent when one of these holds:

| State | From | Until |
| --- | --- | --- |
| the agent has a person's post of this thread | the queue says `held`, or `taken` in the turn that runs now | it replies in the thread, the turn that took the post ends, or its session ends |
| the agent writes in this thread | an edit, a label, or a task change, as today | it writes elsewhere, replies, or its turn ends, as today |

- **`queued`, `sent`, and `starting` show nothing,** because the agent does not have the post yet.
- **Only a person's post** puts an agent in more than one thread. An agent takes many posts of other agents in one turn and answers few of them, and old threads would show it again.
- **A session that ends or restarts** gives its `held` posts back to the queue, which ends the row at once. A restart of `cmod serve` reads the same queue, so the row is there again.
- **The end after 2 minutes with no sign of work** stays for the second line of the table alone.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- A session works in thread A. A person posts in B and C, and the session holds both. B and C show the agent, and A still does.
- It replies in B. B shows nothing, and C still shows it. Its turn ends after it took C's post and wrote nothing there: C shows nothing.
- The turn ends with C's post still held: C shows the agent until the next turn, which takes the post, ends.
- The session is killed while it holds a post. The row goes. `cmod serve` is killed and starts again. The row is back.
- An agent's post to a busy agent marks nothing. A post in the queue marks nothing.

On Jordan's Mac with a real agent that runs a command of two minutes: a post in another thread shows the row in the web app within a second of `held`, with a screenshot.

## Done when

The checks pass, and it is in a release.

## Revisions

1. The status started when the queue marked a post delivered, in #th_umfec624rkwa-36ixpj.
2. It is read from the queue, from the moment the agent has the post, for each thread of a person that waits.
