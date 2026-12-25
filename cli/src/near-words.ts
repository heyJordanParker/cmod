import type { Database } from 'bun:sqlite'

const longestWord = 40

const mostNear = 5

const firstLetters = [...'abcdefghijklmnopqrstuvwxyz']

const separators = /[^\p{L}\p{N}\p{Co}]+/u

const lettersInARow = /\p{L}{4}/u

export function tokensOf(text: string): string[] {
  return text.normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC').toLowerCase().split(separators).filter((token) => token !== '')
}

export const isListed = (word: string): boolean => word.length <= longestWord && lettersInARow.test(word)

export function countWords(counted: Map<string, number>, text: string): void {
  for (const word of new Set(tokensOf(text).filter(isListed))) counted.set(word, (counted.get(word) ?? 0) + 1)
}

export const wordsTable = (table: string): string => `create table if not exists ${table} (word text primary key, messages integer not null) without rowid`

export function addWords(db: Database, table: string, counted: ReadonlyMap<string, number>): void {
  const add = db.query(`insert into ${table} (word, messages) values (?, ?) on conflict (word) do update set messages = messages + excluded.messages`)
  for (const [word, messages] of counted) add.run(word, messages)
}

const typosOf = (length: number): number => (length >= 8 ? 2 : length >= 4 ? 1 : 0)

function changes(typed: readonly string[], word: readonly string[], isBeginning: boolean): number {
  let earlier: number[] = []
  let row = Array.from({ length: word.length + 1 }, (_, index) => index)
  for (let at = 1; at <= typed.length; at += 1) {
    const next = [at]
    for (let to = 1; to <= word.length; to += 1) {
      const changed = Math.min((row[to] as number) + 1, (next[to - 1] as number) + 1, (row[to - 1] as number) + (typed[at - 1] === word[to - 1] ? 0 : 1))
      const isSwapped = at > 1 && to > 1 && typed[at - 1] === word[to - 2] && typed[at - 2] === word[to - 1]
      next.push(isSwapped ? Math.min(changed, (earlier[to - 2] as number) + 1) : changed)
    }
    earlier = row
    row = next
  }
  return isBeginning ? Math.min(...row) : (row[word.length] as number)
}

export function nearWords(db: Database, table: string, typed: string, isBeginning: boolean): string[] {
  const [token, ...others] = tokensOf(typed)
  const letters = [...(token ?? '')]
  const typos = typosOf(letters.length)
  if (token === undefined || others.length > 0 || typos === 0) return []
  const [first, second, ...rest] = letters as [string, string, ...string[]]
  const listed = db.query<{ word: string; messages: number }, [string, string, number, number]>(`select word, messages from ${table} where word >= ? and word < ? and length(word) between ? and ?`)
  const lengths = [letters.length - typos, isBeginning ? longestWord : letters.length + typos] as const
  const found = listed.all(first, `${first}\u{10FFFF}`, ...lengths)
  if (typos > 1) {
    const tail = token.slice(first.length)
    const otherStarts = new Set([tail, [second, first, ...rest].join(''), ...firstLetters.flatMap((letter) => [letter + tail, letter + token])].filter((start) => !start.startsWith(first)))
    for (const start of otherStarts) found.push(...listed.all(start, `${start}${isBeginning ? '\u{10FFFF}' : '\u0000'}`, ...lengths))
  }
  return [...new Map(found.map((each) => [each.word, each])).values()]
    .map(({ word, messages }) => ({ word, messages, typos: changes(letters, [...word], isBeginning) + (word.startsWith(first) ? 0 : 1) }))
    .filter((each) => each.typos > 0 && each.typos <= typos)
    .toSorted((left, right) => left.typos - right.typos || right.messages - left.messages || left.word.localeCompare(right.word))
    .slice(0, mostNear)
    .map(({ word }) => word)
}
