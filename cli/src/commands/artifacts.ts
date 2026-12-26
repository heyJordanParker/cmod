import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { artifactViewportHeight } from '@cmodjs/core/src/artifact-height.js'
import { artifactColors, artifactHeightScript, artifactPage, artifactStoreLimit, artifactText, optionsOf, type ArtifactTheme } from '@cmodjs/core/src/artifacts.js'
import { timeLabel } from '@cmodjs/core/src/references.js'
import type { Artifact, InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { boardInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { unsaid } from '../board/identity.js'
import { folderKeptForADay } from '../files.js'
import { commandAccount, capture } from '../process.js'
import { withScript } from '../script.js'

export const summary = "Publish a page, a Markdown document, or a file of options as an artifact, read its versions and answers, and see a page before it is published."

export const help = `Usage: cmod artifacts <command> [arguments] [--json]

${summary}

  preview <file> [--width <n>] [--scale <n>] [--light]
                                           a picture of the page, its height, and the errors it threw.
                                           --scale 2 draws 2 pixels for each point of --width and height
  publish <file> [--to <id>] [--from <n>] [--title <text>]
                                           a new artifact, or version n+1 of <id>. --from <n> refuses the publish
                                           when <id> is already past version n
  read <id> [--version <n>]                the page's text, the newest version or version n, and each answer given
  list                                     every artifact, newest first
  delete <id>                              as its author or the person

A file is .html, .md, or .json. Place an artifact in a post or a reply with ![title](artifact:<id>) on a line of its own.
A .json file holds options to choose from, which each app draws itself:
  {"questions": [{"question": "Which chart should we draw?", "header": "Chart", "multiSelect": false,
    "options": [{"label": "The flow", "description": "Left to right", "preview": "Markdown, as in a post"}]}]}
Each question needs its text, a short header, and options with a label. The rest is optional.
A page is drawn in the app's colors as var(--name), and the page may call artifact.reply(text) to answer you, which the app sends.
An answer reaches the agent whose post placed the artifact, as a <board-event> artifact.answered.
A page keeps what a person enters with localStorage, up to ${artifactStoreLimit.toLocaleString('en-US')} characters.
The colors: ${artifactColors.join(', ')}.`

type Served = InterfaceProvider<typeof boardInterface>

const options = {
  json: { type: 'boolean' },
  to: { type: 'string' },
  from: { type: 'string' },
  title: { type: 'string' },
  version: { type: 'string' },
  width: { type: 'string' },
  scale: { type: 'string' },
  light: { type: 'boolean' },
} as const

const colors = {
  dark: { background: '#0a0a0a', foreground: '#fafafa', card: '#171717', 'card-foreground': '#fafafa', muted: '#262626', 'muted-foreground': '#a3a3a3', primary: '#e5e5e5', 'primary-foreground': '#171717', border: '#2a2a2a', destructive: '#f87171', 'chart-1': '#60a5fa', 'chart-2': '#34d399', 'chart-3': '#fbbf24', 'chart-4': '#f472b6', 'chart-5': '#a78bfa' },
  light: { background: '#ffffff', foreground: '#0a0a0a', card: '#ffffff', 'card-foreground': '#0a0a0a', muted: '#f5f5f5', 'muted-foreground': '#737373', primary: '#171717', 'primary-foreground': '#fafafa', border: '#e5e5e5', destructive: '#dc2626', 'chart-1': '#2563eb', 'chart-2': '#059669', 'chart-3': '#d97706', 'chart-4': '#db2777', 'chart-5': '#7c3aed' },
} as const

const count = (text: string | undefined, name: string): number | undefined => {
  if (text === undefined) return undefined
  const value = Number(text)
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} takes a whole number from 1.`)
  return value
}

const nextFrame = 'new Promise((done)=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(1))))'

const pictureTypes: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml' }

/** The page with each picture of this computer, such as `<img src="chart.png">` or `url(/tmp/chart.png)`, stored inside it as a data address. */
export async function withPictures(html: string, folder: string): Promise<string> {
  const pattern = /\b(src\s*=\s*(["']))(.*?)\2|url\(\s*(["']?)([^"')]*)\4\s*\)/gi
  const pictures = new Map<string, string>()
  for (const match of html.matchAll(pattern)) {
    const address = match[3] ?? match[5] ?? ''
    if (address === '' || /^(?:[a-z][a-z0-9+.-]*:(?!\/\/\/)|\/\/|#)/i.test(address) || pictures.has(address)) continue
    const path = address.startsWith('file://') ? address.slice('file://'.length) : resolve(folder, address)
    const type = pictureTypes[extname(path).toLowerCase()]
    if (type === undefined) continue
    if (!existsSync(path)) throw new Error(`The page shows ${address}, which is no file on this computer. Publish a page that holds its pictures, or one that names an https address.`)
    pictures.set(address, `data:${type};base64,${(await readFile(path)).toString('base64')}`)
  }
  return html.replace(pattern, (whole, _src: string | undefined, _quote: string | undefined, address: string | undefined, _urlQuote: string | undefined, urlAddress: string | undefined) => {
    const held = pictures.get(address ?? urlAddress ?? '')
    return held === undefined ? whole : whole.replace(address ?? urlAddress ?? '', held)
  })
}

export async function fileOf(path: string | undefined) {
  if (path === undefined) throw new Error('cmod artifacts takes the path of an .html, .md, or .json file.')
  const bytes = await readFile(path)
  const isHtml = /\.html?$/i.test(path)
  const found = isHtml ? artifactViewportHeight(bytes.toString('utf8')) : undefined
  if (found !== undefined) throw new Error(`The page uses ${found}, a height that follows its window. A client makes the page's frame as tall as the page says, so such a page grows without end. Let the content set the height, or use pixels.`)
  const data = isHtml ? Buffer.from(await withPictures(bytes.toString('utf8'), dirname(resolve(path)))) : bytes
  return { data: new Uint8Array(data), name: basename(path), path: resolve(path) }
}

/** Whether a page takes input and never names `localStorage`, so a person's entries are gone when it loads again. */
export function forgetsInput(html: string): boolean {
  if (html.includes('localStorage')) return false
  const replies = new Set([...html.matchAll(/artifact\.reply\(\s*(['"`])(.*?)\1\s*\)/g)].map((match) => match[2]))
  return /<(?:input|textarea|select)\b|contenteditable/i.test(html) || replies.size > 1
}

const artifactLine = (each: Artifact) => `${each.id}  v${each.version}  ${each.type}  ${each.title}`

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options })
  const [command, first] = positionals
  if (command === undefined || command === 'help') {
    process.stdout.write(`${help}\n`)
    return 0
  }
  const out = (json: unknown, text: string) => process.stdout.write(values.json ? `${JSON.stringify(json)}\n` : `${text}\n`)
  if (command === 'preview') {
    const file = await fileOf(first)
    const scale = Number(values.scale ?? 1)
    if (!Number.isFinite(scale) || scale <= 0) throw new Error('--scale takes a number above 0.')
    const result = await preview(file, count(values.width, 'width') ?? 800, scale, values.light ? 'light' : 'dark')
    out(result, result.text)
    return result.errors.length === 0 ? 0 : 1
  }
  const as = commandAccount() ?? unsaid()
  return withScript('board', process.cwd(), async (script) => {
    const board = script.serve(boardInterface) as Served
    switch (command) {
      case 'publish': {
        const file = await fileOf(first)
        const from = count(values.from, 'from')
        if (/\.html?$/i.test(file.name) && forgetsInput(Buffer.from(file.data).toString('utf8'))) process.stderr.write(`This page forgets what a person enters when it loads again. Keep it with localStorage, and publish the page again with --to <id>.\n`)
        const artifact = (await board.artifactPublish(as, { data: Buffer.from(file.data).toString('base64'), name: file.name, ...(values.title === undefined ? {} : { title: values.title }), ...(values.to === undefined ? {} : { to: values.to }), ...(from === undefined ? {} : { from }) }))
        out(artifact, `${artifact.id}  version ${artifact.version}\n![${artifact.title}](artifact:${artifact.id})`)
        return 0
      }
      case 'read': {
        if (first === undefined) throw new Error('cmod artifacts read takes the id of an artifact.')
        const version = count(values.version, 'version')
        const read = (await board.artifactRead(as, first, version === undefined ? {} : { version }))
        const answers = (await board.artifactAnswers(as, first))
        const answered = answers.map((each) => `\n\nanswered  version ${each.version} · ${each.by.name} · ${timeLabel(each.createdAt)} · ${'post' in each.on ? `on #${each.on.post}` : `in session ${each.on.session}`}\n${each.text}`)
        out({ ...read, answers }, `${read.text}${answered.join('')}`)
        return 0
      }
      case 'list': {
        const all = await board.artifacts(as)
        out(all, all.map(artifactLine).join('\n') || 'no artifacts')
        return 0
      }
      case 'delete': {
        if (first === undefined) throw new Error('cmod artifacts delete takes the id of an artifact.')
        await board.artifactDelete(as, first)
        out({ ok: true }, `deleted ${first}`)
        return 0
      }
      default:
        throw new Error(`cmod artifacts has no command ${command}. Run cmod artifacts help.`)
    }
  })
}

type BrowserStep = { readonly success: boolean; readonly error: string | null; readonly result: { readonly result?: unknown; readonly errors?: readonly { readonly text: string }[]; readonly messages?: readonly { readonly type: string; readonly text: string }[] } | null }

type Preview = { readonly picture: string | null; readonly height: number | null; readonly errors: readonly string[]; readonly text: string }

async function preview(file: { readonly data: Uint8Array; readonly name: string }, width: number, scale: number, appearance: 'light' | 'dark'): Promise<Preview> {
  const source = Buffer.from(file.data).toString('utf8')
  if (/\.(?:md|markdown)$/i.test(file.name)) return { picture: null, height: null, errors: [], text: `${file.name} is Markdown: a client draws its text, so it has no picture. ${artifactText('text/markdown', source).length} characters.` }
  if (/\.json$/i.test(file.name)) {
    optionsOf(source)
    return { picture: null, height: null, errors: [], text: `${file.name} is a file of options: a client draws its questions, so it has no picture.` }
  }
  if (!/\.html?$/i.test(file.name)) throw new Error(`${file.name} is not an .html, .md, or .json file.`)
  const agentBrowser = Bun.which('agent-browser', { PATH: process.env['PATH'] ?? '' })
  if (agentBrowser === null) throw new Error('cmod artifacts preview needs agent-browser, and finds none on PATH. Install it with npm install -g agent-browser, then agent-browser install.')
  const folder = await folderKeptForADay('cmod-artifact-')
  const theme: ArtifactTheme = { appearance, colors: colors[appearance] }
  const page = join(folder, 'page.html')
  const picture = join(folder, 'preview.png')
  await writeFile(page, artifactPage(source, theme))
  // Chrome on a Mac ignores TMPDIR, and leaves a folder of its own where MAC_CHROMIUM_TMPDIR says. It does not start when that folder is missing.
  const browserFolder = join(folder, 'browser')
  await mkdir(browserFolder)
  const env = { ...process.env, MAC_CHROMIUM_TMPDIR: browserFolder }
  const session = `c${randomUUID().slice(0, 8)}`
  const browse = async (commands: readonly (readonly string[])[]) => {
    const { stdout, stderr } = await capture([agentBrowser, '--session', session, 'batch', '--bail', '--json'], { env, stdin: { text: JSON.stringify(commands) } })
    const steps = stdout.trim() === '' ? [] : [JSON.parse(stdout) as BrowserStep | BrowserStep[]].flat()
    const failed = steps.find((each) => !each.success)
    if (failed !== undefined || steps.length < commands.length) throw new Error(`agent-browser drew no picture of the page: ${failed?.error ?? (stderr.trim() || stdout.trim())}`)
    return steps.map((each) => each.result)
  }
  const viewport = (height: number) => ['set', 'viewport', String(width), String(height), String(scale)]
  try {
    const [, , , measured] = await browse([viewport(600), ['open', `file://${page}`], ['wait', '400'], ['eval', artifactHeightScript]])
    const height = measured?.result as number
    const [, , , thrown, logged] = await browse([viewport(height), ['eval', nextFrame], ['screenshot', picture], ['errors'], ['console']])
    const errors = [...(thrown?.errors ?? []).map((each) => each.text), ...(logged?.messages ?? []).filter((each) => each.type === 'error').map((each) => each.text)]
    return { picture, height, errors, text: [`picture: ${picture}`, `height: ${height}`, errors.length === 0 ? 'errors: none' : `errors:\n${errors.map((each) => `  ${each}`).join('\n')}`].join('\n') }
  } finally {
    await capture([agentBrowser, '--session', session, 'close'], { env })
    await rm(browserFolder, { recursive: true, force: true })
    await rm(page, { force: true })
  }
}
