# API ресторана

Нужны Node.js 20+ и npm. Команды для PowerShell из корня проекта.

```powershell
cd api
npm ci
$env:MENU_PATH = './fixtures/menu.json'
npm start
```

Сервер слушает 0.0.0.0:3001. Для проверки откройте http://localhost:3001/api/health.
Для разработки используйте `npm run dev` с перезапуском при изменениях.

По умолчанию сервер читает ../data/menu.json. Если файла нет, задайте MENU_PATH как выше.
Когда общее меню появится, выполните `Remove-Item Env:MENU_PATH -ErrorAction SilentlyContinue` и перезапустите сервер.
При каждом запуске изменения наличия и правил теряются, версия снова равна 1.

Для успешного подбора нужен ../shared/recommend.ts с именованным экспортом recommend и его зависимости.
До появления модуля корректный POST возвращает 500, ошибочные запросы проходят обычную валидацию.
Для автономной сборки типы контракта описаны в src/store.ts и src/engine.ts.
При подключении общих типов замените локальные объявления импортами из shared/types.ts.

## Проверки из api

```powershell
npm run typecheck
npm test
npm run smoke
```

Vitest использует app.inject и декодирует QR. Smoke запускает отдельный сервер с фикстурой на свободном порту
(или PORT, если задан), проверяет HTTP и закрывает сервер. Оба набора автоматически подключают проверку
успешного подбора при наличии общего модуля.

## Маршруты

- GET /api/health
- GET /api/menu?tableId=12
- GET /api/admin/state
- PATCH /api/admin/menu/:id
- PATCH /api/admin/rules
- POST /api/recommend
- GET /api/qr?tableId=12

[Контракт и примеры](../docs/integration.md). Демо без авторизации с открытым CORS. Запускайте в доверенной сети.
