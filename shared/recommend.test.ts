import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { recommend } from './recommend'
import type {
  GuestProfile,
  MenuItem,
  RecommendResult,
  Rules,
  Stage,
} from './types'

const menu: MenuItem[] = JSON.parse(
  readFileSync(new URL('../data/menu.json', import.meta.url), 'utf8'),
)

const DEFAULT_RULES: Rules = {
  maxRecommendations: 3,
  allowAlcohol: true,
}

const BASE_PROFILE: GuestProfile = {
  budget: 800,
  tastes: [],
  allergies: [],
  restrictions: [],
  adult: true,
  optOut: false,
}

const byId = new Map(menu.map((item) => [item.id, item]))

function itemById(id: string): MenuItem {
  const item = byId.get(id)
  if (!item) throw new Error(`Неизвестная позиция меню: ${id}`)
  return item
}

function run(
  overrides: Partial<GuestProfile> = {},
  stage: Stage = 'before_order',
  options: { selectedMainId?: string; rules?: Rules } = {},
): RecommendResult {
  return recommend({
    profile: { ...BASE_PROFILE, ...overrides },
    menu,
    stage,
    selectedMainId: options.selectedMainId,
    rules: options.rules ?? DEFAULT_RULES,
  })
}

function ids(result: RecommendResult): string[] {
  return result.items.map((item) => item.id)
}

function excludedIds(result: RecommendResult): string[] {
  return result.excluded.map((item) => item.id)
}

describe('учебное меню', () => {
  it('содержит 25–35 позиций с уникальными id', () => {
    expect(menu.length).toBeGreaterThanOrEqual(25)
    expect(menu.length).toBeLessThanOrEqual(35)
    expect(new Set(menu.map((item) => item.id)).size).toBe(menu.length)
  })

  it('содержит проблемные позиции для сценариев проверки', () => {
    expect(itemById('shrimp').available).toBe(false)
    expect(itemById('tiramisu').allergensVerified).toBe(false)
    expect(itemById('brownie').allergens).toContain('орехи')
    expect(itemById('bordeaux').alcohol).toBe(true)
    expect(itemById('champagne').price).toBeGreaterThan(600)
  })
})

describe('этап «до заказа»', () => {
  it('возвращает 1–3 доступные позиции в рамках бюджета и без алкоголя для несовершеннолетнего', () => {
    const result = run({ adult: false, budget: 500 }, 'before_order')

    expect(result.noMatch).toBe(false)
    expect(result.items.length).toBeGreaterThanOrEqual(1)
    expect(result.items.length).toBeLessThanOrEqual(3)

    for (const item of result.items) {
      const menuItem = itemById(item.id)
      expect(menuItem.available).toBe(true)
      expect(menuItem.price).toBeLessThanOrEqual(500)
      expect(menuItem.alcohol).toBe(false)
      expect(['snack', 'drink', 'wine']).toContain(menuItem.category)
      expect(item.reasons.length).toBeGreaterThan(0)
    }

    expect(excludedIds(result)).toContain('shrimp')
    expect(result.excluded.find((item) => item.id === 'shrimp')?.reason).toContain(
      'нет в наличии',
    )
    expect(
      result.excluded.find((item) => item.id === 'bordeaux')?.reason,
    ).toContain('совершеннолетним')
  })

  it('уважает ограничение maxRecommendations', () => {
    const one = run({}, 'before_order', {
      rules: { maxRecommendations: 1, allowAlcohol: true },
    })
    const two = run({}, 'before_order', {
      rules: { maxRecommendations: 2, allowAlcohol: true },
    })

    expect(one.items).toHaveLength(1)
    expect(two.items).toHaveLength(2)
  })

  it('возвращает меньше трёх позиций, если в бюджет помещается одна', () => {
    const result = run({ budget: 110 }, 'before_order')

    expect(result.noMatch).toBe(false)
    expect(ids(result)).toEqual(['water'])
  })

  it('при бюджете 0 возвращает noMatch с объяснением', () => {
    const result = run({ budget: 0 }, 'before_order')

    expect(result.noMatch).toBe(true)
    expect(result.items).toEqual([])
    expect(result.noMatchReason).toContain('бюджет')
  })

  it('поддерживает теги вкуса в разных словоформах', () => {
    const result = run({ tastes: ['мясное', 'сухое'] }, 'before_order')

    expect(result.noMatch).toBe(false)
    expect(result.items.length).toBeGreaterThan(0)
    for (const item of result.items) {
      expect(itemById(item.id).tasteTags.length).toBeGreaterThan(0)
    }
  })
})

describe('алкоголь и правила ресторана', () => {
  it('не показывает алкоголь несовершеннолетнему', () => {
    const result = run({ adult: false, tastes: ['сухое'] }, 'before_order')

    expect(ids(result).every((id) => !itemById(id).alcohol)).toBe(true)
    expect(
      result.excluded.find((item) => item.id === 'merlot')?.reason,
    ).toContain('совершеннолетним')
  })

  it('показывает алкоголь совершеннолетнему, если ресторан разрешил', () => {
    const result = run({ adult: true, tastes: ['сухое'] }, 'before_order')

    expect(ids(result).some((id) => itemById(id).alcohol)).toBe(true)
    expect(
      result.excluded.some(
        (item) =>
          item.id === 'merlot' && item.reason.includes('алкоголь'),
      ),
    ).toBe(false)
  })

  it('отключает алкоголь, если ресторан запретил', () => {
    const result = run({ adult: true, tastes: ['сухое'] }, 'before_order', {
      rules: { maxRecommendations: 3, allowAlcohol: false },
    })

    expect(ids(result).every((id) => !itemById(id).alcohol)).toBe(true)
    expect(
      result.excluded.find((item) => item.id === 'merlot')?.reason,
    ).toContain('отключён рестораном')
  })
})

describe('этап «после основного блюда»', () => {
  it('подбирает совместимые дополнения и объясняет выбор основным блюдом', () => {
    const result = run({}, 'after_main', { selectedMainId: 'steak-ribeye' })

    expect(result.noMatch).toBe(false)
    expect(result.items.length).toBeGreaterThanOrEqual(1)
    expect(result.items.length).toBeLessThanOrEqual(3)

    for (const item of result.items) {
      const menuItem = itemById(item.id)
      expect(['side', 'drink', 'wine']).toContain(menuItem.category)
      expect(menuItem.available).toBe(true)
      expect(menuItem.price).toBeLessThanOrEqual(800)
      expect(
        menuItem.pairingTags.includes('универсальное') ||
          menuItem.pairingTags.some((tag) =>
            itemById('steak-ribeye').pairingTags.includes(tag),
          ),
      ).toBe(true)
      expect(item.reasons.join(' ')).toContain('Стейк рибай')
    }

    expect(
      result.excluded.find((item) => item.id === 'chardonnay')?.reason,
    ).toContain('не сочетается')
  })

  it('требует основное блюдо для этапа after_main', () => {
    const result = run({}, 'after_main')

    expect(result.noMatch).toBe(true)
    expect(result.items).toEqual([])
    expect(result.noMatchReason).toContain('основное блюдо')
  })

  it('не принимает гарнир в качестве основного блюда', () => {
    const result = run({}, 'after_main', { selectedMainId: 'potato' })

    expect(result.noMatch).toBe(true)
    expect(result.noMatchReason).toContain('не найдено')
  })
})

describe('этап «перед десертом»', () => {
  it('предлагает десерты, напитки и только десертное вино', () => {
    const result = run({}, 'before_dessert')

    expect(result.noMatch).toBe(false)
    for (const item of result.items) {
      const menuItem = itemById(item.id)
      expect(menuItem.category).not.toBe('main')
      expect(menuItem.category).not.toBe('side')
      if (menuItem.category === 'wine') {
        expect(menuItem.pairingTags).toContain('десерт')
      }
    }

    expect(
      result.excluded.find((item) => item.id === 'bordeaux')?.reason,
    ).toContain('этапу')
  })

  it('не исключает тирамису без аллергии, но исключает при любой аллергии', () => {
    const withoutAllergy = run({}, 'before_dessert')
    expect(excludedIds(withoutAllergy)).not.toContain('tiramisu')

    const withAllergy = run({ allergies: ['орехи'] }, 'before_dessert')
    const tiramisu = withAllergy.excluded.find(
      (item) => item.id === 'tiramisu',
    )
    expect(tiramisu?.reason).toContain('не подтверждён')
    expect(
      withAllergy.excluded.find((item) => item.id === 'brownie')?.reason,
    ).toContain('орехи')
  })
})

describe('аллергии и ограничения', () => {
  it('исключает позицию с подтверждённым аллергеном', () => {
    const result = run({ allergies: ['орехи'] }, 'before_order')

    expect(excludedIds(result)).toContain('cheese-plate')
    expect(
      result.excluded.find((item) => item.id === 'cheese-plate')?.reason,
    ).toContain('орехи')
  })

  it('вегетарианское ограничение исключает мясо и рыбу', () => {
    const result = run({ restrictions: ['вегетарианское'] }, 'before_order')

    expect(excludedIds(result)).toContain('jerky')
    expect(excludedIds(result)).not.toContain('cheese-plate')
    expect(
      result.excluded.find((item) => item.id === 'jerky')?.reason,
    ).toContain('вегетарианское')
  })

  it('веганское ограничение исключает животные продукты', () => {
    const result = run({ restrictions: ['веганское'] }, 'before_order')

    expect(excludedIds(result)).toContain('cheese-plate')
    expect(excludedIds(result)).toContain('jerky')
    expect(excludedIds(result)).not.toContain('hummus')
  })

  it('безглютеновое ограничение исключает хлеб и выпечку', () => {
    const result = run({ restrictions: ['без глютена'] }, 'before_order')

    expect(excludedIds(result)).toContain('bruschetta')
    expect(excludedIds(result)).toContain('hummus')
    expect(excludedIds(result)).not.toContain('olives')
  })

  it('безлактозное ограничение исключает молочные позиции', () => {
    const result = run({ restrictions: ['без лактозы'] }, 'before_order')

    expect(excludedIds(result)).toContain('cheese-plate')
    expect(
      result.excluded.find((item) => item.id === 'cheese-plate')?.reason,
    ).toContain('без лактозы')
  })

  it('ограничение «без алкоголя» исключает вино', () => {
    const result = run({ restrictions: ['без алкоголя'] }, 'before_order')

    expect(ids(result).every((id) => !itemById(id).alcohol)).toBe(true)
    expect(
      result.excluded.find((item) => item.id === 'bordeaux')?.reason,
    ).toContain('без алкоголя')
  })

  it('неподтверждённый состав исключает позицию при безглютеновом ограничении', () => {
    const result = run({ restrictions: ['без глютена'] }, 'before_dessert')

    expect(
      result.excluded.find((item) => item.id === 'tiramisu')?.reason,
    ).toContain('не подтверждён')
  })
})

describe('краевые случаи и детерминированность', () => {
  it('возвращает пустой результат при optOut без noMatch', () => {
    const result = run({ optOut: true }, 'before_order')

    expect(result).toEqual({ items: [], excluded: [], noMatch: false })
  })

  it('возвращает noMatch, если для этапа нет кандидатов', () => {
    const onlyMains = menu.filter((item) => item.category === 'main')
    const result = recommend({
      profile: BASE_PROFILE,
      menu: onlyMains,
      stage: 'before_order',
      rules: DEFAULT_RULES,
    })

    expect(result.noMatch).toBe(true)
    expect(result.noMatchReason).toContain('нет подходящих позиций')
  })

  it('детерминирована и сортирует по убыванию score', () => {
    const first = run({ tastes: ['мясо', 'сухое'] }, 'after_main', {
      selectedMainId: 'steak-ribeye',
    })
    const second = run({ tastes: ['мясо', 'сухое'] }, 'after_main', {
      selectedMainId: 'steak-ribeye',
    })

    expect(second).toEqual(first)
    for (let index = 1; index < first.items.length; index += 1) {
      expect(first.items[index - 1].score).toBeGreaterThanOrEqual(
        first.items[index].score,
      )
    }
  })

  it('у всех рекомендованных позиций есть причины, а у исключённых — причина', () => {
    const result = run({ allergies: ['орехи'], budget: 800 }, 'after_main', {
      selectedMainId: 'steak-ribeye',
    })

    for (const item of result.items) {
      expect(item.reasons.length).toBeGreaterThan(0)
    }
    for (const item of result.excluded) {
      expect(item.reason.length).toBeGreaterThan(0)
    }
  })
})
