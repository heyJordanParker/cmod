import type { MessageOf } from './message.js'

export const Command = 'command'

export type Command = MessageOf<typeof Command> & {
  readonly name: string
  readonly args: string
  readonly output: string
}
