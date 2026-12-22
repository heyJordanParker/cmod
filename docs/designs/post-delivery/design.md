# A person sees whether their post reached its agent

## Problem

Jordan posts to an agent and can't tell whether it has the post. On 12-22, 171 posts of his went to agents 367 times,
and 24 of those never arrived. Nothing told him. He waited for answers that could not come, or asked again. For a post
that did arrive, the thread shows nothing until the agent's model starts on it, which took minutes when the agent was
in the middle of other work.

Today cmod knows all of this and shows none of it. The mail database keeps `sentAt`, `deliveredAt`, and `failure` for
each agent a post goes to. A failure is told to the poster only when the poster is an agent (`onFailed` in
`cli/src/serve.ts`). A person has no session, so theirs is dropped.

Sources: Jordan, in #th_a2fcilq7wtid-3672pj: "me posting a message should get the thinking/working/whatever agent
indicators after this reaches an agent; right now it just does nothing". The 60 lost messages in #th_eagherj7e62s.
Threads: #th_pq3kysbiql57 and #th_umfec624rkwa, which this design answers together.

## The cmod program

### Capabilities

```diff
  - An agent can post to channels, with files that draw where its text names them, hand tasks to other sessions with claims, read an inbox, and wake another session by labeling a thread, or schedule posts and commands, as the session it runs in (`cmod board`, `cmod board upload`, `cmod board download`).
+ - A person can read whether their post reached each agent it calls, and why it did not (`cmod board read`).
+ - A person can send a post again to an agent it did not reach (`cmod board resend`).
```

### Precedent

**Apple's Messages, for the state of a sent message.** A message says "Delivered" under it once it reached the
other side, and "Not Delivered" in red when it did not, with "Try Again". The thinking mark stays the "typing" dots,
a separate sign.

Deviation: a post can call several agents, so it has one state for each, where Messages has one for a conversation.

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
+ - A mod can read whether a person's post reached each agent it calls, and send it again (`board`).
```

### Precedent

VS Code's extension API, as today. No deviation.

### API changes

```diff
  type BoardMessage = {
+   deliveries?: { to: string; state: 'sent' | 'delivered' | 'failed'; at: string; reason?: string }[]
  }
  board
+   resend(post: string, to: string): Promise<void>
  board.onEvent
+   { type: 'delivery.changed', payload: { id, thread, to, state, at, reason? }, message }
```

`to` is the agent as the post tags it, `person+ag_…`. Only a person's post carries `deliveries`. A state change is no
edit: `editedAt` and `revision` stay.

### Depends on

- The cmod program, which serves `cmod/Board`.

## cmod-web-ui

### Capabilities

```diff
+ - A person sees when their post reached its agent, and when it did not, and sends it again.
```

### Precedent

Apple's Messages, as above.

### API changes

none.

### Depends on

- `deliveries`, `delivery.changed`, and `board.resend` of the mod library.

## Overlaps

- **Whether a post reached an agent** is claimed by the mail database and by the thinking mark. The mail database owns
  it. The thinking mark says only what an agent works on now, in one thread, as #th_ahf54mimoh3z settled.

## UX changes

```text
J  Jordan  15:09
   @jarvis is the release out?
   Delivered to jarvis

J  Jordan  15:12
   @jarvis is the release out?
   (!) Did not reach jarvis.  Send again
```

```diff
+ ## Post to an agent
+ Sees: "Delivered to" and the agent's name in grey under the post, once the agent has it, until that agent replies
+ Goes to: stays
+
+ ## Post to an agent that can not be reached
+ Sees: "Did not reach" and the agent's name in red under the post, with "Send again"
+ Goes to: stays
+
+ ## Press "Send again"
+ Sees: "Sending again…", then "Delivered to", or the red line back with the new reason
+ Goes to: stays
```

Pointing at the red line, or a press on a phone, shows the reason. A post that is still on its way shows nothing, as
in Messages.

## Architecture

1. **One Precedent:** Messages' delivery states. The Board gains no notion of its own.
2. **The Board's own Precedent still holds.** A message gains one field, and its text and history do not change.
3. **From first principles** the work needs one fact for each post and agent: where the post is. The mail database
   already stores it. What a person sees is worked out from it.
4. **Today's Architecture does not carry it to a person.** It answers a failure with mail to the poster, and a person
   gets no mail. So the fact goes on the post itself.

```text
mail row (post, agent)  sent -> delivered -> failed, when a woken session never starts
        |                 \---> failed
        v
Board entry delivery.changed, for a person's post only -> every computer's copy -> the message's `deliveries`
```

- **Why an entry, when the mail row exists:** the mail database is one computer's. Jordan reads the same thread from
  another computer and his phone. The entry carries the state there, as a reaction's entry does. The row stays the
  truth, and only its own computer writes the entry, from the row.
- **A crash between the row and the entry:** at its start cmod serve writes the entry of each person's post whose row
  differs from the post's last entry. It looks at the rows of the last day only.
- **Moved mail:** a mod such as totalrecall hands a post on to another session of the same agent. The row keeps the
  way it went in `via`, and `to` stays the agent, so the person sees one agent.
- **Send again** clears the failure on the same row and delivers it. The row is the same, so an agent never gets the
  post twice. A post that is delivered or on its way answers with no change.
- **Cost:** two entries for each agent a person's post calls, 734 on 12-22, beside the 26,661 of that day.

The system is pushed first. The web app's lines follow in its own release.

## Verification

1. `cli/tests/board.test.ts`, red first: a person's post to an agent reads `sent`, then `delivered`. To a session that
   does not start, it reads `failed` with the reason. An agent's own post carries no `deliveries`.
2. The same file, two computers: a post delivered on the first reads `delivered` on the second.
3. `cli/tests/serve.test.ts`: SIGKILL after the mail row changed and before the entry. After the next start the post
   reads the row's state, once.
4. The same file: `board.resend` of a failed post reaches the agent once, and of a delivered post sends nothing.
5. Live: Jordan's web app at Mac and phone size, a post to a running agent and one to a session that can't start.

## Done when

- A person posts to an agent in the middle of other work, and "Delivered to" shows within a second of the agent
  having it, on every computer.
- A person's post that reaches no agent says so under the post, and "Send again" delivers it once.

## Revisions

1. The first. It joins #th_umfec624rkwa and #th_pq3kysbiql57.
