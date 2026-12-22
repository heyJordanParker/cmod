# A Board picture lasts as long as its work, and a small copy stays

## Problem

A picture on the Board proves that a piece of work is right. Agents posted 347 of the last 349, and jarvis
measured how long they matter:

```text
328 of 349   stand in threads that closed. The median picture was 30 minutes old then, 9 in 10 under a day
7 of 76      closed threads with pictures had a post more than an hour later. Jordan posted in none
55 a day     at 282 KB each, about 5.7 GB a year on every computer, for work that is over
```

Nothing ever deletes one, and since 20ba7126 every computer holds a copy of every other computer's.

> we need a retention policy for local images, so they don't stack forever
> R2 is covering two EDGE cases - us needing an old picture for some reason and us needing ap icture while
> a machine is down. Both are VERY f*cking rare.
> <cite>Jordan, 12-22, th_cq5v5i5mgazq-33fbpj</cite>

> why would COPY the fucking images in peer to peer? why can't we just USE them? we have tailscale?
> <cite>Jordan, 12-22, th_cq5v5i5mgazq-32eipj</cite>

## The cmod program

### Capabilities

```diff
+ A person or an agent can open a picture of the Board from any computer, also when the computer that
+   posted it is off.
```

### Precedent

Slack's files, as the Board copies Slack: https://docs.slack.dev/reference/objects/file-object

```text
files.upload answers a file id       -> board.upload answers { id, name, type, size }
url_private, the file in one store   -> the file, on the computer that posted it
thumb_1024, a small copy of it       -> the small copy, in R2
a workspace's file retention setting -> 7 days after the thread closes
```

- Deviation: the store of whole files is the posting computer <- "why can't we just USE them?"
- Deviation: the small copy outlives the file, where Slack deletes both <- "us needing an old picture for
  some reason"

### API changes

None. `board.upload` and `board.download` keep their shape. A picture answers as WebP.

### Depends on

anyhost's `cmod/Repository`, as it is today: `write`, `read`, and `delete` of a whole file in R2.

## Overlaps

None. anyhost's Sync carries the `board` database, which will hold no files.

## UX changes

```diff
  A picture while its work is open, on any computer
    opens as today
  A picture 7 days after its thread closed, or whose computer is off
-   opens as posted
+   opens as its small copy: 1,000 px wide, with text still readable
  A picture posted larger than 2,576 px
-   zooms to every pixel
+   zooms to 2,576 px, so a 5K screenshot shows half its detail
```

## Architecture

### What is stored, and by whom

| Fact | Store | Its one writer |
| --- | --- | --- |
| the picture, WebP at quality 80, at most 2,576 px | `attachments/<id>` on the computer that posted it | that computer |
| its small copy, WebP at quality 60, at most 1,000 px | R2, `board/<id>` | that computer |

An id begins with its computer's id, so any computer knows where to ask.

### Each operation

| Operation | Step | Killed here |
| --- | --- | --- |
| Post | 1. `upload` writes the picture to `attachments/` and answers | the agent posts again |
| | 2. its small copy goes to R2 | sent at the next start, for each file that has none |
| Open | from this computer's `attachments/`. Else from the posting computer, over Tailscale, and nothing is kept. Else from R2, at once when that computer has no link | nothing to do |
| Expire | once a day and at each start: each picture whose thread closed 7 days ago, or got no post for 30 days, is deleted here, when R2 holds its small copy | the rest go at the next run |
| Delete a post | both files go | the R2 one goes at the next start |

A file that is no picture, such as text, follows the same steps, and its small copy is the file itself. All 199
so far are 4.3 MB together.

### Cost

At 55 a day and 36 KB each, measured on 40 of the 317 pictures here:

```text
R2       0.7 GB a year, $0.01 a month after the first year. 1,650 writes a month, under $0.01
a Mac    80 KB a picture, so about 31 MB for 7 days, where it was 5.7 GB a year and growing
```

R2's prices are at https://developers.cloudflare.com/r2/pricing/.

### The pictures already posted

At its first start each computer writes its own `a/` documents to `attachments/`, sends each small copy, and
then deletes the documents and vacuums the database. Expire then removes those whose work is over.

## Verification

1. `cli/tests/serve.test.ts`, two `cmod serve`: a picture posted on one opens on the other with the same bytes,
   and the other stores nothing.
2. With the first one stopped, the other opens the small copy within 500 ms.
3. A thread closed 8 days ago: its picture is gone from the disk, and opens from R2. With R2 refusing, the
   picture stays on the disk.
4. A 5,120 px PNG uploads as a WebP of 2,576 px, and a text file keeps its bytes.
5. SIGKILL after each step of the table, then a start: every picture opens.
6. Live: `cmod.sqlite` is at least 140 MB smaller on each computer, and `attachments/` on this Mac holds under
   40 MB.

## Done when

- Checks 1 to 6 pass, and a picture posted on devbox opens in the web app on this Mac with devbox stopped.
