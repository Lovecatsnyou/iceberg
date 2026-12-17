import type { Stage } from './types'
export const stages: Stage[] = ['before_order', 'after_main', 'before_dessert']
export const labels = {
  before_order: 'К началу',
  after_main: 'К основному',
  before_dessert: 'На десерт',
}
export const pairingSections = {
  all: 'Подборка',
  side: 'Гарниры',
  salad: 'Салаты',
  drink: 'Напитки',
  wine: 'Вино',
}
export type PairingSection = keyof typeof pairingSections
export const statuses = { new: 'Новая', accepted: 'Принята', done: 'Выполнена', rejected: 'Отклонена' }
export type Status = keyof typeof statuses
export interface Line {
  id: string
  name: string
  price: number
  qty: number
  stage: Stage | 'menu'
  pairedWith?: string
}
export interface Ticket {
  id: string
  table: string
  lines: Line[]
  time: number
  status: Status
  reason?: string
  acceptedAt?: number
}
export interface Visit {
  table: string
  lines: Line[]
  skipped: string[]
  batch?: { stage: Stage; ids: string[]; version: number }
  revision: number
  ticket?: Ticket
  finished?: boolean
  main?: string
  mainId?: string
}
export const total = (lines: Line[]) => lines.reduce((sum, l) => sum + l.price * l.qty, 0)
export interface Metrics {
  sessions: number
  shown: number
  added: number
  skipped: number
  confirmed: number
  amount: number
  manualAmount: number
  popular: [string, number][]
  breakdown: Record<Stage, number[]>
}
