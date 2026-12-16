import { readFileSync } from 'node:fs'

// Transport contract for standalone builds before shared/types.ts is delivered.
export interface MenuItem {
  id: string
  name: string
  category: 'snack' | 'main' | 'side' | 'dessert' | 'drink' | 'wine'
  price: number
  ingredients: string[]
  allergens: string[]
  allergensVerified: boolean
  tasteTags: string[]
  pairingTags: string[]
  alcohol: boolean
  available: boolean
}

export interface Rules {
  maxRecommendations: 1 | 2 | 3
  allowAlcohol: boolean
}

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
