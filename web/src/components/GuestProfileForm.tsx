import { useState, type FormEvent } from 'react'
import type { GuestProfile } from '../lib/guestApi'

const TASTE_OPTIONS = [
  'мясо',
  'рыба',
  'овощи',
  'сыр',
  'сладкое',
  'сухое',
  'кислое',
  'лёгкое',
  'насыщенное',
  'пряное',
  'терпкое',
  'сливочное',
  'солёное',
]

const ALLERGY_OPTIONS = [
  'орехи',
  'молоко',
  'лактоза',
  'глютен',
  'рыба',
  'морепродукты',
  'сульфиты',
  'кунжут',
  'яйцо',
]

const RESTRICTION_OPTIONS = [
  'вегетарианское',
  'веганское',
  'без глютена',
  'без лактозы',
  'без алкоголя',
  'другое ограничение',
]

interface Props {
  initialProfile: GuestProfile
  onSubmit: (profile: GuestProfile) => void
}

function toggle(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value]
}

export function GuestProfileForm({ initialProfile, onSubmit }: Props) {
  const [budgetText, setBudgetText] = useState(String(initialProfile.budget))
  const [tastes, setTastes] = useState<string[]>(initialProfile.tastes)
  const [allergies, setAllergies] = useState<string[]>(initialProfile.allergies)
  const [restrictions, setRestrictions] = useState<string[]>(
    initialProfile.restrictions,
  )
  const [adult, setAdult] = useState(initialProfile.adult)
  const [optOut, setOptOut] = useState(initialProfile.optOut)
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const budget = Number(budgetText.replace(',', '.'))

    if (!Number.isFinite(budget) || budget < 0) {
      setError('Укажите бюджет числом — например, 800')
      return
    }

    setError(null)
    onSubmit({ budget, tastes, allergies, restrictions, adult, optOut })
  }

  return (
    <form
      className="guest-card guest-profile-form"
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="guest-form-head">
        <h2>Ваши предпочтения</h2>
        <p>Подберём блюда и напитки по вашему вкусу.</p>
      </div>

      <label className="guest-field">
        <span>Бюджет на одну позицию, ₽</span>
        <input
          type="number"
          inputMode="numeric"
          min="0"
          step="50"
          value={budgetText}
          onChange={(event) => setBudgetText(event.target.value)}
          placeholder="800"
        />
      </label>

      <fieldset className="guest-fieldset">
        <legend>Что любите?</legend>
        <div className="guest-chips">
          {TASTE_OPTIONS.map((value) => (
            <button
              key={value}
              type="button"
              className={
                tastes.includes(value) ? 'guest-chip is-selected' : 'guest-chip'
              }
              aria-pressed={tastes.includes(value)}
              onClick={() => setTastes((current) => toggle(current, value))}
            >
              {value}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="guest-fieldset">
        <legend>Аллергии</legend>
        <small>Если аллергена нет в списке, выберите «другое ограничение» и уточните состав у официанта.</small>
        <div className="guest-chips">
          {ALLERGY_OPTIONS.map((value) => (
            <button
              key={value}
              type="button"
              className={
                allergies.includes(value)
                  ? 'guest-chip is-selected'
                  : 'guest-chip'
              }
              aria-pressed={allergies.includes(value)}
              onClick={() => setAllergies((current) => toggle(current, value))}
            >
              {value === 'сульфиты' ? 'сульфиты (консерванты в вине)' : value}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="guest-fieldset">
        <legend>Ограничения</legend>
        <div className="guest-chips">
          {RESTRICTION_OPTIONS.map((value) => (
            <button
              key={value}
              type="button"
              className={
                restrictions.includes(value)
                  ? 'guest-chip is-selected'
                  : 'guest-chip'
              }
              aria-pressed={restrictions.includes(value)}
              onClick={() =>
                setRestrictions((current) => toggle(current, value))
              }
            >
              {value}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="guest-check">
        <input
          type="checkbox"
          checked={adult}
          onChange={(event) => setAdult(event.target.checked)}
        />
        <span>Мне 18+ — можно показывать алкоголь</span>
      </label>

      <label className="guest-check">
        <input
          type="checkbox"
          checked={optOut}
          onChange={(event) => setOptOut(event.target.checked)}
        />
        <span>Не давать советы</span>
      </label>

      {optOut && (
        <p className="guest-hint">
          Выберите блюда из меню самостоятельно. Бюджет и ограничения сохранятся.
        </p>
      )}

      {error && (
        <p className="guest-error" role="alert">
          {error}
        </p>
      )}

      <button className="guest-primary" type="submit">
        {optOut ? 'Начать без советов' : 'Продолжить'}
      </button>
    </form>
  )
}
