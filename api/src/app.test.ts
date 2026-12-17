import { afterEach, expect, test, vi } from 'vitest'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import fixture from '../fixtures/menu.json'
import { buildApp } from './app'
import { loadEngine, type Recommend } from './engine'
import type { MenuItem } from './store'

const items = fixture as MenuItem[]
const profile = { budget: 800, tastes: [], allergies: [], restrictions: [], adult: false, optOut: false }
const request = { stage: 'before_order', profile } as const
const result = { items: [{ id: 'water', reasons: ['пример'], score: 1 }], excluded: [], noMatch: false }
const recommend = vi.fn<Recommend>(() => result)
let app: ReturnType<typeof buildApp>
async function setup(engine: Recommend = recommend) {
  app = buildApp({ items, recommend: engine })
  vi.stubEnv('ADMIN_PASSWORD','test')
  const login=await app.inject({method:'POST',url:'/api/login',payload:{role:'admin',password:'test'}})
  const headers={authorization:'Bearer '+login.json().token}
  return headers
}
afterEach(async () => {
  await app?.close()
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

test('health, public menu and admin state', async () => {
  const headers=await setup()
  expect((await app.inject('/api/health')).json()).toEqual({ ok: true })
  const menu = await app.inject('/api/menu?tableId=12')
  expect(menu.headers['cache-control']).toBe('no-store')
  expect(menu.json()).toEqual({ version: 1, items, updatedAt: expect.any(String) })
  expect((await app.inject({url:'/api/admin/state',headers})).json()).toEqual({
    ...menu.json(), rules: { maxRecommendations: 3, allowAlcohol: true }
  })
})

test('shared revision, repeated writes, partial rules and unavailable selected main', async () => {
  const headers=await setup()
  for (const version of [2, 3]) {
    const res = await app.inject({ headers, method: 'PATCH', url: '/api/admin/menu/steak-ribeye', payload: { available: false } })
    expect(res.json()).toMatchObject({ version, item: { available: false } })
    const menu = (await app.inject('/api/menu')).json()
    expect(menu.version).toBe(version)
    expect(menu.updatedAt).toBe(res.json().updatedAt)
    expect(menu.items[0].available).toBe(false)
  }
  const rules = { maxRecommendations: 3, allowAlcohol: false }
  const patch = await app.inject({ headers, method: 'PATCH', url: '/api/admin/rules', payload: { allowAlcohol: false, extra: 1 } })
  expect(patch.json().rules).toEqual(rules)
  const payload = { profile: { ...profile, optOut: true }, stage: 'after_main', selectedMainId: items[0].id }
  const res = await app.inject({ method: 'POST', url: '/api/recommend', payload: { ...payload, tableId: '12' } })
  expect(res.statusCode).toBe(200)
  expect(res.json()).toEqual({ ...result, version: 4 })
  expect(recommend).toHaveBeenCalledWith({ ...payload, rules, menu: expect.arrayContaining([expect.objectContaining({ available: false })]) })
  expect((await app.inject('/api/menu')).json().version).toBe(4)
  expect(items[0].available).toBe(true)
})

test('invalid updates are atomic', async () => {
  const headers=await setup()
  for (const payload of [{}, { extra: true }, { maxRecommendations: 0 }, { maxRecommendations: 4 },
    { maxRecommendations: 1.5 }, { maxRecommendations: '2' }, { maxRecommendations: 2, allowAlcohol: 'false' }]) {
    expect((await app.inject({ headers, method: 'PATCH', url: '/api/admin/rules', payload })).statusCode).toBe(400)
  }
  for (const payload of [{}, { available: 'true' }]) {
    expect((await app.inject({ headers, method: 'PATCH', url: '/api/admin/menu/water', payload })).statusCode).toBe(400)
  }
  expect((await app.inject({ headers, method: 'PATCH', url: '/api/admin/menu/missing', payload: { available: true } })).statusCode).toBe(404)
  expect((await app.inject({url:'/api/admin/state',headers})).json()).toMatchObject({ version: 1, rules: { maxRecommendations: 3 } })
})

test('bad profile, stage or main never reaches engine', async () => {
  const headers=await setup()
  for (const payload of [{}, { ...request, stage: 'after_main' }, { ...request, stage: 'other' },
    { ...request, selectedMainId: 'water' }, { ...request, selectedMainId: 'unknown' },
    ...[{ budget: -1 }, { budget: '0' }, { tastes: [2] }, { allergies: null }, { restrictions: {} },
      { adult: 1 }, { optOut: 'false' }].map(p => ({ ...request, profile: { ...profile, ...p } }))]) {
    const response = await app.inject({ method: 'POST', url: '/api/recommend', payload })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: expect.any(String) })
  }
  expect(recommend).not.toHaveBeenCalled()
})

test('QR round trip and invalid parameters', async () => {
  vi.stubEnv('GUEST_BASE_URL', 'https://guest.example/')
  const headers=await setup()
  for (const url of ['/api/qr', '/api/qr?tableId=', '/api/qr?tableId=1&tableId=2']) {
    expect((await app.inject(url)).statusCode).toBe(400)
  }
  const res = await app.inject('/api/qr?tableId=12%2FA')
  expect(res.headers['content-type']).toBe('image/png')
  expect(res.headers['cache-control']).toBe('no-store')
  const png = PNG.sync.read(res.rawPayload)
  expect(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data).toBe('https://guest.example/g/12%2FA')
})

test('error envelope hides engine details', async () => {
  await setup(() => { throw new Error('private') })
  const res = await app.inject({ method: 'POST', url: '/api/recommend', payload: request })
  expect(res.statusCode).toBe(500)
  expect(res.body).not.toContain('private')
  const missing = await app.inject('/missing')
  expect(missing.statusCode).toBe(404)
  expect(missing.json()).toEqual({ error: expect.any(String) })
})

const real = await loadEngine()
test.skipIf(!real)('shared engine integration', async () => {
  app = buildApp({ items })
  const res = await app.inject({ method: 'POST', url: '/api/recommend', payload: request })
  expect(res.statusCode).toBe(200)
  expect(res.json()).toEqual({ ...real!({ ...request, menu: items, rules: { allowAlcohol: true, maxRecommendations: 3 } }), version: 1 })
})
