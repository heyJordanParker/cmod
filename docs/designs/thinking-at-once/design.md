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

Both hold together: a thread shows an agent while a post of his there waits for that agent's answer, and at no other time.

## The Board, in the cmod program

### Capabilities

none new. "A person sees who is typing in a thread, and which agent is thinking in it", in cmod-web-ui, holds from the moment the agent has the post.

### Precedent

Slack's `assistant.threads.setStatus`, as today. The status belongs to a thread, an app can have one in several, an app sets it only where it will reply, and the reply clears it.

- Deviation: a status of his posts does not end after two minutes with no sign <- Slack's app sends it again while it works, and here the turn that runs says the same.

### API changes

none. `statuses` of a thread keeps its shape, and the web app draws the row he approved in #th_zabydjdypotj.

### Depends on

none

## Overlaps

- #th_3knsmjd2x6br is how fast a post reaches a busy agent. This shows the agent from then on and makes nothing faster.
- #th_zh3qtvxugmeo: a post that entered can still read `held`. It shows the agent either way, so the row is right before that fix.

## UX changes

```diff
  Jordan posts to an agent that is in the middle of other work
- nothing, for minutes
+ the agent's "is thinking" row, once its session has the post
  Jordan posts in three threads of one busy agent
- the row in one of them at a time
+ the row in each, until the agent answers there
```

Posts between agents show what they show today.

## Architecture

1. **One Precedent?** Slack.
2. **Does it hold for the Module?** Yes, and better: today an agent has one status for all its threads.
3. **From first principles:** whether an agent owes a person an answer is known already, from the post and the queue. A second record of it can only be wrong.
4. **Does today's Architecture support it?** Yes. `mail.sqlite` keeps each post's state, session, and times, and each session tells when its last turn ended.

**A row for each post of a person that waits for this agent's answer.** It is read from the queue and the thread, and stored nowhere. All of this holds:

| | |
| --- | --- |
| The post asks this agent | it tags the agent. A post that tags nobody asks each agent that has it and wrote in the thread before, or is assigned to it. In a new thread it asks each agent that has it and follows the channel |
| The agent has it | the queue says `held`. Or it says `starting`, and the session it started runs its turn. Or it says `taken`, and the session's last turn ended before that |
| Nobody has answered him | for a post that tags the agent: no post of the agent after it was `taken`, no answer to it, no reaction, and the agent did not mark the thread done. For a post that tags nobody, the first answer or reaction of any of those agents ends the row of all |

- **A reply to somebody else** that the agent wrote before it took his post ends nothing.
- **An agent that only follows the thread shows nothing,** and neither does one whose session is gone. `cmod serve` hears of a process that ends, killed ones too, and the row goes with it.
- **The end of the turn ends the row** of a post it took. A session that ends or restarts gives its `held` posts back to the queue, and the row goes with that.
- **A restart of `cmod serve`** brings each row back. The queue is on disk, and a session says when its last turn ended as soon as it connects again.
- **The one thread an agent works in** stays as it is today, beside these rows, with its end after 2 minutes.

## Verification

Tests in `cli/tests/board.test.ts`, red first:

- A session works in thread A. A person tags its agent in B and C, and the session holds both. A, B, and C show the agent.
- It answers in B. B shows nothing, and C still shows it. It marks C done in its inbox: C shows nothing. The same with a reaction, and with the end of the turn.
- The agent posts in B to another agent before it takes the person's post there. B still shows it until it answers.
- The agent only follows D, and a person posts there to someone else. It takes the post, and D shows nothing.
- A session that starts for a post shows in its thread when its turn begins, while the queue still says `starting`.
- The session is killed while it holds a post: the row goes. `cmod serve` is killed after a post was taken, and starts again: the row is back, and it goes with the turn's end.
- The session is killed after it took the post: the row goes.
- A person opens a thread in a channel with no tag: the agent that follows the channel shows. Two agents write in it, and the person posts again with no tag. Both have the post, and both show. One answers: neither shows.
- The person answers a Proposal with no tag. The agent that wrote it shows, and so does the one it is assigned to when that one has the post.
- An agent's post to another agent shows what it shows today.

All posts of Jordan since 12-20, replayed from a copy of the Board and the queue. The rule was tried on them already. Of his 180 follow-ups with no tag that an agent took:

| | |
| --- | --- |
| at least one agent shows | 180 |
| the agent that answered first had the post, and shows | 163 |
| the agent that answered first had the post, and does not show | 0 |
| the answer came from an agent that never had the post | 13 |
| nobody answered, so the row goes with the turn | 4 |

The three cases of the reviews too: #th_mb2hfv5aofcw and #th_ewb6uya6ikmx show no old row, and #th_gnkpctgjj5nk shows constructor for all 91 seconds.

On Jordan's Mac, a real agent runs a command of two minutes: a post in another thread shows the row in the web app within a second of `held`, with a screenshot.

## Done when

The checks pass, and it is in a release.

## Revisions

1. The status started when the queue marked a post delivered, in #th_umfec624rkwa-36ixpj.
2. It is read from the queue, from the moment the agent has the post, for each thread of a person that waits.
3. Only a post that asks the agent shows it, and only an answer to that post ends it. An agent that starts for a post shows with its turn.
4. A post with no tag asks the agent that answered last, or the one that follows the channel. A session that is gone shows nothing.
5. A post with no tag shows each agent that has it and takes part in the thread, and the first answer ends it for all. No rule picks one agent any more.
