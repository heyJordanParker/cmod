export type Spec = { readonly argv: readonly string[]; readonly cwd: string; readonly env: Readonly<Record<string, string>> }

export type Wake = { readonly spec: Spec } | { readonly isKey: true }

export type Supervision = {
  readonly run: (spec: Spec) => Promise<number>
  readonly nextWake: () => Promise<Wake>
  readonly reopen: () => Promise<void>
  readonly report: (error: unknown) => void
}

export async function supervise(first: Spec, _supervision: Supervision): Promise<void> {
  void first
}
