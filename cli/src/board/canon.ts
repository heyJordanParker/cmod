const sessionActor = /^person\+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})((?:\/[a-z0-9][a-z0-9_-]{0,63})*)$/

export const canonicalActorOf = (knownAgentOf: ((session: string) => string | undefined) | undefined) => (actor: string): string => {
  if (actor === 'person+person') return 'person'
  const found = knownAgentOf === undefined ? null : sessionActor.exec(actor)
  const agent = found === null ? undefined : knownAgentOf?.(found[1] as string)
  return found === null || agent === undefined ? actor : `person+${agent}${found[2] as string}`
}

export const mappedActors = <Value>(value: Value, canon: (actor: string) => string): Value => {
  if (typeof value === 'string') return (value.startsWith('person+') ? canon(value) : value) as Value
  if (Array.isArray(value)) return value.map((each) => mappedActors(each, canon)) as Value
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, mappedActors(each, canon)])) as Value
}
