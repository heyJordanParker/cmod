import { appendFile, mkdir, readdir } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { ifMissing, readText } from '../files.js'

export async function appendLines(path: string, lines: readonly unknown[]): Promise<void> {
  if (lines.length === 0) return
  await mkdir(dirname(path), { recursive: true })
  await appendFile(path, lines.map((line) => `${JSON.stringify(line)}\n`).join(''))
}

export async function readLines(path: string): Promise<unknown[]> {
  const text = await readText(path)
  if (text === undefined) return []
  const whole = text.endsWith('\n') ? text : text.slice(0, text.lastIndexOf('\n') + 1)
  return whole
    .split('\n')
    .filter((line) => line !== '')
    .map((line, index) => {
      try {
        return JSON.parse(line) as unknown
      } catch (error) {
        throw new Error(`${path} line ${index + 1} is not JSON: ${(error as Error).message}`)
      }
    })
}

export async function listLineFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(ifMissing([]))
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort()
}
