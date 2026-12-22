import { createHash } from 'node:crypto'
import type { Beside, Pane, Space, Split, Tab, WorkspaceOperation } from '@cmodjs/core/src/workspace.js'

type Node = Split | Pane

export type Layout = { readonly spaces: ReadonlyMap<string, Space>; readonly tabs: ReadonlyMap<string, Tab> }

export type Applied = Layout & { readonly skipped: readonly number[] }

const isSplit = (node: Node): node is Split => 'children' in node

export const panesOf = (node: Node): readonly Pane[] => (isSplit(node) ? node.children.flatMap(panesOf) : [node])

export const sessionsOf = ({ tabs }: Pick<Layout, 'tabs'>): Set<string> => new Set([...tabs.values()].flatMap((tab) => panesOf(tab.root)).flatMap((pane) => ('session' in pane ? [pane.session] : [])))

const holds = (node: Node, id: string): boolean => node.id === id || (isSplit(node) && node.children.some((child) => holds(child, id)))

const shared = (sizes: readonly number[]): readonly number[] => {
  const whole = sizes.reduce((sum, size) => sum + size, 0)
  return sizes.map((size) => size / whole)
}

const without = (node: Node, id: string): Node | undefined => {
  if (node.id === id) return undefined
  if (!isSplit(node)) return node
  const at = node.children.findIndex((child) => holds(child, id))
  const child = node.children[at]
  if (child === undefined) return node
  const left = without(child, id)
  if (left !== undefined) return { ...node, children: node.children.with(at, left) }
  const children = node.children.toSpliced(at, 1)
  const [only] = children
  return children.length === 1 ? only : { ...node, children, sizes: shared(node.sizes.toSpliced(at, 1)) }
}

const placed = (node: Node, pane: Pane, { beside, direction, isBefore }: Beside, split: string): Node => {
  if (node.id === beside) return { id: split, direction, sizes: [0.5, 0.5], children: isBefore ? [pane, node] : [node, pane] }
  if (!isSplit(node)) return node
  const at = node.children.findIndex((child) => holds(child, beside))
  const child = node.children[at]
  if (child === undefined) return node
  if (child.id !== beside || node.direction !== direction) return { ...node, children: node.children.with(at, placed(child, pane, { beside, direction, isBefore }, split)) }
  const half = (node.sizes[at] ?? 0) / 2
  return { ...node, children: node.children.toSpliced(isBefore ? at : at + 1, 0, pane), sizes: node.sizes.toSpliced(at, 1, half, half) }
}

const resized = (node: Node, split: string, sizes: readonly number[]): Node => {
  if (!isSplit(node)) return node
  if (node.id === split) return { ...node, sizes: shared(sizes) }
  return holds(node, split) ? { ...node, children: node.children.map((child) => resized(child, split, sizes)) } : node
}

const splitIn = (node: Node, id: string): Split | undefined => {
  if (!isSplit(node)) return undefined
  return node.id === id ? node : node.children.map((child) => splitIn(child, id)).find((found) => found !== undefined)
}

const arrangement = (node: Node): unknown => {
  if (isSplit(node)) return [node.direction, node.sizes, node.children.map(arrangement)]
  if ('session' in node) return ['session', node.session]
  if ('shell' in node) return ['shell', node.shell.computer, node.shell.folder]
  return ['page', node.page.mod, node.page.id, node.page.props]
}

export const isArrangedAs = (one: Tab, other: Tab): boolean => JSON.stringify(arrangement(one.root)) === JSON.stringify(arrangement(other.root))

export const copiedId = (seed: string, id: string): string => createHash('sha256').update(`${seed}\n${id}`).digest('hex').slice(0, 32)

const renamed = (node: Node, seed: string): Node => (isSplit(node) ? { ...node, id: copiedId(seed, node.id), children: node.children.map((child) => renamed(child, seed)) } : { ...node, id: copiedId(seed, node.id) })

export const copyBeside = (tab: Tab, tabs: Iterable<Tab>, seed: string, computer: string): Tab => {
  const next = Math.min(...[...tabs].filter((each) => each.space === tab.space && each.order > tab.order).map((each) => each.order))
  return { ...tab, id: copiedId(seed, tab.id), name: `${tab.name} (from ${computer})`, order: Number.isFinite(next) ? (tab.order + next) / 2 : tab.order + 1, root: renamed(tab.root, seed) }
}

export function applied(layout: Layout, change: { readonly id: string; readonly operations: readonly WorkspaceOperation[] }, computer: string): Applied {
  const spaces = new Map(layout.spaces)
  const tabs = new Map(layout.tabs)
  const tabOf = (id: string) => [...tabs.values()].find((tab) => holds(tab.root, id))
  const leave = (space: string) => {
    if (![...tabs.values()].some((tab) => tab.space === space)) spaces.delete(space)
  }
  const remove = (tab: Tab, pane: string) => {
    const root = without(tab.root, pane)
    if (root !== undefined) return void tabs.set(tab.id, { ...tab, root })
    tabs.delete(tab.id)
    leave(tab.space)
  }
  const put = (pane: Pane, to: Beside, split: string): boolean => {
    const tab = tabOf(to.beside)
    if (tab === undefined) return false
    tabs.set(tab.id, { ...tab, root: placed(tab.root, pane, to, split) })
    return true
  }
  const run = (operation: WorkspaceOperation, split: string): boolean => {
    switch (operation.type) {
      case 'addSpace': {
        if (!spaces.has(operation.space.id)) spaces.set(operation.space.id, operation.space)
        return true
      }
      case 'addTab': {
        const { tab } = operation
        if (!spaces.has(tab.space)) return false
        const known = tabs.get(tab.id)
        if (known !== undefined && isArrangedAs(known, tab)) return true
        const added = known === undefined ? tab : copyBeside({ ...tab, space: known.space, order: known.order }, tabs.values(), split, computer)
        if (panesOf(added.root).some((pane) => tabOf(pane.id) !== undefined)) return false
        tabs.set(added.id, added)
        return true
      }
      case 'split':
        return tabOf(operation.pane.id) === undefined && put(operation.pane, operation, split)
      case 'move': {
        const from = tabOf(operation.pane)
        const pane = from === undefined ? undefined : panesOf(from.root).find((each) => each.id === operation.pane)
        if (from === undefined || pane === undefined) return false
        if ('tab' in operation.to) {
          const { tab } = operation.to
          if (tabs.has(tab.id) || !spaces.has(tab.space)) return false
          tabs.set(tab.id, { ...tab, root: pane })
          remove(from, pane.id)
          return true
        }
        const { beside } = operation.to
        const rest = without(from.root, pane.id)
        const isThere = holds(from.root, beside) ? rest !== undefined && holds(rest, beside) : tabOf(beside) !== undefined
        if (!isThere) return false
        remove(from, pane.id)
        return put(pane, operation.to, split)
      }
      case 'resize': {
        const tab = tabOf(operation.split)
        if (tab === undefined || splitIn(tab.root, operation.split)?.children.length !== operation.sizes.length) return false
        tabs.set(tab.id, { ...tab, root: resized(tab.root, operation.split, operation.sizes) })
        return true
      }
      case 'update': {
        const { id, name, order, space, tiling, mode } = operation
        const tab = tabs.get(id)
        const named = { ...(name === undefined ? {} : { name }), ...(order === undefined ? {} : { order }) }
        if (tab !== undefined) {
          if (space !== undefined && !spaces.has(space)) return false
          tabs.set(id, { ...tab, ...named, ...(space === undefined ? {} : { space }), ...(tiling === undefined ? {} : { tiling }) })
          leave(tab.space)
          return true
        }
        const known = spaces.get(id)
        if (known === undefined) return false
        spaces.set(id, { ...known, ...named, ...(mode === undefined ? {} : { mode }) })
        return true
      }
      case 'close': {
        const found = operation.panes.map((pane) => {
          const tab = tabOf(pane)
          if (tab !== undefined) remove(tab, pane)
          return tab !== undefined
        })
        return found.includes(true)
      }
    }
  }
  const skipped = change.operations.flatMap((operation, index) => (run(operation, copiedId(change.id, String(index))) ? [] : [index]))
  return { spaces, tabs, skipped }
}
