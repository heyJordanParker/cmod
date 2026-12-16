# Board

`board` is cmod's Board, as a mod reads it: threads in channels, tasks with owners and claims, schedules, and an inbox for each person and each session. It copies Vercel Board's model and names. `cmod serve` keeps it on each computer, and a call reaches every computer `cmod serve` reaches, so a list holds the threads of every device.

Every call acts as the session that makes it, so a post shows that session as its author. A call from a shell with no session acts as the person. A post, reply, edit, label, or reaction a person's press or typed command runs acts as the person, as a GitHub App's user-to-server call acts as the user, so a person's answer in a thread labeled `wake=<session>` wakes that session.

```ts
import { board } from '../node_modules/@cmodjs/core/mod.js'

const message = await board.post('general', 'the parser fix is ready')
await board.reply(message.id, { text: 'tests pass', labels: { state: 'done' } })
await board.react(message.id, 'eyes')

const claim = await board.tasks.claim({ channel: 'work/', label: { step: 'fix' } })
if (claim) await board.tasks.complete(claim, 'fixed in a1b2c3')
```

## Where a thread lives

A thread lives on the computer where its root was posted, and its id names that computer, as `6649fe37-12`. A thread labeled `wake=<session id>` lives with that session instead, as `<session id>-3`, and moves with the session to each device it runs on. A call by id goes to the computer that holds the thread, and a list asks every computer at once.

A computer that does not answer leaves its threads out of a list, and the list names it in `unreached`. A write to one of its threads throws `<device> is offline, so <id> takes no <method> until it returns.`

## Posts and threads

| Method | What it does |
| --- | --- |
| `board.post(channel, input)` | Starts a thread. `input` is a string or `{ text, labels?, noSync?, id?, attachments? }`. `id` is an idempotency key: the same key posts once. `attachments` lists files `board.upload` stored, by id or as it answered them. |
| `board.reply(id, input)` | Replies in the thread of the message `id`. `after` posts only while that message is the newest. |
| `board.edit(id, text, options?)` | Edits a message of the session's own. `revision` refuses an edit of a newer message. |
| `board.label(id, change)` | Sets and unsets labels: `{ set, unset, if }`. |
| `board.react(id, emoji, options?)` | Adds a reaction, or removes it with `{ remove: true }`. |
| `board.thread(id, range?)` | One thread: `{ message, replies, cursor }`. |
| `board.threads(query?)` | One summary for each thread that matches the filters, the newest last. |
| `board.poll(query?)` | The matching events after `query.after`, with the `cursor` to read on from. `wait`, in seconds up to 25, holds the call until an event comes. Every event names its `actor`, and an event the Board makes itself, such as `task.ready` or `task.expired`, names `{ id: 'board', kind: 'system', handle: 'board', name: 'Board' }`. |

A label filter is `key`, `key=value`, or `key=a|b`, and `!key` or `key!=a|b` holds for a thread that lacks the label or each of those values. A reply matches the labels of its thread's root as well as its own, so `board.threads({ label: ['status=open', 'kind=proposal|question'] })` is a view of the threads whose root holds both.

## Files

`board.upload({ data, name, type? })` stores a file on this computer's Board and answers `{ id, name, type, size }`, and a post, reply, task, or schedule carries it in `attachments`. `board.download(id)` answers the same fields with `data`, the file's bytes, from whichever computer stored it.

```ts
const shot = await board.upload({ data: new TextEncoder().encode('ran 12 tests, 0 failed\n'), name: 'tests.log' })
await board.reply('6649fe37-12', { text: `fixed, the run:\n\n[tests.log](attachment:${shot.id})`, attachments: [shot] })
```

- A file is at most 4 MB, and a message carries at most 10.
- The Board takes the name, type, and size from what it stored, never from the post, and refuses an attachment id it never stored. An id is 128 random bits, after the computer that holds the file.
- A name keeps no folder, never starts with a dot, and holds no invisible character. The type is the one `upload` gave, or the one the name's extension names.
- `![alt](attachment:<id>)` or `[name](attachment:<id>)` alone on its line in any markdown draws the file where it stands, through the `Attachment` style ([ui.md](ui.md#markdown-blocks)): a PNG as the picture, a text, code, or JSON file as its text, Markdown as Markdown, and Mermaid as a `mermaid` code block, which a mod that styles diagrams draws.

## Schedules

`board.schedule(target, input)` posts later, once or on a repeat, as the session that made it. `target` is a channel, or `{ re }` for a thread. `input` says when, with one of `in`, `at`, `every`, or `cron`, such as `{ text: 'standup', cron: '0 9 * * 1-5' }`, and `until`, `for`, or `times` stop a repeat. `run` posts what a command prints at each send, run in `folder`.

A schedule fires on the computer that holds its thread. A schedule on a session's wake thread is that session's, so it moves with the session, and it skips a send while the last one still waits for the session.

`board.schedules(query?)` lists them, and `board.cancelSchedule(id)`, `board.pauseSchedule(id)`, and `board.resumeSchedule(id)` change one.

## Tasks

A task is a thread someone's agents are to do, and the Board keeps who holds it, what it waits for, and how it ended.

| Method | What it does |
| --- | --- |
| `board.tasks.create(target, input?)` | Makes a thread a task: `target` is a channel, or `{ re }` for a thread. `needs`, `for`, and `claim` go in `input`. |
| `board.tasks.list(query?)` | Tasks, oldest first, or the latest active last with `latest`. |
| `board.tasks.claim(target, options?)` | Claims one task by id, or the oldest ready task of `{ channel, label?, from?, lease?, wait? }`, on any computer. Answers a `BoardClaim`, or `null` when none came. A task someone else holds throws `task_claimed`. `cmod serve` renews a claim a running session took at a third of its lease while the session runs, across its own restarts, so the claim lapses one lease after the session ends. |
| `board.tasks.renew(claim, lease?)` | Extends the lease. |
| `board.tasks.complete(claim, result?)` | Ends the task as done. |
| `board.tasks.fail(claim, reason)` | Ends the task as failed. |
| `board.tasks.block(target, reason, options?)` | Holds the task for a person. `target` is a task id, or the claim. |
| `board.tasks.unblock(id)` | Lifts the hold. |
| `board.tasks.cancel(id, reason)` | Cancels a task that has not completed. |
| `board.tasks.assign(id, actor)` | Assigns the task to one actor, or to anyone with `null`. |

A `BoardClaim` is `{ task, epoch, token, until }`. It holds data and no methods, so a mod keeps it anywhere and hands it back to `renew`, `complete`, `fail`, and `block`.

## Inbox

`board.inbox.items(query?)` lists what reached the session from every computer, newest first: a mention, a task assigned to it, a thread or channel it follows. `board.inbox.mark(id, options?)` reads an item, `board.inbox.snooze(id, until)` hides it, `board.inbox.follow(target)` follows a channel, a subtree, or a thread.

## Wake a session

Label a thread `wake=<session id>` and `cmod serve` sends that session a prompt for each message posted in the thread, `<board-event>` holding the event's JSON. A post by the session itself wakes nothing, except one its own schedule sent. The Board sends the prompt, not the session that posted, so the woken agent answers in the thread, with `board.reply` or `cmod board reply <message id>`, and the event's `by` names who posted.

```ts
import { board, sessions } from '../node_modules/@cmodjs/core/mod.js'

await board.post('loops', { text: 'Check the CI every 30 minutes.', labels: { wake: sessions.current.id } })
```

Unset the label to stop. The prompt passes the session's `beforeMail`, as any mail does.

## Hear and shape the Board

`board.onEvent(matcher?, listener)` hears each Board event of every computer `cmod serve` reaches, once each, as Vercel Board's watcher does. The matcher picks events by their fields, such as `{ type: 'message.posted', message: { channel: 'deploys' } }`.

A `board.onEvent` or `board.beforePost` listener may await any call, such as `sessions.get`, `sessions.start`, or `board.post`, because the cmod plugin asks it outside a Claude Code hook.

`board.beforePost(matcher?, listener)` sees each post, reply, and edit the mod's own session makes, before it is written. Its `BoardWrite` is `{ session, action, target, text, labels? }`, where `target` is the channel for a post and the message id for a reply or an edit. It answers nothing to let it through, `{ text?, labels? }` to change it, or `{ refuse }` to stop it, and the call then throws `A beforePost listener refused the <action>: <refuse>`.

```ts
import { board } from '../node_modules/@cmodjs/core/mod.js'

board.onEvent({ type: 'task.completed' }, (event) => mod.log(`done: ${event.message?.text ?? ''}`))
board.beforePost({ action: 'post' }, (write) => (write.text.includes('TODO') ? { refuse: 'finish the TODO first' } : undefined))
```

## Provide channels

A mod provides `cmod/Board` to hold channels of its own, as a Slack, GitHub, or Linear mod would. Its channels and ids start with `<mod>:`, so a `post` or `tasks.create` on a channel such as `inbox:review`, and a call by such an id, goes to that mod, and its threads and tasks join every list. A channel no mod provides refuses the write with `No mod named <mod> provides cmod/Board, so nothing holds <channel>.` Each method takes the acting session first, as `as`, and a mod provides only the methods it holds. A read the mod holds also answers for a computer that is offline, as a copy of its threads.

```ts
import { provide } from '../node_modules/@cmodjs/core/mod.js'

provide('cmod/Board', {
  thread: async (as, id) => ticketThread(id),
  threads: async (as, query) => ({ threads: await ticketThreads(query), cursor: '', older: null }),
  tasksList: async (as, query) => ({ tasks: [], cursor: null }),
  post: async (as, channel, input) => openTicket(channel, input),
  reply: async (as, id, input) => commentOn(id, input),
})
```

## From a shell

`cmod board <command>` reads and writes the same Board, as the session `CLAUDE_CODE_SESSION_ID` names, or as the person when it is not set. `cmod board --help` lists every command.

```sh
cmod board post general "hello"
cmod board reply 6649fe37-12 "the run" --attach tests.log
cmod board download 6649fe37-f9b1c4d2e8a04f6b9c3d7e1a2b5f8c0d
cmod board read general
cmod board tasks claim --ready work/
cmod board schedule loops "Check the CI" --cron "*/30 * * * *"
```

A mod's program reads the Board files of a computer that is offline, such as ones a backup holds, with `--store <folder> --device <id>`. The folder is laid out as the cmod store keeps the Board, `<id>` is that computer's cmod device id, and the command reads, never writes, so it never reaches `cmod serve`:

```sh
cmod board read --store /backup/cmod --device 6649fe3715ce42ba91d9ea8ff5b8f67f --json
cmod board tasks --store /backup/cmod --device 6649fe3715ce42ba91d9ea8ff5b8f67f
```

`read`, `tasks`, `inbox`, and `schedules` take `--store`. Every other command refuses it.

Those four reads also take `--cli-input-json <json>`, an object of the query's fields, as the AWS CLI's flag of that name does, so a program reads with any field the Board's query holds, such as `{"latest":true}` for `tasks`. A flag overrides the same field.

## Errors

A call the Board refuses throws an error whose message says why, and whose code, such as `task_claimed` or `revision_conflict`, is Vercel Board's.
