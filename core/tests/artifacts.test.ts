import { expect, test } from 'bun:test'
import { artifactViewportHeight } from '../src/artifact-height.js'
import { artifactPage, artifactsIn } from '../src/artifacts.js'

test('artifactsIn finds each artifact a post or a reply places, once, in order, and none in code', () => {
  const text = 'Chart:\n![Tests](artifact:ar_abcdefghijkl)\nAgain ![Tests](artifact:ar_abcdefghijkl) and ![Map](artifact:ar_mnopqrstuvwx)\n`![in code](artifact:ar_222222222222)`\n```\n![in a block](artifact:ar_333333333333)\n```\n![not an id](artifact:abc)'

  expect(artifactsIn(text)).toEqual(['ar_abcdefghijkl', 'ar_mnopqrstuvwx'])
})

test('artifactPage gives a page the colors of the app, a reply function, and its height, in its head or ahead of it', () => {
  const theme = { appearance: 'dark', colors: { background: '#111', 'chart-1': '#4f46e5' } } as const

  const withHead = artifactPage('<html><head><title>T</title></head><body>hi</body></html>', theme)
  const bare = artifactPage('<p>hi</p>', theme)

  expect(withHead).toContain('--background:#111;--chart-1:#4f46e5')
  expect(withHead).toContain('color-scheme:dark')
  expect(withHead.indexOf('artifact.reply')).toBeLessThan(withHead.indexOf('</head>'))
  expect(withHead).toContain("type:'artifact.size'")
  expect(bare.endsWith('<p>hi</p>')).toBe(true)
  expect(bare.startsWith('<!doctype html><style>')).toBe(true)
  expect(artifactPage('<!DOCTYPE html><p>hi</p>', theme).startsWith('<!DOCTYPE html>')).toBe(true)
})

test('artifactPage refuses a color that would end its own style', () => {
  expect(() => artifactPage('<p>hi</p>', { appearance: 'light', colors: { background: '#fff}</style><script>x' } })).toThrow('theme color "background"')
})

test('artifactViewportHeight names a height that follows the window in a style block, a style attribute, and a style a script writes', () => {
  expect(artifactViewportHeight('<style>body{min-height:100vh}</style>')).toBe('100vh')
  expect(artifactViewportHeight('<div style="height: 50.5dvh">x</div>')).toBe('50.5dvh')
  expect(artifactViewportHeight("<div style='height:2svh'>x</div>")).toBe('2svh')
  expect(artifactViewportHeight('<div style="height:100&#118;h">x</div>')).toBe('100vh')
  expect(artifactViewportHeight('<script>box.innerHTML = \'<div style="min-height:100vmax">x</div>\'</script>')).toBe('100vmax')
  expect(artifactViewportHeight('<script>el.innerHTML = "<style>a{height:10lvh}</style>"</script>')).toBe('10lvh')
  expect(artifactViewportHeight('<style>a{height:14px/3vb}</style>')).toBe('3vb')
})

test('artifactViewportHeight lets pass the same words in text, a comment, a picture, and a width unit', () => {
  expect(artifactViewportHeight('<p>Use 100vh for full height</p>')).toBeUndefined()
  expect(artifactViewportHeight('<!-- <style>a{height:100vh}</style> --><p>hi</p>')).toBeUndefined()
  expect(artifactViewportHeight('<style>/* 100vh */ a{content:"100vh";width:100vw;height:50vmin}</style>')).toBeUndefined()
  expect(artifactViewportHeight('<img src="data:image/png;base64,AAA1vhAAA"><div title="style=100vh">x</div>')).toBeUndefined()
  expect(artifactViewportHeight('<style>.h-100vmax{color:red}</style>')).toBeUndefined()
})

test('artifactPage sets the system font under the page, so one that names a font keeps it', () => {
  expect(artifactPage('<p>hi</p>', { appearance: 'light', colors: {} })).toContain(':where(body){font-family:system-ui,sans-serif}')
})

test('artifactPage keeps stored text that reads like a replacement pattern whole, in a page with a </head> and in one without', () => {
  const text = "pay $$50, not $& or $'x"
  const theme = { appearance: 'light', colors: {} } as const

  for (const html of ['<html><head></head><body>x</body></html>', '<p>x</p>']) {
    const page = artifactPage(html, theme, { vote: text })
    expect(page).toContain(JSON.stringify({ vote: text }).replaceAll('<', '\\u003c'))
    expect(page.endsWith(html.slice(html.indexOf('</head>') < 0 ? 0 : html.indexOf('</head>')))).toBe(true)
  }
})

test("artifactPage puts the storage and the reply function ahead of the scripts in a page's own head, and keeps its colors after the page's styles", () => {
  const theme = { appearance: 'light', colors: {} } as const
  const head = '<script>own()</script><style>body{color:red}</style></head>'

  for (const html of [`<html><head>${head}<body>x</body></html>`, `<!doctype html>\n<!-- votes -->\n<html lang="en">\n<head data-page="votes">${head}x`]) {
    const page = artifactPage(html, theme)
    expect(page.indexOf("'localStorage'")).toBeGreaterThan(-1)
    expect(page.indexOf("'localStorage'")).toBeLessThan(page.indexOf('own()'))
    expect(page.indexOf('window.artifact=')).toBeLessThan(page.indexOf('own()'))
    expect(page.indexOf('body{background:var(--background)')).toBeGreaterThan(page.indexOf('body{color:red}'))
  }
})

test('artifactPage gives a page with no <head> its script after the doctype, ahead of a script in its <header>, and leaves a <head> the page writes in a script alone', () => {
  const theme = { appearance: 'light', colors: {} } as const
  const html = '<!doctype html><header><script>own("<head>")</script></header>'

  const page = artifactPage(html, theme)

  expect(page.startsWith('<!doctype html><')).toBe(true)
  expect(page.indexOf('window.artifact=')).toBeLessThan(page.indexOf('<header>'))
  expect(page.endsWith(html.slice('<!doctype html>'.length))).toBe(true)
})
