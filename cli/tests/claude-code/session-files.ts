import { randomUUID } from 'node:crypto'
import { appendFileSync, closeSync, openSync, readSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { NativeId, sessionOfNative } from '@cmodjs/core/src/ids.js'
import { claudeCodeHarness, isObject, sessionMetadataText, settingsRow, type SessionMetadata } from '@cmodjs/core/src/records.js'
import { projectFolders, projectsFolder, transcriptPaths } from './transcripts.js'

export type SessionChanges = { readonly title?: string; readonly metadata?: SessionMetadata; readonly model?: string; readonly effort?: string; readonly agentType?: string }

const tailBytes = 65_536

export function updateSession(native: string, { title, metadata, model, effort, agentType }: SessionChanges): null {
  const sessionId = NativeId.parse(native)
  const [path] = transcriptPaths(sessionOfNative({ harness: claudeCodeHarness, id: sessionId }), '')
  if (path === undefined) throw new Error(`No Claude Code transcript is named ${sessionId}.jsonl under ${projectsFolder()}.`)
  const rows = [
    ...(title === undefined ? [] : [{ type: 'custom-title', customTitle: title, sessionId }]),
    ...(metadata === undefined ? [] : [metadataRow(path, sessionId, metadata)]),
    ...(model === undefined && effort === undefined && agentType === undefined ? [] : [{ type: settingsRow, model, effort, agentType, sessionId }]),
  ]
  if (rows.length > 0) appendFileSync(path, rows.map((row) => `${JSON.stringify(row)}\n`).join(''))
  return null
}

export function deleteSession(native: string): null {
  const id = NativeId.parse(native)
  for (const folder of projectFolders()) {
    rmSync(join(folder, `${id}.jsonl`), { force: true })
    rmSync(join(folder, id), { recursive: true, force: true })
  }
  return null
}

function metadataRow(path: string, sessionId: NativeId, metadata: SessionMetadata) {
  const { parentUuid, cwd } = lastRow(path)
  return { parentUuid, isSidechain: false, userType: 'external', cwd, sessionId, type: 'system', subtype: 'informational', content: sessionMetadataText(metadata), isMeta: false, timestamp: new Date().toISOString(), uuid: randomUUID(), level: 'info' }
}

function lastRow(path: string): { readonly parentUuid: string | null; readonly cwd: string } {
  const { size } = statSync(path)
  const descriptor = openSync(path, 'r')
  try {
    for (let length = Math.min(tailBytes, size); ; length = Math.min(length * 4, size)) {
      const bytes = Buffer.alloc(length)
      const lines = bytes.subarray(0, readSync(descriptor, bytes, 0, length, size - length)).toString('utf8').split('\n')
      for (const line of (length === size ? lines : lines.slice(1)).reverse()) {
        const row = rowOf(line)
        if (isMessageRow(row)) return { parentUuid: row.uuid, cwd: row.cwd }
      }
      if (length === size) return { parentUuid: null, cwd: '' }
    }
  } finally {
    closeSync(descriptor)
  }
}

const isMessageRow = (row: unknown): row is { readonly uuid: string; readonly cwd: string } => isObject(row) && typeof row['uuid'] === 'string' && typeof row['cwd'] === 'string'

function rowOf(line: string): unknown {
  if (!line.includes('"uuid"')) return undefined
  try {
    return JSON.parse(line)
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}
