# A mod answers as one agent from many sessions

## Problem

totalrecall answers for Jarvis with several copies at once, so a long review holds nothing up. On 12-22 three
copies accepted one Plan in 4 minutes, because each opened the same inbox. Jordan decided in
#th_2k3r5e42hgiz-37tepj that totalrecall keeps its copies to itself and does all the routing, on extension
points of cmod, and asked for cmod's half in #th_2k3r5e42hgiz-383epj.

What cmod gives a mod today, read in its code:

```text
a message to the agent           beforeMail redirects it to any session      enough
a message from a copy            beforeSend answers { from }                 enough
a post, reply, or edit           beforePost, only in the copy that writes    each copy decides alone
any other Board call             no listener                                 a copy reads the whole inbox
a Board event in a message       JSON inside the message's text              a mod has to parse text
who else sees the copies         `branches`, `instance`, and a message to    everyone
                                 a copy's own id
```

## cmod, core and cli

### Capabilities

```diff
- A mod author can post to channels ..., and hear or change each Board post its session makes.
+ A mod author can post to channels ..., and hear, change, answer, or refuse each Board call its agent makes.
+ A mod author can answer as one agent from as many sessions as its mod runs.
```

### Precedent

**Cloudflare Workers for Platforms.** One dispatch Worker takes every request and picks the Worker that handles
it. One outbound Worker stands behind them all: a request that one of them makes "passes through the outbound
Worker first". Nobody outside learns which Worker ran.

```text
the platform's address      -> the agent's id
the dispatch Worker         -> beforeMail, in the agent's own session
the user Workers            -> the sessions started with asAgent, the copies
the outbound Worker         -> board.beforeCall, in the agent's own session
```

The agent's own session is the one the person talks to. The mod in it decides for every copy, so there is one
decider for each agent, and no deviation.

### API changes

```diff
+ board.beforeCall({ method }, (call) => …)
+   call     { session, method, args }, such as { method: 'inbox.items', args: [{ unread: true }] }
+   answers  nothing, { args }, { result }, or { refuse }
- board.beforePost(…)           a post is { method: 'post' }, 'reply', or 'edit' in beforeCall
+ Mail
+   event?: BoardEvent          the Board event a message carries, as data
  Session, outside its own agent
-   branches, instance
```

- **`beforeCall` runs in the agent's own session** and hears the calls of that session and of each copy, from a
  mod or from `cmod board` in a shell. `{ result }` answers a call in place of the Board. A call the listener
  makes itself reaches no listener.
- **A listener names its methods.** A call of any other method asks nothing and waits for nothing.
- **`beforePost` goes, so a write has one listener.** Two mods use it, rulebook and totalrecall. This release
  adds `beforeCall`, both move to it, and the next release deletes `beforePost`. No call is heard by both.
- **A copy is reached only through its agent.** A message or a `sessions.get` with a copy's id, from outside
  the agent, reaches the agent. The mod that started the copy keeps the `Session` it got from `sessions.start`.

### Depends on

Nothing. totalrecall and rulebook depend on this.

## Overlaps

Which copy works on a thread is kept in totalrecall alone. The Board gets no holder.

## UX changes

```diff
  Herdr and the web app, in the list of agents
-   Jarvis, with each copy under it
+   Jarvis, working while any of its copies works
```

| What Jordan does with Jarvis | What happens |
| --- | --- |
| opens it, in Herdr or the web app | the session he talks to opens, as today |
| stops it | its turn and the turn of every copy stop |
| ends or archives it | it and every copy end |
| reads its cost | one number, its copies included |

He can't stop one copy alone any more. A copy that runs away stops with Jarvis, and Jarvis's next message starts
fresh work.

## Architecture

| Fact | Store | Writer |
| --- | --- | --- |
| a session is a copy, and of which agent | `agent_sessions` in `mail.sqlite`, as today | `cmod serve`, at `sessions.start({ asAgent })` |
| which methods the agent's mod hears for its copies | the copy's session record in `cmod.sqlite` | `cmod serve`, at that start |

The second fact is new. It is on disk before the copy's process starts, so a restart never opens a gap:

| The agent's own session | A copy, or that session, calls a method the record names |
| --- | --- |
| runs, and its listener is up | the listener decides |
| restarts, or `cmod serve` restarts | the call waits for the listener, for up to 10 s |
| gives no answer in 10 s | the call is refused, a read too: `Jarvis is starting. Run it again.` |
| has ended | the call is refused the same way, and its copies end with it |

- An agent with no copy on record is never held. Its calls go on as they do today.
- cmod already keeps the agent's own session awake while a copy works.
- `answered` in `cli/src/board/route.ts` runs every method of every caller, so the listener is asked there once.
- No call is stored. A kill of `cmod serve` ends the call with an error, and nothing was written.

**Speed.** On this Mac at a load of 150, 15 calls through Jarvis's session took 130 ms in the middle and 2.2 s at
worst. The same command with no session asked took 90 ms and 300 ms. So a held call costs about 40 ms, and only
for the methods totalrecall names: `inboxItems` and the writes in a thread. Every read of a thread or a channel
costs nothing. The check below fails above 50 ms in the middle.

## Verification

1. `cli/tests/board.test.ts`, red first: a listener in the agent's session answers a copy's inbox, changes one
   call's arguments, and refuses a label. Another agent's calls reach no listener. `cmod board inbox` in the
   copy's shell gets the same answer.
2. The same file, each row of the table above: the agent's session is killed and started again, and `cmod serve`
   is killed and started again, while a copy labels a verdict. No label is written before the listener answers.
3. The same file: 200 held calls add at most 50 ms each in the middle, and a method with no listener adds none.
4. `core/tests/runtime/interfaces.test.ts`: a Board event reaches `beforeMail` as `mail.event`. With three copies,
   `sessions.list` has one row with no `branches`, a message to a copy's id reaches the agent, and stop and end
   reach all four sessions.
5. **The case that failed, live.** In a test instance with its own Board and real Claude Code, a small test mod
   keeps thread to copy in a map and runs three copies. One Plan goes to review, with two posts and an unblock in
   the same second. The thread ends with one verdict. The same run on today's cmod is recorded first.

## Done when

- Checks 1 to 5 pass. They need no code of totalrecall.
- cmod's code names no thread's copy, holder, or verdict.
- No list, inbox, post, or message outside the agent shows more than one Jarvis.

## Revisions

1. The first.
2. One listener in the agent's own session decides for every copy, on the Precedent of Workers for Platforms.
   A restart holds calls, `beforePost` goes, the wait is measured, and the failed case is run live.
