export const cmodTypes = `export type Cmod = {
  call(input: { to: string; method: string; input: unknown }): Promise<unknown>
}

declare module 'claude-code' {
  interface EngineInterface {
    cmod: Cmod
  }
  interface CmodDependencies {}
  interface PluginState {
    cmod: { abovePromptDrawn: number; promptHintDrawn: number; spinnerDrawn: number; turnsDrawn: number; paneDrawn: number }
  }
}
`
