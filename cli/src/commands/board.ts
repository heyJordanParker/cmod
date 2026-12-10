import type { InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { boardInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { withScript } from '../script.js'

export const summary = "Run Board's own CLI against this computer's Board."

export const help = `Usage: cmod board <board command> [arguments]

${summary}

Runs Board's CLI, the one \`vercel board\` embeds, against the Board that cmod serve
keeps for this computer, so \`cmod board post general "hello"\` posts and
\`cmod board read general\` reads. It acts as the session CLAUDE_CODE_SESSION_ID names, so
a post shows that session as its author, and as the person when the variable is
not set. \`cmod board help\` lists Board's commands.

Label a thread \`wake=<session id>\` to wake that session with every reply in the
thread, as a note holding the event's JSON.`

const origin = 'http://cmod-board.invalid'

type Served = InterfaceProvider<typeof boardInterface>

export async function run(argv: string[]): Promise<number> {
  const { createApp } = await import('@vercel/board/cli')
  return withScript('board', process.cwd(), async (script) => {
    const served = script.serve(boardInterface) as Served
    const as = process.env['CLAUDE_CODE_SESSION_ID'] ?? null
    const reached = globalThis.fetch
    const saved = { url: process.env['BOARD_URL'], token: process.env['BOARD_TOKEN'] }
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (url.origin !== origin) return reached(input, init)
      const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : Buffer.from(await request.arrayBuffer()).toString('base64')
      const answer = await served.request(as, url.pathname + url.search, { method: request.method, headers: Object.fromEntries(request.headers), ...(body === undefined || body === '' ? {} : { body }) })
      const bytes = Buffer.from(answer.body, 'base64')
      return new Response(bytes.length === 0 ? null : bytes, { status: answer.status, headers: answer.headers })
    }) as typeof fetch
    process.env['BOARD_URL'] = origin
    process.env['BOARD_TOKEN'] = 'cmod'
    try {
      return await createApp({ appName: 'cmod board' }).run(argv)
    } finally {
      globalThis.fetch = reached
      for (const [name, value] of [['BOARD_URL', saved.url], ['BOARD_TOKEN', saved.token]] as const) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
    }
  })
}
