const tagBody = String.raw`(?:=[\t\n\f\r ]*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\s>]*)|[^>])*`
const styleSources = new RegExp(
  String.raw`<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<script(?=[\s/>])(${tagBody})(?:>|$)([\s\S]*?)(?:<\/script\s*>|$)|<style(?=[\s/>])${tagBody}(?:>|$)([\s\S]*?)(?:<\/style\s*>|$)|<[a-z](${tagBody})`,
  'gi',
)
const styleAttributes = /\sstyle\s*=\s*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\s>]+))|=\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\s>]*)/gi
const scriptStyles = /<!--[\s\S]*?(?:-->|$)|<style(?=[\s/>])[^>]*(?:>|$)([\s\S]*?)(?:<\/style\s*>|$)|\sstyle\s*=\s*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\s>]+))/gi
const heightLength = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?[sld]?v(?:h|b|max)(?![\w-])`
const heightInScript = new RegExp(String.raw`(?<![\w.+/\\-])${heightLength}`, 'i')
const heightInCss = new RegExp(
  String.raw`\\[\s\S][\w-]*|url\((?!\s*["'])[^)]*\)?|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n\f])*"?|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n\f])*'?|((?<![\w.+\\-])${heightLength})`,
  'gi',
)

const characterReferences: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

function decodedAttribute(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([a-f\d]+)|([a-z]+));?/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name !== undefined) return characterReferences[name.toLowerCase()] ?? whole
    const codePoint = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16)
    return codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff) ? '\ufffd' : String.fromCodePoint(codePoint)
  })
}

const firstHeightIn = (css: string): string | undefined => {
  for (const [, found] of css.matchAll(heightInCss)) if (found !== undefined) return found
  return undefined
}

const heightInStyleAttributes = (tag: string): string | undefined => {
  for (const [, ...values] of tag.matchAll(styleAttributes)) {
    for (const css of values as (string | undefined)[]) {
      const found = css === undefined ? undefined : firstHeightIn(decodedAttribute(css))
      if (found !== undefined) return found
    }
  }
  return undefined
}

const heightInScriptStyles = (script: string): string | undefined => {
  for (const [, ...captures] of script.matchAll(scriptStyles)) {
    for (const css of captures as (string | undefined)[]) {
      const found = css === undefined ? undefined : heightInScript.exec(css)?.[0]
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** The first length in a page's styles that follows its window's height, such as `100vh`, or `undefined`. A client makes its frame as tall as the page says, so such a page grows without end. Comments, text, and inlined pictures pass. */
export function artifactViewportHeight(html: string): string | undefined {
  for (const [, scriptTag, script, sheet, tag] of html.matchAll(styleSources)) {
    const found = script !== undefined ? (heightInStyleAttributes(scriptTag ?? '') ?? heightInScriptStyles(script)) : tag !== undefined ? heightInStyleAttributes(tag) : firstHeightIn(sheet ?? '')
    if (found !== undefined) return found
  }
  return undefined
}
