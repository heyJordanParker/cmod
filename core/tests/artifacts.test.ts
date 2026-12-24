import { expect, test } from 'bun:test'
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
