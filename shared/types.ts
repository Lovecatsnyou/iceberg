export type Stage = 'before_order' | 'after_main' | 'before_dessert'

export type MenuCategory =
  | 'snack'
  | 'main'
  | 'side'
  | 'dessert'
  | 'drink'
  | 'wine'

export interface MenuItem {
  id: string
  name: string
  category: MenuCategory
  price: number
  ingredients: string[]
  allergens: string[]
  allergensVerified: boolean
  tasteTags: string[]
  pairingTags: string[]
  alcohol: boolean
  available: boolean
}

export interface GuestProfile {
  budget: number
  tastes: string[]
  allergies: string[]
  restrictions: string[]
  adult: boolean
  optOut: boolean
}

export interface Rules {
  maxRecommendations: 1 | 2 | 3
  allowAlcohol: boolean
}

export interface RecommendInput {
  profile: GuestProfile
  menu: MenuItem[]
  stage: Stage
  selectedMainId?: string
  rules: Rules
}

export interface ScoredItem {
  id: string
  reasons: string[]
  score: number
}

export interface ExcludedItem {
  id: string
  reason: string
}

export interface RecommendResult {
  items: ScoredItem[]
  excluded: ExcludedItem[]
  noMatch: boolean
  noMatchReason?: string
}
