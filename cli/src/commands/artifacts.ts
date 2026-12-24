import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { artifactViewportHeight } from '@cmodjs/core/src/artifact-height.js'
import { artifactColors, artifactHeightScript, artifactPage, artifactText, type ArtifactTheme } from '@cmodjs/core/src/artifacts.js'
import type { Artifact, InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { boardInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { withScript } from '../script.js'

export const summary = "Publish a page or a Markdown document as an artifact, read its versions, and see a page before it is published."

export const help = `Usage: cmod artifacts <command> [arguments] [--json]

${summary}

  preview <file> [--width <n>] [--scale <n>] [--light]
                                           a picture of the page, its height, and the errors it threw.
                                           --scale 2 draws 2 pixels for each point of --width and height
  publish <file> [--to <id>] [--from <n>] [--title <text>]
                                           a new artifact, or version n+1 of <id>. --from <n> refuses the publish
                                           when <id> is already past version n
  read <id> [--version <n>]                the page's text, the newest version or version n
  list                                     every artifact, newest first
  delete <id>                              as its author or the person

A file is .html or .md. Place an artifact in a post or a reply with ![title](artifact:<id>) on a line of its own.
A page is drawn in the app's colors as var(--name), and the page may call artifact.reply(text) to fill the message box.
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

const chromePaths = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']

const count = (text: string | undefined, name: string): number | undefined => {
  if (text === undefined) return undefined
  const value = Number(text)
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} takes a whole number from 1.`)
  return value
}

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
  if (path === undefined) throw new Error('cmod artifacts takes the path of an .html or .md file.')
  const bytes = await readFile(path)
  const isHtml = /\.html?$/i.test(path)
  const found = isHtml ? artifactViewportHeight(bytes.toString('utf8')) : undefined
  if (found !== undefined) throw new Error(`The page uses ${found}, a height that follows its window. A client makes the page's frame as tall as the page says, so such a page grows without end. Let the content set the height, or use pixels.`)
  const data = isHtml ? Buffer.from(await withPictures(bytes.toString('utf8'), dirname(resolve(path)))) : bytes
  return { data: new Uint8Array(data), name: basename(path), path: resolve(path) }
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
  const as = process.env['CLAUDE_CODE_SESSION_ID'] || null
  return withScript('board', process.cwd(), async (script) => {
    const board = script.serve(boardInterface) as Served
    switch (command) {
      case 'publish': {
        const file = await fileOf(first)
        const from = count(values.from, 'from')
        const artifact = (await board.artifactPublish(as, { data: Buffer.from(file.data).toString('base64'), name: file.name, ...(values.title === undefined ? {} : { title: values.title }), ...(values.to === undefined ? {} : { to: values.to }), ...(from === undefined ? {} : { from }) }))
        out(artifact, `${artifact.id}  version ${artifact.version}\n![${artifact.title}](artifact:${artifact.id})`)
        return 0
      }
      case 'read': {
        if (first === undefined) throw new Error('cmod artifacts read takes the id of an artifact.')
        const version = count(values.version, 'version')
        const read = (await board.artifactRead(as, first, version === undefined ? {} : { version }))
        out(read, read.text)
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

type Preview = { readonly picture: string | null; readonly height: number | null; readonly errors: readonly string[]; readonly text: string }

async function preview(file: { readonly data: Uint8Array; readonly name: string }, width: number, scale: number, appearance: 'light' | 'dark'): Promise<Preview> {
  const source = Buffer.from(file.data).toString('utf8')
  if (/\.(?:md|markdown)$/i.test(file.name)) return { picture: null, height: null, errors: [], text: `${file.name} is Markdown: a client draws its text, so it has no picture. ${artifactText('text/markdown', source).length} characters.` }
  if (!/\.html?$/i.test(file.name)) throw new Error(`${file.name} is not an .html or .md file.`)
  const chrome = chromePaths.find((path) => existsSync(path)) ?? process.env['CHROME_PATH']
  if (chrome === undefined || !existsSync(chrome)) throw new Error('cmod artifacts preview needs Google Chrome or Chromium, and found none.')
  const folder = await mkdtemp(join(tmpdir(), 'cmod-artifact-'))
  const theme: ArtifactTheme = { appearance, colors: colors[appearance] }
  const page = join(folder, 'page.html')
  const picture = join(folder, 'preview.png')
  await writeFile(page, artifactPage(source, theme))
  const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${join(folder, 'profile')}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' })
  try {
    const port = await debuggingPort(join(folder, 'profile', 'DevToolsActivePort'))
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[]
    const target = targets.find((each) => each.type === 'page')
    if (target === undefined) throw new Error('Chrome opened no page.')
    const cdp = await connect(target.webSocketDebuggerUrl)
    const errors: string[] = []
    cdp.on('Runtime.exceptionThrown', (params) => errors.push(String(((params['exceptionDetails'] as { exception?: { description?: string }; text?: string }).exception?.description ?? (params['exceptionDetails'] as { text?: string }).text) ?? 'an error')))
    cdp.on('Log.entryAdded', (params) => {
      const entry = params['entry'] as { level: string; text: string }
      if (entry.level === 'error') errors.push(entry.text)
    })
    await cdp.send('Runtime.enable')
    await cdp.send('Log.enable')
    await cdp.send('Page.enable')
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 600, deviceScaleFactor: scale, mobile: false })
    const loaded = cdp.once('Page.loadEventFired')
    await cdp.send('Page.navigate', { url: `file://${page}` })
    await loaded
    await new Promise((done) => setTimeout(done, 400))
    const measured = (await cdp.send('Runtime.evaluate', { expression: artifactHeightScript, returnByValue: true })) as { result: { value: number } }
    const height = measured.result.value
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
    const shot = (await cdp.send('Page.captureScreenshot', { format: 'png' })) as { data: string }
    await writeFile(picture, Buffer.from(shot.data, 'base64'))
    cdp.close()
    return { picture, height, errors, text: [`picture: ${picture}`, `height: ${height}`, errors.length === 0 ? 'errors: none' : `errors:\n${errors.map((each) => `  ${each}`).join('\n')}`].join('\n') }
  } finally {
    child.kill()
    await new Promise((done) => setTimeout(done, 100))
    await rm(join(folder, 'profile'), { recursive: true, force: true })
    await rm(page, { force: true })
  }
}

async function debuggingPort(path: string): Promise<number> {
  for (let tries = 0; tries < 100; tries += 1) {
    if (existsSync(path)) return Number((await readFile(path, 'utf8')).split('\n')[0])
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error('Chrome did not start.')
}

async function connect(url: string) {
  const socket = new WebSocket(url)
  await new Promise<void>((done, fail) => {
    socket.onopen = () => done()
    socket.onerror = () => fail(new Error('Chrome refused the connection.'))
  })
  let next = 0
  const waiting = new Map<number, (value: unknown) => void>()
  const heard = new Map<string, ((params: Record<string, unknown>) => void)[]>()
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string }; method?: string; params?: Record<string, unknown> }
    if (message.id !== undefined) waiting.get(message.id)?.(message.error === undefined ? message.result : Promise.reject(new Error(message.error.message)))
    else if (message.method !== undefined) for (const listener of heard.get(message.method) ?? []) listener(message.params ?? {})
  }
  return {
    send: (method: string, params: Record<string, unknown> = {}) => new Promise<unknown>((done, fail) => {
      next += 1
      waiting.set(next, (value) => (value instanceof Promise ? value.then(done, fail) : done(value)))
      socket.send(JSON.stringify({ id: next, method, params }))
    }),
    on: (method: string, listener: (params: Record<string, unknown>) => void) => void heard.set(method, [...(heard.get(method) ?? []), listener]),
    once: (method: string) => new Promise<void>((done) => heard.set(method, [...(heard.get(method) ?? []), () => done()])),
    close: () => socket.close(),
  }
}
