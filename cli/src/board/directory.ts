export type KnownAgent = { readonly agent: string; readonly session: string; readonly at: number }

export type Directory = { readonly people: Readonly<Record<string, string>>; readonly agents: Readonly<Record<string, string>>; readonly names: Readonly<Record<string, string>> }

type DirectoryInput = {
  readonly agents: readonly KnownAgent[]
  readonly nameOf: (agent: string) => string
  readonly isRunning: (session: string) => boolean
  readonly person: { readonly name: string; readonly login: string }
}

const isHandle = (agent: KnownAgent, name: string) => name === agent.session.slice(0, 8)

/** One name for each agent and the person, and the one actor each lowercase name means: the person, else the agent that runs now, else the one that was active last. */
export function directoryOf({ agents, nameOf, isRunning, person }: DirectoryInput): Directory {
  const listed: Record<string, string> = {}
  const meant = new Map<string, { readonly known: KnownAgent; readonly isRunning: boolean }>()
  for (const known of agents) {
    const name = nameOf(known.agent)
    listed[known.agent] = name
    if (name === '' || isHandle(known, name)) continue
    const key = name.toLowerCase()
    const held = meant.get(key)
    if (held === undefined) meant.set(key, { known, isRunning: false })
    else {
      const runs = isRunning(known.session)
      const heldRuns = held.isRunning || isRunning(held.known.session)
      if (runs !== heldRuns ? runs : known.at > held.known.at) meant.set(key, { known, isRunning: runs })
    }
  }
  const names: Record<string, string> = Object.fromEntries([...meant].map(([key, { known }]) => [key, known.agent]))
  for (const key of new Set([person.name.toLowerCase(), person.login.toLowerCase()])) names[key] = 'person'
  return { people: { person: person.name }, agents: listed, names }
}
