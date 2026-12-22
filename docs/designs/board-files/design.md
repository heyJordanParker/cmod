# A Board picture is two files, and the big one stays a month

## Problem

A picture on the Board proves that a piece of work is right. Agents post 55 a day, every computer keeps a
copy of every one, and nothing deletes them. At 282 KB each that is 5.7 GB a year on every computer.

Source, all in #th_cq5v5i5mgazq:

> we need a retention policy for local images, so they don't stack forever
> we don't need full rez images in R2
> <cite>Jordan, 12-22</cite>

> yes, we should just directly create the copy & full version (both clamped & webp & everything)
> the full version doesn't need to reach R2 at all
> the full version should be gotten locally OR fetched over peer to peer if available
> the local versions should stay around for a month before they get cleaned up
> <cite>Jordan, 12-22</cite>

## The cmod program

### Capabilities

```diff
+ A person or an agent sees every picture on the Board.
```

### Precedent

**Slack's files**, as the Board copies Slack: https://docs.slack.dev/reference/objects/file-object

```text
files.upload answers a file id                 -> board.upload answers { id, name, type, size }
url_private, the file in one store             -> the full version, on the computer that posted it
thumb_1024, made when the file is uploaded     -> the small copy, made at the same moment, in R2
a workspace's file retention setting           -> one month
```

- Deviation: the full version's store is the computer that posted it <- "gotten locally OR fetched over peer to peer"
- Deviation: the small copy stays when the full version goes, where Slack deletes both <- "us needing an old
  picture for some reason"

### API changes

`board.upload` answers `type: 'image/webp'` and the new size for a picture, whatever it was posted as.
`board.download` keeps its shape. Any other file keeps its bytes.

### Depends on

- `Bun.Image`, in the Bun 1.4.4 cmod is built with. It made both versions of 25 Board pictures on this Mac.
- anyhost's `cmod/Repository`, as it is today: `write`, `read`, and `delete` of a whole file in R2.

## Overlaps

None. anyhost's Sync carries the `board` database, which will hold no files.

## UX changes

```diff
  A picture larger than 2,576 px on its long side
-   opens at the size it was posted
+   opens at 2,576 px
  A picture more than a month old
-   opens as posted
+   opens as its small copy, 1,000 px on its long side, with its text still readable
```

## Architecture

1. **One Precedent:** Slack's files, for the whole life of a picture.
2. **It still holds for the Board**, which copies Slack's posts and threads already.
3. **From first principles a picture is two files made once.** Which one opens is worked out, never stored.
4. **Today's Board does not support it.** It keeps files as documents of a database that every computer
   copies. So files leave that database.

| File | Made | Kept in | Until |
| --- | --- | --- | --- |
| full, WebP at quality 80, at most 2,576 px | when it is posted | `attachments/<id>`, on the computer that posted it | a month after it was posted |
| small, WebP at quality 60, at most 1,000 px | when it is posted | R2, `board/<id>` | its post is deleted |

2,576 px is the largest picture Claude reads without shrinking it.

**Opening a picture is one rule:** the full version from this computer, else from the computer that posted it
over Tailscale, else the small copy. The id begins with that computer's id. A computer that does not answer
within 1 s counts as not having it. An app that opens a picture keeps nothing.

**When cmod is killed:** `upload` answers once both files are on the disk. The small copy waits there until R2
holds it, and a start sends each one still waiting. The daily cleanup deletes only pictures older than a month,
so a kill leaves the rest for the next run.

A file that is no picture is its own full and small version. All 199 so far are 4.3 MB together.

**Cost**, measured on 25 Board pictures: 282 KB became 127 KB full and 44 KB small.

```text
each computer   at most 210 MB, if it posted all 55 a day. It was 5.7 GB more every year
R2              0.9 GB a year, about $0.01 a month
```

**The pictures already posted** move in two releases, so no computer loses one:

1. The first release makes both files of each picture its computer posted, and the small copy of a picture
   whose computer is retired. It still reads the old documents.
2. The next release deletes the old documents, once all three computers run the first.

## Verification

1. `cli/tests/serve.test.ts`, red first, two `cmod serve`: a 5,120 px PNG posted on one opens on the other as WebP
   of 2,576 px, and the other stores nothing.
2. With the first one stopped, the other opens the 1,000 px copy. With it under SIGSTOP, within 1.5 s.
3. A picture posted 32 days ago is gone from `attachments/`, and opens at 1,000 px.
4. SIGKILL right after `upload` answers, then a start: R2 holds the small copy.
5. Live: `cmod.sqlite` is at least 140 MB smaller on each computer after the second release.

## Done when

- A picture posted on devbox opens in the web app on this Mac, with devbox on and with devbox stopped.
- No picture older than a month is in `attachments/` on any computer.

## Revisions

1. to 5. In `docs/plans/board-files.md`: seven days after the thread closed, and the picture kept as posted.
6. Jordan's rules: both files made at once, the full one never in R2, and one month.
