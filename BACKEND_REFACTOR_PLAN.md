# Детальный план рефакторинга backend FoodVision

## Цель

Перестроить backend в обычный монолит с четырьмя общими слоями и вертикальными срезами внутри них. `Api` отвечает за HTTP и composition root; сценарии приложения вызываются через handlers. Доступ к данным выполняется через EF Core и LINQ. Ручные SQL-запросы и `ExecuteSqlRaw` в runtime-коде запрещены.

## Целевая структура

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
      Reports/Commands/...
      Reports/Queries/...
      Notifications/Commands/...
      Assistant/Commands/...
    Abstractions/
    DependencyInjection.cs
  FoodVision.Infrastructure/
    Persistence/
      FoodVisionDbContext.cs
      Configurations/
      Migrations/
      Repositories/
    Analytics/
    Notifications/
    Assistant/
    DependencyInjection.cs
  FoodVision.Api/
    Controllers/
    Middleware/
    Program.cs
```

Физическое число проектов должно соответствовать четырём слоям (плюс существующий Shared, если он остаётся оправданным), а не создавать отдельные сборки для каждого среза. Срезы группируются папками и namespace. Межслойные Contracts-проекты удаляются после переноса нужных типов. Внутренние модели application могут выдаваться HTTP-слоем напрямую, без отдельного межмодульного API.

## Обязательные технические правила

- Миграции создаются только автогенерацией EF Core (`dotnet ef migrations add`). SQL migration scripts вручную не пишутся и не применяются как отдельный deployment артефакт.
- Сидирование прикладной БД не используется: удалить demo seed, начальные записи камер и любые startup data seeding сценарии. Значения по умолчанию задаются в коде/конфигурации, не вставками стартовых строк.
- `DbContext` используется только в Infrastructure репозиториях. Application зависит только от интерфейсов репозиториев и доменных/application моделей; `DbContext`, `DbSet`, `IQueryable` и EF типы не пересекают эту границу.
- Все внешние HTTP-интеграции регистрируются typed clients. Их параметры оформляются Options-классами, связываются с конфигурацией через DI (`AddOptions<T>().BindConfiguration(...)`) и валидируются при старте.
- `Program.cs` настраивает host/pipeline и вызывает регистрации слоёв; создание зависимостей и Options принадлежат DI extensions соответствующих слоёв.

## Этапы и критерии завершения

### 1. Зафиксировать исходное поведение и зависимости

- [ ] Составить карту endpoint → handler/use case → хранилище или внешний сервис.
- [ ] Составить список таблиц, текущих DbContext, миграций и владельцев данных.
- [ ] Найти runtime SQL (`CreateCommand`, `CommandText`, `ExecuteSqlRaw`, `FromSql`, прямые Npgsql-команды) и отдельно перечислить SQL только в миграциях.
- [ ] Записать существующие URL, коды ответов, форматы DTO, streaming/range поведение и realtime события.
- [ ] Проверить проектные ссылки, solution и фактически отсутствующие проекты до начала перемещений.

**Готово, когда:** есть полный перечень зависимостей, SQL-участков и внешних HTTP-контрактов; исходная сборка API воспроизводима или её существующие блокеры описаны.

### 2. Создать четыре слоя монолита

- [ ] Создать проекты Domain, Application, Infrastructure и Api с направлением зависимостей внутрь: Application → Domain; Infrastructure → Application/Domain; Api → Application/Infrastructure.
- [ ] Перенести HTTP controllers и `Program.cs` в Api; в Api не должно быть DbContext, SQL, файлового seed, бизнес-агрегаций или реализаций интеграций.
- [ ] Перенести доменные сущности и перечисления из `Tables.Domain` в срезовые папки `FoodVision.Domain`.
- [ ] Перенести команды, запросы, handlers, application DTO и порты/абстракции в `FoodVision.Application/Features/<Slice>`.
- [ ] Перенести DbContext, EF конфигурации, repositories и автогенерируемые EF Core migrations в Infrastructure.
- [ ] Настроить DI extensions на слоях; `Program.cs` только вызывает регистрацию Application/Infrastructure и конфигурирует ASP.NET pipeline.
- [ ] Обновить solution и project references; удалить старые module Contracts/Domain/Application/Infrastructure проекты после проверки ссылок.

**Готово, когда:** Api ссылается на Application и Infrastructure; Infrastructure реализует порты Application; Application не зависит от DbContext/EF; Domain не зависит от EF, ASP.NET или Api; код компилируется после перемещения без изменения поведения.

### 3. Запретить чистый SQL в runtime и перевести persistence на EF/LINQ

- [ ] Добавить EF сущности и конфигурации для данных `PlatformStateStore`: rules, notification settings, reviews, shift plans, saved reports, occupancy sessions/snapshots, cameras и staff-post stats.
- [ ] Согласовать их с уже существующими таблицами/моделями Tables; не создавать дублирующие entity mappings одной таблицы. Application обращается к данным только через repository interfaces.
- [ ] Перенести raw reader запросы и `CreateCommand` из `PlatformStateStore` в LINQ projection/Include/AsNoTracking запросы.
- [ ] Перенести `ExecuteSqlRaw` insert/update/delete/upsert в отслеживаемые EF entities, `SaveChangesAsync`, транзакции и явную обработку уникальных ключей.
- [ ] Удалить `WeeklyProjectionHelper` и связанные с ним demo seed/проекции; runtime не должен читать локальный JSON или создавать искусственные snapshots.
- [ ] Переписать фиксированные аналитические выборки `AssistantService` на типизированные LINQ queries/use cases.
- [ ] Удалить runtime-инструмент `run_readonly_sql`: assistant не должен генерировать или выполнять произвольный SQL.
- [ ] Схему менять только автогенерируемыми EF Core migrations (`dotnet ef migrations add`); хранить C# migration/snapshot исходники. Не создавать SQL scripts миграций и не редактировать сгенерированный DDL вручную.
- [ ] Добавить/обновить миграции так, чтобы существующие данные и типы PostgreSQL, включая JSONB и enum/text conversions, сохранялись.

**Готово, когда:** поиск runtime-кода не находит прямых SQL-команд или `ExecuteSqlRaw` вне миграций; CRUD, агрегации и seed выполняются через EF/LINQ; миграции сохраняют совместимость со схемой.

### 4. Разложить сценарии по вертикальным срезам

- [ ] `Tables`: зоны, состояния столов, события, уборка, видео-наблюдения и связанные сессии; команды и запросы в отдельных папках.
- [ ] `Videos`: камеры и их конфигурация, запуск/остановка, autodetect, frame/video/clip/stream transport, связь с analytics worker.
- [ ] `Reports`: сохранение/чтение отчётов, Excel export orchestration и расчётные модели отчёта.
- [ ] `Staff`: staff-post статистика и forecast, если они остаются отдельным предметным сценарием.
- [ ] `Notifications`: настройки и отправка test/production уведомлений, realtime уведомления оставить транспортным адаптером Infrastructure/Api по назначению.
- [ ] `Assistant`: chat use case, контекстные данные через typed queries, интеграция с LLM в Infrastructure.
- [ ] Для каждого HTTP endpoint создать или переиспользовать один command/query handler; handler владеет orchestration и проверкой бизнес-условий.
- [ ] Из контроллеров убрать SQL/EF, вычисления, дедупликацию, fallback/seed правила, вызовы нескольких репозиториев и внешних API. Оставить model binding, command/query mapping и HTTP result mapping.
- [ ] Streaming endpoints оставить в Api только как транспортную прокладку; создание stream/proxy request и интеграционные детали предоставить через Infrastructure abstraction/use case.

**Готово, когда:** каждый endpoint — короткий HTTP adapter; сложные сценарии тестируются через handlers без запуска ASP.NET; папки Features отражают пользовательские операции.

### 5. Вынести реализации из App и привести startup к composition root

- [ ] Переместить `AnalyticsClient` в Infrastructure/Analytics и предоставить интерфейс Application.
- [ ] Переместить `AssistantService`, `NotificationService` в соответствующие Infrastructure adapters и оставить use cases в Application.
- [ ] Удалить `StaticDemoRepository`; App не ищет файлы, не парсит demo JSON и не seed-ит данные напрямую.
- [ ] Перенести realtime hub в Api как транспортный endpoint, а публикацию событий оформить через Application port и Infrastructure adapter при необходимости.
- [ ] Применять EF Core migrations через Infrastructure-инициализатор, вызванный composition root; не выполнять startup data seeding.
- [ ] Удалить `FoodVision.App` как прежнее имя и папку, переименовать проект/сборку в `FoodVision.Api`.
- [ ] Обновить Dockerfile, compose, launchSettings, appsettings, CI и документацию на новый путь и сборку.

**Готово, когда:** в Api остаются контроллеры, middleware, composition root и Options binding; все адаптеры и persistence лежат в Infrastructure.

### 6. Зафиксировать frontend backend-only поведение

- [ ] Убедиться, что backend ошибки не приводят к показу demo JSON/локальных XLSX и помечаются как ошибки загрузки.
- [ ] Историю отчётов читать/писать через API; демо локальное хранение доступно только в явном static/demo режиме.
- [ ] Зафиксировать оставшиеся локальные UI preferences (например, mute) как клиентские настройки, не выдавая их за бизнес-данные backend.
- [ ] Перечислить неподдержанные backend функции (auth, venues/users/modules) как явные API gaps; не подменять их незаметно mock-данными в backend режиме.

**Готово, когда:** backend mode использует запросы backend для продуктовых данных и медиа, а недоступный endpoint показывает ошибку/пустое состояние с диагностикой вместо demo содержимого.

### 7. Верификация и уборка

- [ ] `dotnet build` для новой solution; исправить либо точно отделить устаревшие ссылки на отсутствующие проекты.
- [ ] `npm run build` для frontend.
- [ ] Прогнать backend unit/integration проверки для критичных handlers и EF persistence; если текущая тестовая solution сломана — восстановить актуальные test projects или описать точную причину.
- [ ] Проверить миграции на чистой БД и обновление существующей БД без потери данных.
- [ ] Проверить overview, rules, camera CRUD/start/stop/stream, tables/zones, reports, forecast, notifications и assistant через HTTP; order endpoints и POS интеграция не входят в целевой продуктовый scope.
- [ ] Повторить поиск запрещённого SQL в runtime и поиск `FoodVision.App/Services`, `PlatformStateStore`, `Modules/*Contracts` после миграции.
- [ ] Обновить README/архитектурную документацию и отметить чек-лист по фактическим результатам.

**Финальный критерий:** solution собирается; миграции применимы; API контракты работают; runtime persistence использует только EF Core/LINQ; Api не содержит бизнес- или инфраструктурной реализации; план закрыт либо оставшиеся внешние блокеры указаны конкретно.

## Обнаруженные исходные точки

- `backend/src/FoodVision.App/Services/PlatformStateStore.cs` — смешивает DTO, инициализацию таблиц, чтение/запись, raw SQL и управление камерами/отчётами.
- `backend/src/FoodVision.App/Services/WeeklyProjectionHelper.cs` — читает frontend demo JSON и напрямую seed-ит PostgreSQL; удалить вместе с demo-проекциями.
- `backend/src/FoodVision.App/Services/AssistantService.cs` — содержит raw SQL контекстные выборки и исполняет сгенерированный assistant SQL.
- `backend/src/FoodVision.App/Presentation/PlatformController.cs` — overview, forecast и метрики/агрегации сосредоточены в HTTP-контроллере.
- `backend/src/FoodVision.App/Presentation/CamerasController.cs` — HTTP/video proxy вместе с операциями камер; часть операций уже начата к переносу в handlers.
- `backend/src/Modules/Tables` — текущая модульная раскладка по отдельным проектам, которую предстоит свести к общим слоям с вертикальными папками.

