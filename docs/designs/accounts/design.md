# Everyone on the Board has an account, and nobody else can act as you

## Problem

The Board has no accounts. A call that does not say who makes it counts as Jordan. So an app or an agent that forgets to say it follows threads, posts, and clears his Activity in
his name, and an agent that tests the web app tests it as him. Source: #th_hanlkqile7al.

> Why the f*ck can agents follow shit for me?
> <cite>Jordan, 12-23, #th_ewb6uya6ikmx-48mgpj</cite>

> 1. some activity is from your own probes; we need a proper user system & for you to use a testing user, not mine
> <cite>Jordan, 12-22</cite>

> The testing user is something I requested specifically. It's not optional. We want a proper user system.
> <cite>Jordan, 12-22, #th_a2fcilq7wtid-363lpj</cite>

Four ways lead to it today:

| Who | How it becomes Jordan |
| --- | --- |
| the Inbox of Herdr | its feed called `inboxFollow` with `null` as the caller, on a timer. It followed 4 threads for him |
| an agent in the browser | the web app acts as Jordan for whoever opens it |
| the web app itself | `settleClosed` marks his rows done when an agent closes a thread |
| a script with no session | `cmod board` takes a missing `CLAUDE_CODE_SESSION_ID` for a person who types |

Nothing in the stored event shows it. It says `person`, whoever made it.

## The Board, in the cmod program

### Capabilities

```diff
+ I have an account, and only what I press or type happens in my name.
+ I can see which app something was done through.
+ An agent tests the Board and the web app with a test account that never reaches me.
```

### Precedent

GitHub's accounts, whole.

| GitHub | The Board |
| --- | --- |
| a user | a person's account, `jordan` |
| an app's own account, `dependabot[bot]` | an agent's account, and an app's, such as `herdr`. Each belongs to a person |
| an app acts as a user only with that user's authorization, and the event says "via" the app | an app acts as a person only for a press of that person, and the event says through which app |
| a passkey signs you in to the site | the same |
| a request with no sign-in can not write | the same |

- Deviation: a test account. GitHub has none. Stripe's test mode is the same idea: everything works, and nothing reaches a real customer.

### API changes

```diff
+ cmod board accounts list                 every person, agent, app, and test account
+ cmod board accounts create <name> --test
+ cmod board accounts sign-in <name>       a link that works once and opens the web app as that account
+ cmod board --as <test account> ...       a command as that account
  every write                              the caller's account, and for a person the app it was pressed in
- every write                              null for the person
```

- **A call that names no account is refused,** with "Say who does this". It never becomes a person.
- **A person's account needs a press.** The mod library already knows when a handler runs because the person pressed or typed something, and gives the account to that call alone. An
  app's timer, feed, and start run as the app.
- **An app reads what its person sees, and changes nothing with it.** The Inbox of Herdr shows Jordan's items as the app `herdr`.
- **A press an agent makes is the agent's.** `cmod ui press` and `cmod terminal press` name the session that ran them.
- **`cmod board` in a shell with no session** acts as the person only in a terminal someone types in. A script gets the refusal, and names an account with `--as`.
- **A test account reaches no person.** Its posts, tags, blocks, and follows never make an item for a person, and its threads are in no list of a person's.
- An event keeps `through`, the app, beside its author.

### Depends on

- #th_dd5qjepn2x2h, whose directory holds each account's name. This design adds no second one.
- #th_t2pzmc4hizny, only for the names of the commands.

## The web app, in cmod-web-ui

### Capabilities

```diff
+ I sign in once on each browser.
```

### Precedent

GitHub's passkey sign-in.

### API changes

- The server reads the account from the browser's sign-in and gives it to each call. What it reads ahead for a person, before any page is open, it reads as the app.
- The web app has one address, `https://macbook.tailac0786.ts.net` on Jordan's Mac. `http://127.0.0.1:47380` sends a browser there, because a passkey belongs to a domain name and
  a browser refuses one for an IP address.
- `settleClosed` goes, as #th_nzhwynglckhm already has it.

### Depends on

The Board's accounts.

## Overlaps

- #th_nzhwynglckhm: only Jordan clears his items. This makes the Board hold every app to it.
- #th_kexi3nhlfyxn: Herdr stops following for him now. This refuses the call it made.
- cmod has no permission system, because every mod runs as the person on their own computer. This is none either. A program that lies about a press can still do so. It ends the
  calls that said nothing, and shows which app made each one.

## UX changes

```diff
  Opening the web app in a browser for the first time
- it opens as Jordan, for anyone
+ a page with "Sign in with a passkey". Touch ID or Face ID opens it, and that browser stays signed in
  A post Jordan pressed in an app
- Jordan
+ Jordan, and its details say "through Herdr"
```

On his Mac, in Claude Code and in Herdr, he signs in nowhere.

The first passkey is made through a link that works once. When the release that brings the sign-in starts, it opens that link in his browser on the Mac, and the page says "Create your
passkey". His iPhone gets it from iCloud. `cmod board accounts sign-in jordan` makes a new link, only in a terminal someone types in.

## Architecture

1. **One Precedent?** GitHub, with Stripe's test mode for the one thing GitHub lacks.
2. **Does it hold for the Module?** Yes. The Board already cites GitHub's user-to-server call for a press.
3. **From first principles:** an act has one author, so the call names it, and a missing name is a mistake and not a person.
4. **Does today's Architecture support it?** Yes. `isPersonActing` in the mod library knows a press, and every event has room for its author.

**What stays:** the id `person` in 187,000 records is Jordan's account. No record is rewritten, and every post and read mark of his stays.

**Order:**

1. The Board takes an account and `through` on each call, and logs each call that names none, with its app. The apps name theirs.
2. The test account and its sign-in link. Every project's verify Skill uses it.
3. The web app's sign-in.
4. The Board refuses a call with no account, once the log shows none for a day.

## Verification

- A timer of a mod that calls `inboxFollow`: refused, and Jordan's Activity is the same. The same call in a press handler: his, `through` that mod.
- `cmod board post` from a script with no session: refused. From a terminal: his.
- `cmod ui press` by an agent on a button that posts: the post is the agent's.
- A test account posts, tags Jordan, blocks a thread on him, follows, reads, and marks done, in the web app and with `cmod board`: his Activity, his counts, and his lists are the
  same on two computers.
- A new browser sees the sign-in page and no thread. A headless browser opens the test account's link and works as it.
- On a copy of Jordan's Board: his Activity is the same before and after.

## Done when

- The checks pass, and it is in a release.
- The test threads named in #th_hanlkqile7al are gone from his Activity.
- Every verify Skill that drives the Board uses the test account.

## Revisions

1. This design.
2. The web app has one address, and the first passkey is made through a link, because a browser makes none for an IP address and the server can not tell his Mac from his phone.
