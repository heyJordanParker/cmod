import { notInstalled } from '../node_modules/@cmodjs/core/mod.js'
import { registerCmodPlugin, type AddHook, type PluginOptions } from '../node_modules/@cmodjs/core/register.js'
import { didNotAnswer } from '../node_modules/@cmodjs/core/runtime/dependencies.js'
import type { PartsRedrawn } from '../node_modules/@cmodjs/core/runtime/widgets.js'
import { cmodPlugin, isLoaded } from '../src/mod.js'
import type { Cmod } from '../types/index.js'

const drawnBy = {
  AbovePrompt: { plugin: 'cmod', key: 'abovePromptDrawn' },
  PromptHint: { plugin: 'cmod', key: 'promptHintDrawn' },
  Spinner: { plugin: 'cmod', key: 'spinnerDrawn' },
  TurnDuration: { plugin: 'cmod', key: 'turnsDrawn' },
  Pane: { plugin: 'cmod', key: 'paneDrawn' },
} as const

type DrawnComponent = keyof typeof drawnBy

const isDrawnComponent = (component: string): component is DrawnComponent => component in drawnBy

let drawnAgain: ((redrawn: PartsRedrawn) => Promise<void>) | undefined

async function redrawParts(redrawn: PartsRedrawn): Promise<void> {
  if (drawnAgain === undefined) throw new Error('no part cmod draws has rendered yet')
  await drawnAgain(redrawn)
}

export function register(addHook: AddHook, options: PluginOptions): void {
  addHook('engine.create', async (_$, eventInput, passOn) => {
    const built = await passOn(eventInput)
    const cmod: Cmod = {
      async call(input) {
        throw new Error((await isLoaded(input.to)) ? didNotAnswer(input.to) : notInstalled(input.to))
      },
    }
    return { ...built, cmod }
  })
  addHook('ui.render', { component: ['AbovePrompt', 'PromptHint', 'Spinner', 'TurnDuration', 'Pane'] }, async ($, eventInput, passOn) => {
    drawnAgain ??= async ({ components }) => {
      for (const component of components.filter(isDrawnComponent)) {
        const { version } = await $.state.get(drawnBy[component])
        await $.state.set(drawnBy[component], version + 1)
      }
    }
    if (isDrawnComponent(eventInput.component)) await $.state.get(drawnBy[eventInput.component])
    return passOn(eventInput)
  })
  registerCmodPlugin(addHook, cmodPlugin, options, { redrawParts })
}
