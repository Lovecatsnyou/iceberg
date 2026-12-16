import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  fetchMenu,
  fetchRecommendations,
  type MenuResponse,
  type MenuItem,
  type GuestProfile,
  type RecommendationResult,
  type Stage,
} from '../lib/guestApi'
import { GuestProfileForm } from '../components/GuestProfileForm'
import { GuestRecommendationCard } from '../components/GuestRecommendationCard'
import './Guest.css'

const DEFAULT_PROFILE: GuestProfile = {
  budget: 800,
  tastes: [],
  allergies: [],
  restrictions: [],
  adult: true,
  optOut: false,
}

const STAGE_META: Record<
  Stage,
  { step: string; title: string; next?: string }
> = {
  before_order: {
    step: 'Шаг 1 из 3',
    title: 'До заказа',
    next: 'К основному блюду',
  },
  after_main: {
    step: 'Шаг 2 из 3',
    title: 'После основного',
    next: 'К десерту',
  },
  before_dessert: {
    step: 'Шаг 3 из 3',
    title: 'Перед десертом',
  },
}

export default function Guest() {
  const { tableId = '12' } = useParams()

  const [profile, setProfile] = useState<GuestProfile>(DEFAULT_PROFILE)
  const [profileConfirmed, setProfileConfirmed] = useState(false)
  const [stage, setStage] = useState<Stage>('before_order')
  const [selectedMainId, setSelectedMainId] = useState<string | null>(null)

  const [menu, setMenu] = useState<MenuResponse | null>(null)
  const [menuLoading, setMenuLoading] = useState(true)
  const [menuError, setMenuError] = useState<string | null>(null)

  const [recommendation, setRecommendation] =
    useState<RecommendationResult | null>(null)
  const [recommendationLoading, setRecommendationLoading] = useState(false)
  const [recommendationError, setRecommendationError] = useState<string | null>(
    null,
  )
  const [selectionError, setSelectionError] = useState<string | null>(null)
  const [menuNotice, setMenuNotice] = useState<string | null>(null)
  const [retryTick, setRetryTick] = useState(0)

  const menuVersionRef = useRef<number | null>(null)
  const recommendationRequestRef = useRef(0)

  // Первичная загрузка меню и ручной повтор после ошибки.
  useEffect(() => {
    let cancelled = false
    setMenuLoading(true)
    setMenuError(null)

    fetchMenu(tableId)
      .then((nextMenu) => {
        if (cancelled) return
        menuVersionRef.current = nextMenu.version
        setMenu(nextMenu)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setMenuError(
          error instanceof Error
            ? error.message
            : 'Не удалось загрузить меню',
        )
      })
      .finally(() => {
        if (!cancelled) setMenuLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [tableId, retryTick])

  // Опрос версии меню: если администратор изменил наличие или правила,
  // обновляем меню, а эффект ниже пересчитывает рекомендации.
  useEffect(() => {
    if (!menu) return

    let cancelled = false
    const intervalId = window.setInterval(() => {
      fetchMenu(tableId)
        .then((nextMenu) => {
          if (cancelled) return
          if (nextMenu.version !== menuVersionRef.current) {
            menuVersionRef.current = nextMenu.version
            setMenu(nextMenu)
            setMenuNotice('Меню обновилось — рекомендации пересчитаны.')
          }
        })
        .catch(() => {
          // Тихо пропускаем ошибку опроса: следующая попытка через 2,5 с.
        })
    }, 2500)

    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [menu, tableId])

  useEffect(() => {
    if (!menuNotice) return
    const timeoutId = window.setTimeout(() => setMenuNotice(null), 4000)
    return () => window.clearTimeout(timeoutId)
  }, [menuNotice])

  // Запрос рекомендаций на выбранный этап.
  useEffect(() => {
    if (!profileConfirmed || !menu || profile.optOut) {
      setRecommendation(null)
      setRecommendationLoading(false)
      setRecommendationError(null)
      return
    }

    let cancelled = false
    const requestId = ++recommendationRequestRef.current
    setRecommendationLoading(true)
    setRecommendationError(null)

    const payload = {
      tableId,
      profile,
      stage,
      ...(stage === 'after_main' && selectedMainId
        ? { selectedMainId }
        : {}),
    }

    fetchRecommendations(payload)
      .then((nextRecommendation) => {
        if (cancelled || requestId !== recommendationRequestRef.current) return
        setRecommendation(nextRecommendation)
      })
      .catch((error: unknown) => {
        if (cancelled || requestId !== recommendationRequestRef.current) return
        setRecommendation(null)
        setRecommendationError(
          error instanceof Error
            ? error.message
            : 'Не удалось подобрать рекомендации',
        )
      })
      .finally(() => {
        if (cancelled || requestId !== recommendationRequestRef.current) return
        setRecommendationLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    profileConfirmed,
    menu,
    profile,
    stage,
    selectedMainId,
    tableId,
    retryTick,
  ])

  const mains = useMemo(
    () =>
      (menu?.items ?? []).filter(
        (item) => item.category === 'main' && item.available,
      ),
    [menu],
  )

  const menuById = useMemo(() => {
    const map = new Map<string, MenuItem>()
    for (const item of menu?.items ?? []) map.set(item.id, item)
    return map
  }, [menu])

  const selectedMain = selectedMainId
    ? menuById.get(selectedMainId)
    : undefined

  const isOutdated = Boolean(
    recommendation && menu && recommendation.version !== menu.version,
  )

  function handleProfileSubmit(nextProfile: GuestProfile) {
    setProfile(nextProfile)
    setProfileConfirmed(true)
    setStage('before_order')
    setSelectedMainId(null)
    setRecommendation(null)
    setRecommendationError(null)
    setSelectionError(null)
    setMenuNotice(null)
  }

  function handleEditProfile() {
    setProfileConfirmed(false)
  }

  function toggleOptOut() {
    setProfile((current) => ({ ...current, optOut: !current.optOut }))
    setSelectionError(null)
  }

  function goNext() {
    if (stage === 'before_order') {
      if (!selectedMainId) {
        setSelectionError('Сначала выберите основное блюдо')
        return
      }
      setSelectionError(null)
      setStage('after_main')
      return
    }

    if (stage === 'after_main') {
      setStage('before_dessert')
    }
  }

  function goBack() {
    if (stage === 'after_main') setStage('before_order')
    if (stage === 'before_dessert') setStage('after_main')
  }

  function resetFlow() {
    setStage('before_order')
    setSelectedMainId(null)
    setRecommendation(null)
    setRecommendationError(null)
    setSelectionError(null)
  }

  const currentStage = STAGE_META[stage]

  return (
    <main className="guest-page">
      <header className="guest-header">
        <p className="guest-kicker">Своё Шеф · стол {tableId}</p>
        <h1>Что добавить к заказу?</h1>
        <p className="guest-subtitle">
          Подберём 1–3 дополнения с учётом бюджета, вкуса и ограничений.
        </p>
      </header>

      {menuNotice && (
        <div className="guest-notice" role="status">
          {menuNotice}
        </div>
      )}

      {!profileConfirmed ? (
        <GuestProfileForm
          initialProfile={profile}
          onSubmit={handleProfileSubmit}
        />
      ) : (
        <>
          <section className="guest-card guest-profile-summary">
            <div className="guest-summary-head">
              <div>
                <p className="guest-kicker">Ваши предпочтения</p>
                <p className="guest-summary-line">
                  Бюджет: <strong>{profile.budget} ₽</strong> · 18+:{' '}
                  {profile.adult ? 'подтверждено' : 'не подтверждено'}
                </p>
              </div>
              <button
                type="button"
                className="guest-link"
                onClick={handleEditProfile}
              >
                Изменить
              </button>
            </div>
            {profile.tastes.length > 0 && (
              <p className="guest-hint">
                Вкусы: {profile.tastes.join(', ')}
              </p>
            )}
            {profile.allergies.length > 0 && (
              <p className="guest-hint">
                Аллергии: {profile.allergies.join(', ')}
              </p>
            )}
            {profile.restrictions.length > 0 && (
              <p className="guest-hint">
                Ограничения: {profile.restrictions.join(', ')}
              </p>
            )}
          </section>

          <section className="guest-card guest-stage">
            <div className="guest-stage-head">
              <div>
                <p className="guest-kicker">{currentStage.step}</p>
                <h2>{currentStage.title}</h2>
              </div>
              <button
                type="button"
                className="guest-link"
                onClick={toggleOptOut}
              >
                {profile.optOut ? 'Включить советы' : 'Не давать советы'}
              </button>
            </div>

            {menuLoading && !menu && (
              <p className="guest-hint">Загружаем меню…</p>
            )}

            {menuError && !menu && (
              <div className="guest-error-box">
                <p>{menuError}</p>
                <button
                  type="button"
                  className="guest-secondary"
                  onClick={() => setRetryTick((value) => value + 1)}
                >
                  Повторить
                </button>
              </div>
            )}

            {menu && (
              <>
                {profile.optOut ? (
                  <div className="guest-optout-box">
                    <h3>Советы отключены</h3>
                    <p>
                      Меню и заказ по-прежнему доступны. Включить советы можно
                      кнопкой выше или в настройках предпочтений.
                    </p>
                  </div>
                ) : (
                  <>
                    {isOutdated && (
                      <p className="guest-hint">
                        Меню изменилось — обновляем рекомендации…
                      </p>
                    )}

                    {recommendationLoading && !recommendation && (
                      <p className="guest-hint">Подбираем…</p>
                    )}

                    {recommendationError && (
                      <div className="guest-error-box">
                        <p>{recommendationError}</p>
                        <button
                          type="button"
                          className="guest-secondary"
                          onClick={() =>
                            setRetryTick((value) => value + 1)
                          }
                        >
                          Повторить
                        </button>
                      </div>
                    )}

                    {recommendation && (
                      <>
                        {recommendation.noMatch ? (
                          <div className="guest-empty">
                            <h3>Не нашёл подходящих дополнений</h3>
                            <p>
                              {recommendation.noMatchReason ??
                                'Попробуйте изменить бюджет или предпочтения.'}
                            </p>
                            <button
                              type="button"
                              className="guest-secondary"
                              onClick={handleEditProfile}
                            >
                              Изменить предпочтения
                            </button>
                          </div>
                        ) : (
                          <div className="guest-cards">
                            {recommendation.items.map((entry) => (
                              <GuestRecommendationCard
                                key={entry.id}
                                itemId={entry.id}
                                item={menuById.get(entry.id)}
                                reasons={entry.reasons}
                              />
                            ))}
                          </div>
                        )}

                        {recommendation.excluded.length > 0 && (
                          <details className="guest-why">
                            <summary>Почему так подобрано?</summary>
                            <p className="guest-hint">
                              Позиции, которые не прошли проверки:
                            </p>
                            <ul className="guest-excluded-list">
                              {recommendation.excluded.map((entry) => (
                                <li key={entry.id}>
                                  <strong>
                                    {menuById.get(entry.id)?.name ?? entry.id}
                                  </strong>{' '}
                                  — {entry.reason}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </>
                    )}
                  </>
                )}

                {stage === 'before_order' && (
                  <section className="guest-main-picker">
                    <h3>Выберите основное блюдо</h3>
                    {mains.length === 0 ? (
                      <p className="guest-hint">
                        Сейчас нет доступных основных блюд.
                      </p>
                    ) : (
                      <div className="guest-main-list">
                        {mains.map((main) => (
                          <button
                            key={main.id}
                            type="button"
                            className={
                              selectedMainId === main.id
                                ? 'guest-main is-selected'
                                : 'guest-main'
                            }
                            aria-pressed={selectedMainId === main.id}
                            onClick={() => {
                              setSelectedMainId(main.id)
                              setSelectionError(null)
                            }}
                          >
                            <span>{main.name}</span>
                            <span>{main.price} ₽</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {selectionError && (
                      <p className="guest-error" role="alert">
                        {selectionError}
                      </p>
                    )}
                  </section>
                )}

                {stage !== 'before_order' && selectedMain && (
                  <p className="guest-selected-main">
                    Основное блюдо: <strong>{selectedMain.name}</strong>
                    {!selectedMain.available && ' — сейчас нет в наличии'}
                  </p>
                )}

                <div className="guest-actions">
                  {stage !== 'before_order' && (
                    <button
                      type="button"
                      className="guest-secondary"
                      onClick={goBack}
                    >
                      Назад
                    </button>
                  )}
                  {stage === 'before_dessert' ? (
                    <button
                      type="button"
                      className="guest-secondary"
                      onClick={resetFlow}
                    >
                      Начать заново
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="guest-primary"
                      onClick={goNext}
                    >
                      {currentStage.next}
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </main>
  )
}
