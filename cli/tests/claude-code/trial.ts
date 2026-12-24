import { existsSync, realpathSync } from 'node:fs'
import { mkdir, symlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { home } from '../../src/files.js'
import { configRoot, keepSettings, keptSettings } from '../../src/settings.js'

// What the test adapter keeps of the person's own Claude Code for a trial, as a real adapter does: the login and the
// settings that say how the model is reached, copied into the home this program runs in. The own home is the folder
// that holds `settingsFrom`, which both the test homes and CLAUDE_CONFIG_DIR place beside the person's files.
export async function keepLogin(settingsFrom: string): Promise<Record<string, string>> {
  if (existsSync(configRoot()) && realpathSync(configRoot()) === realpathSync(settingsFrom)) return {}
  const ownHome = dirname(settingsFrom)
  const trial = { HOME: process.env['HOME'], CLAUDE_CONFIG_DIR: process.env['CLAUDE_CONFIG_DIR'] }
  const isDefault = join(ownHome, '.claude') === settingsFrom
  process.env['HOME'] = ownHome
  if (isDefault) delete process.env['CLAUDE_CONFIG_DIR']
  else process.env['CLAUDE_CONFIG_DIR'] = settingsFrom
  const kept = await keptSettings().finally(() => {
    process.env['HOME'] = trial.HOME
    if (trial.CLAUDE_CONFIG_DIR === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = trial.CLAUDE_CONFIG_DIR
  })
  await keepSettings(kept)
  const keychains = join(ownHome, 'Library/Keychains')
  const linked = join(home(), 'Library/Keychains')
  if (existsSync(keychains) && !existsSync(linked)) {
    await mkdir(join(home(), 'Library'), { recursive: true })
    await symlink(keychains, linked)
  }
  const profiles = join(ownHome, '.config/anthropic')
  return {
    ...(process.platform === 'darwin' && isDefault ? {} : { CLAUDE_SECURESTORAGE_CONFIG_DIR: settingsFrom }),
    ...(existsSync(profiles) ? { ANTHROPIC_CONFIG_DIR: profiles } : {}),
  }
}
