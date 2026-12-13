import type { Args, EngineInterface, EventResult, Frozen } from 'claude-code'
import { notInstalled } from '../node_modules/@cmodjs/core/mod.js'
import { registerCmodPlugin, type AddHook, type PluginOptions } from '../node_modules/@cmodjs/core/register.js'
import { didNotAnswer } from '../node_modules/@cmodjs/core/runtime/dependencies.js'
import type { PartsRedrawn } from '../node_modules/@cmodjs/core/runtime/widgets.js'
import { cmodPlugin, isLoaded } from '../src/mod.js'
import type { Cmod } from '../types/index.js'

const partsDrawn = { plugin: 'cmod', key: 'partsDrawn' } as const

const turnsDrawn = { plugin: 'cmod', key: 'turnsDrawn' } as const

let drawnAgain: ((redrawn: PartsRedrawn) => Promise<void>) | undefined

async function followParts<E extends Frozen<Args<'ui.render'>>>($: EngineInterface, eventInput: E, passOn: (passed: E) => Promise<EventResult<'ui.render'>>): Promise<EventResult<'ui.render'>> {
  drawnAgain ??= async ({ isTurns }) => {
    const { version } = await $.state.get(partsDrawn)
    await $.state.set(partsDrawn, version + 1)
    if (!isTurns) return
    const turns = await $.state.get(turnsDrawn)
    await $.state.set(turnsDrawn, turns.version + 1)
  }
  if (eventInput.component === 'TurnDuration') await $.state.get(turnsDrawn)
  else await $.state.get(partsDrawn)
  return passOn(eventInput)
}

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
  addHook('ui.render', { component: ['AbovePrompt', 'PromptHint', 'Spinner', 'TurnDuration', 'Pane'] }, followParts)
  registerCmodPlugin(addHook, cmodPlugin, options, { redrawParts })
}
