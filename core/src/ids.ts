declare const brand: unique symbol

export type Id<Name extends string> = string & { readonly [brand]: Name }

export type Serial<Name extends string> = number & { readonly [brand]: Name }

export type IdOf<Name extends string> = {
  readonly is: (value: unknown) => value is Id<Name>
  readonly parse: (value: unknown) => Id<Name>
}

export type SerialOf<Name extends string> = {
  readonly is: (value: unknown) => value is Serial<Name>
  readonly parse: (value: unknown) => Serial<Name>
}

const idText = /^\S{1,128}$/

function idOf<Name extends string>(name: Name): IdOf<Name> {
  const is = (value: unknown): value is Id<Name> => typeof value === 'string' && idText.test(value)
  return {
    is,
    parse: (value) => {
      if (!is(value)) throw new Error(`${String(JSON.stringify(value))} is no ${name}: an id is 1 to 128 characters with no spaces.`)
      return value
    },
  }
}

function serialOf<Name extends string>(name: Name): SerialOf<Name> {
  const is = (value: unknown): value is Serial<Name> => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
  return {
    is,
    parse: (value) => {
      const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
      if (!is(number)) throw new Error(`${String(JSON.stringify(value))} is no ${name}: it is a whole number from 0.`)
      return number
    },
  }
}

export type SessionId = Id<'SessionId'>
export const SessionId = idOf('SessionId')

export type AgentId = Id<'AgentId'>
export const AgentId = idOf('AgentId')

export type SubagentId = SessionId | AgentId
export const SubagentId: { readonly is: (value: unknown) => value is SubagentId; readonly parse: (value: unknown) => SubagentId } = SessionId

export type MessageId = Id<'MessageId'>
export const MessageId = idOf('MessageId')

export type DeviceId = Id<'DeviceId'>
export const DeviceId = idOf('DeviceId')

export type HarnessId = Id<'HarnessId'>
export const HarnessId = idOf('HarnessId')

export type NativeId = Id<'NativeId'>
export const NativeId = idOf('NativeId')

export type HarnessRef<H extends string = string> = { readonly harness: HarnessId & H; readonly id: NativeId }

export function nativeOf(harness: HarnessId, session: SessionId): HarnessRef {
  return { harness, id: NativeId.parse(session) }
}

export function sessionOfNative(native: HarnessRef): SessionId {
  return SessionId.parse(native.id)
}

export type ProcessId = Id<'ProcessId'>
export const ProcessId = {
  is: (value: unknown): value is ProcessId => typeof value === 'string' && /^\d+@\S+$/.test(value) && value.length <= 128,
  parse(value: unknown): ProcessId {
    if (!ProcessId.is(value)) throw new Error(`${String(JSON.stringify(value))} is no ProcessId: it is <pid>@<startedAt>, such as 4242@2026-12-07T10:00:00.000Z.`)
    return value
  },
  of: (pid: number, startedAt: string): ProcessId => ProcessId.parse(`${pid}@${startedAt}`),
}

export type Sequence = Id<'Sequence'>
export const Sequence = {
  is: (value: unknown): value is Sequence => typeof value === 'string' && /^[^\s:]+:\d+$/.test(value) && value.length <= 128,
  parse(value: unknown): Sequence {
    if (!Sequence.is(value)) throw new Error(`${String(JSON.stringify(value))} is no Sequence: it is <epoch>:<n>, such as k3x9:42.`)
    return value
  },
  of: (epoch: string, count: number): Sequence => Sequence.parse(`${epoch}:${count}`),
  epochOf: (sequence: Sequence): string => sequence.slice(0, sequence.lastIndexOf(':')),
  countOf: (sequence: Sequence): number => Number(sequence.slice(sequence.lastIndexOf(':') + 1)),
}

export type MailId = Serial<'MailId'>
export const MailId = serialOf('MailId')

export const noSession = '' as SessionId

export const noDevice = '' as DeviceId

export const unsavedMessage = '' as MessageId

export const unsavedTask = '' as AgentId

export const unsavedMail = 0 as MailId

export function agentOf(value: string | undefined): AgentId | undefined {
  return value === undefined ? undefined : AgentId.parse(value)
}

const agentAlphabet = 'abcdefghijklmnopqrstuvwxyz234567'

export const agentIdPattern = /^ag_[a-z2-7]{12}$/

export function mintAgentId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12))
  return `ag_${[...bytes].map((byte) => agentAlphabet[byte % 32]).join('')}`
}

export function agentIdOfName(name: string): string {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(name)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return `ag_${Array.from({ length: 12 }, (_, index) => agentAlphabet[Number((hash >> BigInt(index * 5)) & 31n)]).join('')}`
}
