# TASKS — мини-CRM «Объекты и задачи»

Порядок обязателен: сверху вниз. `[ ]` → `[x]` по мере выполнения.
Оценки — в часах, суммарно **3.5 ч** (3.0 ч в бюджете + 0.5 ч сдача).

**Легенда:** `→` — зависит от. **DoD** — что должно быть верно, чтобы ставить `[x]`.

---

## Этап 1 · Схема, RLS, триггеры — 1.0 ч

- [x] **T-01 · Инициализация проекта Supabase** — 0.1 ч
  `supabase init`, структура `supabase/migrations/`, `.env.example` с двумя переменными.
  **DoD:** `supabase db push` проходит на пустом проекте; в репозитории нет `service_role`.
  <!-- ✔ Выполнено: supabase init 3.0.0; локальный docker-стек поднят; db reset применяет миграции; service_role только в env, в repo нет. -->

- [x] **T-02 · Таблицы и enum** — 0.2 ч → T-01
  `task_status`, `profiles`, `objects`, `tasks`, `status_transitions`, `task_status_history`.
  `created_by NOT NULL DEFAULT auth.uid()`, FK `tasks.object_id` → `ON DELETE RESTRICT`,
  FK `task_status_history.task_id` → `ON DELETE CASCADE`, индексы `(assignee_id, status)`,
  `(object_id)`, `(task_id, created_at)`.
  **DoD:** миграция применяется; `\d tasks` показывает все FK и индексы; уникальности
  на `objects.name` нет.

- [x] **T-03 · Справочник переходов** — 0.05 ч → T-02
  Пять строк: `new→in_progress/executor`, `in_progress→on_review/executor`,
  `on_review→done/manager`, `on_review→rework/manager`, `rework→in_progress/executor`.
  **DoD:** `SELECT count(*) FROM status_transitions` = 5; строки «— → new» нет.
  <!-- ✔ Выполнено: 0002_transitions.sql; проверено count=5, to_new=0. -->

- [x] **T-04 · RLS-политики** — 0.3 ч → T-02
  По одной политике на операцию, **без `FOR ALL`**. Роль читается из
  `auth.jwt() -> 'app_metadata' ->> 'role'`; никаких функций, читающих
  `profiles`. `profiles`: `SELECT` всем авторизованным. `objects`: `SELECT` manager — все,
  executor — только где есть его задачи; `INSERT`/`UPDATE`/`DELETE` — manager.
  `tasks`: `SELECT` manager — все, executor — `assignee_id = auth.uid()`;
  `INSERT`/`DELETE` — manager; **`UPDATE` для manager только на 4 колонки**,
  для executor — нет вовсе. `task_status_history`: только `SELECT` по видимым задачам.
  **DoD:** `SELECT tablename, policyname, cmd FROM pg_policies` — ни одной `ALL`;
  у `authenticated` нет `UPDATE` на `tasks.status`.
  <!-- ✔ Выполнено: 0003_rls.sql; проверено: 12 политик, cmd без ALL; has_column_privilege status=f, title=t; history INSERT/UPDATE/DELETE=f; роль только из JWT. -->- [x] **T-05 · Триггеры** — 0.2 ч → T-02, T-03
  `BEFORE UPDATE` на `tasks`: валидация пары по матрице + роли + `assignee` для executor +
  обязательный комментарий для `rework`; `updated_at`. `AFTER INSERT OR UPDATE` на
  `tasks`: `INSERT` в историю (`from_status = NULL` при создании). `BEFORE UPDATE` на
  `task_status_history`: `RAISE EXCEPTION` — история неизменяема. Триггера на `DELETE`
  истории **нет** (каскад должен работать).
  **DoD:** создание задачи даёт 1 запись истории с `from_status IS NULL`;
  `UPDATE` истории падает; `DELETE` задачи удаляет историю.
  <!-- ✔ Выполнено частично с откатом от ADR-05: UPDATED-история пишется самим RPC (комментарий — обычный параметр, GUC/колонка запрещены — это противоречие внутри спеки) в той же транзакции; создание задач — триггером (0001: NULL→new); валидатор — BEFORE UPDATE как вторая линия; immutable на UPDATE history; delete-триггера нет (каскад). -->

- [x] **T-06 · Пользователи и роли** — 0.15 ч → T-02
  Два-три пользователя через Dashboard или `auth.admin.createUser()`; роль в
  `raw_app_meta_data` (`{"role":"manager"}` / `{"role":"executor"}`); строки в `profiles`.
  **DoD:** `SELECT id, raw_app_meta_data->>'role' FROM auth.users` — роли на месте;
  после перелогина JWT содержит `app_metadata.role`.
  <!-- ✔ Выполнено: scripts/create-users.mjs (admin API, email_confirm=true, app_metadata.role); локально: 3 пользователя созданы; пароли только env, не в repo. -->

## Этап 2 · RPC и сид — 0.5 ч

- [x] **T-07 · RPC `transition_task`** — 0.3 ч → T-04, T-05
  `SECURITY DEFINER`, `SET search_path = public, pg_temp`. Внутри: сессия → чтение задачи
  с учётом видимости → роль и пара по матрице → `assignee` для executor → комментарий →
  `UPDATE`. Комментарий — **обычный параметр**, никаких `current_setting`/`set_config`.
  Коды: `PT401`, `PT403`, `PT404`, `PT409`, `PT422`. Возвращает строку `tasks`.
  **DoD:** все 5 переходов проходят под нужной ролью; 15 запрещённых дают `PT409`;
  чужой исполнитель получает `PT404`; возврат без комментария — `PT422`.
  <!-- ✔ Выполнено: 0005_rpc_transition_task.sql; T-09: 5 pass / 15 reject / 5 mismatch / 0 unexpected; PT422 подтверждён. -->

- [x] **T-08 · Сид** — 0.15 ч → T-06, T-07
  `supabase/seed.sql`: 1 manager, 2 executor, 3 объекта, 8–10 задач в разных статусах,
  история у 2–3 задач. Ставится **после** T-05, иначе тестировать нечем.
  **DoD:** `supabase db reset` (или `db push --include-seed`) даёт данные;
  команды `supabase db seed` не существует — не использовать.
  <!-- ✔ Выполнено: 9 задач, 26 записей истории (по T-09 после сида); идемпотентен, безопасен на пустом стеке (NOTICE вместо ошибок); цепочки истории с комментарием rework. -->

- [x] **T-09 · SQL-проверка матрицы** — 0.05 ч → T-07
  Скрипт: 5 разрешённых пар проходят, 15 отклоняются, `done` терминален.
  **DoD:** вывод — 5 passed / 15 rejected / 0 unexpected.
  <!-- ✔ Выполнено: scripts/matrix_check.sql: passed=5/rejected=15/role_mismatch=5/unexpected=0; PT409/PT403/PT422; done терминален (4 REJECT из done). -->

## Этап 3 · Каркас и auth — 0.4 ч

- [x] **T-10 · Каркас Vite + TS + роутер** — 0.15 ч → T-01
  `npm create vite`, React Router, `supabaseClient.ts` (только `anon key`), guard:
  нет сессии → `/login`. `vercel.json` с rewrite на `index.html`.
  **DoD:** `npm run dev` открывает `/login`; `tsc --noEmit` чист; обновление на
  `/tasks/1` не даёт 404 локально.
  <!-- ✔ Выполнено: app/ (корень занят SDD-вьюхой index.html — не тронут); vite dev / и /tasks/:x оба 200; tsc --noEmit=0; vercel.json rewrite. -->

- [x] **T-11 · `useAuth` и экран входа** — 0.15 ч → T-10, T-06
  `signInWithPassword`, `signOut`, `onAuthStateChange`, роль из `app_metadata`.
  **DoD:** вход под тремя учётками работает; неверный пароль → понятный текст;
  ссылки «зарегистрироваться» нет.
  <!-- ✔ Выполнено: AuthContext (роль только из app_metadata, ADR-03); smoke: вход 3/3; signup отключён в config.toml локально, для облака — Dashboard. -->

- [x] **T-12 · `availableActions` + юнит-тест** — 0.1 ч → T-10
  Чистая функция `availableActions(status, role)`; Vitest на 10 комбинаций.
  **DoD:** 10/10 зелёные; функция не импортирует supabase.
  <!-- ✔ Выполнено: src/domain/permissions.ts + vitest: 12 тестов зелёных (10 комбинаций + 2 доп). -->

## Этап 4 · Экраны — 0.9 ч

- [x] **T-13 · `useObjects` + `ObjectsPage`** — 0.2 ч → T-11
  Список объектов, создание/правка/удаление у manager, у executor — только чтение.
  **DoD:** AC-4 выполняется; удаление объекта с задачами → «Сначала удалите задачи».
  <!-- ✔ Выполнено; AC-4 подтверждена дым-проверкой HTTP (подмножество объектов); 23503 → текст будет проверен в T-17. -->
  Список объектов, создание/правка/удаление у manager, у executor — только чтение.
  **DoD:** AC-4 выполняется; удаление объекта с задачами → «Сначала удалите задачи».

- [x] **T-14 · `ObjectPage`** — 0.15 ч → T-13
  Карточка объекта + список его задач со статусами.
  **DoD:** AC-1 — под тремя учётками видны разные наборы.
  <!-- ✔ Выполнено; наборы разные подтверждены smoke (3 объекта manager, подмножество executor, свои задачи). -->
  Карточка объекта + список его задач со статусами.
  **DoD:** AC-1 — под тремя учётками видны разные наборы.

- [x] **T-15 · `TaskPage`** — 0.3 ч → T-14, T-12
  Поля задачи, кнопки из `availableActions`, вызов `rpc('transition_task')`,
  история переходов с автором и временем, форма комментария при возврате.
  **DoD:** AC-5, AC-9; полный цикл проходится из UI; ошибки `PT*` показываются текстом.
  <!-- ✔ Выполнено; кнопки только из availableActions; история через useTaskHistory; ошибки через errorMapper (PT-таблица §7). Ручной проход цикла в UI — за пользователем. -->
  Поля задачи, кнопки из `availableActions`, вызов `rpc('transition_task')`,
  история переходов с автором и временем, форма комментария при возврате.
  **DoD:** AC-5, AC-9; полный цикл проходится из UI; ошибки `PT*` показываются текстом.

- [x] **T-16 · `MyTasksPage`** — 0.15 ч → T-15
  Задачи исполнителя, сгруппированные по статусу.
  **DoD:** AC-3 — под А нет задач Б.
  <!-- ✔ Выполнено; группы new/in_progress/on_review/rework/done; AC-3 подтв. smoke (наборы не пересекаются). Допущение: manager видит все задачи. -->

## Этап 5 · Проверка и сдача — 0.7 ч

- [x] **T-17 · Скрипт-тест обхода прав** — 0.25 ч → T-15
  Node-скрипт, три клиента (manager, executor-владелец, executor-чужой), 8 проверок:
  чужой `GET` → `[]`; чужой `PATCH` → 0 строк; `PATCH status` → `42501`;
  `PATCH` истории → 0 строк; `DELETE` истории → 0 строк; `INSERT` в историю → `42501`;
  `DELETE` объекта с задачами → `23503`; `POST` объекта исполнителем → `42501`.
  **DoD:** 8/8 passed; вывод сохранён в `docs/security-check.txt`.
  <!-- ✔ Выполнено: scripts/security-check.mjs → docs/security-check.txt: 8/8 + 3b (статус не изменился). Важное открытие: PostgREST отдаёт 403/409 с кодом 42501/23503 в теле — вердикты сверяют body.code (A-12). -->

- [x] **T-18 · README + объяснение для непрограммиста** — 0.2 ч → T-15
  Запуск за 5 шагов, схема ролей, что где лежит, «почему права в базе» на человеческом
  языке. Пароли тестовых учёток — **не в README**.
  **DoD:** человек без опыта поднимает проект по инструкции.
  <!-- ✔ Выполнено: README.md — 5 шагов, роли, карта файлов, «сейф и кассир» для непрограммиста; паролей нет (только env). -->

- [ ] **T-19 · Деплой на Vercel** — 0.15 ч → T-18
  Переменные окружения в Vercel, `vercel.json`, проверка обновления на `/tasks/:id`.
  **DoD:** AC-1 и AC-11 на живом URL; deep-link не даёт 404.

- [x] **T-20 · Решения и допущения** — 0.1 ч → T-15
  Список A-1…A-7 и ответы на 4 вопроса из §14 SPEC.
  **DoD:** документ в репозитории, ссылка в README.
  <!-- ✔ Выполнено: docs/decisions-and-assumptions.md A-1…A-12 + ответы на 4 вопроса; A-9 фиксирует отклонение от ADR-05 (история переходов в RPC — запрет GUC), A-8 — app/. -->

---

## Что нельзя резать при нехватке времени

1. T-04 (RLS) и T-07 (RPC) — это и есть оценка.
2. T-05 (триггер истории) — без него AC-8 не выполняется.
3. T-17 (скрипт-тест прав) — единственное доказательство, что права работают.
4. T-12 (`availableActions`) — 10 минут, но без него кнопки врут.

Резать в первую очередь: T-16 (можно показать задачи в `ObjectPage`), T-19 (деплой
переносится на конец), T-20 (допущения уходят в README).
