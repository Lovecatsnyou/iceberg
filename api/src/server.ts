import { buildApp } from './app'

export const app = buildApp({ logger: true, database: process.env.DB_PATH || 'iceberg.sqlite' })
await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 3001) })
