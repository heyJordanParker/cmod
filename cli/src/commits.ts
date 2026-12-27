import { randomBytes } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SessionId } from '@cmodjs/core/src/ids.js'
import { storeFolder } from '@cmodjs/core/src/records.js'
import { capture, cmodArgv } from './process.js'
import { checkoutRootOf } from './repository.js'
import type { Commit } from './costs.js'
import { telemetryEndpoint, type Span, type Telemetry } from './telemetry.js'

export const commitSpan = 'commit'

export const rewriteSpan = 'commit.rewrite'

export const shaAttribute = 'vcs.ref.head.revision'

export const rewrittenAttribute = 'cmod.commit.rewritten'

export const repositoryAttribute = 'cmod.repository'

const hookName = 'cmod-cost'

const answerMs = 2000

const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`

type Environment = Readonly<Record<string, string | undefined>>

function hookCommand(env: Environment): string {
  const installed = join(storeFolder(env), 'programs', 'cmod')
  const argv = existsSync(installed) ? [installed] : cmodArgv()
  return [...argv.map(quoted), 'telemetry', 'commit'].join(' ')
}

function heldSettings(env: Environment): (readonly [string, string])[] {
  return Array.from({ length: Number(env['GIT_CONFIG_COUNT'] ?? 0) }, (_, at) => [env[`GIT_CONFIG_KEY_${at}`] ?? '', env[`GIT_CONFIG_VALUE_${at}`] ?? ''] as const).filter(([key]) => key !== '' && !key.startsWith(`hook.${hookName}.`))
}

export function commitHooks(env: Environment): Record<string, string> {
  const settings = [...heldSettings(env), [`hook.${hookName}.command`, hookCommand(env)], [`hook.${hookName}.event`, 'post-commit'], [`hook.${hookName}.event`, 'post-rewrite']] as const
  return Object.fromEntries([
    ['GIT_CONFIG_COUNT', String(settings.length)],
    ...settings.flatMap(([key, value], at) => [
      [`GIT_CONFIG_KEY_${at}`, key],
      [`GIT_CONFIG_VALUE_${at}`, value],
    ]),
  ])
}

const isTemporary = (root: string) => [tmpdir(), '/tmp'].some((folder) => existsSync(folder) && `${root}/`.startsWith(`${realpathSync(folder)}/`))

const text = (key: string, value: string) => ({ key, value: { stringValue: value } })

export async function recordCommit(session: SessionId, rewrites: string): Promise<void> {
  const root = await checkoutRootOf(process.cwd())
  if (root === undefined || isTemporary(realpathSync(root))) return
  const moves = rewrites.split('\n').flatMap((line) => {
    const [from, to] = line.trim().split(/\s+/)
    return from === undefined || to === undefined ? [] : [{ from, to }]
  })
  const head = moves.length > 0 ? '' : (await capture(['git', 'rev-parse', 'HEAD'])).stdout.trim()
  const recorded = moves.length > 0 ? moves.map(({ from, to }) => ({ name: rewriteSpan, attributes: [text(shaAttribute, to), text(rewrittenAttribute, from)] })) : [{ name: commitSpan, attributes: [text(shaAttribute, head)] }]
  const at = String(BigInt(Date.now()) * 1_000_000n)
  const spans = recorded.map(({ name, attributes }) => ({ traceId: randomBytes(16).toString('hex'), spanId: randomBytes(8).toString('hex'), name, startTimeUnixNano: at, endTimeUnixNano: at, attributes: [text('session.id', session), text(repositoryAttribute, root), ...attributes] }))
  const answer = await fetch(`${telemetryEndpoint()}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans }] }] }), signal: AbortSignal.timeout(answerMs) })
  if (!answer.ok) throw new Error(`cmod serve answered ${answer.status} to a commit's record: ${await answer.text()}`)
}

export async function commitsIn(telemetry: Pick<Telemetry, 'query'>, since: string): Promise<readonly Commit[]> {
  const recorded = (name: string) => telemetry.query({ name, since, limit: Number.MAX_SAFE_INTEGER })
  const sha = (span: Span, attribute: string) => String(span.attributes[attribute])
  const moved = new Map((await recorded(rewriteSpan)).map((span) => [sha(span, rewrittenAttribute), sha(span, shaAttribute)]))
  const latest = (from: string): string => {
    const to = moved.get(from)
    if (to === undefined || to === from) return from
    moved.delete(from)
    const last = latest(to)
    moved.set(from, last)
    return last
  }
  return (await recorded(commitSpan)).flatMap((span) => (span.session === null ? [] : [{ session: span.session, at: span.start, sha: latest(sha(span, shaAttribute)) }]))
}
