import { expect, test } from 'bun:test'
import { AbovePrompt, BelowPrompt, Dashboard, defineMod, Prompt, TurnEnd, Working, type Mod, type WidgetInit } from '../../src/mod.js'
import { storeChangedPath, widgetsPath } from '../../src/records.js'
import { createRouter } from '../../src/runtime/router.js'
import { keptDrawInputs, partMethods } from '../../src/runtime/ui.js'
import { drawnParts, serveParts } from '../../src/runtime/parts.js'
import { messageOf } from '../../src/utils/text.js'
import { createRedraw, type Redraw } from '../../src/runtime/redraw.js'
import { claudeHint, claudeModes, layoutOf, moved, neverDrawnMs, serveWidgets, toggled, type PartsRedrawn, type PlacedWidget, type WidgetLayout } from '../../src/runtime/widgets.js'
import { testMod } from '../../src/testing.js'
import { fakeClaude } from '../../src/claude-code/testing/fake-claude.js'
import { fakeFiles } from '../../src/testing/fake-files.js'
import { elements, rowsOf } from '../../src/claude-code/testing/fake-elements.js'
import { Box, Button, Client, elementData, elementOf, Raster, Text } from '../../src/ui/elements.js'

declare const Bun: { sleep(ms: number): Promise<void> }

const layoutFile = widgetsPath('/test/home/.local/share/cmod')

const withWidgets = (name: string, ...widgets: WidgetInit[]) =>
  defineMod({
    name,
    setup(mod) {
      for (const widget of widgets) mod.widgets.add(widget)
    },
  })

const label = (id: string, text: string, areas: WidgetInit['areas'] = [BelowPrompt]): WidgetInit => ({ id, title: id, areas, render: () => <Text>{text}</Text> })

const layout = (areas: Partial<WidgetLayout['areas']>, hidden: readonly string[] = []): string => JSON.stringify({ areas: { ...layoutOf({}).areas, ...areas }, hidden })

test('a new widget goes into the first row of its first area, and only a change the person makes writes the layout', async () => {
  const tested = testMod(withWidgets('demo', label('branch', 'main', [Working, BelowPrompt]), label('dirty', '2 changed')))

  expect(await tested.lines(Working)).toEqual(['main'])
  expect(await tested.lines(BelowPrompt)).toEqual(['2 changed'])
  await expect(tested.fakes.fs.read!(layoutFile)).rejects.toThrow('ENOENT')
})

test('a row draws its left widgets at the left and its right widgets at the right, at the width it is given', async () => {
  const tested = testMod(withWidgets('demo', label('branch', 'main'), label('dirty', '2 changed'), label('ahead', '↑1')), {
    files: { [layoutFile]: layout({ belowPrompt: [{ left: ['demo/branch', 'demo/dirty'], right: ['demo/ahead'] }] }) },
  })

  expect(await tested.lines(BelowPrompt, { columns: 30 })).toEqual(['main  2 changed             ↑1'])
})

test('a new widget placed on the right draws at the right of the first row of its area, until the person moves it', async () => {
  const clock: WidgetInit = { ...label('clock', '00:03'), place: { side: 'right' } }
  const fresh = testMod(withWidgets('demo', label('branch', 'main'), clock))
  const movedByPerson = testMod(withWidgets('demo', label('branch', 'main'), clock), { files: { [layoutFile]: layout({ belowPrompt: [{ left: ['demo/clock', 'demo/branch'], right: [] }] }) } })

  expect(await fresh.lines(BelowPrompt, { columns: 30 })).toEqual([`main${' '.repeat(21)}00:03`])
  expect(await movedByPerson.lines(BelowPrompt, { columns: 30 })).toEqual(['00:03  main'])
})

test('a hidden widget keeps its place and draws nothing', async () => {
  const tested = testMod(withWidgets('demo', label('branch', 'main'), label('dirty', '2 changed')), {
    files: { [layoutFile]: layout({ belowPrompt: [{ left: ['demo/branch', 'demo/dirty'], right: [] }] }, ['demo/branch']) },
  })

  expect(await tested.lines(BelowPrompt)).toEqual(['2 changed'])
})

test("hiding Claude Code's hint leaves the BelowPrompt widgets, and hiding its mode labels draws none", async () => {
  const fire = async (hidden: readonly string[], component: 'PromptHint' | 'SessionMode') => {
    const tested = testMod(withWidgets('demo', label('branch', 'main')), { files: { [layoutFile]: layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }, hidden) } })
    const props = component === 'PromptHint' ? { isDraft: false, isWorking: false, hint: '? for shortcuts' } : { modes: ['auto mode on'] }
    return rowsOf(await tested.fire('ui.render', { surface: 'terminal', component, requestId: component, props, viewport: { columns: 40, rows: 24 } } as never, elements.Text({ children: component === 'PromptHint' ? '? for shortcuts' : 'auto mode on' })), 40).map((row) => row.trimEnd())
  }

  expect(await fire([], 'PromptHint')).toEqual(['? for shortcuts', 'main'])
  expect(await fire([claudeHint], 'PromptHint')).toEqual(['main'])
  expect(await fire([], 'SessionMode')).toEqual(['auto mode on'])
  expect(await fire([claudeModes], 'SessionMode')).toEqual([])
})

test("with Claude Code's hint hidden, the BelowPrompt widgets fit on the line beside the permission mode Claude Code draws before them", async () => {
  const clock: WidgetInit = { ...label('clock', '00:03'), place: { side: 'right' } }
  const tested = testMod(withWidgets('demo', label('branch', 'main'), clock), { files: { [layoutFile]: layout({ belowPrompt: [{ left: ['demo/branch'], right: ['demo/clock'] }] }, [claudeHint]) } })
  const answer = await tested.fire('ui.render', { surface: 'terminal', component: 'PromptHint', requestId: 'PromptHint', props: { isDraft: false, isWorking: false, hint: '' }, viewport: { columns: 60, rows: 24 } } as never, elements.Text({ children: '' }))

  expect(rowsOf(elements.Box({ children: [elements.Text({ children: '⏵⏵ bypass permissions on · ' }), answer as never] }), 56).map((row) => row.trimEnd())).toEqual(['⏵⏵ bypass permissions on · main  00:03'])
})

test('a prompt narrower than its indent still draws its BelowPrompt widgets, at no width instead of a negative one', async () => {
  const tested = testMod(withWidgets('demo', label('branch', 'main')))
  const drawn = await tested.fire('ui.render', { surface: 'terminal', component: 'PromptHint', requestId: 'PromptHint', props: { isDraft: false, isWorking: false, hint: '' }, viewport: { columns: 2, rows: 24 } } as never, elements.Text({ children: '' }))

  expect(rowsOf(drawn, 2)).toEqual(['', 'main'])
})

test('a TurnEnd widget draws under the turn that ended, and reads that turn', async () => {
  const tested = testMod(withWidgets('demo',{ id: 'prompt', title: 'Prompt', areas: [TurnEnd], render: (_mod, context) => <Text>{context.area === TurnEnd ? `answered: ${context.turn.prompt.text}` : ''}</Text> }))

  await tested.add({ type: Prompt, text: 'fix the build' })
  await tested.endTurn()

  expect(await tested.lines(TurnEnd)).toEqual(['answered: fix the build'])
})

test("a widget's button runs in the mod that drew it, and the widget draws its new state", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { session: { count: 0 } },
      setup(mod) {
        mod.widgets.add({
          id: 'count',
          title: 'Count',
          areas: [AbovePrompt],
          render: (current) => (
            <Box gap={1}>
              <Text>{`${current.state.session.count}`}</Text>
              <Button key="add" label="Add" onPress={() => void (current.state.session.count += 1)} />
            </Box>
          ),
        })
      },
    }),
  )

  await tested.press(AbovePrompt, 'add')
  await tested.press(AbovePrompt, 'Add')

  expect(await tested.lines(AbovePrompt)).toEqual(['2 [ Add ]'])
  expect(tested.state.session.count).toBe(2)
})

test("a widget's button opens a view of the mod in the Sidebar", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        const log = mod.views.add({ id: 'log', title: 'Log', render: () => <Text>3 commits</Text> })
        mod.widgets.add({ id: 'branch', title: 'Branch', areas: [BelowPrompt], render: () => <Button key="log" label="main" onPress={() => log.open({ focus: true })} /> })
      },
    }),
  )

  await tested.press(BelowPrompt, 'log')

  expect(tested.shown.view.id).toBe('log')
  expect(await tested.shown.view.lines()).toEqual(['3 commits'])
})

test('a widget that throws is reported and draws nothing, and the widgets beside it still draw', async () => {
  const tested = testMod(
    withWidgets(
      'demo',
      {
        id: 'broken',
        title: 'Broken',
        areas: [BelowPrompt],
        render: () => {
          throw new Error('no repository')
        },
      },
      label('branch', 'main'),
    ),
    { files: { [layoutFile]: layout({ belowPrompt: [{ left: ['demo/broken', 'demo/branch'], right: [] }] }) } },
  )

  expect(await tested.lines(BelowPrompt)).toEqual(['main'])
  expect(tested.shown.toasts.map((toast) => toast.message)).toContain('The Broken widget could not draw')
  expect(await tested.fire('cmod.call', { to: 'demo', method: partMethods.draw, input: { widget: 'broken', area: BelowPrompt, columns: 80 }, caller: 'cmod' })).toEqual({ value: { draw: expect.any(Number), tree: null } } as never)
})

test('a widget that draws a Client is reported and draws nothing, and a Raster draws as data the cmod plugin draws', async () => {
  const tested = testMod(
    withWidgets(
      'demo',
      { id: 'live', title: 'Live board', areas: [BelowPrompt], render: () => Client({ key: 'board', module: './board.tsx' }) },
      { id: 'cells', title: 'Cells', areas: [BelowPrompt], render: () => Raster({ key: 'cells', columns: 2, rows: 1, cells: '', label: 'two cells' }) },
    ),
    { files: { [layoutFile]: layout({ belowPrompt: [{ left: ['demo/live', 'demo/cells'], right: [] }] }) } },
  )

  await tested.lines(BelowPrompt)
  expect(tested.shown.toasts.filter((toast) => toast.message === 'The Live board widget could not draw').map((toast) => toast.description)).toEqual([expect.stringContaining('Client draws only in panes and styles.')])
  expect(tested.shown.toasts.map((toast) => toast.message)).not.toContain('The Cells widget could not draw')
})

test('a removed widget draws nothing, and an added one draws at once', async () => {
  let remove = () => {}
  let add = () => {}
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod: Mod) {
        remove = () => mod.widgets.add(label('branch', 'main')).remove()
        add = () => void mod.widgets.add(label('dirty', '2 changed'))
      },
    }),
  )
  await tested.start()

  remove()
  add()

  expect(await tested.lines(BelowPrompt)).toEqual(['2 changed'])
})

test('a second widget with one id is refused in setup', async () => {
  await expect(testMod(withWidgets('demo', label('branch', 'main'), label('branch', 'dev'))).start()).rejects.toThrow('demo: the widget "branch" is already added. Give the widget another id.')
})

test("a view or page that takes a widget's id is refused, because cmod/UI names each part by its mod and id", async () => {
  const taking = (add: (mod: Mod) => unknown) => testMod(defineMod({ name: 'demo', setup: (mod) => void (mod.widgets.add({ id: 'branch', title: 'Branch', areas: [BelowPrompt], render: () => <Text>main</Text> }), add(mod)) })).start()

  await expect(taking((mod) => mod.views.add({ id: 'branch', title: 'Branch', render: () => <Text>main</Text> }))).rejects.toThrow('demo: the widget "branch" is already added. Give the view another id.')
  await expect(taking((mod) => mod.pages.add({ id: 'branch', title: 'Branch', render: () => <Text>main</Text> }))).rejects.toThrow('demo: the widget "branch" is already added. Give the page another id.')
})

test('widgets.add refuses an id that is not one', async () => {
  await expect(testMod(withWidgets('demo', label('a b', 'main'))).start()).rejects.toThrow('demo: "a b" is not a widget id. Use 1 to 64 letters, digits, "_", or "-".')
})

test('a press runs the button of the drawing the person saw, after the widget drew again at another width', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { session: { picked: '' } },
      setup(mod) {
        mod.widgets.add({ id: 'choice', title: 'Choice', areas: [BelowPrompt], render: (current, { columns }) => <Button key="go" label="Go" onPress={() => void (current.state.session.picked = columns < 50 ? 'narrow' : 'wide')} /> })
      },
    }),
  )
  await tested.start()
  const draw = async (columns: number) => (await tested.fire('cmod.call', { to: 'demo', method: partMethods.draw, input: { widget: 'choice', area: BelowPrompt, columns }, caller: 'cmod' })) as { readonly value: { readonly draw: number } }
  const narrow = await draw(30)
  await draw(80)

  await tested.fire('cmod.call', { to: 'demo', method: partMethods.press, input: { draw: narrow.value.draw, handler: 0, args: [] }, caller: 'cmod' })
  await tested.settle()

  expect(tested.state.session.picked).toBe('narrow')
})

const servedLayout = (layout: string, redrawParts?: (redrawn: PartsRedrawn) => Promise<void>, rest?: Pick<Redraw, 'hold'>) => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  Object.assign(fake.fakes.fs, fakeFiles({ [layoutFile]: layout }))
  const toldStore: string[] = []
  const widgets = serveWidgets({ claude: fake.claude, router: createRouter(), store: '/test/home/.local/share/cmod', report: () => undefined, turnClosedBy: () => undefined, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), markdownIn: () => undefined, tellStore: (part) => void toldStore.push(part), ...(redrawParts === undefined ? {} : { redrawParts }), ...(rest === undefined ? {} : { rest }) })
  const tell = (caller: string, listed: unknown) => widgets.update(caller, { parts: { widgets: listed as never, pages: [] } })
  const saved = async () => layoutOf(JSON.parse(await fake.claude.fs.read(layoutFile)))
  return { fake, widgets, tell, saved, toldStore }
}

test('a widget draws once for each surface it shows on, and its mod hears which surface each draw is for', async () => {
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  const drawnFor: unknown[] = []
  fake.fakes.cmod.call = async ({ method, input }) => (method === partMethods.draw ? (drawnFor.push((input as { readonly surface: string }).surface), { draw: 1, tree: null }) : null)
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()

  widgets.rows(BelowPrompt, { columns: 40, surface: 'browser' })
  await fake.settle()
  widgets.rows(BelowPrompt, { columns: 40, surface: 'terminal' })
  widgets.rows(BelowPrompt, { columns: 40, surface: 'browser' })
  await fake.settle()

  expect(drawnFor).toEqual(['browser', 'terminal'])
})

test("a widget keeps its row with its last drawing while its drawing at a new width or after its mod's redraw fills", async () => {
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  const answers: ((value: unknown) => void)[] = []
  fake.fakes.cmod.call = (input) => (input.method === partMethods.draw ? new Promise((resolve) => answers.push(resolve)) : Promise.resolve(null))
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()
  const shown = (columns: number) => elementData(widgets.rows(BelowPrompt, { columns, surface: 'terminal' }), () => 0)
  const text = (children: string) => ({ draw: 1, tree: { $cmodElement: 'Text', props: { children } } })
  shown(80)
  answers.shift()?.(text('main at 80'))
  await fake.settle()

  const atNewWidth = JSON.stringify(shown(60))
  widgets.update('demo', { changed: ['branch'] })
  const afterRedraw = JSON.stringify(shown(60))
  answers.splice(0).forEach((answer) => answer(text('main at 60')))
  await fake.settle()

  expect([atNewWidth, afterRedraw].map((drawn) => drawn.includes('main at 80'))).toEqual([true, true])
  expect(JSON.stringify(shown(60))).toContain('main at 60')
})

test('a mod that lists a new widget asks Claude Code for one redraw, not one to place the widget and one to draw it', async () => {
  const { fake, tell } = servedLayout(layout({}))
  await fake.settle()
  const start = fake.calls.length

  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()

  expect(fake.calls.slice(start).filter(({ call }) => call === 'ui.invalidate')).toEqual([{ call: 'ui.invalidate', args: ['ui.render'] }])
})

test('a widget that changes in BelowPrompt redraws only PromptHint, so the row above the prompt and every pane draw nothing new', async () => {
  const redrawn: unknown[] = []
  const { fake, widgets, tell } = servedLayout(layout({ abovePrompt: [{ left: ['demo/mode'], right: [] }], belowPrompt: [{ left: ['demo/branch'], right: [] }] }), async (drawn) => void redrawn.push(drawn))
  let branch = 'main'
  fake.fakes.cmod.call = async (input) => {
    if (input.method !== partMethods.draw) return null
    const part = (input.input as { readonly widget?: string }).widget
    return { draw: 1, tree: { $cmodElement: 'Text', props: { children: part === 'branch' ? branch : 'plan' } } }
  }
  tell('demo', [{ id: 'mode', title: 'Mode', areas: [AbovePrompt] }, { id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()
  widgets.rows(AbovePrompt, { columns: 80, surface: 'terminal' })
  widgets.rows(BelowPrompt, { columns: 80, surface: 'terminal' })
  await fake.settle()
  redrawn.length = 0

  branch = 'release'
  widgets.update('demo', { changed: ['branch'] })
  await fake.settle()

  expect(redrawn).toEqual([{ components: ['PromptHint'] }])
})

test("a mod that tells a widget changed draws it again once the mod's own call returned, and redraws only the parts Claude Code shows, through the cmod plugin's own subscription, when the drawing differs, so an idle session repaints none of its rows", async () => {
  let isSubscribed = true
  const partsDrawn: (readonly string[])[] = []
  const redrawParts = async ({ components }: PartsRedrawn) => {
    if (!isSubscribed) throw new Error('no render has subscribed yet')
    partsDrawn.push(components)
  }
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }), redrawParts)
  let branch = 'main'
  let isInsideTell = false
  fake.fakes.cmod.call = async (input) => {
    if (input.method !== partMethods.draw) return null
    if (isInsideTell) throw new Error('demo did not answer in time, so Claude Code went on without it.')
    return { draw: 1, tree: { $cmodElement: 'Text', props: { children: branch } } }
  }
  const told = (update: Parameters<typeof widgets.update>[1]) => {
    isInsideTell = true
    widgets.update('demo', update)
    isInsideTell = false
  }
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()
  const shown = () => JSON.stringify(elementData(widgets.rows(BelowPrompt, { columns: 80, surface: 'terminal' }), () => 0))
  shown()
  await fake.settle()
  const redraws = () => fake.calls.filter(({ call }) => call === 'ui.invalidate').length
  const before = redraws()
  const drawnBefore = partsDrawn.length

  told({ changed: ['branch'] })
  await fake.settle()
  const afterSame = [redraws(), partsDrawn.length]
  branch = 'release'
  told({ changed: ['branch'] })
  await fake.settle()
  const afterChange = [redraws(), partsDrawn.length]
  isSubscribed = false
  branch = 'hotfix'
  told({ changed: ['branch'] })
  await fake.settle()

  expect([afterSame, afterChange, [redraws(), partsDrawn.length]]).toEqual([
    [before, drawnBefore],
    [before, drawnBefore + 1],
    [before + 1, drawnBefore + 1],
  ])
  expect(shown()).toContain('hotfix')
  expect(partsDrawn.slice(drawnBefore)).toEqual([['PromptHint']])
})

test("while the session is at rest, a mod's change draws its widget once when the minute is over, and at once when the session becomes active", async () => {
  const timers: { fire: () => void }[] = []
  const rest = createRedraw({ ui: { invalidate: () => undefined }, clock: { now: async () => 0, after: () => ({ cancel: () => undefined }), every: (_ms: number, fire: () => void) => (timers.push({ fire }), { cancel: () => undefined }) } } as never)
  const partsDrawn: (readonly string[])[] = []
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }), async ({ components }) => void partsDrawn.push(components), rest)
  let branch = 'main'
  let draws = 0
  fake.fakes.cmod.call = async (input) => (input.method === partMethods.draw ? { draw: ++draws, tree: { $cmodElement: 'Text', props: { children: branch } } } : null)
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()
  widgets.rows(BelowPrompt, { columns: 80, surface: 'terminal' })
  await fake.settle()
  const firstDraws = draws
  const firstParts = partsDrawn.length
  rest.tell({ isActive: false, isOpen: false })
  await fake.settle()

  for (const each of ['a', 'b', 'c']) {
    branch = each
    widgets.update('demo', { changed: ['branch'] })
  }
  await fake.settle()
  const held = [draws, partsDrawn.length, timers.length]
  timers[0]?.fire()
  await fake.settle()
  const afterMinute = [draws, partsDrawn.length]
  branch = 'd'
  widgets.update('demo', { changed: ['branch'] })
  await fake.settle()
  const heldAgain = draws
  branch = 'e'
  widgets.update('demo', { changed: ['branch'], isPaced: true })
  await fake.settle()
  const pacedAlready = draws
  rest.tell({ isActive: true, isOpen: false })
  await fake.settle()

  expect([held, afterMinute, heldAgain, pacedAlready, draws]).toEqual([[firstDraws, firstParts, 1], [firstDraws + 1, firstParts + 1], firstDraws + 1, firstDraws + 2, firstDraws + 2])
})

test("a part a mod's change draws again, whose mod does not answer in time, reaches no Log and draws at the next render instead", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  const reported: string[] = []
  let isAnswering = true
  let branch = 'main'
  fake.fakes.cmod.call = async () => {
    if (!isAnswering) throw new Error('demo did not answer in time, so Claude Code went on without it.')
    return { draw: 1, tree: { $cmodElement: 'Text', props: { children: branch } } }
  }
  const parts = drawnParts({ claude: fake.claude, report: (id) => void reported.push(id), press: () => undefined })
  const shown = () => JSON.stringify(elementData(parts.element('demo', 'branch', 'demo/branch:', 'The branch widget', 'widget:demo/branch') ?? null, () => 0))
  await parts.fill('demo', 'branch', { widget: 'branch' }, 'The branch widget')

  parts.forget('demo', ['branch'])
  isAnswering = false
  const redrawn = await parts.refill('demo')
  isAnswering = true
  branch = 'release'
  await parts.fill('demo', 'branch', { widget: 'branch' }, 'The branch widget')

  expect([redrawn, reported]).toEqual([['Pane'], []])
  expect(shown()).toContain('release')
})

test('a fit widget keeps its width, a fill widget gives up width, only a side holding a fill widget shrinks, and a place this cmod does not know draws as a fit widget on the left', async () => {
  const { fake, widgets, tell } = servedLayout(layout({}))
  fake.fakes.cmod.call = async ({ method, input }) => (method === partMethods.draw ? { draw: 1, tree: { $cmodElement: 'Text', props: { children: (input as { readonly widget: string }).widget } } } : null)
  await fake.settle()
  tell('demo', [
    { id: 'path', title: 'Path', areas: [BelowPrompt], place: { size: 'fill' } },
    { id: 'clock', title: 'Clock', areas: [BelowPrompt], place: { side: 'right', size: 'fit' } },
    { id: 'later', title: 'Later', areas: [BelowPrompt], place: { side: 'center', size: 'half' } },
  ])
  await fake.settle()
  widgets.rows(BelowPrompt, { columns: 40, surface: 'terminal' })
  await fake.settle()

  const widget = (name: string, size: object) => ({ $cmodElement: 'Box', props: { ...size, children: { $cmodElement: 'Text', props: { children: name } } } })
  const side = (shrink: number, children: readonly object[]) => ({ $cmodElement: 'Box', props: { flexShrink: shrink, minWidth: 0, columnGap: 2, children } })
  const fit = { flexShrink: 0 }
  const fill = { flexGrow: 1, flexShrink: 1, minWidth: 0 }
  expect(elementData(widgets.rows(BelowPrompt, { columns: 40, surface: 'terminal' }), () => 0)).toEqual([
    { $cmodElement: 'Box', props: { justifyContent: 'space-between', width: 40, columnGap: 2, children: [side(1, [widget('path', fill), widget('later', fit)]), side(0, [widget('clock', fit)])] } },
  ])
})

test('a layout change marks store-changed, which a released cmod plugin polls, and tells cmod/Store that the widgets changed, and placing a new widget marks and tells nothing', async () => {
  const stamp = storeChangedPath('/test/home/.local/share/cmod')
  const { fake, widgets, tell, toldStore } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  await fake.settle()
  tell('other',[{ id: 'count', title: 'Count', areas: [BelowPrompt] }])
  await fake.settle()
  expect(await fake.claude.fs.exists(stamp)).toBe(false)
  expect(toldStore).toEqual([])

  await widgets.change((current) => toggled(current, 'demo/branch'))

  expect(await fake.claude.fs.exists(stamp)).toBe(true)
  expect(toldStore).toEqual(['widgets'])
})

test('a session starts with no redraw for a widget layout that changes nothing it shows, and with one for a layout that hides something', async () => {
  const redrawsAtStart = async (stored: string) => {
    const { fake } = servedLayout(stored)
    await fake.settle()
    return fake.calls.filter(({ call }) => call === 'ui.invalidate').length
  }

  expect(await redrawsAtStart(layout({}))).toBe(0)
  expect(await redrawsAtStart(JSON.stringify({ areas: {}, hidden: ['claude/hint'] }))).toBe(1)
})

test('a store change that leaves the widget layout as it was asks Claude Code for no redraw, and one that moves a widget asks for one', async () => {
  const { fake, widgets } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  await fake.settle()
  const redraws = () => fake.calls.filter(({ call }) => call === 'ui.invalidate').length
  const start = redraws()

  await widgets.reload()
  const afterSameLayout = redraws() - start
  await fake.claude.fs.write(layoutFile, layout({ belowPrompt: [{ left: [], right: ['demo/branch'] }] }))
  await widgets.reload()

  expect([afterSameLayout, redraws() - start]).toEqual([0, 1])
})

test("a mod that lists an area that is not one still lets the other mods' new widgets be placed", async () => {
  const { fake, widgets, tell } = servedLayout(layout({}))
  await fake.settle()

  tell('broken', [{ id: 'x', title: 'X', areas: ['status'] }])
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()

  expect(widgets.layout().areas.belowPrompt).toEqual([{ left: ['demo/branch'], right: [] }])
})

test('two sessions place new widgets without writing, so a layout change in one is never lost to the start of another', async () => {
  const { fake, widgets, tell, saved } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  await fake.settle()
  tell('other',[{ id: 'count', title: 'Count', areas: [BelowPrompt] }])
  await fake.settle()

  expect(await saved()).toEqual(layoutOf(JSON.parse(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))))
  await widgets.change((current) => toggled(current, 'demo/branch'))

  expect(await saved()).toEqual({ ...layoutOf({}), areas: { ...layoutOf({}).areas, belowPrompt: [{ left: ['demo/branch', 'other/count'], right: [] }] }, hidden: ['demo/branch'] })
})

test('a change to the layout keeps the areas and fields a newer cmod in another session saved', async () => {
  const newer = { areas: { belowPrompt: [{ left: ['demo/branch'], right: [], center: ['demo/dirty'] }], sidebarTop: [{ left: ['other/count'], right: [] }] }, hidden: [] as string[], order: ['demo'] }
  const { fake, widgets, tell } = servedLayout(JSON.stringify(newer))
  await fake.settle()
  tell('other',[{ id: 'count', title: 'Count', areas: ['abovePrompt'] }])
  tell('demo', [{ id: 'dirty', title: 'Dirty', areas: ['belowPrompt'] }])

  await widgets.change((current) => toggled(current, 'demo/branch'))

  const written = JSON.parse(await fake.claude.fs.read(layoutFile)) as typeof newer & { readonly areas: { readonly abovePrompt?: unknown } }
  expect(written.areas.sidebarTop).toEqual(newer.areas.sidebarTop)
  expect(written.areas.belowPrompt).toEqual(newer.areas.belowPrompt)
  expect(written.areas.abovePrompt).toEqual([])
  expect(written.order).toEqual(['demo'])
  expect(written.hidden).toEqual(['demo/branch'])
})

test('a change to the layout keeps what another session saved a moment before', async () => {
  const { fake, widgets, saved } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  await fake.settle()
  await fake.claude.fs.write(layoutFile, layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }, ['demo/dirty']))

  await widgets.change((current) => toggled(current, 'demo/branch'))

  expect((await saved()).hidden).toEqual(['demo/dirty', 'demo/branch'])
})

test('the cmod plugin keeps the 200 drawings it showed last, and draws an older one again when it shows', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  const asked: unknown[] = []
  fake.fakes.cmod.call = async (input) => (asked.push(input.input), { draw: asked.length, tree: { $cmodElement: 'Text', props: { children: 'run' } } })
  const parts = drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined })
  for (let run = 0; run <= 200; run += 1) await parts.fill('demo', `runs ${run}`, { page: 'runs', params: { run } }, 'The runs page')

  expect(parts.element('demo', 'runs 0', 'demo/runs:', 'The runs page', 'page')).toBeUndefined()
  expect(parts.element('demo', 'runs 1', 'demo/runs:', 'The runs page', 'page')).toBeDefined()
  await parts.fill('demo', 'runs 0', { page: 'runs', params: { run: 0 } }, 'The runs page')
  expect(parts.element('demo', 'runs 1', 'demo/runs:', 'The runs page', 'page')).toBeDefined()
  expect(parts.element('demo', 'runs 2', 'demo/runs:', 'The runs page', 'page')).toBeUndefined()
  expect(asked).toHaveLength(202)
})

test('a page keeps the handlers of its newest 200 params, so a page shown again with earlier params still takes a press', async () => {
  let pressed = 0
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void mod.pages.add<{ readonly run: number }>({ id: 'runs', title: 'Runs', render: () => Button({ key: 'go', label: 'Go', onPress: () => void (pressed += 1) }) }) }))
  await tested.start()
  const draw = async (run: number) => ((await tested.fire('cmod.call', { to: 'demo', method: partMethods.draw, input: { page: 'runs', params: { run }, columns: 80, isFocused: false, surface: 'terminal' }, caller: 'cmod' })) as { readonly value: { readonly draw: number } }).value.draw
  const press = (draw: number) => tested.fire('cmod.call', { to: 'demo', method: partMethods.press, input: { draw, handler: 0, args: [] }, caller: 'cmod' })
  const first = await draw(0)
  const second = await draw(1)
  for (let run = 2; run <= 200; run += 1) await draw(run)

  await press(second)
  await tested.settle()

  expect(pressed).toBe(1)
  expect(await press(first)).toEqual({ deny: expect.stringContaining('that button drew before the last redraw') })
})

test('two presses whose handlers overlap leave the mod telling the cmod plugin about later redraws', async () => {
  let finishSlow = () => {}
  let finishFast = () => {}
  const slow = new Promise<void>((resolve) => (finishSlow = resolve))
  const fast = new Promise<void>((resolve) => (finishFast = resolve))
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { session: { count: 0 } },
      setup(mod) {
        mod.views.add({ id: 'runs', title: 'Runs', render: (current) => Box({ children: [Text({ children: `count ${current.state.session.count}` }), Button({ key: 'slow', label: 'slow', onPress: () => slow }), Button({ key: 'fast', label: 'fast', onPress: () => fast })] }) })
        return { bump: () => void (mod.state.session.count += 1) }
      },
    }),
  )
  const heard: unknown[] = []
  const kit = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (call) => {
    if (call.to === 'cmod' && call.method === partMethods.changed) heard.push(call.input)
    return kit?.(call)
  }
  await tested.start()
  await tested.settle()
  const call = (method: string, input: unknown, caller = 'cmod') => tested.fire('cmod.call', { to: 'demo', method, input, caller }) as Promise<{ readonly value: { readonly draw: number } }>
  const { draw } = (await call(partMethods.draw, { page: 'runs', params: null, columns: 40, isFocused: true, surface: 'terminal' })).value

  const pressSlow = call(partMethods.press, { draw, handler: 0, args: [] })
  await Bun.sleep(5)
  const pressFast = call(partMethods.press, { draw, handler: 1, args: [] })
  await Bun.sleep(5)
  finishSlow()
  await pressSlow
  await Bun.sleep(5)
  finishFast()
  await pressFast
  await tested.settle()
  heard.length = 0
  await call('bump', null, 'other')
  await tested.settle()

  expect(heard).toContainEqual({ redraw: true, changed: ['runs'] })
})

test('a state change that leaves every drawing the same tells the cmod plugin nothing, and a press on that drawing runs with the newest state', async () => {
  const pressed: number[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { session: { count: 0, label: 'Go' } },
      setup(mod) {
        mod.views.add({
          id: 'runs',
          title: 'Runs',
          render: (current) => {
            const { count, label } = current.state.session
            return Button({ key: 'go', label, onPress: () => void pressed.push(count) })
          },
        })
        return { bump: () => void (mod.state.session.count += 1), rename: () => void (mod.state.session.label = 'Run') }
      },
    }),
  )
  const heard: unknown[] = []
  const kit = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (call) => {
    if (call.to === 'cmod' && call.method === partMethods.changed) heard.push(call.input)
    return kit?.(call)
  }
  await tested.start()
  await tested.settle()
  const call = (method: string, input: unknown, caller = 'cmod') => tested.fire('cmod.call', { to: 'demo', method, input, caller }) as Promise<{ readonly value: { readonly draw: number } }>
  const { draw } = (await call(partMethods.draw, { page: 'runs', params: null, columns: 40, isFocused: true, surface: 'terminal' })).value
  heard.length = 0

  await call('bump', null, 'other')
  await tested.settle()
  const afterBump = [...heard]
  await call(partMethods.press, { draw, handler: 0, args: [] })
  await tested.settle()
  await call('rename', null, 'other')
  await tested.settle()

  expect(afterBump).toEqual([])
  expect(pressed).toEqual([1])
  expect(heard).toEqual([{ redraw: true, changed: ['runs'] }])
})

test('a state change tells the cmod plugin each part whose drawing changed, and the changes of the next 100 ms reach it as one tell', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { session: { runs: 0, logs: 0 } },
      setup(mod) {
        mod.views.add({ id: 'runs', title: 'Runs', render: (current) => Text({ children: `runs ${current.state.session.runs}` }) })
        mod.views.add({ id: 'logs', title: 'Logs', render: (current) => Text({ children: `logs ${current.state.session.logs}` }) })
        return { run: () => void (mod.state.session.runs += 1), log: () => void (mod.state.session.logs += 1) }
      },
    }),
  )
  const heard: unknown[] = []
  const kit = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (call) => {
    if (call.to === 'cmod' && call.method === partMethods.changed) heard.push(call.input)
    return kit?.(call)
  }
  const cooling: (() => void)[] = []
  tested.fakes.clock.after = (ms, run) => {
    if (ms === 100) cooling.push(run)
    else void Promise.resolve().then(run)
    return { cancel: () => undefined }
  }
  const cooled = async () => {
    for (const run of cooling.splice(0)) run()
    await tested.settle()
  }
  await tested.start()
  await tested.settle()
  const call = (method: string, input: unknown, caller = 'cmod') => tested.fire('cmod.call', { to: 'demo', method, input, caller })
  for (const page of ['runs', 'logs']) await call(partMethods.draw, { page, params: null, columns: 40, isFocused: true, surface: 'terminal' })
  await cooled()
  heard.length = 0

  await call('run', null, 'other')
  await tested.settle()
  const first = [...heard]
  await call('log', null, 'other')
  await call('run', null, 'other')
  await tested.settle()
  const whileCooling = [...heard]
  await cooled()

  expect(first).toEqual([{ redraw: true, changed: ['runs'] }])
  expect(whileCooling).toEqual(first)
  expect(heard).toEqual([{ redraw: true, changed: ['runs'] }, { redraw: true, changed: ['runs', 'logs'] }])
})

test('a drawing Claude Code would refuse reaches the Log once per part and rule, and the part keeps its last good drawing', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  const good = { $cmodElement: 'Text', props: { children: 'last run passed' } }
  const twice = { $cmodElement: 'Box', props: { children: [{ $cmodElement: 'Text', props: { children: 'run 8' } }, { $cmodElement: 'Input', props: { key: 'find', label: 'Find' } }, { $cmodElement: 'Input', props: { key: 'find', label: 'Find' } }] } }
  let tree: unknown = good
  fake.fakes.cmod.call = async () => ({ draw: 1, tree })
  const reported: string[] = []
  const parts = drawnParts({ claude: fake.claude, report: (id, message, error) => void reported.push(`${id} ${message}: ${messageOf(error)}`), press: () => undefined })
  await parts.fill('demo', 'runs', { page: 'runs' }, 'The runs page')

  tree = twice
  for (let redraws = 0; redraws < 2; redraws += 1) {
    parts.forget('demo')
    await parts.fill('demo', 'runs', { page: 'runs' }, 'The runs page')
  }

  expect(JSON.stringify(elementData(parts.element('demo', 'runs', 'demo/runs:', 'The runs page', 'page'), () => 0))).toContain('last run passed')
  expect(reported).toEqual(['refused:demo/runs The runs page drew what Claude Code refuses: Input "find" is drawn twice; each takes its own key'])
})

test('an app asking for a part hears null only before its first drawing, and an empty element for a part that drew nothing', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  let answer: (value: unknown) => void = () => undefined
  fake.fakes.cmod.call = (input) => (input.method === partMethods.draw ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(null))
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined })
  served.update('demo', { parts: { widgets: [], pages: [{ id: 'runs', title: 'Runs', place: 'sidebar' }] } })
  const draw = served.ui['draw'] as (session: string, part: unknown, at: unknown) => Promise<unknown>
  const drawn = (columns: number) => draw('test-session', { mod: 'demo', id: 'runs' }, { columns, surface: 'browser' })

  const filling = drawn(80)
  answer({ draw: 1, tree: null })
  const empty = await filling
  const atNewWidth = drawn(60)
  answer(null)

  expect(empty).toEqual({ $cmodElement: 'Box', props: {} })
  expect(await atNewWidth).toEqual({ $cmodElement: 'Box', props: {} })
})

test('the cmod plugin draws again only the parts a mod names as changed, and every part of a mod that names none', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  const asked: string[] = []
  fake.fakes.cmod.call = async (call) => {
    const { page } = call.input as { readonly page: string }
    asked.push(page)
    return { draw: asked.length, tree: null }
  }
  const parts = drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined })
  const fillBoth = () => Promise.all(['runs', 'logs'].map((page) => parts.fill('demo', page, { page }, `The ${page} page`)))
  await fillBoth()

  parts.forget('demo', ['runs'])
  await fillBoth()
  parts.forget('demo')
  await fillBoth()

  expect(asked).toEqual(['runs', 'logs', 'runs', 'runs', 'logs'])
})

test("a widget's button keeps working however many other drawings come after it", async () => {
  let pressed = 0
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.widgets.add({ id: 'choice', title: 'Choice', areas: [BelowPrompt], render: () => Button({ key: 'go', label: 'Go', onPress: () => void (pressed += 1) }) })
        mod.widgets.add({ id: 'clock', title: 'Clock', areas: [TurnEnd], render: (_mod, context) => Button({ key: 'turn', label: 'turn' in context ? context.turn.prompt.id : '', onPress: () => undefined }) })
      },
    }),
  )
  await tested.start()
  const drawn = (await tested.fire('cmod.call', { to: 'demo', method: partMethods.draw, input: { widget: 'choice', area: BelowPrompt, columns: 80 }, caller: 'cmod' })) as { readonly value: { readonly draw: number } }
  const turnEnd = (turn: number) => tested.fire('cmod.call', { to: 'demo', method: partMethods.draw, input: { widget: 'clock', area: TurnEnd, columns: 80, turn: { prompt: { id: `p${turn}` } } }, caller: 'cmod' }) as Promise<{ readonly value: { readonly draw: number } }>
  const first = await turnEnd(0)
  for (let turn = 1; turn <= keptDrawInputs; turn += 1) await turnEnd(turn)
  const recent = await turnEnd(keptDrawInputs + 1)

  await tested.fire('cmod.call', { to: 'demo', method: partMethods.press, input: { draw: drawn.value.draw, handler: 0, args: [] }, caller: 'cmod' })
  await tested.fire('cmod.call', { to: 'demo', method: partMethods.press, input: { draw: recent.value.draw, handler: 0, args: [] }, caller: 'cmod' })
  await tested.settle()

  expect(pressed).toBe(1)
  expect(await tested.fire('cmod.call', { to: 'demo', method: partMethods.press, input: { draw: first.value.draw, handler: 0, args: [] }, caller: 'cmod' })).toEqual({ deny: expect.stringContaining('that button drew before the last redraw') } as never)
})

test('a page keeps its last drawing on screen through two redraws that come before the next drawing lands', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  fake.fakes.cmod.call = async () => ({ draw: 1, tree: { $cmodElement: 'Text', props: { children: 'run 7' } } })
  const parts = drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined })
  await parts.fill('demo', 'runs', { page: 'runs' }, 'The runs page')
  fake.fakes.cmod.call = () => new Promise(() => undefined)

  parts.forget('demo')
  void parts.fill('demo', 'runs', { page: 'runs' }, 'The runs page')
  parts.forget('demo')

  expect(parts.element('demo', 'runs', 'demo/runs:', 'The runs page', 'page')).toBeDefined()
})

test('a draw that was still running when its mod changed is dropped, and the next draw asks again', async () => {
  const { fake, widgets, tell } = servedLayout(layout({ dashboard: [{ left: ['demo/branch'], right: [] }] }))
  const answers: ((value: unknown) => void)[] = []
  fake.fakes.cmod.call = (input) => (input.method === partMethods.draw ? new Promise((resolve) => answers.push(resolve)) : Promise.resolve({ widgets: [{ id: 'branch', title: 'Branch', areas: [Dashboard] }], pages: [] }))
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [Dashboard] }])
  await fake.settle()

  widgets.rows(Dashboard, { columns: 80, surface: 'terminal' })
  widgets.update('demo', { redraw: true })
  answers.shift()?.({ draw: 1, tree: { $cmodElement: 'Text', props: { children: 'old' } } })
  await fake.settle()
  widgets.rows(Dashboard, { columns: 80, surface: 'terminal' })

  expect(answers).toHaveLength(1)
})

test('a reload that finds a mod still starting keeps its widgets listed until the mod lists them again, and writes nothing to the Log', async () => {
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  fake.fakes.cmod.call = async ({ method }) => (method === partMethods.draw ? drawnText(1, 'main') : null)
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()
  await widgets.draw(BelowPrompt, elements, atBelow)
  fake.fakes.cmod.call = async () => {
    throw new Error("demo is installing. Try again when it's ready.")
  }

  await widgets.recheck(new Set())
  await fake.settle()

  expect(widgets.widgets().filter((widget) => widget.mod !== 'claude').map((widget) => widget.key)).toEqual(['demo/branch'])
  expect(rowsOf(elements.Box({ children: await widgets.draw(BelowPrompt, elements, atBelow) }), 80).join('\n')).toContain('main')
  expect(fake.shown.debug).toEqual([])
})

test('a reload that turns a mod off drops its widgets, and writes nothing to the Log', async () => {
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch', 'other/count'], right: [] }] }))
  fake.fakes.cmod.call = async ({ method, to }) => (method === partMethods.draw ? drawnText(1, to) : null)
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  tell('other', [{ id: 'count', title: 'Count', areas: [BelowPrompt] }])
  await fake.settle()
  await widgets.draw(BelowPrompt, elements, atBelow)

  await widgets.recheck(new Set(['other']))
  for (let frame = 0; frame < 3; frame += 1) await widgets.draw(BelowPrompt, elements, atBelow)

  expect(widgets.widgets().filter((widget) => widget.mod !== 'claude').map((widget) => widget.key)).toEqual(['demo/branch'])
  expect(fake.shown.debug).toEqual([])
})

const atBelow = { columns: 80, surface: 'terminal' as const }

const drawnText = (draw: number, children: string) => ({ draw, tree: { $cmodElement: 'Text', props: { children } } })

test("a widget whose render returns nothing leaves no warning, because an empty render is its mod's own answer", async () => {
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  let answer: unknown = drawnText(1, 'main')
  fake.fakes.cmod.call = async ({ method }) => (method === partMethods.draw ? answer : null)
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()
  await widgets.draw(BelowPrompt, elements, atBelow)

  answer = { draw: 2, tree: null }
  widgets.update('demo', { changed: ['branch'] })
  await fake.settle()
  await widgets.draw(BelowPrompt, elements, atBelow)

  expect(fake.shown.debug).toEqual([])
})

test('a placed widget whose loaded mod never lists it leaves one unlisted warning however many frames draw it', async () => {
  const { fake, widgets } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  const later: (() => void)[] = []
  fake.fakes.clock.after = (ms, run) => {
    if (ms === neverDrawnMs) later.push(run)
    return { cancel: () => undefined }
  }
  await fake.settle()

  for (let frame = 0; frame < 60; frame += 1) await widgets.draw(BelowPrompt, elements, atBelow)
  for (const run of later.splice(0)) run()

  expect(fake.shown.debug).toEqual(['The widget demo/branch drew nothing in belowPrompt: its mod did not list its widgets: not installed, or still installing'])
})

test('a widget that has never drawn leaves no warning before neverDrawnMs after cmod first asked it to draw, and one warning at it', async () => {
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch'], right: [] }] }))
  const later: (() => void)[] = []
  fake.fakes.clock.after = (ms, run) => {
    if (ms === neverDrawnMs) later.push(run)
    return { cancel: () => undefined }
  }
  fake.fakes.cmod.call = async ({ method }) => {
    if (method === partMethods.draw) throw new Error("demo is installing. Try again when it's ready.")
    return null
  }
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  await fake.settle()
  await widgets.draw(BelowPrompt, elements, atBelow)
  await fake.settle()
  await widgets.draw(BelowPrompt, elements, atBelow)
  const before = [...fake.shown.debug]

  for (const run of later.splice(0)) run()

  expect([before, fake.shown.debug]).toEqual([[], ['The Branch widget of demo drew nothing in belowPrompt: its mod was still installing when cmod asked it to draw']])
})

test('a row with one hung widget draws its other widgets at once, and writes nothing to the Log', async () => {
  const { fake, widgets, tell } = servedLayout(layout({ belowPrompt: [{ left: ['demo/branch', 'fast/clock'], right: [] }] }))
  const hung: ((value: unknown) => void)[] = []
  fake.fakes.cmod.call = ({ method, to }) => (method !== partMethods.draw ? Promise.resolve(null) : to === 'demo' ? new Promise((resolve) => hung.push(resolve)) : Promise.resolve(drawnText(1, '12:00')))
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [BelowPrompt] }])
  tell('fast', [{ id: 'clock', title: 'Clock', areas: [BelowPrompt] }])
  await fake.settle()

  const first = await widgets.draw(BelowPrompt, elements, atBelow)
  await fake.settle()
  const second = await widgets.draw(BelowPrompt, elements, atBelow)

  expect(hung).toHaveLength(1)
  expect(rowsOf(elements.Box({ children: first }), 80).join('\n')).not.toContain('12:00')
  expect(rowsOf(elements.Box({ children: second }), 80).join('\n')).toContain('12:00')
  expect(fake.calls.filter(({ call }) => call === 'ui.invalidate').length).toBeGreaterThan(0)
  expect(fake.shown.debug).toEqual([])
})

test('the Dashboard redraws once each widget lands, so one hung widget holds no other widget', async () => {
  const redrawn: PartsRedrawn[] = []
  const { fake, widgets, tell } = servedLayout(layout({ dashboard: [{ left: ['demo/branch', 'fast/clock'], right: [] }] }), async (parts) => void redrawn.push(parts))
  fake.fakes.cmod.call = ({ method, to }) => (method !== partMethods.draw ? Promise.resolve(null) : to === 'demo' ? new Promise(() => undefined) : Promise.resolve(drawnText(1, '12:00')))
  tell('demo', [{ id: 'branch', title: 'Branch', areas: [Dashboard] }])
  tell('fast', [{ id: 'clock', title: 'Clock', areas: [Dashboard] }])
  await fake.settle()

  widgets.rows(Dashboard, { columns: 80, surface: 'terminal' })
  await fake.settle()

  expect(redrawn.length).toBeGreaterThan(0)
  expect(JSON.stringify(elementData(widgets.rows(Dashboard, { columns: 80, surface: 'terminal' }), () => 0))).toContain('12:00')
})

test('a mod whose draws go unanswered, as one that failed to build, keeps its last drawing, writes one Log entry, asks Claude Code for no redraw, and draws fresh at the first frame it answers', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  const reported: string[] = []
  let answer: () => unknown = () => ({ draw: 1, tree: { $cmodElement: 'Text', props: { children: 'main' } } })
  fake.fakes.cmod.call = async () => answer()
  const parts = drawnParts({ claude: fake.claude, report: (id) => void reported.push(id), press: () => undefined })
  const shown = () => JSON.stringify(elementData(parts.element('demo', 'branch', 'demo/branch:', 'The branch widget', 'widget:demo/branch') ?? null, () => 0))
  await parts.fill('demo', 'branch', { widget: 'branch' }, 'The branch widget')

  parts.forget('demo', ['branch'])
  answer = () => {
    throw new Error('demo did not answer in time, so Claude Code went on without it.')
  }
  for (let frame = 0; frame < 5; frame += 1) await parts.fill('demo', 'branch', { widget: 'branch' }, 'The branch widget')
  const whileFailing = shown()
  const redraws = fake.calls.filter(({ call }) => call === 'ui.invalidate').length
  answer = () => ({ draw: 2, tree: { $cmodElement: 'Text', props: { children: 'release' } } })
  await parts.fill('demo', 'branch', { widget: 'branch' }, 'The branch widget')

  expect([whileFailing.includes('main'), reported, redraws]).toEqual([true, ['draw:demo'], 0])
  expect(shown()).toContain('release')
})

test('the dashboard stops asking for a redraw when a widget placed there has no running mod', async () => {
  const { fake, widgets } = servedLayout(layout({ dashboard: [{ left: ['gone/status'], right: [] }] }))
  await fake.settle()
  const start = fake.calls.length

  widgets.rows(Dashboard, { columns: 80, surface: 'terminal' })
  widgets.rows(Dashboard, { columns: 80, surface: 'terminal' })
  await fake.settle()

  expect(fake.calls.slice(start).filter(({ call }) => call === 'ui.invalidate')).toEqual([])
})

test('a widget draws on the dashboard only once the person moves it there', async () => {
  const branch: PlacedWidget = { key: 'demo/branch', mod: 'demo', title: 'branch', areas: [BelowPrompt, Dashboard] }
  const start: WidgetLayout = { ...layoutOf({}), areas: { ...layoutOf({}).areas, belowPrompt: [{ left: ['demo/branch'], right: [] }] } }

  const down = moved(moved(moved(start, branch, 'down'), branch, 'down'), branch, 'down')

  expect(down.areas.belowPrompt).toEqual([])
  expect(down.areas.dashboard).toEqual([{ left: ['demo/branch'], right: [] }])
  expect(moved(down, branch, 'up').areas.belowPrompt).toEqual([{ left: ['demo/branch'], right: [] }])
})

test('moving a widget left and right walks it across its row, and down gives it its own row', () => {
  const dirty: PlacedWidget = { key: 'demo/dirty', mod: 'demo', title: 'dirty', areas: [BelowPrompt] }
  const start: WidgetLayout = { ...layoutOf({}), areas: { ...layoutOf({}).areas, belowPrompt: [{ left: ['demo/branch', 'demo/dirty'], right: ['demo/ahead'] }] } }

  expect(moved(start, dirty, 'left').areas.belowPrompt).toEqual([{ left: ['demo/dirty', 'demo/branch'], right: ['demo/ahead'] }])
  expect(moved(start, dirty, 'right').areas.belowPrompt).toEqual([{ left: ['demo/branch'], right: ['demo/dirty', 'demo/ahead'] }])
  expect(moved(start, dirty, 'down').areas.belowPrompt).toEqual([{ left: ['demo/branch'], right: ['demo/ahead'] }, { left: ['demo/dirty'], right: [] }])
  expect(moved(start, dirty, 'up')).toBe(start)
  const newer = layoutOf({ areas: { belowPrompt: [{ left: ['demo/branch'], right: [] }, { left: ['demo/dirty'], right: [], center: ['other/count'] }] } })
  expect(moved(newer, dirty, 'up').areas.belowPrompt).toEqual([{ left: ['demo/branch', 'demo/dirty'], right: [] }, { left: [], right: [], center: ['other/count'] }] as never)
  expect(toggled(toggled(start, 'demo/dirty'), 'demo/dirty').hidden).toEqual([])
})

test('a drawing sends each handler as the number its caller gives it', () => {
  const given: unknown[] = []
  const rerun = () => undefined

  const data = elementData(Button({ key: 'rerun', label: 'Run again', onPress: rerun }), (run) => given.push(run) + 40)

  expect(data).toEqual({ $cmodElement: 'Button', props: { key: 'rerun', label: 'Run again', onPress: { $cmodHandler: 41 } } })
  expect(given).toEqual([rerun])
})

test('a widget sends the cmod plugin only text, numbers, plain objects, and the elements cmod knows', () => {
  const numberOf = () => 0

  expect(elementData(Text({ children: 'main' }), numberOf)).toEqual({ $cmodElement: 'Text', props: { children: 'main' } })
  expect(() => elementData(new Map(), numberOf)).toThrow('a widget draws only the elements of ui/elements.js and ui/components.js, text, numbers, and plain objects.')
  expect(() => elementOf({ $cmodElement: 'Script', props: {} }, 'demo/branch:', () => {})).toThrow('a widget drew Script, which is not an element of ui/elements.js or ui/components.js.')
})

test("a widget that drew nothing draws again when the state it read changes, and settle waits for the change the mod holds in its gap between tells, as React's act() flushes scheduled work", async () => {
  const shown = testMod(
    defineMod({
      name: 'shown',
      state: { memory: { shown: null as string | null } },
      setup(mod) {
        mod.widgets.add({ id: 'shown', title: 'Shown', areas: [BelowPrompt], render: (each) => (each.state.memory.shown === null ? undefined : <Text>{each.state.memory.shown}</Text>) })
      },
    }),
  )
  await shown.start()
  const drawn: string[][] = []

  for (const value of ['one', null, 'two', 'three']) {
    shown.state.memory.shown = value
    await shown.settle()
    drawn.push(await shown.lines(BelowPrompt))
  }

  expect(drawn).toEqual([['one'], [], ['two'], ['three']])
})

test("a widget whose draw went unanswered keeps its last drawing and asks its mod again at the next frame, as a cache revalidates a stale entry after stale-if-error", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/test/cmod' })
  let progress = 'none'
  let isAnswering = true
  fake.fakes.cmod.call = async () => {
    if (!isAnswering) throw new Error('demo did not answer in time, so Claude Code went on without it.')
    return { draw: 1, tree: { $cmodElement: 'Text', props: { children: progress } } }
  }
  const parts = drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined })
  const shown = () => JSON.stringify(elementData(parts.element('demo', 'progress', 'demo/progress:', 'The progress widget', 'widget:demo/progress') ?? null, () => 0))
  await parts.fill('demo', 'progress', { widget: 'progress' }, 'The progress widget')

  progress = 'step 2'
  parts.forget('demo', ['progress'])
  isAnswering = false
  await parts.fill('demo', 'progress', { widget: 'progress' }, 'The progress widget')
  const whileUnanswered = shown()
  isAnswering = true
  await parts.fill('demo', 'progress', { widget: 'progress' }, 'The progress widget')

  expect(whileUnanswered).toContain('none')
  expect(shown()).toContain('step 2')
})
