declare const Bun: {
  file(path: string): { readonly lastModified: number }
  Glob: new (pattern: string) => { scanSync(options: { readonly cwd: string; readonly onlyFiles: boolean }): Iterable<string> }
}

declare const process: { readonly platform: string; readonly arch: string }

const cli = (import.meta as unknown as { readonly dir: string }).dir.replace(/\/tests$/, '')

const name = `cmod-${process.platform}-${process.arch}`

const sources = [`${cli}/src`, `${cli}/../core/src`]

const howToBuild = 'Run the tests through bun run test [<test file>…], in cli/ or at the root, which builds it first.'

const filesIn = (folder: string, pattern = '**/*') => [...new Bun.Glob(pattern).scanSync({ cwd: folder, onlyFiles: true })].map((file) => `${folder}/${file}`)

function current(file: string, folders: readonly string[]): string {
  if (filesIn(`${cli}/dist`, file).length === 0) throw new Error(`${cli}/dist/${file} is missing. ${howToBuild}`)
  const built = Bun.file(`${cli}/dist/${file}`).lastModified
  const newer = folders.flatMap((folder) => filesIn(folder, '**/*.{ts,tsx,js,json}')).find((each) => Bun.file(each).lastModified > built)
  if (newer !== undefined) throw new Error(`${cli}/dist/${file} is older than ${newer}. ${howToBuild}`)
  return `${cli}/dist/${file}`
}

export const cmodBinary = current(name, sources)

/** The test program that stands in for cmod-claude-code, built into one file, which Bun starts faster than the many it reads. */
export const fakeAdapter = current('fake-claude-code.js', [...sources, `${cli}/tests/claude-code`])
