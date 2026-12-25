import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { Catalog } from '@cmodjs/core/src/runtime/agents.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { agentsInterface, isNotHeld, methodName, sessionsInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { projectRootOf } from '../agents.js'
import { currentSession } from '../process.js'
import { withServe } from '../script.js'

export const summary = 'List the roles and agents a session in a folder runs with.'

export const help = `Usage: cmod roles [--cwd <folder>] [--json]

${summary}

A role is one Markdown file: ~/.agents/roles/<role>.md for every project, or
<project>/.agents/roles/<role>.md, which replaces the role of the same name for
that project. A session on a profile reads .agents in the profile's folder in
place of ~/.agents. Its frontmatter holds description, color, permissions (deny and
ask), model, effort, tools, and any setting a mod declares, at the top level as
an agent file takes it, and its body holds the instructions every agent with the
role shares. An agent is one file,
.agents/agents/<agent>.md, or a folder, .agents/agents/<agent>/, whose AGENT.md
is that file and whose instructions/ holds more. Its frontmatter lists its roles
in order, and its body is its instructions. A mod registers agents too. A session
with no agent gets the role named default.

An agent gets the default role, then each of its roles in order, then its own
file. A list and a field no mod declares keep every value, each once. A map joins
key by key. A field that holds one value, such as model, gets the later role's,
and errors names both roles. A value in the agent's own file replaces what its
roles set, and its keys of a map replace theirs.

Prints each role, then each agent with its roles, as cmod serve reads them for a
session in --cwd, the current folder by default. --json prints { roles, agents,
errors }, and errors names each file that was skipped, each value of the wrong
type, and each field two roles set differently.`

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { cwd: { type: 'string' }, json: { type: 'boolean', default: false } } })
  if (positionals.length > 0) throw new Error(`cmod roles takes no names.\n\n${help}`)
  const project = projectRootOf(resolve(values.cwd ?? process.cwd()))
  const own = currentSession(process.env)
  const { roles, agents, errors } = await withServe('roles', async (client) => {
    const session = own === undefined ? undefined : await client.request<SessionData | undefined>(methodName(sessionsInterface, 'session'), [own]).catch((error: unknown) => {
      if (isNotHeld(error)) return undefined
      throw error
    })
    const profile = session?.profile
    return client.request<Pick<Catalog, 'roles' | 'agents' | 'errors'>>(methodName(agentsInterface, 'list'), [project, ...(profile === undefined ? [] : [profile])])
  }, (called) => Promise.reject(new RpcError(rpcCodes.methodNotFound, `cmod roles answers no ${called}.`)))
  if (values.json) {
    process.stdout.write(`${JSON.stringify({ roles, agents, errors })}\n`)
    return 0
  }
  const lines = [
    ...(roles.length === 0 ? ['No roles. Write one as ~/.agents/roles/<role>.md.'] : ['Roles:', ...roles.map((role) => `  ${role.name}${role.description === '' ? '' : `  ${role.description}`}`)]),
    ...(agents.length === 0 ? [] : ['Agents:', ...agents.map((agent) => `  ${agent.name}  ${agent.roles.map((role) => role.name).join(', ') || 'no roles'}`)]),
    ...errors,
  ]
  process.stdout.write(`${lines.join('\n')}\n`)
  return 0
}
