import { useCallback, useEffect, useState } from 'react'
import type { MenuItem } from '../lib/guestApi'
import './Admin.css'

interface Rules {
  maxRecommendations: 1 | 2 | 3
  allowAlcohol: boolean
}

interface AdminState {
  version: number
  updatedAt: string
  rules: Rules
  items: MenuItem[]
}

interface MenuPatchResponse {
  version: number
  updatedAt: string
  item: MenuItem
}

interface RulesPatchResponse {
  version: number
  updatedAt: string
  rules: Rules
}

const CATEGORY_LABELS: Record<MenuItem['category'], string> = {
  snack: 'закуска',
  main: 'основное',
  side: 'гарнир',
  dessert: 'десерт',
  drink: 'напиток',
  wine: 'вино',
}

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })

  if (!response.ok) {
    const data = (await response
      .json()
      .catch(() => null)) as { error?: string } | null
    throw new Error(data?.error ?? `Ошибка запроса (${response.status})`)
  }

  return (await response.json()) as T
}

function loadState(): Promise<AdminState> {
  return apiRequest<AdminState>('/api/admin/state')
}

function patchItem(id: string, available: boolean): Promise<MenuPatchResponse> {
  return apiRequest<MenuPatchResponse>(
    `/api/admin/menu/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ available }),
    },
  )
}

function patchRules(patch: Partial<Rules>): Promise<RulesPatchResponse> {
  return apiRequest<RulesPatchResponse>('/api/admin/rules', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export default function Admin() {
  const [state, setState] = useState<AdminState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [savingRules, setSavingRules] = useState(false)
  const [tableId, setTableId] = useState('12')
  const [qrNonce, setQrNonce] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setState(await loadState())
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Не удалось загрузить состояние',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function toggleAvailability(item: MenuItem) {
    if (savingId) return
    setSavingId(item.id)
    setError(null)

    try {
      const result = await patchItem(item.id, !item.available)
      setState((current) =>
        current
          ? {
              ...current,
              version: result.version,
              updatedAt: result.updatedAt,
              items: current.items.map((entry) =>
                entry.id === result.item.id ? result.item : entry,
              ),
            }
          : current,
      )
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Не удалось изменить наличие',
      )
    } finally {
      setSavingId(null)
    }
  }

  async function updateRules(patch: Partial<Rules>) {
    setSavingRules(true)
    setError(null)

    try {
      const result = await patchRules(patch)
      setState((current) =>
        current
          ? {
              ...current,
              version: result.version,
              updatedAt: result.updatedAt,
              rules: result.rules,
            }
          : current,
      )
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Не удалось изменить правило',
      )
    } finally {
      setSavingRules(false)
    }
  }

  const qrTableId = tableId.trim() || '12'
  const guestPath = `/g/${encodeURIComponent(qrTableId)}`
  const qrUrl = `/api/qr?tableId=${encodeURIComponent(qrTableId)}&n=${qrNonce}`

  return (
    <main className="admin-page">
      <header className="admin-header">
        <p className="admin-kicker">Своё Шеф · панель ресторана</p>
        <h1>Меню и правила</h1>
        <p className="admin-subtitle">
          Изменения сразу попадают к гостю на странице по QR-коду.
        </p>
      </header>

      {error && (
        <div className="admin-error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="admin-secondary"
            onClick={() => void load()}
          >
            Обновить данные
          </button>
        </div>
      )}

      {state && (
        <>
          <p className="admin-meta">
            Версия меню: <strong>{state.version}</strong> · обновлено{' '}
            {new Date(state.updatedAt).toLocaleTimeString('ru-RU', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>

          <section className="admin-card">
            <div className="admin-section-head">
              <div>
                <p className="admin-kicker">Правила ресторана</p>
                <h2>Что можно рекомендовать</h2>
              </div>
              <span className="admin-version">v{state.version}</span>
            </div>

            <div className="admin-rules">
              <label className="admin-field">
                <span>Максимум рекомендаций</span>
                <select
                  value={state.rules.maxRecommendations}
                  disabled={savingRules}
                  onChange={(event) =>
                    void updateRules({
                      maxRecommendations: Number(event.target.value) as
                        | 1
                        | 2
                        | 3,
                    })
                  }
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                </select>
              </label>

              <label className="admin-check">
                <input
                  type="checkbox"
                  checked={state.rules.allowAlcohol}
                  disabled={savingRules}
                  onChange={(event) =>
                    void updateRules({ allowAlcohol: event.target.checked })
                  }
                />
                <span>Показывать алкоголь (только гостям 18+)</span>
              </label>
            </div>
          </section>

          <section className="admin-card">
            <div className="admin-section-head">
              <div>
                <p className="admin-kicker">Вход для гостя</p>
                <h2>QR-код стола</h2>
              </div>
            </div>

            <div className="admin-qr">
              <img
                src={qrUrl}
                alt={`QR-код для стола ${qrTableId}`}
                width={200}
                height={200}
              />
              <div className="admin-qr-info">
                <label className="admin-field">
                  <span>Номер стола</span>
                  <input
                    value={tableId}
                    onChange={(event) => setTableId(event.target.value)}
                    placeholder="12"
                  />
                </label>
                <p className="admin-hint">
                  Ссылка: <code>{guestPath}</code>
                </p>
                <div className="admin-inline-actions">
                  <a
                    className="admin-link"
                    href={guestPath}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Открыть страницу гостя
                  </a>
                  <button
                    type="button"
                    className="admin-secondary"
                    onClick={() => setQrNonce((value) => value + 1)}
                  >
                    Обновить QR
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="admin-card">
            <div className="admin-section-head">
              <div>
                <p className="admin-kicker">Меню</p>
                <h2>Наличие позиций</h2>
              </div>
              <span className="admin-version">{state.items.length} позиций</span>
            </div>

            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Позиция</th>
                    <th>Категория</th>
                    <th>Цена</th>
                    <th>Наличие</th>
                  </tr>
                </thead>
                <tbody>
                  {state.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.name}</strong>
                        <span className="admin-id">{item.id}</span>
                      </td>
                      <td>{CATEGORY_LABELS[item.category]}</td>
                      <td>{item.price} ₽</td>
                      <td>
                        <button
                          type="button"
                          className={
                            item.available
                              ? 'admin-toggle is-on'
                              : 'admin-toggle'
                          }
                          disabled={savingId === item.id}
                          onClick={() => void toggleAvailability(item)}
                        >
                          {savingId === item.id
                            ? '…'
                            : item.available
                              ? 'В наличии'
                              : 'Стоп-лист'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {!state && loading && <p className="admin-hint">Загружаем меню…</p>}
      {!state && !loading && !error && (
        <p className="admin-hint">Нет данных о меню.</p>
      )}
    </main>
  )
}
