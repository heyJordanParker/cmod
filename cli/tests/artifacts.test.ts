import { expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { fileOf, run, withPictures } from '../src/commands/artifacts.js'
import { cmod, cmodWith, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'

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
    const { stdout } = await cmodWith(home, { HOME: from }, 'artifacts', 'preview', join(home, 'page.html'), '--json', ...flags)
    const { picture, height, errors } = JSON.parse(stdout) as { picture: string; height: number; errors: string[] }
    const png = await readFile(picture)
    const at = topRow(png)
    return { height, pixels: [png.readUInt32BE(16), png.readUInt32BE(20)], errors: errors.map((each) => each.split('\n')[0]), isDrawnOnce: at(10) === '255,0,0' && at(510) !== '255,0,0' }
  }

  const [plain, sharp] = await Promise.all([preview(home, '--width', '400'), preview(homedir(), '--width', '300', '--scale', '2', '--light')])
  const refused = await cmod(home, 'artifacts', 'preview', join(home, 'page.html'), '--scale', '0')

  expect(plain).toEqual({ height: plain.height, pixels: [400, plain.height], errors: ['Error: thrown', 'logged'], isDrawnOnce: true })
  expect(sharp).toEqual({ height: plain.height - 20, pixels: [600, (plain.height - 20) * 2], errors: ['Error: thrown', 'logged'], isDrawnOnce: true })
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod artifacts: --scale takes a number above 0.\n'])
}, spawningTestLimitMs)
