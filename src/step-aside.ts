import type { Mod } from '../node_modules/@cmodjs/core/mod.js'
import { engineOf, keepEngine } from '../node_modules/@cmodjs/core/runtime/engine.js'

export const replyStylesOwner = 'cmod-claude-code'

type Added = { readonly add: () => { remove(): void }; handle: { remove(): void } | undefined }

export function stepsAside<State extends object>(mod: Mod<State>): { readonly mod: Mod<State>; follow(isOwnerLoaded: boolean): void } {
  const added: Added[] = []
  let isAside = false
  const keep = <Handle extends { remove(): void }>(add: () => Handle): Handle => {
    const first = add()
    const entry: Added = { add, handle: first }
    added.push(entry)
    if (isAside) {
      first.remove()
      entry.handle = undefined
    }
    return Object.assign(Object.create(first) as Handle, {
      remove: () => {
        entry.handle?.remove()
        entry.handle = undefined
        added.splice(added.indexOf(entry), 1)
      },
    })
  }
  const styles: Mod<State>['styles'] = { add: (style) => keep(() => mod.styles.add(style)) }
  const widgets: Mod<State>['widgets'] = { add: (widget) => keep(() => mod.widgets.add(widget)) }
  const yielding = new Proxy(mod, { get: (target, key) => (key === 'styles' ? styles : key === 'widgets' ? widgets : Reflect.get(target, key, target)) })
  keepEngine(yielding, engineOf(mod))
  return {
    mod: yielding,
    follow(isOwnerLoaded) {
      if (isOwnerLoaded === isAside) return
      isAside = isOwnerLoaded
      for (const entry of added) {
        if (isAside) {
          entry.handle?.remove()
          entry.handle = undefined
        } else entry.handle = entry.add()
      }
    },
  }
}
