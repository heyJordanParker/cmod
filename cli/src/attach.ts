import type { Session, Sessions } from '@cmodjs/core/src/mod.js'
import type { SessionId } from '@cmodjs/core/src/ids.js'
import { Reply } from '@cmodjs/core/src/session/context/turn/message/reply.js'
import { readDevice } from '@cmodjs/core/src/runtime/device.js'
import { hearServe } from '@cmodjs/core/src/runtime/bun.js'
import { listeningOf, storeInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { storeFolder } from '@cmodjs/core/src/records.js'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { attachTerminal, herdrMachines, labelTerminal, machineOfDevice, terminalIsLive } from './herdr.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { isConnectionGone } from '@cmodjs/core/src/runtime/rpc.js'
import { capture } from './process.js'
import { programsFolder } from './program.js'
import { replacingCmod, writeProgramLog } from './store.js'

const clearScreen = '\x1b[2J\x1b[H'

export const attachedLabel = 'cmod.session'

const replacedVariable = 'CMOD_ATTACH_REPLACED'

// A tab keeps one process for its whole life, so that process becomes the cmod to run, as systemctl daemon-reexec does.
// It does so whatever attach waits on, because a call to cmod serve can be open for 30 s while an update restarts it.
function followInstalled(id: SessionId) {
  let ending = new AbortController()
  let shown: Promise<unknown> = Promise.resolve()
  let replacing: Promise<void> | undefined
  const logged = (action: string, message: string, error: unknown) => writeProgramLog('cmod', 'attach', { mod: 'cmod', id: `program:attach:${action}`, level: 'error', message, details: messageOf(error), at: new Date().toISOString() })
  const report = (error: unknown) => void logged('hear', `A tab on session ${id} did not hear whether a newer cmod is installed`, error)
  const replace = async () => {
    ending.abort()
    await shown
    if (process.stdin.isTTY) process.stdin.setRawMode(false)
    const launcher = join(programsFolder(), 'cmod')
    try {
      process.execve?.(launcher, [launcher, 'sessions', 'attach', id], { ...process.env, [replacedVariable]: '1' })
      throw new Error('this cmod has no process.execve')
    } catch (error) {
      ending = new AbortController()
      await logged('replace', `A tab on session ${id} stays on its older cmod, because ${launcher} did not start`, error)
    }
  }
  const check = () =>
    void replacingCmod()
      .then((found) => {
        if (found !== undefined) replacing ??= replace()
      })
      .catch(report)
  const serve = hearServe([listeningOf(storeInterface, 'on', 'Change', [], { part: ['plugins'] })], check, report)
  return {
    // Shows the terminal until the person detaches or it ends. An hc attach that a replacement ended is neither, and after a failed one the same terminal shows again.
    async show(target: string): Promise<number> {
      for (;;) {
        const { signal } = ending
        const exited = attachTerminal(target, signal)
        shown = exited
        const exitCode = await exited
        if (!signal.aborted) return exitCode
        await replacing
      }
    },
    close: () => serve.close(),
  }
}

type Installed = ReturnType<typeof followInstalled>

async function terminalTarget(session: Session, endedProcess: string | undefined): Promise<string | undefined> {
  const running = session.process
  if (running === undefined || running.id === endedProcess || running.runner.kind !== 'terminal') return undefined
  const { terminal } = running.runner
  const here = await readDevice({ process: { run: (command) => capture([...command]) }, fs: { read: (path) => readFile(path, 'utf8') } }, storeFolder(process.env))
  if (session.device === undefined || session.device.id === here.id) return terminal
  const machine = machineOfDevice(await herdrMachines(), session.device.name)
  if (machine === undefined) throw new Error(`session ${session.id} runs on ${session.device.name}, and herdr-core names no machine ${session.device.name}. hc machine add names one.`)
  return `${machine}/${terminal}`
}

export async function lastReplyOf(session: Session): Promise<string | undefined> {
  const [turn] = await session.turns({ last: 1 })
  const messages = turn === undefined ? [] : await turn.messages()
  return messages.flatMap((message) => (message.type === Reply ? [message.text] : [])).at(-1)
}

export async function screenOf(session: Session): Promise<string> {
  const state = session.process === undefined ? 'Released' : session.process.status
  const reply = await lastReplyOf(session)
  return `${session.title === '' ? session.id : session.title}\n${state}\n${reply === undefined ? '' : `\n${reply}\n`}\nenter: open · q: detach\n`
}

function keyReader() {
  const queued: string[] = []
  const waiting: ((key: string) => void)[] = []
  const heard = (chunk: Buffer | string) => {
    for (const key of String(chunk)) {
      const wait = waiting.shift()
      if (wait === undefined) queued.push(key)
      else wait(key)
    }
  }
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.on('data', heard)
  process.stdin.resume()
  return {
    next: () => {
      const key = queued.shift()
      return key === undefined ? new Promise<string>((resolve) => waiting.push(resolve)) : Promise.resolve(key)
    },
    stop() {
      process.stdin.off('data', heard)
      process.stdin.pause()
      if (process.stdin.isTTY) process.stdin.setRawMode(false)
    },
  }
}

async function follow(sessions: Sessions, first: Session, endedProcess: string | undefined): Promise<'again' | 'quit'> {
  const draw = async (session: Session) => process.stdout.write(`${process.stdout.isTTY ? clearScreen : ''}${await screenOf(session)}`)
  await draw(first)
  const keys = keyReader()
  const events = first.subscribe()[Symbol.asyncIterator]()
  let nextEvent = events.next()
  let nextKey = keys.next()
  try {
    for (;;) {
      const heard = await Promise.race([nextEvent.then((event) => ({ event })), nextKey.then((key) => ({ key }))])
      if ('key' in heard) {
        if (heard.key === 'q' || heard.key === '\x03') return 'quit'
        if (heard.key === '\r' || heard.key === '\n') {
          await first.open()
          return 'again'
        }
        nextKey = keys.next()
        continue
      }
      nextEvent = events.next()
      if (heard.event.done === true) return 'quit'
      const session = await sessions.get(first.id)
      if ((await terminalTarget(session, endedProcess)) !== undefined) return 'again'
      await draw(session)
    }
  } finally {
    keys.stop()
    void nextEvent.catch(() => undefined)
    void events.return?.()
  }
}

export async function attach(sessions: Sessions, id: SessionId): Promise<number> {
  const isReplaced = process.env[replacedVariable] === '1'
  delete process.env[replacedVariable]
  const own = process.env['HC_TERMINAL_ID']
  if (own !== undefined) await labelTerminal(own, { [attachedLabel]: id })
  const installed = followInstalled(id)
  try {
    return await attached(sessions, id, installed, isReplaced)
  } finally {
    await installed.close()
    if (own !== undefined) await labelTerminal(own, { [attachedLabel]: '' })
  }
}

const processWaitMs = 10_000

export async function sessionWithProcess(sessions: Sessions, id: SessionId): Promise<Session> {
  const until = Date.now() + processWaitMs
  for (;;) {
    const session = await sessions.get(id)
    if (session.process !== undefined || Date.now() > until) return session
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

export const serveRetryMs = 500

export const sayWaiting = (): void => void process.stdout.write('\r\nWaiting for cmod\r\n')

async function readSession(sessions: Sessions, id: SessionId): Promise<Session> {
  let isWaiting = false
  for (;;) {
    try {
      return await sessions.get(id)
    } catch (error) {
      if (!isConnectionGone(error)) throw error
      if (!isWaiting) sayWaiting()
      isWaiting = true
      await new Promise((resolve) => setTimeout(resolve, serveRetryMs))
    }
  }
}

async function attached(sessions: Sessions, id: SessionId, installed: Installed, isReplaced: boolean): Promise<number> {
  let endedProcess: string | undefined
  const first = await readSession(sessions, id)
  let opened = false
  // A tab that replaced itself only goes on showing its session, so a sleeping one stays asleep.
  if (first.process === undefined && !isReplaced) {
    await first.open()
    opened = true
  }
  for (;;) {
    const session = opened ? await sessionWithProcess(sessions, id) : await readSession(sessions, id)
    opened = false
    const ran = session.process?.id
    const target = await terminalTarget(session, endedProcess)
    if (target === undefined) {
      const followed = await follow(sessions, session, endedProcess).catch(async (error: unknown) => {
        if (!isConnectionGone(error)) {
          await sessions.get(id).catch((unread: unknown) => {
            throw new Error(messageOf(error), { cause: unread })
          })
        }
        return 'restarted' as const
      })
      if (followed === 'quit') return 0
      if (followed === 'again') endedProcess = undefined
      continue
    }
    const exitCode = await installed.show(target)
    const after = await readSession(sessions, id)
    const isLive = await terminalIsLive(target)
    if (after.process !== undefined && isLive) {
      if (exitCode !== 0) throw new Error(`hc attach ${target} exited ${exitCode}.`)
      return 0
    }
    endedProcess = ran
  }
}
