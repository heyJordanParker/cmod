import { randomBytes } from 'node:crypto'

export type Holder = { readonly kind: 'device'; readonly device: string } | { readonly kind: 'session'; readonly session: string } | { readonly kind: 'provider'; readonly mod: string }

const deviceKey = /^[0-9a-f]{8}$/

export const deviceKeyOf = (device: string): string => device.replaceAll('-', '').slice(0, 8).toLowerCase()

export function holderKey(holder: Holder): string {
  if (holder.kind === 'device') return holder.device
  if (holder.kind === 'session') return holder.session
  return `${holder.mod}:`
}

export function formatId(holder: Holder, seq: number): string {
  if (holder.kind === 'provider') throw new Error(`a ${holder.mod} channel's ids come from ${holder.mod}, never from cmod serve.`)
  return `${holderKey(holder)}-${seq.toString(36)}`
}

export function holderOf(id: string): Holder {
  if (isModChannel(id)) return { kind: 'provider', mod: id.slice(0, id.indexOf(':')) }
  const dash = id.lastIndexOf('-')
  const key = id.slice(0, dash)
  if (dash <= 0 || !/^[0-9a-z]+$/.test(id.slice(dash + 1))) throw new Error(`${id} is no Board id: an id is <holder>-<number>, or <mod>:<id> for a mod's channel.`)
  return deviceKey.test(key) ? { kind: 'device', device: key } : { kind: 'session', session: key }
}

export const seqOf = (id: string): number => Number.parseInt(id.slice(id.lastIndexOf('-') + 1), 36)

export const isId = (text: string): boolean => /^th_[a-z2-7]{12}(?:-[0-9a-z]+)?$|^[0-9a-f]{8}-[0-9a-z]+$|^[0-9a-f-]{36}-[0-9a-z]+$|^[a-z0-9-]+:/.test(text)

export const isModChannel = (channel: string): boolean => channel.indexOf(':') > 0

const base32 = 'abcdefghijklmnopqrstuvwxyz234567'

export const isThreadId = (id: string): boolean => /^th_[a-z2-7]{12}(?:-[0-9a-z]+)?$/.test(id)

export const newThreadId = (): string => `th_${Array.from(randomBytes(12), (byte) => base32[byte % 32]).join('')}`

export const isArtifactId = (id: string): boolean => /^ar_[a-z2-7]{12}$/.test(id)

export const newArtifactId = (): string => `ar_${Array.from(randomBytes(12), (byte) => base32[byte % 32]).join('')}`

export const threadIdOf = (id: string): string => (id.startsWith('th_') ? id.slice(0, 15) : id)

export const deviceTagOf = (deviceKey: string): string => (Number.parseInt(deviceKey, 16) % 1296).toString(36).padStart(2, '0')

export const replyIdOf = (thread: string, seq: number, tag: string): string => `${thread}-${seq.toString(36)}${tag}`
