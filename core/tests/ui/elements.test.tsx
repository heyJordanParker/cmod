import { expect, test } from 'bun:test'
import type { Args, Elements, ElementTable, Frozen, RenderElement, RenderSurface } from 'claude-code'
import { defineMod } from '../../src/mod.js'
import { createLifecycle } from '../../src/runtime/lifecycle.js'
import { testMod } from '../../src/testing.js'
import { fakeClaude } from '../../src/claude-code/testing/fake-claude.js'
import { Box, Button, claudeCodeKinds, drawWith, elementData, elementOf, forClaudeCode, Image, Svg, Text } from '../../src/ui/elements.js'

function Count({ count }: { readonly count: number }): JSX.Element {
  return <Text bold>Count: {count}</Text>
}

const counter = defineMod({
  name: 'demo',
  state: { session: { count: 2 } },
  async setup(mod) {
    const pane = mod.panes.add({
      id: 'counter',
      title: 'Counter',
      render: (current) => (
        <Box flexDirection="column">
          <Count count={current.state.session.count} />
        </Box>
      ),
    })
    await pane.open()
  },
})

test('a component imports Box and draws without receiving the element table', async () => {
  const tested = testMod(counter)

  expect(await tested.shown.pane.lines()).toEqual(['Count: 2'])
})

test('an element built outside a render draws once a render places it', async () => {
  const early = (
    <Box flexDirection="column">
      <Count count={7} />
      <Text>built at setup</Text>
    </Box>
  )
  const tested = testMod(
    defineMod({
      name: 'early',
      async setup(mod) {
        await mod.panes.add({ id: 'early', title: 'Early', render: () => early }).open()
      },
    }),
  )

  expect(await tested.shown.pane.lines()).toEqual(['Count: 7', 'built at setup'])
})

test('a pane that draws Svg draws under test, with nothing of the Svg in the terminal', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        await mod.panes
          .add({
            id: 'chart',
            title: 'Chart',
            render: () => (
              <Box flexDirection="column">
                <Text>p95 latency</Text>
                <Svg source="<svg/>" label="p95 latency" />
              </Box>
            ),
          })
          .open()
      },
    }),
  )

  expect(await tested.shown.pane.lines()).toEqual(['p95 latency'])
})

test("Image draws in Claude Code with its label as Claude Code's alt", async () => {
  const fake = fakeClaude({ name: 'demo', root: '/test/plugins/charts' })
  fake.claude.ui.resolve = () => ({ Image: (props: object) => ({ type: 'Image', props }) }) as unknown as ElementTable
  const chart = { source: { png: 'iVBORw0KGgo=' }, columns: 40, rows: 12 }
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      async setup(mod) {
        await mod.panes.add({ id: 'chart', title: 'Chart', render: () => Image({ ...chart, label: 'p95 latency' }) }).open()
      },
    }),
  )
  await lifecycle.start(fake.claude, async () => ({ name: 'demo', root: '/test/plugins/charts', version: '1.0.0', store: '/test/store', isInstalled: true, shouldRecord: false, steps: {} }))
  const pane = { surface: 'terminal', component: 'Pane', requestId: 'chart', props: { title: 'Chart', isFocused: false, bodyColumns: 80, placement: 'dock' } } as Frozen<Args<'ui.render'>>

  expect(await lifecycle.route('ui.render', pane, async () => Box({}))).toEqual({ type: 'Image', props: { ...chart, alt: 'p95 latency' } } as unknown as RenderElement)
})

test("a Button with an https href draws as the desktop app's own link, and one with another href as a button that copies it there", async () => {
  const fake = fakeClaude({ name: 'demo', root: '/test/plugins/demo' })
  fake.claude.ui.resolve = () => ({ Box: (props: object) => ({ type: 'Box', props }), Button: (props: object) => ({ type: 'Button', props }), Link: (props: object) => ({ type: 'Link', props }) }) as unknown as ElementTable
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      async setup(mod) {
        await mod.panes
          .add({
            id: 'demo',
            title: 'Docs',
            render: () => (
              <Box>
                <Button href="https://example.com/docs" label="Open the docs" />
                <Button href="http://127.0.0.1:4567/" label="Open the app" />
              </Box>
            ),
          })
          .open()
      },
    }),
  )
  await lifecycle.start(fake.claude, async () => ({ name: 'demo', root: '/test/plugins/demo', version: '1.0.0', store: '/test/store', isInstalled: true, shouldRecord: false, steps: {} }))
  const pane = { surface: 'desktop', component: 'Pane', requestId: 'demo', props: { title: 'Docs', isFocused: false, bodyColumns: 80, placement: 'dock' } } as Frozen<Args<'ui.render'>>

  const drawn = (await lifecycle.route('ui.render', pane, async () => Box({}))) as unknown as { readonly props: { readonly children: readonly { readonly type: string; readonly props: Record<string, unknown> }[] } }
  const [link, button] = drawn.props.children
  const press = button?.props['onPress'] as (press: object) => Promise<void>
  await press({ plugin: 'demo', element: 'Open the app', component: 'Pane', requestId: 'demo', surface: 'desktop' })
  await fake.settle()

  expect(link).toEqual({ type: 'Link', props: { href: 'https://example.com/docs', label: 'Open the docs' } })
  expect(button?.type).toBe('Button')
  expect(fake.calls.filter((call) => call.call === 'ui.copy').map((call) => call.args)).toEqual([[{ text: 'http://127.0.0.1:4567/', surface: 'desktop' }]])
})

const terminalWithoutSvg = { Box: (props: object) => ({ type: 'Box', props }), Text: (props: object) => ({ type: 'Text', props }), Button: (props: object) => ({ type: 'Button', props }) } as unknown as ElementTable

test("an Svg drawn for Claude Code's terminal, whose table has no Svg, reaches Claude Code as its fallback", () => {
  const drawn = drawWith(forClaudeCode(terminalWithoutSvg, 'terminal', () => undefined), () => Box({ children: [Svg({ label: 'chart', source: '<svg/>', fallback: Text({ children: 'a chart' }) })] }))

  expect(drawn as unknown).toEqual({ type: 'Box', props: { children: [{ type: 'Text', props: { children: 'a chart' } }] } })
})

test('an Svg with no fallback draws nothing in the terminal, and the rest of the view still draws, as it did before fallback existed', () => {
  const drawn = drawWith(forClaudeCode(terminalWithoutSvg, 'terminal', () => undefined), () => Box({ children: [Text({ children: 'Usage' }), Box({ children: [Svg({ label: 'chart', source: '<svg/>' })] })] }))

  expect(drawn as unknown).toEqual({ type: 'Box', props: { children: [{ type: 'Text', props: { children: 'Usage' } }, { type: 'Box', props: { children: [] } }] } })
})

test("an Svg whose fallback is 'drop' leaves its place empty, and the elements beside it still draw", () => {
  const drawn = drawWith(forClaudeCode(terminalWithoutSvg, 'terminal', () => undefined), () => Box({ children: [Text({ children: 'before' }), Svg({ label: 'chart', source: '<svg/>', fallback: 'drop' }), Text({ children: 'after' })] }))

  expect(drawn as unknown).toEqual({ type: 'Box', props: { children: [{ type: 'Text', props: { children: 'before' } }, { type: 'Text', props: { children: 'after' } }] } })
})

test("a fallback crosses from a mod to the cmod plugin as element data, so a widget's Svg reaches the terminal as its fallback", () => {
  const data = elementData(Box({ children: [Svg({ label: 'chart', source: '<svg/>', fallback: Text({ children: 'a chart' }) })] }), () => 0)

  const drawn = drawWith(forClaudeCode(terminalWithoutSvg, 'terminal', () => undefined), () => elementOf(data, 'demo/usage:', () => undefined))

  expect(drawn).toEqual({ type: 'Box', props: { children: [{ type: 'Text', props: { children: 'a chart' } }] } })
})

test('an element Claude Code draws reaches it without the fallback prop', () => {
  const drawn = drawWith(forClaudeCode(terminalWithoutSvg, 'terminal', () => undefined), () => Text({ fallback: 'drop', children: 'shown' }))

  expect(drawn as unknown).toEqual({ type: 'Text', props: { children: 'shown' } })
})

test("an Svg drawn in Claude Code's terminal draws its fallback even though Claude Code 2.1.346 hands the terminal a table holding Svg, because the terminal draws an Svg as nothing", () => {
  const liveTerminal = { ...(terminalWithoutSvg as unknown as Record<string, unknown>), Svg: (props: object) => ({ type: 'Svg', props }) } as unknown as ElementTable

  const drawn = drawWith(forClaudeCode(liveTerminal, 'terminal', () => undefined), () => Svg({ label: 'chart', source: '<svg/>', fallback: Text({ children: 'a chart' }) }))

  expect(drawn as unknown).toEqual({ type: 'Text', props: { children: 'a chart' } })
})

test('an Svg drawn in the desktop app, which draws it, reaches Claude Code as the Svg with its label as alt', () => {
  const desktop = { ...(terminalWithoutSvg as unknown as Record<string, unknown>), Svg: (props: object) => ({ type: 'Svg', props }) } as unknown as ElementTable

  const drawn = drawWith(forClaudeCode(desktop, 'desktop', () => undefined), () => Svg({ label: 'chart', source: '<svg/>', fallback: Text({ children: 'a chart' }) }))

  expect(drawn as unknown).toEqual({ type: 'Svg', props: { alt: 'chart', source: '<svg/>' } })
})

test("cmod draws in each Claude Code surface every element Claude Code's types declare for it", () => {
  const declaresEvery: { readonly [Surface in RenderSurface]: [Exclude<keyof Elements[Surface], (typeof claudeCodeKinds)[Surface][number]>] extends [never] ? true : false } = { terminal: true, desktop: true, mobile: true, vscode: true }

  expect(Object.values(declaresEvery)).toEqual([true, true, true, true])
})
