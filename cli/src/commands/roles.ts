import { parseArgs } from 'node:util'
import { catalogFor } from '../agents.js'

export const summary = 'List the roles and agent types a session in a folder runs with.'

export const help = `Usage: cmod roles [--cwd <folder>] [--json]

${summary}

A role is one Markdown file: ~/.agents/roles/<role>.md for every project, or
<project>/.agents/roles/<role>.md, which replaces the role of the same name for
that project. Its frontmatter holds description, color, permissions (deny and
ask) and metadata, each system's settings under its own key, and its body holds
the instructions every agent type with the role shares. An agent type is a
folder, ~/.agents/agents/<agent>/ or <project>/.agents/agents/<agent>/, whose
AGENT.md lists its roles in order and whose INSTRUCTIONS.md holds its own
instructions. A session with no agent type gets the role named default.

Prints each role, then each agent type with its roles, as a session in --cwd,
the current folder by default, reads them. --json prints { roles, agentTypes,
errors }, and errors names each file that was skipped and why.`

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { cwd: { type: 'string' }, json: { type: 'boolean', default: false } } })
  if (positionals.length > 0) throw new Error(`cmod roles takes no names.\n\n${help}`)
  const { roles, agentTypes, errors } = catalogFor(values.cwd ?? process.cwd())
  if (values.json) {
    process.stdout.write(`${JSON.stringify({ roles, agentTypes, errors })}\n`)
    return 0
  }
  const lines = [
    ...(roles.length === 0 ? ['No roles. Write one as ~/.agents/roles/<role>.md.'] : ['Roles:', ...roles.map((role) => `  ${role.name}${role.description === '' ? '' : `  ${role.description}`}`)]),
    ...(agentTypes.length === 0 ? [] : ['Agent types:', ...agentTypes.map((agentType) => `  ${agentType.name}  ${agentType.roles.map((role) => role.name).join(', ') || 'no roles'}`)]),
    ...errors.map((error) => `Skipped: ${error}`),
  ]
  process.stdout.write(`${lines.join('\n')}\n`)
  return 0
}
