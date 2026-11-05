# мини-CRM «Объекты и задачи»

CRM для строительной компании: руководитель (manager) ставит задачи по объектам,
исполнители (executor) выполняют и отправляют на проверку, руководитель принимает
или возвращает с комментарием. React + TypeScript (Vite) · Supabase · Vercel.

**Ключевая идея:** все права и переходы статусов живут в PostgreSQL
(RLS-политики + RPC `transition_task` + отзыв прав на колонку `status`).
Фронтенд только отображает то, что разрешила база: «сломать» систему через
DevTools нельзя, потому что PostgREST на каждый запрос заново проверяет роль
из JWT. Проверка прав — `scripts/security-check.mjs` (8/8), вывод в
`docs/security-check.txt`.

## Запуск за 5 шагов

1. **Проект Supabase.** Создайте новый проект (или локально: `npm i -g supabase`,
   `supabase start` в корне этого репозитория; URL → `http://127.0.0.1:54321`).
2. **Миграции и сид.**
   ```bash
   supabase login
   supabase link --project-ref <ref>
   supabase db push          # применит supabase/migrations/ — пустой проект готов
   ```
3. **Пользователи** — ДО сида (пользователей из сидов создавать нельзя,
   `INSERT INTO auth.users` ломает триггеры GoTrue).
   - Локальный стек — одной командой (URL и service_role скрипт берёт из
     `supabase status` сам):
     ```bash
     node scripts/create-users.mjs --password=<придумайте>
     ```
     Для облака: `SUPABASE_URL=https://<ref>.supabase.co SERVICE_ROLE_KEY=<secret> node scripts/create-users.mjs --password=<пароль>`.
     Пароли в репозиторий не пишем.
   - Или вручную в Dashboard → Authentication: три пользователя с
     `email_confirm=true`; в поле `app_metadata` — `{"role":"manager"}` /
     `{"role":"executor"}` (не `user_metadata`!).
4. **Сид** (1 manager, 2 executor, 3 объекта, 9 задач, история):
   ```bash
   psql "<Database URL>" -f supabase/seed.sql
   ```
   При запуске до создания пользователей сид уходит с NOTICE и не падает.
5. **Фронтенд.**
   ```bash
   cd app
   cp .env.example .env   # -> заполните двумя значениями (что куда — ниже)
   npm install && npm run dev
   ```
   `service_role`/`secret key` НЕ используется нигде во фронтенде — только
   publishable (anon) key. Откуда что брать и что делать при ошибках —
   подробно в [`docs/setup-guide.md`](docs/setup-guide.md).

Деплой: Vercel → новый проект, **Root Directory = `app`**; переменные
`VITE_SUPABASE_URL` (голый `https://<ref>.supabase.co`, **без** `/rest/v1/`)
и `VITE_SUPABASE_ANON_KEY` (= publishable key `sb_publishable_…`) в Vercel →
Settings → Environment Variables; `app/vercel.json` делает rewrite всех путей
на `index.html`, поэтому deep-ссылки вида `/tasks/<id>` не дают 404.

## Две роли

| Роль | Видит | Может |
|---|---|---|
| manager (постановщик) | все объекты и все задачи | CRUD объектов; создание/правка задач (4 поля, в любом статусе); принять `on_review→done`; вернуть `on_review→rework` (комментарий обязателен) |
| executor (исполнитель) | только свои задачи и объекты со своими задачами | двигать статусы своих задач: `new→in_progress`, `in_progress→on_review`, `rework→in_progress` |

Цикл: **new → (взять) → in_progress → (сдать) → on_review → (принять) → done**;
из on_review руководитель может вернуть: **→ rework (комментарий обязателен) → (доработать) → in_progress**.
`done` — терминальный. Все 5 переходов живут в справочнике `status_transitions`.

## Где что лежит

- `supabase/migrations/` — 5 миграций: схема+enum, справочник переходов, RLS, триггеры, RPC.
- `supabase/seed.sql` — тестовые данные.
- `scripts/create-users.mjs` — пользователи через admin API (service_role только в env).
- `scripts/matrix_check.sql` — SQL-проверка матрицы: 5 проходят / 15 отклоняются.
- `scripts/security-check.mjs` — обходим RLS через API: 8 проверок, 8/8.
- `scripts/smoke-visibility.mjs` — видимость по ролям через HTTP.
- `app/src/domain/permissions.ts` — кнопки из матрицы (`availableActions`, юнит-тесты).
- `app/src/hooks/` — данные только через supabase-js, без обёрток.
- `docs/security-check.txt`, `docs/decisions-and-assumptions.md` — отчёты.

## Почему права в базе (для непрограммиста)

Представьте банк: кассир (наш сайт) даёт вам деньги, но хранит их в сейфе
(база данных). Даже если кассир — самозванец, у него нет ключа от сейфа.
Здесь так же: сайт лишь показывает кнопки, но решение «можно/нельзя» принимает
база на каждом запросе, сверяя роль пользователя с правилами. Роль лежит
в не изменяемой пользователем части идентификатора (`app_metadata`), изменить
её может только администратор с секретным ключом. История переходов — как
в бухгалтерской книге: дописывается сама после каждой смены статуса, вычеркнуть
или переписать строку нельзя — таблица защищена и правилами (RLS), и триггером.

## Проверка вручную (2 мин)

1. Войдите `executor1@minicrm.test` — видите 4 своих задачи и 2 объекта, чужих нет.
2. Откройте задачу «В работе» → кнопка «Отправить на проверку».
3. Войдите `manager@minicrm.test` → та же задача «На проверке» → «Принять»
   или «Вернуть на доработку» (с комментарием).
4. История внизу карточки задачи: каждая смена статуса с автором и временем.
5. «Выйти» — снова экран входа. Ссылки «зарегистрироваться» нет.

Ошибку сумеет дать и попытка обойти вход: `POST /rest/v1/tasks` без токена — 401.
