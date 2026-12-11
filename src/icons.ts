import { drawnIn } from '../node_modules/@cmodjs/core/ui/elements.js'

export type Icon = { readonly nerd: string; readonly plain: string }

export const icons: Readonly<Record<string, Icon>> = {
  check: { nerd: '', plain: '✓' },
  x: { nerd: '', plain: '✗' },
  clock: { nerd: '', plain: '◷' },
  eye: { nerd: '', plain: '◉' },
  star: { nerd: '', plain: '★' },
  wrench: { nerd: '', plain: '⚒' },
  rocket: { nerd: '', plain: '➚' },
  ban: { nerd: '', plain: '⊘' },
  shield: { nerd: '', plain: '⛨' },
  user: { nerd: '', plain: '☻' },
  branch: { nerd: '', plain: '⑂' },
  question: { nerd: '', plain: '?' },
  warning: { nerd: '', plain: '⚠' },
  spinner: { nerd: '', plain: '◌' },
  lightbulb: { nerd: '', plain: '✦' },
  plus: { nerd: '', plain: '+' },
  pencil: { nerd: '', plain: '✎' },
  trash: { nerd: '', plain: '⌫' },
  lock: { nerd: '', plain: '⚿' },
  search: { nerd: '', plain: '⌕' },
  terminal: { nerd: '', plain: '›' },
  folder: { nerd: '', plain: '▤' },
  file: { nerd: '', plain: '▯' },
  bolt: { nerd: '', plain: '↯' },
  'arrow-right': { nerd: '', plain: '→' },
  undo: { nerd: '', plain: '↺' },
  list: { nerd: '', plain: '☰' },
  info: { nerd: '', plain: 'ℹ' },
  gear: { nerd: '', plain: '⚙' },
  tag: { nerd: '', plain: '⌑' },
  link: { nerd: '', plain: '↗' },
  bug: { nerd: '', plain: '✱' },
  flag: { nerd: '', plain: '⚑' },
  heart: { nerd: '', plain: '♥' },
  play: { nerd: '', plain: '▶' },
  stop: { nerd: '', plain: '■' },
  history: { nerd: '', plain: '↻' },
  dollar: { nerd: '', plain: '$' },
  'thumbs-up': { nerd: '', plain: '✔' },
  'chain-broken': { nerd: '', plain: '⌿' },
  'arrow-down': { nerd: '', plain: '↓' },
  adjust: { nerd: '', plain: '◑' },
  forward: { nerd: '', plain: '»' },
  'pencil-square-o': { nerd: '', plain: '✐' },
  tasks: { nerd: '', plain: '☷' },
}

export function iconNamed(name: string | undefined): string | undefined {
  const icon = name === undefined || !Object.hasOwn(icons, name) ? undefined : icons[name]
  return icon === undefined ? undefined : drawnIn().hasNerdFont ? icon.nerd : icon.plain
}
