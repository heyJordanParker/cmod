import type { Surface } from '../mod.js'
import { elementData, type Handler } from '../ui/elements.js'
import { computerViewsInterface, type ServedProviders } from './interfaces.js'
import type { Provided } from './interfaces.js'
import type { UiPress } from './parts.js'
import { stalePress } from './ui.js'

export type ComputerViewProps = { readonly columns: number; readonly surface: Surface }

export type ComputerViewInit = {
  readonly id: string
  readonly title: string
  render(props: ComputerViewProps): JSX.Element
}

export type ComputerView = {
  readonly id: string
  redraw(): void
  notify(text: string): void
  remove(): void
}

export type ComputerViews = { add(view: ComputerViewInit): ComputerView }

export type ComputerViewsEvent = { readonly Redraw: { readonly id: string }; readonly Notify: { readonly id: string; readonly title: string; readonly text: string }; readonly Change: Record<never, never> }

const keptDraws = 2

export function computerViews({ mod, isService, provide }: { readonly mod: string; readonly isService: boolean; readonly provide: ServedProviders['provide'] }): ComputerViews {
  const views = new Map<string, ComputerViewInit>()
  const pressable = new Map<number, { readonly view: string; readonly run: Handler }>()
  const draws = new Map<string, readonly (readonly number[])[]>()
  let lastHandler = 0
  let provided: Provided | undefined

  const viewOf = (id: unknown) => {
    const view = typeof id === 'string' ? views.get(id) : undefined
    if (view === undefined) throw new Error(`${mod} draws no computer view ${String(id)}.`)
    return view
  }
  const methods = {
    views: () => [...views.values()].map(({ id, title }) => ({ mod, id, title })),
    draw: (id: unknown, { columns, surface }: ComputerViewProps) => {
      const view = viewOf(id)
      const numbers: number[] = []
      const tree = elementData(view.render({ columns, surface }), (run) => {
        lastHandler += 1
        pressable.set(lastHandler, { view: view.id, run })
        numbers.push(lastHandler)
        return lastHandler
      })
      const earlier = draws.get(view.id) ?? []
      const kept = [...earlier, numbers].slice(-keptDraws)
      for (const draw of earlier) if (!kept.includes(draw)) for (const handler of draw) pressable.delete(handler)
      draws.set(view.id, kept)
      return tree
    },
    press: async (handler: unknown, { surface, key, value, kind, link }: UiPress) => {
      const known = typeof handler === 'number' ? pressable.get(handler) : undefined
      if (known === undefined) throw new Error(`${mod}: ${stalePress}`)
      const pressed = { plugin: mod, element: key ?? '', component: 'Pane', requestId: known.view, surface, ...(kind === undefined ? {} : { kind }), ...(value === undefined ? {} : { value }), ...(link === undefined ? {} : { link }) }
      await known.run(...(link !== undefined ? [link, pressed] : value !== undefined ? [value, pressed] : [pressed]))
      provided?.tell('Redraw', { id: known.view })
      return null
    },
  }

  return {
    add(view) {
      if (!isService) throw new Error('a computer view needs an isService program, because a singleInstance program ends with the session that started it')
      if (views.has(view.id)) throw new Error(`${mod}: the computer view "${view.id}" is already added. Give the view another id.`)
      views.set(view.id, view)
      if (provided === undefined) provided = provide(computerViewsInterface, methods)
      else provided.tell('Change', {})
      return {
        id: view.id,
        redraw: () => provided?.tell('Redraw', { id: view.id }),
        notify: (text) => provided?.tell('Notify', { id: view.id, title: view.title, text }),
        remove: () => {
          if (views.get(view.id) !== view) return
          views.delete(view.id)
          draws.delete(view.id)
          for (const [number, known] of pressable) if (known.view === view.id) pressable.delete(number)
          if (views.size > 0) return provided?.tell('Change', {})
          provided?.remove()
          provided = undefined
        },
      }
    },
  }
}
