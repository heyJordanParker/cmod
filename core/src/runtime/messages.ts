import { messageOf } from '../utils/text.js'

export const pageSize = 100

export const transcriptsChanged = 'changed while cmod read them. Run the command again.'

export async function* messagePages<Each extends { readonly id: string }>(ask: (options: Readonly<Record<string, unknown>>) => Promise<readonly Each[]>, options: Readonly<Record<string, unknown>>): AsyncGenerator<readonly Each[]> {
  let asked = options
  for (;;) {
    const page = await ask({ ...asked, limit: pageSize }).catch((error: unknown) => {
      if (asked === options && options['after'] !== undefined && messageOf(error).endsWith(transcriptsChanged)) return []
      throw error
    })
    yield page
    const last = page.at(-1)
    if (last === undefined || page.length !== pageSize) return
    const { reader: _, ...rest } = asked
    asked = { ...rest, after: last.id }
  }
}
