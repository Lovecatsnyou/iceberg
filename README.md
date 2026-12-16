# Iceberg — кейс 20 «Система рекомендаций для гостя ресторана»

Учебный прототип для хакатона «Вектор 2026»:

- гость открывает страницу по QR и получает 1–3 дополнения к заказу;
- ресторан управляет меню, стоп-листом и правилами;
- подбор рассчитывает детерминированная функция `recommend()`.

## Структура

```text
shared/          типы и recommend() + 26 тестов правил
data/            учебное меню, 34 позиции
api/             Fastify API, 7 тестов, smoke-проверки
web/             Vite + React: страница гостя и админка
docs/            integration.md, rules.md, test-cases.md, demo-script.md
slides/          презентация на 7 слайдов (pptx + pdf)
```

## Проверка правил

Из корня репозитория:

```bash
npm install
npm run typecheck
npm test
```

Это 26 тестов правил из `shared/`. Тесты API запускаются отдельно из `api/`.

## Запуск API

```bash
cd api
npm install
npm run dev
```

По умолчанию API читает `../data/menu.json`, а подбор выполняет `../shared/recommend.ts`.
Сервер слушает `0.0.0.0:3001`; проверка — `http://localhost:3001/api/health`.

## Запуск фронтенда

Во втором терминале:

```bash
cd web
npm install
npm run dev
```

Открыть `http://localhost:5173/g/12` (гость) и `http://localhost:5173/admin` (админка).
Vite проксирует `/api` на `http://localhost:3001`; для проверки на телефоне
запускайте с `server.host: '0.0.0.0'` и задайте API `GUEST_BASE_URL` с IP ноутбука.

Тесты и smoke-проверки API:

```bash
cd api
npm run typecheck
npm test
npm run smoke
```

Подробности контракта и эндпоинтов — в [docs/integration.md](docs/integration.md),
правила подбора — в [docs/rules.md](docs/rules.md), тестовые сценарии — в
[docs/test-cases.md](docs/test-cases.md), сценарий защиты — в
[docs/demo-script.md](docs/demo-script.md).

Презентация: [slides/presentation.pptx](slides/presentation.pptx) и
[slides/presentation.pdf](slides/presentation.pdf).
