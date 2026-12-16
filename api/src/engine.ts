import { existsSync } from 'node:fs'
import type {
  GuestProfile,
  RecommendInput,
  RecommendResult,
  Stage,
} from '../../shared/types'

export type Selection = {
  profile: GuestProfile
  stage: Stage
  selectedMainId?: string
}

export type Recommend = (input: RecommendInput) => RecommendResult

const moduleUrl = new URL('../../shared/recommend.ts', import.meta.url)
export async function loadEngine(): Promise<Recommend | undefined> {
  if (!existsSync(moduleUrl)) return undefined
  const engine = await import(moduleUrl.href)
  if (typeof engine.recommend !== 'function') throw new Error('Нет экспорта recommend')
  return engine.recommend
}
