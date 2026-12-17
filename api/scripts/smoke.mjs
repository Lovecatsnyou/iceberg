process.env.DB_PATH=':memory:'
process.env.ADMIN_PASSWORD='smoke'
let authorization=''
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { loadEngine } from '../src/engine.ts'

process.env.MENU_PATH = fileURLToPath(new URL('../fixtures/menu.json', import.meta.url))
process.env.PORT ??= '0'
const { app } = await import('../src/server.ts')
const base = 'http://127.0.0.1:' + app.server.address().port + '/api/'
async function check(path, method = 'GET', body, status = 200) {
  const res = await fetch(base + path, {
    method, headers: body ? { authorization,'Content-Type': 'application/json' } : {authorization},
    body: JSON.stringify(body)
  })
  assert.equal(res.status, status, path)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  console.log(method, path, status)
  return res.headers.get('content-type') === 'image/png' ? res.arrayBuffer() : res.json()
}
try {
  authorization='Bearer '+(await check('login','POST',{role:'admin',password:'smoke'})).token
  assert.deepEqual(await check('health'), { ok: true })
  assert.equal((await check('admin/state')).version, 1)
  assert.equal((await check('admin/menu/water', 'PATCH', { available: false })).version, 2)
  assert.equal((await check('admin/rules', 'PATCH', { maxRecommendations: 2 })).version, 3)
  const menu = await check('menu?tableId=12')
  assert.equal(menu.version, 3)
  assert.equal(menu.items.find(i => i.id === 'water').available, false)
  await check('recommend', 'POST', {}, 400)
  if (await loadEngine()) {
    const result = await check('recommend', 'POST', {
      stage: 'before_order',
      profile: { budget: 800, tastes: [], allergies: [], restrictions: [], adult: false, optOut: false }
    })
    assert.equal(result.version, 3)
  } else console.log('SKIP recommend 200: missing shared/recommend.ts')
  assert.ok((await check('qr?tableId=12')).byteLength > 8)
} finally {
  await app.close()
}
