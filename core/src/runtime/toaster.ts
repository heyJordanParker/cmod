import type { ElementTable, RenderElement, RenderPropsOf } from '../ui/types.js'
import type { Timer } from '../harness.js'
import type { Toast, ToastId, ToastOptions, ToastType } from '../mod.js'
import { Box, Button, drawWith, Text, type MarkdownProps } from '../ui/elements.js'
import { coreVersion, installFix, isObject, secretFix, type Contact, type LogLevel } from '../records.js'
import { firstLine, messageOf } from '../utils/text.js'
import type { ModSession } from '../harness.js'
import { beforeDeadline } from './deadline.js'
import { cmodPluginName, isUnanswered } from './dependencies.js'
import { isStoppedFromOutside } from './programs.js'

export type ShownToast = { readonly type: ToastType; readonly message: string; readonly description?: string }

export type Failure = { readonly id: string; readonly message: string; readonly error?: unknown; readonly description?: string; readonly retry?: () => unknown; readonly isCritical?: boolean; readonly root?: string }

export type LoggedFailure = {
  readonly mod: string
  readonly id: string
  readonly message: string
  readonly details: string
  readonly at: string
  readonly isCritical: boolean
  readonly root: string
  readonly contact?: Contact
  readonly level?: LogLevel
  readonly version?: string
  readonly core?: string
}

export const failedMethod = 'cmod:failed'

export type Toaster = {
  readonly toast: Toast
  copy(text: string): Promise<void>
  fail(failure: Failure): ToastId
  warn(id: string, text: string): void
  readonly shown: readonly ShownToast[]
  draw(drawn: RenderElement, table: ElementTable, band: RenderPropsOf['AbovePrompt'], bandId: string, markdown?: (props: MarkdownProps) => RenderElement): RenderElement
}

type Action = { readonly label: string; readonly onClick: () => unknown }

type Reporting = { readonly contact: Contact | undefined; readonly details: string; readonly status?: string }

type Entry = {
  readonly id: ToastId
  readonly type: ToastType
  readonly message: string
  readonly options: ToastOptions
  readonly actions: readonly Action[]
  readonly hides?: string
  readonly merged: Map<string, string>
  count: number
  at: Date
  isOpen: boolean
  reporting?: Reporting | undefined
  trying?: string | RenderElement | undefined
  spinsFrom?: number | undefined
  timer: Timer | undefined
}

const githubRepository = /^https:\/\/github\.com\/([^/]+\/[^/#?]+?)(?:\.git)?(?:\/issues)?\/?$/

const linkLimit = 2048

const hiddenKey = 'cmod:hidden-failures'

const failedCallMs = 30_000

const logAgainMs = [10_000, 60_000, 300_000]

const defaultDuration = 4000
const visibleToasts = 3
const columnGap = 2

const nameColumn = 16
const spinner = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const
const spinnerMs = 100
const spinFrames = 10_000 / spinnerMs
const still = '…'
const icons: Record<Exclude<ToastType, 'loading'>, { readonly glyph: string; readonly color?: string }> = {
  default: { glyph: ' ' },
  success: { glyph: '✓', color: 'success' },
  info: { glyph: 'ℹ', color: 'suggestion' },
  warning: { glyph: '⚠', color: 'warning' },
  error: { glyph: '✗', color: 'error' },
}

export function createToaster(claude: ModSession, name: string, version: () => string | undefined): Toaster {
  const entries = new Map<ToastId, Entry>()
  const hidden = new Map<string, string>()
  const sent = new Map<string, string>()
  void claude.store.get(hiddenKey).then(
    (saved) => {
      if (typeof saved !== 'object' || saved === null) return
      for (const [id, hides] of Object.entries(saved)) if (typeof hides === 'string' && !hidden.has(id)) hidden.set(id, hides)
    },
    (error: unknown) => warn('hidden:read', `${name}: could not read the failures you hid: ${messageOf(error)}`),
  )
  let lastId = 0
  let frame = 0
  let spinning: Timer | undefined
  let isHeld = false
  let showsAll = false
  let bandId: string | undefined

  const isLoading = (entry: Entry) => entry.type === 'loading' || entry.trying !== undefined

  const isSpinning = (entry: Entry) => entry.spinsFrom !== undefined && frame - entry.spinsFrom < spinFrames

  const changed = () => {
    for (const entry of entries.values()) entry.spinsFrom = isLoading(entry) ? (entry.spinsFrom ?? frame) : undefined
    const spins = [...entries.values()].some(isSpinning)
    if (spins && spinning === undefined) {
      spinning = claude.clock.every(spinnerMs, () => {
        frame += 1
        changed()
      })
    }
    if (!spins && spinning !== undefined) {
      spinning.cancel()
      spinning = undefined
    }
    if (entries.size <= visibleToasts) showsAll = false
    claude.ui.invalidate('ui.render')
  }

  const disarm = (entry: Entry) => {
    entry.timer?.cancel()
    entry.timer = undefined
  }

  const arm = (entry: Entry) => {
    const duration = entry.options.duration ?? defaultDuration
    if (entry.timer !== undefined || entry.type === 'loading' || entry.isOpen || !Number.isFinite(duration)) return
    entry.timer = claude.clock.after(duration, () => {
      entry.timer = undefined
      if (isHeld) arm(entry)
      else dismiss(entry.id)
    })
  }

  const dismiss = (id?: ToastId) => {
    if (id === undefined) sent.clear()
    else sent.delete(String(id))
    const shownBefore = entries.size
    for (const entry of entries.values()) {
      if (id !== undefined && entry.id !== id && !entry.merged.has(String(id))) continue
      for (const merged of entry.merged.keys()) sent.delete(merged)
      disarm(entry)
      entries.delete(entry.id)
    }
    if (entries.size < shownBefore) changed()
  }

  const put = (type: ToastType, message: string, options: ToastOptions, actions: readonly Action[], hides?: string): ToastId => {
    const id = options.id ?? (lastId += 1)
    const previous = entries.get(id)
    if (previous?.trying !== undefined && type === 'loading') {
      previous.trying = options.description ?? message
      changed()
      return id
    }
    if (previous !== undefined) disarm(previous)
    const reporting = hides !== undefined && previous?.hides === hides ? previous.reporting : undefined
    const entry: Entry = { id, type, message, options, actions, ...(hides === undefined ? {} : { hides }), merged: new Map(), count: 1, at: new Date(), isOpen: previous?.isOpen ?? false, reporting, timer: undefined }
    if (type === 'error' && previous?.message !== message) claude.ui.log(`${name}: ${message}${typeof options.description === 'string' ? `: ${options.description}` : ''}`, { to: 'debug' })
    entries.set(id, entry)
    changed()
    return id
  }

  const show =
    (type: ToastType) =>
    (message: string, options: ToastOptions = {}): ToastId =>
      put(type, message, options, options.action === undefined ? [] : [options.action])

  const hide = (entry: Entry) => {
    dismiss(entry.id)
    if (entry.hides === undefined) return
    for (const [id, hides] of [[String(entry.id), entry.hides] as const, ...entry.merged]) hidden.set(id, hides)
    void claude.store.set(hiddenKey, Object.fromEntries(hidden)).catch((error: unknown) => warn('hidden:write', `${name}: could not remember the failure you hid: ${messageOf(error)}`))
  }

  const toast: Toast = Object.assign(show('default'), {
    success: show('success'),
    info: show('info'),
    warning: show('warning'),
    error: show('error'),
    loading: show('loading'),
    dismiss,
    promise<T>(task: Promise<T> | (() => Promise<T>), messages: Parameters<Toast['promise']>[1]) {
      const id = show('loading')(messages.loading, messages.id === undefined ? {} : { id: messages.id })
      const settled = Promise.resolve()
        .then(() => (typeof task === 'function' ? task() : task))
        .then(
          (value) => {
            show('success')(typeof messages.success === 'function' ? messages.success(value) : messages.success, { id })
            return value
          },
          (error: unknown) => {
            show('error')(typeof messages.error === 'function' ? messages.error(error) : messages.error, { id })
            throw error
          },
        )
      settled.catch(() => undefined)
      return id
    },
  })

  const copy = async (text: string) => {
    const copied = await claude.ui.copy({ text })
    if (!copied.isCopied) throw new Error(copied.reason)
  }

  const press = (entry: Entry, run: () => unknown) => () =>
    void Promise.resolve()
      .then(run)
      .catch((error: unknown) => fail({ id: `press:${entry.id}`, message: `${entry.message}: the press failed`, error, isCritical: true }))

  const logFailure = (failure: LoggedFailure) => claude.cmod.call({ to: cmodPluginName, method: failedMethod, input: failure })

  const modVersion = () =>
    claude.fs
      .read(`${claude.plugin.root}/.claude-plugin/plugin.json`)
      .then((text) => String((JSON.parse(text) as { version?: unknown }).version))
      .catch((failure: unknown) => `unknown (${messageOf(failure)})`)

  const detailsOf = (version: string, at: Date, text: string) => `${name} ${version}, @cmodjs/core ${coreVersion}, at ${at.toISOString()}\n${text}`

  const warned = new Map<string, string>()

  const warn = (id: string, text: string) => {
    claude.ui.log(text, { to: 'debug' })
    const at = new Date()
    const repeat = `${text}\n${at.toISOString().slice(0, 16)}`
    if (warned.get(id) === repeat) return
    warned.set(id, repeat)
    claude.clock.after(0, () => {
      void (async () => {
        const version = await modVersion()
        await logFailure({ mod: name, id, message: text, details: detailsOf(version, at, text), at: at.toISOString(), isCritical: false, root: claude.plugin.root, level: 'warning', version, core: coreVersion })
      })().catch(() => undefined)
    })
  }

  const showsToast = async (failure: LoggedFailure, isShown: boolean): Promise<boolean | 'unanswered' | undefined> => {
    const call = { isSettled: false }
    try {
      const logged = logFailure(failure).finally(() => void (call.isSettled = true))
      const answer = await (isShown ? logged : beforeDeadline(claude.clock, { ms: failedCallMs }, failedMethod, () => logged))
      if (isObject(answer) && typeof answer['showsToast'] === 'boolean') return answer['showsToast']
      throw new Error(`cmod answered ${answer === undefined ? 'nothing' : JSON.stringify(answer)}, not { showsToast: true or false }`)
    } catch (error) {
      if (!call.isSettled || isUnanswered(error)) return 'unanswered'
      claude.ui.log(`${name}: cmod kept no Log of ${failure.id}, so it shows the toast: ${messageOf(error)}`, { to: 'debug' })
      return undefined
    }
  }

  const fail = ({ id, message, error, description = error === undefined || describe(error) === message ? undefined : describe(error), retry, isCritical = false, root = claude.plugin.root }: Failure): ToastId => {
    if (!isCritical && (isUnanswered(error) || isStoppedFromOutside(error))) {
      warn(id, `${name}: ${message}: ${describe(error)}`)
      return id
    }
    const hides = `${version() ?? ''}\n${message}\n${error === undefined ? '' : describe(error)}`
    const at = new Date()
    const repeat = `${hides}\n${description ?? ''}\n${at.toISOString().slice(0, 16)}`
    if (sent.get(id) === repeat) return id
    sent.set(id, repeat)
    const stack = error instanceof Error && error.stack !== undefined ? `\n\n${error.stack}` : ''
    const details = async (failedAt: Date) => detailsOf(await modVersion(), failedAt, `${message}${description === undefined ? '' : `\n${description}`}${stack}`)
    const logged = async (tries = 0): Promise<void> => {
      const contact = await contactOf(claude)
      const version = await modVersion()
      const failure: LoggedFailure = { mod: name, id, message, details: detailsOf(version, at, `${message}${description === undefined ? '' : `\n${description}`}${stack}`), at: at.toISOString(), isCritical, root, ...(contact === undefined ? {} : { contact }), level: 'error', version, core: coreVersion }
      const shows = await showsToast(failure, isCritical)
      const wait = logAgainMs[tries]
      if (shows === 'unanswered' && wait !== undefined) return void claude.clock.after(wait, () => void logged(tries + 1))
      if (shows === 'unanswered') claude.ui.log(`${name}: cmod did not answer ${logAgainMs.length + 1} times, so ${id} reached no Log and shows its toast`, { to: 'debug' })
      if (isCritical) return
      if (shows !== false) return show()
      claude.ui.log(`${name}: ${message}${description === undefined ? '' : `: ${description}`}`, { to: 'debug' })
    }
    const show = () => {
      if (hidden.get(id) === hides) return
      hidden.delete(id)
      const own = entries.get(id)
      const text = description ?? message
      const shown =
        own === undefined
          ? [...entries.values()].find((entry) => entry.hides !== undefined && entry.trying === undefined && (entry.options.description ?? entry.message) === text)
          : own.hides === hides && own.trying === undefined && own.options.description === description
            ? own
            : undefined
      if (shown !== undefined) {
        if (shown !== own) shown.merged.set(id, hides)
        shown.count += 1
        shown.at = new Date()
        changed()
        return
      }
      const actions = [{ label: 'Report', onClick: startReporting }, ...(retry === undefined ? [] : [{ label: 'Retry', onClick: tryAgain }]), ...fixes]
      put('error', message, { id, ...(description === undefined ? {} : { description }), duration: Infinity }, actions, hides)
    }
    const startReporting = async () => {
      const shown = entries.get(id)
      if (shown === undefined) return
      shown.reporting = { contact: await contactOf(claude), details: await details(shown.at) }
      disarm(shown)
      changed()
      if (bandId === undefined) return
      const focused = await claude.ui.focus({ requestId: bandId, key: `toast:${id}:ask-claude` })
      if ('deny' in focused) warn('report:focus', `${name}: the Report choices did not take the keys: ${String(focused.deny)}`)
    }
    const tryAgain = async () => {
      const shown = entries.get(id)
      if (shown === undefined || retry === undefined || shown.trying !== undefined) return
      shown.trying = 'Starting'
      changed()
      try {
        await retry()
      } finally {
        if (entries.get(id) === shown) {
          shown.trying = undefined
          changed()
        }
      }
    }
    const fixes = [
      { sentence: installFix, label: 'Plugins', onClick: () => claude.command.run({ command: 'plugin' }) },
      { sentence: secretFix, label: 'Open /config', onClick: () => claude.command.run({ command: 'config' }) },
    ].filter(({ sentence }) => `${message}\n${description ?? ''}`.includes(sentence))
    if (isCritical) show()
    claude.clock.after(0, () => void logged())
    return id
  }

  const toggle = (entry: Entry) => () => {
    entry.isOpen = !entry.isOpen
    disarm(entry)
    changed()
  }

  const row = (entry: Entry, columns: number): RenderElement => {
    const { description } = entry.options
    const isText = typeof description === 'string'
    const icon = entry.type === 'loading' || entry.trying !== undefined ? { glyph: isSpinning(entry) ? (spinner[frame % spinner.length] as string) : still, color: 'claude' } : icons[entry.type]
    const message = isText ? Button({ plain: true, key: `toast:${entry.id}:open`, label: entry.message, onPress: toggle(entry) }) : Text({ children: entry.message })
    const details = !isText ? description : Text({ dimColor: true, wrap: entry.isOpen ? 'wrap' : 'truncate-end', children: entry.isOpen ? description : firstLine(description) })
    const fixed = (child: RenderElement) => Box({ flexShrink: 0, children: child })
    const close = Button({ plain: true, dimColor: true, key: `toast:${entry.id}:close`, label: '✕', onPress: () => hide(entry) })
    const actions = entry.actions.map((action, index) => Button({ plain: true, key: `toast:${entry.id}:${index === 0 ? 'action' : `action-${index}`}`, label: action.label, onPress: press(entry, action.onClick) }))
    const time = Text({ dimColor: true, children: entry.count > 1 ? `${clockTime(entry.at)} · ${entry.count} times` : clockTime(entry.at) })
    const buttons = actions.length === 0 ? [] : [Box({ gap: columnGap, flexWrap: 'wrap', children: [...actions, time].map(fixed) })]
    const trying = entry.trying === undefined ? undefined : Box({ gap: 1, children: [Text({ dimColor: true, children: 'Trying again:' }), typeof entry.trying === 'string' ? Text({ dimColor: true, wrap: 'truncate-end', children: entry.trying }) : entry.trying] })
    const text = details === undefined ? [] : [trying ?? details]
    const under = trying !== undefined && details === undefined ? [trying] : entry.reporting === undefined ? buttons : reportChoices(entry, entry.reporting)
    return Box({
      width: columns,
      gap: columnGap,
      justifyContent: 'space-between',
      children: [
        Box({
          gap: columnGap,
          flexShrink: 1,
          children: [
            fixed(Text({ ...(icon.color === undefined ? {} : { color: icon.color }), children: icon.glyph })),
            fixed(Text({ dimColor: true, children: name.padEnd(nameColumn) })),
            Box({ flexDirection: 'column', flexShrink: 1, children: [message, ...text, ...under] }),
          ],
        }),
        fixed(close),
      ],
    })
  }

  const reportChoices = (entry: Entry, { contact, details, status }: Reporting): RenderElement[] => {
    const say = (said: string) => {
      entry.reporting = { contact, details, status: said }
      changed()
    }
    const back = () => {
      entry.reporting = undefined
      changed()
    }
    const askClaude = async () => {
      await claude.prompt.submit({ text: reportPrompt(name, contact, details), asUser: true })
      back()
    }
    const copyError = async () => {
      const copied = await claude.ui.copy({ text: details })
      say(copied.isCopied ? 'Copied the error.' : `Could not copy it: ${copied.reason}`)
    }
    const report = contact === undefined ? [] : [reportLink(`toast:${entry.id}:report`, contact, name, entry.message, details)]
    return [
      Text({ dimColor: true, children: 'Claude writes up the problem and files it with your tools. You approve each step before anything is posted.' }),
      Box({
        gap: 2,
        flexWrap: 'wrap',
        children: [
          Button({ plain: true, key: `toast:${entry.id}:ask-claude`, label: 'Ask Claude to report it', onPress: press(entry, askClaude) }),
          ...report,
          Button({ plain: true, key: `toast:${entry.id}:copy`, label: 'Copy the error', onPress: press(entry, copyError) }),
          Button({ plain: true, dimColor: true, key: `toast:${entry.id}:back`, label: 'Back', onPress: back }),
        ],
      }),
      ...(status === undefined ? [] : [Text({ dimColor: true, children: status })]),
    ]
  }

  return {
    toast,
    copy,
    fail,
    warn,
    get shown() {
      return [...entries.values()].map(({ type, message, options }) => ({ type, message, ...(typeof options.description === 'string' ? { description: options.description } : {}) }))
    },
    draw(drawn, table, band, drawnIn, markdown) {
      bandId = drawnIn
      isHeld = band.hasSurvey === true
      if (isHeld || entries.size === 0) return drawn
      const all = [...entries.values()]
      const hidden = showsAll ? 0 : Math.max(all.length - visibleToasts, 0)
      for (const entry of all.slice(hidden)) arm(entry)
      const more = Button({
        plain: true,
        dimColor: true,
        key: 'toasts:more',
        label: `+${hidden} more`,
        onPress: () => {
          showsAll = true
          changed()
        },
      })
      return drawWith(table, () => Box({ flexDirection: 'column', children: [drawn, ...(hidden > 0 ? [more] : []), ...all.slice(hidden).map((entry) => row(entry, band.bodyColumns))] }), markdown)
    },
  }
}

function describe(error: unknown): string {
  const messages: string[] = []
  for (let cause = error; cause !== undefined; cause = cause instanceof Error ? cause.cause : undefined) {
    const text = messageOf(cause)
    if (!messages.some((earlier) => earlier.includes(text) || text.includes(earlier))) messages.push(text)
  }
  return messages.join('\n')
}

async function contactOf(claude: ModSession): Promise<Contact | undefined> {
  const manifest: Record<string, unknown> = await claude.fs
    .read(`${claude.plugin.root}/.claude-plugin/plugin.json`)
    .then((text) => JSON.parse(text) as Record<string, unknown>)
    .catch((error: unknown) => {
      claude.ui.log(`${claude.plugin.name}: could not read whom to report to: ${messageOf(error)}`, { to: 'debug' })
      return {}
    })
  const repositoryUrl = isObject(manifest['repository']) ? manifest['repository']['url'] : manifest['repository']
  const repository = [manifest['supportUrl'], repositoryUrl].map((url) => (typeof url === 'string' ? githubRepository.exec(url)?.[1] : undefined)).find((found) => found !== undefined)
  if (repository !== undefined) return { kind: 'github', repository }
  const author = manifest['author']
  const address = isObject(author) ? author['email'] : undefined
  return typeof address === 'string' && address !== '' ? { kind: 'email', address } : undefined
}

export function reportLink(key: string, contact: Contact, name: string, message: string, details: string): RenderElement {
  const title = `${name}: ${message}`.slice(0, 120)
  const linkOf = (body: string) =>
    contact.kind === 'github'
      ? `https://github.com/${contact.repository}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
      : `mailto:${contact.address}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
  let body = details
  while (linkOf(body).length > linkLimit && body.length > 0) body = `${body.slice(0, Math.floor(body.length * 0.8))}…`
  return Button({ plain: true, key, href: linkOf(body), label: contact.kind === 'github' ? 'Report it on GitHub (opens your browser)' : 'Email the author (opens your mail app)' })
}

export function reportPrompt(name: string, contact: Contact | undefined, details: string): string {
  const where =
    contact === undefined
      ? `${name} names no place to report it, so find its author from its plugin.json or its marketplace.`
      : contact.kind === 'github'
        ? `Report it as an issue on https://github.com/${contact.repository}.`
        : `Email it to ${contact.address}.`
  return `The ${name} mod failed. Report it to its author. ${where} First check whether it is reported already, and add to that report instead of filing a new one. Show me the report before you post it.\n\n${details}`
}

function clockTime(at: Date): string {
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
}
