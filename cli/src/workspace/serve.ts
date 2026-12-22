import { isObject, type JsonValue } from '@cmodjs/core/src/records.js'
import { workspaceInterface, type Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { Beside, Pane, Space, Split, SplitDirection, Tab, WorkspaceChange, WorkspaceOperation } from '@cmodjs/core/src/workspace.js'
import type { OpenedWorkspace, Sent } from './workspace.js'

type Given = Readonly<Record<string, unknown>>

const refuse = (what: string, given: unknown): never => {
  throw new RpcError(rpcCodes.invalidParams, `${workspaceInterface}.change takes ${what}, not ${JSON.stringify(given)}.`)
}

const objectOf = (value: unknown, what: string): Given => (isObject(value) ? value : refuse(what, value))

const textIn = (given: Given, key: string): string => {
  const value = given[key]
  return typeof value === 'string' ? value : refuse(`text as ${key}`, value)
}

const idIn = (given: Given, key: string): string => textIn(given, key) || refuse(`a ${key} that is not empty`, given[key])

const numberIn = (given: Given, key: string): number => {
  const value = given[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : refuse(`a number as ${key}`, value)
}

const sizesIn = (given: Given): readonly number[] => {
  const sizes = given['sizes']
  return Array.isArray(sizes) && sizes.every((size): size is number => typeof size === 'number' && Number.isFinite(size) && size > 0) ? sizes : refuse('sizes as numbers above 0', sizes)
}

const directionIn = (given: Given): SplitDirection => {
  const direction = given['direction']
  return direction === 'row' || direction === 'column' ? direction : refuse('row or column as direction', direction)
}

const paneOf = (value: unknown): Pane => {
  const given = objectOf(value, 'a pane as { id } with a session, a shell, or a page')
  const id = idIn(given, 'id')
  if (given['session'] !== undefined) return { id, session: idIn(given, 'session') }
  if (given['shell'] !== undefined) {
    const shell = objectOf(given['shell'], 'a shell as { computer, folder }')
    return { id, shell: { computer: idIn(shell, 'computer'), folder: idIn(shell, 'folder') } }
  }
  const page = objectOf(given['page'], 'a pane with a session, a shell, or a page as { mod, id, props }')
  return { id, page: { mod: idIn(page, 'mod'), id: idIn(page, 'id'), props: objectOf(page['props'] ?? {}, 'props as an object') as Readonly<Record<string, JsonValue>> } }
}

const nodeOf = (value: unknown): Split | Pane => {
  if (!isObject(value) || value['children'] === undefined) return paneOf(value)
  const children = value['children']
  const sizes = sizesIn(value)
  if (!Array.isArray(children) || children.length < 2 || children.length !== sizes.length) return refuse('a split of 2 children or more, with a size for each', value)
  return { id: idIn(value, 'id'), direction: directionIn(value), sizes, children: children.map(nodeOf) }
}

const tabOf = (value: unknown): Tab => {
  const given = objectOf(value, 'a tab as { id, space, order, name, tiling, root }')
  return { id: idIn(given, 'id'), space: idIn(given, 'space'), order: numberIn(given, 'order'), name: textIn(given, 'name'), tiling: textIn(given, 'tiling'), root: nodeOf(given['root']) }
}

const spaceOf = (value: unknown): Space => {
  const given = objectOf(value, 'a space as { id, name, order, folder, computer, mode }')
  return { id: idIn(given, 'id'), name: textIn(given, 'name'), order: numberIn(given, 'order'), folder: textIn(given, 'folder'), computer: textIn(given, 'computer'), mode: textIn(given, 'mode') }
}

const besideOf = (given: Given): Beside => ({ beside: idIn(given, 'beside'), direction: directionIn(given), isBefore: given['isBefore'] === true })

const operationOf = (value: unknown): WorkspaceOperation => {
  const given = objectOf(value, 'operations as objects')
  switch (given['type']) {
    case 'addSpace':
      return { type: 'addSpace', space: spaceOf(given['space']) }
    case 'addTab':
      return { type: 'addTab', tab: tabOf(given['tab']) }
    case 'split':
      return { type: 'split', pane: paneOf(given['pane']), ...besideOf(given) }
    case 'move': {
      const to = objectOf(given['to'], 'a move to { beside, direction, isBefore } or { tab }')
      return { type: 'move', pane: idIn(given, 'pane'), to: to['tab'] === undefined ? besideOf(to) : { tab: tabOf(to['tab']) } }
    }
    case 'resize':
      return { type: 'resize', split: idIn(given, 'split'), sizes: sizesIn(given) }
    case 'update': {
      const texts = Object.fromEntries((['name', 'space', 'tiling', 'mode'] as const).flatMap((key) => (given[key] === undefined ? [] : [[key, textIn(given, key)]])))
      return { type: 'update', id: idIn(given, 'id'), ...texts, ...(given['order'] === undefined ? {} : { order: numberIn(given, 'order') }) }
    }
    case 'close': {
      const panes = given['panes']
      return { type: 'close', panes: Array.isArray(panes) && panes.every((pane): pane is string => typeof pane === 'string') ? panes : refuse('the ids of the panes to close', panes) }
    }
    default:
      return refuse('an operation of type addSpace, addTab, split, move, resize, update, or close', given['type'])
  }
}

const changeOf = (value: unknown): WorkspaceChange => {
  const given = objectOf(value, '{ id, app, operations }')
  const operations = given['operations']
  return { id: idIn(given, 'id'), app: idIn(given, 'app'), operations: Array.isArray(operations) ? operations.map(operationOf) : refuse('a list of operations', operations) }
}

const sentOf = (value: Given): Sent => {
  const from = objectOf(value['from'], 'the computer it comes from')
  const writer = objectOf(value['writer'], 'the writer it is for')
  return { from: { id: idIn(from, 'id'), name: textIn(from, 'name') }, writer: { computer: idIn(writer, 'computer'), term: numberIn(writer, 'term') } }
}

export const serveWorkspace = (workspace: OpenedWorkspace): Implementation => ({
  get: () => workspace.get(),
  change: (change: unknown, sent: unknown) => (isObject(sent) ? workspace.take(changeOf(change), sentOf(sent)) : workspace.change(changeOf(change))),
})
