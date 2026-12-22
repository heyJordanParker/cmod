import type { AgentSettings } from './harness.js'
import type { Mod, Role } from './mod.js'
import type { CurrentSession, Model } from './session/session.js'
import type { Subscription } from './utils/subscription.js'

export type File = { readonly path: string }

export type Folder = { readonly path: string }

export type Project = { readonly path: string }

export type Effort = { readonly name: string }

export type Color = { readonly name: string }

export type Tool = { readonly name: string; readonly pattern: string | null }

export const AgentFile = 'agentFile'
export type AgentFile = { readonly type: typeof AgentFile; readonly file: File }

export const AgentFolder = 'agentFolder'
export type AgentFolder = { readonly type: typeof AgentFolder; readonly folder: Folder }

export type AgentMod = { readonly type: typeof Mod; readonly name: string }

export type Instructions = {
  readonly files: readonly File[]
  read(): Promise<string>
  onChange(listener: () => unknown): Subscription
}

export type AgentDefinition = {
  readonly name: string
  readonly description: string
  readonly roles: readonly Role[]
  readonly instructions: readonly File[] | string
  readonly model: Model | null
  readonly effort: Effort | null
  readonly color: Color | null
  readonly tools: readonly Tool[] | null
  readonly settings: AgentSettings
}

export type Listed<Item> = Item & { readonly project: Project | null }

export type Agent = Listed<Omit<AgentDefinition, 'instructions'>> & {
  readonly instructions: Instructions
  readonly definedBy: AgentFile | AgentFolder | AgentMod
  readonly isDefault: boolean
}

export type AgentRecord = Listed<AgentDefinition> & Pick<Agent, 'definedBy' | 'isDefault'>

export type SkillDefinition = { readonly name: string; readonly description: string; readonly folder: Folder | null; readonly isUserInvocable?: boolean; readonly isAgentInvocable?: boolean }

export type HookCommand = { readonly line: string }

export type HookEvent = Extract<keyof CurrentSession, `on${Capitalize<string>}` | `before${Capitalize<string>}`>

export type Hook = {
  readonly event: HookEvent
  readonly tools: readonly Tool[] | null
  readonly run: HookCommand
  readonly definedIn: File
}

export type AgentName = Pick<AgentDefinition, 'name'>

export type CatalogItems = {
  readonly agents?: readonly AgentDefinition[]
  readonly defaultAgent?: AgentName | null
  readonly skills?: readonly SkillDefinition[]
  readonly hooks?: readonly Hook[]
  readonly instructions?: readonly File[]
}

export type CatalogAnswer = CatalogItems & { readonly mod: string }
