import type { CommandRunResult } from '../harness.js'
import type { Job, Mod } from '../mod.js'
import { parse } from '../vendor.js'
import type { Deadline } from '../runtime/deadline.js'
import { serveCommandReplies } from '../runtime/command-replies.js'
import { engineOf } from '../runtime/engine.js'
import { modNote } from '../session/context/turn/message/note.js'
import { messageOf } from '../utils/text.js'
import { withinDeadline } from './context.js'

export type CommandReply = string | { text?: string; note?: string } | { text: string; element: JSX.Element; note?: string } | undefined

export type SlashCommand = { readonly name: string; remove(): void }

const deadline: Deadline = { ms: 30000, job: 'slashCommand' }

const commandName = /^[A-Za-z0-9_-]{1,64}$/

export function slashCommand<State extends object = Record<never, never>>(options: {
  readonly name: string
  readonly description: string
  readonly argumentHint?: string
  readonly immediate?: true
  readonly reply: (input: { args: string; positionals: string[] }, mod: Mod<State>) => CommandReply | void | Promise<CommandReply | void>
}): Job<SlashCommand, State> {
  const { name, description, argumentHint, immediate, reply } = options
  return (job) => {
    const { mod, announce, reserveName } = job
    const { claude, router, report, answerInput, markdownIn, keepReplies } = engineOf(mod)
    if (!commandName.test(name)) throw new Error(`${mod.name}: "${name}" is not a slash command name. Use 1 to 64 letters, digits, "_", or "-", without the slash.`)
    const reserved = reserveName('slashCommand', name, `${mod.name}: the slash command /${name} is already added. Give each slashCommand its own name.`)

    let registered: string | undefined
    claude.command.register({ name, description, ...(argumentHint === undefined ? {} : { argumentHint }), ...(immediate === undefined ? {} : { immediate }) }).then(
      ({ command }) => {
        registered = command
      },
      (error: unknown) => {
        report({ id: `command:${name}`, message: `/${name} is not added`, error })
      },
    )
    announce(`/${name}`)
    const replies = serveCommandReplies({ claude, router, name: mod.name, data: mod.dataFolder, command: name, registered: () => registered, isImmediate: immediate === true, toast: mod.toast, markdownIn, keepReplies })

    const answering = router.add('command.run', async (e, next) => {
      if (e.command !== registered) return next(e)
      try {
        return await answerInput(async () => {
          const answered = await withinDeadline(mod, deadline, `/${name}`, () => reply({ args: e.args, positionals: splitWords(e.args) }, mod))
          const text = typeof answered === 'string' ? answered : answered?.text
          if (text !== undefined) await replies.answered(text, answered !== undefined && typeof answered !== 'string' && 'element' in answered ? answered.element : undefined)
          return answerOf(mod.name, answered)
        }, () => next(e))
      } catch (error) {
        return { text: `/${name} failed: ${oneLine(error)}` }
      }
    })
    return {
      name,
      remove() {
        answering.remove()
        reserved.remove()
      },
    }
  }
}

function answerOf(name: string, reply: CommandReply | void): CommandRunResult {
  if (reply === undefined) return {}
  if (typeof reply === 'string') return { text: reply }
  return { ...(reply.text === undefined ? {} : { text: reply.text }), ...(reply.note === undefined ? {} : { context: [modNote(name, reply.note)] }) }
}

function splitWords(args: string): string[] {
  return parse(args, (key) => `$${key}`).flatMap((entry) => {
    if (typeof entry === 'string') return [entry]
    if ('comment' in entry) return []
    if (entry.op === 'glob') return [entry.pattern]
    return [entry.op]
  })
}

function oneLine(error: unknown): string {
  return messageOf(error).replace(/\s*\n\s*/g, ' ')
}
