import { existsSync } from 'node:fs'
import type { MenuItem, Rules } from './store'

export interface Selection {
  profile: {
    budget: number
    tastes: string[]
    allergies: string[]
    restrictions: string[]
    adult: boolean
    optOut: boolean
  }
  stage: 'before_order' | 'after_main' | 'before_dessert'
  selectedMainId?: string
}

export type Recommend = (input: Selection & { menu: MenuItem[], rules: Rules }) => {
  items: { id: string, reasons: string[], score: number }[]
  excluded: { id: string, reason: string }[]
  noMatch: boolean
  noMatchReason?: string
}

const moduleUrl = new URL('../../shared/recommend.ts', import.meta.url)
export async function loadEngine(): Promise<Recommend | undefined> {
  if (!existsSync(moduleUrl)) return undefined
  const engine = await import(moduleUrl.href)
  if (typeof engine.recommend !== 'function') throw new Error('Нет экспорта recommend')
  return engine.recommend
}
