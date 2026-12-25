import type { ElementTable, RenderElement } from '../ui/types.js'
import type { EventAnswer } from '../harness.js'
import type { Toast } from '../mod.js'
import { drawWith, elementData, elementOf, Markdown, type MarkdownProps } from '../ui/elements.js'
import { isObject } from '../records.js'
import type { ModSession } from '../harness.js'
import type { Router } from './router.js'
import { sessionFiles } from './session-files.js'
import type { StyledAt } from '../ui/styles.js'
import { styledAt, type UiArea } from './ui.js'

export type CommandReplies = { answered(text: string, element: JSX.Element | undefined): Promise<void> }

const keptReplies = 200

async function hashOf(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(new TextEncoder().encode(text))))
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function repliesIn(row: string): string[] {
  return row.split(': ').map((_part, index, parts) => parts.slice(index).join(': '))
}

export function serveCommandReplies({ claude, router, name, data, command, registered, isImmediate, toast, markdownIn, keepReplies }: { readonly claude: ModSession; readonly router: Router; readonly name: string; readonly data: string; readonly command: string; readonly registered: () => string | undefined; readonly isImmediate: boolean; readonly toast: Toast; readonly markdownIn: (table: ElementTable, at: StyledAt) => ((props: MarkdownProps) => RenderElement) | undefined; readonly keepReplies: UiArea<object>['keepReplies'] }): CommandReplies {
  const held = new Map<string, unknown>()
  const toastId = `command:${command}`
  let isTurnRunning = false
  let toasted: string | undefined
  const dismiss = () => {
    if (toasted === undefined) return
    toasted = undefined
    toast.dismiss(toastId)
  }
  const values = sessionFiles(claude, data)
  const kept = async (row: string): Promise<unknown> => {
    const replies = repliesIn(row)
    const reply = replies.find((each) => held.has(each))
    if (reply !== undefined) return held.get(reply)
    const stored = await values.get(await claude.session.id(), 'commandReplies')
    if (!isObject(stored)) return undefined
    for (const each of replies) {
      const data = stored[await hashOf(each)]
      if (data !== undefined) return data
    }
    return undefined
  }
  keepReplies(kept, async () => isObject(await values.get(await claude.session.id(), 'commandReplies')))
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
    if (toasted !== undefined && repliesIn(e.props.text).includes(toasted)) dismiss()
    const data = await kept(e.props.text)
    if (data === undefined) return next(e)
    const table = claude.ui.resolve(e)
    return drawWith(table, () => elementOf(data, `${name}/command:`, () => undefined), markdownIn(table, styledAt(e))) as EventAnswer<'ui.render'>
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
      const session = await claude.session.id()
      const stored = await values.get(session, 'commandReplies')
      const hash = await hashOf(text)
      const others = Object.entries(isObject(stored) ? stored : {}).filter(([each]) => each !== hash)
      await values.set(session, 'commandReplies', Object.fromEntries([...others, [hash, data]].slice(-keptReplies)))
    },
  }
}
