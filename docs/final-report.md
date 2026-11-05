# Финальный отчёт — мини-CRM «Объекты и задачи»

Дата: 2026-11-05. Бюджет 3 ч (работа) + 0,5 ч сдача. Среда проверки: локальный
docker-стек `supabase start` (что за предусловие §3 SPEC). Облачный проект
подключается на шаге T-19 (см. ниже).

## 1. Что сделано (по этапам)

**Этап 1 — база (T-01…T-05).** 5 миграций: enum `task_status`; таблицы
`profiles`, `objects`, `tasks`, `status_transitions`, `task_status_history`;
FK `tasks.object_id` RESTRICT, `task_status_history.task_id` CASCADE;
индексы; 12 политик RLS без единого `FOR ALL`, роль только из JWT
(`auth.jwt() -> 'app_metadata' ->> 'role'`, рекурсии profiles нет); у
`authenticated` отозван UPDATE на `tasks.status` (выдан только на 4 колонки);
INSERT в историю отозван; триггеры: `updated_at`, история создания
(`from_status IS NULL`), триггер-валидатор перехода (вторая линия),
неприкосновенность истории (UPDATE → exception), каскадный DELETE не перехвачен.

**Этап 2 — RPC и данные (T-06…T-09).** `transition_task` — SECURITY DEFINER,
`search_path = public, pg_temp`, комментарий — обычный параметр (без GUC и
колонки), коды PT401/403/404/409/422, возвращает обновлённую строку. Пользователи
созданы admin-скриптом (3 учётки, роли в `app_metadata`). Сид: 1 manager,
2 executor, 3 объекта, 9 задач во всех статусах, 26 записей истории (включая
комментарий возврата). Матрица: **5 passed/15 rejected/5 role-mismatch/0
unexpected**, PT422 на пустом комментарии подтверждён.

**Этап 3 — каркас (T-10…T-12).** Vite+TS в `app/` (корень не трогали — там
SDD-вьюха спеки), роутер + guard (нет сессии → `/login`), `supabaseClient.ts`
(только anon key), `vercel.json` rewrite. `useAuth`: роль из `app_metadata`,
вход 3/3 учёток, ошибки входа — «Неверный email или пароль». `availableActions`
— чистая функция, vitest 12/12 (10 комбинаций статус×роль + 2 доп.).

**Этап 4 — экраны (T-13…T-16).** ObjectsPage (CRUD manager, чтение executor),
ObjectPage (карточка + задачи + создание задачи с исполнителем), TaskPage
(кнопки только из availableActions, RPC-переходы, история с автором и временем,
форма комментария при возврате, правка 4 полей manager'ом), MyTasksPage
(группировка по статусам). `tsc --noEmit` чист, `vite build` ок (392 кБ),
`service_role` в бандле отсутствует. Smoke через HTTP: 10/10 (вход+JWT+видимость
AC-3/AC-4+PATCH исполнителя → 0 строк+история видна).

**Этап 5 — сдача (T-17, T-18, T-20; T-19 — ниже).** Скрипт обхода прав —
8/8 passed (`docs/security-check.txt`): чужой GET → `[]`; чужой PATCH → 0
строк; PATCH status → 42501 (статус не изменился); PATCH/DELETE истории → 0
строк; INSERT в историю → 42501; DELETE объекта с задачами → 23503; POST
объекта исполнителем → 42501. README с 5 шагами + объяснение «сейф и кассир».
Допущения — `docs/decisions-and-assumptions.md` (A-1…A-12 + ответы на 4
вопроса §14).

## 2. Т-19 — что осталось сделать и что мне нужно

Вам (по вашим ответам):

1. Supabase Dashboard: выключить Enable signup (Authentication → Providers → Email).
2. Заполнить `app/.env` (сами): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
3. `supabase link --project-ref <ref>` (в корне репозитория) и, при желании,
   `supabase db push` — миграции и так применялись локально, на облаке — разово.
4. Создать 3 пользователей (Dashboard вручную; `app_metadata` = роль).
5. Прогнать сид: `psql "<database-url>" -f supabase/seed.sql`.
6. Vercel: проект, Root Directory = `app`, env vars как выше; deep-link
   `/tasks/<id>` не даст 404 (`vercel.json`).

Ожидания, которые сообщит проверяющий вручную: URL, три учётки
(manager@minicrm.test, executor1@…, executor2@…), полный цикл статусов из UI,
история в карточке задачи, ошибкам PT* — человеческие тексты.

## 3. Как проверять (локально, уже работает)

```bash
supabase start && supabase db reset          # стек + схема + сид-каркас
node scripts/create-users.mjs                # 3 учётки (env: SUPABASE_URL, SERVICE_ROLE_KEY, SUPABASE_TEST_PASSWORD)
psql "postgres://postgres:@127.0.0.1:54322/postgres" -f supabase/seed.sql
psql "postgres://postgres:@127.0.0.1:54322/postgres" -f scripts/matrix_check.sql   # 5/15/0
cd app && cp ../.env.example .env  # заполните URL+anon   && npm run dev
# в другом терминале, из корня:
node scripts/smoke-visibility.mjs   # 10/10
node scripts/security-check.mjs | tee docs/security-check.txt  # 8/8
```

## 4. Границы

- Деплой по пронумерованным шагам выше — руками владельца (вне агента: env-файлы под запретом, токены и ключи не должны проходить через чат).
- Realtime, уведомления, вложения, поиск, пагинация, i18n, Playwright E2E, CI — вне scope осознанно (SPEC §2).
- Ограниченное devальной повестки: попытка логина в UI при неправильном env даёт ошибку входа, а не диагностику; в проде не влияет.
