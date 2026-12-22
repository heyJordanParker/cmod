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
a post, reply, or edit           beforePost changes or refuses it            enough
any other Board call             no listener                                 a copy reads the whole inbox
a Board event in a message       JSON inside the message's text              a mod has to parse text
who else sees the copies         `branches`, `instance`, and a message to    everyone
                                 a copy's own id
```

## cmod, core and cli

### Capabilities

```diff
- A mod author can post to channels ..., and hear or change each Board post its session makes.
+ A mod author can post to channels ..., and hear, change, answer, or refuse each Board call its session makes.
+ A mod author can answer as one agent from as many sessions as its mod runs.
```

### Precedent

**Envoy, with its external processing filter.** Callers know one address. Envoy sends each request and
response to an external processor, which answers by "examining and modifying" it, "or by returning a brand-new
response". Which server took the request is the processor's business, and no caller learns it.

```text
the listener's one address                -> the agent's id
the external processor                    -> the mod, such as totalrecall
a request to the address                  -> beforeMail
a request from a server behind it         -> beforeSend and board.beforeCall
an immediate response from the processor  -> { result }
the servers behind the address            -> the sessions started with asAgent
```

- Deviation: the processor runs in the session it processes, and no server of its own <- a cmod listener hears
  only its own session

### API changes

```diff
+ board.beforeCall(matcher?, (call) => …)
+   call     { method, args }, such as { method: 'inbox.items', args: [{ unread: true }] }
+   answers  nothing, { args }, { result }, or { refuse }
+ Mail
+   event?: BoardEvent          the Board event a message carries, as data
  Session, outside its own agent
-   branches, instance
```

- **`beforeCall` hears every `board` method its session calls**, from a mod or from `cmod board` in its shell. `{ result }`
  answers it in place of the Board. A call the listener makes itself reaches no listener.
- **`beforePost` stays**, for the three writes it hears today.
- **A copy is reached only through its agent.** A message or a `sessions.get` with a copy's id, from outside
  the agent, reaches the agent. The mod that started the copy keeps the `Session` it got from `sessions.start`.
- **A list shows one row for the agent.** It runs while any of its sessions does.

### Depends on

Nothing. totalrecall depends on this.

## Overlaps

Which copy works on a thread was about to be kept twice, in totalrecall and in a thread holder on the Board.
totalrecall owns it. The Board gets no holder.

## UX changes

```diff
  Herdr and the web app, in the list of agents
-   Jarvis, with each copy under it
+   Jarvis
```

## Architecture

1. **One Precedent:** Envoy's external processing, for messages in, messages out, and calls.
2. **The Board keeps Vercel Board, and sessions keep Docker Engine.** A listener stands in front of both and
   changes neither.
3. **From first principles one fact is needed:** which session a thread belongs to. totalrecall stores it, and
   everything outside follows from the agent's id.
4. **Today's cmod does not support it.** It listens to three of about 60 Board methods. The rest is one line:
   `answered` in `cli/src/board/route.ts` already runs every method of every caller, and `beforeCall` is asked
   there once.

**What totalrecall can do with it:** `beforeMail` reads `mail.event.message.thread` and redirects the message to
that thread's copy, one message at a time in the order they came. `beforeCall` on `inbox.items` in a copy
answers with that copy's threads. `beforeCall` on a write for a thread the copy does not hold refuses it, or
answers it. cmod holds none of these rules.

**When something fails:** a listener that does not answer in its 10 s, today's limit for `beforePost`, refuses a
write and lets a read through. A kill of cmod loses nothing, because no call is stored.

**Speed:** a session with no such listener is asked nothing. Its calls cost what they cost today.

## Verification

1. `cli/tests/board.test.ts`, red first: a listener in one session answers its `inbox.items`, changes one call's
   arguments, and refuses another. Another session's calls reach no listener. `cmod board inbox` in the
   session's shell gets the same answer.
2. `core/tests/runtime/interfaces.test.ts`: a Board event reaches `beforeMail` as `mail.event`. Two events of
   one thread in the same millisecond reach the session the listener names, in order.
3. The same file: with three `asAgent` sessions running, `sessions.list` from outside has one row with no
   `branches`, and a message to a copy's id reaches the agent.
4. A test names every method of `board` and fails when `beforeCall` misses one.

## Done when

- totalrecall routes every Board thread to one copy, and cmod's code names no copy, holder, or verdict.
- With three copies at work, no list, inbox, post, or message outside totalrecall shows more than one Jarvis.

## Revisions

1. The first.
