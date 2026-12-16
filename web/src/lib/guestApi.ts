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

export interface RecommendationItem {
  id: string
  reasons: string[]
  score: number
}

export interface ExcludedItem {
  id: string
  reason: string
}

export interface MenuResponse {
  version: number
  updatedAt: string
  items: MenuItem[]
}

export interface RecommendationResult {
  version: number
  items: RecommendationItem[]
  excluded: ExcludedItem[]
  noMatch: boolean
  noMatchReason?: string
}

export interface RecommendationRequest {
  tableId: string
  profile: GuestProfile
  stage: Stage
  selectedMainId?: string
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })

  if (!response.ok) {
    let message = `Ошибка запроса (${response.status})`
    try {
      const data = (await response.json()) as { error?: string }
      if (data.error) message = data.error
    } catch {
      // Ответ не JSON — оставляем общий текст ошибки.
    }
    throw new Error(message)
  }

  return (await response.json()) as T
}

export function fetchMenu(tableId: string): Promise<MenuResponse> {
  return request<MenuResponse>(
    `/api/menu?tableId=${encodeURIComponent(tableId)}`,
  )
}

export function fetchRecommendations(
  payload: RecommendationRequest,
): Promise<RecommendationResult> {
  return request<RecommendationResult>('/api/recommend', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
