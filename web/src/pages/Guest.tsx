import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { GuestProfileForm } from '../components/GuestProfileForm'
import Photo from '../components/Photo'
import { api, money } from '../lib/guestApi'
import { stages, labels, statuses, total, type Visit, type Line } from '../../../shared/visit'
import { pairingSections, type PairingSection } from '../../../shared/visit'
import type { MenuItem, GuestProfile, ScoredItem } from '../../../shared/types'
import './Guest.css'

type Screen = 'profile' | 'browse' | 'review'
type Context = {
  profile: GuestProfile
  screen: Screen
  step: number
  pairing?: boolean
  section?: PairingSection
  selectedMainId?: string
}
type Result = {
  visit: Visit
  items?: ScoredItem[]
  menuIds?: string[]
  mainIds?: string[]
  sections?: PairingSection[]
  menuTime?: string
  message?: string
  version: number
}
const initial: Context = {
  profile: { tastes: [], restrictions: [], allergies: [], optOut: false, adult: false, budget: 800 },
  screen: 'profile',
  step: 0,
}
export default function Guest() {
  const { tableId: table } = useParams()
  const key = 'ice:' + table
  const [ctx, setCtx] = useState<Context>(
    () => JSON.parse(sessionStorage.getItem(key + '!') || 'null') || initial,
  )
  const [visit, setVisit] = useState<Visit>()
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [offline, network] = useState('')
  const [category, filter] = useState('')
  const [busy, setBusy] = useState(false)
  const { step, profile, screen } = ctx
  const selectedMainId = visit?.mainId ?? ctx.selectedMainId
  const stage = stages[step]
  const pairing = step === 1 && ctx.pairing && !!selectedMainId && !result?.mainIds
  const section = ctx.section ?? 'all'
  const pickingMain = step === 1 && !profile.optOut && !pairing
  const token = () => sessionStorage.getItem(key) || ''
  const ticket = visit?.ticket
  const closed = !!ticket || visit?.finished
  function go(update: Partial<Context>) {
    const next = { ...ctx, ...update }
    if (update.step !== undefined && update.step !== step) next.section = 'all'
    sessionStorage.setItem(key + '!', JSON.stringify(next))
    setCtx(next)
    if (update.profile) filter('')
    setResult(undefined)
    setError('')
    window.scrollTo(0, 0)
  }
  function reset() {
    sessionStorage.removeItem(key)
    sessionStorage.removeItem(key + '!')
    location.reload()
  }
  useEffect(() => {
    let alive = true
    let pending = false
    async function sync() {
      if (pending || document.hidden || !alive) return
      pending = true
      clearTimeout(timer)
      try {
        let v: Visit
        if (!token()) {
          const start = await api<{ token: string; visit: Visit }>('visits', '', { table })
          if (!alive) return
          sessionStorage.setItem(key, start.token)
          v = start.visit
        } else v = await api<Visit>('visit', token())
        if (!alive) return
        setVisit(v)
        network('')
        if (v.ticket || v.finished) {
          sessionStorage.removeItem(key + '!')
          setError('')
          return
        }
        const data = await api<{ items: MenuItem[]; version: number; updatedAt: string }>('menu')
        if (!alive) return
        setMenu(data.items)
        if (
          screen === 'browse' &&
          (!result ||
            result.version !== data.version ||
            result.menuTime !== data.updatedAt ||
            result.visit.revision !== v.revision)
        ) {
          const next = await api<Result>('visit', token(), {
            profile,
            stage,
            selectedMainId: step === 1 && !ctx.pairing ? undefined : v.mainId ?? ctx.selectedMainId,
            section,
            action: 'show',
            revision: v.revision,
          })
          if (alive) {
            setResult({ ...next, menuTime: data.updatedAt })
            setVisit(next.visit)
          }
        }
      } catch (e) {
        if (alive) network((e as Error).message)
      } finally {
        pending = false
        if (alive) timer = window.setTimeout(sync, 3500)
      }
    }
    if (busy || visit?.finished || ticket?.status === 'done' || ticket?.status === 'rejected') return
    let timer = window.setTimeout(sync, 0)
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      alive = false
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
      clearTimeout(timer)
    }
  }, [ctx, busy, result, visit?.finished, ticket?.status])
  async function change(action: string, id?: string, qty?: number) {
    if (!visit || busy) return
    setBusy(true)
    setError('')
    try {
      const res = await api<Result>('visit', token(), {
        action,
        mainPrice: action === 'main' ? menu.find((i) => i.id === id)?.price : undefined,
        id,
        qty,
        revision: visit.revision,
        profile,
        stage,
        selectedMainId,
      })
      setVisit(res.visit)
      if (action === 'main') {
        go({ selectedMainId: undefined, pairing: true, section: 'all' })
      } else if (action === 'set' && qty === 0 && selectedMainId === id) {
        const next = { ...ctx, selectedMainId: undefined, pairing: false }
        sessionStorage.setItem(key + '!', JSON.stringify(next))
        setCtx(next)
      }
      // Preserve the rendered batch, open details and scroll position during quantity changes.
      if (action === 'set') setResult((current) => current && { ...current, visit: res.visit })
      if (res.visit.ticket || res.visit.finished) {
        sessionStorage.removeItem(key + '!')
        window.scrollTo(0, 0)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const lines = visit?.lines || []
  const catalog = menu.filter(
    (i) => result?.menuIds?.includes(i.id) && (!category || i.category === category),
  )
  const sum = money(total(lines))
  const review = screen === 'review' || closed
  const main = menu.find((i) => i.id === selectedMainId)
  function quantity(l: Line) {
    return (
      <div className="counter">
        <button aria-label="Уменьшить" onClick={() => change('set', l.id, l.qty - 1)}>
          −
        </button>
        <output aria-label="Порций">{l.qty}</output>
        <button
          aria-label="Увеличить"
          disabled={l.qty >= 20}
          onClick={() => change('set', l.id, l.qty + 1)}
        >
          +
        </button>
        <button onClick={() => change('set', l.id, 0)}>Убрать</button>
      </div>
    )
  }
  function row(l: Line) {
    const item = menu.find((i) => i.id === l.id)
    return (
      <article className="line" key={l.id}>
        <Photo id={l.id} />
        <div>
          {visit?.mainId === l.id && <small className="main-label">Основное блюдо</small>}
          <strong>{l.name}</strong>
          <p>
            {l.qty} × {money(l.price)} · {money(l.qty * l.price)}
          </p>
          {!closed && (
            <>
              {(!item?.available || item.price !== l.price) && (
                <small role="alert">Проверьте наличие и цену</small>
              )}
              {quantity(l)}
            </>
          )}
        </div>
      </article>
    )
  }
  return (
    <main className="guest">
      <header>
        <b className="brand">Своё Шеф</b>
        <span>Стол № {table}</span>
      </header>
      {(error || offline) && (
        <aside role="alert">
          {error || offline} <button onClick={() => location.reload()}>Обновить</button>
          {offline === 'Сессия не найдена' && <button onClick={reset}>Новый визит</button>}
        </aside>
      )}
      {!visit ? (
        <p>Открываем меню…</p>
      ) : (
        <fieldset disabled={busy || !!offline} className="flow">
          {visit.finished ? (
            <>
              <h1>Спасибо за визит!</h1>
              <p>Вы завершили подбор без дополнений.</p>
              <button onClick={reset}>Новый визит</button>
            </>
          ) : review ? (
            <section>
              <h1>Ваш выбор</h1>
              {ticket ? (
                <div className="notice" role="status">
                  <small>Заявка · {statuses[ticket.status]}</small>
                  <h2>
                    {
                      {
                        new: 'Ждём ответа официанта',
                        accepted: 'Официант подтвердил выбор',
                        done: 'Заявка выполнена',
                        rejected: 'Заявка отклонена',
                      }[ticket.status]
                    }
                  </h2>
                  {ticket.reason}
                </div>
              ) : (
                <button onClick={() => go({ screen: 'browse' })}>← Вернуться</button>
              )}
              {!closed && main && !visit.mainId && !lines.some((l) => l.id === main.id) && (
                <article className="line">
                  <Photo id={main.id} />
                  <div>
                    <strong>{main.name}</strong>
                    <small>Пока только для подбора</small>
                    <button className="primary" onClick={() => change('main', main.id)}>
                      Добавить за {money(main.price)}
                    </button>
                  </div>
                </article>
              )}
              {lines.map(row)}
              {lines.length ? (
                <>
                  <h2 className="spread">
                    Итого <span>{sum}</span>
                  </h2>
                  {!ticket && (
                    <button className="primary" onClick={() => change('send')}>
                      Передать официанту
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p>Вы пока ничего не выбрали.</p>
                  <button className="primary" onClick={() => change('finish')}>
                    Завершить без дополнений
                  </button>
                </>
              )}
              {ticket && ['done', 'rejected'].includes(ticket.status) && (
                <button onClick={reset}>Новый визит</button>
              )}
            </section>
          ) : screen === 'profile' ? (
            <div className="welcome">
              <div className="cover">
                <Photo id="bruschetta" />
                <Photo id="salad" />
                <Photo id="fondant" />
              </div>
              <GuestProfileForm
                initialProfile={profile}
                onSubmit={(p) => go({ profile: p, screen: 'browse' })}
              />
            </div>
          ) : profile.optOut ? (
            <section className="manual">
              <div className="spread">
                <h1>Меню</h1>
                <button onClick={() => go({ profile: { ...profile, optOut: false } })}>
                  Включить советы
                </button>
              </div>
              <p>До {money(profile.budget)} за позицию · Советы отключены</p>
              <select aria-label="Раздел меню" value={category} onChange={(e) => filter(e.target.value)}>
                <option value="">Все категории</option>
                {Object.entries({
                  main: 'Основные блюда',
                  snack: 'Закуски',
                  side: 'Гарниры',
                  dessert: 'Десерты',
                  drink: 'Напитки',
                  wine: 'Вино',
                }).map(([id, name]) =>
                  menu.some((i) => i.category === id && result?.menuIds?.includes(i.id)) ||
                  category === id ? (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ) : null,
                )}
              </select>
              {!result ? (
                <p>Открываем меню…</p>
              ) : !catalog.length ? (
                <p className="notice">{result.message}</p>
              ) : (
                catalog.map((i) => {
                  const chosen = lines.find((l) => l.id === i.id)
                  return (
                    <article className="line" key={i.id}>
                      <Photo id={i.id} />
                      <div>
                        <h2>{i.name}</h2>
                        <strong>{money(i.price)}</strong>
                        <details>
                          <summary>Состав</summary>
                          <p>{i.ingredients.join(', ')}</p>
                          {!i.allergensVerified && <b>Состав не подтверждён</b>}
                        </details>
                      </div>
                      <div className="offer-controls">
                        {chosen ? (
                          quantity(chosen)
                        ) : (
                          <button className="primary" onClick={() => change('set', i.id, 1)}>
                            Добавить
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })
              )}
            </section>
          ) : (
            <>
              <nav>
                {stages.map((s, i) => (
                  <button
                    key={s}
                    aria-current={step === i ? 'step' : undefined}
                    onClick={() => go({ step: i, pairing: false })}
                  >
                    0{i + 1} {i === 1 ? 'Основное' : labels[s]}
                  </button>
                ))}
              </nav>
              <div className="spread">
                <h1>{pickingMain ? 'Основное блюдо' : pairing ? 'Дополнения' : labels[stage]}</h1>
                <button onClick={() => go({ screen: 'profile' })}>Настроить</button>
              </div>
              <button
                className="menu-toggle"
                onClick={() => go({ profile: { ...profile, optOut: true } })}
              >
                Меню без советов →
              </button>
              {pickingMain ? (
                <>
                  <p className="main-hint">
                    Выберите основное блюдо. Оно войдёт в заказ, а затем мы подберём дополнения.
                  </p>
                  {!result ? (
                    <p>Открываем меню…</p>
                  ) : (
                    <>
                      {(!result.mainIds?.length ||
                        (selectedMainId && !result.mainIds.includes(selectedMainId))) && (
                        <p className="notice">{result.message}</p>
                      )}
                      <div className="main-list">
                        {menu
                          .filter((i) => result.mainIds?.includes(i.id))
                          .map((i) => (
                            <article key={i.id} className={selectedMainId === i.id ? 'picked' : ''}>
                              <button className="main-choice" onClick={() => change('main', i.id)}>
                                <Photo id={i.id} />
                                <span>
                                  <strong>{i.name}</strong>
                                  <span>{money(i.price)}</span>
                                  {i.price > profile.budget && <small>Выше бюджета</small>}
                                  <span className="choose">
                                    {visit.mainId === i.id
                                      ? 'К дополнениям'
                                      : visit.mainId
                                        ? 'Заменить'
                                        : 'Добавить в заказ'}{' '}
                                    →
                                  </span>
                                </span>
                              </button>
                              <details>
                                <summary>Состав</summary>
                                <p>{i.ingredients.join(', ')}</p>
                                {!i.allergensVerified && <b>Состав не подтверждён</b>}
                              </details>
                            </article>
                          ))}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  {pairing && main && (
                    <>
                      <div className="pair-reference">
                        <Photo id={main.id} />
                        <strong>{main.name}</strong>
                        <button onClick={() => go({ pairing: false })}>Изменить</button>
                      </div>
                      <div className="pair-tabs" role="group" aria-label="Категории дополнений">
                        {(Object.keys(pairingSections) as PairingSection[])
                          .filter((k) => k === 'all' || k === section || result?.sections?.includes(k))
                          .map((k) => (
                            <button
                              key={k}
                              aria-pressed={section === k}
                              onClick={() => section !== k && go({ section: k })}
                            >
                              {pairingSections[k]}
                            </button>
                          ))}
                      </div>
                    </>
                  )}
                  {!result ? (
                    <p>Подбираем…</p>
                  ) : result.items?.length ? (
                    <div className="offers">
                      {result.items.map((s) => {
                        const i = menu.find((m) => m.id === s.id)
                        const selected = lines.find((l) => l.id === s.id)
                        return (
                          i && (
                            <article key={s.id} className={selected ? 'picked' : undefined}>
                              <Photo id={i.id} />
                              <div>
                                <h2>{i.name}</h2>
                                <strong>{money(i.price)}</strong>
                                <p>{s.reasons[0]}</p>
                                <details>
                                  <summary>Состав и подбор</summary>
                                  <p>{i.ingredients.join(', ')}</p>
                                  {!i.allergensVerified && <b>Состав не подтверждён</b>}
                                  <p>{s.reasons.join(' · ')}</p>
                                </details>
                                <div className="offer-controls">
                                  {selected ? (
                                    quantity(selected)
                                  ) : (
                                    <div className="actions">
                                      <button className="primary" onClick={() => change('set', i.id, 1)}>
                                        Добавить
                                      </button>
                                      <button onClick={() => change('skip', i.id)}>Пропустить</button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </article>
                          )
                        )
                      })}
                    </div>
                  ) : (
                    <p className="notice">{result.message}</p>
                  )}
                  <div className="more-space">
                    {result?.items?.some((item) => lines.some((l) => l.id === item.id)) && (
                      <button className="more" onClick={() => go({ step })}>
                        Подобрать ещё
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
          {!review && screen === 'browse' && (
            <footer>
              <div className="step-controls">
                <button
                  className="spread basket"
                  aria-live="polite"
                  aria-busy={busy}
                  onClick={() => go({ screen: 'review' })}
                >
                  Ваш выбор · {lines.reduce((n, l) => n + l.qty, 0)} <span>{sum} →</span>
                </button>
                <button
                  className="previous"
                  onClick={() =>
                    go(
                      profile.optOut || step === 0
                        ? { screen: 'profile' }
                        : pairing
                          ? { pairing: false }
                          : { step: step - 1, pairing: step === 2 && !!selectedMainId },
                    )
                  }
                >
                  ← Назад
                </button>
                <button
                  className="primary"
                  onClick={() =>
                    go(
                      profile.optOut || step === stages.length - 1
                        ? { screen: 'review' }
                        : { step: step + 1, pairing: false },
                    )
                  }
                >
                  {profile.optOut
                    ? 'Проверить выбор'
                    : ['К основному блюду', 'К десертам', 'Проверить выбор'][step]}{' '}
                  →
                </button>
              </div>
            </footer>
          )}
        </fieldset>
      )}
    </main>
  )
}
