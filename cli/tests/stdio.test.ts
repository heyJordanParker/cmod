import { afterEach, expect, test } from 'bun:test'
import { createPeer, type Peer } from '@cmodjs/core/src/runtime/rpc.js'

const program = (body: string) => `
import { connect } from ${JSON.stringify(import.meta.resolve('../../core/src/rpc.ts'))}
import { provide } from ${JSON.stringify(import.meta.resolve('../../core/src/mod.ts'))}
await connect({ stdio: true })
${body}
`

const started: Bun.Subprocess[] = []

afterEach(() => {
  for (const child of started.splice(0)) child.kill()
})

function start(body: string): { readonly peer: Peer; readonly provided: Promise<unknown>; readonly child: Bun.Subprocess<'pipe', 'pipe', 'pipe'> } {
  const child = Bun.spawn([process.execPath, '-e', program(body)], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, CMOD_MOD: 'demo', XDG_DATA_HOME: '/nonexistent' } })
  started.push(child)
  let told: (params: unknown) => void = () => undefined
  const provided = new Promise<unknown>((resolve) => {
    told = resolve
  })
  const peer = createPeer({
    send: (message) => {
      void child.stdin.write(`${JSON.stringify(message)}\n`)
      void child.stdin.flush()
    },
    handle: (method, params) => {
      if (method === '$/provide') told(params)
      return null
    },
  })
  void (async () => {
    let pending = ''
    const decoder = new TextDecoder()
    for await (const chunk of child.stdout) {
      const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) peer.receive(JSON.parse(line))
    }
  })()
  return { peer, provided, child }
}

test('a program connected over its standard input and output answers its parent with no cmod serve', async () => {
  const { peer, provided } = start("provide('demo/Platform', { machines: async (region) => [region + '-1'] })")

  expect(await provided).toMatchObject({ interface: 'demo/Platform', mod: 'demo' })
  expect(await peer.request<string[]>('demo/Platform.machines', ['eu'])).toEqual(['eu-1'])
})

test('a refusal of a method reaches the parent with its reason', async () => {
  const { peer, provided } = start("provide('demo/Platform', { machines: async () => { throw new Error('no region us') } })")
  await provided

  await expect(peer.request('demo/Platform.machines', ['us'])).rejects.toThrow('no region us')
})

test('a program connected over its standard input and output ends when its parent closes the input', async () => {
  const { provided, child } = start("provide('demo/Platform', { machines: async () => [] })")
  await provided

  await child.stdin.end()

  expect(await child.exited).toBe(0)
})
