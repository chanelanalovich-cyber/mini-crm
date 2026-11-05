# Запуск и креды: подробная инструкция

Дата: 2026-11-05. Для кого: владелец проекта, не обязательно программист.
Отвечает на вопросы «где взять ключи», «что куда вставлять», «как запустить
локально и как — против облака».

---

## 1. Что вообще за ключи и зачем они

В Supabase у проекта есть два адреса и два вида ключей. Сайту нужен **один
адрес и один публичный ключ**.

| Что | Где взять | Зачем | Можно ли в браузер |
|---|---|---|---|
| **Project URL** | Project Settings → API → Project URL (`https://<ref>.supabase.co`) | Адрес API, куда сайт шлёт запросы | да, публичный |
| **Publishable key** (`sb_publishable_…`) — это и есть «anon key» | Project Settings → API → API Keys | Ключ-«пропуск» клиента: говорит «это запрос от нашего сайта», роль — `anon`, пока человек не вошёл | да, публичный — он и так лежит в JS-файле у каждого посетителя |
| **Secret key** (`sb_secret_…`) — бывший `service_role` | Project Settings → API | Полный доступ к базе В ОБХОД правил доступа. Нужен только серверным служебным скриптам (создание пользователей, сид) | **НЕТ, никогда** — попал в браузер = чужая ручка у базы |
| **Database password / connection string** (`postgresql://postgres:…`) | Project Settings → Database (или при создании проекта) | Прямое подключение psql к базе — для миграций/сида без CLI | нет, только на вашей машине |

Главное: **публичный ключ — не секрет**. Его «утечка» ничего не даёт: без
входа роль `anon` не видит ни строки (RLS), а после входа — только то, что
разрешено роли из JWT. Поэтому тот `sb_publishable_…`, что виден в Dashboard,
и есть ответ на «где взять VITE_SUPABASE_ANON_KEY».

Старые дашборды называют эти ключи «anon» и «service_role» (длинные JWT).
Supabase-js понимает оба формата. Если на странице API Keys есть выбор
«Legacy API keys» — новые publishable-ключи предпочтительнее.

### Важная поправка про URL

Клиенту нужен **голый** адрес: `https://<ref>.supabase.co`.
Вариант `...supabase.co/rest/v1/` из Settings → API — это endpoint для ручных
запросов, клиенту он НЕ подходит: supabase-js добавит `/rest/v1` сам и получит
`/rest/v1/rest/v1/...` и 404. Если env уже заполнен с `/rest/v1/` — уберите
хвост, перезапустите `npm run dev`.

---

## 2. Локальный запуск (бесплатно, без облака)

Нужны Docker Desktop/engine и Node.js 18+. Всё уже один раз поднималось, поэтому
шаги короткие. Выполнять из папки `mini-crm/`.

```bash
# 1. Поднять локальный Supabase (Postgres, Auth, REST, Studio) — 1–2 мин
supabase start

# 2. Применить схему и сид (это пересоздаёт локальную БД «с нуля»)
supabase db reset

# 3. Создать трёх тестовых пользователей (URL и service_role скрипт берёт
#    из `supabase status` сам — копировать ключи руками не нужно)
node scripts/create-users.mjs --password="<ваш-локальный-пароль>"
# повторный запуск безопасен: существующие учётки пропускаются

# 4. Наполнить данными: 3 объекта, 9 задач, история
psql "postgres://postgres:postgres@127.0.0.1:54322/postgres" -f supabase/seed.sql
# Если psql не установлен — тот же файл можно вставить в SQL Editor
# локальной Studio: http://127.0.0.1:54323

# 5. Создать app/.env (это делает только владелец — секреты не через агента)
cd app
cp .env.example .env
# впишите в .env:
#   VITE_SUPABASE_URL=http://127.0.0.1:54321
#   VITE_SUPABASE_ANON_KEY=<ANON_KEY или PUBLISHABLE_KEY из вывода `supabase start`>
# Хвост «/rest/v1» к URL НЕ добавлять.

# 6. Установить зависимости и запустить сайт
npm install
npm run dev        # http://localhost:5173
```

Готово. Вход локально: `manager@minicrm.test`, `executor1@minicrm.test`,
`executor2@minicrm.test` и пароль, который вы задали в шаге 3.

Проверки (по желанию, из `mini-crm/`): `scripts/matrix_check.sql` (5/15/0),
`scripts/smoke-visibility.mjs` (10/10), `scripts/security-check.mjs` (8/8).

---

## 3. Облачный Supabase (для деплоя)

Порядок важен: **сначала пользователи, потом сид** — сид ищет пользователей по
email и без них сообщит NOTICE и молча пропустит строки.

```bash
# из mini-crm/
supabase login
supabase link --project-ref vztuflsvylhhspxmdcej
supabase db push     # применяет 5 миграций в облачную БД
```

Пользователи. Два пути:

- Через Dashboard → Authentication → Users → Add user: три адреса
  (`manager@minicrm.test`, `executor1@minicrm.test`, `executor2@minicrm.test`),
  «Auto Confirm» включить. Затем роль: в таблице `auth.users` (SQL Editor)
  выполнить для каждого:
  ```sql
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || '{"role":"manager"}'::jsonb
   where email = 'manager@minicrm.test';   -- 'executor' для остальных
  ```
  Роль именно в `app_metadata` (`raw_app_meta_data`), не в `user_metadata`:
  вторую пользователь может менять сам через API, и тогда правила доступа
  обходятся.
- Или скриптом (нужен secret key из Dashboard → API):
  ```bash
  SUPABASE_URL=https://vztuflsvylhhspxmdcej.supabase.co \
  SERVICE_ROLE_KEY="<sb_secret_…>" \
  SUPABASE_TEST_PASSWORD="<пароль>" \
  node scripts/create-users.mjs
  ```

Сид в облако (нужен пароль БД из Project Settings → Database; если забыт —
Reset database password):

```bash
psql "postgresql://postgres:<пароль>@db.vztuflsvylhhspxmdcej.supabase.co:5432/postgres" -f supabase/seed.sql
```

Если порт 5432 не отвечает (IPv4-сеть), возьмите «Session pooler» строку
оттуда же — она работает и без IPv6.

Env для сайта: `app/.env` (локально) и переменные Vercel (для деплоя):

```
VITE_SUPABASE_URL=https://vztuflsvylhhspxmdcej.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_<…>
```

Закрыть регистрацию в облаке (AC-2): Dashboard → Authentication → Providers →
Email → **Enable signup = off**. В `supabase/config.toml` это уже выключено,
но config.toml действует только локально.

Vercel: импорт репозитория → **Root Directory = `app`** → Framework: Vite →
Build: `npm run build`, Output: `dist` → добавьте две переменные выше →
Deploy. `app/vercel.json` уже делает rewrite всех путей на `index.html`,
поэтому прямые ссылки `/tasks/<id>` открываются, а не дают 404.

---

## 4. Частые ошибки

| Симптом | Причина | Лечение |
|---|---|---|
| `env SUPABASE_URL не задан` при `create-users.mjs` | скрипт — серверный, читает `SUPABASE_URL`/`SERVICE_ROLE_KEY`, а не `VITE_*` из `app/.env` | `node scripts/create-users.mjs --password=…` (URL и ключ он берёт из `supabase status`), для облака — передать env вручную |
| После `db reset` пустые списки и не входит | reset пересоздаёт БД и стирает пользователей и данные | повторить шаги 3 и 4 |
| `VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY не заданы` в консоли | нет `app/.env` или он в корне репозитория | файл должен лежать в `app/`, после правки перезапустить dev |
| 404 на запросах, в сети `/rest/v1/rest/v1/…` | URL с хвостом `/rest/v1/` | оставить только `https://<ref>.supabase.co` |
| «Неверный email или пароль» при верных данных | пользователя нет / email не подтверждён | создать в Dashboard с Auto Confirm или скриптом |
| Вход есть, списки пустые | роль не в `app_metadata` | проверить `raw_app_meta_data`, перелогиниться (роль читается из JWT) |
| `supabase db push` просит пароль/падает на auth | проект не linked или нет доступа | `supabase login` + `supabase link --project-ref …` |
| psql: `password authentication failed` | неверный/забытый пароль БД | Reset database password в Dashboard, взять connection string заново |
| `supabase db reset` после сида всё стёр | reset пересоздаёт БД | повторить шаги 3–4 (пользователей + сид) |
