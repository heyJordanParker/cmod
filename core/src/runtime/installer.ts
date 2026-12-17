import type { RenderElement } from '../ui/types.js'
import type { Step } from '../installer.js'
import type { Mod } from '../mod.js'
import type { Option } from '../options.js'
import { isObject, secretFix } from '../records.js'
import { Box, elementData, Input, Text, type Handler } from '../ui/elements.js'
import { filledButton } from './buttons.js'
import type { ViewProps } from '../ui/panes.js'
import { messageOf } from '../utils/text.js'
import type { ModSession } from '../harness.js'
import { cmodPluginName, withBareRefusals } from './dependencies.js'
import { merged, partMethods, stalePress, type DrawnPart, type PartPress, type PartsUpdate, type ShownParts } from './ui.js'

export const installView = 'cmod:install'

type Question = {
  draw(props: ViewProps<undefined>): RenderElement
  cancel(): void
}

export type Installer = {
  answer(method: string, input: unknown): Promise<{ readonly value: unknown }> | undefined
  hear(shown: ShownParts): void
  options(missing: readonly (readonly [string, Option])[], save: (key: string, value: string) => Promise<string | undefined>): Promise<boolean>
  step<State extends object>(mod: Mod<State>, step: Step<State>, index: number, total: number): Promise<boolean>
  close(): Promise<void>
  changed(): void
  shown(): Promise<void>
  collect(run: () => Promise<unknown>): Promise<PartsUpdate>
}

const keptDraws = 8

export function createInstaller(name: string, claude: () => ModSession, waiting: { show(open: () => Promise<void>, next: string): void; hide(): void }, nextDraw: () => number): Installer {
  let question: Question | undefined
  let isOpen = false
  let isSeen = false
  let waitingForShow: (() => void)[] = []
  let collected: PartsUpdate[] | undefined
  const draws = new Map<number, readonly Handler[]>()

  const send = async (update: PartsUpdate) => {
    if (collected !== undefined) return void collected.push(update)
    await withBareRefusals(claude()).cmod.call({ to: cmodPluginName, method: partMethods.changed, input: update })
  }

  const log = (what: string) => (error: unknown) => claude().ui.warn('installer:page', `${name}: ${what}: ${messageOf(error)}`)

  const open = (isAsked: boolean) => send({ requests: [{ open: installView, focus: true }], ...(isAsked ? { isAsked: true } : {}) })

  const show = async <Answer>(next: string, build: (answer: (value: Answer) => void) => Omit<Question, 'cancel'>, cancelled: Answer): Promise<Answer> => {
    question?.cancel()
    const answer = new Promise<Answer>((resolve) => {
      let isAnswered = false
      const done = (value: Answer) => {
        if (isAnswered) return
        isAnswered = true
        waiting.hide()
        claude().clock.after(0, () => resolve(value))
      }
      question = { ...build(done), cancel: () => done(cancelled) }
    })
    waiting.show(() => open(true), next)
    if (isOpen) {
      await send({ redraw: true, changed: [installView] }).catch(log('the installer did not redraw'))
    } else {
      isOpen = true
      await open(false).catch((error: unknown) => {
        isOpen = false
        waiting.hide()
        throw error
      })
    }
    for (const resolve of waitingForShow) resolve()
    waitingForShow = []
    return answer
  }

  const redraw = () => void send({ redraw: true, changed: [installView] }).catch(log('the installer did not redraw'))

  const actions = (...buttons: readonly RenderElement[]) => Box({ gap: 2, flexShrink: 0, children: buttons })

  const dialog = (title: RenderElement, ...children: readonly RenderElement[]) => Box({ flexDirection: 'column', gap: 1, children: [title, ...children] })

  const draw = (props: ViewProps<undefined>): DrawnPart => {
    if (question === undefined && !isOpen) claude().clock.after(0, () => void send({ requests: [{ close: installView }] }).catch(log('a leftover install view stayed open')))
    const handlers: Handler[] = []
    const tree = elementData(question?.draw(props) ?? Text({ dimColor: true, children: `${name} needs nothing from you now.` }), (run) => handlers.push(run) - 1)
    const drawn = nextDraw()
    draws.set(drawn, handlers)
    for (const kept of draws.keys()) if (draws.size > keptDraws) draws.delete(kept)
    return { draw: drawn, tree }
  }

  const collect = async (run: () => unknown): Promise<PartsUpdate> => {
    const outer = collected
    const mine: PartsUpdate[] = []
    collected = mine
    try {
      await run()
    } finally {
      collected = outer
    }
    return merged(mine)
  }

  const press = async ({ draw: drawn, handler, args }: PartPress): Promise<PartsUpdate> => {
    const run = draws.get(drawn)?.[handler]
    if (run === undefined) throw new Error(`${name}: ${stalePress}`)
    return collect(() => run(...args))
  }

  return {
    answer(method, input) {
      const { page, ...props } = (isObject(input) ? input : {}) as Readonly<Record<string, unknown>>
      if (method === partMethods.draw && page === installView) return Promise.resolve({ value: draw({ ...(props as ViewProps<unknown>), params: undefined }) })
      if (method === partMethods.press && isObject(input) && typeof input['draw'] === 'number' && draws.has(input['draw'])) return press(input as PartPress).then((value) => ({ value }))
      return undefined
    },
    hear(shown) {
      if (shown.open.some((each) => each.id === installView)) {
        isSeen = isOpen
        return
      }
      if (!isSeen) return
      isOpen = false
      isSeen = false
      question?.cancel()
    },
    options(missing, save) {
      const saved = new Map<string, string>()
      const failures = new Map<string, string>()
      return show<boolean>(
        `Enter ${missing.length === 1 ? 'one setting' : `${missing.length} settings`}`,
        (answer) => ({
          draw: () =>
            dialog(
              Text({ bold: true, children: `Set up ${name}` }),
              Text({ children: `${name} needs ${missing.length === 1 ? 'one setting' : `${missing.length} settings`}:` }),
              ...missing.map(([key, option]) => {
                  const label = Box({ flexDirection: 'column', children: [Text({ bold: true, children: option.title }), ...(option.description === '' ? [] : [Text({ dimColor: true, wrap: 'wrap', children: option.description })])] })
                  if (option.type === 'secret') {
                    return Box({ flexDirection: 'column', children: [label, Text({ dimColor: true, wrap: 'wrap', children: `${secretFix} Then press Next.` }), filledButton({ key: `secret:${key}`, label: 'Open /config', onPress: () => void claude().command.run({ command: 'config' }) })] })
                  }
                  const failure = failures.get(key)
                  const field = Input({
                    key: `option:${key}`,
                    label: 'Value',
                    placeholder: option.type === 'choice' ? (option.choices ?? []).join(', ') : option.type === 'toggle' ? 'true or false' : option.type === 'list' ? 'comma-separated' : '',
                    value: saved.get(key) ?? '',
                    submitLabel: 'save',
                    onSubmit: (value: string) =>
                      void save(key, value)
                        .then((refused) => {
                          if (refused === undefined) {
                            saved.set(key, value)
                            failures.delete(key)
                          } else failures.set(key, refused)
                        })
                        .catch((error: unknown) => failures.set(key, messageOf(error)))
                        .finally(redraw),
                  })
                  const status = failure !== undefined ? [Text({ color: 'error', wrap: 'wrap', children: failure })] : saved.has(key) ? [Text({ color: 'success', children: '✓ saved' })] : []
                return Box({ flexDirection: 'column', children: [label, field, ...status] })
              }),
              actions(filledButton({ key: 'next', hotkey: 'x', variant: 'primary', label: 'Next', onPress: () => answer(true) }), filledButton({ key: 'not-now', hotkey: 'n', label: 'Not now', onPress: () => answer(false) })),
            ),
        }),
        false,
      )
    },
    step(mod, step, index, total) {
      let notice: { readonly color: 'warning' | 'error'; readonly text: string } | undefined
      return show<boolean>(
        `Step ${index} of ${total}: ${step.title}`,
        (answer) => ({
          draw: (props) => {
            let body: RenderElement
            try {
              body = step.render(mod, props)
            } catch (error) {
              body = Text({ color: 'error', wrap: 'wrap', children: `The ${step.title} step could not draw: ${messageOf(error)}` })
            }
            const next = async () => {
              try {
                if (await step.isDone(mod)) return answer(true)
                notice = { color: 'warning', text: `Finish ${step.title} first.` }
              } catch (error) {
                notice = { color: 'error', text: `The ${step.title} step's isDone failed: ${messageOf(error)}` }
              }
              await send({ redraw: true, changed: [installView] })
            }
            return dialog(
              Text({ children: [Text({ bold: true, children: step.title }), Text({ dimColor: true, children: `  (${index} of ${total})` })] }),
              body,
              ...(notice === undefined ? [] : [Text({ color: notice.color, wrap: 'wrap', children: notice.text })]),
              actions(filledButton({ key: 'next', hotkey: 'x', variant: 'primary', label: index === total ? 'Finish' : 'Next', onPress: () => void next() }), filledButton({ key: 'not-now', hotkey: 'n', label: 'Not now', onPress: () => answer(false) })),
            )
          },
        }),
        false,
      )
    },
    async close() {
      question?.cancel()
      question = undefined
      if (!isOpen) return
      isOpen = false
      isSeen = false
      await send({ requests: [{ close: installView }] }).catch(log('the install view stayed open'))
    },
    changed() {
      if (question !== undefined && isOpen) redraw()
    },
    shown: () => new Promise<void>((resolve) => void waitingForShow.push(resolve)),
    collect,
  }
}
