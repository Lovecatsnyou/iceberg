import { readFileSync } from 'node:fs'
import type { MenuItem, Rules } from '../../shared/types'

export type { MenuItem, Rules }

export function createStore(
  items: MenuItem[] = JSON.parse(readFileSync(
    process.env.MENU_PATH || new URL('../../data/menu.json', import.meta.url), 'utf8')),
  rules: Rules = { maxRecommendations: 3, allowAlcohol: true }
) {
  if (!Array.isArray(items)) throw new Error('Ожидался массив позиций меню')
  const state = structuredClone({ items, rules, version: 1, updatedAt: new Date().toISOString() })
  function revision() {
    return { version: state.version, updatedAt: state.updatedAt }
  }
  function commit() {
    state.version++
    state.updatedAt = new Date().toISOString()
    return revision()
  }
  return { state, revision, commit }
}
