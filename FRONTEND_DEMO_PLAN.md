# План пересборки фронтенда RESTOVISION (FSD-lite, демо-версия на моках)

## Цели и ограничения
- **Визуал и UX:** ориентир — `Restovision_team_handoff 2` (графитовый сайдбар `#202125`, акцент `#ffd33d`, светлая рабочая зона `#f5f6f8`, 9 разделов + выбор камеры + боковые карточки + выбор периода + ИИ-помощник + экспорт Excel `.xlsx` + `localStorage`).
- **Стек и архитектура:** чистый React + TypeScript + Vite в папке `frontend/` с архитектурой **FSD-lite** (`app`, `pages`, `widgets`, `features`, `entities`, `shared`).
- **Сохранение старого фронтенда:** текущая папка `frontend/` переименовывается в `old-frontend/`.
- **Мокнутый бэкенд и авторизация:**
  - Все данные отдаются через абстрактный слой `shared/api/contracts.ts` и `MockDataSource` (без прямых запросов к серверу), что позволяет позже подключить реальный API.
  - Моковая авторизация: экран входа (форма + быстрый вход под ролями «Управляющий сетью» / «Менеджер ресторана») и выход в сайдбаре с сохранением сессии в `localStorage`.
- **Видео и реальные данные аналитики:**
  - Используются 2 ролика: `waiter_table_lifecycle_1080p.mp4` и `Cctv-Resturant-Demo.mp4`.
  - Оба ролика прогоняются через реальный `analytics` сервис, из прогона фиксируются реальные таймлайны столов/гостей/визитов/уборки/событий.
  - Исходники и AI-обработанные версии сжимаются (H.264 720p) в `frontend/public/demo/` для быстрого старта и совместимости с GitHub / GitHub Pages.
- **Упрощения предметной области на текущем этапе:**
  - 2 ресторана («На Патриарших» и «На Покровке»), по 1 камере (`CAM 01 · Основной зал`) и по 1 видеоролику на ресторан.
  - 3 базовых состояния стола (`occupied` — Занят, `dirty` — Нужна уборка, `ready` — Готов к посадке); детальные этапы (ожидание официанта, первый подход, уход гостей, уборка) отображаются в событиях и истории посадки.
  - Без привязки официантов к столам (убраны «Распределение столов», фильтр/колонка «Официант»).
- **Git / CI/CD:** работа ведётся в текущей ветке `feat/frontend-demo-pages` без слияний; пуш в origin после полной проверки сборки и работы в браузере.

## Этапы реализации
1. **Прогон и сжатие видео:**
   - Прогнать `waiter_table_lifecycle_1080p.mp4` и `Cctv-Resturant-Demo.mp4` через `foodvision-analytics-1`, сохранить реальные кадры/метрики и AI-размеченные видео, сжать оригиналы и processed-копии, сгенерировать постеры.
2. **Подготовка каталогов:**
   - Переименовать `frontend/` → `old-frontend/`.
   - Создать новый `frontend/` (`package.json`, `tsconfig*.json`, `vite.config.ts`, `index.html`, `Dockerfile`, `public/favicon.svg`, `public/demo/*`).
3. **Реализация слоёв FSD-lite:**
   - `shared/`: `api/` (контракты + `MockDataSource`), `mocks/` (справочники 2 ресторанов/камер, базовые данные для прогноза/персонала, реальные сценарии для 2 видео), `lib/` (`format`, `storage`, `xlsx`), `ui/` (`Icon`, `Panel`, `StatCard`, `FilterBar`, `Dialog`, `EmptyState`).
   - `entities/`: `auth`, `venue`, `table`, `staff`, `event`, `scenario`.
   - `features/`: `auth` (форма входа/быстрые роли/выход), `event-review`, `report-export`, `rules-editor`, `shift-forecast`, `video-sync`.
   - `widgets/`: `app-shell` (`Sidebar`, `Topbar`, `Toast`), `camera-video`, `floor-plan`, `occupancy-charts`, `events-list`, `drawers` (`TableDrawer`, `PersonDrawer`, `EventDrawer`, `PeriodDialog`, `AssistantDrawer`).
   - `pages/` + `app/`: `LoginPage`, `HomePage`, `CameraChooserPage`, `TablesPage`, `ServicePage`, `OccupancyPage`, `StaffPage`, `EventsPage`, `ReportsPage`, `ForecastPage`, `SettingsPage`, hash-роутер, `DataProvider` и полная CSS-система из `Restovision_team_handoff 2`.
4. **Верификация:**
   - `npm run build` (`tsc -b && vite build`).
   - Проверка в headless-браузере: вход/выход, переключение 2 ресторанов, воспроизведение/перемотка обоих видео и синхронизация метрик/состояний/событий, переключение «Оригинал / AI-разметка», все 9 страниц, модальные карточки, ИИ-помощник, экспорт `.xlsx`.
   - Проверка Docker-сборки / CI workflow `.github/workflows/frontend-demo-pages.yml`.
5. **Фиксация в Git:**
   - Коммит и `git push` в `feat/frontend-demo-pages`.

## Итоговая структура файлов
```text
E:/Projects/FoodVision/
├── FRONTEND_DEMO_PLAN.md
├── old-frontend/                        # Архив прежнего frontend/
└── frontend/                            # Новый React + TypeScript проект (FSD-lite)
    ├── Dockerfile
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── tsconfig.json
    ├── tsconfig.app.json
    ├── vite.config.ts
    ├── public/
    │   ├── favicon.svg
    │   └── demo/
    │       ├── waiter_table_lifecycle_1080p.mp4
    │       ├── waiter_table_lifecycle_processed.mp4
    │       ├── waiter_table_lifecycle_poster.jpg
    │       ├── cctv_restaurant_demo.mp4
    │       ├── cctv_restaurant_demo_processed.mp4
    │       └── cctv_restaurant_demo_poster.jpg
    └── src/
        ├── main.tsx
        ├── vite-env.d.ts
        ├── app/
        │   ├── App.tsx
        │   ├── providers/DataProvider.tsx
        │   ├── router/{routes.ts, RouterContext.tsx}
        │   └── styles/{tokens.css, global.css}
        ├── pages/
        │   ├── LoginPage.tsx
        │   ├── HomePage.tsx
        │   ├── CameraChooserPage.tsx
        │   ├── TablesPage.tsx
        │   ├── ServicePage.tsx
        │   ├── OccupancyPage.tsx
        │   ├── StaffPage.tsx
        │   ├── EventsPage.tsx
        │   ├── ReportsPage.tsx
        │   ├── ForecastPage.tsx
        │   └── SettingsPage.tsx
        ├── widgets/
        │   ├── app-shell/{Sidebar.tsx, Topbar.tsx, Toast.tsx}
        │   ├── camera-video/CameraVideoPanel.tsx
        │   ├── floor-plan/FloorPlanPanel.tsx
        │   ├── occupancy-charts/{HourlyChart.tsx, WeeklyHeatmap.tsx}
        │   ├── events-list/EventList.tsx
        │   └── drawers/{TableDrawer.tsx, PersonDrawer.tsx, EventDrawer.tsx, PeriodDialog.tsx, AssistantDrawer.tsx}
        ├── features/
        │   ├── auth/LoginForm.tsx
        │   ├── event-review/ReviewForm.tsx
        │   ├── report-export/exportWorkbook.ts
        │   ├── rules-editor/RulesForm.tsx
        │   ├── shift-forecast/ForecastForm.tsx
        │   └── video-sync/useVideoTimeline.ts
        ├── entities/
        │   ├── auth/model.ts
        │   ├── venue/model.ts
        │   ├── table/{model.ts, ui/StatusBadge.tsx}
        │   ├── staff/model.ts
        │   ├── event/{model.ts, ui/EventStatusBadge.tsx}
        │   └── scenario/model.ts
        └── shared/
            ├── api/{contracts.ts, mockDataSource.ts}
            ├── mocks/{directory.ts, baselineData.ts, scenarios/{waiterLifecycle.ts, cctvRestaurantDemo.ts}}
            ├── lib/{format.ts, storage.ts, xlsx.ts}
            └── ui/{Icon.tsx, Panel.tsx, StatCard.tsx, FilterBar.tsx, Dialog.tsx, EmptyState.tsx}
```
