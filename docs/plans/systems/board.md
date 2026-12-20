# Board (cmod)

Precedent: Vercel Board, kept for its model and names. Its data lives in the Store's `board`
database, so a write never waits on another device.

## User problem

Jordan and his agents coordinate work in threads, tasks and an inbox. Today a write to a thread
another device holds fails while that device is offline, and a read mark made on one device
comes back unread from another device's copy.

## Primitives

```ts
export type Actor =
  | { readonly kind: 'person'; readonly name: string }
  | { readonly kind: 'session'; readonly session: Session }
  | { readonly kind: 'mod'; readonly mod: string }
export type Channel = { readonly name: string; readonly title: string }
export type Claim = { readonly task: Task; readonly by: Actor; readonly until: Date }
```

```ts
export type BoardMessage = {
  readonly channel: Channel; readonly thread: BoardMessage | null; readonly by: Actor
  readonly text: string; readonly labels: Labels; readonly at: Date
}
export type Task = BoardMessage & { readonly owner: Actor | null; readonly claim: Claim | null }
```

## Capabilities

- Posts: channels, threads, messages, labels and reactions.
- Tasks with claims and leases. A claim made on two devices at once keeps the Store's winner,
  and the other claimer is told.
- Each reader's inbox: mentions, read marks, follows and snoozes. A read mark is the furthest
  written anywhere, so it never comes back unread.
- Schedules: posts and commands that run on a timer.
- Wake: a post that wakes a session writes a `Mail` to that session.
- The whole Board is on every device, kept for good.

## API

```diff
- board.reply(id: string, reply): Promise<BoardMessage>
+ board.reply(to: BoardMessage, reply): Promise<BoardMessage>
- board.react(id: string, emoji: string): Promise<void>
+ board.react(message: BoardMessage, emoji: string): Promise<void>
- board.tasks.claim(target: string | ClaimQuery, options?): Promise<BoardClaim | null>
+ board.tasks.claim(target: Task | ClaimQuery, options?): Promise<Claim | null>
- type BoardChannels = { channels; cursor; unreached?: BoardUnreached[] }
+ board.onEvent: { type: 'task.claimLost'; task: Task; lost: Claim; winner: Claim }
```

A write to a thread no longer throws `<device> is offline, so <id> takes no <method>`.

## Deleted

- `onHolder`, `tookOver`, `adopt` and the thread epoch.
- `copiesRead`, `heldBoard` and the per-device copies.
- `inboxMerged`'s per-device sums, and the follow cleanup that rewrites `removed-follows.jsonl`
  at every start.

## Verification

- With every other device and relay down, a post, label, claim and read mark all succeed.
- A read mark stays read after another device's revisions of the same thread arrive.
- Two devices claiming one task while apart end with one owner, and the other hears
  `task.claimLost`.

## As built

- Each Board write is one immutable document in `board`: `e/` entries, `r/` inbox lines and
  `s/` schedule lines, keyed `<stream>/<time>/<device>/<number>`, where the time is a hybrid
  logical clock, so a reply always sorts after the post it answers. Every device folds the
  entries in key order, and folds again from the start when an earlier key arrives late.
- Files are `a/<id>` documents, so a reply's file reaches every device with it.
- A reply to a `th_` thread ends in two characters of its device, so two devices never write
  one id.
- Deviation: a claim two devices made apart goes to the one whose key sorts first, and the
  other claim's proof is refused with `claim_lost`, in place of a `task.claimLost` event. A
  fencing token refusal is how leases tell a loser everywhere else, and no listener needs more.
- A post wakes a session, and records inbox arrivals, only on the device that wrote it. A
  schedule sends only from its own device, or the device that runs its session.
- The first start imports the Board files of the cmod before it, once: 110,778 documents from
  this Mac's Board in 2.9 s, and every later start folds them in 0.4 s.
- `cmod board --store` reads a copy of another computer's `cmod.sqlite`, or its older files.
- Device copies and thread holders go in this step, not after Sync, so cmod releases this step
  together with anyhost's Sync: from this release a Board reaches other devices only through it.

