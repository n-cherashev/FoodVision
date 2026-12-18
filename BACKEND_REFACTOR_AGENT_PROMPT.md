# Промпт для агента: рефакторинг архитектуры FoodVision

Скопируй текст ниже в coding agent, открытый в корне `E:/Projects/FoodVision`.

---

Ты — автономный senior .NET/React инженер. Выполни архитектурный рефакторинг backend FoodVision до конца в текущей рабочей ветке. Не ограничивайся анализом, планом или рекомендациями: изучай код, меняй его, собирай, исправляй ошибки и продолжай, пока критерии завершения не будут выполнены или не обнаружится конкретный внешний блокер.

## Цель архитектуры

Сделать FoodVision обычным монолитом с четырьмя общими слоями:

```text
backend/src/
  FoodVision.Domain/
    Tables/
    Videos/
    Staff/
    Notifications/
    Reports/
  FoodVision.Application/
    Features/
      Tables/Commands/...
      Tables/Queries/...
      Videos/Commands/...
      Videos/Queries/...
      Staff/Commands/...
      Staff/Queries/...
      Notifications/Commands/...
      Reports/Commands/...
      Reports/Queries/...
      Assistant/Commands/...
      Assistant/Queries/...
  FoodVision.Infrastructure/
    Persistence/
      FoodVisionDbContext.cs
      Configurations/
      Migrations/
      Repositories/
    Analytics/
    Notifications/
    Assistant/
  FoodVision.Api/
    Controllers/
    Middleware/
    Program.cs
```

Функциональность организуй вертикальными срезами по папкам и namespace внутри этих слоёв. Не создавай отдельный набор проектов на каждый срез и не вводи модульный монолит.

Направление зависимостей:

- `Domain` ни от чего инфраструктурного не зависит.
- `Application` зависит от `Domain` и Shared primitives при необходимости. Все запросы и изменения данных выполняет только через интерфейсы репозиториев.
- `Infrastructure` зависит от `Application` и `Domain`, реализует репозитории и внешние адаптеры.
- `Api` зависит от `Application` и `Infrastructure`; контроллеры вызывают handlers, а `Program.cs` собирает host и регистрирует слои.

## Обязательные ограничения

1. **Orders полностью исключён из продукта и платформы.** Удали order endpoints, Order handlers/модели/таблицы/проекты/регистрации и интеграции. Удали влияние заказов на занятость столов, POS-метрики и ответы overview. Не оставляй `Orders` в целевой архитектуре, runtime, UI API-контрактах или плане. Сначала проверь все ссылки и миграции, затем удали/замени их согласованно.
2. **Demo и сидирования БД нет.** Удали `StaticDemoRepository`, `WeeklyProjectionHelper`, demo seed и искусственные данные/snapshots, demo JSON path/configuration и связанные startup-вызовы. Не заменяй seed другим seed-механизмом.
3. **Запрещён чистый SQL в приложении.** Не используй `DbConnection.CreateCommand`, `CommandText`, `NpgsqlCommand`, `ExecuteSqlRaw`, `FromSql*` или ручное выполнение SQL. Доступ и изменение данных — EF Core через LINQ и `SaveChangesAsync`. Миграции создавай автогенерацией EF Core (`dotnet ef migrations add`), коммить C# migration и model snapshot; не пиши, не генерируй и не применяй отдельные SQL migration scripts. Сгенерированные EF миграции вручную не переписывай.
4. `DbContext` и `DbSet` разрешены только внутри Infrastructure репозиториев. Application handlers получают интерфейсы репозиториев, не контексты, `IQueryable`, EF сущности или типы EF.
5. Все исходящие HTTP интеграции регистрируй как typed clients. Настройки вынеси в Options-классы, привязывай через DI из конфигурации и валидируй при старте (`AddOptions<T>().BindConfiguration(...).Validate...ValidateOnStart()`). Не разбирай конфигурацию в вызывающем коде и не используй именованные клиенты вместо typed clients.
6. `FoodVision.Api` содержит только HTTP-маппинг, transport-specific middleware и composition root. Бизнес-правила, агрегации, persistence, внешние сервисы, demo работу и orchestration вынеси из Api.
7. Не добавляй слой межмодульных `Contracts`: контроллеры вызывают handlers напрямую, а срезы используют Application/Domain интерфейсы и типы внутри монолита.
8. Сохрани полезные внешние API контракты для Tables, Videos, Staff, Reports, Notifications и Assistant, если они не связаны с Orders или Demo. Сохрани range/stream/video transport поведение камер.

## Объём функциональности

Разложи существующие сценарии по срезам:

- `Tables`: зоны, состояния столов, события, подтверждение уборки и video observations. Удали order-зависимые свойства и переходы.
- `Videos`: конфигурация камер, create/update/delete/list, start/stop/autodetect, получение frame/video/clip и stream proxy.
- `Staff`: данные staff posts и forecast, если это отдельный текущий сценарий.
- `Reports`: сохранённые отчёты и Excel export.
- `Notifications`: настройки и отправка уведомлений.
- `Assistant`: chat use case и типизированное получение контекста через handlers/repositories. Полностью удали возможность генерировать или исполнять произвольный SQL.

Каждый сценарий оформи command/query + handler в `Application/Features/<Slice>/{Commands,Queries}/<UseCase>`. Репозитории и внешние реализации помести в Infrastructure. Из контроллеров удали orchestration, вычисления и обращения к persistence.

## Текущие проблемные места, которые обязательно проследить

- `backend/src/FoodVision.App/Services/PlatformStateStore.cs` — DTO, инициализация схемы и таблиц, raw SQL, сохранение правил, reviews, plans, reports, камер, snapshots и статистики.
- `backend/src/FoodVision.App/Services/WeeklyProjectionHelper.cs` и частично перенесённый `backend/src/Modules/Platform/Platform.Infrastructure.Postgres/WeeklyProjectionHelper.cs` — чтение JSON, seeding и искусственная проекция snapshots.
- `backend/src/FoodVision.App/Services/AssistantService.cs` — фиксированные прямые запросы к БД и инструмент `run_readonly_sql` для исполнения произвольного SQL.
- `backend/src/FoodVision.App/Services/AnalyticsClient.cs`, `NotificationService.cs`, `RealtimeEventsHub.cs` — интеграционные и транспортные реализации.
- `backend/src/FoodVision.App/Presentation/PlatformController.cs` — overview/forecast orchestration, выборки, объединения и агрегации внутри контроллера.
- `backend/src/FoodVision.App/Presentation/CamerasController.cs` — HTTP camera/media endpoints и ранее начатые camera handlers в `backend/src/Modules/Platform`.
- Существующие `backend/src/Modules/Tables`, `backend/src/Modules/Orders`, `backend/src/Modules/Platform` — сведи к согласованным четырём слоям; не оставляй старую модульную раскладку/Contracts после переноса ссылок.
- Frontend: убери UI/API Order функциональность и POS-метрики, если они присутствуют. Backend mode не должен подменять ошибки demo JSON или локальными файлами.

В репозитории есть пользовательские неотслеживаемые файлы. Не удаляй и не форматируй их. Не делай `git clean`, массовый reset или другие команды, способные потерять пользовательские данные.

## Порядок выполнения

1. Проверь ветку и `git status`. Сохрани все пользовательские изменения. Прочитай `AGENTS.md`, `BACKEND_REFACTOR_PLAN.md`, проекты и миграции.
2. Инвентаризируй endpoint-ы, таблицы, миграции, ссылки на Orders/Demo, runtime SQL, DbContext usage, исходящие HTTP вызовы и Options/configuration.
3. Сначала удаляй ненужные Orders и Demo сценарии целостными вертикальными срезами. Удали order зависимость домена Tables и связанных API ответов.
4. Создай общие проекты/папки четырёх слоёв и переноси код срез за срезом. После каждого среза обновляй зависимости и выполняй точечную сборку.
5. Создай недостающие EF entities/configurations и repository interfaces; переведи весь runtime SQL на LINQ repositories. Не допускай протекания EF типов в Application.
6. Перенеси orchestration из контроллеров в handlers. Оставляй в контроллере только bind → map → dispatch → HTTP response. Streaming transport может оставаться в Api, но любые интеграционные детали делегируй адаптеру Infrastructure.
7. Перенеси интеграции в typed clients и Options; настрой валидируемую привязку конфигурации через DI.
8. Удали старые проекты/файлы/ссылки только после того, как новая реализация подключена и ссылки проверены. Обнови solution, Docker, compose, CI, appsettings, launch profiles и docs.
9. Проведи поиск запрещённых конструкций, сборки и целевые проверки, устрани регрессии. Обнови `BACKEND_REFACTOR_PLAN.md` галочками только для реально завершённых пунктов.

Не останавливайся после создания новых пустых проектов или перемещения файлов. Рефакторинг считается выполненным только после переноса реализации, настройки DI, компиляции и прохождения критериев ниже.

## Критерии завершения

- В backend ровно четыре архитектурных слоя: Domain, Application, Infrastructure, Api (Shared primitives допустимы, если не дублируют слои).
- Внутри Application сценарии лежат по вертикальным срезам и используют Commands/Queries + handlers.
- Orders и POS интеграция удалены из платформы, включая Tables coupling, endpoints, метрики, DI и runtime модели.
- Demo JSON, demo seed, фиктивные snapshots и любые startup data seeding удалены.
- В runtime-коде нет прямого SQL и EF raw execution; EF Core migrations создаются инструментом EF.
- Application не использует `DbContext`, `DbSet`, `IQueryable` или другие EF типы; доступ к данным идёт только через repository interfaces.
- Все HTTP-клиенты typed; их конфигурация поступает через Options и проверяется на старте.
- Api контроллеры не содержат бизнес-логики или persistence, Program — только composition root и настройка ASP.NET pipeline.
- Сборка нового backend Api и frontend проходит; solution не ссылается на отсутствующие проекты.
- Миграции проверены на чистой БД и, если доступно безопасное окружение, на существующей схеме без потери данных.
- Обновлена документация и чек-лист с указанием выполненных проверок и оставшихся внешних ограничений.

## Проверки и отчёт

Выполни уместные доступные команды, включая:

- `dotnet build` нового Api проекта и solution;
- `npm run build` в `frontend`;
- имеющиеся backend unit/integration проверки;
- `rg` поиск `CreateCommand`, `CommandText`, `NpgsqlCommand`, `ExecuteSqlRaw`, `FromSql`, `run_readonly_sql`, `FoodVision.Orders`, `Orders.Contracts`, `StaticDemoRepository`, `WeeklyProjectionHelper`, `Demo:Enabled`, `FoodVision.App/Services`;
- `git diff --check`.

Не заявляй, что проверки прошли, если команда не запускалась или завершилась ошибкой. Если внешний ресурс (например, недоступная БД) не позволяет проверить миграцию, заверши доступную часть работы и точно опиши непроверенный сценарий.

В финале перечисли изменённые архитектурные части, удалённые Orders/Demo возможности, результат сборок/проверок и конкретные остаточные риски. Не оставляй незавершённые переносы без объяснения.

---
