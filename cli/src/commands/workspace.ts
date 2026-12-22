import { parseArgs } from 'node:util'
import { methodName, sessionsInterface, workspaceInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import type { Pane, Split, Workspace, WorkspaceAnswer, WorkspaceChange } from '@cmodjs/core/src/workspace.js'
import { withServe } from '../script.js'

export const summary = 'Print the spaces, tabs, and splits every app draws, or close panes.'

export const help = `Usage: cmod workspace [--json]
       cmod workspace close <pane>...

${summary}

The Workspace is one layout for all of your computers. Each space holds tabs, and
each tab holds panes, split side by side or stacked. A pane shows a session, a
shell, or a mod's page, and keeps its place when that session ends or its
computer restarts. Without a command it prints the Workspace as a tree, with
the id of each pane. close removes panes, and archives each session that no
other pane shows.`

const asked = <Answer>(name: string, method: string, ...args: readonly unknown[]) => withServe('workspace', (client) => client.request<Answer>(methodName(name, method), args), (called) => Promise.reject(new RpcError(rpcCodes.methodNotFound, `cmod workspace answers no ${called}.`)))

const byOrder = (one: { readonly order: number }, other: { readonly order: number }) => one.order - other.order

const linesOf = (node: Split | Pane, titles: ReadonlyMap<string, string>, indent: string, share = ''): string[] => {
  if ('children' in node) return [`${indent}${share}${node.direction === 'row' ? 'side by side' : 'stacked'}`, ...node.children.flatMap((child, index) => linesOf(child, titles, `${indent}  `, `${Math.round((node.sizes[index] ?? 0) * 100)}%  `))]
  const shown = 'session' in node ? `${titles.get(node.session) ?? 'session'}  ${node.session}` : 'shell' in node ? `shell in ${node.shell.folder}` : `${node.page.mod} ${node.page.id}`
  return [`${indent}${share}${shown}  [${node.id}]`]
}

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { json: { type: 'boolean', default: false } } })
  const [command, ...panes] = positionals
  if (command === 'close' && panes.length > 0) {
    const answer = await asked<WorkspaceAnswer>(workspaceInterface, 'change', { id: crypto.randomUUID(), app: 'cmod', operations: panes.map((pane) => ({ type: 'close', panes: [pane] })) } satisfies WorkspaceChange)
    const missing = answer.skipped.map((index) => panes[index])
    if (missing.length > 0) throw new Error(`the Workspace holds no pane ${missing.join(', ')}. cmod workspace prints the id of each.`)
    process.stdout.write(`Closed ${panes.length === 1 ? '1 pane' : `${panes.length} panes`}.\n`)
    return 0
  }
  if (command !== undefined) throw new Error(help)
  const workspace = await asked<Workspace>(workspaceInterface, 'get')
  if (values.json) {
    process.stdout.write(`${JSON.stringify(workspace)}\n`)
    return 0
  }
  const titles = new Map((await asked<readonly SessionData[]>(sessionsInterface, 'sessions', { everyProject: true })).map(({ id, title }) => [id as string, title]))
  const lines = workspace.spaces.toSorted(byOrder).flatMap((space) => [space.name, ...workspace.tabs.filter((tab) => tab.space === space.id).toSorted(byOrder).flatMap((tab) => [`  ${tab.name}`, ...linesOf(tab.root, titles, '    ')])])
  process.stdout.write(lines.length === 0 ? 'The Workspace is empty. An app that draws it, such as Herdr, adds the first space.\n' : `${lines.join('\n')}\n`)
  return 0
}
