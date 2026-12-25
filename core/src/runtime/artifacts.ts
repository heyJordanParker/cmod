import { base64Of } from './board.js'
import type { ActingAccount, ArtifactAnswer, BoardArtifact, BoardEvent, Imports, InterfaceProvider } from '../mod.js'
import { sessionAccount } from './account.js'

type Served = InterfaceProvider<'cmod/Board'>

export function createModArtifacts({ served, session, acting }: { readonly served: () => Served; readonly session: () => Promise<string>; readonly acting: () => ActingAccount | undefined }): Imports['artifacts'] {
  const own = async () => sessionAccount(await session())
  const writer = async () => acting() ?? (await own())
  return {
    publish: async ({ data, name }, options) => served().artifactPublish(await writer(), { data: base64Of(data), name, ...options }),
    get: (id) => ({
      read: async (options) => (await served().artifactRead(await own(), id, options)).text,
      versions: async () => served().artifactVersions(await own(), id),
      answer: async (answer) => served().artifactAnswer(await writer(), id, answer),
      answers: async () => served().artifactAnswers(await own(), id),
      delete: async () => void (await served().artifactDelete(await writer(), id)),
    }),
    list: async () => served().artifacts(await own()),
    onPublish: (listener) => served().onEvent({ type: 'artifact.published' }, (event: BoardEvent) => listener({ id: event.payload['id'], title: event.payload['title'], type: event.payload['type'], version: event.payload['version'] } as BoardArtifact)),
    onAnswer: (listener) => served().onEvent({ type: 'artifact.answered' }, (event: BoardEvent) => listener(event.payload['answer'] as unknown as Omit<ArtifactAnswer, 'items'>)),
  }
}
