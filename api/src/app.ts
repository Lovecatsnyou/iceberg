import Fastify from 'fastify'
import { DatabaseSync } from 'node:sqlite'
import { registerVisits } from './visits'
import QRCode from 'qrcode'
import { createStore, type MenuItem, type Rules } from './store'
import { loadEngine, type Recommend, type Selection } from './engine'

const strings = { type: 'array', maxItems: 32, items: { type: 'string', minLength: 1, maxLength: 80 } }
const boolean = { type: 'boolean' }
const profile = {
  budget: { type: 'number', minimum: 0 },
  tastes: strings,
  allergies: strings,
  restrictions: strings,
  adult: boolean,
  optOut: boolean,
}
const selection = {
  type: 'object',
  required: ['profile', 'stage'],
  properties: {
    profile: { type: 'object', required: Object.keys(profile), properties: profile },
    stage: { enum: ['before_order', 'after_main', 'before_dessert'] },
    selectedMainId: { type: 'string' },
  },
}

interface Options {
  items?: MenuItem[]
  rules?: Rules
  recommend?: Recommend
  logger?: boolean
  database?: string
}

export function buildApp(options: Options = {}) {
  const app = Fastify({
    logger: options.logger ?? false,
    ajv: { customOptions: { coerceTypes: false, strictNumbers: true } },
  })
  const { state, revision, commit } = createStore(options.items, options.rules)
  const db = new DatabaseSync(options.database ?? ':memory:')
  app.addHook('onClose', async () => db.close())
  db.exec('CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY, value TEXT)')
  const stored = db.prepare('SELECT value FROM config WHERE id=1').get()
  if (stored) {
    const saved = JSON.parse(String(stored.value))
    Object.assign(state, { ...saved, items: state.items })
    for (const item of state.items) item.available = saved.available[item.id] ?? item.available
  }
  function save() {
    const rev = commit()
    const available = Object.fromEntries(state.items.map((i) => [i.id, i.available]))
    db.prepare('INSERT OR REPLACE INTO config VALUES(1,?)').run(
      JSON.stringify({ ...rev, rules: state.rules, available }),
    )
    return rev
  }
  const base = (process.env.GUEST_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')

  app.addHook('onRequest', async (_, reply) => {
    reply.header('Cache-Control', 'no-store')
  })
  registerVisits(app, db, state, selection)
  app.setNotFoundHandler((_, reply) => reply.code(404).send({ error: 'Маршрут не найден' }))
  app.setErrorHandler((err: Error & { statusCode?: number }, request, reply) => {
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.code(400).send({ error: err.message })
    }
    request.log.error({ err })
    return reply.code(500).send({ error: 'Внутренняя ошибка сервера' })
  })

  app.get('/api/health', async () => ({ ok: true }))
  app.get('/api/menu', async () => ({ ...revision(), items: state.items }))
  app.get('/api/admin/state', async () => state)

  app.patch<{ Params: { id: string }; Body: { available: boolean } }>(
    '/api/admin/menu/:id',
    {
      schema: { body: { type: 'object', required: ['available'], properties: { available: boolean } } },
    },
    async ({ params, body }, reply) => {
      const item = state.items.find((i) => i.id === params.id)
      if (!item) return reply.code(404).send({ error: 'Позиция не найдена' })
      item.available = body.available
      return { ...save(), item }
    },
  )

  app.patch<{ Body: Partial<Rules> }>(
    '/api/admin/rules',
    {
      schema: {
        body: {
          type: 'object',
          properties: { maxRecommendations: { enum: [1, 2, 3] }, allowAlcohol: boolean },
        },
      },
    },
    async ({ body }, reply) => {
      const { maxRecommendations, allowAlcohol } = body
      if (maxRecommendations === undefined && allowAlcohol === undefined) {
        return reply.code(400).send({ error: 'Укажите maxRecommendations или allowAlcohol' })
      }
      if (maxRecommendations !== undefined) state.rules.maxRecommendations = maxRecommendations
      if (allowAlcohol !== undefined) state.rules.allowAlcohol = allowAlcohol
      return { ...save(), rules: state.rules }
    },
  )

  app.post<{ Body: Selection }>(
    '/api/recommend',
    { schema: { body: selection } },
    async ({ body }, reply) => {
      const { profile, stage, selectedMainId } = body
      if (
        (stage === 'after_main' || selectedMainId !== undefined) &&
        !state.items.some((i) => i.id === selectedMainId && i.category === 'main')
      ) {
        return reply.code(400).send({ error: 'Укажите selectedMainId основного блюда из меню' })
      }
      const recommend = options.recommend ?? (await loadEngine())
      if (!recommend) throw new Error('Отсутствует shared/recommend.ts')
      const result = recommend({ profile, stage, selectedMainId, menu: state.items, rules: state.rules })
      return { ...result, version: state.version }
    },
  )

  app.get<{ Querystring: { tableId?: string } }>('/api/qr', async ({ query }, reply) => {
    const { tableId } = query
    if (typeof tableId !== 'string' || !/^[а-яёa-z0-9_/-]{1,32}$/i.test(tableId)) {
      return reply.code(400).send({ error: 'Укажите tableId' })
    }
    const url = base + '/g/' + encodeURIComponent(tableId)
    if (url.length > 2300) return reply.code(400).send({ error: 'Слишком длинный URL для QR' })
    return reply.type('image/png').send(await QRCode.toBuffer(url))
  })
  return app
}
