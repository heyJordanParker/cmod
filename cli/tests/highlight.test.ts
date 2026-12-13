import { expect, test } from 'bun:test'
import { highlighted } from '../src/highlight.js'

test('the browser app colors code by its language or its file extension, as Claude Code does, and leaves a language it does not know plain', () => {
  expect([highlighted('const a = 1', 'ts'), highlighted('def run(): pass', 'py'), highlighted('anything', 'not-a-language')]).toEqual([
    '<span class="hljs-keyword">const</span> a = <span class="hljs-number">1</span>',
    '<span class="hljs-keyword">def</span> <span class="hljs-title function_">run</span>(): <span class="hljs-keyword">pass</span>',
    undefined,
  ])
})
