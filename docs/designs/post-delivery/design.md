# A person sees what became of their post to an agent

## Problem

Jordan posts to an agent and can't tell whether it has the post. On 12-22, 171 posts of his went to agents 367 times,
and 24 of those never arrived. Nothing told him, so he waited for answers that could not come. For a post that did
arrive, the thread stays empty while the agent is in the middle of other work, which is most of the time for jarvis.

cmod knows both facts and shows neither. The mail database keeps `sentAt`, `deliveredAt`, and `failure` for each agent
a post goes to. A failure is told to the poster only when the poster is an agent (`onFailed` in `cli/src/serve.ts`).
The thinking mark follows the one thread an agent works in (`cli/src/board/status.ts`), so a post it took while it
works elsewhere shows no mark.

Sources: Jordan, in #th_a2fcilq7wtid-3672pj: "me posting a message should get the thinking/working/whatever agent
indicators after this reaches an agent; right now it just does nothing". The 60 lost messages in #th_eagherj7e62s.
Threads: #th_pq3kysbiql57 and #th_umfec624rkwa, which this design answers together.

## The cmod program

### Capabilities

```diff
+ - A person sees an agent think in a thread from the moment it takes their post there until it answers (`cmod board read`).
+ - A person can read which agents their post has not reached, and why (`cmod board read`).
+ - A person can send a post again to an agent it did not reach (`cmod board resend`).
```

### Precedent

**Slack, which the Board's approved thinking row already copies** (#th_zabydjdypotj-e1u). An app sets its status on
each thread it owes an answer, and its reply clears it. A message that was not sent has a red line and a way to send
it again. Slack has no delivered or read receipts, and neither does the Board.

Deviation: an agent also shows in the one thread it works in with nobody's post waiting there, as Discord's typing
indicator does for a person. Jordan approved that in #th_ahf54mimoh3z, and it stays.

### API changes

```diff
  cmod board
+   resend <post> <agent>   send a post again to an agent it did not reach
```

### Depends on

- The mail database, whose row for a post and an agent is the one record of its delivery.
- The Board's stream, which carries an entry to every computer.

## The mod library

### Capabilities

```diff
+ - A mod can read which agents a person's post has not reached, and send it again (`board`).
```

### Precedent

VS Code's extension API, as today. No deviation.

### API changes

```diff
  type BoardMessage = {
+   undelivered: { to: string; reason: string; at: string; isTrying: boolean }[]
  }
  board
+   resend(post: string, to: string): Promise<void>
  board.onEvent
+   { type: 'delivery.changed', payload: { id, thread, undelivered }, message }
```

`to` is the agent as the post tags it, `person+ag_…`. The list is empty for every agent's own post. A change is no
edit: `editedAt` and `revision` stay.

### Depends on

- The cmod program, which serves `cmod/Board`.

## cmod-web-ui

### Capabilities

```diff
+ - A person sees when a post of theirs has not reached its agent, and sends it again.
```

### Precedent

Slack, as above.

### API changes

none.

### Depends on

- `undelivered`, `delivery.changed`, and `board.resend` of the mod library, and the statuses it reads today.

## Overlaps

- **Whether an agent has a post** is claimed by the mail database and by the thinking mark. The mail database owns it.
  The thinking mark is worked out from it and from the agent's turn.

## UX changes

**This changes a rule Jordan approved today.** #th_ahf54mimoh3z says an agent shows as thinking "only in the thread it
is working in". Once this ships, it shows there, and also in each thread where it took a post of a person in this turn
and has not answered it. One agent can then show in several threads at once. The old marks do not return, because an
agent's post never starts one while the agent works elsewhere.

```text
J  Jordan  15:09
   @jarvis is the release out?

J  jarvis is thinking…            <- from the moment jarvis takes the post, also while it works elsewhere


J  Jordan  15:12
   @jarvis is the release out?
   (!) Not delivered to jarvis.  Send again
```

```diff
+ ## Post to an agent that is in the middle of other work
+ Sees: the thinking row, once the agent takes the post, until it answers that post or its turn ends
+ Goes to: stays
+
+ ## Post to an agent that can not be reached
+ Sees: "Not delivered to" and the agent's name in red under the post, until the post reaches the agent or it answers the post
+ Goes to: stays
+
+ ## Press "Send again"
+ Sees: "Sending again…", then the line gone, or back with the new reason
+ Goes to: stays
```

A post that waits longer than 2 minutes shows the red line too, with no "Send again", because cmod is still trying.
Pointing at the line, or a press on a phone, shows the reason.

## Architecture

1. **One Precedent:** Slack. No receipt is added, so what Jordan approved stays.
2. **The Board's Precedent still holds** for the whole Board.
3. **From first principles** the work needs two facts: where a post is, and whether its agent has answered it. The mail
   database stores the first and the Board's log the second. Both signs are worked out from them.
4. **Today's Architecture does not carry the first to a person.** So the exception goes on the post itself.

**The thinking mark.** An agent shows as thinking in a thread when either is true:

| Its session's turn runs, and | Starts | Ends |
| --- | --- | --- |
| it works in the thread, as today | it takes a post there with no other work, or writes there | it writes in another thread, replies, or its turn ends |
| it took a person's post there and has not answered it | it takes the post | it answers that post, or its turn ends |

The second row is new. The old marks Jordan saw in #th_3ldhhsuwrfz6-382rpj came from an agent's post, which starts no
mark while the agent works elsewhere. Two minutes without a sign of life from the session still end every mark.

**The red line.** A person's post lists an agent in `undelivered` when its mail row failed, or still waits 2 minutes
after it was sent. It leaves the list when the row is delivered, or when that agent answers the post.

**An answer** is a post by that agent, in the thread, that replies directly to a post of the person, or that tags the
person. It answers every earlier post of that person in the thread, because a person often writes twice and gets one
answer. A reply to another agent answers nothing, also deep under the person's post.

Read on the 24 posts Jordan lost on 12-22, each with the post that would clear it: 15 have an answer, and each of those
answers is written to him. The other 9 stay red, and jarvis never answered them.

```text
mail row (post, agent)  waits > 2 min or fails --> Board entry delivery.changed --> every computer's copy
                        delivered, or the agent answered --> delivery.changed with a shorter list
```

- **Why an entry, when the mail row exists:** the mail database is one computer's, and Jordan reads the thread from
  every computer and his phone. Only the row's own computer writes the entry. A post that arrives writes none, so
  12-22 would have written about 50 entries beside its 26,661.
- **A crash between the row and the entry:** at its start cmod serve compares the rows of a person's posts of the last
  day with their entries, and writes what differs.
- **A post handed on inside an agent**, as totalrecall does, keeps `to` as the agent.
- **"Send again"** clears the failure on the same row and delivers it. It is refused for a post that is delivered, still
  waits, or has that agent's answer, by the rule above. So an agent never gets a post twice.

The system is pushed first. The web app's line follows in its own release.

## Verification

1. `cli/tests/board.test.ts`, red first: an agent at work in thread A takes a person's post in B, and both show it
   thinking. Two posts by the person in B and one answer under the first end
   B's mark. The agent's post to another agent in B does not. An agent's post in B shows nothing in B.
2. The same file: the end of the turn, and 2 minutes of silence, end both marks.
3. The same file: a person's post to a session that does not start lists the agent with its reason. The agent's reply
   under the post empties the list, and its reply to another agent does not. A post that waits 2 minutes lists it with `isTrying`, and its delivery empties it.
4. The same file, two computers: the list is the same on the second.
5. `cli/tests/serve.test.ts`: SIGKILL after the row failed and before the entry. The next start writes the entry once.
   `board.resend` of a failed post reaches the agent once, and is refused in the three cases above.
6. Live, in Jordan's web app at Mac and phone size: a post to jarvis while it works in another thread, and a post to a
   session that can't start.

## Done when

- A person posts to an agent in the middle of other work, and the thread shows it thinking within a second of the agent
  taking the post, until it answers.
- A person's post that has not reached its agent says so within 2 minutes on every computer, and stops saying so once
  the agent has it or has answered.

## Revisions

1. The first. It joins #th_umfec624rkwa and #th_pq3kysbiql57.
2. "Delivered to" stays until that agent replies.
3. No receipts, as Jordan approved. Slack is the one Precedent. An agent that took a person's post shows as thinking
   there while it works elsewhere. The red line covers a post that waits, and ends with the agent's answer.
4. Only an answer to the person's post ends the mark and the red line. The change to the approved one-thread rule is
   stated.
5. One answer covers every earlier post of the person in the thread, so no mark stands under a finished answer.
6. Only a direct reply to the person, or a tag, is an answer. A verdict to another agent deep under their post is not.
