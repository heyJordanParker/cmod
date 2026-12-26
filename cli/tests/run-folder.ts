// A test run keeps every file it makes in one folder, its TMPDIR, and a shell deletes that folder when the run ends in any way. `bun tests/run-folder.ts <command>` runs a command as one run.
import { dlopen } from 'bun:ffi'
import { mkdtempSync, realpathSync } from 'node:fs'

const libc = dlopen(process.platform === 'darwin' ? 'libSystem.B.dylib' : 'libc.so.6', {
  setenv: { args: ['cstring', 'cstring', 'i32'], returns: 'i32' },
  unsetenv: { args: ['cstring'], returns: 'i32' },
})
const text = (value: string) => Buffer.from(`${value}\0`)

// Bun keeps the environment it started with for homedir(), for a worker, and for Bun.spawn without env, so an assignment to process.env alone does not reach them.
export function setEnvironment(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name]
    libc.symbols.unsetenv(text(name))
    return
  }
  process.env[name] = value
  libc.symbols.setenv(text(name), text(value), 1)
}

// The shell reads the folder from its standard input, so its own command names no folder and it never stops itself. That input stays open as long as the run, so its end is the run's end.
const cleansUpEndedRun = `read -r run
cat > /dev/null
while running=$(ps axeww -o pid=,command=); pids=$(printf '%s\\n' "$running" | grep -F -e "$run" | awk '{ print $1 }'); [ -n "$pids" ]; do
  kill -9 $pids 2>/dev/null
done
rm -rf "$run"`

// In /tmp, because a socket's path may hold 103 characters on a Mac, and the Mac's own temporary folder leaves a test home too few for serve.sock.
export const isInRunFolder = (): boolean => /^(\/private)?\/tmp\/cmod-tests-[^/]+$/.test(process.env['TMPDIR'] ?? '')

export function startRunFolder(): void {
  const folder = realpathSync(mkdtempSync('/tmp/cmod-tests-'))
  // It gets an environment with no folder in it, so the run around this one, whose test starts this run, never stops it.
  const shell = Bun.spawn(['/bin/sh', '-c', cleansUpEndedRun], { env: { PATH: '/usr/bin:/bin' }, stdin: 'pipe', stdout: 'inherit', stderr: 'ignore', detached: true })
  void shell.stdin.write(`${folder}\n`)
  void shell.stdin.flush()
  shell.unref()
  setEnvironment('TMPDIR', folder)
}

if (import.meta.main) {
  startRunFolder()
  process.exit(await Bun.spawn(process.argv.slice(2), { env: process.env, stdio: ['inherit', 'inherit', 'inherit'] }).exited)
}
