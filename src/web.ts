import type { Program } from '../node_modules/@cmodjs/core/jobs/program.js'
import { sessions, type Mod } from '../node_modules/@cmodjs/core/mod.js'
import { parseWebUi, webPath } from '../node_modules/@cmodjs/core/records.js'
import { engineOf } from '../node_modules/@cmodjs/core/runtime/engine.js'
import { cmodError } from '../node_modules/@cmodjs/core/runtime/programs.js'
import { Button } from '../node_modules/@cmodjs/core/ui/elements.js'
import { formatExit } from '../node_modules/@cmodjs/core/utils/text.js'
import { readJson, refreshPreferences, storeOf, writePreference, type SettingsState } from './settings.js'

export function webUi<State extends SettingsState>(mod: Mod<State>, server: Program) {
  const { claude, report } = engineOf(mod)
  const homeReadEveryMs = 2000
  let home: string | undefined
  let homeReadAt = Number.NEGATIVE_INFINITY
  let isReadingHome = false

  const readHome = async () => {
    if (isReadingHome) return
    isReadingHome = true
    try {
      const at = await claude.clock.now()
      if (at - homeReadAt < homeReadEveryMs) return
      homeReadAt = at
      const path = webPath(await storeOf(mod))
      const saved = parseWebUi(await readJson(path), path)
      const next = saved === undefined ? undefined : `http://127.0.0.1:${saved.port}/`
      if (next === home) return
      home = next
      claude.ui.invalidate('ui.render')
    } catch (error) {
      report({ id: 'web:home', message: 'Could not read where the browser app runs', error })
    } finally {
      isReadingHome = false
    }
  }

  const browserUrl = (name: string, id: string) => {
    void readHome()
    return home === undefined ? undefined : `${home}?${new URLSearchParams({ session: sessions.current.id, view: `${name}/${id}` })}`
  }

  const openInBrowser = async () => {
    try {
      await refreshPreferences(mod)
      if (!mod.state.memory.preferences.servesWebUi) {
        await writePreference(mod, 'servesWebUi', true)
        await refreshPreferences(mod)
      }
      await server.ready()
      const { exitCode, stdout, stderr } = await claude.process.run(['cmod', 'web'])
      const home = stdout.trim().split('\n')[0] ?? ''
      const address = Button({ plain: true, key: 'web:address', href: home, label: home })
      if (exitCode === 0) mod.toast.success('The browser app is open', { description: address })
      else if (home !== '') mod.toast.info('Open this address in your browser', { description: address, duration: Number.POSITIVE_INFINITY })
      else report({ id: 'web:open', message: 'Could not open the browser app', description: `cmod web ${formatExit(exitCode, cmodError(stderr, 'web'))}`, isCritical: true })
    } catch (error) {
      report({ id: 'web:open', message: 'Could not open the browser app', error, isCritical: true })
    }
  }

  return {
    browserUrl,
    openInBrowser: () => new Promise<void>((resolve) => void claude.clock.after(0, () => void openInBrowser().then(resolve))),
  }
}
