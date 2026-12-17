import type {
  ExcludedItem,
  GuestProfile,
  MenuCategory,
  MenuItem,
  RecommendInput,
  RecommendResult,
  ScoredItem,
  Stage,
} from './types'

const STAGE_CATEGORIES: Record<Stage, MenuCategory[]> = {
  before_order: ['snack', 'drink', 'wine'],
  after_main: ['side', 'drink', 'wine'],
  before_dessert: ['dessert', 'drink', 'wine'],
}

type ExclusionCode =
  | 'unavailable'
  | 'stage'
  | 'alcohol'
  | 'allergy'
  | 'restriction'
  | 'budget'
  | 'pairing'

const EXCLUSION_LABELS: Record<ExclusionCode, string> = {
  unavailable: 'нет в наличии',
  stage: 'не подходит к этапу',
  alcohol: 'алкоголь недоступен',
  allergy: 'аллергии',
  restriction: 'ограничения',
  budget: 'бюджет',
  pairing: 'сочетаемость с основным блюдом',
}

type InternalExclusion = ExcludedItem & { code: ExclusionCode }

const TASTE_ALIASES: Record<string, string> = {
  'мясное': 'мясо',
  'рыбное': 'рыба',
  'морское': 'рыба',
  'овощное': 'овощи',
  'сырное': 'сыр',
  'сладкий': 'сладкое',
  'сухой': 'сухое',
  'кислый': 'кислое',
  'легкий': 'легкое',
  'насыщенный': 'насыщенное',
  'пряный': 'пряное',
  'терпкий': 'терпкое',
  'сливочный': 'сливочное',
  'соленый': 'соленое',
}

const MEAT_FISH_INGREDIENTS = [
  'говядина',
  'свинина',
  'курица',
  'индейка',
  'утка',
  'телятина',
  'баранина',
  'бекон',
  'ветчина',
  'колбаса',
  'сосиски',
  'рыба',
  'лосось',
  'тунец',
  'креветки',
  'морепродукты',
  'мидии',
  'палтус',
  'треска',
]

const ANIMAL_PRODUCT_INGREDIENTS = [
  'молоко',
  'сливки',
  'сыр',
  'творог',
  'сметана',
  'кефир',
  'йогурт',
  'маскарпоне',
  'сливочное масло',
  'яйцо',
  'яйца',
  'мёд',
  'желатин',
]

const DAIRY_INGREDIENTS = [
  'молоко',
  'сливки',
  'сыр',
  'творог',
  'сметана',
  'кефир',
  'йогурт',
  'маскарпоне',
  'сливочное масло',
]

const GLUTEN_INGREDIENTS = [
  'хлеб',
  'паста',
  'мука',
  'печенье',
  'лепёшка',
  'сухари',
  'булгур',
  'кускус',
  'тесто',
]

type RestrictionKind =
  | 'vegetarian'
  | 'vegan'
  | 'glutenFree'
  | 'lactoseFree'
  | 'noAlcohol'

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/ё/g, 'е')
}

function canonicalTaste(value: string): string {
  const normalized = normalize(value)
  return TASTE_ALIASES[normalized] ?? normalized
}

function matchesAny(value: string, targets: string[]): boolean {
  const normalizedValue = normalize(value)
  if (!normalizedValue) return false

  return targets.some((target) => {
    const normalizedTarget = normalize(target)
    if (!normalizedTarget) return false
    return (
      normalizedValue === normalizedTarget ||
      normalizedValue.includes(normalizedTarget) ||
      normalizedTarget.includes(normalizedValue)
    )
  })
}

function hasExactTag(tags: string[], tag: string): boolean {
  const target = normalize(tag)
  return tags.some((itemTag) => normalize(itemTag) === target)
}

function hasTaste(item: MenuItem, taste: string): boolean {
  const target = canonicalTaste(taste)
  return item.tasteTags.some((itemTaste) => canonicalTaste(itemTaste) === target)
}

function hasAllergen(item: MenuItem, allergen: string): boolean {
  return item.allergens.some((itemAllergen) => matchesAny(itemAllergen, [allergen]))
}

function hasAnyIngredient(item: MenuItem, ingredients: string[]): boolean {
  return item.ingredients.some((ingredient) =>
    matchesAny(ingredient, ingredients),
  )
}

function classifyRestriction(value: string): RestrictionKind | null {
  const normalized = normalize(value)

  if (normalized.includes('веган') || normalized.includes('vegan')) {
    return 'vegan'
  }
  if (
    normalized.includes('вегетариан') ||
    normalized.includes('vegetarian')
  ) {
    return 'vegetarian'
  }
  if (normalized.includes('глютен') || normalized.includes('gluten')) {
    return 'glutenFree'
  }
  if (normalized.includes('лактоз') || normalized.includes('lactose')) {
    return 'lactoseFree'
  }
  if (
    normalized.includes('без алкогол') ||
    normalized.includes('безалкоголь') ||
    normalized.includes('no alcohol')
  ) {
    return 'noAlcohol'
  }

  return null
}

function isStageSuitable(item: MenuItem, stage: Stage): boolean {
  if (!STAGE_CATEGORIES[stage].includes(item.category)) return false

  // Перед десертом вино предлагаем только десертное.
  if (
    stage === 'before_dessert' &&
    item.category === 'wine' &&
    !hasExactTag(item.pairingTags, 'десерт')
  ) {
    return false
  }

  return true
}

function isPairingCompatible(item: MenuItem, main: MenuItem): boolean {
  if (main.pairingTags.length === 0) return true

  const mainTags = new Set(main.pairingTags.map(normalize))
  return item.pairingTags.some((tag) => {
    const normalizedTag = normalize(tag)
    return normalizedTag === 'универсальное' || mainTags.has(normalizedTag)
  })
}

function getAllergyIssue(
  item: MenuItem,
  allergies: string[],
): string | null {
  if (allergies.length === 0) return null

  if (!item.allergensVerified) {
    return 'состав не подтверждён при указанной аллергии'
  }

  const matched = item.allergens.filter((allergen) =>
    allergies.some((allergy) => matchesAny(allergen, [allergy])),
  )

  if (matched.length > 0) {
    return `содержит аллерген: ${matched.join(', ')}`
  }

  return null
}

function getRestrictionIssue(
  item: MenuItem,
  restrictions: string[],
): string | null {
  for (const restriction of restrictions) {
    const kind = classifyRestriction(restriction)
    if (!kind) continue

    if (kind === 'noAlcohol' && item.alcohol) {
      return `не подходит под ограничение: ${restriction}`
    }

    if (
      kind === 'vegetarian' &&
      (item.ingredients.length === 0 ||
        hasAnyIngredient(item, MEAT_FISH_INGREDIENTS))
    ) {
      return `не подходит под ограничение: ${restriction}`
    }

    if (
      kind === 'vegan' &&
      (item.ingredients.length === 0 ||
        hasAnyIngredient(item, [
          ...MEAT_FISH_INGREDIENTS,
          ...ANIMAL_PRODUCT_INGREDIENTS,
        ]))
    ) {
      return `не подходит под ограничение: ${restriction}`
    }

    if (kind === 'glutenFree') {
      if (!item.allergensVerified) {
        return `состав не подтверждён для ограничения: ${restriction}`
      }
      if (
        hasAllergen(item, 'глютен') ||
        hasAnyIngredient(item, GLUTEN_INGREDIENTS)
      ) {
        return `не подходит под ограничение: ${restriction}`
      }
    }

    if (kind === 'lactoseFree') {
      if (!item.allergensVerified) {
        return `состав не подтверждён для ограничения: ${restriction}`
      }
      if (
        hasAllergen(item, 'лактоза') ||
        hasAllergen(item, 'молоко') ||
        hasAnyIngredient(item, DAIRY_INGREDIENTS)
      ) {
        return `не подходит под ограничение: ${restriction}`
      }
    }
  }

  return null
}

function normalizeMaxRecommendations(value: unknown): 1 | 2 | 3 {
  return value === 1 || value === 2 || value === 3 ? value : 3
}

function buildNoMatchReason(excluded: InternalExclusion[]): string {
  if (excluded.length === 0) {
    return 'В меню нет подходящих позиций для этого этапа'
  }

  const counts = new Map<ExclusionCode, number>()
  for (const { code } of excluded) {
    counts.set(code, (counts.get(code) ?? 0) + 1)
  }

  const parts = [...counts.entries()]
    .sort(
      ([codeA, countA], [codeB, countB]) =>
        countB - countA ||
        EXCLUSION_LABELS[codeA].localeCompare(EXCLUSION_LABELS[codeB]),
    )
    .slice(0, 3)
    .map(([code, count]) => `${EXCLUSION_LABELS[code]} — ${count}`)

  return `Не удалось подобрать: ${parts.join('; ')}.`
}

function scoreRecommendation(
  item: MenuItem,
  profile: GuestProfile,
  stage: Stage,
  main?: MenuItem,
): { score: number; reasons: string[] } {
  const reasons: string[] = []
  let score = 0

  const tastes = profile.tastes ?? []
  const matchedTastes = tastes.filter((taste) => hasTaste(item, taste))
  if (matchedTastes.length > 0) {
    score += 2 * matchedTastes.length
    reasons.push(`совпадает с вашим вкусом: ${matchedTastes.join(', ')}`)
  }

  if (stage === 'after_main' && main) {
    const mainTags = new Set(main.pairingTags.map(normalize))
    const sharedPairingTags = item.pairingTags.filter((tag) =>
      mainTags.has(normalize(tag)),
    ).length
    const pairingBonus =
      mainTags.size === 0 ? 0 : Math.min(sharedPairingTags, 2) * 0.5
    score += 3 + pairingBonus
    reasons.push(`подходит к «${main.name}»`)
  }

  if (stage === 'before_order' && hasExactTag(item.pairingTags, 'аперитив')) {
    score += 1.5
    reasons.push('хорошо подходит для начала заказа')
  }

  if (stage === 'before_dessert') {
    if (item.category === 'dessert') {
      score += 3
      reasons.push('подходит к десерту')
    } else if (hasExactTag(item.pairingTags, 'десерт')) {
      score += 1.5
      reasons.push('подходит к десерту')
    }
  }

  reasons.push('в наличии')

  if ((profile.allergies ?? []).length > 0) {
    reasons.push('не содержит ваших аллергенов')
  }

  if ((profile.restrictions ?? []).length > 0) {
    reasons.push(
      `соответствует ограничениям: ${(profile.restrictions ?? []).join(', ')}`,
    )
  }

  const budget = Number.isFinite(profile.budget)
    ? Math.max(0, profile.budget)
    : Number.POSITIVE_INFINITY

  if (Number.isFinite(budget) && budget > 0) {
    const budgetFit = Math.max(0, Math.min(1, 1 - item.price / budget))
    score += budgetFit * 0.5
  }

  reasons.push(
    `вписывается в бюджет: ${item.price} ₽ из ${Number.isFinite(budget) ? budget : profile.budget} ₽`,
  )

  return {
    score: Math.round(score * 100) / 100,
    reasons,
  }
}

export function recommend(input: RecommendInput): RecommendResult {
  const { profile, menu, stage, selectedMainId } = input

  if (profile.optOut) {
    return { items: [], excluded: [], noMatch: false }
  }

  const knownRestrictions = ['вегетарианское','веганское','без глютена','без лактозы','без алкоголя','vegan','vegetarian','gluten free','lactose free','no alcohol']
  const knownAllergies = ['орехи','молоко','лактоза','глютен','рыба','морепродукты','сульфиты','кунжут','яйцо']
  if (profile.restrictions.some(x=>!knownRestrictions.includes(normalize(x))) ||
      profile.allergies.some(x=>!knownAllergies.includes(normalize(x)))) {
    return {items:[], excluded:[], noMatch:true, noMatchReason:'Не можем проверить ограничение. Обратитесь к официанту.'}
  }

  const categories = STAGE_CATEGORIES[stage]
  if (!categories) {
    return {
      items: [],
      excluded: [],
      noMatch: true,
      noMatchReason: 'Неизвестный этап заказа',
    }
  }

  let main: MenuItem | undefined
  if (stage === 'after_main') {
    if (!selectedMainId) {
      return {
        items: [],
        excluded: [],
        noMatch: true,
        noMatchReason: 'Не выбрано основное блюдо',
      }
    }

    main = menu.find(
      (item) => item.id === selectedMainId && item.category === 'main',
    )
    if (!main) {
      return {
        items: [],
        excluded: [],
        noMatch: true,
        noMatchReason: 'Основное блюдо не найдено в меню',
      }
    }
  }

  const allowAlcohol = input.rules?.allowAlcohol !== false
  const maxRecommendations = normalizeMaxRecommendations(
    input.rules?.maxRecommendations,
  )
  const allergies = profile.allergies ?? []
  const restrictions = profile.restrictions ?? []
  const budget = Number.isFinite(profile.budget)
    ? Math.max(0, profile.budget)
    : Number.POSITIVE_INFINITY

  const excluded: InternalExclusion[] = []
  const recommendations: Array<{
    item: MenuItem
    index: number
    score: number
    reasons: string[]
  }> = []

  for (const [index, item] of menu.entries()) {
    if (!categories.includes(item.category)) continue

    if (!isStageSuitable(item, stage)) {
      excluded.push({
        id: item.id,
        reason: 'не подходит к этапу заказа',
        code: 'stage',
      })
      continue
    }

    if (!item.available) {
      excluded.push({
        id: item.id,
        reason: 'нет в наличии (стоп-лист)',
        code: 'unavailable',
      })
      continue
    }

    if (item.alcohol) {
      if (!allowAlcohol) {
        excluded.push({
          id: item.id,
          reason: 'алкоголь отключён рестораном',
          code: 'alcohol',
        })
        continue
      }
      if (!profile.adult) {
        excluded.push({
          id: item.id,
          reason: 'алкоголь доступен только совершеннолетним',
          code: 'alcohol',
        })
        continue
      }
    }

    const allergyIssue = getAllergyIssue(item, allergies)
    if (allergyIssue) {
      excluded.push({
        id: item.id,
        reason: allergyIssue,
        code: 'allergy',
      })
      continue
    }

    const restrictionIssue = getRestrictionIssue(item, restrictions)
    if (restrictionIssue) {
      excluded.push({
        id: item.id,
        reason: restrictionIssue,
        code: 'restriction',
      })
      continue
    }

    if (item.price > budget) {
      excluded.push({
        id: item.id,
        reason: `не вписывается в бюджет: ${item.price} ₽ при бюджете ${profile.budget} ₽`,
        code: 'budget',
      })
      continue
    }

    if (stage === 'after_main' && main && !isPairingCompatible(item, main)) {
      excluded.push({
        id: item.id,
        reason: 'не сочетается с выбранным основным блюдом',
        code: 'pairing',
      })
      continue
    }

    const evaluated = scoreRecommendation(item, profile, stage, main)
    recommendations.push({
      item,
      index,
      score: evaluated.score,
      reasons: evaluated.reasons,
    })
  }

  recommendations.sort(
    (left, right) => right.score - left.score || left.index - right.index,
  )

  const top = recommendations.slice(0, maxRecommendations)
  const items: ScoredItem[] = top.map(({ item, reasons, score }) => ({
    id: item.id,
    reasons,
    score,
  }))

  const publicExcluded: ExcludedItem[] = excluded.map(({ id, reason }) => ({
    id,
    reason,
  }))

  if (items.length === 0) {
    return {
      items,
      excluded: publicExcluded,
      noMatch: true,
      noMatchReason: buildNoMatchReason(excluded),
    }
  }

  return {
    items,
    excluded: publicExcluded,
    noMatch: false,
  }
}
