import type { BoardArtifact, BoardEvent, Imports, InterfaceProvider } from '../mod.js'

type Served = InterfaceProvider<'cmod/Board'>

const base64Of = (bytes: Uint8Array): string => {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

export function createModArtifacts({ served, session, isPersonActing }: { readonly served: () => Served; readonly session: () => Promise<string>; readonly isPersonActing: () => boolean }): Imports['artifacts'] {
  const writer = async () => (isPersonActing() ? null : await session())
  return {
    publish: async ({ data, name }, options) => served().artifactPublish(await writer(), { data: base64Of(data), name, ...options }),
    get: (id) => ({
      read: async (options) => (await served().artifactRead(await session(), id, options)).text,
      versions: async () => served().artifactVersions(await session(), id),
      delete: async () => void (await served().artifactDelete(await writer(), id)),
    }),
    list: async () => served().artifacts(await session()),
    onPublish: (listener) => served().onEvent({ type: 'artifact.published' }, (event: BoardEvent) => listener({ id: event.payload['id'], title: event.payload['title'], type: event.payload['type'], version: event.payload['version'] } as BoardArtifact)),
  }
}
