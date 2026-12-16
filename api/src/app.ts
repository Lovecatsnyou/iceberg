import Fastify from 'fastify'
import cors from '@fastify/cors'
import QRCode from 'qrcode'
import { createStore, type MenuItem, type Rules } from './store'
import { loadEngine, type Recommend, type Selection } from './engine'

const strings = { type: 'array', items: { type: 'string' } }
const boolean = { type: 'boolean' }
const profile = {
  budget: { type: 'number', minimum: 0 },
  tastes: strings, allergies: strings, restrictions: strings,
  adult: boolean, optOut: boolean
}
const selection = {
  type: 'object', required: ['profile', 'stage'],
  properties: {
    profile: { type: 'object', required: Object.keys(profile), properties: profile },
    stage: { enum: ['before_order', 'after_main', 'before_dessert'] },
    selectedMainId: { type: 'string' }
  }
}

interface Options {
  items?: MenuItem[]
  rules?: Rules
  recommend?: Recommend
  logger?: boolean
}

export function buildApp(options: Options = {}) {
  const app = Fastify({
    logger: options.logger ?? false,
    ajv: { customOptions: { coerceTypes: false, strictNumbers: true } }
  })
  const { state, revision, commit } = createStore(options.items, options.rules)
  const base = (process.env.GUEST_BASE_URL || 'http://localhost:5173').replace(/\/+$/, '')

  app.addHook('onRequest', async (_, reply) => {
    reply.header('Cache-Control', 'no-store')
  })
  app.register(cors, { origin: true, methods: ['GET', 'POST', 'PATCH'] })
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

  app.patch<{ Params: { id: string }, Body: { available: boolean } }>(
    '/api/admin/menu/:id', {
      schema: { body: { type: 'object', required: ['available'], properties: { available: boolean } } }
    }, async ({ params, body }, reply) => {
      const item = state.items.find(i => i.id === params.id)
      if (!item) return reply.code(404).send({ error: 'Позиция не найдена' })
      item.available = body.available
      return { ...commit(), item }
    })

  app.patch<{ Body: Partial<Rules> }>('/api/admin/rules', {
    schema: { body: {
      type: 'object',
      properties: { maxRecommendations: { enum: [1, 2, 3] }, allowAlcohol: boolean }
    } }
  }, async ({ body }, reply) => {
    const { maxRecommendations, allowAlcohol } = body
    if (maxRecommendations === undefined && allowAlcohol === undefined) {
      return reply.code(400).send({ error: 'Укажите maxRecommendations или allowAlcohol' })
    }
    if (maxRecommendations !== undefined) state.rules.maxRecommendations = maxRecommendations
    if (allowAlcohol !== undefined) state.rules.allowAlcohol = allowAlcohol
    return { ...commit(), rules: state.rules }
  })

  app.post<{ Body: Selection }>('/api/recommend', { schema: { body: selection } },
    async ({ body }, reply) => {
      const { profile, stage, selectedMainId } = body
      if ((stage === 'after_main' || selectedMainId !== undefined) &&
          !state.items.some(i => i.id === selectedMainId && i.category === 'main')) {
        return reply.code(400).send({ error: 'Укажите selectedMainId основного блюда из меню' })
      }
      const recommend = options.recommend ?? await loadEngine()
      if (!recommend) throw new Error('Отсутствует shared/recommend.ts')
      const result = recommend({ profile, stage, selectedMainId, menu: state.items, rules: state.rules })
      return { ...result, version: state.version }
    })

  app.get<{ Querystring: { tableId?: string } }>('/api/qr', async ({ query }, reply) => {
    const { tableId } = query
    if (typeof tableId !== 'string' || !tableId.trim()) {
      return reply.code(400).send({ error: 'Укажите tableId' })
    }
    const url = base + '/g/' + encodeURIComponent(tableId)
    if (url.length > 2300) return reply.code(400).send({ error: 'Слишком длинный URL для QR' })
    return reply.type('image/png').send(await QRCode.toBuffer(url))
  })
  return app
}

