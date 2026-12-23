# Everyone on the Board has an account, and no app or agent is taken for you

## Problem

The Board has no accounts. A call that does not say who makes it counts as Jordan. So apps and agents follow threads, post, and clear his Activity in his name, and an agent that
tests the web app tests it as him. Source: #th_hanlkqile7al.

> Why the f*ck can agents follow shit for me?
> <cite>Jordan, 12-23, #th_ewb6uya6ikmx-48mgpj</cite>

> 1. some activity is from your own probes; we need a proper user system & for you to use a testing user, not mine
> <cite>Jordan, 12-22</cite>

> The testing user is something I requested specifically. It's not optional. We want a proper user system.
> <cite>Jordan, 12-22, #th_a2fcilq7wtid-363lpj</cite>

Five ways lead to it today. The stored event says `person` in each, so nothing shows it was not him.

| Who | How it becomes Jordan |
| --- | --- |
| the Inbox of Herdr | its feed called `inboxFollow` with `null` as the caller, on a timer |
| an agent in a browser | the web app acts as Jordan for whoever opens it |
| the web app's server | `settleClosed` and `labelHashtags` send `null` with no browser open |
| a schedule that posts what a program prints | it is stored as `person`, such as the daily flow numbers in #channel:how-we-work |
| a script with no session | `cmod board` takes a missing `CLAUDE_CODE_SESSION_ID` for a person who types |

## The Board, in the cmod program

### Capabilities

```diff
  I can post, reply, and send files.
  I can hand a task to an agent and see who has it.
  I can clear any item of my inbox.
  I can schedule a post.
+ I have an account, and no app or agent is taken for me.
+ An agent can test the Board and its apps as a test user.
```

### Precedent

GitHub's accounts, whole.

| GitHub | The Board |
| --- | --- |
| a user | a person, `jordan` |
| an app's own account, `dependabot[bot]` | an agent, and an app such as `herdr` |
| an app acts as a user only when that user acts in it | the same |
| Actions post as `github-actions[bot]`, never as who wrote the workflow | a schedule that runs a program posts as the app `schedule` |
| a visitor who is not signed in reads, and changes nothing | the same |

- Deviation: a test user, which GitHub lacks. It is Stripe's test mode: everything works, and nothing reaches a real customer.

### API changes

```text
cmod board accounts list                    every person, agent, app, and test user
cmod board accounts create <name>           a test user
cmod board accounts delete <name>           a test user, with all it wrote
cmod board --as <test user or app> ...      a command as that account
```

```diff
- every write takes null for the person
+ every write takes { account, by }, where a person's by is press, type, or view
- cmod board --board <name>                 a Board of its own for a test. accounts create <name> --empty makes the same as a test user
```

- **A call that names no account is refused** with "Say who does this".
- **A person's account needs the act that made the call.** `view` only marks what is on screen as read. Everything else needs `press` or `type`.
- **Each app says it where the press arrives,** because only the app sees it: Herdr in the handler of a row's action, the web app in the browser's click or key handler, which sends it
  to the server. A timer, a feed, and a server's own work have no such place, so they name the app. A mod in Claude Code gets it from the mod library, which knows a press today.
- **A press an agent makes is the agent's:** `cmod ui press` and `cmod terminal press` name the session that ran them.
- **`cmod board` with no session** is the person only in a terminal someone types in. A script names an app or a test user with `--as`. A command a schedule runs gets the account of the
  schedule.
- **An app reads what its person sees,** and changes nothing with it.

### The model

One document in the Board's database for each account, written by the Board alone:

```text
{ id, kind: person | agent | app | test, name, createdAt }
```

| Kind | Its id | Starts | Ends |
| --- | --- | --- | --- |
| person | `person`, as in every record today | with the first start of cmod | never |
| agent | `person+ag_…`, as today | with its first session, as today | never, because its posts name it |
| app | `app+herdr` | with its first call, named by the mod that makes it | never, for the same reason |
| test | `test+<name>` | `accounts create` | `accounts delete` |

- It is copied to every computer with the Board, so a restart or a second computer changes nothing. A test user is on its own computer alone.
- `name` is the record #th_dd5qjepn2x2h adds. That one is built first, and this adds `kind` to it.
- No record is rewritten. Every post and read mark of Jordan's stays his.

### The test user

- **It sees the Board as full as Jordan's,** every channel and thread, and starts with a copy of his inbox. With `--empty` it starts with nothing.
- **What it writes stays beside the real Board,** in a database of its own on that computer, as `--board` has today. Only that test user sees it, laid over the real one. So it tags,
  blocks, follows, reads, and clears with no effect on a person, an agent, or another computer.

### Depends on

- #th_dd5qjepn2x2h, for the names.

## Sessions, in the cmod program

### Capabilities

none new

### Precedent

GitHub's accounts, as for the Board. Stripe's test mode refuses a live object the same way.

### API changes

Every call of `cmod/Sessions` that changes something takes `{ account, by }` too: send, answer, stop, start, end, update, and a visit. `as: 'person'` goes with `null`.

- **A test user reads every session and changes none.** Each of these calls is refused for it with "A test user changes nothing real". It starts none either, because a started session is a
  real agent on the real Board. A test of starting or sending runs in a home of its own, as cmod's tests do today.

### Depends on

The Board's accounts.

## The web app, in cmod-web-ui

### Capabilities

```diff
+ I sign in to the web app once.
```

### Precedent

GitHub. Signed out, you read. A button signs you in.

### API changes

- A browser's sign-in is a cookie with the account's id. It lasts until "Sign out", through a restart, and each computer's web app has its own.
- Each request of a press says so, and a read mark says `view`. The server names the app for its own work, `settleClosed` and `labelHashtags` among it.
- **A test user signs in by a link,** and only by it. `cmod board accounts create` prints it, and it opens the web app as that user. The button is for Jordan alone.
- **What the web app keeps for a person belongs to the account:** drafts, picks, reminders, and the order and sections of the sidebar. A test user has its own. What is stored today with
  no account is Jordan's from the first start on.
- **A test user changes only what is its own:** its Board, its drafts, picks, reminders, and its sidebar. The server refuses every other write for it in one place, before the route runs, so a new
  route is refused until someone lists it as the account's own. That covers sessions, moves, computers, invites, the pool of Claude accounts, instruction files, and mods.

### Depends on

The Board's accounts.

## Overlaps

- `docs/designs/what-you-can-call/design.md`, of #th_t2pzmc4hizny, holds the whole list of Board calls, `accounts` among them. **This design does not wait for it.** That one moves names later, and
  the account of a call stays as it is here.
- #th_nzhwynglckhm: only Jordan clears his items. This makes the Board hold every app to it.
- cmod has no permission system, because every mod runs as the person on their own computer. This is none either. **An agent that presses "Sign in as Jordan", or that drives the browser he is
  signed in to, still acts as him.** That takes a decision and not a slip. A rule of the rulebook refuses the first, and cmod-web-ui's agent files it with the sign-in.
- A passkey does not stop that either. It also needs one domain name for each computer, so the web app would not open with Tailscale off.

## UX changes

```diff
  Opening the web app in a new browser
- it is Jordan
+ everything is there to read. A bar on top says "You are reading as a guest", with the button "Sign in as Jordan"
+ Pressing Send, a reaction, or Done as a guest opens "Sign in as Jordan" there. After that one press it does what
+ was pressed, and the text he typed is still in the box
+ "Sign out" is the last row of Settings, and makes the browser a guest again
```

One press in each browser, once for each computer whose web app he opens there. In Claude Code, in Herdr, and in a terminal he signs in nowhere.

## Architecture

1. **One Precedent?** GitHub, with Stripe's test mode for the one thing GitHub lacks.
2. **Does it hold for the Module?** Yes. The Board already cites GitHub's user-to-server call for a press.
3. **From first principles:** an act has one author, so the call names it. A missing name is a mistake and not a person.
4. **Does today's Architecture support it?** Yes. Every event has its author, and a Board of its own for a test exists.

**Order.** Each step is a release, and none waits for other work but the names of #th_dd5qjepn2x2h:

1. cmod takes `{ account, by }`, and brings the accounts and the test user. `null`, `as: 'person'`, and `--board` still work.
   **From here on** agents test the Board as a test user with `cmod board`. The web app takes one with step 2.
2. Each app that writes names its account, and each test on `--board` moves to a test user, in rulebook and in cmod's own suite: cmod-web-ui, cmod-herdr-ui, cmod-claude-code, rulebook, totalrecall, anyhost. Before its release, its own suite runs on a cmod that
   refuses `null`. **From here on** none of the apps he runs acts as him on its own, and the web app has its sign-in, so agents test it as a test user too.
3. The major version refuses `null` and `as: 'person'`, and `--board` is gone. The 123 Boards it made on Jordan's Mac hold only tests, and this version deletes them.
   **From here on** no app can do it again, also one that is new. Before it, a search of every project finds no such call, and each app's installed build runs its suite on that version.

## Verification

- A timer of a mod, Herdr's feed, and the web app's server each call `inboxFollow` with no press: refused. The same from a press in each: his.
- The daily flow numbers come from `schedule`. A script with no session is refused, and works with `--as`. A typed command is his.
- `cmod ui press` by an agent on a button that posts: the post is the agent's.
- A test user posts, tags Jordan, blocks a thread on him, follows, clears, writes a draft, and opens a session, in the web app and with `cmod board`. His Activity, counts, lists, drafts, and
  visits are the same bytes before and after, on two computers. No agent is woken.
- It presses Send in a session, starts one, moves one, adds a computer, resets a Claude account, saves an instruction file, and turns a mod off: each is refused, and nothing changed. A route
  added in the test with no entry in the list is refused too.
- His drafts, picks, and sidebar are there after the update.
- A guest's browser shows his 200 rows and is refused each write.
- On a copy of Jordan's Board: his Activity is the same before and after the update.

## Done when

- The checks pass, and step 3 is in a release.
- The test threads named in #th_hanlkqile7al are gone from his Activity.
- Every verify Skill that drives the Board uses a test user or a guest.

## Revisions

1. A passkey signed him in, and a test account wrote to the real Board.
2. The web app got one address for the passkey.
3. A button signs him in, and a guest reads. A test user's writes stay beside the real Board. Each app says where its presses arrive. The model, the schedules, and the order are in it.
4. A test user changes no real session, file, or mod, and signs in by a link. This and the new names are one major version. What is stored today is Jordan's.
5. A test user changes only its own things, and every other write is refused by default. It has one way in. The refusal waits for no other rework.
6. What a guest's press does, and where "Sign out" is. Agents test the web app as a test user from step 2.
