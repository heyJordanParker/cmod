import type { JsonValue } from './records.js'
import type { Revision } from './store.js'

export type Pane = { readonly id: string } & (
  | { readonly session: string }
  | { readonly shell: { readonly computer: string; readonly folder: string } }
  | { readonly page: { readonly mod: string; readonly id: string; readonly props: Readonly<Record<string, JsonValue>> } }
)

export type SplitDirection = 'row' | 'column'

export type Split = { readonly id: string; readonly direction: SplitDirection; readonly sizes: readonly number[]; readonly children: readonly (Split | Pane)[] }

export type Tab = { readonly id: string; readonly space: string; readonly order: number; readonly name: string; readonly tiling: string; readonly root: Split | Pane }

export type Space = { readonly id: string; readonly name: string; readonly order: number; readonly folder: string; readonly computer: string; readonly mode: string }

export type Beside = { readonly beside: string; readonly direction: SplitDirection; readonly isBefore: boolean }

export type WorkspaceOperation =
  | { readonly type: 'addSpace'; readonly space: Space }
  | { readonly type: 'addTab'; readonly tab: Tab }
  | ({ readonly type: 'split'; readonly pane: Pane } & Beside)
  | { readonly type: 'move'; readonly pane: string; readonly to: Beside | { readonly tab: Tab } }
  | { readonly type: 'resize'; readonly split: string; readonly sizes: readonly number[] }
  | { readonly type: 'update'; readonly id: string; readonly name?: string; readonly order?: number; readonly space?: string; readonly tiling?: string; readonly mode?: string }
  | { readonly type: 'close'; readonly panes: readonly string[] }

export type WorkspaceChange = { readonly id: string; readonly app: string; readonly operations: readonly WorkspaceOperation[] }

export type WorkspaceAnswer = { readonly revisions: Readonly<Record<string, Revision>>; readonly skipped: readonly number[] }

export type Revised<Value> = Value & { readonly revision: Revision }

export type Workspace = { readonly spaces: readonly Revised<Space>[]; readonly tabs: readonly Revised<Tab>[] }

export type WorkspaceChanged = Workspace & { readonly removed: readonly { readonly id: string; readonly revision: Revision }[] }
