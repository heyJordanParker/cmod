import { expect, test } from 'bun:test'
import { defineMod, describe, open, references } from '../src/mod.js'
import { threadLabel, timeLabel } from '../src/references.js'
import { testMod } from '../src/testing.js'

const threadMessage = (text: string) => ({ message: { id: 'm', text }, replies: [], cursor: '' }) as never


test('references finds an agent, a thread, a channel, and a project in one reply with their ranges, in order', () => {
  const text = 'Ask @[person+af4cf5be-c629-4eb3-87ce-995ba7497689] about #6649fe37-6z7, posted in #channel:cmod/dev for #project:jordan/cmod.'

  const found = references(text)

  expect(found).toEqual([
    { kind: 'agent', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689', start: 4, end: 50 },
    { kind: 'thread', id: '6649fe37-6z7', start: 57, end: 70 },
    { kind: 'channel', id: 'cmod/dev', start: 82, end: 99 },
    { kind: 'project', id: 'jordan/cmod', start: 104, end: 124 },
  ])
  expect(found.map((each) => text.slice(each.start, each.end))).toEqual(['@[person+af4cf5be-c629-4eb3-87ce-995ba7497689]', '#6649fe37-6z7', '#channel:cmod/dev', '#project:jordan/cmod'])
})

test('references reads every reference written with @ as it reads the same one written with #, and leaves a name after @ alone', () => {
  const kinds = (text: string) => references(text).map(({ kind, id }) => ({ kind, id }))
  const hashed = '#th_wqt4qei6rmkf-gur #6649fe37-6z7 #channel:cmod/dev #project:jordan/cmod #time:2026-12-20T03:30Z'
  const at = hashed.replaceAll('#', '@')

  expect(kinds(at)).toEqual(kinds(hashed))
  expect(kinds(at)).toHaveLength(5)
  expect(kinds('@jarvis @bd90cb30 a@th_wqt4qei6rmkf @@th_wqt4qei6rmkf')).toEqual([])
})

test('references finds a tag of the person, and describe answers person where nothing names them', async () => {
  testMod(defineMod({ name: 'test-mod', setup: () => undefined }))
  const text = '@[person] Your question is in #6649fe37-6z7'

  expect(references(text)).toEqual([{ kind: 'person', id: 'person', start: 0, end: 9 }, { kind: 'thread', id: '6649fe37-6z7', start: 30, end: 43 }])
  expect(await describe([{ kind: 'person', id: 'person' }])).toEqual(['person'])
})

test('references leaves out the punctuation after a thread id, a thread id with a word before its #, and a bare #channel', () => {
  expect(references('Done in #af4cf5be-c629-4eb3-87ce-995ba7497689-g0.')).toEqual([{ kind: 'thread', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689-g0', start: 8, end: 48 }])
  expect(references('abc#6649fe37-6z7 and a bare #channel and #channel: here')).toEqual([])
})

test('references finds a thread id of today\'s form, th_ and twelve letters, and a reply of it, only after #, and a bare or backticked one finds nothing', () => {
  const text = 'See th_u433li6gtpsc, #th_u433li6gtpsc, th_u433li6gtpsc-fi1, `th_u433li6gtpsc-fi1`, `#th_u433li6gtpsc-fi1`, and #th_u433li6gtpsc-fi1.'

  const found = references(text)

  expect(found.map((each) => [each.kind, each.id, text.slice(each.start, each.end)])).toEqual([
    ['thread', 'th_u433li6gtpsc', '#th_u433li6gtpsc'],
    ['thread', 'th_u433li6gtpsc-fi1', '#th_u433li6gtpsc-fi1'],
    ['thread', 'th_u433li6gtpsc-fi1', '#th_u433li6gtpsc-fi1'],
  ])
  expect(references('th_u433li6gtpsc and `th_u433li6gtpsc-fi1`')).toEqual([])
  expect(references('x#th_u433li6gtpsc and #th_short and #th_u433li6gtpscxyz')).toEqual([])
})

test('references finds a time written #time: with a UTC time to the minute or second ending in Z, and nothing for a date alone, a zoneless or bare time, a word, or an impossible value', () => {
  const text = 'From #time:2026-12-20T03:30Z to #time:2026-12-20T03:30:15Z, at #time:2026-12-20T03:30Z.'

  const found = references(text)

  expect(found.map((each) => [each.kind, each.id, text.slice(each.start, each.end)])).toEqual([
    ['time', '2026-12-20T03:30Z', '#time:2026-12-20T03:30Z'],
    ['time', '2026-12-20T03:30:15Z', '#time:2026-12-20T03:30:15Z'],
    ['time', '2026-12-20T03:30Z', '#time:2026-12-20T03:30Z'],
  ])
  for (const none of ['#time:2026-12-20', '#time:2026-12-20Z', '#time:2026-12-20 03:30', '2026-12-20T03:30Z', '#time:yesterday', '#time:2026-02-30T25:00Z', '#time:2026-12-20T03:30Zx'])
    expect(references(none)).toEqual([])
})

test('describe answers each kind\'s label, in order', async () => {
  const longLine = 'x'.repeat(100)
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }), {
    sessions: [{ id: 'af4cf5be-c629-4eb3-87ce-995ba7497689', title: 'Fix the login bug' }],
    providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { thread: (_as, id) => threadMessage(id === '6649fe37-6z7' ? 'Tag every reference\nsecond line' : longLine), artifacts: () => [{ id: 'ar_abcdefghijkl', title: 'Load by hour', type: 'html', version: 2 }] as never } }],
  })
  await tested.start()

  const labels = await describe([
    { kind: 'agent', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689' },
    { kind: 'thread', id: '6649fe37-6z7' },
    { kind: 'thread', id: '6649fe37-long' },
    { kind: 'channel', id: 'cmod/dev' },
    { kind: 'project', id: 'jordan/cmod' },
    { kind: 'artifact', id: 'ar_abcdefghijkl' },
  ])

  expect(labels).toEqual(['Fix the login bug', 'Tag every reference', 'x'.repeat(80), 'cmod/dev', 'jordan/cmod', 'Load by hour'])
})

test('describe answers the first 8 characters of a missing session and the id of a missing thread or artifact, and never throws', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }), {
    providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { thread: () => { throw new Error('no such thread') }, artifacts: () => [] as never } }],
  })
  await tested.start()

  const labels = await describe([
    { kind: 'agent', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689' },
    { kind: 'thread', id: '6649fe37-6z7' },
    { kind: 'artifact', id: 'ar_abcdefghijkl' },
  ])

  expect(labels).toEqual(['af4cf5be', '6649fe37-6z7', 'ar_abcdefghijkl'])
})

test('open answers the href of the provider that lists the kind, and undefined when no provider lists it', async () => {
  const web = { name: 'cmod/Opener', mod: 'web', methods: { kinds: () => ['thread', 'channel', 'project', 'artifact'], open: (reference: { kind: string; id: string }) => ({ href: `https://app.test/${reference.kind}/${reference.id}` }) } } as const
  const withWeb = testMod(defineMod({ name: 'demo', setup: () => undefined }), { providers: [web] })
  await withWeb.start()

  expect(await open({ kind: 'thread', id: '6649fe37-6z7' })).toEqual({ href: 'https://app.test/thread/6649fe37-6z7' })
  expect(await open({ kind: 'channel', id: 'cmod/dev' })).toEqual({ href: 'https://app.test/channel/cmod/dev' })
  expect(await open({ kind: 'project', id: 'jordan/cmod' })).toEqual({ href: 'https://app.test/project/jordan/cmod' })
  expect(await open({ kind: 'artifact', id: 'ar_abcdefghijkl' })).toEqual({ href: 'https://app.test/artifact/ar_abcdefghijkl' })
  expect(await open({ kind: 'agent', id: 'af4cf5be' })).toBeUndefined()

  const alone = testMod(defineMod({ name: 'demo', setup: () => undefined }))
  await alone.start()

  expect(await open({ kind: 'thread', id: '6649fe37-6z7' })).toBeUndefined()
  expect(await open({ kind: 'artifact', id: 'ar_abcdefghijkl' })).toBeUndefined()
})

test('open asks a provider only for the kinds it lists, and takes the first answer that is not null', async () => {
  const asked: string[] = []
  const threads = { name: 'cmod/Opener', mod: 'threads', methods: { kinds: () => ['thread'], open: (reference: { kind: string; id: string }) => (asked.push(reference.kind), null) } } as const
  const web = { name: 'cmod/Opener', mod: 'web', methods: { kinds: () => ['thread', 'channel'], open: () => ({ href: 'https://app.test/' }) } } as const
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }), { providers: [threads, web] })
  await tested.start()

  await open({ kind: 'channel', id: 'cmod/dev' })
  const opened = await open({ kind: 'thread', id: '6649fe37-6z7' })

  expect(asked).toEqual(['thread'])
  expect(opened).toEqual({ href: 'https://app.test/' })
})

test("a thread's title is its first line of words, with no tag code and no Markdown marks", () => {
  const titles = [
    '@[person+ag_b6jsagi5gben] **A prototype goes through build review** before Jordan sees it\nmore',
    '@[person]: ## not a heading here',
    '@[person+ag_b6jsagi5gben]\n\n## The `session_list_all` read is slow <mark>New</mark>',
    'Ask @[person+ag_b6jsagi5gben] about #th_wqt4qei6rmkf',
    '@[person+ag_b6jsagi5gben]',
    '@[person+ag_b6jsagi5gben] & the notifications button is half done',
    '@[person+ag_b6jsagi5gben] and @[person] Ship the fix',
    'And the next post begins with and',
    'Ask @[person+ag_b6jsagi5gben] and then wait',
  ].map(threadLabel)

  expect(titles).toEqual([
    'A prototype goes through build review before Jordan sees it',
    '## not a heading here',
    'The session_list_all read is slow New',
    'Ask about #th_wqt4qei6rmkf',
    '@[person+ag_b6jsagi5gben]',
    'the notifications button is half done',
    'Ship the fix',
    'And the next post begins with and',
    'Ask and then wait',
  ])
})

test("a thread's title is the sender's words when the message opens with a paste, and the paste's first line when nothing else is left", () => {
  const paste = '<pasted_content>\nERROR build failed\nat line 2\n</pasted_content>'
  const titles = [`${paste}\nwhat do you think?`, `@[person+ag_b6jsagi5gben] ${paste} why does it fail`, paste, `<pasted_content id="1">\nlog line\n</pasted_content>`].map(threadLabel)

  expect(titles).toEqual(['what do you think?', 'why does it fail', 'ERROR build failed', 'log line'])
})

declare const Bun: { readonly env: Record<string, string | undefined> }

const env = Bun.env

const inZone = (zone: string, run: () => void) => {
  const before = env['TZ']
  env['TZ'] = zone
  try {
    run()
  } finally {
    if (before === undefined) delete env['TZ']
    else env['TZ'] = before
  }
}

const labelsOf = (at: string, now: string) => [timeLabel(at, { now: new Date(now) }), timeLabel(at, { now: new Date(now), format: 'clock' })]

test('timeLabel reads each time of the table relative by default and as a 24-hour clock time on request, in Europe/Helsinki', () => {
  const now = '2026-12-22T12:30:00Z'

  inZone('Europe/Helsinki', () => {
    expect(labelsOf('2026-12-22T12:30:30Z', now)).toEqual(['now', '14:30'])
    expect(labelsOf('2026-12-22T12:25:00Z', now)).toEqual(['5m ago', '14:25'])
    expect(labelsOf('2026-12-22T14:30:00Z', now)).toEqual(['in 2h', '16:30'])
    expect(labelsOf('2026-12-21T16:30:00Z', now)).toEqual(['20h ago', 'yesterday 18:30'])
    expect(labelsOf('2026-12-19T12:30:00Z', now)).toEqual(['3d ago', 'Sat 19 Dec 14:30'])
    expect(labelsOf('2026-11-02T12:30:00Z', now)).toEqual(['2 Nov', '2 Nov 14:30'])
    expect(labelsOf('2025-11-02T12:30:00Z', now)).toEqual(['2 Nov 2025', '2 Nov 2025 14:30'])
    expect(labelsOf('2026-12-24T12:30:00Z', now)).toEqual(['in 2d', 'Thu 24 Dec 14:30'])
  })
})

test('timeLabel shows the clock time of the reader zone, so the same time reads differently in UTC', () => {
  inZone('UTC', () => {
    expect(labelsOf('2026-12-21T16:30:00Z', '2026-12-22T12:30:00Z')).toEqual(['20h ago', 'yesterday 16:30'])
    expect(labelsOf('2026-12-22T14:30:00Z', '2026-12-22T12:30:00Z')).toEqual(['in 2h', '14:30'])
  })
})

test('timeLabel counts a day by the calendar of the reader zone on each side of midnight and of a daylight saving change', () => {
  inZone('Europe/Helsinki', () => {
    expect(labelsOf('2026-12-21T21:50:00Z', '2026-12-21T22:10:00Z')).toEqual(['20m ago', 'yesterday 23:50'])
    expect(labelsOf('2026-10-24T21:30:00Z', '2026-10-25T12:00:00Z')).toEqual(['14h ago', '00:30'])
    expect(labelsOf('2026-10-25T21:30:00Z', '2026-10-26T12:00:00Z')).toEqual(['14h ago', 'yesterday 23:30'])
  })
})

test('timeLabel never writes AM or PM, and never the date of a time from today', () => {
  inZone('America/New_York', () => {
    const clock = timeLabel('2026-12-22T18:45:00Z', { now: new Date('2026-12-22T20:00:00Z'), format: 'clock' })

    expect(clock).toBe('13:45')
  })
})

test('timeLabel answers a text that is no time as it was given', () => {
  expect(timeLabel('soon', { now: new Date('2026-12-22T12:30:00Z') })).toBe('soon')
})

test('timeLabel reads a time of a #time reference written to the minute', () => {
  inZone('UTC', () => {
    expect(timeLabel('2026-12-22T12:25Z', { now: new Date('2026-12-22T12:30:00Z') })).toBe('5m ago')
  })
})

test('timeLabel reads every row where the runtime has no Intl, as Herdr runs a mod in QuickJS', () => {
  const kept = Object.getOwnPropertyDescriptor(globalThis, 'Intl')
  Reflect.deleteProperty(globalThis, 'Intl')
  try {
    inZone('Europe/Helsinki', () => {
      const now = '2026-12-22T12:30:00Z'

      expect(labelsOf('2026-12-22T12:25:00Z', now)).toEqual(['5m ago', '14:25'])
      expect(labelsOf('2026-12-21T16:30:00Z', now)).toEqual(['20h ago', 'yesterday 18:30'])
      expect(labelsOf('2026-12-19T12:30:00Z', now)).toEqual(['3d ago', 'Sat 19 Dec 14:30'])
      expect(labelsOf('2025-11-02T12:30:00Z', now)).toEqual(['2 Nov 2025', '2 Nov 2025 14:30'])
    })
  } finally {
    if (kept !== undefined) Object.defineProperty(globalThis, 'Intl', kept)
  }
})
