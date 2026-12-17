import { createServer } from 'node:http'
import { isIPv4 } from 'node:net'
import { readFileSync, readdirSync } from 'node:fs'
import { buildApp } from './app'
import { loadEngine } from './engine'

const ip = process.argv[2]
if (!isIPv4(ip) || ip === '0.0.0.0') throw new Error('Не указан IPv4 Wi-Fi')
const guestPort = Number(process.env.DEMO_GUEST_PORT || 5180)
const staffPort = Number(process.env.DEMO_STAFF_PORT || 5173)
const guest = ip + ':' + guestPort
const admin = '127.0.0.1:' + staffPort
process.env.GUEST_BASE_URL = 'http://' + guest
delete process.env.MENU_PATH
const recommend = await loadEngine()
if (!recommend) throw new Error('Не найден модуль подбора')
const app = buildApp({ recommend, database: process.env.DB_PATH || 'demo.sqlite' })
const dist = new URL('../../web/dist/', import.meta.url)
const html = readFileSync(new URL('index.html', dist))
const photos = readFileSync(new URL('menu.webp', dist))
const page = async () => html
app.addHook('onRequest', async (req, reply) => {
  const local = req.raw.socket.localPort === staffPort && req.raw.socket.localAddress === '127.0.0.1'
  const host = local ? admin : guest
  const path = req.url.split('?')[0]
  if (req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)) {
    return reply.code(403).send({ error: 'Доступ закрыт' })
  }
  if (!local && !(
    (req.method === 'GET' && (['/api/menu', '/api/visit', '/menu.webp'].includes(path) || /^\/g\/[^/]+$/.test(path) ||
      /^\/assets\/[\w.-]+$/.test(path))) ||
    (req.method === 'POST' && ['/api/recommend', '/api/visits', '/api/visit'].includes(path))
  )) return reply.code(404).send({ error: 'Маршрут не найден' })
  if (path === '/admin' || path === '/waiter' || path.startsWith('/g/')) reply.type('text/html; charset=utf-8')
})
app.get('/admin', page)
app.get('/waiter', page)
app.get('/menu.webp', async (_, reply) => reply.type('image/webp').send(photos))
app.get('/g/:table', page)
for (const name of readdirSync(new URL('assets/', dist))) {
  if (!/^[\w-]+\.(js|css)$/.test(name)) continue
  const file = readFileSync(new URL('assets/' + name, dist))
  app.get('/assets/' + name, async (_, reply) =>
    reply.type(name.endsWith('.js') ? 'text/javascript' : 'text/css').send(file))
}
app.get('/demo-info', async () => ({ guest: 'http://' + guest + '/g/12', visits: true }))
await app.listen({ host: '127.0.0.1', port: staffPort })
const wifi = createServer((req, res) => app.routing(req, res))
wifi.listen(guestPort, ip, () => {
  console.log('Гость: http://' + guest + '/g/12')
  console.log('Админка и QR: http://' + admin + '/admin')
})
