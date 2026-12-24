export type ArtifactId = string

export type ArtifactType = 'text/markdown' | 'text/html'

export type ArtifactTheme = { readonly appearance: 'light' | 'dark'; readonly colors: Readonly<Record<string, string>> }

export type ArtifactMessage = { readonly type: 'artifact.reply'; readonly text: string } | { readonly type: 'artifact.size'; readonly height: number }

/** The color names a page may use as `var(--name)`, T3 Code's, so a page made for one app looks right in the other. */
export const artifactColors = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'border',
  'input',
  'ring',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
] as const

const placed = /!\[[^\]\n]*\]\(artifact:(ar_[a-z2-7]{12})\)/g

/** The artifacts a post or a reply places with `![title](artifact:<id>)`, in order, each once, and none in code. */
export function artifactsIn(markdown: string): ArtifactId[] {
  const found = markdown
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .filter((_part, index) => index % 2 === 0)
    .flatMap((part) => [...part.matchAll(placed)].map((match) => match[1] as string))
  return [...new Set(found)]
}

const isName = /^[a-z][a-z0-9-]*$/

const isValue = /^[^;{}<>\\]+$/

/** The page's content height, which its frame's own height does not hold up. */
export const artifactHeightScript = 'Math.ceil(Math.max(document.documentElement.getBoundingClientRect().height,document.body.getBoundingClientRect().bottom+parseFloat(getComputedStyle(document.body).marginBottom)))'

const sizeScript = `(()=>{const send=(message)=>parent.postMessage(message,'*');window.artifact={reply:(text)=>send({type:'artifact.reply',text:String(text)})};const size=()=>send({type:'artifact.size',height:${artifactHeightScript}});addEventListener('load',size);new ResizeObserver(size).observe(document.documentElement)})()`

/** The page as a client loads it in a frame: the app's colors as `--name` variables, `artifact.reply(text)` for a button, and a message with the page's height at each change. */
export function artifactPage(html: string, theme: ArtifactTheme): string {
  const variables = Object.entries(theme.colors).map(([name, value]) => {
    if (!isName.test(name) || !isValue.test(value)) throw new Error(`The theme color ${JSON.stringify(name)} is not a color name and a value, such as "chart-1" and "#4f46e5".`)
    return `--${name}:${value}`
  })
  const added = `<style>:where(body){font-family:system-ui,sans-serif}:root{color-scheme:${theme.appearance};${variables.join(';')}}body{background:var(--background);color:var(--foreground)}</style><script>${sizeScript}</script>`
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${added}</head>`)
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0]
  return doctype === undefined ? `<!doctype html>${added}${html}` : `${doctype}${added}${html.slice(doctype.length)}`
}

/** The words of a page, for a search: an HTML page without its scripts, styles, and tags. */
export function artifactText(type: ArtifactType, source: string): string {
  if (type === 'text/markdown') return source
  return source
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const tagBody = String.raw`(?:=[\t\n\f\r ]*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\s>]*)|[^>])*`
const styleSources = new RegExp(
  String.raw`<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<script(?=[\s/>])(${tagBody})(?:>|$)([\s\S]*?)(?:<\/script\s*>|$)|<style(?=[\s/>])${tagBody}(?:>|$)([\s\S]*?)(?:<\/style\s*>|$)|<[a-z](${tagBody})`,
  'gi',
)
const styleAttributes = /\sstyle\s*=\s*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\s>]+))|=\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\s>]*)/gi
const scriptStyles = /<!--[\s\S]*?(?:-->|$)|<style(?=[\s/>])[^>]*(?:>|$)([\s\S]*?)(?:<\/style\s*>|$)|\sstyle\s*=\s*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\s>]+))/gi
const heightLength = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?[sld]?v(?:h|b|max)(?![\w-])`
const heightInScript = new RegExp(String.raw`(?<![\w.+/\\-])${heightLength}`, 'i')
const heightInCss = new RegExp(
  String.raw`\\[\s\S][\w-]*|url\((?!\s*["'])[^)]*\)?|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n\f])*"?|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n\f])*'?|((?<![\w.+\\-])${heightLength})`,
  'gi',
)

const characterReferences: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

function decodedAttribute(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([a-f\d]+)|([a-z]+));?/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name !== undefined) return characterReferences[name.toLowerCase()] ?? whole
    const codePoint = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16)
    return codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff) ? '\ufffd' : String.fromCodePoint(codePoint)
  })
}

const firstHeightIn = (css: string): string | undefined => {
  for (const [, found] of css.matchAll(heightInCss)) if (found !== undefined) return found
  return undefined
}

const heightInStyleAttributes = (tag: string): string | undefined => {
  for (const [, ...values] of tag.matchAll(styleAttributes)) {
    for (const css of values as (string | undefined)[]) {
      const found = css === undefined ? undefined : firstHeightIn(decodedAttribute(css))
      if (found !== undefined) return found
    }
  }
  return undefined
}

const heightInScriptStyles = (script: string): string | undefined => {
  for (const [, ...captures] of script.matchAll(scriptStyles)) {
    for (const css of captures as (string | undefined)[]) {
      const found = css === undefined ? undefined : heightInScript.exec(css)?.[0]
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** The first length in a page's styles that follows its window's height, such as `100vh`, or `undefined`. A client makes its frame as tall as the page says, so such a page grows without end. Comments, text, and inlined pictures pass. */
export function artifactViewportHeight(html: string): string | undefined {
  for (const [, scriptTag, script, sheet, tag] of html.matchAll(styleSources)) {
    const found = script !== undefined ? (heightInStyleAttributes(scriptTag ?? '') ?? heightInScriptStyles(script)) : tag !== undefined ? heightInStyleAttributes(tag) : firstHeightIn(sheet ?? '')
    if (found !== undefined) return found
  }
  return undefined
}
