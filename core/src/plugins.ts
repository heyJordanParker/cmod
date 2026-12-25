import type { File, Folder, Project } from './agent.js'
import type { JsonValue } from './session/session.js'

export type PluginSource = { readonly type: 'github'; readonly repository: string } | { readonly type: 'folder'; readonly folder: Folder }

export type Plugin = {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly origin: 'builtIn' | 'installed' | 'linked' | 'session'
  readonly source: PluginSource | null
  readonly folder: Folder | null
  readonly project: Project | null
  readonly isEnabled: boolean
  readonly isAutoUpdated: boolean
  readonly errors: readonly string[]
  readonly unsatisfied: readonly string[]
  readonly options: Readonly<Record<string, JsonValue>>
}

export type PluginChange =
  | { readonly type: 'install'; readonly source: PluginSource; readonly name?: string }
  | { readonly type: 'install'; readonly name: string; readonly version?: string }
  | { readonly type: 'update' | 'remove' | 'enable' | 'disable' | 'autoUpdate'; readonly plugin: Plugin }

export type Release = {
  readonly plugin: Plugin
  readonly repository: string
  readonly tag: string
  readonly archive: { readonly url: string; readonly sha256: string }
  readonly dependencies: readonly { readonly name: string; readonly repository: string; readonly description?: string }[]
}

export type TextFile = File & { readonly text: string }

export type SettingChange = { readonly key: string; readonly value: JsonValue; readonly in: 'user' | 'project' | 'local'; readonly project: Project }

export type BoundKey = { readonly combo: string; readonly command: string }

export type LinkedRules = { readonly mod: string; readonly folder: Folder; readonly rules: readonly { readonly name: string; readonly isGlobal: boolean; readonly text: string }[] }

export type ModRow = {
  readonly name: string
  readonly version: string
  readonly state: string
  readonly unsatisfied: readonly string[]
  readonly projectPath?: string
  readonly folder?: string
  readonly dataFolder?: string
  readonly services?: readonly string[]
  readonly stopped?: readonly { readonly program: string; readonly reason: string }[]
  readonly isEnabled: boolean
  readonly isLinked: boolean
  readonly isRemoved: boolean
  readonly hotkeys: readonly { readonly name: string; readonly title: string; readonly combo: string | null; readonly default: string | null }[]
  readonly webApps: readonly { readonly program: string; readonly url: string | null; readonly reason: string | null }[]
  readonly changedAt: string | null
  readonly buildError: string | null
  readonly needsCmod: string | null
  readonly uninstallError: string | null
}
