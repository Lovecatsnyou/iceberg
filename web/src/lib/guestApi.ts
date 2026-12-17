export type { GuestProfile } from '../../../shared/types'
export async function api<T>(
  path: string,
  token = '',
  body?: unknown,
  method = body ? 'POST' : 'GET',
): Promise<T> {
  const send = () => fetch('/api/' + path, {
    signal: AbortSignal.timeout(8000),
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: JSON.stringify(body),
  })
  // Never replay mutations: a request may already have reached the waiter.
  let res: Response
  try {
    res = await send()
  } catch (error) {
    if (method !== 'GET') throw error
    await new Promise(resolve => setTimeout(resolve, 600))
    res = await send()
    return readResponse<T>(res)
  }
  if (method === 'GET' && [502, 503, 504].includes(res.status)) {
    await new Promise(resolve => setTimeout(resolve, 600))
    res = await send()
  }
  return readResponse<T>(res)
}

async function readResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    throw Object.assign(new Error(error.error || 'Сервер недоступен'), { status: res.status })
  }
  return res.json()
}
export const money = (n: number) => n.toLocaleString('ru-RU') + ' ₽'
