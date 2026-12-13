import type { FileChange } from '../mod.js'
import { picomatch } from '../vendor.js'
import type { Subscription } from '../utils/subscription.js'
import type { Failure } from './toaster.js'
import { isUnder, type FilesChange } from './watched-files.js'

export type Watches = { add(paths: readonly string[], listener: (change: FileChange) => unknown): Subscription }

export type FilesWatcher = { onChange(matcher: { readonly root: string }, listener: (change: FilesChange) => unknown): Subscription }

export function createWatches(files: () => FilesWatcher, report: (failure: Failure) => void): Watches {
  return {
    add(paths, listener) {
      const watched = paths.map((path) => {
        const scanned = picomatch.scan(path)
        if (!scanned.isGlob) return { root: path, isMatch: (changed: string) => isUnder(changed, path) }
        const isMatch = picomatch(path, { dot: true })
        return { root: scanned.base === '' ? '/' : scanned.base, isMatch: (changed: string) => isMatch(changed) }
      })
      const roots = [...new Set(watched.map(({ root }) => root))]
      const heard = (change: FilesChange) => {
        if ('error' in change) {
          subscription.remove()
          report({ id: 'fs:onChange', message: 'Could not read the files fs.onChange watches', error: new Error(change.error) })
          return
        }
        if (roots.find((root) => watched.some((each) => each.root === root && each.isMatch(change.path))) !== change.root) return
        void Promise.resolve()
          .then(() => listener({ path: change.path, type: change.type }))
          .catch((error: unknown) => report({ id: 'fs:onChange', message: 'The fs.onChange listener failed', error }))
      }
      const listened = roots.map((root) => files().onChange({ root }, heard))
      const subscription = { remove: () => listened.forEach((each) => each.remove()) }
      return subscription
    },
  }
}
