// What macOS knows of a program and each program it started: the processor time they used, and whether the threads that answer a call run or stand in the queue for a processor. A time in which none of them does is a wait on something other than a processor.
import { dlopen, FFIType, ptr } from 'bun:ffi'

if (process.platform !== 'darwin') throw new Error('The trial reads processor time and thread states from macOS, so it runs only on a Mac.')

const libc = dlopen('/usr/lib/libSystem.B.dylib', {
  proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 },
  proc_pidinfo: { args: [FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
  proc_listchildpids: { args: [FFIType.i32, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
  mach_timebase_info: { args: [FFIType.ptr], returns: FFIType.i32 },
})
const timebase = new Uint32Array(2)
libc.symbols.mach_timebase_info(ptr(timebase))
const msOfTicks = (ticks: bigint) => (Number(ticks) * (timebase[0] as number)) / (timebase[1] as number) / 1e6

// The places of `rusage_info_v4` in <sys/resource.h>, counted in 8 bytes. A child's times are those of the programs it started that have ended.
const usageFlavor = 4
const [userTime, systemTime, childUserTime, childSystemTime] = [2, 3, 12, 13]

// From <sys/proc_info.h> and <mach/thread_info.h>. `proc_threadinfo` holds the state at byte 24 and the name from byte 48.
const [threadInfoFlavor, threadListFlavor] = [5, 6]
const [stateAt, nameAt, nameEnd, running] = [6, 48, 112, 1]

// The index worker that reads what a list and a read of a session ask for, by the name `startIndexWorker` gives it.
const answeringWorker = 'index reads'
const sampleMs = 3

function treeOf(root: number): readonly number[] {
  const tree = [root]
  const children = new Int32Array(1024)
  for (const parent of tree) {
    children.fill(0)
    libc.symbols.proc_listchildpids(parent, ptr(children), children.byteLength)
    tree.push(...children.filter((pid) => pid > 0))
  }
  return tree
}

export function cpuOf(root: number): number {
  let cpuMs = 0
  for (const pid of treeOf(root)) {
    const counted = new BigUint64Array(64)
    if (libc.symbols.proc_pid_rusage(pid, usageFlavor, ptr(counted)) !== 0) continue
    const at = (place: number) => counted[place] as bigint
    cpuMs += msOfTicks(at(userTime) + at(systemTime) + at(childUserTime) + at(childSystemTime))
  }
  return cpuMs
}

// The first thread of a program is its main thread.
function threadsOf(pid: number): readonly { readonly isRunning: boolean; readonly name: string }[] {
  const handles = new BigUint64Array(512)
  const bytes = libc.symbols.proc_pidinfo(pid, threadListFlavor, 0n, ptr(handles), handles.byteLength)
  return [...handles.subarray(0, Math.max(0, bytes) / handles.BYTES_PER_ELEMENT)].map((handle) => {
    const info = new Int32Array(nameEnd / Int32Array.BYTES_PER_ELEMENT)
    libc.symbols.proc_pidinfo(pid, threadInfoFlavor, handle, ptr(info), info.byteLength)
    const name = Buffer.from(info.buffer, nameAt, nameEnd - nameAt).toString()
    return { isRunning: info[stateAt] === running, name: name.slice(0, Math.max(0, name.indexOf('\0'))) }
  })
}

const isAnswering = (root: number): boolean =>
  treeOf(root).some((pid) => threadsOf(pid).some(({ isRunning, name }, place) => isRunning && (place === 0 || (pid === root && name === answeringWorker))))

export type Spent = { readonly clockMs: number; readonly cpuMs: number; readonly waitMs: number }

// Each sample counts for the time since the one before it, so a sampler that a busy Mac holds up loses no time.
export async function spentOn<Result>(serve: number, work: () => Promise<Result>, since = { cpuMs: cpuOf(serve), at: performance.now() }): Promise<Spent & { readonly result: Result }> {
  let isDone = false
  const done = work().finally(() => (isDone = true))
  let sampledAt = since.at
  let isWaiting = false
  let waitMs = 0
  while (!isDone) {
    await Bun.sleep(sampleMs)
    if (isDone) break
    const now = performance.now()
    isWaiting = !isAnswering(serve)
    if (isWaiting) waitMs += now - sampledAt
    sampledAt = now
  }
  const result = await done
  const clockMs = performance.now() - since.at
  if (isWaiting) waitMs += performance.now() - sampledAt
  return { result, clockMs, cpuMs: Math.max(0, cpuOf(serve) - since.cpuMs), waitMs }
}

/** The step that took longest in the lines `cmod serve` wrote for a slow list or read, or nothing when it wrote none. */
export function longestStep(log: string): string | undefined {
  const steps = log.split('\n').flatMap((line) => / (?:list of sessions|read of session \S+) took \d+ ms: (.*)$/.exec(line)?.[1]?.split(', ') ?? [])
  const timed = steps.flatMap((step) => {
    const found = /^(.*) (\d+) ms(?: in \d+)?$/.exec(step)
    return found === null ? [] : [{ named: `${found[1]} ${found[2]} ms`, ms: Number(found[2]) }]
  })
  return timed.toSorted((one, other) => other.ms - one.ms)[0]?.named
}
