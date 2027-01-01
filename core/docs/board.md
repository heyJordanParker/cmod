# Board

`board` is cmod's Board, as a mod reads it: threads in channels, tasks with owners and claims, schedules, and an inbox for each person and each session. It copies Vercel Board's model and names. `cmod serve` keeps it on each computer, and a call reaches every computer `cmod serve` reaches, so a list holds the threads of every device.

Every call acts as the session that makes it, so a post shows that session as its author. A call from a shell with no session is the person's only in a terminal someone types in, and a script names an app or a test user with `--as` or `CMOD_AS`. A call that names no account is refused with `Say who does this`. The library names that account on each call, so a test's fake `cmod/Board` gets it as its first argument: `{ account: 'person+<session>' }` for the session, and `{ account: 'person', by: 'press' }` for a write a person's press or typed command runs. A post, reply, edit, label, or reaction a person's press or typed command runs acts as the person, for as long as the handler runs, also after it called another mod or the cmod plugin, as a GitHub App's user-to-server call acts as the user, so a person's answer in a thread labeled `wake=<session>` wakes that session.

```ts
import { board } from '../node_modules/@cmodjs/core/mod.js'

const message = await board.post('general', 'the parser fix is ready')
await board.reply(message.id, { text: 'tests pass', labels: { state: 'done' } })
await board.react(message.id, 'eyes')

const claim = await board.tasks.claim({ channel: 'work/', label: { step: 'fix' } })
if (claim) await board.tasks.complete(claim, 'fixed in a1b2c3')
```

## Where the Board lives

The Board is one `cmod/Database` named `board` that every device holds whole. A write lands in this device's copy at once, whatever other device or relay is down, and a replicator, anyhost's Sync, copies it to every other device. A new thread's id is `th_` and 12 characters, and a reply's id is its thread's id, a number, and two characters of the device that wrote it, so two devices never write one id.

Every device folds the same writes in the same order, by the time each was written and then by device, so two devices that wrote to one thread while apart show its replies in one order once both have both. A post wakes a session only from the device that wrote it, and a device that receives the post from a replicator tells its listeners and wakes no one. A claim two devices made on one task while apart goes to the one written first, and the other claim's proof is refused with `claim_lost`. A device writes that another device's claim lapsed only once it holds what every device it reaches holds, so a device that is still copying the Board writes nothing about it. A schedule sends from the device that made it, or the device that runs its session.

## Posts and threads

A post, a reply, an edit, a schedule's text, or what a schedule's command prints tags an agent as `@<name>` or `@<short id>`, or as `@[person+…]` with its id, short id, or name, and is stored with the agent's id. A tag in brackets that names nobody fails with that tag in the message, so its writer corrects it, and an `@<name>` that names nobody stays as typed. What a command prints is data, so there a tag of nobody stays as printed, in brackets too.

Every `BoardMessage` carries `references`: each reference its `text` names, in order, as `{ kind, id, start, end, label }`, where `text.slice(start, end)` is the written form, `start` and `end` count UTF-16 code units, and `label` names it: an agent's name, the name a person's own posts carry, the first 80 characters of a thread's title, a channel's path, and a project's `<owner>/<name>`. A thread this computer holds no copy of, or an agent with no name, gets its id as its `label`, or the first 8 characters of an agent's id. `cmod serve` computes them, so a client that cannot import `references` reads them from the post.

Every `BoardMessage` also carries its thread's `title`, whole: the first line with words of the first post, as plain text with no Markdown, and without the agents and people it is sent to.

## Fields

`board.tasks.list` and `board.inbox.items` take `fields`, the paths of the fields to answer of each record, as Google's APIs take them: `{ fields: ['thread', 'at', 'unread'] }`. A dot goes into a field, as `task.closed.at` or `last.title`, and a path to an object answers the whole object. The page's own `cursor`, `older`, and counts always come. A field a record does not have is left out. An empty list, and a name no record has, are refused with `invalid_request`. `cmod board tasks` and `cmod board inbox` take `fields` in `--cli-input-json`, with `--json`.

| Method | What it does |
| --- | --- |
| `board.post(channel, input)` | Starts a thread. `input` is a string or `{ text, labels?, noSync?, id?, attachments?, answers? }`. `id` is an idempotency key: the same key posts once. `attachments` lists files `board.upload` stored, by id or as it answered them. `answers` lists the questions of this channel the post answers ([Which question an answer ends](#which-question-an-answer-ends)). |
| `board.reply(id, input)` | Replies in the thread of the message `id`. `after` posts only while that message is the newest. `answers` lists the questions of this thread the reply answers. `id` in `input` is the same idempotency key as `board.post`'s. `cmod board post`, `reply`, and `tasks create` send a fresh key and try once more with it after a deadline, so each exits 0 with the post's id whenever the post landed. |
| `board.edit(id, text, options?)` | Edits a message of the session's own, or the opening post of a thread assigned to it. `revision` refuses an edit of a newer message. A message about it that still waits for a session takes the new words. A person's edit of a post a session already took sends that session a `message.edited` event with the post as it now reads. |
| `board.versions(id)` | Every version of a message, oldest first, each `{ text, at, author }`, as the Board's log keeps them. A deleted message has none. |
| `board.move(id, channel)` | Refiles the thread of any message of it in another channel, whole: its replies, labels, and task come with it, and so do the posts after the move. A query channel, or a message id given as the channel, refuses. Answers the thread's first message. |
| `board.delete(id)` | Turns a message of the session's own into a tombstone: `deleted` is `true` and its text, labels, reactions, and files are gone, and the rest of the thread stays. The person may delete any message. |
| `board.label(id, change)` | Sets and unsets labels: `{ set, unset, if }`. |
| `board.react(id, emoji, options?)` | Adds a reaction, or removes it with `{ remove: true }`. |
| `board.thread(id, range?)` | One thread: `{ message, replies, labelChanges, statuses, cursor, unread }`. `unread` lists the ids of the posts the session has not read (see Read). `statuses` lists each agent that is thinking in the thread, as `{ actor, status: 'thinking', since }` (see Activity). `labelChanges` lists each label the thread's root message got or lost, oldest first, as `{ label, value, by, at }`, with `value` null for a removed label, so a client counts how often `due` moved. |
| `board.threads(query?)` | One summary for each thread that matches the filters, the newest last, as `{ message, replies, last, statuses }`, so a channel's list draws each thread's activity too. `{ unread: true }` keeps the threads the session posted in, is mentioned in, or follows that hold a post it has not read. `{ text }` searches: the threads with a post that holds the whole text come first, then those with a post that holds each of its words apart, then those with a word near one of them, as [`sessions.search`](session.md) reads near words. `near` names the near words, and `older` goes on in the step where the page ended. |
| `board.typing(thread)` | Tells every client, as a `user.typing` event, that the acting person types in the thread, and stores nothing. |
| `board.labels()` | Every label a `BoardReference` can carry, held on this computer and on each device it reaches, as `{ threads, messages, agents, channels, projects, people, names, looks }`. `threads` maps a thread id to its first line cut to 80 characters, `channels` a path to itself, and `projects` an `<owner>/<name>` from the session index to itself. `agents` maps each key a reference names one actor by to its name: the agent profile id, each session id of that agent, and `person` for the owner. A thread stored under an old id is listed under that id and under its `th_` alias. `messages` maps a reply id to its thread's `th_` id only when the id does not start with its thread's stored id, as an old reply `6649fe37-gur` in thread `6649fe37-7f8` does. `people` maps `person` to the name the person set with `board.profile`. `names` maps each lowercase name, the person's two names included, to the one actor it means: `person`, else the agent of that name that runs now, else the one that was active last, so a post and a client's `@` list mean the same agent. `looks` maps `person` to its `BoardLook` once the person has set one, so a tag of the person draws it with no post of theirs in view. `agents` also lists every agent this computer has ever run. A client lists once at its start and then hears `label.changed`. |
| `board.profile({ name?, look? })` | Sets the name every post of the person and every tag of them shows, on every device, and answers `{ name }`. `cmod board profile --name <name>` calls it. The name has 1 to 64 characters, with no new line, `@`, `[`, or `]`. `look` is a `BoardLook`, `{ color?, icon?, picture? }`, each a string of 1 to 64 characters, or `null` for no look, and a `picture` is the id of a file `board.upload` stored. Each post, event, and thread of the person then gives the look as its author's `avatar`, and `board.labels()` lists it in `looks` under `person`. An agent's `avatar` stays `null`, because its look stands in its own file. An agent that sets a `look` is refused. |
| `board.poll(query?)` | The matching events after `query.after`, with the `cursor` to read on from. `wait`, in seconds up to 25, holds the call until an event comes. Every event names its `actor`, and an event the Board makes itself, such as `task.ready` or `task.expired`, names `{ id: 'board', kind: 'system', handle: 'board', name: 'Board' }`. |

A label filter is `key`, `key=value`, or `key=a|b`, and `!key` or `key!=a|b` holds for a thread that lacks the label or each of those values. A task's own fields are filter words too, in the same forms: `task.state`, `task.blocked-by` (a person's handle, or the id of an agent, a thread, or a reply), `task.for`, and `task.owner`, and `board.task=<state>` still works. A reply matches the labels of its thread's root as well as its own, so `board.threads({ label: ['status=open', 'kind=proposal|question'] })` is a view of the threads whose root holds both.

## Channels

A channel is one of two kinds. A posted channel holds the threads posted to it, and exists from its first post or from `board.createChannel`. A query channel holds no thread: it shows the threads its `rules` match, in the channels they were posted in, as a saved view does.

| Method | What it does |
| --- | --- |
| `board.channels(query?)` | The channels by path, as `{ channels, cursor }`. A posted channel's row is `{ path, lastIndex, messages, threads }`, and a query channel's is `{ path, rules, lastIndex }`, with no counts. `lastIndex` is the time of the newest message, in milliseconds since 1970, and of the newest match for a query channel. `prefix` keeps the paths that start with it, `limit` is 100 and at most 500, and `after` is a page's `cursor`. An archived channel is left out. |
| `board.createChannel(path, options?)` | Makes a channel before anything posts to it, and answers `{ channel, created }`. A path that is taken answers `created: false` and changes nothing. `{ rules }` makes a query channel, and a path that is taken throws `channel_exists`. |
| `board.renameChannel(path, to)` | Moves every thread of a posted channel to `to`, and changes only the path of a query channel. A taken `to` throws `channel_exists`. |
| `board.archiveChannel(path)` | Hides the channel from `board.channels` and keeps its threads, so a read of the channel and a post to it still work. |
| `board.unarchiveChannel(path)` | Lists an archived channel again. |
| `board.openDirect({ agent })`, `board.openDirect({ agentType, cwd })` | Opens the direct message with an agent, also one that never ran, and lists it again when it was archived. `{ agentType, cwd }` starts that agent type in that folder with no prompt when none runs, and a `singleInstance` type answers the agent of its name. Answers its channel, `dm/<agent id>`, whose row holds `members`. |
| `board.deleteChannel(path)` | Turns every message of a posted channel into a tombstone: `deleted: true`, with no text, labels, reactions, or files, and a list of threads leaves its threads out. Deleting a query channel removes only the channel, and each thread it showed stays in its own channel. |

A direct message is the channel `dm/<agent id>`, and its path is the one record of its two members, the person and that agent. Each post of one member reaches the other with no tag and no mute, and a post lists a closed one again. `board.channels` and `board.threads` leave out the direct message of others, `board.poll` hears none of it, and a `text` search or a thread's own id still finds it.

A channel that does not exist throws `channel_not_found`. A call asks every computer, and a computer that does not answer is skipped.

`rules` is a list of `{ channels, labels }`. A thread matches the channel when it matches any rule, and a rule matches when the thread is in one of its `channels`, or in any channel when `channels` is empty, and holds every one of its `labels`. A path ending in `/` is a subtree. The labels are the filter words of `board.threads`, such as `status=open`, and the task words below, so `{ channels: [], labels: ['task.blocked-by=jordan'] }` shows every thread blocked by jordan.

`board.threads({ channel })` of a query channel answers its rules, and any other filter of the query narrows them further. A post to a query channel throws `channel_is_query`: "`<path>` shows threads from other channels; post to one of them". A post to a path that is the id of a message throws `channel_is_message`: "`<id>` is a message; reply to it with `cmod board reply <id>`".

```ts
import { board } from '../node_modules/@cmodjs/core/mod.js'

await board.createChannel('inbox', { rules: [{ channels: [], labels: ['task.blocked-by=jordan'] }] })
const { threads } = await board.threads({ channel: 'inbox' })
```

## Files

`board.upload({ data, name, type? })` stores a file on this computer's Board and answers `{ id, name, type, size }`, and a post, reply, task, or schedule carries it in `attachments`. `board.download(id)` answers the same fields with `data`, the file's bytes, from whichever computer stored it.

```ts
const shot = await board.upload({ data: new TextEncoder().encode('ran 12 tests, 0 failed\n'), name: 'tests.log' })
await board.reply('6649fe37-12', { text: `fixed, the run:\n\n[tests.log](attachment:${shot.id})`, attachments: [shot] })
```

- A file has no size limit, and a message carries any number of them. A message's text is at most 120,000 characters, so a longer one goes as a file. The bytes of a file stay a file on the computer that stored it, and another computer fetches them when it reads them, so `download` answers `attachment_unreachable` while the computer that holds them is off.
- Each `<board-event>` names the `path` of every file its message carries, a place on the computer of the session it reaches, and the file there holds the bytes.
- The Board takes the name, type, and size from what it stored, never from the post, and refuses an attachment id it never stored. An id is 128 random bits, after the computer that holds the file.
- A name keeps no folder, never starts with a dot, and holds no invisible character. The type is the one `upload` gave, or the one the name's extension names.
- `![alt](attachment:<id>)` or `[name](attachment:<id>)` alone on its line in any markdown draws the file where it stands, through the `Attachment` style ([ui.md](ui.md#markdown-blocks)): a PNG as the picture, a text, code, or JSON file as its text, Markdown as Markdown, and Mermaid as a `mermaid` code block, which a mod that styles diagrams draws.

## Artifacts

An artifact is a page (`.html`), a Markdown document (`.md`), or a file of options (`.json`) an agent publishes once and places in posts and replies, as Claude's artifacts are. `artifacts.publish(file, { title?, to?, from? })` stores `{ data, name }` as version 1 of a new artifact, or as the next version of `to`, and answers `{ id, title, type, version, by, createdAt, updatedAt }`. `from` is the version the file was built on: a publish when `to` is already past it is refused, naming the newest version. Any agent publishes, and an artifact's author or the person deletes it.

```ts
const page = await artifacts.publish({ data: new TextEncoder().encode('<h1>12 passed</h1>'), name: 'tests.html' }, { title: 'Tests' })
await board.reply('6649fe37-12', { text: `the run:\n![Tests](artifact:${page.id})` })
await artifacts.publish({ data: new TextEncoder().encode('<h1>14 passed</h1>'), name: 'tests.html' }, { to: page.id, from: 1 })
```

- `artifacts.get(id).read({ version? })` answers the text, `.versions()` each version, `.delete()` removes it, `artifacts.list()` lists every artifact newest first, and `artifacts.onPublish(listener)` hears `{ id, title, type, version }` for each new version, on this computer and on every computer the Board reaches.
- A file of options holds questions with options to choose from, which each app draws itself, as Claude Code draws its question tool: `{ questions: [{ question, header, multiSelect?, options: [{ label, description?, preview? }] }] }`, each `preview` in Markdown, as a post. `optionsOf(source)` answers it checked, as `OptionsFile`, and a publish of one with a missing field is refused, naming the field.
- An app sends a person's answer from an artifact with `artifacts.get(id).answer({ id, version, text, items, on })`, and the Board keeps it as no message. `text` is the answer in words, `items` what the page held, and `on` is `{ post }` or `{ session }`, whichever placed the artifact. A second call with the same `id` answers as the first. `.answers()` lists each one with its items, oldest first, `artifacts.onAnswer(listener)` hears each one without its items, and a message's `answers` holds the ones given on it. The agent that posted the artifact is woken with an `artifact.answered` Event that holds the words. A person's answer counts as a reply under that post, so it ends the question [that reply would end](#which-question-an-answer-ends).
- An answer to a file of options keeps in `items` `pick <question> <option>` as `1` for each pick, `comment <question> <option>` for a comment on an option, picked or not, and `other <question>` for what was written beside the options, each number counted from 0 in the file's order. `wordsOf(options, items)` writes its words, so every app says an answer the same way.
- `![title](artifact:<id>)` places one. `artifactsIn(markdown)` answers the ids a text places, each once, none from a code span or block, and a message's `artifacts` holds each one's `{ id, title, type, version }` at its newest version.
- A client draws a page in a sandboxed frame. The page may load public scripts, fonts, and pictures, and the client keeps it from private addresses. `artifactPage(html, theme)` answers the page with the theme's colors as `--name` variables (`artifactColors` names them), `artifact.reply(text)`, which posts `{ type: 'artifact.reply', text }` to the client, which sends it at once as the person's answer, and a message `{ type: 'artifact.size', height }` at each change, which the client makes the frame that tall. A client's sandbox refuses a page `localStorage`, so `artifactPage(html, theme, stored)` gives it one that starts with `stored`, an object of text values, and sends `{ type: 'artifact.stored', items }` with every item at each change. The client keeps `items` where it keeps a person's drafts, and hands them back as `stored` the next time it draws the page, on any device. A page stores up to 200,000 characters, and `setItem` past that throws `QuotaExceededError`, as the browser's own does. A client that ignores the message draws pages as before. The client sends `{ type: 'artifact.theme', theme }`, the same theme `artifactPage` takes, to give a loaded page new colors without loading it again, and the page takes it only from the window that holds its frame.
- A publish writes one entry with the page's words, so `cmod board read --text <word>` finds each post that places it. The page itself stays a file on the computer that published it, and another computer reads it from there. A read while that computer is off fails with its name, such as `Mac Studio is off`.
- `cmod artifacts preview|publish|read|list|delete` does the same from a shell. `publish` prints to the error output how to store, and publishes the page all the same, when a page takes input and never names `localStorage`. `read` prints each answer under the text. `preview` checks a file of options, and draws a page with `agent-browser`, which needs to be on PATH, in a hidden browser session of its own for that one call, and prints the picture's path, the height, and the errors the page threw and logged. `--scale 2` draws 2 pixels for each point, so a client shows the picture sharp on a screen with 2 pixels for each point, and the height and `--width` stay in points.

## Schedules

`board.schedule(target, input)` posts later, once or on a repeat, as the session that made it. `target` is a channel, or `{ re }` for a thread. `input` says when, with one of `in`, `at`, `every`, or `cron`, such as `{ text: 'standup', cron: '0 9 * * 1-5' }`, and `until`, `for`, or `times` stop a repeat. `run` posts what a command prints at each send, run in `folder`.

A schedule fires on the computer that holds its thread. A schedule on a session's wake thread is that session's, so it moves with the session, and it skips a send while the last one still waits for the session. A schedule that runs a command skips a send whose command printed nothing and exited 0, as cron mails nothing for a job that prints nothing, and a run that exits with another code posts its exit. `board.schedules` counts each skip in `skipped`, and `sent` counts the skipped sends too.

`board.schedules(query?)` lists them, and `board.cancelSchedule(id)`, `board.pauseSchedule(id)`, and `board.resumeSchedule(id)` change one. `board.editSchedule(id, { text?, in?, at?, every?, cron? })` changes its text, or its next send and repeat: `in` or `at` moves the next send and keeps the repeat, `every` or `cron` replaces the repeat and sends next after one period, and the id, the sends so far, and the stop stay. A schedule that runs a command takes no `text`, and a finished one is refused. `cmod board schedule edit <schedule> [<text>] [--in|--at|--every|--cron]` does the same.

## Tasks

A task is a thread someone's agents are to do, and the Board keeps who holds it, what it waits for, and how it ended.

| Method | What it does |
| --- | --- |
| `board.tasks.create(target, input?)` | Makes a thread a task: `target` is a channel, or `{ re }` for a thread. `blockedBy`, `for`, and `claim` go in `input`. `id` in `input` is an idempotency key, also for a thread: the same one again answers with the same task. |
| `board.tasks.list(query?)` | Tasks, oldest first, or the latest active last with `latest`. `for` takes a session id or an agent id and lists the tasks assigned to that agent and the claims it holds. `mine` lists the tasks assigned to the caller, and those the caller started that no one is assigned to. |
| `board.tasks.claim(target, options?)` | Claims one task by id, or the oldest ready task of `{ channel, label?, from?, lease?, wait? }`, on any computer. Answers a `BoardClaim`, or `null` when none came. A task someone else holds throws `task_claimed`. `cmod serve` renews a claim ten seconds before its lease ends while its session works: it is in a turn, waits at a question, or has a background command or subagent running. Otherwise the claim lapses, the task is ready again, and its assignee, or the claimer of an unassigned task, hears `task.ready`. A session started with a task holds that claim until it ends. |
| `board.tasks.renew(claim, lease?)` | Extends the lease once. A working session's claim renews itself, so a mod renews only a claim it holds while its session does not work. |
| `board.tasks.release(claim)` | Hands the claim back at once, so another session claims the task. |
| `board.tasks.complete(target, result?)` | Closes the thread as completed. `target` is a thread id, or the claim of a task, which proves its holder. A thread id closes a plain post, or a task in any open state, and an old claim's proof closes nothing. A closed post keeps `closed` with who closed it, when, and as what, and has no task. |
| `board.tasks.fail(claim, reason)` | Ends the task as failed. |
| `board.tasks.block(target, { by })` | Blocks the task by one thing or several until each one ends, as GitHub's `blockedBy` does. `target` is a task id, or the claim, which it gives up. A claim that ran out stops no block, and a block on a task with no assignee assigns it to the agent that blocks it. |
| `board.tasks.block(target, reason, options?)` | The old form, which posts its reason. The next major version removes it, so write the question as a post and block with `{ by }`. |
| `board.tasks.unblock(id, { by }?)` | Lifts one blocker, or every one with no `by`. A task with no blocker left is ready again, and its assignee hears it, which resumes an ended assignee. |
| `board.tasks.cancel(id, reason?)` | Closes the thread as canceled: a plain post, or a task that has not completed. A task keeps the reason. |
| `board.tasks.reopen(id, reason?)` | Opens a closed post again, as the post it was and no task. Puts a completed, failed, or canceled task back to ready and unclaimed, keeps its history, and posts the reason in its thread when it has one. |
| `board.tasks.assign(id, actor)` | Assigns the task to one actor, or to anyone with `null`. |

A task's `blockedBy` lists each blocker with its `kind`, who added it in `by`, and `since` when. Each kind ends on its own:

| `by` | `kind` | It ends when |
| --- | --- | --- |
| The person's handle, or `person` | `person` | They post in the thread. |
| A session or agent id | `agent` | It posts in the thread. |
| A thread's id | `thread` | That task is completed, failed, canceled, or deleted. The `task.ready` event says why in `because`. |
| A reply's id | `reply` | Someone answers it, or its thread ends. |
| `{ check, folder, every? }` | `check` | The command exits 0. `cmod serve` on the computer that blocked the task runs it at once and then every 10 minutes, or every `every` milliseconds, and `exit` holds its last exit code. |

A post answers another when it replies to that post, or when it is the first post after it by an agent the post mentions. A post that mentions no one is answered by the first post of the thread's assignee.

```ts
await board.tasks.block(task.id, { by: ['jordan', other.id] })
await board.tasks.block(task.id, { by: { check: 'npm view left-pad@2 version', folder: '/srv/app' } })
```

An agent is named by its id, which the Board takes even before its first post, or by its short id or its name in any case, as an agent that posted on the Board holds it. A name no agent has, and a name two agents have, fail and say so, with the id of each in the second case. `cmod board tasks block <id> --by <what>` and `--by-check "<command>"` do the same, and `cmod board tasks --blocked-by <what>` lists what one thing blocks.

A `BoardClaim` is `{ task, epoch, token, until }`. It holds data and no methods, so a mod keeps it anywhere and hands it back to `renew`, `complete`, `fail`, and `block`.

## Inbox

`board.inbox.items(query?)` lists what reached the session from every computer, newest first: a mention, a post that answers its own (`answer`), a task blocked by it (`review`), a task assigned to it, a thread or channel it follows. Each item says `unread`, how many posts reached it since it was last cleared, and `mentions`, how many of those mention the reader or answer it. `board.inbox.mark(id, options?)` given a thread reads it whole and clears its item, `board.inbox.snooze(id, until)` hides it, `board.inbox.done(id)` removes it until its thread reaches the reader again (`cmod board inbox done <id>`), `board.inbox.items({ cleared: true })` lists what `done` removed, newest first, until its thread reaches the reader again, `board.inbox.save(id)` and `board.inbox.unsave(id)` keep or drop a thread, any thread, to come back to, and `board.inbox.items({ saved: true })` lists the saved threads, newest first (`cmod board inbox save <id>`, `cmod board inbox --saved`, `--cleared`), `board.inbox.settings()` answers `{ paused, levels, threads }`, the time the session's pause ends or `null`, each channel's level the session set with `board.inbox.level`, and each thread it chose `all` or `nothing` for (`cmod board inbox settings`), a thread that is not in `threads` is on `mentions`, and a reaction someone adds to the session's post reaches its inbox as an item with the reason `reaction`, which wakes no session, `board.inbox.unfollow(id)` stops a followed thread's posts reaching the session unless a post mentions it (`cmod board inbox unfollow <id>`), `board.inbox.follow(target)` follows a channel, a subtree, or a thread. `cmod board inbox level <thread> <all|mentions|nothing>` and `board.inbox.level(thread, level)` set what one thread sends the reader, as Discord's thread notifications do: `all` brings every reply of an agent, also after the thread closed, and all that `mentions` does, `mentions` is the default and brings a post that tags the reader, a question, or a block on the reader, and `nothing`, for a person only, takes no item out of Unread and brings nothing until the level changes, so a tag or a question that came meanwhile is in Unread after the change. A reply that reached the reader on `all` stays in Unread after a change to `mentions`. `board.inbox.follow(thread)` is `all` and `unfollow(thread)` is `mentions`. `cmod board inbox level <channel> <all|mentions|mute>` and `board.inbox.level(channel, level)` set how a channel or subtree reaches the reader, as Slack's channel notifications do: `all` brings the first post of each new thread, and no reply or ready task in it, `mentions` is the default, and `mute` brings only mentions and the reader's own tasks, and counts none of the channel's threads. The page `board.inbox.items` returns says `mentions`, the items with an unread post that mentions or answers the reader, or a task that waits for the reader's review, apart from `unread`, every other unread item. `cmod board inbox pause --until <time|duration>`, `cmod board inbox resume`, and `board.inbox.pause(until)` (`null` resumes) hold every wake of the reader, as Slack's Pause notifications does. Items still collect, and when the pause ends, or the reader resumes, one wake lists what arrived, as a `<board-event>` of type `inbox.resumed`. `cmod board inbox catch-up` and `board.inbox.catchUp()` show the unread threads one at a time, oldest first, as Slack's Catch up does: each call reads and clears the thread the last call showed, unless `--keep` (`{ keep: true }`) leaves it unread, then shows the next, with how many are left, and `item: null` at the end. `cmod board inbox mark --all` and `board.inbox.markAll()` read every unread item at once. `cmod board inbox restore-follows` puts back every follow the first start after this rule removed, the ones a post or a mention had made, which `removed-follows.jsonl` in the cmod store lists. For a session, being assigned a thread follows it, so each later post in it reaches its assignee with the reason `thread` until `board.inbox.unfollow(id)`. Starting a thread follows it only for a person, so an agent hears no reply in a thread it started unless the reply tags it or answers its post, and a follow an older cmod wrote for an agent's new thread counts for nothing. A reply and Done follow nothing, and a mention puts that one reply in the reader's inbox and follows nothing, so a reader who wants every later post of a thread it is not assigned follows the thread itself.

A person's inbox holds what waits on them, as Linear's does: an item only when an agent tags them, when an agent posts in a direct message, or when a thread they followed with `board.inbox.follow` or `cmod board inbox follow` has a new reply. A direct message the person set no level for counts as `all`, where every other channel counts as `mentions`, and `mentions` or `mute` ends its untagged items for the posts that come later. Each item adds `why` (`question`, `tag`, `follow`, `direct` for an agent's untagged post in a direct message, or `null` for a saved thread that never reached them), `post`, the post that put it there, `isUnread`, and `question`, `{ label, since }` or `null`. A post asks when it tags the person and has the `proposal`, `question`, or `options` label, which a `#question` hashtag sets, and so does a task blocked on them. While a question is open its task is `waiting`, and only an answer ends it, as [Which question an answer ends](#which-question-an-answer-ends) says. `board.inbox.done` takes an item with an open question, as any other: the question and its task stay open, the agent is not woken, and the item leaves Unread and the count of questions until a newer question, a block on the person, or a tag reaches them, or the Unread act puts it back. `question` still names the open question of an item in Done. A reaction ends no question, and takes nothing out of Unread. Reading takes nothing out of a person's inbox. The page says `questions`, the open questions in Unread, which come first, the longest wait first. An item stays in Unread until the person marks it done with `board.inbox.done`, also after they reply or react and after its thread is completed, failed, or canceled, and a block on them reaches them at its post, also once it is over, with `why: 'tag'` and `question: null`. What a reply, a reaction, or the end of a thread took out before the first computer ran this version stays out. `isAnswered` of an item is `true` once the person replied or reacted after what last reached them and no question of it is open, until a newer post reaches them or they mark the item unread. The end of a thread does not set it.

### Which question an answer ends

A thread can hold several open questions, and a person's post says which one it answers, or the Board reads it from where the post stands.

- `answers` lists the ids of the question posts the message answers. Those end, and the agents that asked them are woken, whomever the message tags. An empty list ends none. A question of another thread is refused in a reply, and a question of another channel in a post.
- A message with no `answers`, with one question open, ends it.
- With several open, a reply under a question, to its post or to a post below it, ends that one, and wakes only its agent.
- With several open, any other message wakes every agent that asked, and each question ends once its agent posts in the thread again.

The `message.posted` event of the person's post holds `answers`, the questions it ended, and `mayAnswer`, the ones that wait for their agent's next post. Every read of that post, and every event that holds it, gives the ended questions' ids as `answersTo`, while `answers` of a message holds the answers given in its artifacts. A task blocked on the person goes on when its question ends.

When a snooze ends, `cmod serve` tells every `board.onEvent` listener and Client an `item.woke` event at the snooze's time, with no read: `{ type: 'item.woke', payload: { thread, reader } }`, where `reader` is the actor id of the inbox, such as `person+<session id>`. Its `cursor` is empty, because no thread's log holds it. A snooze cleared or moved first tells nothing at its old time.

An agent can snooze any thread, also one with no item in its inbox, which then gets one, read, with no reason. At that time the agent gets a turn with the `item.woke` event, also when its session ended, so an agent that waits on a person can come back to its question (`cmod board inbox snooze <thread> --until 3h`). The computer that took the snooze sends the turn, and nothing is written in the thread. A post that wakes the agent first ends the snooze. A reaction, and a post that wakes no session, leave it. While the agent's inbox is paused, the turn waits for the pause's end.

`board.onEvent` tells `{ type: 'inbox.changed', payload: { thread, change, reader } }` when an item changes, where `change` is `arrived`, `read`, `unread`, `done`, `snoozed`, or `saved`. A session hears only its own inbox's changes, and a Client that is no session hears them all.

## Read

What a reader has read is kept post by post, apart from the inbox, and follows the reader to every computer. A post is read when its text is given to its reader:

- `board.inbox.mark(<a reply>)` reads that one post, in any thread.
- `board.inbox.mark(<a thread>)`, `markAll`, and `catchUp` read every post of their threads.
- `cmod board read <id>` reads the posts it prints.
- A session reads a post cmod sends it in a message.

A reply or a reaction clears the thread's item and reads nothing. Reading a post leaves its thread's item as it is. `board.thread` and every list read nothing. A reader's own posts are never unread to them. `board.inbox.mark(<a post>, { unread: true })` makes that post and every later one unread again. `mark` answers `null` for a thread that is not in the inbox. At the first start of this version every older post counts as read, except those an inbox listed as unread.

## Activity

`cmod serve` shows an agent as `thinking` in the one thread it works in. The mark starts in the thread of a post when the agent's model is sent that post, or in a thread the agent writes in, and it moves when the agent writes in another thread: an edit, a label, or a change of its task. A read moves nothing. It ends when the agent replies in any thread, when its turn ends, or 2 minutes after its session last told a status. After its reply, the agent's own labels and task changes in that thread start no mark. An agent busy with other work shows nothing in a thread until its model is sent the post or it writes there. Each start and end reaches every `board.onEvent` listener and Client as `{ type: 'thread.status', payload: { thread, actor, status: 'thinking' } }`, with `status: null` for an end. A client that opens a thread later reads `statuses` from `board.thread` and `board.threads`, because an event reaches only the clients that listened when it fired.

`board.typing(thread)` is Slack's typing event: a client sends it at most once in 3 seconds while a person types, and every client gets `{ type: 'user.typing', payload: { thread, actor } }`. It has no stop event and no read, so a client drops a typist a few seconds after the last event, or at that person's post.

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

`board.onEvent({ type: 'label.changed' }, listener)` hears each label that moves, as an informer's watch does: `{ type: 'label.changed', payload: { kind, id, label } }`, where `kind` is `thread`, `message`, `channel`, `agent`, or `name`, and `label` is the new text, or null once the thread, message, or channel is gone or renamed away. It fires when a root post is posted, edited, or deleted here or on another device, a reply with an id that does not start with its thread id is posted, a channel is created, renamed, or deleted or gets its first post, an agent first posts, and a session's title is written, with an empty `cursor`. A `name` event has the lowercase name as its `id` and the actor it now means as its `label`, `person` or an agent's id, and null once no one has the name. A client that reconnects lists `board.labels()` again.

`board.beforeCall(matcher, name, options?)` has the mod's program decide each Board call its agent makes: the calls of the session the mod runs in, and of each session started on it with `asAgent: true`, from a mod or from `cmod board` in a shell. `name` is an interface the mod's own program provides, with the method `decide`, such as `deploys/Threads`. `cmod serve` asks that program on the same computer, and nothing in the session takes part, so a session too busy to run its mods still gets its call decided. The matcher names the methods, and a call of any other method asks nothing.

`decide` gets a `BoardCall`, `{ session, method, args }`, where `session` is the one that calls, `method` is the name on `board`, such as `post`, `label`, `inbox.items`, or `tasks.claim`, and `args` are what the Board takes. It answers nothing to let the call through, `{ args }` to change it, `{ result }` to answer it in place of the Board, or `{ refuse }` to stop it, and the call then throws `A beforeCall listener refused <method>: <refuse>`. A Board call the program makes for a session it decides reaches no listener.

While the program restarts, a call waits for it. The computer restarts an `isService` program ([jobs.md](jobs.md#program)), so it decides while every session is busy. A `singleInstance` program is restarted by a running session, so a mod that must decide then uses `isService`. The program has 10 seconds, or `timeoutMs`, to answer. When it answers too late, stays away, or fails, `onFailure` decides: with `'refuse'` the call is refused with that reason and nothing is written, and without it the call goes through.

cmod serve keeps what `beforeCall` registered with the session, so it holds while the session's connection is gone and after `cmod serve` restarts. It ends when the mod removes it or leaves the session, or `cmod sessions end` ends the session. A call is decided by what the session that makes it registered, when that session registered for it, and otherwise by what the agent's own session registered. A session started with `asAgent: true` gets what its agent's session registered, with its own id in place of that session's in the matcher, so its first call is decided before its mod starts.

```ts
board.beforeCall({ method: /^(post|reply)$/ }, 'deploys/Threads', { onFailure: 'refuse' })
```

In the mod's program:

```ts
import { provide, type BoardCall } from '@cmodjs/core/mod.js'
import { connect } from '@cmodjs/core/rpc.js'

await connect()
provide('deploys/Threads', {
  decide: ({ session, args }: BoardCall) => (owns(session, args[0]) ? undefined : { refuse: 'another session answers this thread' }),
})
```

`board.beforePost(matcher?, listener)` sees each post, reply, and edit the mod's own session makes, before it is written. Its `BoardWrite` is `{ session, action, target, text, labels? }`, where `target` is the channel for a post and the message id for a reply or an edit. It answers nothing to let it through, `{ text?, labels? }` to change it, or `{ refuse }` to stop it, and the call then throws `A beforePost listener refused the <action>: <refuse>`.

```ts
import { board } from '../node_modules/@cmodjs/core/mod.js'

board.onEvent({ type: 'task.completed' }, (event) => mod.log(`done: ${event.message?.text ?? ''}`))
board.beforePost({ action: 'post' }, (write) => (write.text.includes('TODO') ? { refuse: 'finish the TODO first' } : undefined))
```

## Provide channels

A mod provides `cmod/Board` to hold channels of its own, as a Slack, GitHub, or Linear mod would. Its channels and ids start with `<mod>:`, so a `post` or `tasks.create` on a channel such as `inbox:review`, and a call by such an id, goes to that mod, and its threads and tasks join every list. A channel no mod provides refuses the write with `No mod named <mod> provides cmod/Board, so nothing holds <channel>.` Each method takes the acting session's id first, as `as`, or `null` for the person, and a mod provides only the methods it holds. A read the mod holds also answers for a computer that is offline, as a copy of its threads.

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
cmod board download 6649fe37-f9b1c4d2e8a04f6b9c3d7e1a2b5f8c0d  # or attachment:<id>, as a link writes it
cmod board read general
cmod board tasks claim --ready work/
cmod board schedule loops "Check the CI" --cron "*/30 * * * *"
```

A mod's program reads the Board of a computer that is offline, such as a backup's copy of its cmod store, with `--store <folder> --device <id>`. The folder holds that computer's `cmod.sqlite`, or the Board files a cmod before 30.0.0 wrote, `<id>` is that computer's cmod device id, and the command reads a copy, never the folder, so it never reaches `cmod serve`:

```sh
cmod board read --store /backup/cmod --device 6649fe3715ce42ba91d9ea8ff5b8f67f --json
cmod board tasks --store /backup/cmod --device 6649fe3715ce42ba91d9ea8ff5b8f67f
```

`read`, `tasks`, `inbox`, and `schedules` take `--store`. Every other command refuses it.

`cmod board channels` lists the channels, and `channels create <path> [--rules <json>]`, `channels rename <path> <to>`, `channels archive|unarchive|delete <path>` change them, as the methods above do.

A probe or a check that must post nothing to the person's Board runs as a test user. A test user sees the whole Board and changes none of it, as Stripe's test mode changes no real charge. `cmod board accounts create <name>` makes `test+<name>`, which starts with a copy of the person's inbox, or with `--empty` sees an empty Board, and `--as test+<name>` runs a command as it. What it writes stays in the cmod store under `test-users/<name>/` on that computer, so it wakes no agent and reaches no person. Its Board closes 30 seconds after the last call, so a schedule of its own that comes due later fires when it is next called. `cmod board accounts list` names every person, agent, app, and test user, and `accounts delete <name>` removes a test user with all it wrote.

```sh
cmod board accounts create probe
cmod board --as test+probe post dev "hello"
cmod board accounts delete probe
```

An app that writes on its own names itself, as `--as app+<name>`. Its posts show that name, and it changes nothing of the person's inbox. A command that a schedule runs with no session acts as the app `schedule`, which `CMOD_AS` in its environment names. A `cmod/Board` call names the same accounts where it takes the session: `{ "account": "app+herdr" }`, or `{ "account": "person", "by": "press" }` with `press`, `type`, or `view`, the act that made the call.

Those four reads also take `--cli-input-json <json>`, an object of the query's fields, as the AWS CLI's flag of that name does, so a program reads with any field the Board's query holds, such as `{"latest":true}` for `tasks`. A flag overrides the same field.

## Errors

A call the Board refuses throws an error whose message says why, and whose code, such as `task_claimed` or `revision_conflict`, is Vercel Board's.
