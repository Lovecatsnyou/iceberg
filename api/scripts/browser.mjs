import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { buildApp } from '../src/app.ts'
import assert from 'node:assert/strict'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'

process.env.ADMIN_PASSWORD = 'test-admin'
process.env.WAITER_PASSWORD = 'test-waiter'
process.env.GUEST_BASE_URL = 'http://localhost:5173'
const app = buildApp()
app.get('/*', async (r, reply) => {
  const file = r.url.startsWith('/assets/') || r.url === '/menu.webp' ? r.url : '/index.html'
  return reply
    .type(
      { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp' }[
        extname(file)
      ],
    )
    .send(readFileSync(new URL('../../web/dist' + file, import.meta.url)))
})
const browser = await chromium.launch()
try {
  const base = await app.listen({ host: '127.0.0.1', port: 0 })
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 500 })
    context.setDefaultTimeout(9500)
    const [g, w, a] = await Promise.all([context.newPage(), context.newPage(), context.newPage()])
    const click = (page, name) => page.getByRole('button', { name }).first().click()
    const errors = []
    for (const p of [g, w, a]) p.on('pageerror', (e) => errors.push(e.message))
    const shot = async (p, name) => {
      await p.screenshot({ path: '/tmp/ice-' + width + name + '.png' })
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
    }
    const png = PNG.sync.read(await (await g.request.get(base + '/api/qr?tableId=' + width)).body())
    const url = new URL(jsQR(new Uint8ClampedArray(png.data), png.width, png.height).data)
    await g.goto(base + url.pathname)
    await g.getByText('Ваши предпочтения').waitFor()
    await shot(g, 'profile')
    assert.equal(await g.locator('input[type=checkbox]').first().isChecked(), false)
    await click(g, 'овощи')
    await click(g, 'Продолжить')
    await g.locator('.offers article').first().waitFor()
    await shot(g, 'offers')
    const card = g.locator('.offers article').last()
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await g.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
    const position = () =>
      card.evaluate((el) => [scrollY, el.getBoundingClientRect().top, el.textContent.split('₽')[0]])
    const before = await position()
    await card.getByRole('button', { name: 'Добавить' }).click()
    await g.getByText('Ваш выбор · 1').waitFor()
    await g.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
    assert.deepEqual(await position(), before, 'Добавление сдвинуло карточку')
    await click(g, 'Увеличить')
    await g.getByText('Ваш выбор · 2').waitFor()
    assert.deepEqual(await position(), before, 'Количество сдвинуло карточку')
    await shot(g, 'picked')
    await click(g, 'Убрать')
    await g.getByText('Ваш выбор · 0').waitFor()
    assert.deepEqual(await position(), before, 'Удаление сдвинуло карточку')
    await card.getByRole('button', { name: 'Добавить' }).click()
    await click(g, 'Увеличить')
    await g.getByText('Ваш выбор · 2').waitFor()
    await g.reload()
    await click(g, 'Ваш выбор · 2')
    await shot(g, 'review')
    await click(g, 'Передать официанту')
    await g.getByText('Ждём ответа официанта').waitFor()
    for (const [p, role] of [
      [w, 'waiter'],
      [a, 'admin'],
    ]) {
      await p.goto(base + '/' + role)
      await p.locator('input').fill('test-' + role)
      await click(p, 'Войти')
    }
    await w.getByText('Стол № ' + width, { exact: true }).waitFor()
    await shot(w, 'orders')
    await click(w, 'Принять')
    await g.getByText('Официант подтвердил выбор').waitFor()
    await click(a, 'Аналитика')
    await a.getByText('Сумма подтверждений').waitFor()
    await shot(a, 'analytics')
    await click(w, 'Выполнено')
    await g.getByText('Заявка выполнена').waitFor()
    if (width === 1440) {
      await click(g, 'Новый визит')
      await click(g, 'Продолжить')
      const dish = await g.locator('.offers h2').first().innerText()
      await click(a, 'Меню')
      await a.getByPlaceholder('Найти блюдо').fill(dish)
      await click(a, 'В стоп-лист')
      await g.getByText(dish, { exact: true }).waitFor({ state: 'hidden' })
      await click(a, 'Вернуть')
      await g.getByText(dish, { exact: true }).waitFor()
    }
    if (width === 390) {
      await click(g, 'Новый визит')
      await click(g, 'Продолжить')
      await click(g, 'К основному блюду')
      await click(g, 'К десертам')
      await click(g, 'Назад')
      await g.locator('.main-choice .photo').first().waitFor()
      await shot(g, 'main')
      await click(g, 'Стейк рибай')
      await click(g, 'Гарниры')
      await g.locator('.offers article').first().waitFor()
      await shot(g, 'sides')
      await click(g, 'Салаты')
      await g.getByText('Зелёный салат', { exact: true }).waitFor()
      await g.reload()
      await g.getByText('Зелёный салат', { exact: true }).waitFor()
      await click(g, 'Изменить')
      await click(g, 'Лосось на гриле')
      await click(g, 'Назад')
      await click(g, 'Стейк рибай')
      await click(g, 'Салаты')
      await g.getByText('Зелёный салат', { exact: true }).waitFor()
      await click(g, 'Добавить')
      await click(g, 'К десертам')
      await click(g, 'Проверить выбор')
      await g.locator('.line').filter({ hasText: 'Стейк рибай' }).locator('.photo').waitFor()
      await g.getByText(/Итого/).filter({ hasText: /1.540/ }).waitFor()
      await shot(g, 'main-review')
      await click(g, 'Передать официанту')
      await w
        .locator('.order')
        .first()
        .getByText(/Стейк рибай/)
        .waitFor()
      await w.locator('.order input').first().fill('Нет на кухне')
      await click(w, 'Отклонить')
      await g.getByText('Заявка отклонена').waitFor()
      await g.getByText('Нет на кухне').waitFor()
      await click(g, 'Новый визит')
      await g.getByLabel('Не давать советы').check()
      await click(g, 'Начать без советов')
      await g.getByText('Меню', { exact: true }).waitFor()
      await g.getByLabel('Раздел меню').selectOption('main')
      await click(g, 'Добавить')
      await click(g, 'Ваш выбор · 1')
      await click(g, 'Передать официанту')
      await click(w, 'Принять')
      await g.getByText('Официант подтвердил выбор').waitFor()
      await click(w, 'Выполнено')
      await g.getByText('Заявка выполнена').waitFor()
      await click(g, 'Новый визит')
      await g.getByLabel('Не давать советы').check()
      await click(g, 'Начать без советов')
      await click(g, 'Включить советы')
      await click(g, 'Меню без советов')
      await click(g, 'Проверить выбор')
      await click(g, 'Завершить без дополнений')
      await g.getByText('Спасибо за визит!').waitFor()
    }
    assert.deepEqual(errors, [])
    await context.close()
    console.log(width, 'OK')
  }
} finally {
  await browser.close()
  await app.close()
}
