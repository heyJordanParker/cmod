import { workerData } from 'node:worker_threads'
import { textOfEntry, type BoardEntry } from './board/record.js'
import { openStore } from './database.js'
import type { TextIndexStart } from './text-index.js'

const { path, database } = workerData as TextIndexStart
const store = openStore(path)
const index = store.open(database).index((body) => textOfEntry(body as unknown as BoardEntry))
while (!index.step());
store.close()
