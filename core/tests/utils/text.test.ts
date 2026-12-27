import { expect, test } from 'bun:test'
import { replyPreview } from '../../src/utils/text.js'

const inlineMarks: readonly { readonly source: string; readonly plain: string }[] = [
  { source: '<mark>Verified</mark>', plain: 'Verified' },
  { source: '<mark class="danger">Blocked</mark>', plain: 'Blocked' },
  { source: '<kbd>ctrl+o</kbd>', plain: 'ctrl+o' },
  { source: '<del>11:00</del> <ins>12:00</ins>', plain: '11:00 12:00' },
  { source: '<small>older builds</small>', plain: 'older builds' },
  { source: '<u>twice</u>', plain: 'twice' },
  { source: '<icon name="check"/> fixed', plain: 'fixed' },
  { source: '`bun test` <ins>runs</ins>', plain: 'bun test runs' },
  { source: '**bold** and *italic* <ins>now</ins>', plain: 'bold and italic now' },
  { source: '[the docs](https://cmod.dev/docs) <ins>moved</ins>', plain: 'the docs moved' },
  { source: '<progress value="1" max="2"></progress> half', plain: 'half' },
]

const holders: readonly { readonly name: string; readonly of: (inline: string) => string; readonly preview: (plain: string) => string }[] = [
  { name: 'a paragraph', of: (inline) => `Now ${inline}.`, preview: (plain) => `Now ${plain}.` },
  { name: 'a heading', of: (inline) => `## Now ${inline}`, preview: (plain) => `Now ${plain}` },
  { name: "a callout's title", of: (inline) => `> [!IMPORTANT] Now ${inline}.\n> Body.`, preview: (plain) => `Now ${plain}.` },
  { name: "a callout's body", of: (inline) => `> [!NOTE]\n> Now ${inline}.`, preview: (plain) => `Now ${plain}.` },
  { name: 'a quote', of: (inline) => `> Now ${inline}.`, preview: (plain) => `Now ${plain}.` },
  { name: 'a list item', of: (inline) => `- Now ${inline}.`, preview: (plain) => `Now ${plain}.` },
  { name: 'a task item', of: (inline) => `- [ ] Now ${inline}.`, preview: (plain) => `Now ${plain}.` },
  { name: 'an ordered item', of: (inline) => `1. Now ${inline}.`, preview: (plain) => `Now ${plain}.` },
  { name: "a details' summary", of: (inline) => `<details><summary>Now ${inline}</summary>\n\nBody.\n\n</details>`, preview: (plain) => `Now ${plain}` },
  { name: 'a header', of: (inline) => `<header style="background: maroon">Now ${inline}</header>`, preview: (plain) => `Now ${plain}` },
  { name: 'a table', of: (inline) => `| Step | State |\n| --- | --- |\n| Now | ${inline} |`, preview: () => 'Step State' },
  { name: 'a code block', of: (inline) => `\`\`\`ts title="src/a.ts"\nconst a = 1 // ${inline}\n\`\`\``, preview: (plain) => `const a = 1 // ${plain}` },
]

test("a reply's preview is the text of its first line with every inline mark and block's markup taken away", () => {
  const previews = holders.flatMap((holder) => inlineMarks.map((mark) => [holder.name, mark.source, replyPreview(holder.of(mark.source))]))

  expect(previews).toEqual(holders.flatMap((holder) => inlineMarks.map((mark) => [holder.name, mark.source, holder.preview(mark.plain)])))
})
