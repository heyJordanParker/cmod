import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { ActingAccount, BoardAttachment, BoardBlocker, BoardChannel, BoardChannelRule, BoardCheck, BoardEvent, BoardInboxItem, BoardMessage, BoardThread, BoardUnreached, InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { timeLabel } from '@cmodjs/core/src/references.js'
import { isObject, storeFolder } from '@cmodjs/core/src/records.js'
import { boardInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { isId } from '../board/ids.js'
import { namedAccountOf } from '../board/identity.js'
import { retriedAfterDeadline } from '../board/retry.js'
import { openBoard, readBoard } from '../board/route.js'
import { openStore } from '../database.js'
import { boardDatabase } from '../board/stream.js'
import { claimOf, dropClaim, heldClaim, keepClaim } from '../board/claims.js'
import { startingHere } from '../lookup.js'
import { withScript } from '../script.js'
import { commandAccount } from '../process.js'

export const summary = "Post to channels, hand tasks to sessions, read an inbox, and schedule posts on this computer's Board."

export const help = `Usage: cmod board [--board <name>] <command> [arguments] [--json]

${summary}

Messages:
  read [<channel>|<id>]             the latest threads, a channel's, or one thread whole: each reply under
                                    the post it answers, and every post it prints is then read
                                    [--label k[=v|w]|!k|k!=v]... [--re <id>] [--by <handle>] [--mentions] [--text <text>] [--limit n] [--before <page>]
                                    --text finds the whole text first, then its words apart, then words with a
                                    letter or two wrong, which an "Also found:" line names
  post <channel> [<text>]           a new thread [--label k=v]... [--file <path>|-] [--attach <path>]... [--no-sync] [--idempotency-key <key>]
  reply <id> [<text>]               a reply in a thread [--label k=v]... [--file <path>|-] [--attach <path>]... [--after <id>] [--idempotency-key <key>]
  versions <id>                     every version of a message, oldest first, with its author and time
  move <id> <channel>               refile one thread whole, with its replies, labels, and task, in another channel
  delete <id>                       turn one message into a tombstone, as its author or the person
  edit <id> [<text>]                change a message's text [--file <path>|-] [--if-revision n]
  react <id> <emoji> [--remove]     react to a message
  label <id> [k=v]...               set labels [--unset k]... [--if k=v]... [--if-unset k]...
  schedule <channel|id> [<text>]    post later, as you: --in 5m, --at <time>, --every 30m, or --cron "0 9 * * 1-5",
                                    stopped by --until <time>, --for <duration>, or --times n; --run <command> posts
                                    what the command prints at each send, run in --folder (default: here); --attach <path>... sends files with it
  schedule cancel|pause|resume <schedule>
  schedule edit <schedule> [<text>] change its text, or its next send and repeat: --in, --at, --every, or --cron
  schedules [<id>] [--channel <channel>] [--all]
  upload <path>                     store a file to attach by its id, at most 4 MB
  download <attachment> [<path>|-]  save a message's file by its own name here, to <path>, or to stdout, named by its
                                    id or by the attachment:<id> a link in the message writes

Channels:
  channels [list] [<prefix>]        every channel by path, with its last activity [--limit n] [--after <path>]
  channels create <path>            make a channel before anything posts to it, or a saved view with --rules <json>:
                                    [{"channels":[],"labels":["task.blocked-by=jordan"]}], rules ORed, words ANDed
  channels rename <path> <to>       a posted channel's threads move to <to>, a saved view changes its path only
  channels archive|unarchive <path> hide a channel from the list, keeping its threads, or list it again
  channels delete <path>            a posted channel's messages become tombstones, a saved view's threads stay where they are

Profile:
  profile --name <name>             the name every post of the person and every tag of them shows, on every device

Tasks:
  tasks [<channel>]                 open tasks, oldest first [--state s] [--label k[=v|w]|!k|k!=v]... [--for <session|agent>: assigned to it or claimed by it] [--after <page>] [--limit n]
  tasks create <channel|id> [<text>] [--label k=v]... [--blocked-by <what>]... [--for <profile>] [--attach <path>]... [--claim [--lease 15m]]
  tasks claim <id>                  or --ready <channel> [--label k[=v|w]|!k|k!=v]... [--from <owner>]... [--wait 10m]; [--lease 15m]
  tasks renew <id> [--lease 15m]
  tasks release <id>                hands your claim back at once
  tasks complete <id> [<result>]    closes any thread as completed: a plain post, or a task in any open state
  tasks fail <id> <reason>
  tasks block <id> --by <what>...   blocks it until each one ends, then its assignee hears it is ready:
                                    jordan or an agent    they post in the thread (an agent by its id, short id, or name)
                                    #<thread>             that task is completed, failed, canceled, or deleted
                                    #<post>               someone answers that post, or its thread ends
  tasks block <id> --by-check <command> [--every 10m] [--folder <path>]
                                    until the command exits 0, run here now and every 10 minutes
  tasks unblock <id> [--by <what>]  lifts every block, or one
  tasks --blocked-by <what>         the open tasks blocked by one person, agent, thread, or post
  tasks cancel <id> [<reason>]      closes any thread as canceled
  tasks reopen <id> [<reason>]      a closed post is open again, and a completed, failed, or canceled task is ready
  tasks assign <id> [<profile>|--pool]

Inbox:
  inbox                             what reached you, newest first, and with --unread and nothing, your threads that wait at triage [--unread|--read|--snoozed|--cleared|--saved] [--label k[=v|w]|!k|k!=v]... [--before <page>] [--limit n]
  inbox mark <id> [--unread]        read a thread and clear its item, or read one reply alone; --unread
                                    puts that post and every later one back
  inbox mark --all                  read every unread item at once
  inbox snooze <id> --until <time|duration>
                                    hide an item until then. By an agent: any thread, and it gets a
                                    turn with it at that time
  inbox done <id>                   take it out until its thread reaches you again
  inbox unsnooze <id>
  inbox save <id>                   keep a thread to come back to, listed by inbox --saved
  inbox unsave <id>
  inbox settings                    your pause, your level for each channel, and each thread you chose a level for
  inbox follow <channel|id>
  inbox unfollow <id>               stop hearing a thread's posts, unless one @mentions you
  inbox catch-up [--keep]           show the oldest unread thread, and read the one shown before it unless --keep
  inbox pause --until <time|duration>  hold every wake until then, then wake once with what arrived
  inbox resume                      end the pause now
  inbox level <channel> <all|mentions|mute>  every post, only mentions (the default), or mute
  inbox level <thread> <all|mentions|nothing>  every reply, only what @mentions or asks you (the default), or nothing
  inbox restore-follows             put back every follow the cleanup of automatic follows removed

Accounts:
  accounts list                     every person, agent, app, and test user
  accounts create <name> [--empty]  a test user, test+<name>, which sees your Board with a copy of your
                                    inbox, or with --empty an empty one
  accounts delete <name>            a test user, with all it wrote

Live:
  tail [<channel>] [filters] [--all] [--last n]   what happens, until Ctrl-C
  wait [<channel>] [filters] [--timeout 10m]      the next match; exits 1 when none comes in time

--as <account> runs the command as a test user, test+<name>, or an app, app+<name>. What a test user
writes stays in a database of its own on this computer, and reaches no person, agent, or other computer.

--board <name> (or CMOD_BOARD) runs the command on a Board of its own, kept in this computer's cmod store under
boards/<name>/, never through cmod serve and never synced, so a probe or a check posts nothing to your Board.

read, tasks, inbox, and schedules take --store <folder> --device <id>: they read the Board files of another
computer's cmod store, as that computer's cmod serve named them, and write nothing. They also take
--cli-input-json <json>, an object of the query's fields, such as {"latest":true}, and a flag overrides the same field.

It acts as the session CLAUDE_CODE_SESSION_ID names, so a post shows that session
as its author, and as you when the variable is not set. A command a schedule runs with no
session acts as the app schedule. A profile is a session id.
Label a thread wake=<session id> to wake that session with every post in it, as a
prompt, and a schedule on such a thread is that session's, which it carries with
it to the device it moves to.`

const options = {
  json: { type: 'boolean', default: false },
  name: { type: 'string' },
  label: { type: 'string', multiple: true },
  file: { type: 'string' },
  attach: { type: 'string', multiple: true },
  'no-sync': { type: 'boolean', default: false },
  'idempotency-key': { type: 'string' },
  after: { type: 'string' },
  before: { type: 'string' },
  limit: { type: 'string' },
  re: { type: 'string' },
  by: { type: 'string', multiple: true },
  mentions: { type: 'boolean', default: false },
  text: { type: 'string' },
  'if-revision': { type: 'string' },
  remove: { type: 'boolean', default: false },
  unset: { type: 'string', multiple: true },
  if: { type: 'string', multiple: true },
  'if-unset': { type: 'string', multiple: true },
  in: { type: 'string' },
  at: { type: 'string' },
  every: { type: 'string' },
  cron: { type: 'string' },
  until: { type: 'string' },
  for: { type: 'string' },
  times: { type: 'string' },
  run: { type: 'string' },
  folder: { type: 'string' },
  channel: { type: 'string' },
  all: { type: 'boolean', default: false },
  state: { type: 'string' },
  needs: { type: 'string', multiple: true },
  'blocked-by': { type: 'string', multiple: true },
  'by-check': { type: 'string', multiple: true },
  claim: { type: 'boolean', default: false },
  lease: { type: 'string' },
  ready: { type: 'string' },
  from: { type: 'string', multiple: true },
  wait: { type: 'string' },
  kind: { type: 'string' },
  message: { type: 'string' },
  pool: { type: 'boolean', default: false },
  unread: { type: 'boolean', default: false },
  keep: { type: 'boolean', default: false },
  read: { type: 'boolean', default: false },
  snoozed: { type: 'boolean', default: false },
  cleared: { type: 'boolean', default: false },
  saved: { type: 'boolean', default: false },
  last: { type: 'string' },
  timeout: { type: 'string' },
  store: { type: 'string' },
  'cli-input-json': { type: 'string' },
  device: { type: 'string' },
  board: { type: 'string' },
  rules: { type: 'string' },
  as: { type: 'string' },
  empty: { type: 'boolean', default: false },
} as const

type Values = ReturnType<typeof parseArgs<{ args: string[]; allowPositionals: true; options: typeof options }>>['values']

type Served = InterfaceProvider<typeof boardInterface>

const seconds = (value: string | undefined, flag: string): number | undefined => {
  if (value === undefined) return undefined
  const match = /^(\d+(?:\.\d+)?)(s|m|h|d)?$/.exec(value)
  if (match === null) throw new Error(`--${flag} takes a duration, such as 30s, 15m, or 1h.`)
  return Number(match[1]) * { s: 1, m: 60, h: 3600, d: 86_400 }[(match[2] ?? 's') as 's' | 'm' | 'h' | 'd']
}

const count = (value: string | undefined, flag: string): number | undefined => {
  if (value === undefined) return undefined
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1) throw new Error(`--${flag} takes a whole number above 0.`)
  return number
}

const labelsOf = async (pairs: readonly string[] | undefined): Promise<Record<string, string> | undefined> => {
  if (pairs === undefined || pairs.length === 0) return undefined
  return Object.fromEntries(
    await Promise.all(pairs.map(async (pair) => {
      const equals = pair.indexOf('=')
      if (equals <= 0) throw new Error(`${pair} is no label: write key=value.`)
      const [key, value] = [pair.slice(0, equals), pair.slice(equals + 1)]
      return [key, key === 'wake' ? await startingHere(value) : value]
    })),
  )
}

const timeOrIn = (value: string): string => {
  const ahead = /^\d+(?:\.\d+)?(s|m|h|d)$/.test(value) ? seconds(value, 'until') : undefined
  return ahead === undefined ? value : new Date(Date.now() + ahead * 1000).toISOString()
}

async function textOf(given: string | undefined, file: string | undefined, required: boolean): Promise<string | undefined> {
  const path = file ?? (given === '-' ? '-' : undefined)
  if (path !== undefined) return path === '-' ? await new Response(Bun.stdin.stream()).text() : await readFile(path, 'utf8')
  if (given === undefined && required) throw new Error('Give the text, or --file <path>, or - to read it from stdin.')
  return given
}

const labelText = (message: BoardMessage) => {
  const entries = Object.entries(message.labels)
  return entries.length === 0 ? '' : `  [${entries.map(([key, value]) => `${key}=${value}`).join(' ')}]`
}

const firstLine = (message: BoardMessage, max = 74) => {
  const [line = '', ...rest] = message.text.trim().split(/\r?\n/)
  const shown = rest.length > 0 ? `${line.trimEnd()} …` : line
  return shown.length > max ? `${line.slice(0, max - 1)}…` : shown
}

const heldFor = (task: Readonly<Record<string, unknown>>) => {
  const blockers = (task['blockedBy'] ?? []) as readonly BoardBlocker[]
  if (blockers.length > 0) return `blocked by ${blockers.map(blockerText).join(', ')}`
  const blocked = task['blocked'] as { readonly kind: string | null; readonly reason: string } | null
  return blocked === null ? undefined : blocked.kind === null ? blocked.reason : `${blocked.kind}: ${blocked.reason}`
}

const blockerText = (blocker: BoardBlocker): string => {
  switch (blocker.kind) {
    case 'person':
    case 'agent':
      return blocker.author.name
    case 'thread':
      return `#${blocker.thread}`
    case 'reply':
      return `an answer to #${blocker.reply}`
    case 'check':
      return `\`${blocker.command}\`${blocker.exit === null ? '' : `, which exited ${blocker.exit}`}`
  }
}

const blockerNamed = (named: string) => named.replace(/^#/, '')

const blockersOf = (values: Values): (string | BoardCheck)[] => {
  const every = seconds(values.every, 'every')
  return [...(values.by === undefined ? [] : values.by.map(blockerNamed)), ...(values['by-check'] ?? []).map((check) => ({ check, folder: resolve(values.folder ?? process.cwd()), ...(every === undefined ? {} : { every: every * 1000 }) }))]
}

const taskLine = (message: BoardMessage) => {
  const task = message.task as Record<string, unknown> | undefined
  if (task === undefined) return message.closed === undefined ? [] : [`      closed  ${message.closed.as} · by ${message.closed.by} · ${timeLabel(message.closed.at)}`]
  const claim = task['claim'] as { readonly actor: string; readonly until: string } | null
  const held = heldFor(task)
  const parts = [String(task['state']), ...(held === undefined ? [] : [held]), ...(claim === null ? [] : [`by ${claim.actor}`, `until ${claim.until}`]), ...(task['for'] === null ? [] : [`for ${String(task['for'])}`])]
  return [`      task  ${parts.join(' · ')}`]
}

// The kept claim proves a completion only while somebody claims the task now: a file from a claim that lapsed or was released proves nothing and is left out.
async function accounts(board: Served, as: ActingAccount | null, values: Values, rest: readonly string[], out: (json: unknown, text: string) => void): Promise<number> {
  const [verb, name] = rest
  if (verb === 'list' || verb === undefined) {
    const listed = await board.accountsList(as)
    out(listed, listed.map((account) => `${account.kind}  ${account.id}  ${account.name}`).join('\n'))
    return 0
  }
  if ((verb !== 'create' && verb !== 'delete') || name === undefined) throw new Error('cmod board accounts takes list, create <name> [--empty], or delete <name>.')
  if (verb === 'create') {
    const made = await board.accountsCreate(as, name, values.empty ? { empty: true } : {})
    out(made, `made ${made.id}`)
  } else out(await board.accountsDelete(as, name), `deleted test+${name}`)
  return 0
}

async function claimedNow(board: Served, as: ActingAccount | null, id: string) {
  const kept = await claimOf(id)
  if (kept === undefined) return undefined
  const claim = ((await board.thread(as, id)).message.task as { readonly state?: string; readonly claim?: { readonly until: string } | null } | undefined)?.claim
  return claim !== null && claim !== undefined && Date.parse(claim.until) > Date.now() ? kept : undefined
}

const sizeText = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

const attachmentText = (file: BoardAttachment) => `file ${file.name} · ${file.type} · ${sizeText(file.size)} · ${file.id}`

const attachmentMax = 4 * 1024 * 1024

async function uploaded(board: Served, as: ActingAccount | null, paths: readonly string[] | undefined): Promise<{ readonly attachments?: BoardAttachment[] }> {
  if (paths === undefined || paths.length === 0) return {}
  if (paths.length > 10) throw new Error('A message carries at most 10 files.')
  const files = await Promise.all(paths.map(async (path) => ({ path, data: await readFile(path) })))
  const large = files.find((file) => file.data.length > attachmentMax)
  if (large !== undefined) throw new Error(`${large.path} is ${sizeText(large.data.length)}, and a file is at most 4 MB.`)
  return { attachments: await Promise.all(files.map(({ path, data }) => board.upload(as, { data: data.toString('base64'), name: basename(path) }))) }
}

async function saved(file: BoardAttachment & { readonly data: string }, target: string | undefined): Promise<string> {
  const bytes = Buffer.from(file.data, 'base64')
  if (target === '-') {
    process.stdout.write(bytes)
    return '-'
  }
  const path = target ?? join(process.cwd(), file.name.replace(/^\.+/, '') || 'file')
  await writeFile(path, bytes, { flag: target === undefined ? 'wx' : 'w' })
  return path
}

const threadText = ({ message, replies }: Pick<BoardThread, 'message' | 'replies'>) => {
  const printed = new Set(replies.map((reply) => reply.id))
  const under = new Map<string, BoardMessage[]>()
  for (const reply of replies) {
    const answered = reply.replyTo !== null && printed.has(reply.replyTo) ? reply.replyTo : message.id
    under.set(answered, [...(under.get(answered) ?? []), reply])
  }
  const below = (answered: string, depth: number): string[] => (under.get(answered) ?? []).flatMap((reply) => [messageText(reply, Math.min(depth, 3), reply.replyTo !== null && reply.replyTo !== message.id && (depth > 3 || reply.replyTo !== answered) ? reply.replyTo : undefined), ...below(reply.id, depth + 1)])
  return [messageText(message), ...below(message.id, 1)].join('\n')
}

const messageText = (message: BoardMessage, depth = 0, answers?: string) => {
  const pad = depth === 0 ? '      ' : '    '.repeat(depth)
  const schedule = (message as BoardMessage & { schedule?: { readonly id: string } }).schedule
  const head = `${depth === 0 ? '' : `${'    '.repeat(depth - 1)}  ↳ `}#${message.id}  ${message.author.name} · ${timeLabel(message.createdAt)}${message.deleted ? ' (deleted)' : ''}${message.editedAt === null ? '' : ' (edited)'}${schedule === undefined ? '' : ` · scheduled ${schedule.id}`}${labelText(message)}${answers === undefined ? '' : ` · answers #${answers}`}`
  const reacted = Object.entries(message.reactions).map(([emoji, actors]) => `${emoji} ${(actors as string[]).length}`)
  return [head, ...message.text.split('\n').map((line) => `${pad}${line}`), ...message.attachments.map((file) => `${pad}${attachmentText(file)}`), ...(message.answers ?? []).flatMap((answer) => [`${pad}answered  ${answer.artifact} version ${answer.version} · ${answer.by.name} · ${timeLabel(answer.createdAt)}`, ...answer.text.split('\n').map((line) => `${pad}${line}`)]), ...taskLine(message), ...(reacted.length === 0 ? [] : [`${pad}${reacted.join('   ')}`])].join('\n')
}

const eventText = (event: BoardEvent) => (event.message === undefined ? `${event.type}  ${JSON.stringify(event.payload)}` : `${event.type}  #${event.message.id}  ${event.message.channel}  ${event.actor.name}: ${firstLine(event.message)}`)

const inboxText = (item: BoardInboxItem) => {
  const last = item.post ?? (item['last'] as BoardMessage)
  const first = item['first'] as BoardMessage
  const why = item.question ? `${item.question.label} waits since ${timeLabel(item.question.since)}` : item.why
  const note = [...(why ? [why] : []), ...(item.why === undefined ? [(item['reasons'] as string[]).join(', ')] : []), ...(item['unreadTask'] === null ? [] : [String(item['unreadTask'])]), ...(item['unread'] === 0 ? [] : [`${String(item['unread'])} unread`])]
  const shown = note.filter(Boolean).join(' · ')
  return `#${first.id}  ${first.channel}  ${last.author.name}: ${firstLine(last, 60)}${shown === '' ? '' : `  (${shown})`}`
}

const scheduleText = (schedule: Record<string, unknown>) => {
  const where = schedule['re'] === null ? `new thread in ${String(schedule['channel'])}` : `#${String(schedule['re'])}`
  const repeat = schedule['cron'] !== null ? `cron ${String(schedule['cron'])}` : schedule['every'] === null ? 'once' : `every ${Number(schedule['every']) / 1000}s`
  const what = schedule['run'] === null ? JSON.stringify(schedule['text']) : `runs ${String(schedule['run'])}`
  const when = schedule['state'] === 'pending' ? `next ${String(schedule['next'])}` : String(schedule['state'])
  return `${String(schedule['id'])}  ${where} · ${repeat} · ${when} · ${Number(schedule['sent']) - Number(schedule['skipped'])} sent${Number(schedule['skipped']) > 0 ? `, ${String(schedule['skipped'])} skipped` : ''} · ${what}`
}

function inputOf(text: string | undefined): Readonly<Record<string, unknown>> {
  if (text === undefined) return {}
  const parsed = (() => {
    try {
      return JSON.parse(text) as unknown
    } catch (error) {
      if (error instanceof SyntaxError) return undefined
      throw error
    }
  })()
  if (!isObject(parsed)) throw new Error(`--cli-input-json takes a JSON object of the query's fields, such as {"latest":true}, got: ${text}`)
  return parsed
}

function filtersOf(values: Values, channel: string | undefined): Record<string, unknown> {
  return {
    ...(channel === undefined ? {} : { channel }),
    ...(values.label === undefined ? {} : { label: values.label }),
    ...(values.re === undefined ? {} : { re: values.re }),
    ...(values.by === undefined ? {} : { by: values.by.at(-1) }),
    ...(values.mentions ? { mentions: 'me' } : {}),
    ...(values.text === undefined ? {} : { text: values.text }),
  }
}


const channelText = (row: BoardChannel) => {
  const last = row.lastIndex === undefined ? '' : ` · last ${timeLabel(new Date(row.lastIndex).toISOString())}`
  return row.rules === undefined ? `${row.path}  ${row.threads ?? 0} threads · ${row.messages ?? 0} messages${last}` : `${row.path}  view of ${JSON.stringify(row.rules)}${last}`
}

const channelVerbs = new Set(['list', 'create', 'rename', 'archive', 'unarchive', 'delete'])

function rulesFrom(text: string): BoardChannelRule[] {
  const parsed = (() => {
    try {
      return JSON.parse(text) as unknown
    } catch (error) {
      if (error instanceof SyntaxError) return undefined
      throw error
    }
  })()
  if (!Array.isArray(parsed)) throw new Error(`--rules takes a JSON list of rules, such as [{"channels":[],"labels":["task.blocked-by=jordan"]}], got: ${text}`)
  return parsed as BoardChannelRule[]
}

async function channels(board: Served, as: ActingAccount | null, values: Values, rest: readonly string[], out: (json: unknown, text: string) => void): Promise<number> {
  const [first, second, third] = rest
  const verb = first !== undefined && channelVerbs.has(first) ? first : first === undefined ? 'list' : undefined
  if (verb === undefined || verb === 'list') {
    const prefix = verb === undefined ? first : second
    const page = await board.channels(as, { ...(prefix === undefined ? {} : { prefix }), ...(values.after === undefined ? {} : { after: values.after }), ...(values.limit === undefined ? {} : { limit: count(values.limit, 'limit') as number }) })
    out(page, [...page.channels.map(channelText), ...(page.cursor === null ? [] : [`more: cmod board channels${prefix === undefined ? '' : ` ${prefix}`} --after ${page.cursor}`])].join('\n') || 'no channels')
    return 0
  }
  if (second === undefined) throw new Error(`cmod board channels ${verb} takes a channel path.`)
  switch (verb) {
    case 'create': {
      const made = await board.createChannel(as, second, values.rules === undefined ? {} : { rules: rulesFrom(values.rules) })
      out(made, `${made.created ? 'created' : 'exists'} ${second}`)
      return 0
    }
    case 'rename': {
      if (third === undefined) throw new Error('cmod board channels rename takes a channel path and the path to move it to.')
      out(await board.renameChannel(as, second, third), `renamed ${second} to ${third}`)
      return 0
    }
    case 'archive':
      out(await board.archiveChannel(as, second), `archived ${second}`)
      return 0
    case 'unarchive':
      out(await board.unarchiveChannel(as, second), `unarchived ${second}`)
      return 0
    default:
      out(await board.deleteChannel(as, second), `deleted ${second}`)
      return 0
  }
}

function unreachedLines(page: unknown): string[] {
  const unreached = typeof page === 'object' && page !== null ? (page as { readonly unreached?: unknown }).unreached : undefined
  return Array.isArray(unreached) ? (unreached as readonly BoardUnreached[]).map(({ device, asOf }) => (asOf === null ? `${device} unreached` : `${device} unreached, as of ${asOf}`)) : []
}

async function named(name: string): Promise<{ readonly board: Served; readonly close: () => Promise<void> }> {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) throw new Error(`--board takes a name of lowercase letters, digits, - and _, got: ${name}`)
  const folder = join(storeFolder(process.env), 'boards', name)
  await mkdir(folder, { recursive: true })
  const store = openStore(join(folder, 'cmod.sqlite'))
  const served = openBoard({
    store: folder,
    database: store.create({ name: boardDatabase, isReplicated: false }),
    device: Promise.resolve(createHash('sha256').update(name).digest('hex').slice(0, 32)),
    now: Date.now,
    after: (ms, run) => void setTimeout(run, ms).unref(),
    report: (error) => process.stderr.write(`cmod board: ${error instanceof Error ? error.message : String(error)}\n`),
    sessions: { titleOf: () => undefined, folderOf: async () => undefined, wake: async () => undefined, holds: async () => false, forbids: async () => null },
  })
  await served.opened
  return { board: served.implementation as unknown as Served, close: async () => (await served.close(), store.close()) }
}

const taskVerbs = new Set(['list', 'create', 'claim', 'renew', 'release', 'complete', 'fail', 'block', 'unblock', 'cancel', 'reopen', 'assign'])

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options })
  const [command, ...given] = positionals
  const rest = command === 'tasks' && given.length === 1 && !taskVerbs.has(given[0] as string) ? ['list', ...given] : given
  if (command === undefined || command === 'help') {
    process.stdout.write(`${help}\n`)
    return 0
  }
  if (values.as !== undefined && namedAccountOf(values.as) === undefined) throw new Error(`--as takes a test user or an app, such as test+probe or app+herdr, not ${values.as}.`)
  const as = values.as === undefined ? (commandAccount() ?? null) : { account: values.as }
  const boardName = values.board ?? (process.env['CMOD_BOARD'] || undefined)
  if (boardName !== undefined) {
    if (values.store !== undefined) throw new Error('--board names a Board of its own and --store reads another computer\'s: give one.')
    const own = await named(boardName)
    try {
      return await reading(own.board)
    } finally {
      await own.close()
    }
  }
  if (values.store !== undefined) {
    const [verb] = rest
    const named = command === 'tasks' || command === 'inbox' ? `${command} ${verb ?? ''}`.trim() : command
    const isRead = command === 'read' || command === 'schedules' || (command === 'tasks' && (verb === undefined || verb === 'list')) || (command === 'inbox' && verb === undefined)
    if (!isRead) throw new Error(`--store reads a Board's files, so ${named} takes no --store.`)
    if (values.device === undefined) throw new Error("--store reads another computer's Board, so name that computer with --device <id>.")
    const { close, ...read } = await readBoard({ store: resolve(values.store), device: values.device })
    try {
      return await reading(read as Served)
    } finally {
      await close()
    }
  }
  return withScript('board', process.cwd(), (script) => reading(script.serve(boardInterface) as Served))

  async function reading(board: Served): Promise<number> {
    const out = (json: unknown, text: string) => process.stdout.write(values.json ? `${JSON.stringify(json)}\n` : `${[text, ...unreachedLines(json)].join('\n')}\n`)
    const given = inputOf(values['cli-input-json'])
    if (given['fields'] !== undefined && !values.json) throw new Error('fields shapes the JSON answer: add --json.')
    const [first, second, third] = rest
    switch (command) {
      case 'read': {
        if (first !== undefined && isId(first)) {
          const thread = await board.thread(as, first, { ...given, ...(values.limit === undefined ? {} : { limit: count(values.limit, 'limit') as number }) })
          out(thread, threadText(thread))
          const printed = new Set([thread.message, ...thread.replies].map((message) => message.id))
          const unread = (thread.unread ?? []).filter((id) => printed.has(id))
          const isApp = as !== null && namedAccountOf(as.account)?.kind === 'app'
          if (unread.length > 0 && values.store === undefined && !isApp) await board.inboxMarkPosts(as, unread)
          return 0
        }
        const page = await board.threads(as, { ...given, ...filtersOf(values, first), ...(values.limit === undefined ? {} : { limit: count(values.limit, 'limit') as number }), ...(values.before === undefined ? {} : { before: values.before }) })
        const lines = page.threads.map(({ message, replies, last }) => [`#${message.id}  ${message.channel}  ${message.author.name} · ${timeLabel(message.createdAt)}${labelText(message)}`, `      ${firstLine(message)}`, ...(last === null ? [] : [`      ${replies} ${replies === 1 ? 'reply' : 'replies'} · last #${last.id} ${last.author.name} · ${timeLabel(last.createdAt)}`])].join('\n'))
        out(page, [...(page.near === undefined ? [] : [`Also found: ${page.near.join(', ')}`]), ...lines, ...(page.older === null ? [] : [`older: cmod board read${first === undefined ? '' : ` ${first}`} --before ${page.older}`])].join('\n') || 'no threads')
        return 0
      }
      case 'post':
      case 'reply': {
        if (first === undefined) throw new Error(`cmod board ${command} takes ${command === 'post' ? 'a channel' : 'the id of a message in the thread'}.`)
        const text = (await textOf(second, values.file, true)) as string
        const input = { text, ...(await uploaded(board, as, values.attach)), ...(await labelsOf(values.label).then((labels) => (labels === undefined ? {} : { labels }))), ...(values['no-sync'] ? { noSync: true } : {}), id: values['idempotency-key'] ?? randomUUID(), ...(values.after === undefined ? {} : { after: values.after }) }
        const message = await retriedAfterDeadline(() => (command === 'post' ? board.post(as, first, input) : board.reply(as, first, input)))
        out(message, `#${message.id}`)
        return 0
      }
      case 'upload': {
        if (first === undefined) throw new Error('cmod board upload takes the path of a file.')
        const { attachments = [] } = await uploaded(board, as, [first])
        const [file] = attachments as [BoardAttachment]
        out(file, attachmentText(file))
        return 0
      }
      case 'download': {
        if (first === undefined) throw new Error("cmod board download takes an attachment's id, as cmod board read shows it after file.")
        const file = await board.download(as, first.replace(/^attachment:/, ''))
        const path = await saved(file, second)
        if (path !== '-') out({ ...file, data: undefined, path }, `${file.name}  ${path}`)
        return 0
      }
      case 'edit': {
        if (first === undefined) throw new Error('cmod board edit takes the id of the message.')
        const text = (await textOf(second, values.file, true)) as string
        out(await board.edit(as, first, text, values['if-revision'] === undefined ? {} : { revision: Number(values['if-revision']) }), `edited #${first}`)
        return 0
      }
      case 'versions': {
        if (first === undefined) throw new Error('cmod board versions takes the id of a message.')
        const versions = await board.versions(first)
        out(versions, versions.map((each, at) => `${at + 1}  ${each.author.name} · ${timeLabel(each.at)}${at === versions.length - 1 ? ' · current' : ''}\n${each.text.split('\n').map((line) => `   ${line}`).join('\n')}`).join('\n') || `#${first} was deleted, so it has no versions.`)
        return 0
      }
      case 'move': {
        if (first === undefined || second === undefined) throw new Error('cmod board move takes a thread id and a channel.')
        const moved = await board.move(as, first, second)
        out(moved, `moved #${moved.id} to ${moved.channel}`)
        return 0
      }
      case 'delete': {
        if (first === undefined) throw new Error('cmod board delete takes the id of the message.')
        out(await board.delete(as, first), `deleted #${first}`)
        return 0
      }
      case 'react': {
        if (first === undefined || second === undefined) throw new Error('cmod board react takes a message id and an emoji.')
        out(await board.react(as, first, second, { remove: values.remove }), `${values.remove ? 'removed' : 'reacted'} ${second} on #${first}`)
        return 0
      }
      case 'label': {
        if (first === undefined) throw new Error('cmod board label takes the id of the message.')
        const set = await labelsOf(rest.slice(1))
        const conditions = { ...(await labelsOf(values.if)), ...Object.fromEntries((values['if-unset'] ?? []).map((key) => [key, null])) }
        out(await board.label(as, first, { ...(set === undefined ? {} : { set }), ...(values.unset === undefined ? {} : { unset: values.unset }), ...(Object.keys(conditions).length === 0 ? {} : { if: conditions }) }), `labeled #${first}`)
        return 0
      }
      case 'schedule': {
        if (first === 'cancel' || first === 'pause' || first === 'resume') {
          if (second === undefined) throw new Error(`cmod board schedule ${first} takes the schedule's id, as cmod board schedules shows it.`)
          const changed = first === 'cancel' ? (await board.cancelSchedule(as, second)).schedule : first === 'pause' ? await board.pauseSchedule(as, second) : await board.resumeSchedule(as, second)
          out(changed, scheduleText(changed))
          return 0
        }
        if (first === 'edit') {
          if (second === undefined) throw new Error("cmod board schedule edit takes the schedule's id, as cmod board schedules shows it.")
          const text = values.file === undefined && third === undefined ? undefined : await textOf(third, values.file, true)
          const changes = { ...(text === undefined ? {} : { text }), ...Object.fromEntries((['in', 'at', 'every', 'cron'] as const).flatMap((key) => (values[key] === undefined ? [] : [[key, values[key]]]))) }
          const edited = await board.editSchedule(as, second, changes)
          out(edited, scheduleText(edited))
          return 0
        }
        if (first === undefined) throw new Error('cmod board schedule takes a channel, or a message id to reply in its thread.')
        const text = values.run === undefined ? await textOf(second, values.file, true) : undefined
        const input = {
          ...(text === undefined ? {} : { text }),
          ...(values.run === undefined ? {} : { run: values.run, folder: resolve(values.folder ?? process.cwd()) }),
          ...Object.fromEntries((['in', 'at', 'every', 'cron', 'until', 'for'] as const).flatMap((key) => (values[key] === undefined ? [] : [[key, values[key]]]))),
          ...(values.times === undefined ? {} : { times: count(values.times, 'times') as number }),
          ...(await labelsOf(values.label).then((labels) => (labels === undefined ? {} : { labels }))),
          ...(values['no-sync'] ? { noSync: true } : {}),
          ...(await uploaded(board, as, values.attach)),
        }
        const made = await board.schedule(as, isId(first) ? { re: first } : first, input)
        out(made, scheduleText(made))
        return 0
      }
      case 'schedules': {
        const listed = await board.schedules(as, { ...given, ...(first === undefined ? {} : { re: first }), ...(values.channel === undefined ? {} : { channel: values.channel }), ...(values.all ? { all: true } : {}) })
        out(listed, listed.map(scheduleText).join('\n') || (values.all ? 'no schedules' : 'no pending schedules'))
        return 0
      }
      case 'profile': {
        if (values.name === undefined) throw new Error('cmod board profile takes --name <name>.')
        const named = await board.profile(as, { name: values.name })
        out(named, `named ${named.name}`)
        return 0
      }
      case 'accounts':
        return accounts(board, as, values, rest, out)
      case 'channels':
        return channels(board, as, values, rest, out)
      case 'tasks':
        return tasks(board, as, values, rest, out, given)
      case 'inbox':
        return inbox(board, as, values, rest, out, given)
      case 'tail': {
        let cursor: string | undefined
        const last = count(values.last, 'last')
        for (let isFirst = true; ; isFirst = false) {
          const page = await board.poll(as, { ...filtersOf(values, first), ...(values.all ? { all: true } : {}), ...(isFirst && last !== undefined ? { last } : cursor === undefined ? {} : { after: cursor }), wait: 25 })
          for (const event of page.events) out(event, eventText(event))
          cursor = page.cursor
        }
      }
      case 'wait': {
        const until = Date.now() + (seconds(values.timeout, 'timeout') ?? 600) * 1000
        let cursor = values.after
        while (Date.now() < until) {
          const page = await board.poll(as, { ...filtersOf(values, first), ...(cursor === undefined ? {} : { after: cursor }), wait: Math.max(1, Math.min(25, Math.ceil((until - Date.now()) / 1000))) })
          cursor = page.cursor
          const [event] = page.events
          if (event !== undefined) {
            out(event, `${eventText(event)}\ncursor ${page.cursor}`)
            return 0
          }
        }
        process.stderr.write('Nothing matched in time.\n')
        return 1
      }
      default:
        throw new Error(`cmod board has no command ${command}.\n\n${help}`)
    }
  }
}

const taskRow = (message: BoardMessage) => {
  const task = message.task as Record<string, unknown>
  const held = heldFor(task)
  return `#${message.id}  ${String(task['state']).padEnd(9)} ${message.channel}  ${firstLine(message, 60)}${held === undefined ? '' : ` · ${held}`}`
}

async function tasks(board: Served, as: ActingAccount | null, values: Values, rest: readonly string[], out: (json: unknown, text: string) => void, given: Readonly<Record<string, unknown>>): Promise<number> {
  const [verb, first, ...more] = rest
  switch (verb) {
    case undefined:
    case 'list': {
      const channel = verb === 'list' ? first : undefined
      const page = await board.tasksList(as, { ...given, ...(channel === undefined ? {} : { channel }), ...(values.state === undefined ? {} : { state: values.state }), ...(values.label === undefined ? {} : { label: values.label }), ...(values.for === undefined ? {} : { for: values.for }), ...(values['blocked-by'] === undefined ? {} : { blockedBy: values['blocked-by'].map(blockerNamed) }), ...(values.after === undefined ? {} : { cursor: values.after }), ...(values.limit === undefined ? {} : { limit: count(values.limit, 'limit') as number }) })
      out(page, values.json ? '' : page.tasks.map(taskRow).join('\n') || 'no tasks')
      return 0
    }
    case 'create': {
      if (first === undefined) throw new Error('cmod board tasks create takes a channel, or the id of a thread to make a task of.')
      const isThread = isId(first)
      const text = isThread ? undefined : await textOf(more[0], values.file, true)
      const key = values['idempotency-key'] ?? randomUUID()
      const labels = await labelsOf(values.label)
      const made = await retriedAfterDeadline(async () => board.tasksCreate(as, isThread ? { re: first } : first, {
        ...(text === undefined ? {} : { text }),
        ...(labels === undefined ? {} : { labels }),
        ...(values.needs === undefined ? {} : { needs: values.needs }),
        ...(values['blocked-by'] === undefined ? {} : { blockedBy: values['blocked-by'].map(blockerNamed) }),
        ...(values.for === undefined ? {} : { for: values.for }),
        ...(values.claim ? { claim: true, ...(values.lease === undefined ? {} : { lease: seconds(values.lease, 'lease') as number }) } : {}),
        id: key,
        ...(await uploaded(board, as, values.attach)),
      }))
      if (made.claim !== undefined) await keepClaim(made.claim)
      out(made, `#${made.task.id}${made.claim === undefined ? '' : `  yours until ${made.claim.until}`}`)
      return 0
    }
    case 'claim': {
      const lease = seconds(values.lease, 'lease')
      const target = values.ready !== undefined ? { channel: values.ready, ...(values.label === undefined ? {} : { label: values.label }), ...(values.from === undefined ? {} : { from: values.from }), ...(values.wait === undefined ? {} : { wait: seconds(values.wait, 'wait') as number }), ...(lease === undefined ? {} : { lease }) } : first
      if (target === undefined) throw new Error("cmod board tasks claim takes a task's id, or --ready <channel>.")
      const claim = await board.tasksClaim(as, target, lease === undefined ? {} : { lease })
      if (claim === null) {
        out(null, 'no task is ready')
        return 1
      }
      await keepClaim(claim)
      out(claim, `#${claim.task.id}  yours until ${claim.until}  ${firstLine(claim.task, 52)}`)
      return 0
    }
    case 'renew': {
      if (first === undefined) throw new Error("cmod board tasks renew takes the task's id.")
      const claim = await board.tasksRenew(as, first, await heldClaim(first), seconds(values.lease, 'lease'))
      if (claim !== null) await keepClaim(claim)
      out(claim, claim === null ? `#${first} is no longer yours` : `#${first}  yours until ${claim.until}`)
      return 0
    }
    case 'release': {
      if (first === undefined) throw new Error("cmod board tasks release takes the task's id.")
      await board.tasksRelease(as, first, await heldClaim(first))
      await dropClaim(first)
      out(null, `released #${first}`)
      return 0
    }
    case 'complete':
    case 'fail': {
      if (first === undefined) throw new Error(`cmod board tasks ${verb} takes the task's id.`)
      const note = more.join(' ')
      if (verb === 'fail' && note === '') throw new Error('cmod board tasks fail takes a reason.')
      const done = verb === 'complete' ? await board.tasksComplete(as, first, await claimedNow(board, as, first), note === '' ? undefined : note) : await board.tasksFail(as, first, await heldClaim(first), note)
      await dropClaim(first)
      out(done, `${verb === 'complete' ? 'completed' : 'failed'} #${first}`)
      return 0
    }
    case 'block': {
      const reason = more.join(' ')
      const by = blockersOf(values)
      if (by.length > 0) {
        if (first === undefined || reason !== '') throw new Error("cmod board tasks block --by takes the task's id and no reason. Write the reason as a post in its thread.")
        const claim = await claimOf(first)
        const blocked = await board.tasksBlockedBy(as, first, { by, ...(claim === undefined ? {} : { proof: claim }) })
        if (claim !== undefined) await dropClaim(first)
        out(blocked, taskLine(blocked).map((line) => line.trim()).join('\n'))
        return 0
      }
      if (first === undefined || reason === '') throw new Error("cmod board tasks block takes the task's id and a reason.")
      const proof = await claimOf(first)
      const held = await board.tasksBlock(as, first, reason, { ...(values.kind === undefined ? {} : { kind: values.kind }), ...(values.message === undefined ? {} : { message: values.message }), ...(proof === undefined ? {} : { proof }) })
      if (proof !== undefined) await dropClaim(first)
      out(held, `blocked #${first}`)
      return 0
    }
    case 'unblock': {
      if (first === undefined) throw new Error("cmod board tasks unblock takes the task's id.")
      const by = blockersOf(values)
      out(await board.tasksUnblock(as, first, by.length === 0 ? undefined : { by }), `unblocked #${first}`)
      return 0
    }
    case 'cancel': {
      const reason = more.join(' ')
      if (first === undefined) throw new Error("cmod board tasks cancel takes the thread's id.")
      out(await board.tasksCancel(as, first, reason === '' ? undefined : reason), `canceled #${first}`)
      return 0
    }
    case 'reopen': {
      const reason = more.join(' ')
      if (first === undefined) throw new Error("cmod board tasks reopen takes the thread's id.")
      out(await board.tasksReopen(as, first, reason === '' ? undefined : reason), `reopened #${first}`)
      return 0
    }
    case 'assign': {
      const [profile] = more
      if (first === undefined || (profile === undefined) === !values.pool) throw new Error("cmod board tasks assign takes the task's id and a profile, or --pool.")
      out(await board.tasksAssign(as, first, values.pool ? null : (profile as string)), values.pool ? `#${first} is anyone's` : `#${first} is for ${profile as string}`)
      return 0
    }
    default:
      throw new Error(`cmod board tasks has no command ${verb}.\n\n${help}`)
  }
}

async function inbox(board: Served, as: ActingAccount | null, values: Values, rest: readonly string[], out: (json: unknown, text: string) => void, given: Readonly<Record<string, unknown>>): Promise<number> {
  const [verb, first] = rest
  switch (verb) {
    case undefined: {
      const page = await board.inboxItems(as, { ...given, ...(values.unread ? { unread: true } : {}), ...(values.read ? { read: true } : {}), ...(values.snoozed ? { snoozed: true } : {}), ...(values.cleared ? { cleared: true } : {}), ...(values.saved ? { saved: true } : {}), ...(values.label === undefined ? {} : { label: values.label }), ...(values.before === undefined ? {} : { before: values.before }), ...(values.limit === undefined ? {} : { limit: count(values.limit, 'limit') as number }) })
      const waiting = values.unread && !values.json && page.items.length === 0 ? (await board.tasksList(as, { ...given, mine: true, state: 'ready', label: ['stage=triage'] })).tasks : []
      const triage = waiting.length === 0 ? [] : [`${waiting.length === 1 ? '1 thread of yours waits' : `${waiting.length} threads of yours wait`} at triage:`, ...waiting.map(taskRow)]
      out(page, values.json ? '' : [...page.items.map(inboxText), ...(page.older === null ? [] : [`older: cmod board inbox --before ${page.older}`])].join('\n') || ['nothing reached you', ...triage].join('\n'))
      return 0
    }
    case 'mark':
      if (values.all) {
        const { marked } = await board.inboxMarkAll(as)
        out({ marked }, `read ${marked} items`)
        return 0
      }
      if (first === undefined) throw new Error('cmod board inbox mark takes a message id, or --all.')
      out(await board.inboxMark(as, first, { unread: values.unread }), `${values.unread ? 'unread' : 'read'} #${first}`)
      return 0
    case 'snooze':
    case 'unsnooze': {
      if (first === undefined) throw new Error(`cmod board inbox ${verb} takes a message id.`)
      if (verb === 'snooze' && values.until === undefined) throw new Error('cmod board inbox snooze takes --until <time|duration>.')
      out(await board.inboxSnooze(as, first, verb === 'snooze' ? timeOrIn(values.until as string) : null), `${verb}d #${first}`)
      return 0
    }
    case 'done':
      if (first === undefined) throw new Error('cmod board inbox done takes a message id.')
      out(await board.inboxDone(as, first), `done #${first}`)
      return 0
    case 'save':
    case 'unsave':
      if (first === undefined) throw new Error(`cmod board inbox ${verb} takes a message id.`)
      out(verb === 'save' ? await board.inboxSave(as, first) : await board.inboxUnsave(as, first), `${verb}d #${first}`)
      return 0
    case 'settings': {
      const settings = await board.inboxSettings(as)
      out(settings, [`paused: ${settings.paused ?? 'no'}`, ...Object.entries(settings.levels).map(([channel, level]) => `${channel}: ${level}`), ...Object.entries(settings.threads).map(([thread, level]) => `#${thread}: ${level}`)].join('\n'))
      return 0
    }
    case 'follow':
      if (first === undefined) throw new Error('cmod board inbox follow takes a channel, a path prefix such as www/, or a message id.')
      out(await board.inboxFollow(as, first), `following ${first}`)
      return 0
    case 'unfollow':
      if (first === undefined) throw new Error('cmod board inbox unfollow takes a message id.')
      out(await board.inboxUnfollow(as, first), `unfollowed ${first}`)
      return 0
    case 'catch-up': {
      const { item, left } = await board.inboxCatchUp(as, { keep: values.keep })
      out({ item, left }, item === null ? 'caught up' : `${inboxText(item)}\n${left} more`)
      return 0
    }
    case 'pause':
    case 'resume': {
      if (verb === 'pause' && values.until === undefined) throw new Error('cmod board inbox pause takes --until <time|duration>.')
      const until = verb === 'pause' ? timeOrIn(values.until as string) : null
      out(await board.inboxPause(as, until), until === null ? 'resumed' : `paused until ${until}`)
      return 0
    }
    case 'level': {
      const level = rest[2]
      if (first === undefined || level === undefined) throw new Error('cmod board inbox level takes a channel and all, mentions, or mute, or a thread id and all, mentions, or nothing.')
      out(await board.inboxLevel(as, first, level), `${first}: ${level}`)
      return 0
    }
    case 'restore-follows': {
      const { restored } = await board.inboxRestoreFollows(as)
      out({ restored }, `restored ${restored} follows`)
      return 0
    }
    default:
      throw new Error(`cmod board inbox has no command ${verb}.\n\n${help}`)
  }
}
