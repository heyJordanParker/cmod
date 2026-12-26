import { expect, test } from 'bun:test'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { inflateSync } from 'node:zlib'
import { artifactPage } from '@cmodjs/core/src/artifacts.js'
import { fileOf, forgetsInput, run, withPictures } from '../src/commands/artifacts.js'
import { cmod, cmodWith, keptEarlier, spawningTestLimitMs, startCmodWith, temporaryHome, writeFiles } from './cmod.js'

test('a page that shows a picture of this computer by its path holds the picture after the file is gone, and an https picture stays an address', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'artifact-pictures-'))
  await writeFile(join(folder, 'chart.png'), Buffer.from([1, 2, 3]))
  await writeFile(join(folder, 'back.svg'), '<svg/>')
  const page = `<img src="chart.png"><img src='${join(folder, 'chart.png')}'><div style="background:url(back.svg)"></div><img src="https://example.com/a.png"><img src="data:image/png;base64,AA=="><a href="notes.txt">x</a>`

  const kept = await withPictures(page, folder)
  await rm(folder, { recursive: true, force: true })

  expect(kept).toContain('<img src="data:image/png;base64,AQID">')
  expect(kept).toContain("<img src='data:image/png;base64,AQID'>")
  expect(kept).toContain(`url(data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')})`)
  expect(kept).toContain('https://example.com/a.png')
  expect(kept).toContain('href="notes.txt"')
})

test('a page that names a picture no file holds is refused, naming it', async () => {
  await expect(withPictures('<img src="/tmp/no-such-chart.png">', '/tmp')).rejects.toThrow('/tmp/no-such-chart.png, which is no file')
})

test('publish and preview read a page through one check that refuses a height that follows its window, and names what it found', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'artifact-height-'))
  await writeFile(join(folder, 'tall.html'), '<style>body{min-height:100vh}</style><p>hi</p>')

  await expect(fileOf(join(folder, 'tall.html'))).rejects.toThrow('The page uses 100vh')
  await expect(run(['preview', join(folder, 'tall.html')])).rejects.toThrow('The page uses 100vh')
  await rm(folder, { recursive: true, force: true })
})

test('preview with no agent-browser on PATH names it and how to install it', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'artifact-browser-'))
  await writeFile(join(folder, 'page.html'), '<p>hi</p>')
  const path = process.env['PATH']
  process.env['PATH'] = folder

  const previewed = run(['preview', join(folder, 'page.html')])

  await expect(previewed).rejects.toThrow('cmod artifacts preview needs agent-browser, and finds none on PATH. Install it with npm install -g agent-browser, then agent-browser install.')
  process.env['PATH'] = path
  await rm(folder, { recursive: true, force: true })
})

// Answers as agent-browser does, leaves a file in the folder Chrome would, and says which folder each call got.
const fakeBrowser = (log: string) => `#!${process.execPath}
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
const folder = process.env.MAC_CHROMIUM_TMPDIR
appendFileSync(${JSON.stringify(log)}, folder + ' ' + existsSync(folder ?? '') + '\\n')
if (!process.argv.includes('close')) {
  writeFileSync(folder + '/left-by-chrome', '')
  const commands = JSON.parse(await Bun.stdin.text())
  for (const [name, path] of commands) if (name === 'screenshot') writeFileSync(path, 'picture')
  console.log(JSON.stringify(commands.map(([name]) => ({ success: true, error: null, result: name === 'eval' ? { result: 100 } : {} }))))
}
`

test("preview gives Chrome a temporary folder of its own, and leaves only the picture in the preview's folder", async () => {
  const folder = await mkdtemp(join(tmpdir(), 'artifact-chrome-'))
  const log = join(folder, 'calls')
  await writeFile(join(folder, 'page.html'), '<p>hi</p>')
  await writeFile(join(folder, 'agent-browser'), fakeBrowser(log), { mode: 0o755 })
  const path = process.env['PATH']
  process.env['PATH'] = folder

  await run(['preview', join(folder, 'page.html')])
  process.env['PATH'] = path

  const calls = (await readFile(log, 'utf8')).trim().split('\n')
  const [browser, existed] = (calls[0] as string).split(' ') as [string, string]
  expect([basename(browser), existed, new Set(calls).size]).toEqual(['browser', 'true', 1])
  expect(await readdir(dirname(browser))).toEqual(['preview.png'])
  await rm(dirname(browser), { recursive: true, force: true })
  await rm(folder, { recursive: true, force: true })
})

const topRow = (png: Buffer) => {
  const channels = png[25] === 6 ? 4 : 3
  const chunks: Buffer[] = []
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString('latin1', at + 4, at + 8) === 'IDAT') chunks.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))
  const raw = inflateSync(Buffer.concat(chunks))
  const row = Buffer.alloc(png.readUInt32BE(16) * channels)
  for (let at = 0; at < row.length; at += 1) {
    const left = row[at - channels] ?? 0
    row[at] = (raw[at + 1] ?? 0) + (raw[0] === 1 || raw[0] === 4 ? left : raw[0] === 3 ? left >> 1 : 0)
  }
  return (x: number) => [...row.subarray(x * channels, x * channels + 3)].join()
}

test('two previews at once, one from an empty home folder, each draw their own page, with its height and the errors it threw and logged, and --scale draws each point as that many pixels', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'page.html': '<div style="height:20vw"></div><div style="position:absolute;top:0;left:0;width:100px;height:20px;background:rgb(255,0,0)"></div><script>console.error("logged");throw new Error("thrown")</script>' })
  const preview = async (from: string, ...flags: string[]) => {
    const { stdout, stderr } = await cmodWith(home, { HOME: from }, 'artifacts', 'preview', join(home, 'page.html'), '--json', ...flags)
    if (!stdout.startsWith('{')) throw new Error(`cmod artifacts preview printed no JSON: ${stderr}${stdout}`)
    const { picture, height, errors } = JSON.parse(stdout) as { picture: string; height: number; errors: string[] }
    const png = await readFile(picture)
    const at = topRow(png)
    return { height, pixels: [png.readUInt32BE(16), png.readUInt32BE(20)], errors: errors.map((each) => each.split('\n')[0]), isDrawnOnce: at(10) === '255,0,0' && at(510) !== '255,0,0' }
  }

  const kept = await keptEarlier(home, 'cmod-artifact-')

  const [plain, sharp] = await Promise.all([preview(home, '--width', '400'), preview(homedir(), '--width', '300', '--scale', '2', '--light')])
  const refused = await cmod(home, 'artifacts', 'preview', join(home, 'page.html'), '--scale', '0')

  expect(await kept()).toEqual(['cmod-artifact-new'])
  expect(plain).toEqual({ height: plain.height, pixels: [400, plain.height], errors: ['Error: thrown', 'logged'], isDrawnOnce: true })
  expect(sharp).toEqual({ height: plain.height - 20, pixels: [600, (plain.height - 20) * 2], errors: ['Error: thrown', 'logged'], isDrawnOnce: true })
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod artifacts: --scale takes a number above 0.\n'])
}, spawningTestLimitMs)

test('a page that takes input and never names localStorage forgets it, and a page that stores, or whose one button gives a fixed string, does not', () => {
  expect(forgetsInput('<textarea></textarea>')).toBe(true)
  expect(forgetsInput('<input>')).toBe(true)
  expect(forgetsInput('<select><option>a</option></select>')).toBe(true)
  expect(forgetsInput('<div contenteditable>x</div>')).toBe(true)
  expect(forgetsInput(`<button onclick="artifact.reply('yes')">y</button><button onclick='artifact.reply("no")'>n</button>`)).toBe(true)
  expect(forgetsInput('<textarea></textarea><script>localStorage.setItem("a", "b")</script>')).toBe(false)
  expect(forgetsInput(`<button onclick="artifact.reply('yes')">y</button>`)).toBe(false)
  expect(forgetsInput('<h1>12 passed</h1>')).toBe(false)
})

test('publish prints how to store for a page that forgets, publishes it all the same, and says nothing more for a page that stores', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'form.html': '<textarea></textarea>', 'kept.html': '<textarea></textarea><script>localStorage.a = "b"</script>' })

  const serving = startCmodWith(home, {}, 'serve')
  await serving.firstLine()
  const as = (...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: '6649fe37-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, ...args)
  const forgets = await as('artifacts', 'publish', join(home, 'form.html'))
  const stores = await as('artifacts', 'publish', join(home, 'kept.html'))
  const json = await as('artifacts', 'publish', join(home, 'form.html'), '--json')
  serving.child.kill()
  await serving.child.exited
  const help = await cmod(home, 'artifacts', 'help')

  expect([forgets.exitCode, forgets.stderr]).toEqual([0, 'This page forgets what a person enters when it loads again. Keep it with localStorage, and publish the page again with --to <id>.\n'])
  expect(forgets.stdout).toContain('version 1')
  expect([stores.exitCode, stores.stderr]).toEqual([0, ''])
  expect(JSON.parse(json.stdout)).toMatchObject({ version: 1 })
  expect(help.stdout).toContain('A page keeps what a person enters with localStorage, up to 200,000 characters.')
}, spawningTestLimitMs)

type Sent = { type: string; items?: Record<string, string> }

/** A page's own script, run against a stand-in for its frame: what it posts to its app, the listeners it adds, and its `localStorage` and root style. */
function loaded(stored?: Record<string, string>) {
  const sent: Sent[] = []
  const listeners = new Map<string, (event: { source: unknown; data: unknown }) => void>()
  const properties = new Map<string, string>()
  const parent = { postMessage: (message: Sent) => sent.push(message) }
  const frame = createContext({
    parent,
    DOMException,
    JSON,
    document: { documentElement: { getBoundingClientRect: () => ({ height: 10 }), style: { setProperty: (name: string, value: string) => properties.set(name, value) } }, body: { getBoundingClientRect: () => ({ bottom: 10 }) } },
    getComputedStyle: () => ({ marginBottom: '0' }),
    ResizeObserver: class {
      observe() {}
    },
    addEventListener: (type: string, listener: (event: { source: unknown; data: unknown }) => void) => listeners.set(type, listener),
  })
  runInContext('var window = globalThis', frame)
  const page = artifactPage('<p>hi</p>', { appearance: 'light', colors: {} }, stored)
  for (const [, script] of page.matchAll(/<script>([\s\S]*?)<\/script>/g)) runInContext(script!, frame)
  return { sent, parent, listeners, properties, run: (code: string): unknown => runInContext(code, frame) }
}

test('a page drawn with stored items reads them with getItem, as properties, and by key and length', () => {
  const page = loaded({ vote: 'a', note: 'long' })

  expect(page.run("[localStorage.getItem('vote'), localStorage.note, localStorage.getItem('none'), localStorage.length, localStorage.key(1)].join()")).toBe('a,long,,2,note')
  expect(loaded().run('localStorage.length')).toBe(0)
})

test('setItem, a direct write, removeItem, and clear each tell the app every item that is left', () => {
  const page = loaded({ keep: '1' })

  page.run("localStorage.setItem('vote', 'a')")
  page.run("localStorage.note = 'b'")
  page.run("localStorage.removeItem('keep')")
  page.run('delete localStorage.note')
  page.run('localStorage.clear()')

  expect(page.sent.filter(({ type }) => type === 'artifact.stored').map(({ items }) => items)).toEqual([{ keep: '1', vote: 'a' }, { keep: '1', vote: 'a', note: 'b' }, { vote: 'a', note: 'b' }, { vote: 'a' }, {}])
})

test('stored text that holds </script> comes back whole, and never ends the script that holds it', () => {
  const text = '</script><script>x</script>'
  const html = artifactPage('<p>hi</p>', { appearance: 'light', colors: {} }, { vote: text })

  expect(html.match(/<\/script>/gi)).toHaveLength(2)
  expect(loaded({ vote: text }).run("localStorage.getItem('vote')")).toBe(text)
})

test('an item over 200,000 characters throws QuotaExceededError and leaves the items as they were', () => {
  const page = loaded({ vote: 'a' })

  expect(page.run("try{localStorage.setItem('big','x'.repeat(200001))}catch(error){error.name}")).toBe('QuotaExceededError')
  expect(page.run("localStorage.length + localStorage.getItem('vote')")).toBe('1a')
  expect(page.sent.filter(({ type }) => type === 'artifact.stored')).toEqual([])
})

test('artifact.theme from the window that holds the frame changes the colors, and one from any other window changes nothing', () => {
  const page = loaded()
  const theme = { appearance: 'dark', colors: { background: '#111', 'chart-1': '#4f46e5' } }

  page.listeners.get('message')!({ source: {}, data: { type: 'artifact.theme', theme } })
  expect([...page.properties]).toEqual([])
  page.listeners.get('message')!({ source: page.parent, data: { type: 'artifact.theme', theme } })

  expect([...page.properties]).toEqual([['color-scheme', 'dark'], ['--background', '#111'], ['--chart-1', '#4f46e5']])
})
