export type ArtifactId = string

export type ArtifactType = 'text/markdown' | 'text/html'

export type ArtifactTheme = { readonly appearance: 'light' | 'dark'; readonly colors: Readonly<Record<string, string>> }

/** What a page tells its app. `artifact.stored` carries every item of the page's `localStorage` after each change. */
export type ArtifactMessage =
  | { readonly type: 'artifact.reply'; readonly text: string }
  | { readonly type: 'artifact.size'; readonly height: number }
  | { readonly type: 'artifact.stored'; readonly items: Readonly<Record<string, string>> }

/** What an app tells a loaded page: new colors, so it need not load again. */
export type ArtifactThemeMessage = { readonly type: 'artifact.theme'; readonly theme: ArtifactTheme }

/** The most a page can store, in characters, as the browser's own store limits a website. */
export const artifactStoreLimit = 200_000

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

const storeScript = (stored: Readonly<Record<string, string>>) => `let items=new Map(Object.entries(${JSON.stringify(stored).replaceAll('<', '\\u003c')}));const keep=(next)=>{const all=Object.fromEntries(next);if(JSON.stringify(all).length>${artifactStoreLimit})throw new DOMException('A page can store ${artifactStoreLimit} characters.','QuotaExceededError');items=next;send({type:'artifact.stored',items:all})};const store={getItem:(key)=>items.get(String(key))??null,setItem:(key,value)=>keep(new Map(items).set(String(key),String(value))),removeItem:(key)=>keep(new Map([...items].filter(([each])=>each!==String(key)))),clear:()=>keep(new Map()),key:(index)=>[...items.keys()][index]??null,get length(){return items.size}};Object.defineProperty(window,'localStorage',{value:new Proxy(store,{get:(_,key)=>key in store?store[key]:items.get(key),set:(_,key,value)=>(store.setItem(key,value),true),has:(_,key)=>key in store||items.has(key),deleteProperty:(_,key)=>(store.removeItem(key),true)})});`

const themeScript = `addEventListener('message',({source,data})=>{if(source===parent&&data?.type==='artifact.theme'){const root=document.documentElement.style;root.setProperty('color-scheme',data.theme.appearance);for(const [name,value] of Object.entries(data.theme.colors))root.setProperty('--'+name,value)}});`

const reachScript = (stored: Readonly<Record<string, string>>) => `(()=>{const send=(message)=>parent.postMessage(message,'*');${storeScript(stored)}${themeScript}window.artifact={reply:(text)=>send({type:'artifact.reply',text:String(text)})}})()`

const sizeScript = `(()=>{const size=()=>parent.postMessage({type:'artifact.size',height:${artifactHeightScript}},'*');addEventListener('load',size);new ResizeObserver(size).observe(document.documentElement)})()`

// Only a doctype, comments, and <html> may stand before the head's opening tag, so a "<head>" that a page writes later, as in a script's text, stays as it is.
const openingHead = /^(?:\s|<!--[\s\S]*?-->|<!doctype[^>]*>|<html(?:\s[^>]*)?>)*<head(?:\s[^>]*)?>/i

/** The page as a client loads it in a frame: the app's colors as `--name` variables, `artifact.reply(text)` for a button, a message with the page's height at each change, and a `localStorage` that starts with `stored` and tells the app every item at each change. The app answers a `{ type: 'artifact.theme', theme }` message with new colors. */
export function artifactPage(html: string, theme: ArtifactTheme, stored: Readonly<Record<string, string>> = {}): string {
  const variables = Object.entries(theme.colors).map(([name, value]) => {
    if (!isName.test(name) || !isValue.test(value)) throw new Error(`The theme color ${JSON.stringify(name)} is not a color name and a value, such as "chart-1" and "#4f46e5".`)
    return `--${name}:${value}`
  })
  const look = `<style>:where(body){font-family:system-ui,sans-serif}:root{color-scheme:${theme.appearance};${variables.join(';')}}body{background:var(--background);color:var(--foreground)}</style><script>${sizeScript}</script>`
  const reach = `<script>${reachScript(stored)}</script>`
  const head = openingHead.exec(html)?.[0]
  const isClosed = /<\/head>/i.test(html)
  const closed = html.replace(/<\/head>/i, () => `${look}</head>`)
  const page = head === undefined ? closed : `${head}${reach}${closed.slice(head.length)}`
  const first = `${isClosed ? '' : look}${head === undefined ? reach : ''}`
  if (first === '') return page
  const doctype = /^\s*<!doctype[^>]*>/i.exec(page)?.[0]
  return `${doctype ?? (isClosed ? '' : '<!doctype html>')}${first}${page.slice(doctype?.length ?? 0)}`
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
