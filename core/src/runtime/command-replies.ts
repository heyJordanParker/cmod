import type { EventResult } from 'claude-code'
import type { Toast } from '../mod.js'
import { drawWith, elementData, elementOf, Markdown } from '../ui/elements.js'
import { isObject } from '../records.js'
import type { Claude } from './claude.js'
import type { Router } from './router.js'
import { sessionKeyOf } from './state.js'

export type CommandReplies = { answered(text: string, element: JSX.Element | undefined): Promise<void> }

const keptReplies = 200

async function hashOf(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(new TextEncoder().encode(text))))
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function serveCommandReplies({ claude, router, name, command, registered, isImmediate, toast }: { readonly claude: Claude; readonly router: Router; readonly name: string; readonly command: string; readonly registered: () => string | undefined; readonly isImmediate: boolean; readonly toast: Toast }): CommandReplies {
  const held = new Map<string, unknown>()
  const toastId = `command:${command}`
  let isTurnRunning = false
  let toasted: string | undefined
  const dismiss = () => {
    if (toasted === undefined) return
    toasted = undefined
    toast.dismiss(toastId)
  }
  const storeKey = async () => sessionKeyOf(name, 'commandReplies', await claude.session.id())
  const kept = async (text: string): Promise<unknown> => {
    if (held.has(text)) return held.get(text)
    const stored = await claude.store.get(await storeKey())
    return isObject(stored) ? stored[await hashOf(text)] : undefined
  }
  router.add('classic.UserPromptSubmit', async (e, next) => {
    isTurnRunning = true
    return next(e)
  })
  router.add('classic.Stop', async (e, next) => {
    isTurnRunning = false
    dismiss()
    return next(e)
  })
  router.add('ui.render', async (e, next) => {
    if (e.component !== 'CommandOutput' || e.props.command !== registered()) return next(e)
    if (e.props.text === toasted) dismiss()
    const data = await kept(e.props.text)
    if (data === undefined) return next(e)
    return drawWith(claude.ui.resolve(e), () => elementOf(data, `${name}/command:`, () => undefined)) as EventResult<'ui.render'>
  })
  return {
    async answered(text, element) {
      if (isImmediate && isTurnRunning) {
        toasted = text
        toast(`/${command}`, { id: toastId, description: element ?? Markdown({ text }), duration: Infinity })
      }
      if (element === undefined) return
      const data = elementData(element, () => -1)
      held.set(text, data)
      const key = await storeKey()
      const stored = await claude.store.get(key)
      const hash = await hashOf(text)
      const others = Object.entries(isObject(stored) ? stored : {}).filter(([each]) => each !== hash)
      await claude.store.set(key, Object.fromEntries([...others, [hash, data]].slice(-keptReplies)))
    },
  }
}
