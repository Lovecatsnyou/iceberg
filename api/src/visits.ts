import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { recommend, menuIssue, profileWarning } from '../../shared/recommend'
import type { MenuItem, Rules, Stage, ScoredItem } from '../../shared/types'
import { total, type Visit, type Ticket, type Status, type Metrics } from '../../shared/visit'
import { pairingSections, type PairingSection } from '../../shared/visit'
import type { Selection } from './engine'

const token = () => randomBytes(32).toString('hex')
const hash = (v: string) => createHash('sha256').update(v).digest()
const bearer = (r: FastifyRequest) =>
  r.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] || ''
type Action = Selection & {
  action: 'main' | 'show' | 'set' | 'skip' | 'send' | 'finish'
  section?: PairingSection
  id?: string
  mainPrice?: number
  qty?: number
  revision: number
}
type State = { items: MenuItem[]; rules: Rules; version: number }
function group(i: MenuItem) {
  if (i.category === 'wine') return 'wine'
  if (i.id.includes('potato')) return 'potato'
  if (['coffee', 'cappuccino'].includes(i.id)) return 'coffee'
  if (['brownie', 'fondant'].includes(i.id)) return 'chocolate'
  return i.ingredients[0] || i.id
}
// Keep all hard filters in recommend. A single candidate cannot be lost to top-N truncation.
function eligible(state: State, a: Selection, id: string, stage: Stage) {
  return recommend({
    ...a,
    profile: { ...a.profile, optOut: false },
    stage,
    rules: state.rules,
    menu: state.items.filter((i) => i.id === id || i.id === a.selectedMainId),
  }).items.find((x) => x.id === id)
}
function pairingSection(item: MenuItem) {
  if (item.category === 'side' && /салат/i.test(item.name)) return 'salad'
  return item.category
}
function suggestions(state: State, a: Action, v: Visit) {
  const chosen = state.items.filter((i) => v.lines.some((l) => l.id === i.id))
  const pool = state.items.filter((i) => !v.skipped.includes(i.id) && !chosen.includes(i))
  const result = recommend({ ...a, rules: state.rules, menu: pool })
  const items: ScoredItem[] = []
  const used = new Set(chosen.map(group))
  const categories = new Set(chosen.map((i) => i.category))
  const candidates = pool
    .flatMap((i) => {
      const score = eligible(state, a, i.id, a.stage)
      return score ? [{ i, score }] : []
    })
    .sort((a, b) => b.score.score - a.score.score)
  // Filter the full eligible pool before applying the restaurant's display limit.
  const sections = [...new Set(candidates.map(({ i }) => pairingSection(i)))]
  const section = a.stage === 'after_main' ? a.section : undefined
  const matching =
    section && section !== 'all'
      ? candidates.filter(({ i }) => pairingSection(i) === section)
      : candidates
  while (items.length < state.rules.maxRecommendations) {
    const rest = matching.filter((c) => !used.has(group(c.i)))
    const next = rest.find((c) => !categories.has(c.i.category)) ?? rest[0]
    if (!next) break
    used.add(group(next.i))
    categories.add(next.i.category)
    items.push(next.score)
  }
  return {
    items,
    sections,
    message: items.length
      ? ''
      : section && section !== 'all'
        ? 'В этой категории больше нет подходящих позиций.'
        : result.noMatchReason || 'Больше подходящих дополнений нет',
  }
}

export function registerVisits(
  app: FastifyInstance,
  db: DatabaseSync,
  state: State,
  selection: { required: string[]; properties: object },
) {
  db.exec(`CREATE TABLE IF NOT EXISTS visits(key TEXT PRIMARY KEY, created INTEGER, data TEXT);
 CREATE TABLE IF NOT EXISTS events(visit TEXT, stage TEXT, item TEXT, kind TEXT, time INTEGER, PRIMARY KEY(visit,stage,item,kind));`)
  const staff = new Map<string, { role: string; expires: number }>()
  const attempts = new Map<string, { until: number; count: number }>()
  app.addHook('onRequest', async (r, reply) => {
    const path = r.routeOptions.url || ''
    if (!path.startsWith('/api/admin/') && !path.startsWith('/api/waiter/')) return
    const user = staff.get(bearer(r))
    if (!user || user.expires < Date.now()) return reply.code(401).send({ error: 'Войдите в систему' })
    if (path.startsWith('/api/admin/') && user.role !== 'admin')
      return reply.code(403).send({ error: 'Недостаточно прав' })
  })
  app.post<{ Body: { role: string; password: string } }>(
    '/api/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['role', 'password'],
          properties: {
            role: { enum: ['waiter', 'admin'] },
            password: { type: 'string', minLength: 1, maxLength: 256 },
          },
        },
      },
    },
    async (r, reply) => {
      const { role, password } = r.body
      const now = Date.now()
      for (const [k, v] of staff) if (v.expires <= now) staff.delete(k)
      for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k)
      const limit = attempts.get(r.ip) ?? { until: now + 60000, count: 0 }
      attempts.set(r.ip, limit)
      if (limit.count >= 10) return reply.code(429).send({ error: 'Повторите через минуту' })
      const expected = process.env[role.toUpperCase() + '_PASSWORD']
      if (!expected || !timingSafeEqual(hash(password), hash(expected))) {
        limit.count++
        return reply.code(401).send({ error: 'Проверьте пароль и настройки доступа' })
      }
      const key = token()
      staff.set(key, { role, expires: now + 8 * 3600000 })
      return { token: key }
    },
  )
  app.post('/api/logout', async (r) => ({ ok: staff.delete(bearer(r)) }))
  app.post<{ Body: { table: string } }>(
    '/api/visits',
    {
      schema: {
        body: {
          type: 'object',
          required: ['table'],
          properties: { table: { type: 'string', pattern: '^[a-zA-Zа-яА-ЯёЁ0-9_/-]{1,32}$' } },
        },
      },
    },
    async (r) => {
      const key = token()
      const visit: Visit = { table: r.body.table, lines: [], skipped: [], revision: 0 }
      db.prepare('INSERT INTO visits VALUES(?,?,?)').run(
        hash(key).toString('hex'),
        Date.now(),
        JSON.stringify(visit),
      )
      return { token: key, visit }
    },
  )
  function read(key: string): Visit | undefined {
    const row = db.prepare('SELECT data FROM visits WHERE key=?').get(key)
    if (row) return JSON.parse(String(row.data))
  }
  function write(key: string, v: Visit) {
    db.prepare('UPDATE visits SET data=? WHERE key=?').run(JSON.stringify(v), key)
  }
  const guest = (r: FastifyRequest) => hash(bearer(r)).toString('hex')
  app.get(
    '/api/visit',
    async (r, reply) => read(guest(r)) ?? reply.code(401).send({ error: 'Сессия не найдена' }),
  )
  app.post<{ Body: Action }>(
    '/api/visit',
    {
      schema: {
        body: {
          type: 'object',
          required: [...selection.required, 'action', 'revision'],
          properties: {
            ...selection.properties,
            action: { enum: ['main', 'show', 'set', 'skip', 'send', 'finish'] },
            section: { enum: Object.keys(pairingSections) },
            id: { type: 'string' },
            mainPrice: { type: 'number', minimum: 0 },
            qty: { type: 'integer', minimum: 0, maximum: 20 },
            revision: { type: 'integer', minimum: 0 },
          },
        },
      },
    },
    async (r, reply) => {
      const key = guest(r),
        v = read(key),
        a = r.body
      if (!v) return reply.code(401).send({ error: 'Сессия не найдена' })
      const conflict = (error: string) => reply.code(409).send({ error })
      if (v.ticket || v.finished) return { visit: v }
      if (a.revision !== v.revision) return conflict('Выбор изменился. Обновите страницу.')
      const main = state.items.find((i) => i.id === a.selectedMainId && i.category === 'main')
      if (a.selectedMainId !== undefined && !main)
        return reply.code(400).send({ error: 'Неизвестное основное блюдо' })
      const event = (id: string, kind: string) =>
        db
          .prepare('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?)')
          .run(key, a.stage, id, kind, Date.now())
      const warning = profileWarning(a.profile)
      const allowed = (item: MenuItem) =>
        !warning && !menuIssue(item, a.profile, state.rules.allowAlcohol)
      // A main dish is explicitly chosen at the displayed price; the budget limits suggestions.
      const allowedMain = (i: MenuItem) =>
        i.category === 'main' &&
        !warning &&
        !menuIssue(i, { ...a.profile, budget: Number.MAX_SAFE_INTEGER }, state.rules.allowAlcohol)
      if (a.action === 'show') {
        if (a.profile.optOut) {
          const menuIds = state.items.filter(allowed).map((item) => item.id)
          return {
            visit: v,
            items: [],
            menuIds,
            version: state.version,
            message: warning || 'Нет доступных позиций. Проверьте бюджет и ограничения.',
          }
        }
        if (a.stage === 'after_main') {
          const mains = state.items.filter(allowedMain)
          if (!main || !mains.includes(main)) {
            return {
              visit: v,
              items: [],
              mainIds: mains.map((i) => i.id),
              version: state.version,
              message:
                warning ||
                (main ? 'Блюдо больше недоступно. Выберите другое.' : 'Нет подходящих основных блюд.'),
            }
          }
        }
        const result = suggestions(state, a, v)
        v.batch = { stage: a.stage, ids: result.items.map((i) => i.id), version: state.version }
        write(key, v)
        for (const i of result.items) event(i.id, 'shown')
        return { visit: v, ...result, version: state.version }
      }
      const line = v.lines.find((l) => l.id === a.id)
      if (a.action === 'main') {
        const item = state.items.find((i) => i.id === a.id)
        if (!item || !allowedMain(item) || item.price !== a.mainPrice)
          return conflict('Проверьте цену, наличие и состав основного блюда.')
        // Replace the previous main, reusing an existing manual line without doubling it.
        v.lines = v.lines.filter((l) => l.id !== v.mainId && l.id !== item.id)
        v.lines.unshift({
          id: item.id,
          name: item.name,
          price: item.price,
          qty: line?.qty ?? 1,
          stage: 'menu',
        })
        v.mainId = item.id
        delete v.batch
      } else if (a.action === 'finish') {
        if (v.lines.length) return conflict('Сначала уберите дополнения')
        v.finished = true
      } else if (a.action === 'send') {
        if (!v.lines.length) return conflict('Выбор пуст')
        const selectedMainId = v.mainId ?? a.selectedMainId
        for (const l of v.lines) {
          const item = state.items.find((i) => i.id === l.id)
          if (
            !item?.available ||
            item.price !== l.price ||
            !(l.id === v.mainId
              ? allowedMain(item)
              : l.stage === 'menu'
                ? allowed(item)
                : eligible(
                    state,
                    { ...a, selectedMainId: selectedMainId ?? l.pairedWith },
                    l.id,
                    l.stage,
                  ))
          )
            return conflict(
              l.name +
                ' — изменились цена, наличие или условия подбора. Уберите позицию и проверьте выбор.',
            )
        }
        v.main = v.lines.find((l) => l.id === v.mainId)?.name
        v.ticket = { id: randomUUID(), table: v.table, lines: v.lines, status: 'new', time: Date.now() }
      } else if (a.action === 'set' && line && a.qty !== undefined) {
        if (!a.qty) {
          if (line.id === v.mainId) delete v.mainId
          v.lines = v.lines.filter((l) => l !== line)
        } else line.qty = a.qty
      } else if (a.profile.optOut) {
        const item = state.items.find((i) => i.id === a.id)
        if (a.action !== 'set' || line || !a.qty || !item || !allowed(item))
          return conflict('Позиция недоступна. Проверьте меню и ограничения.')
        v.lines.push({ id: item.id, name: item.name, price: item.price, qty: a.qty, stage: 'menu' })
      } else {
        const item = state.items.find((i) => i.id === a.id)
        if (
          !item ||
          line ||
          v.batch?.stage !== a.stage ||
          v.batch.version !== state.version ||
          !v.batch.ids.includes(item.id) ||
          v.skipped.includes(item.id) ||
          !eligible(state, a, item.id, a.stage) ||
          !db
            .prepare("SELECT 1 FROM events WHERE visit=? AND stage=? AND item=? AND kind='shown'")
            .get(key, a.stage, item.id)
        )
          return conflict('Рекомендации изменились. Обновите страницу.')
        if (a.action === 'skip') {
          v.skipped.push(item.id)
          event(item.id, 'skipped')
        } else if (a.qty) {
          v.lines.push({
            id: item.id,
            name: item.name,
            price: item.price,
            qty: a.qty,
            stage: a.stage,
            pairedWith: a.stage === 'after_main' ? a.selectedMainId : undefined,
          })
          event(item.id, 'added')
        } else return reply.code(400).send({ error: 'Укажите количество' })
      }
      v.revision++
      write(key, v)
      return { visit: v }
    },
  )
  function orders() {
    return db
      .prepare("SELECT key,data FROM visits WHERE json_extract(data,'$.ticket.id') IS NOT NULL")
      .all()
      .map((row) => ({
        key: String(row.key),
        v: JSON.parse(String(row.data)) as Visit & { ticket: Ticket },
      }))
  }
  app.get('/api/waiter/orders', async () =>
    orders()
      .map((o) => o.v.ticket)
      .sort((a, b) => b.time - a.time),
  )
  app.patch<{ Params: { id: string }; Body: { status: Status; reason?: string } }>(
    '/api/waiter/orders/:id',
    {
      schema: {
        body: {
          type: 'object',
          required: ['status'],
          properties: {
            status: { enum: ['accepted', 'done', 'rejected'] },
            reason: { type: 'string', maxLength: 200 },
          },
        },
      },
    },
    async (r, reply) => {
      const order = orders().find((o) => o.v.ticket.id === r.params.id)
      if (!order) return reply.code(404).send({ error: 'Заявка не найдена' })
      const t = order.v.ticket,
        { status, reason } = r.body
      if (!(
        (t.status === 'new' && ['accepted', 'rejected'].includes(status)) ||
        (t.status === 'accepted' && status === 'done')
      ))
        return reply.code(409).send({ error: 'Статус изменился' })
      if (status === 'rejected' && !reason?.trim())
        return reply.code(400).send({ error: 'Укажите причину' })
      if (status === 'accepted') t.acceptedAt = Date.now()
      t.status = status
      t.reason = reason?.trim()
      write(order.key, order.v)
      return t
    },
  )
  app.get<{ Querystring: { days?: string } }>(
    '/api/admin/analytics',
    {
      schema: {
        querystring: { type: 'object', properties: { days: { enum: ['1', '7', '30', '365'] } } },
      },
    },
    async (r) => {
      const since = Date.now() - Number(r.query.days || 7) * 86400000
      const sessions = Number(db.prepare('SELECT count(*) n FROM visits WHERE created>=?').get(since)?.n)
      const m: Metrics = {
        sessions,
        shown: 0,
        added: 0,
        skipped: 0,
        confirmed: 0,
        amount: 0,
        manualAmount: 0,
        popular: [],
        breakdown: { before_order: [0, 0, 0], after_main: [0, 0, 0], before_dessert: [0, 0, 0] },
      }
      const counts = new Map<string, number>()
      const kinds = ['shown', 'added', 'skipped'] as const
      for (const row of db
        .prepare(
          "SELECT e.* FROM events e JOIN events s USING(visit,stage,item) WHERE s.kind='shown' AND s.time>=?",
        )
        .all(since)) {
        const kind = row.kind as (typeof kinds)[number]
        m[kind]++
        m.breakdown[row.stage as Stage][kinds.indexOf(kind)]++
        if (kind === 'added') {
          const id = String(row.item)
          counts.set(id, (counts.get(id) || 0) + 1)
        }
      }
      m.popular = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8)
      for (const {
        v: { ticket: t },
      } of orders())
        if (t.acceptedAt && t.acceptedAt >= since) {
          m.confirmed++
          m.amount += total(t.lines.filter((l) => l.stage !== 'menu'))
          m.manualAmount += total(t.lines.filter((l) => l.stage === 'menu'))
        }
      return m
    },
  )
}
