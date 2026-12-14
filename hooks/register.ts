import { notInstalled } from '../node_modules/@cmodjs/core/mod.js'
import { registerCmodPlugin, type AddHook, type PluginOptions } from '../node_modules/@cmodjs/core/register.js'
import { didNotAnswer } from '../node_modules/@cmodjs/core/runtime/dependencies.js'
import type { PartsRedrawn } from '../node_modules/@cmodjs/core/runtime/widgets.js'
import { cmodPlugin, isLoaded } from '../src/mod.js'
import type { Cmod } from '../types/index.js'

const abovePromptDrawn = { plugin: 'cmod', key: 'abovePromptDrawn' } as const

const promptHintDrawn = { plugin: 'cmod', key: 'promptHintDrawn' } as const

const spinnerDrawn = { plugin: 'cmod', key: 'spinnerDrawn' } as const

const turnsDrawn = { plugin: 'cmod', key: 'turnsDrawn' } as const

const paneDrawn = { plugin: 'cmod', key: 'paneDrawn' } as const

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
      if (components.includes('AbovePrompt')) await $.state.set(abovePromptDrawn, (await $.state.get(abovePromptDrawn)).version + 1)
      if (components.includes('PromptHint')) await $.state.set(promptHintDrawn, (await $.state.get(promptHintDrawn)).version + 1)
      if (components.includes('Spinner')) await $.state.set(spinnerDrawn, (await $.state.get(spinnerDrawn)).version + 1)
      if (components.includes('TurnDuration')) await $.state.set(turnsDrawn, (await $.state.get(turnsDrawn)).version + 1)
      if (components.includes('Pane')) await $.state.set(paneDrawn, (await $.state.get(paneDrawn)).version + 1)
    }
    if (eventInput.component === 'AbovePrompt') await $.state.get(abovePromptDrawn)
    if (eventInput.component === 'PromptHint') await $.state.get(promptHintDrawn)
    if (eventInput.component === 'Spinner') await $.state.get(spinnerDrawn)
    if (eventInput.component === 'TurnDuration') await $.state.get(turnsDrawn)
    if (eventInput.component === 'Pane') await $.state.get(paneDrawn)
    return passOn(eventInput)
  })
  registerCmodPlugin(addHook, cmodPlugin, options, { redrawParts })
}
