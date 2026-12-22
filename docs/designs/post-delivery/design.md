# Every post of a person reaches its agent

## Problem

Jordan writes to agents on the Board all day, and some posts never reach one. From 12-21 21:00Z to 12-22 21:20Z Jordan
wrote 156 posts. I followed each one from the Board to the conversation of its agent.

```text
sent to no agent at all         8 posts        "QUOTE ME.", "what the F*CK is the question", "Get them going", "K"
sent, then given up            23 deliveries   to copies of jarvis that did not start
sent, and in the conversation 150 of the newest 150 marked delivered
marked delivered after          3 s for half, 55 s for the slowest tenth. That mark is set before the session has it
in a new copy's conversation    100 to 200 s, six posts of 12-22 22:19Z to 22:28Z, each to a new copy of an agent
```

> I don’t want stupid notifications. I want my posts to reliably fucking reach agents. Not coping and hacks around
> unreliable software. [...] Review ALL implicit and explicit state machines in this. Make sure all of those are sensible.
> <cite>Jordan, 12-22, #th_pq3kysbiql57-3ihdpj</cite>

Revision 6 told Jordan that a post was lost. This revision removes each way to lose one, and shows nothing new.

## Every state machine a post goes through today

```text
where                 states today                                   the fault, and who saw it
--------------------  ---------------------------------------------  ------------------------------------------------
1 whom it is for      woken, or dropped when the task is finished    all 8 posts sent to nobody were untagged replies in
  board/wake.ts                                                      a completed thread. isOpen drops them. No trace.
2 Board to queue      a call in memory, right after the post is      serve stops, or the mail database is locked, between
  board/route.ts      stored in another database                     the two: a check of the project manager was lost so
                                                                     on 12-22 at 09:09Z
3 the queue row       waiting, handed, delivered, failed,            failed is an end for a session that did not start:
  mail.sqlite         discarded, in five columns                     23 posts of Jordan, 60 messages in all
4 handed              set until the session says it took it, with     32 rows stand there now, the oldest since 12-19. No
                      no end when the same session runs on           code tries them again
5 delivered, asleep   set when the session is started, before it     the check that it did start is a 60 s timer in
                      has the message                                memory, so a restart in that minute loses the post
6 did not start       a note in memory for 10 minutes                gone at a restart, so the next try starts over
7 which session       chosen once and written into the row           the row stays with a copy of jarvis that can't start,
                                                                     while jarvis itself runs
```

`asked`, `sentWithAsk`, and `refused` in memory only save repeated work. The session refuses a message it has, so they lose
nothing.

## The cmod program

### Capabilities

```diff
+ - A person's post reaches an agent of its thread, whatever state its task has (`cmod board reply`).
- - A session is told when its Board post failed to reach a session.
```

The removed line goes because a Board post no longer fails.

### Precedent

**Amazon SQS, whole, for the queue.** A message stays in the queue until its receiver deletes it. Receiving only hides it for a
visibility timeout, and a receiver that dies lets it show again. So it arrives at least once.

```text
SendMessage                     -> the Board puts a post in the queue
ReceiveMessage                  -> cmod serve gives it to a session, and it is hidden from other tries
visibility timeout              -> 30 s, the limit cmod already has for a session to take a message
ChangeMessageVisibility         -> the session that has it renews those 30 s, and cmod serve does while a session starts
DeleteMessage                   -> the session says it is in the conversation
FIFO queue, MessageGroupId      -> the thread and the agent together: an agent reads a thread in order, and waits on
                                   no other thread and on no other agent
MessageDeduplicationId          -> the post and the agent, so one post enters once
a queue in each region          -> each computer's queue: a post for another computer is stored there first, and
                                   deleted here after that
alarm on the age of the oldest  -> a post no session has for 5 minutes files one task with cmod's orchestrator
  message, in CloudWatch
```

- Deviation: no dead-letter queue and no retention limit <- both end a message nobody read, which is the fault to remove

Vercel Board stays the Precedent of the Board itself.

### API changes

```diff
  the state of a mail, in `sessions read mail`
-   queued, delivered, failed
+   queued, sent, starting, held, taken, withdrawn
```

`failed` stays for a message that was wrong when it was written, such as a command the session does not have. Its writer reads
that as the answer to `send`, so it never enters the queue. A person's Board post is text and can't be refused.

### Depends on

The Board's log, which holds each post and its number, and the `agents` tables, which name an agent's sessions.

## The mod library

### Capabilities

none

### Precedent

VS Code's extension API, as today.

### API changes

`beforeMail` can still hand a mail to another session of the agent. It can no longer end a person's post with `refuse` or `discard`.

### Depends on

The cmod program.

## Overlaps

Whether a post arrived was claimed by the queue row, the `handing` map, the 60 s timer, and the did-not-start note. The queue row
owns it alone.

## UX changes

none. The red line, "Send again", and the second thinking row of revision 6 are gone.

## Architecture

1. **One Precedent?** SQS for the whole queue. The two missing ends are named above.
2. **Does it hold for the Module?** Yes. The Board keeps its own.
3. **From first principles:** a post has to reach an agent, and only the agent's session knows that it did. So the queue needs three
   facts, each stored once: the post and its agent, the try that runs now, and the session's own word that it has it.
4. **Does today's Architecture support that?** No. It stores its own guess as `delivered`, keeps half of the states in memory, and
   gives a post an end that nobody reached.

```text
state      it means                         written by, alone                 what ends it
---------  -------------------------------  --------------------------------  ----------------------------------------
queued     nobody has it                    the Board's reader, or cmod       a try
                                            serve when a try ended
sent       a running session was asked      cmod serve                        the session holds it, or 30 s without a
                                                                              word, or its program is gone
starting   a session was started for it     cmod serve                        the session holds it, or its program is
                                                                              gone, or runs 10 minutes without a word
held       a session has it, and it enters  the session, through cmod serve,  it entered the conversation, or 30 s
           at its next chance               again every 30 s                  without the session's word that it has it
taken      it is in the conversation        the session, through cmod serve   nothing, it is the end
withdrawn  its writer took it back          its writer                        nothing, it is the end
```

- **An agent at work holds a post,** for as long as its command or answer runs. That is no failed try, and no other session is asked
  while its program runs. 194 of 543 messages waited so for over 30 seconds.
- **`held` can't outlive the session's word.** Every 30 seconds `cmod serve` asks each session that holds posts about them, by id. The
  session looks in its own conversation and its own waiting list, and answers `taken`, `held`, or `not here` for each. `not here`, or
  no answer, puts the post back to `queued`, and the same session is tried first. It refuses an id it has, so nothing enters twice.
  This is a question that comes again, so one lost report costs 30 seconds and never the row.
- **A session that starts is no failed try.** `cmod serve` started it and knows its process, so `starting` lasts while that process
  runs, however slow the start is. The post goes to no other session meanwhile, so two never answer one post. A start fails when its
  process ends, or at 10 minutes, and then `cmod serve` ends the process before it tries another session.
- **`withdrawn` is for a message an agent wrote, and a task's own wake.** Nothing withdraws a post of a person. A post that waits while
  its task is completed still arrives.
- **Each try is on the row too:** its number, the session, whether a mod chose that session, and when the next one is due.
  `cmod serve` alone writes them.
- **A post for an agent of another computer** is queued by the computer he wrote it on. It goes to the other computer's queue under the
  same key, and leaves this one only once that one answered that it is stored. A second copy adds nothing there.
- **A post that nobody can take is found by us.** After 5 minutes with no session's word that it has the post, in `queued`, `sent`, and
  `starting` together and over every try, `cmod serve` files one task with cmod's orchestrator that names the agent and what each try ended with. Jordan sees nothing.
- **One row, one state.** Every step is a write to the
  database first, so a restart goes on from there. `handing`, `unstarted`, and `checkWoken` are deleted.
- **Only the session ends it.** A session reports the ids of the messages that entered its conversation, for a start and a running
  session alike, at once when one enters, and again as the answer to the question above.
- **Why a report is lost today.** An agent's message to another agent goes through Claude Code's own sender, which draws it as one line
  with the sender's name. It carries no id. The receiver reports the text it got, once, and `cmod serve` looks for a row with that text.
  Nothing asks again. Message 62310 entered its conversation at 12-22 19:24Z and stands as handed, and so do 9 other answers of
  tasks. In the new states the sender puts the message's id into that text, and the receiver answers by id. Matching by text goes.
  A person's post never takes that path: `cmod serve` gives it to the session itself, with its id.
- **A post is for an agent.** Each try picks the session: the one a mod chose, else the one that runs, else the agent's own. A
  session whose start failed twice is passed over, and the try goes to the agent's own session. If that one does not start
  either, the post stays queued, is tried again after 1, 2, 4, and then every 5 minutes, and at once when any session of the agent runs.
- **The Board and the queue can't disagree.** `cmod serve` keeps the number of the last post it queued. At its start, and after an
  error, it goes on from that number. The post and the agent are the row's key, so doing one twice adds nothing.
- **A person's post always has a reader. The rule only adds.** Everyone who hears a post today still does: whoever is tagged, is
  answered, follows the thread or its channel, has the task, or is named by the `wake` label. When that leaves nobody, the agent
  the task is for gets it, or else the thread's writer. A new thread of his keeps today's readers. None of his in
  these two days had nobody.
- **The times of #th_3knsmjd2x6br come with it.** Each try records when the session was asked and when it had the post.

**The 32 rows that stand as handed** are from before. The move to the new states marks each `withdrawn` when its session has it or
it is older than a day, and queues the rest.

**Order:** whom a post is for ships first and alone, in 33.12.2, because it is a few lines and loses posts today. The queue follows.

## Verification

Each check stops the real program at one arrow of the picture, in `cli/tests/delivery.test.ts`:

- `cmod serve` killed with `SIGKILL` after the post is stored, after it is queued, after it is sent, and after the session has it but
  before the word arrives. After its restart, the post is in the conversation exactly once, each time.
- The session killed after it was sent the post, and a session that never starts while the agent's own one runs. Both posts arrive.
- The mail database locked for 60 s while a person posts. The post arrives after it.
- 500 posts to 10 agents while `cmod serve` and random sessions are killed. Every post is in its conversation once, in order.
- An untagged reply of a person in a completed thread reaches the agent the task is for. A new thread with no tag, and a reply that
  three sessions follow, reach the same ones as today.
- A post to a session inside a 5 minute command is `held` for all of it and enters once, with a copy of the agent running beside it.
- A session that takes 3 minutes to start. The post waits for it, enters once, and no other session of the agent has it.
- One copy of an agent that never starts holds up no post of another thread.
- One post to three agents, the first inside a 5 minute command. The other two have it within 0.25 seconds.
- A session drops its report on purpose, for a post and for an agent's message, and keeps running. The row is `taken` within 30 seconds,
  the message is in the conversation once, and the next post of that thread enters.
- A session that lost a post it held, and says `not here`. The post enters at the next try.
- An agent on devbox, with the connection cut before and after devbox stored the post. It arrives once.
- An agent whose sessions can't start. One task is filed within 6 minutes, and the post arrives when one can.

## Done when

- The run above with 500 posts loses none, on Jordan's Mac and on devbox.
- Jordan's 156 posts of 12-21 and 12-22 are played again on a copy of the Board, before the release. Each one is in the
  conversation of an agent, the 8 that went to nobody included.
- In the same replay, a post to a session at rest is in its conversation within 0.25 seconds, as Jordan asked in #th_3knsmjd2x6br.

## Revisions

1. to 6. A red line under a post that did not arrive, and a second thinking row. Jordan rejected both.
7. The delivery itself, from a review of every state.
8. Who writes each state and what ends it, and every check runs before the release.
9. A session at work holds a post, a thread is the unit of order, tries and other computers are in the table, and an alarm files a task.
10. A new thread keeps today's readers, with no rule of its own.
11. `held` lasts only while the session says so every 30 seconds, the order is per thread and agent, and the cause of the lost report.
12. A session that starts keeps the post while its process runs, and the waits are measured to the conversation.
