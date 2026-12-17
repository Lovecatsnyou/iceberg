import { useEffect, useState } from 'react'
import { api, money } from '../lib/guestApi'
import {
  total,
  statuses,
  labels,
  stages,
  type Status,
  type Ticket,
  type Metrics,
} from '../../../shared/visit'
import type { MenuItem, Rules } from '../../../shared/types'
import Photo from '../components/Photo'
import './Admin.css'
const categories = {
  snack: 'Закуски',
  main: 'Основное',
  side: 'Гарниры',
  dessert: 'Десерты',
  drink: 'Напитки',
  wine: 'Вино',
}
type Config = { items: MenuItem[]; rules: Rules }
function Charts({ m, items }: { m: Metrics; items: MenuItem[] }) {
  return (
    <>
      <div className="stats">
        {Object.entries({
          Сессии: m.sessions,
          Показы: m.shown,
          Выбрали: m.added,
          Пропустили: m.skipped,
          Конверсия: m.shown ? ((100 * m.added) / m.shown).toFixed(1) + '%' : '—',
          'Подтверждено заявок': m.confirmed,
          'Сумма подтверждений': money(m.amount + m.manualAmount),
          'Из рекомендаций': money(m.amount),
          'Из меню': money(m.manualAmount),
        }).map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <h2>{v}</h2>
          </div>
        ))}
      </div>
      <p>
        Показ учитывается один раз на блюдо, этап и визит. Конверсия — доля показов с добавлением,
        включая последующее удаление. Подтверждения считаются по времени принятия. Выручка не
        отслеживается.
      </p>
      <h2>По этапам</h2>
      <p>Показы / Выбор / Пропуски</p>
      {stages.map((s) => (
        <div className="bar" key={s}>
          {labels[s]} · {m.breakdown[s].join(' / ')}
          {m.breakdown[s].map((n, i) => (
            <i key={i} style={{ width: (100 * n) / Math.max(1, m.shown) + '%' }} />
          ))}
        </div>
      ))}
      <h2>Чаще выбирают</h2>
      {!m.popular.length && 'Нет данных'}
      {m.popular.map(([id, n]) => (
        <div key={id} className="bar">
          {items.find((i) => i.id === id)?.name || id} · {n}
          <i style={{ width: (100 * n) / m.popular[0][1] + '%' }} />
        </div>
      ))}
    </>
  )
}
function Order({ t, update }: { t: Ticket; update: (status: Status, reason: string) => void }) {
  const [reason, set] = useState('')
  return (
    <article className="order">
      <div className="spread">
        <h2>Стол № {t.table}</h2>
        <b className={t.status}>{statuses[t.status]}</b>
      </div>
      <small>{new Date(t.time).toLocaleString('ru-RU')}</small>
      {t.lines.map((l) => (
        <p className="spread" key={l.id}>
          {l.name}
          <span>
            {l.qty} × {money(l.price)}
          </span>
        </p>
      ))}
      <strong>Итого {money(total(t.lines))}</strong>
      {t.reason && <p>{t.reason}</p>}
      {t.status === 'new' && (
        <>
          <input
            aria-label="Комментарий"
            placeholder="Причина отказа или комментарий"
            maxLength={200}
            value={reason}
            onChange={(e) => set(e.target.value)}
          />
          <div className="actions">
            <button className="primary" onClick={() => update('accepted', reason)}>
              Принять
            </button>
            <button disabled={!reason.trim()} onClick={() => update('rejected', reason)}>
              Отклонить
            </button>
          </div>
        </>
      )}
      {t.status === 'accepted' && (
        <button className="primary" onClick={() => update('done', t.reason || '')}>
          Выполнено
        </button>
      )}
    </article>
  )
}
export default function Admin({ waiter = false }: { waiter?: boolean }) {
  const role = waiter ? 'waiter' : 'admin'
  const [token, save] = useState(sessionStorage.getItem(role) || '')
  const [tab, open] = useState(waiter ? 'Заявки' : 'Меню')
  const [config, set] = useState<Config>()
  const [orders, list] = useState<Ticket[]>()
  const [metrics, stats] = useState<Metrics>()
  const [days, period] = useState('7')
  const [error, warn] = useState('')
  const [query, search] = useState('')
  const [filter, select] = useState('')
  const [table, number] = useState('12')
  const [busy, lock] = useState(false)
  const [refresh, reload] = useState(0)
  function auth(key: string) {
    sessionStorage.setItem(role, key)
    save(key)
    set(undefined)
    list(undefined)
    stats(undefined)
  }
  function fail(e: Error & { status?: number }) {
    if (e.status === 401) auth('')
    warn(e.message)
  }
  async function run(task: () => Promise<void>) {
    lock(true)
    warn('')
    try {
      await task()
      reload((x) => x + 1)
    } catch (e) {
      fail(e as Error)
    } finally {
      lock(false)
    }
  }
  useEffect(() => {
    if (!token || busy) return
    let alive = true,
      timer: number
    async function load() {
      try {
        if (tab === 'Заявки') {
          const data = await api<Ticket[]>('waiter/orders', token)
          if (alive) list(data)
        } else {
          const data = await api<Config>('admin/state', token)
          if (alive) set(data)
          if (tab === 'Аналитика') {
            const m = await api<Metrics>('admin/analytics?days=' + days, token)
            if (alive) stats(m)
          }
        }
      } catch (e) {
        if (alive) fail(e as Error)
      } finally {
        if (alive) timer = window.setTimeout(load, 3500)
      }
    }
    load()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [tab, token, days, refresh, busy])
  const patch = (path: string, data: object) =>
    run(async () => {
      await api(path, token, data, 'PATCH')
    })
  const message = error && (
    <aside role="alert">
      {error}{' '}
      <button
        onClick={() => {
          warn('')
          reload((x) => x + 1)
        }}
      >
        Закрыть
      </button>
    </aside>
  )
  if (!token)
    return (
      <form
        className="login"
        onSubmit={(e) => {
          e.preventDefault()
          const password = new FormData(e.currentTarget).get('password')
          run(async () => auth((await api<{ token: string }>('login', '', { role, password })).token))
        }}
      >
        <b className="brand">Своё Шеф</b>
        <h1>{waiter ? 'Официант' : 'Администратор'}</h1>
        {message}
        <input
          name="password"
          required
          type="password"
          placeholder="Пароль"
          autoComplete="current-password"
        />
        <button className="primary" disabled={busy}>
          Войти
        </button>
      </form>
    )
  const filtered = config?.items.filter(
    (i) =>
      (!filter || (filter === 'stop' ? !i.available : i.category === filter)) &&
      i.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const shown = orders?.filter((o) => !filter || o.status === filter)
  return (
    <div className="dashboard">
      <nav>
        <b className="brand">Своё Шеф</b>
        {(waiter ? ['Заявки'] : ['Меню', 'Правила', 'QR-коды', 'Аналитика', 'Заявки']).map((t) => (
          <button
            key={t}
            aria-current={tab === t}
            onClick={() => {
              open(t)
              select('')
              warn('')
            }}
          >
            {t}
          </button>
        ))}
        <button
          onClick={() => {
            api('logout', token, {}).catch(() => {})
            auth('')
          }}
        >
          Выйти
        </button>
      </nav>
      <main>
        <h1>{tab}</h1>
        {message}
        <fieldset disabled={busy}>
          {tab === 'Заявки' ? (
            <>
              <select aria-label="Статус" value={filter} onChange={(e) => select(e.target.value)}>
                <option value="">Все статусы</option>
                {Object.entries(statuses).map(([s, name]) => (
                  <option key={s} value={s}>
                    {name}
                  </option>
                ))}
              </select>
              <div className="orders">
                {!shown
                  ? 'Загрузка…'
                  : !shown.length
                    ? 'Нет заявок'
                    : shown.map((t) => (
                        <Order
                          key={t.id}
                          t={t}
                          update={(status, reason) => patch('waiter/orders/' + t.id, { status, reason })}
                        />
                      ))}
              </div>
            </>
          ) : !config ? (
            'Загрузка…'
          ) : (
            <>
              {tab === 'Меню' && (
                <>
                  <div className="actions">
                    <input
                      placeholder="Найти блюдо"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    <select
                      aria-label="Категория"
                      value={filter}
                      onChange={(e) => select(e.target.value)}
                    >
                      <option value="">Все категории</option>
                      <option value="stop">Стоп-лист</option>
                      {Object.entries(categories).map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {!filtered?.length && 'Ничего не найдено'}
                  {filtered?.map((i) => (
                    <div className="line" key={i.id}>
                      <Photo id={i.id} />
                      <div>
                        {i.name}
                        <small>
                          {categories[i.category]} · {money(i.price)}
                        </small>
                      </div>
                      <button
                        className={i.available ? 'accepted' : 'rejected'}
                        onClick={() => patch('admin/menu/' + i.id, { available: !i.available })}
                      >
                        {i.available ? 'В стоп-лист' : 'Вернуть'}
                      </button>
                    </div>
                  ))}
                </>
              )}
              {tab === 'Правила' && (
                <>
                  <label>
                    Максимум рекомендаций
                    <select
                      value={config.rules.maxRecommendations}
                      onChange={(e) =>
                        patch('admin/rules', { maxRecommendations: Number(e.target.value) })
                      }
                    >
                      {[1, 2, 3].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={config.rules.allowAlcohol}
                      onChange={(e) => patch('admin/rules', { allowAlcohol: e.target.checked })}
                    />{' '}
                    Алкоголь для гостей 18+
                  </label>
                </>
              )}
              {tab === 'QR-коды' && (
                <>
                  <label>
                    Номер стола
                    <input maxLength={32} value={table} onChange={(e) => number(e.target.value)} />
                  </label>
                  {/^[а-яёa-z0-9_/-]{1,32}$/i.test(table) ? (
                    <a
                      download={'table-' + table + '.png'}
                      href={'/api/qr?tableId=' + encodeURIComponent(table)}
                    >
                      <img alt="QR стола" src={'/api/qr?tableId=' + encodeURIComponent(table)} />
                      Скачать QR
                    </a>
                  ) : (
                    'Проверьте номер'
                  )}
                </>
              )}
              {tab === 'Аналитика' && (
                <>
                  <select
                    aria-label="Период"
                    value={days}
                    onChange={(e) => {
                      period(e.target.value)
                      stats(undefined)
                    }}
                  >
                    {[1, 7, 30, 365].map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? 'За сутки' : 'За ' + n + ' дней'}
                      </option>
                    ))}
                  </select>
                  {metrics ? <Charts m={metrics} items={config.items} /> : 'Загрузка…'}
                </>
              )}
            </>
          )}
        </fieldset>
      </main>
    </div>
  )
}
