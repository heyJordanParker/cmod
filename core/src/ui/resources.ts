export const appMimeType = 'text/html;profile=mcp-app'

export type ResourceContents = {
  readonly uri: string
  readonly mimeType: typeof appMimeType
  readonly text: string
  readonly _meta?: { readonly ui?: { readonly csp?: object; readonly permissions?: object; readonly prefersBorder?: boolean } }
}

export type ResourceRead = { readonly contents: readonly ResourceContents[] }

export type ResourceInit = {
  readonly uri: string
  read(uri: string): ResourceRead | Promise<ResourceRead>
}

export type Resource = {
  changed(): void
  dispose(): void
}

export type AppRef = { readonly uri: string; readonly fallback: string }

export function resourceHost(uri: string): string | undefined {
  return /^ui:\/\/([^/]+)\//.exec(uri)?.[1]
}
