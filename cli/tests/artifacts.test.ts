import { expect, spyOn, test } from 'bun:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileOf, run, withPictures } from '../src/commands/artifacts.js'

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

test('preview --scale draws each point of the page as that many pixels, with the same layout and height, and refuses a scale that is no positive number', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'artifact-scale-'))
  const page = join(folder, 'page.html')
  await writeFile(page, '<div style="height:50vw;width:50%;background:red"></div>')
  const drawn = async (...flags: string[]) => {
    const written = spyOn(process.stdout, 'write').mockImplementation(() => true)
    await run(['preview', page, '--width', '400', '--json', ...flags])
    const { picture, height } = JSON.parse(String(written.mock.calls[0]?.[0])) as { picture: string; height: number }
    written.mockRestore()
    const png = await readFile(picture)
    await rm(dirname(picture), { recursive: true, force: true })
    return { height, pixels: [png.readUInt32BE(16), png.readUInt32BE(20)] }
  }

  const plain = await drawn()
  const sharp = await drawn('--scale', '2')

  expect(plain.pixels).toEqual([400, plain.height])
  expect(sharp).toEqual({ height: plain.height, pixels: [800, plain.height * 2] })
  await expect(run(['preview', page, '--scale', '0'])).rejects.toThrow('--scale takes a number above 0.')
  await rm(folder, { recursive: true, force: true })
}, 60_000)
