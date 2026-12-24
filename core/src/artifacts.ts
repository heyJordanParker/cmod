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
