export type { GuestProfile } from '../../../shared/types'
export async function api<T>(
  path: string,
  token = '',
  body?: unknown,
  method = body ? 'POST' : 'GET',
): Promise<T> {
  const res = await fetch('/api/' + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    throw Object.assign(new Error(error.error || 'Сервер недоступен'), { status: res.status })
  }
  return res.json()
}
export const money = (n: number) => n.toLocaleString('ru-RU') + ' ₽'
