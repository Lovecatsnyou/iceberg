import { beforeEach, afterEach, test, expect, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApp } from './app'
import menu from '../../data/menu.json'
import type { MenuItem } from './store'
let app: ReturnType<typeof buildApp>,
  dir: string,
  database: string,
  guest: string,
  admin: string,
  waiter: string,
  id: string
const profile = { adult: false, optOut: false, tastes: [], allergies: [], restrictions: [], budget: 900 }
async function call(path: string, key = '', payload?: object, status = 200, patch = false) {
  const res = await app.inject({
    url: '/api/' + path,
    method: patch ? 'PATCH' : payload ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + key },
    payload,
  })
  expect(res.statusCode, res.body).toBe(status)
  return res.json()
}
const act = (action: string, revision = 0, extra = {}, status = 200) =>
  call('visit', guest, { stage: 'before_order', profile, action, revision, ...extra }, status)
const login = async (role: string) => (await call('login', '', { role, password: role })).token
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ice-'))
  database = join(dir, 'db')
  vi.stubEnv('ADMIN_PASSWORD', 'admin')
  vi.stubEnv('WAITER_PASSWORD', 'waiter')
  app = buildApp({ database })
  admin = await login('admin')
  waiter = await login('waiter')
  guest = (await call('visits', '', { table: '12' })).token
  id = (await act('show')).items[0].id
})
afterEach(async () => {
  await app.close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true })
})
const add = () => act('set', 0, { id, qty: 2 })
test('выбор, количество, удаление и завершение', async () => {
  expect((await add()).visit.lines[0].qty).toBe(2)
  expect((await act('show', 1)).items.map((i: any) => i.id)).not.toContain(id)
  await act('set', 1, { id, qty: 0 })
  expect((await act('finish', 2)).visit.finished).toBe(true)
  expect(await call('waiter/orders', waiter)).toHaveLength(0)
})
test('пропуск, уникальные показы и неизвестные ограничения', async () => {
  await act('skip', 0, { id })
  expect((await act('show', 1)).items.map((i: any) => i.id)).not.toContain(id)
  for (const field of ['allergies', 'restrictions'])
    expect((await act('show', 1, { profile: { ...profile, [field]: ['киви'] } })).items).toEqual([])
  expect((await call('admin/analytics', admin)).skipped).toBe(1)
})
test('стоп-лист, правила и черновик после рестарта', async () => {
  await add()
  await call('admin/menu/' + id, admin, { available: false }, 200, true)
  await call('admin/rules', admin, { allowAlcohol: false }, 200, true)
  await app.close()
  app = buildApp({ database })
  expect((await call('visit', guest)).lines[0].id).toBe(id)
  expect((await call('admin/state', await login('admin'))).rules.allowAlcohol).toBe(false)
  await act('send', 1, {}, 409)
})
test('цена и ограничения проверяются заново', async () => {
  await add()
  await act('send', 1, { profile: { ...profile, restrictions: ['киви'] } }, 409)
  await app.close()
  app = buildApp({
    database,
    items: menu.map((i) => (i.id === id ? { ...i, price: i.price + 1 } : i)) as MenuItem[],
  })
  await act('send', 1, {}, 409)
})
test('повтор, подтверждение, аналитика', async () => {
  const price = (await add()).visit.lines[0].price
  const t = (await act('send', 1, { price: 1, status: 'done' })).visit.ticket
  expect(t.status).toBe('new')
  expect((await act('send', 1)).visit.ticket.id).toBe(t.id)
  expect(await call('waiter/orders', waiter)).toHaveLength(1)
  expect((await call('admin/analytics', admin)).amount).toBe(0)
  for (const status of ['accepted', 'done']) {
    await call('waiter/orders/' + t.id, waiter, { status }, 200, true)
    expect((await call('visit', guest)).ticket.status).toBe(status)
  }
  expect(await call('admin/analytics?days=1', admin)).toMatchObject({
    sessions: 1,
    added: 1,
    amount: 2 * price,
    confirmed: 1,
  })
})
test('отказ требует причину', async () => {
  await add()
  const path = 'waiter/orders/' + (await act('send', 1)).visit.ticket.id
  await call(path, waiter, { status: 'rejected' }, 400, true)
  await call(path, waiter, { status: 'rejected', reason: 'Нет' }, 200, true)
  expect((await call('visit', guest)).ticket.reason).toBe('Нет')
})
test('изоляция ролей и гостей одного стола', async () => {
  await add()
  await act('send', 1)
  const other = (await call('visits', '', { table: '12' })).token
  expect((await call('visit', other)).ticket).toBeUndefined()
  await call('admin/state', waiter, undefined, 403)
  await call('admin/state', '', undefined, 401)
  await call('waiter/orders', guest, undefined, 401)
  await call('login', '', { role: 'admin', password: 'wrong' }, 401)
  await call('visit', admin, undefined, 401)
})

test('остальные карточки доступны после выбора, повторная выдача исключает выбранное', async () => {
  const { items } = await act('show')
  expect(items.length).toBeGreaterThan(1)
  for (const [revision, item] of items.entries()) {
    await act('set', revision, { id: item.id, qty: 1 })
  }
  const next = await act('show', items.length)
  expect(next.visit.lines).toHaveLength(items.length)
  for (const item of items) {
    expect(next.items).not.toContainEqual(expect.objectContaining({ id: item.id }))
  }
})

test('изменение стоп-листа отменяет добавление из старой выдачи', async () => {
  await call('admin/menu/' + id, admin, { available: false }, 200, true)
  await act('set', 0, { id, qty: 1 }, 409)
  expect((await call('visit', guest)).lines).toEqual([])
})

test('заказ из меню без показов и конверсии рекомендаций', async () => {
  guest = (await call('visits', '', { table: '5' })).token
  const manual = { ...profile, optOut: true }
  const before = await call('admin/analytics', admin)
  const show = await act('show', 0, { profile: manual })
  expect(show.items).toEqual([])
  expect(show.menuIds).toContain('pasta-carbonara')
  expect(show.menuIds).not.toContain('merlot')
  await act('set', 0, { profile: manual, id: 'pasta-carbonara', qty: 1 })
  const t = (await act('send', 1, { profile: manual })).visit.ticket
  await call('waiter/orders/' + t.id, waiter, { status: 'accepted' }, 200, true)
  expect(await call('admin/analytics', admin)).toMatchObject({
    shown: before.shown,
    added: 0,
    amount: 0,
    manualAmount: 690,
  })
})
test('ручной выбор не обходит фильтры, повторная проверка при отправке', async () => {
  const manual = { ...profile, optOut: true, allergies: ['орехи'] }
  for (const id of ['merlot', 'tiramisu', 'brownie', 'shrimp', 'steak-ribeye']) {
    await act('set', 0, { profile: manual, id, qty: 1 }, 409)
  }
  await act('set', 0, { profile: manual, id: 'water', qty: 1 })
  await act('send', 1, { profile: { ...manual, restrictions: ['киви'] } }, 409)
})
test('смена режима сохраняет выбранную рекомендацию и ручную позицию', async () => {
  await add()
  const manual = { ...profile, optOut: true }
  await act('set', 1, { profile: manual, id: 'eggplant', qty: 1 })
  expect((await act('show', 2)).visit.lines).toHaveLength(2)
  expect((await act('send', 2, { profile: manual })).visit.ticket.lines).toHaveLength(2)
})

test('основные блюда и категории дополнений разделены, фильтры применяются до лимита', async () => {
  const stage = 'after_main'
  const main = await act('show', 0, { stage, profile: { ...profile, allergies: ['молоко'] } })
  expect(main.mainIds).not.toContain('steak-ribeye')
  expect(main.mainIds).toContain('salmon')
  expect(main.items).toEqual([])
  await call('admin/rules', admin, { maxRecommendations: 1 }, 200, true)
  const context = { stage, selectedMainId: 'steak-ribeye' }
  const sides = await act('show', 0, { ...context, section: 'side' })
  expect(sides.sections).toEqual(expect.arrayContaining(['salad', 'drink', 'side']))
  expect(sides.sections).not.toContain('wine')
  expect(sides.items).toHaveLength(1)
  expect(sides.items[0].id).not.toBe('salad')
  const salad = await act('show', 0, { ...context, section: 'salad' })
  expect(salad.items.map((i: { id: string }) => i.id)).toEqual(['salad'])
  await call('admin/menu/salad', admin, { available: false }, 200, true)
  expect((await act('show', 0, { ...context, section: 'salad' })).items).toEqual([])
})

test('основное в заказе один раз, с серверной ценой и количеством', async () => {
  const fish = { id: 'salmon', mainPrice: 990 }
  await act('main', 0, { ...fish, mainPrice: 1 }, 409)
  await act('main', 0, { ...fish, profile: { ...profile, allergies: ['рыба'] } }, 409)
  await act('main', 0, { id: 'steak-ribeye', mainPrice: 1200 })
  await act('main', 1, fish)
  await act('set', 2, { id: 'salmon', qty: 2 })
  await act('main', 3, fish)
  const t = (await act('send', 4)).visit.ticket
  expect(t.lines).toEqual([{ id: 'salmon', name: 'Лосось на гриле', price: 990, qty: 2, stage: 'menu' }])
  expect((await call('waiter/orders', waiter))[0].lines).toEqual(t.lines)
})
test('удаление основного сохраняет выбранный салат', async () => {
  const selection = { stage: 'after_main', selectedMainId: 'salmon', section: 'salad' }
  await act('main', 0, { id: 'salmon', mainPrice: 990 })
  await act('show', 1, selection)
  await act('set', 1, { ...selection, id: 'salad', qty: 1 })
  await act('set', 2, { id: 'salmon', qty: 0 })
  const sent = await act('send', 3)
  expect(sent.visit.mainId).toBeUndefined()
  expect(sent.visit.ticket.lines.map((l: { id: string }) => l.id)).toEqual(['salad'])
})
