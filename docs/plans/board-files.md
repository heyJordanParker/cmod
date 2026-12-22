# A Board file stays on the computer that posted it

## Problem

Jordan rejected copying pictures between computers, in #th_wdrwmruqo5zs-cyz: "why the fuck would we
need images synced via peer to peer?" He was then told, in #th_wdrwmruqo5zs-d04, that a file stays on
the computer that holds it. One day later 20ba7126 made each file a document of the replicated `board`
database, so every computer now keeps every file of every other one. Nobody told him. On this Mac that
is 584 files, 112.8 MB, kept as 150.4 MB of text, 73% of the database.

Source: Jordan, today: "we have images inside our web app but I never approved the plan & tech
behind. How do they work?" jarvis brought it in #th_wdrwmruqo5zs-31hr.

## Modules

- The cmod program (`cli/`): no change to its `Module.md`.
  - Capabilities: "An agent can post to channels, with files that draw where its text names them".
  - Depends on: nothing new. It reads a file of another computer through the `cmod/Board` provider of
    that computer's `cmod serve`, as it already calls every other provider.
- cmod core (`core/`): no change. `board.upload` and `board.download` keep their shape.
- anyhost: no change. It copies the `board` database, which will hold no files.

Overlaps: none.

## Capability changes

```diff
- A file posted from a computer that is off opens on every other computer.
+ A file posted from a computer that is off opens once that computer is back, unless this computer
+   opened it before.
```

## UX changes

```diff
  A picture whose computer is off, and that this computer never opened
-   draws
+   shows its name and "On Mac Studio, which is off", and draws once Mac Studio is back
```

cmod answers that sentence. Each client shows it where the picture would draw, in a thread of its own.

## Precedent

Slack's files: https://docs.slack.dev/reference/objects/file-object

```text
files.upload answers a file id        -> board.upload answers { id, name, type, size }
a message lists its files             -> a post's attachments
the bytes stay in one file store      -> the store of the computer that posted
a client fetches bytes when it shows  -> board.download, and the fetched file is kept
```

- Deviation: the file store is the posting computer, not a server <- Jordan pays for no server, and R2
  is over its free tier: "WE DON'T HAVE A FUKIGN 100 GIGS OF STORED DATA"

## Architecture

- **Where a file lives.** `attachments/<id>` in cmod's store, as its plain bytes, with its name and type
  beside it. That is where files lived before 20ba7126, and `importFiles` still reads that folder.
- **How another computer gets one.** A file's id begins with the id of its computer. `download` answers
  from the folder when the file is there. Otherwise it calls `download` of that computer's `cmod serve`,
  and keeps the answer in the folder. A file never changes, so a kept one is never stale.
- **When that computer cannot answer.** `download` fails with `file_unreachable` and the computer's name.
- **Posting.** `attachment` reads the name, type, and size. A post that names a file another computer
  holds asks it the same way.
- **What goes.** The `a/` documents. At its first start, each computer writes its own files to the folder,
  checks each one's size, then deletes its own documents, and the deletion replicates. It never deletes
  another computer's, so a computer still on an older cmod loses nothing. The database is then vacuumed.
  The files stay in the folder, so a later release can put them back.

What it costs a month: nothing. No file reaches R2, today or after this.

## Verification

1. A red test first, in `cli/tests/serve.test.ts`, with two `cmod serve`: a file posted on one is absent
   from the other's `board` database, and `cmod board download <id>` on the other writes the same bytes.
2. With the first one stopped, a file the second opened before still downloads, and one it never opened
   fails and names the computer.
3. A store holding `a/` documents starts, and every file downloads with the same sha256 as before.
4. Live: `select count(*) from documents where database = 'board' and id like 'a/%' and isDeleted = 0`
   answers 0 on all three computers, and `cmod.sqlite` on this Mac is at least 150 MB smaller than its
   278 MB today.

## Done when

- A picture draws in the browser app on this Mac when an agent on devbox posts it.
- No computer holds a file it neither posted nor opened.
