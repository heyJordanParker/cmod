/// <reference lib="dom" />

import type { ElementData, HandlerData } from '@cmodjs/core/src/runtime/web.js'

export type Group = 'computer' | 'needs' | 'replied' | 'working' | 'idle'

export type AgentRow = {
  readonly id: string
  readonly title: string
  readonly color?: string
  readonly project: string
  readonly group: Group
  readonly reason: string
  readonly at: string
  readonly isUnread: boolean
}

export type UiUnit = { readonly mod: string; readonly id: string; readonly title: string }

export type UnitTab = { readonly key: string; readonly label: string; readonly isClosable: boolean }

export type FeedItem =
  | { readonly id: string; readonly kind: 'prompt' | 'reply' | 'tool' | 'row'; readonly text: string; readonly drawing?: ElementData; readonly isError?: true }
  | { readonly id: string; readonly kind: 'fold'; readonly text: string; readonly onPress: HandlerData; readonly items: readonly FeedItem[] }

export type OpenAgent = {
  readonly row: AgentRow
  readonly model: string
  readonly contextPercent?: number
  readonly isWorking: boolean
  readonly state?: string
  readonly waiting?: string
  readonly feed: readonly FeedItem[]
  readonly tabs: readonly UnitTab[]
  readonly pages: readonly UiUnit[]
  readonly page?: ElementData
  readonly isComputer?: true
}

export type QuickEntry = { readonly place: string; readonly tab: string; readonly label: string }

export type Screen = {
  readonly rows: readonly AgentRow[]
  readonly quick?: readonly QuickEntry[]
  readonly cursor?: string
  readonly open?: OpenAgent
  readonly tab: string
  readonly isIdleOpen: boolean
  readonly isPlaceShown: boolean
  readonly focus: 'row' | 'prompt'
  readonly sent: number
  readonly notice?: string
}

export type PressInput = { readonly kind: string; readonly key: string; readonly value?: string; readonly href?: string }

export type On = (key: string, run: (input: PressInput) => void) => HandlerData

export type ScreenActions = {
  move(by: number): void
  open(session: string): void
  done(): void
  unread(): void
  toggleIdle(): void
  showTab(tab: string): void
  closeTab(tab: string): void
  openPage(page: UiUnit): void
  prompt(text: string): void
  stop(): void
  jump(place: string, tab: string): void
  showList(): void
}

export const conversationTab = 'conversation'

export const listColumns = 46

const groupTitles: Readonly<Record<Group, string>> = { computer: 'This computer', needs: 'Needs you', replied: 'Replied', working: 'Working', idle: 'Idle' }

export const groupOrder: readonly Group[] = ['computer', 'needs', 'replied', 'working', 'idle']

type Children = ElementData | string | readonly (ElementData | string)[]

type BoxProps = {
  readonly key?: string
  readonly flexDirection?: 'row' | 'column'
  readonly flexWrap?: 'wrap'
  readonly flexGrow?: number
  readonly flexShrink?: number
  readonly alignItems?: 'flex-start'
  readonly width?: number
  readonly minWidth?: number
  readonly height?: string
  readonly paddingX?: number
  readonly marginBottom?: number
  readonly rowGap?: number
  readonly columnGap?: number
  readonly backgroundColor?: string
  readonly children?: Children
}

type TextProps = {
  readonly bold?: boolean
  readonly dimColor?: boolean
  readonly inverse?: boolean
  readonly color?: string
  readonly size?: 'heading'
  readonly wrap?: 'truncate-end'
  readonly children: Children
}

type ButtonProps = {
  readonly key: string
  readonly label?: string
  readonly plain?: boolean
  readonly hotkey?: string
  readonly dimColor?: boolean
  readonly autoFocus?: boolean
  readonly children?: ElementData
  readonly onPress: HandlerData
}

type InputProps = { readonly key: string; readonly rows: number; readonly placeholder: string; readonly submitLabel: string; readonly autoFocus?: boolean; readonly onSubmit: HandlerData }

type MarkdownProps = { readonly key: string; readonly text: string }

function Box(props: BoxProps): ElementData {
  return { $cmodElement: 'Box', props }
}

function Text(props: TextProps): ElementData {
  return { $cmodElement: 'Text', props }
}

function Button(props: ButtonProps): ElementData {
  return { $cmodElement: 'Button', props }
}

function Input(props: InputProps): ElementData {
  return { $cmodElement: 'Input', props }
}

function Markdown(props: MarkdownProps): ElementData {
  return { $cmodElement: 'Markdown', props }
}

export function visibleRows(screen: Pick<Screen, 'rows' | 'cursor' | 'isIdleOpen'>): AgentRow[] {
  return groupOrder.flatMap((group) => screen.rows.filter((row) => row.group === group && (group !== 'idle' || screen.isIdleOpen || row.id === screen.cursor)))
}

export function appScreen(screen: Screen, actions: ScreenActions, on: On): ElementData {
  const shown = visibleRows(screen)
  const rowOf = (row: AgentRow) => {
    const isCursor = row.id === screen.cursor
    return Button({
      plain: true,
      key: `row:${row.id}`,
      ...(isCursor && screen.focus === 'row' ? { autoFocus: true } : {}),
      onPress: on(`row:${row.id}`, () => actions.open(row.id)),
      children: Box({
        flexDirection: 'column',
        paddingX: 1,
        ...(isCursor ? { backgroundColor: 'userMessageBackground' } : {}),
        children: [
          Text({ wrap: 'truncate-end', children: [Text({ color: row.color ?? 'inactive', children: '● ' }), Text({ dimColor: true, children: `${row.project}  ` }), Text({ bold: row.isUnread, children: row.title })] }),
          Text({ wrap: 'truncate-end', dimColor: !row.isUnread && row.group !== 'needs', ...(row.group === 'needs' ? { color: 'warning' } : {}), children: row.reason }),
        ],
      }),
    })
  }
  const groups = groupOrder.flatMap((group) => {
    const all = screen.rows.filter((row) => row.group === group)
    if (all.length === 0) return []
    const heading =
      group === 'idle'
        ? Button({ plain: true, key: 'idle', label: `${screen.isIdleOpen ? '▾' : '▸'} ${groupTitles[group]} ${all.length}`, onPress: on('idle', actions.toggleIdle) })
        : Text({ bold: true, ...(group === 'needs' ? { color: 'warning' } : {}), children: `${groupTitles[group]} ${all.length}` })
    return [Box({ key: `group:${group}`, flexDirection: 'column', marginBottom: 1, children: [heading, ...shown.filter((row) => row.group === group).map(rowOf)] })]
  })
  const keyBar = Box({
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 2,
    children: [
      Button({ plain: true, key: 'next', hotkey: 'j', label: 'next', onPress: on('next', () => actions.move(1)) }),
      Button({ plain: true, key: 'previous', hotkey: 'k', label: 'previous', onPress: on('previous', () => actions.move(-1)) }),
      Button({ plain: true, key: 'done', hotkey: 'e', label: 'done', onPress: on('done', actions.done) }),
      Button({ plain: true, key: 'unread', hotkey: 'u', label: 'unread', onPress: on('unread', actions.unread) }),
      Text({ dimColor: true, children: 'enter: open  esc: list' }),
    ],
  })
  const list = Box({
    key: 'list',
    flexDirection: 'column',
    width: listColumns,
    flexShrink: 0,
    paddingX: 1,
    children: [Box({ flexDirection: 'column', flexGrow: 1, children: groups.length === 0 ? [Text({ dimColor: true, children: 'No Claude Code session runs now. Start one, and it shows here.' })] : groups }), keyBar],
  })
  const quick = Box({
    key: 'quick',
    flexDirection: 'column',
    children: (screen.quick ?? []).map((entry) => Button({ plain: true, key: `quick:${entry.place}:${entry.tab}`, label: entry.label, onPress: on(`quick:${entry.place}:${entry.tab}`, () => actions.jump(entry.place, entry.tab)) })),
  })
  return Box({ key: screen.isPlaceShown ? 'shows:open' : 'shows:list', flexDirection: 'row', height: '100%', children: [list, screen.open === undefined ? Box({ flexGrow: 1 }) : openView(screen, screen.open, actions, on), quick] })
}

function feedItem(item: FeedItem): ElementData {
  if (item.kind === 'fold') return Box({ key: `fold:${item.id}`, flexDirection: 'column', children: [Button({ plain: true, key: `fold:${item.id}:press`, label: item.text, dimColor: true, onPress: item.onPress }), ...item.items.map(feedItem)] })
  if (item.kind === 'prompt') return item.drawing ?? Box({ key: `message:${item.id}`, paddingX: 1, backgroundColor: 'userMessageBackground', children: Text({ children: `› ${item.text}` }) })
  if (item.kind === 'reply') return item.drawing ?? Markdown({ key: `message:${item.id}`, text: item.text })
  if (item.kind === 'row') return item.drawing ?? Text({ ...(item.isError === true ? { color: 'error' } : { dimColor: true }), children: item.text })
  return Text({ dimColor: true, wrap: 'truncate-end', children: `⏺ ${item.text}` })
}

function openView(screen: Screen, open: OpenAgent, actions: ScreenActions, on: On): ElementData {
  const { row } = open
  const facts = [row.project, open.model, open.contextPercent === undefined ? '' : `${Math.round(open.contextPercent)}% context`, open.state ?? groupTitles[row.group]].filter((fact) => fact !== '')
  const tab = (key: string, label: string, isClosable: boolean) => [
    Button({ plain: true, key: `tab:${key}`, label, children: Text({ ...(screen.tab === key ? { bold: true, inverse: true } : { dimColor: true }), children: ` ${label} ` }), onPress: on(`tab:${key}`, () => actions.showTab(key)) }),
    ...(isClosable ? [Button({ plain: true, key: `close:${key}`, label: '×', dimColor: true, onPress: on(`close:${key}`, () => actions.closeTab(key)) })] : []),
  ]
  const tabs = Box({
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 2,
    children: [...(open.isComputer === true ? [] : tab(conversationTab, 'Conversation', false)), ...open.tabs.flatMap((each) => tab(each.key, each.label, each.isClosable)), ...open.pages.map((page) => Button({ plain: true, key: `page:${page.mod}/${page.id}`, label: `+ ${page.title}`, dimColor: true, onPress: on(`page:${page.mod}/${page.id}`, () => actions.openPage(page)) }))],
  })
  const feed = Box({
    key: `feed:${row.id}`,
    flexDirection: 'column',
    flexGrow: 1,
    rowGap: 1,
    children:
      open.feed.length === 0
        ? [Text({ dimColor: true, children: 'No prompt yet.' })]
        : open.feed.map(feedItem),
  })
  const page = Box({ key: `page:${row.id}:${screen.tab}`, flexDirection: 'column', flexGrow: 1, children: open.page ?? Text({ dimColor: true, children: 'Drawing…' }) })
  const notices = [...(open.waiting === undefined ? [] : [`${open.waiting.replace(/[.?!]?$/, (end) => end || '.')} Answer it in the session's terminal.`]),...(screen.notice === undefined ? [] : [screen.notice])]
  return Box({
    key: `open:${row.id}`,
    flexDirection: 'column',
    flexGrow: 1,
    minWidth: 0,
    paddingX: 1,
    rowGap: 1,
    children: [
      Button({ plain: true, key: 'back', label: '‹ Sessions', dimColor: true, onPress: on('back', actions.showList) }),
      Box({ flexDirection: 'column', children: [Text({ size: 'heading', children: row.title }), Text({ dimColor: true, children: facts.join(' · ') })] }),
      tabs,
      screen.tab === conversationTab ? feed : page,
      ...notices.map((text) => Text({ color: 'warning', children: text })),
      ...(open.isComputer === true ? [] : [promptOf(row, open, screen, actions, on)]),
    ],
  })
}

function promptOf(row: AgentRow, open: OpenAgent, screen: Screen, actions: ScreenActions, on: On): ElementData {
  return Box({
    flexDirection: 'row',
    columnGap: 1,
    alignItems: 'flex-start',
    children: [
      Input({ key: `prompt:${row.id}:${screen.sent}`, rows: 3, placeholder: `Reply to ${row.title}`, submitLabel: 'send', ...(screen.focus === 'prompt' ? { autoFocus: true } : {}), onSubmit: on(`prompt:${row.id}:${screen.sent}`, ({ value }) => actions.prompt(value ?? '')) }),
      ...(open.isWorking ? [Button({ key: 'stop', label: 'Stop', onPress: on('stop', actions.stop) })] : []),
    ],
  })
}

const theme = {
  dark: 'color-scheme:dark;--background:#1e1e1e;--text:#ffffff;--inverseText:#000000;--inactive:#999999;--subtle:#505050;--suggestion:#b1b9f9;--remember:#b1b9f9;--success:#4eba65;--error:#ff6b80;--warning:#ffc107;--merged:#af87ff;--claude:#d77757;--permission:#b1b9f9;--planMode:#48968c;--autoAccept:#af87ff;--promptBorder:#888888;--bashBorder:#fd5db1;--ide:#4782c8;--diffAdded:#225c2b;--diffRemoved:#7a2936;--diffAddedDimmed:#47584a;--diffRemovedDimmed:#69484d;--diffAddedWord:#38a660;--diffRemovedWord:#b3596b;--userMessageBackground:#373737',
  light: 'color-scheme:light;--background:#ffffff;--text:#000000;--inverseText:#ffffff;--inactive:#666666;--subtle:#afafaf;--suggestion:#5769f7;--remember:#0000ff;--success:#2c7a39;--error:#ab2b3f;--warning:#966c1e;--merged:#8700ff;--claude:#d77757;--permission:#5769f7;--planMode:#006666;--autoAccept:#8700ff;--promptBorder:#999999;--bashBorder:#ff0087;--ide:#4782c8;--diffAdded:#69db7c;--diffRemoved:#ffa8b4;--diffAddedDimmed:#c7e1cb;--diffRemovedDimmed:#fdd2d8;--diffAddedWord:#2f9d44;--diffRemovedWord:#d1454b;--userMessageBackground:#f0f0f0',
}

const style = `
:root{${theme.dark};--row:18px}
@media (prefers-color-scheme: light){:root{${theme.light}}}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--background);color:var(--text);font:13px/var(--row) ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
#status{position:fixed;right:1ch;bottom:calc(var(--row)/2);color:var(--inactive)}
#status:empty{display:none}
.b[data-key="quick"]{display:none}
#quickopen{position:fixed;top:15vh;left:50%;transform:translateX(-50%);width:min(80ch,90vw);max-height:60vh;display:flex;flex-direction:column;background:var(--background);border:1px solid var(--promptBorder);padding:calc(var(--row)/2) 1ch;z-index:2}
#quickopen input{font:inherit;color:inherit;background:transparent;border:0;border-bottom:1px solid var(--subtle);outline:none;padding-bottom:calc(var(--row)/4)}
#quickopen ol{list-style:none;margin:0;padding:0;overflow:auto}
#quickopen li{padding:0 1ch;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#quickopen li[aria-selected="true"]{background:var(--userMessageBackground)}
#app{height:100vh;padding:calc(var(--row)/2) 0}
#probe{position:absolute;visibility:hidden;white-space:pre}
[data-key="list"]{overflow:auto;border-right:1px solid var(--subtle)}
[data-key^="feed:"],[data-key^="page:"]{overflow:auto;min-height:0}
[data-key^="page:"] iframe{flex:1;min-height:60vh}
[data-key^="feed:"]>*,[data-key="list"]>.b>*{flex-shrink:0}
[data-key^="open:"]{height:100%}
[data-key^="row:"]{align-self:stretch;width:100%}
[data-key^="row:"]:focus-visible{outline:1px solid var(--claude)}
[data-key^="prompt:"]{flex:1}
.button[data-key="back"]{display:none}
@media (max-width:700px){[data-key="list"]{width:auto!important;flex:1 1 0;min-width:0;border-right:0}[data-key="shows:open"]>[data-key="list"],[data-key="shows:list"]>[data-key^="open:"]{display:none}.button[data-key="back"]{display:inline-block}}
.b{display:flex;flex-direction:row;flex-shrink:1;min-width:0;position:relative}
.t{white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.t .t{display:inline}
.t.cut{white-space:pre;overflow:hidden;text-overflow:ellipsis}
.t.cut .t{white-space:inherit}
.size-caption{font-size:.8em}.size-footnote{font-size:.85em}.size-heading{font-size:1.15em;font-weight:600}.size-title{font-size:1.3em;font-weight:700}
.bordered::before{content:'';position:absolute;inset:calc(var(--row)/2) .5ch;border:var(--border-width) var(--border-style) var(--border-color);border-radius:var(--border-radius);pointer-events:none}
.button{font:inherit;color:inherit;text-decoration:none;background:none;border:1px solid var(--subtle);border-radius:4px;padding:0 1ch;line-height:calc(var(--row) - 2px);cursor:pointer;text-align:left;align-self:flex-start}
.button.primary{border-color:var(--claude);color:var(--claude)}
.button.plain{border:0;padding:0;line-height:inherit;border-radius:0}
.button.dim{color:color-mix(in srgb,currentColor 55%,transparent)}
.button:hover,.button:focus-visible{background:var(--text);color:var(--background);outline:none}
[data-key^="row:"]:hover,[data-key^="row:"]:focus-visible{background:none;color:inherit}
.hotkey{color:var(--claude)}
.link{color:var(--suggestion)}
.field{display:flex;gap:1ch;align-items:baseline;min-width:0;flex:1}
.label{flex:0 0 auto}
.input,.select{flex:1;min-width:0;font:inherit;color:inherit;background:var(--userMessageBackground);border:1px solid var(--subtle);border-radius:4px;padding:0 .5ch}
textarea.input{resize:vertical}
.hint{display:none;color:var(--inactive)}
.field:focus-within .hint{display:inline}
.code,.raster{margin:0;white-space:pre-wrap;font:inherit}
.code.cut{white-space:pre;overflow:hidden}
.code .gutter{color:var(--inactive)}
.code .added{background:var(--diffAdded)}.code .removed{background:var(--diffRemoved)}.code .hunk{color:var(--inactive)}
.hljs-keyword,.hljs-selector-tag,.hljs-meta .hljs-keyword{color:var(--merged)}.hljs-string,.hljs-regexp,.hljs-addition{color:var(--success)}.hljs-comment,.hljs-quote,.hljs-meta{color:var(--inactive)}.hljs-number,.hljs-literal,.hljs-symbol{color:var(--warning)}.hljs-title,.hljs-section{color:var(--suggestion)}.hljs-type,.hljs-built_in,.hljs-class .hljs-title{color:var(--claude)}.hljs-attr,.hljs-attribute,.hljs-variable,.hljs-template-variable,.hljs-property{color:var(--ide)}.hljs-deletion{color:var(--error)}.hljs-emphasis{font-style:italic}.hljs-strong{font-weight:700}
.markdown{min-width:0}
.markdown.dim{color:color-mix(in srgb,var(--text) 55%,transparent)}
.markdown>:first-child{margin-top:0}.markdown>:last-child{margin-bottom:0}
.markdown p,.markdown ul,.markdown ol,.markdown blockquote,.markdown table,.markdown pre{margin:0 0 var(--row)}
.markdown h1,.markdown h2,.markdown h3,.markdown h4,.markdown h5,.markdown h6{font:inherit;font-weight:700;margin:0 0 var(--row)}
.markdown ul,.markdown ol{padding-left:3ch}
.markdown blockquote{border-left:1px solid var(--subtle);padding-left:1ch;color:var(--inactive)}
.markdown code{color:var(--permission)}
.markdown table{border-collapse:collapse}.markdown th,.markdown td{border:1px solid var(--subtle);padding:0 1ch}
.markdown hr{border:0;border-top:1px solid var(--subtle)}
.gap{color:var(--warning)}
.tabs,.panel,.dialog,.banner{display:flex;flex-direction:column;gap:var(--row);min-width:0}
.tablist{display:flex;gap:2ch;overflow-x:auto;border-bottom:1px solid var(--subtle)}
.tab{font:inherit;color:var(--inactive);background:none;border:0;border-bottom:2px solid transparent;padding:0;cursor:pointer;white-space:nowrap}
.tab[aria-selected="true"]{color:var(--text);border-bottom-color:var(--claude)}
.tab:hover,.tab:focus-visible{color:var(--text);outline:none}
.split{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:1ch}
.panel{border:1px solid var(--subtle);border-radius:6px;padding:calc(var(--row)/2) 1ch;gap:calc(var(--row)/2);flex:1}
.panel-header{display:flex;justify-content:space-between;align-items:center;gap:2ch;flex-wrap:wrap}
.panel-description{margin:0;color:var(--inactive)}
.panel-title,.dialog-title{font:inherit;font-weight:700;margin:0}
.panel-body,.dialog-body,.banner-body{display:flex;flex-direction:column;min-width:0}
.switch{font:inherit;color:inherit;background:none;border:0;padding:0;display:inline-flex;gap:1ch;align-items:center;cursor:pointer;align-self:flex-start}
.switch-track{width:3ch;height:calc(var(--row) - 6px);border-radius:999px;background:var(--subtle);position:relative;transition:background .15s}
.switch-track::after{content:'';position:absolute;top:2px;left:2px;height:calc(100% - 4px);aspect-ratio:1;border-radius:50%;background:var(--text);transition:transform .15s}
.switch[aria-checked="true"] .switch-track{background:var(--claude)}
.switch[aria-checked="true"] .switch-track::after{transform:translateX(calc(3ch - 100% - 4px))}
.switch:focus-visible .switch-track{outline:1px solid var(--claude);outline-offset:2px}
.tooltip{text-decoration:underline dotted var(--inactive)}
.help{position:relative;display:inline-flex}
.help-button{font:inherit;color:var(--inactive);background:none;border:1px solid var(--subtle);border-radius:50%;width:var(--row);height:var(--row);padding:0;cursor:pointer}
.help-card{position:absolute;bottom:100%;left:0;max-width:36ch;background:var(--text);color:var(--background);padding:0 1ch;border-radius:4px;z-index:1}
.actions{display:flex;gap:2ch;flex-wrap:wrap}
.pagination{display:flex;gap:2ch;align-items:center}
.button:disabled{opacity:.45;cursor:default;background:none;color:inherit}
.progress{height:6px;border:0;border-radius:999px;background:var(--subtle);accent-color:var(--claude);align-self:center}
.progress::-webkit-progress-bar{background:var(--subtle);border-radius:999px}.progress::-webkit-progress-value{background:var(--claude);border-radius:999px}.progress::-moz-progress-bar{background:var(--claude);border-radius:999px}
.progress-bar{display:flex;height:6px;border-radius:999px;overflow:hidden;background:var(--subtle);align-self:center}.progress-section{background:var(--claude)}.progress-buffer{background:color-mix(in oklab,var(--inactive) 45%,var(--subtle))}.progress-section.tone-neutral{background:var(--inactive)}.progress-section.tone-info,.progress-section.tone-success,.progress-section.tone-warning,.progress-section.tone-critical{background:var(--tone)}
.list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.list-item{font:inherit;color:var(--inactive);background:none;border:0;border-radius:4px;padding:0 1ch;display:flex;gap:1ch;align-items:center;width:100%;text-align:left;cursor:pointer}
span.list-item{cursor:default}
.list-row{display:flex;align-items:center;min-width:0}
.tree-row{padding-left:calc(var(--depth,0) * 2ch)}
.opener{flex:0 0 2ch;align-self:stretch;font:inherit;color:var(--inactive);background:none;border:0;padding:0;cursor:pointer}
button.opener::before{content:"▸"}button.opener[aria-expanded="true"]::before{content:"▾"}
.opener:hover,.opener:focus-visible{color:var(--text);outline:none}
.leading{color:var(--inactive);font-weight:400;flex:0 0 auto}
.trailing{margin-left:auto;flex:0 0 auto;padding-left:1ch}
.tree-row .description{margin-left:auto;flex:0 0 auto;padding-left:1ch;color:var(--inactive)}
.list-item.selected{background:var(--userMessageBackground);color:var(--text);font-weight:700}
button.list-item:hover,button.list-item:focus-visible{background:var(--userMessageBackground);color:var(--text);outline:none}
.item-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.description{color:var(--inactive);font-weight:400}
.dot{width:1ch;height:1ch;border-radius:50%;background:var(--inactive);flex:0 0 auto}
.dot.tone-off{background:none;border:1px solid var(--inactive)}
.badge{font-size:inherit;line-height:inherit;border-radius:999px;padding:0 1ch;background:var(--userMessageBackground);color:var(--inactive);white-space:nowrap}
.banner{border-radius:6px;padding:calc(var(--row)/2) 1ch;gap:calc(var(--row)/2);background:var(--userMessageBackground)}
.tone-info{--tone:var(--suggestion)}.tone-success{--tone:var(--success)}.tone-warning{--tone:var(--warning)}.tone-critical{--tone:var(--error)}
.dot.tone-info,.dot.tone-success,.dot.tone-warning,.dot.tone-critical{background:var(--tone)}
.badge.tone-info,.badge.tone-success,.badge.tone-warning,.badge.tone-critical{color:var(--tone);background:color-mix(in srgb,var(--tone) 15%,transparent)}
.badge[style]{color:var(--inverseText)}
.banner.tone-info,.banner.tone-success,.banner.tone-warning,.banner.tone-critical{background:color-mix(in srgb,var(--tone) 12%,transparent)}
.banner-title{color:var(--tone,inherit)}
@media (prefers-reduced-motion:reduce){.switch-track,.switch-track::after{transition:none}}
`

type Frame = { readonly draw: number; readonly html: string }

type Notice = { readonly place: string; readonly title: string; readonly text: string }

function client(): void {
  const app = document.getElementById('app') as HTMLElement
  const status = document.getElementById('status') as HTMLElement
  const probe = document.getElementById('probe') as HTMLElement
  const retryMs = [500, 1000, 2000, 4000]
  const steadyRetryMs = 5000
  const reconnectingAfterMs = 5000
  const typedWaitMs = 1000
  const stream = crypto.randomUUID()
  let columns = 0
  let draw = 0
  let reopening = new AbortController()
  let wanted: Element | null = null
  let feed: Element | null = null
  let typedOn: number | undefined
  let typedTimer: ReturnType<typeof setTimeout> | undefined
  const waitingTyped = new Map<string, HTMLInputElement | HTMLTextAreaElement>()
  const sent = new Map<string, string[]>()

  const say = (text: string) => void (status.textContent = text)
  const notify = ({ title, text }: Notice) => {
    if (!('Notification' in window) || Notification.permission === 'denied') return say(`${title}: ${text}`)
    if (Notification.permission === 'granted') return void new Notification(title, { body: text, tag: title })
    say(`${title}: ${text} · Click anywhere to allow notifications.`)
    document.addEventListener('click', () => void Notification.requestPermission(), { once: true })
  }
  const press = (body: object) => {
    void fetch('/api/press', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stream, ...body }) }).then(
      (answer) => {
        if (!answer.ok) say(`cmod web did not take that: ${answer.status}`)
      },
      (error: unknown) => {
        if (!(error instanceof TypeError)) throw error
        say('cmod web did not answer, so that did not reach it.')
      },
    )
  }
  const measure = () => {
    const width = probe.getBoundingClientRect().width / 10
    return width > 0 ? Math.floor(app.clientWidth / width) : 120
  }

  const keyOf = (node: Node) => (node instanceof Element ? node.getAttribute('data-key') : null)
  const isSame = (left: Node, right: Node) => left.nodeType === right.nodeType && left.nodeName === right.nodeName && keyOf(left) === keyOf(right)
  const isField = (node: Element | null): node is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement
  const patch = (current: Node, next: Node) => {
    if (!(current instanceof Element) || !(next instanceof Element)) {
      if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue
      return
    }
    const drawnBefore = current.getAttribute('data-value')
    for (const { name } of Array.from(current.attributes)) if (!next.hasAttribute(name)) current.removeAttribute(name)
    for (const { name, value } of next.attributes) if (current.getAttribute(name) !== value) current.setAttribute(name, value)
    if (isField(current)) {
      const drawn = next.getAttribute('data-value') ?? ''
      const isFocused = current === document.activeElement
      const isEcho = isFocused && (sent.get(keyOf(current) ?? '') ?? []).includes(drawn)
      if (current instanceof HTMLSelectElement) patchChildren(current, next)
      if ((drawn === drawnBefore && !(current instanceof HTMLSelectElement)) || isEcho) return
      const caret = isFocused && !(current instanceof HTMLSelectElement) ? [current.selectionStart, current.selectionEnd] : undefined
      current.value = drawn
      if (caret !== undefined && !(current instanceof HTMLSelectElement)) current.setSelectionRange(Math.min(caret[0] ?? drawn.length, drawn.length), Math.min(caret[1] ?? drawn.length, drawn.length))
      return
    }
    patchChildren(current, next)
  }
  const patchChildren = (parent: ParentNode, next: ParentNode) => {
    const before = [...parent.childNodes]
    const after = [...next.childNodes]
    after.forEach((node, index) => {
      const old = before[index]
      if (old === undefined) parent.appendChild(node)
      else if (isSame(old, node)) patch(old, node)
      else old.replaceWith(node)
    })
    for (const extra of before.slice(after.length)) extra.remove()
  }
  const drawScreen = (frame: Frame) => {
    draw = frame.draw
    if (typedOn !== undefined && frame.draw > typedOn) setTimeout(flushTyped)
    const shownFeed = app.querySelector('[data-key^="feed:"]')
    const wasAtBottom = shownFeed === null || shownFeed.scrollHeight - shownFeed.scrollTop - shownFeed.clientHeight < 4
    const next = document.createElement('template')
    next.innerHTML = frame.html
    patchChildren(app, next.content)
    for (const canvas of app.querySelectorAll<HTMLCanvasElement>('canvas[data-rgba]')) {
      const bytes = Uint8ClampedArray.from(atob(canvas.getAttribute('data-rgba') ?? ''), (character) => character.charCodeAt(0))
      if (bytes.length === canvas.width * canvas.height * 4) canvas.getContext('2d')?.putImageData(new ImageData(bytes, canvas.width, canvas.height), 0, 0)
    }
    const nowFeed = app.querySelector('[data-key^="feed:"]')
    if (nowFeed !== null && (nowFeed !== feed || wasAtBottom)) nowFeed.scrollTop = nowFeed.scrollHeight
    feed = nowFeed
    const asked = app.querySelector('[autofocus]')
    if (asked === wanted) return
    wanted = asked
    const focused = document.activeElement
    if (asked instanceof HTMLElement && !(isField(focused) && focused !== asked)) asked.focus()
  }

  const flushTyped = () => {
    typedOn = undefined
    clearTimeout(typedTimer)
    const fields = [...waitingTyped.values()]
    waitingTyped.clear()
    for (const field of fields) input(field, 'change', field.getAttribute('data-input'), { value: field.value })
  }
  const input = (element: Element, kind: 'press' | 'change' | 'submit' | 'select' | 'link', handler: string | null, extra: { value?: string; href?: string } = {}) => {
    if (handler === null) return
    const key = element.getAttribute('data-key') ?? ''
    if (kind === 'change' && typedOn !== undefined && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return void waitingTyped.set(key, element)
    if (kind === 'change') {
      typedOn = draw
      typedTimer = setTimeout(flushTyped, typedWaitMs)
    } else if (waitingTyped.size > 0) {
      flushTyped()
    }
    if (extra.value !== undefined) sent.set(key, [...(sent.get(key) ?? []), extra.value].slice(-20))
    press({ handler: Number(handler), key, kind, ...extra })
  }
  app.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null
    const link = target?.closest('a[data-link]')
    if (link instanceof HTMLAnchorElement) {
      event.preventDefault()
      return input(link.closest('[data-key]') ?? link, 'link', link.getAttribute('data-link'), { href: link.getAttribute('href') ?? '' })
    }
    const pressed = target?.closest('[data-press]')
    if (pressed !== null && pressed !== undefined) input(pressed, 'press', pressed.getAttribute('data-press'))
  })
  app.addEventListener('input', (event) => {
    const field = event.target
    if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.hasAttribute('data-input')) input(field, 'change', field.getAttribute('data-input'), { value: field.value })
  })
  app.addEventListener('keydown', (event) => {
    const field = event.target
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return
    event.preventDefault()
    input(field, 'submit', field.getAttribute('data-submit'), { value: field.value })
  })
  app.addEventListener('change', (event) => {
    const field = event.target
    if (field instanceof HTMLSelectElement) input(field, 'select', field.getAttribute('data-select'), { value: field.value })
  })
  const namedKeys: Readonly<Partial<Record<string, string>>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Backspace: 'backspace', Delete: 'delete' }
  const quickOpen = () => {
    document.getElementById('quickopen')?.remove()
    const entries = [...app.querySelectorAll<HTMLButtonElement>('[data-key="quick"] button')]
    const box = document.createElement('div')
    box.id = 'quickopen'
    box.setAttribute('role', 'dialog')
    const field = document.createElement('input')
    field.placeholder = 'Go to a place or view'
    const list = document.createElement('ol')
    box.append(field, list)
    document.body.append(box)
    let shown: HTMLButtonElement[] = []
    let at = 0
    const draw = () => {
      const words = field.value.toLowerCase().split(/\s+/).filter((word) => word !== '')
      shown = entries.filter((entry) => words.every((word) => entry.textContent.toLowerCase().includes(word)))
      at = Math.min(at, Math.max(shown.length - 1, 0))
      list.replaceChildren(...shown.map((entry, index) => {
        const item = document.createElement('li')
        item.textContent = entry.textContent
        item.setAttribute('aria-selected', String(index === at))
        item.addEventListener('mousedown', (pressed) => {
          pressed.preventDefault()
          box.remove()
          entry.click()
        })
        return item
      }))
    }
    field.addEventListener('input', () => ((at = 0), draw()))
    field.addEventListener('blur', () => box.remove())
    field.addEventListener('keydown', (pressed) => {
      if (pressed.key === 'Escape') {
        box.remove()
        return
      }
      if (pressed.key === 'ArrowDown' || pressed.key === 'ArrowUp') {
        pressed.preventDefault()
        at = Math.min(Math.max(at + (pressed.key === 'ArrowDown' ? 1 : -1), 0), Math.max(shown.length - 1, 0))
        return draw()
      }
      if (pressed.key !== 'Enter') return
      pressed.preventDefault()
      const chosen = shown[at]
      box.remove()
      chosen?.click()
    })
    draw()
    field.focus()
  }
  document.addEventListener('keydown', (event) => {
    const focused = document.activeElement
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      return quickOpen()
    }
    if (event.key === 'Escape' && isField(focused)) {
      event.preventDefault()
      focused.blur()
      const asked = app.querySelector('[autofocus]')
      if (asked instanceof HTMLElement && asked !== focused) asked.focus()
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey || isField(focused)) return
    const key = namedKeys[event.key] ?? (/^[A-Z]$/.test(event.key) ? event.key.toLowerCase() : event.key)
    if (!/^(?:[0-9a-z!-/:-@[-`{-~]|up|down|left|right|backspace|delete)$/.test(key)) return
    const pressed = [...app.querySelectorAll<HTMLElement>('button[data-hotkey]')].findLast((each) => each.getAttribute('data-hotkey') === key)
    if (pressed === undefined) return
    event.preventDefault()
    pressed.click()
  })

  const readStream = async (signal: AbortSignal, onOpen: () => void) => {
    columns = measure()
    const linked = new URLSearchParams(location.search)
    const link = linked.has('session') && linked.has('view') ? { session: linked.get('session') ?? '', view: linked.get('view') ?? '' } : {}
    const answer = await fetch(`/api/stream?${new URLSearchParams({ stream, columns: String(columns), ...link })}`, { signal })
    if (!answer.ok || answer.body === null) throw new TypeError(`cmod web answered ${answer.status}.`)
    onOpen()
    const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffered = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buffered += value
      for (let end = buffered.indexOf('\n\n'); end !== -1; end = buffered.indexOf('\n\n')) {
        const lines = buffered.slice(0, end).split('\n')
        buffered = buffered.slice(end + 2)
        const data = lines.find((line) => line.startsWith('data: '))?.slice('data: '.length)
        if (lines.includes('event: screen') && data !== undefined) drawScreen(JSON.parse(data) as Frame)
        if (lines.includes('event: notify') && data !== undefined) notify(JSON.parse(data) as Notice)
      }
    }
  }
  const follow = async () => {
    let failures = 0
    let downSince: number | undefined
    for (;;) {
      reopening = new AbortController()
      try {
        await readStream(reopening.signal, () => {
          failures = 0
          downSince = undefined
          say('')
        })
      } catch (error) {
        if (reopening.signal.aborted) continue
        if (!(error instanceof TypeError)) throw error
      }
      downSince ??= Date.now()
      if (Date.now() - downSince >= reconnectingAfterMs) say('Reconnecting to cmod web…')
      await new Promise((resolve) => setTimeout(resolve, retryMs[failures] ?? steadyRetryMs))
      failures += 1
    }
  }

  let resizing: ReturnType<typeof setTimeout> | undefined
  new ResizeObserver(() => {
    clearTimeout(resizing)
    resizing = setTimeout(() => {
      if (measure() !== columns) reopening.abort()
    }, 150)
  }).observe(app)
  void follow()
}

export function webPage(nonce: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>cmod</title><style>${style}</style></head><body><div id="app"></div><div id="status"></div><span id="probe">0000000000</span><script nonce="${nonce}">(${client.toString()})()</script></body></html>`
}

type AppHost = { readonly base: string; readonly uri: string; readonly version: string }

function appHostClient(host: AppHost): void {
  const frame = document.querySelector('iframe')
  if (frame === null) return
  const post = (message: object) => frame.contentWindow?.postMessage({ jsonrpc: '2.0', ...message }, '*')
  const fail = (id: unknown, code: number, message: string) => post({ id, error: { code, message } })
  window.addEventListener('message', (event) => {
    const message = event.data as { id?: unknown; method?: unknown; params?: { url?: unknown } } | null
    if (event.source !== frame.contentWindow || message === null || typeof message !== 'object' || typeof message.method !== 'string') return
    const { id, method, params } = message
    if (method === 'ui/initialize') {
      post({ id, result: { protocolVersion: '2026-01-26', hostInfo: { name: 'cmod', version: host.version }, hostCapabilities: { openLinks: {}, serverTools: {} }, hostContext: { theme: 'dark' } } })
    } else if (method === 'tools/call') {
      fetch(`${host.base}/tools/call`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })
        .then((answer) => answer.json())
        .then(post, (error: unknown) => fail(id, -32603, String(error)))
    } else if (method === 'ui/open-link') {
      const url = typeof params?.url === 'string' && URL.canParse(params.url) ? new URL(params.url) : null
      if (url?.protocol !== 'https:') fail(id, -32602, 'ui/open-link opens only an https: url.')
      else {
        window.open(url.href, '_blank', 'noopener,noreferrer')
        post({ id, result: {} })
      }
    } else if (id !== undefined && method !== 'ui/notifications/size-changed') fail(id, -32601, `cmod answers no ${method}.`)
  })
  new EventSource(`${host.base}/events`).addEventListener('updated', () => {
    post({ method: 'ui/notifications/resources/updated', params: { uri: host.uri } })
    setTimeout(() => void (frame.src = `${host.base}/document`), 0)
  })
}

export function appHostPage(nonce: string, host: AppHost): string {
  const json = JSON.stringify(host).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>cmod app</title><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style></head><body><iframe sandbox="allow-scripts" src="${host.base}/document"></iframe><script nonce="${nonce}">(${appHostClient.toString()})(${json})</script></body></html>`
}
