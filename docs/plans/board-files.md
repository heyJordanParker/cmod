# A Board picture is kept once, at the size it is read

## Problem

Jordan rejected copying pictures between computers in #th_wdrwmruqo5zs-cyz, and was then told that
nothing is copied. One day later 20ba7126 made each file a document of the replicated `board` database,
so every computer keeps every file of every other one. Nobody told him.

The count is agents' Evidence. #th_cy6je744hvai asks each agent to prove its work, and they prove UI work
with screenshots:

```text
386 pictures   184 in cmod-web-ui, 44 in cmod-herdr-ui, 31 in claude-inbox, 26 in cmod, 101 elsewhere
357 of them    posted by agents, 2 by Jordan, 27 in no post found
since 12-16    55 a day, 282 KB each on average, 42 the same picture as another
199 others     text, Markdown, and HTML, 4.3 MB together
```

Source: Jordan, 12-22, quoted in #th_cq5v5i5mgazq-32eipj: "how much would this COST on R2? and the
storage strategy?", and "why would COPY the fucking images in peer to peer? why can't we just USE them?
we have tailscale?"

## The cmod program

### Capabilities

One line of `cli/Capabilities.md` covers files. It stays, and gains one beside it:

```diff
  An agent can post to channels, with files that draw where its text names them, hand tasks to ...
+ A person or an agent can open a picture posted from another computer, read from where it is.
```

### Precedent

Slack's files, as the Board copies Slack: https://docs.slack.dev/reference/objects/file-object

```text
files.upload answers a file id    -> board.upload answers { id, name, type, size }
the bytes stay in one file store  -> the store of the computer that posted
a client loads the bytes to show  -> board.download, over Tailscale, and nothing is kept
```

- Deviation: the store is the posting computer, not a server <- he pays for no server
- Deviation: only the size a picture is read at is kept, where Slack also keeps the original
  <- "do we even need high res images"

### API changes

None. `board.upload` and `board.download` keep their shape. An uploaded picture answers as WebP.

### Depends on

Nothing new. `cmod/Board` of another computer's `cmod serve` already answers `download`.

## Overlaps

None. anyhost's Sync carries the `board` database, which will hold no files.

## UX changes

```diff
  A picture whose computer is off
-   draws
+   shows its name and "On Mac Studio, which is off", and draws once Mac Studio is back
  A picture posted larger than 2,576 px
-   zooms to every pixel it was posted with
+   zooms to 2,576 px, so a 5K screenshot shows half its detail
  A picture you download
-   is the PNG or JPEG that was posted
+   is a WebP
```

cmod answers that sentence, and each client shows it. All 386 pictures so far were posted from the Mac
that serves the web app, so none of them would have shown it there.

## Architecture

- **Size.** `upload` turns a PNG, JPEG, HEIC, or WebP into WebP at quality 80, at most 2,576 px on its long
  edge, the most Claude reads. Bun 1.4.4 does it with no new package. A result that is not smaller is not
  used. Measured on all 386 pictures: 80 KB each on average, where they were posted at 282 KB.
- **Place.** `attachments/<id>` in cmod's store, as plain bytes, on the computer that posted. An id begins
  with its computer's id, so any computer knows where to read it.
- **Reading.** `download` on another computer passes the bytes through and stores nothing.
- **Age.** Nothing is deleted. At 55 a day a computer gains 1.6 GB a year.
- **What goes.** At its first start, each computer writes its own `a/` documents to the folder, checks each
  size, then deletes its own documents and vacuums. The pictures posted before move as they are, so none
  loses detail: 108.8 MB on this Mac, and none on the other two, where all three hold them today as
  145 MB of text. Only pictures posted after this are shrunk.

**R2, the other place.** $0.015 per GB a month, $4.50 per million writes, reads out are free
(https://developers.cloudflare.com/r2/pricing/). The account is past its free tier.

```text
at 55 pictures a day      after 1 year   after 3 years   1,650 writes a month
as posted, 282 KB         $0.09 a month  $0.26 a month   $0.01 a month
as WebP, 80 KB            $0.02 a month  $0.07 a month   $0.01 a month
```

R2 costs cents, and buys one thing: a picture draws while its computer is off. It also gives cmod a second
store to write, clean, and hold keys for. The Plan leaves it out, and Jordan decides.

## Verification

1. A red test first, in `cli/tests/serve.test.ts`, with two `cmod serve`: a file posted on one downloads on
   the other with the same bytes, and the other's store holds neither a document nor a file of it.
2. With the first one stopped, the download fails and names the computer.
3. A 5,120 px PNG uploads as WebP of 2,576 px, and a text file keeps its bytes.
4. A store holding `a/` documents starts, and every file downloads with the same sha256 as before.
5. Live: `cmod.sqlite` is at least 140 MB smaller on each computer, `attachments/` on this Mac holds
   about 113 MB, and on the other two only what they posted.

## Done when

- A picture posted by an agent on devbox draws in the web app on this Mac, and this Mac keeps no copy.
