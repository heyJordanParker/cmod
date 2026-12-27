export function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

export function firstLine(text: string): string {
  return text.split('\n').find((line) => line.trim() !== '')?.trim() ?? ''
}

const drawnTags = /<\/?(?:mark|kbd|ins|del|small|icon|progress|header|cite|details|summary|br|sub|sup|u)(?![\w-])[^<>]*>/gi

export function replyPreview(text: string): string {
  const lines = text.replace(drawnTags, '').split('\n')
  const isTableRule = (line: string) => /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/.test(line)
  const plain = lines.filter((line) => !/^\s*(`{3,}|~{3,})/.test(line) && !isTableRule(line)).map(plainLine)
  return plain.find((line) => line !== '') ?? ''
}

function plainLine(line: string): string {
  return line
    .replace(/^\s*(?:>\s*)*/, '')
    .replace(/^\[![A-Za-z]+\]\s*/, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<!\w)(\*|_)(?=\S)(.+?)(?<=\S)\1(?!\w)/g, '$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const summaryChars = 200

export function questionOf(input: Readonly<Record<string, unknown>>): string | undefined {
  const question = (input['questions'] as readonly { readonly question?: unknown }[] | undefined)?.[0]?.question
  return typeof question === 'string' ? question : undefined
}

export function callSummary(input: Readonly<Record<string, unknown>>): string {
  const named = [input['command'], input['file_path'], input['path'], input['pattern'], input['url'], input['query'], questionOf(input), input['description'], input['prompt']].find((value) => typeof value === 'string')
  return firstLine(typeof named === 'string' ? named : JSON.stringify(input)).slice(0, summaryChars)
}

export function leadingJson(text: string): unknown {
  let depth = 0
  let isInString = false
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (isInString) {
      if (char === '\\') at += 1
      else if (char === '"') isInString = false
    } else if (char === '"') isInString = true
    else if (char === '{' || char === '[') depth += 1
    else if ((char === '}' || char === ']') && --depth === 0) return parsedJson(text.slice(0, at + 1))
  }
  return undefined
}

export function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function formatExit(code: number | null, reason: string): string {
  const exit = code === null ? 'was stopped by a signal' : `exited ${code}`
  const clause = reason.trim().replace(/[.!?]+$/, '')
  return clause ? `${exit}: ${clause}` : exit
}
