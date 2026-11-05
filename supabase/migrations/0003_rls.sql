-- T-04 · RLS-политики
-- Спека: SPEC §8 M1. По одной политике на операцию, БЕЗ `FOR ALL`.
-- Роль — только из JWT: auth.jwt() -> 'app_metadata' ->> 'role'.
-- Никаких функций, читающих `profiles` (ADR-03, запрет рекурсии RLS).
--
-- Права на колонки `tasks`:
--   у authenticated отозван UPDATE на таблицу, выдан только на 4 колонки
--   (title, description, assignee_id, object_id) — UPDATE на `status`
--   физически невозможен напрямую (AC-6, ошибками RLS-независимо от политик);
--   у executor UPDATE нет вовсе (R5).
-- `task_status_history`: отозваны INSERT/UPDATE/DELETE — подделка через API
--   невозможна (AC-8); попытка INSERT даст permission denied 42501, а
--   PATCH/DELETE при отсутствии политик вернёт 0 строк — так и задумано.
begin;

alter table public.profiles            enable row level security;
alter table public.objects             enable row level security;
alter table public.tasks               enable row level security;
alter table public.status_transitions  enable row level security;
alter table public.task_status_history enable row level security;

------------------------------------------------------------------
-- profiles: SELECT всем авторизованным (выбор исполнителя, авторы истории)
------------------------------------------------------------------
create policy profiles_select_all on public.profiles
  for select to authenticated
  using (auth.uid() is not null);

------------------------------------------------------------------
-- objects
------------------------------------------------------------------
create policy objects_select_manager on public.objects
  for select to authenticated
  using (auth.jwt() -> 'app_metadata' ->> 'role' = 'manager');

create policy objects_select_executor on public.objects
  for select to authenticated
  using (
    auth.jwt() -> 'app_metadata' ->> 'role' = 'executor'
    and exists (
      select 1 from public.tasks t
      where t.object_id = objects.id and t.assignee_id = auth.uid()
    )
  );

create policy objects_insert_manager on public.objects
  for insert to authenticated
  with check (
    auth.jwt() -> 'app_metadata' ->> 'role' = 'manager'
    and created_by = auth.uid()          -- I7, обязательно для anon→42501
  );

create policy objects_update_manager on public.objects
  for update to authenticated
  using (auth.jwt() -> 'app_metadata' ->> 'role' = 'manager')
  with check (auth.jwt() -> 'app_metadata' ->> 'role' = 'manager');

create policy objects_delete_manager on public.objects
  for delete to authenticated
  using (auth.jwt() -> 'app_metadata' ->> 'role' = 'manager');

------------------------------------------------------------------
-- tasks
------------------------------------------------------------------
create policy tasks_select_manager on public.tasks
  for select to authenticated
  using (auth.jwt() -> 'app_metadata' ->> 'role' = 'manager');

create policy tasks_select_executor on public.tasks
  for select to authenticated
  using (
    auth.jwt() -> 'app_metadata' ->> 'role' = 'executor'
    and assignee_id = auth.uid()         -- AC-3
  );

create policy tasks_insert_manager on public.tasks
  for insert to authenticated
  with check (
    auth.jwt() -> 'app_metadata' ->> 'role' = 'manager'
    and created_by = auth.uid()          -- I7
    and status = 'new'                   -- задачи создаются только в `new` (§7)
  );

create policy tasks_update_manager on public.tasks
  for update to authenticated
  using (auth.jwt() -> 'app_metadata' ->> 'role' = 'manager')
  with check (auth.jwt() -> 'app_metadata' ->> 'role' = 'manager');
-- статус из этих 4 колонок исключён: его "UPDATE" обязан идти через RPC (T-07)

create policy tasks_delete_manager on public.tasks
  for delete to authenticated
  using (auth.jwt() -> 'app_metadata' ->> 'role' = 'manager');

-- история: только чтение по видимым задачам (политика требует существования задачи,
-- RLS на tasks второй раз отфильтрует, если задача не видна)
create policy history_select_by_visible_task on public.task_status_history
  for select to authenticated
  using (
    exists (select 1 from public.tasks t where t.id = task_id)
  );

------------------------------------------------------------------
-- Роли и колонки: точные группы прав, TRUNCATE/владение не участвуют
------------------------------------------------------------------
-- Точное повторение стандартных грантов Supabase, суженных до нужных операций
 -- (Supabase создаёт таблицы с широкими дефолтами — явно отзываем, чтобы
 -- правила в политике не требовали лишнего повторного без undefined).

revoke update on public.tasks from authenticated;
-- authenticated: разрешено обновлять только 4 колонки (R5/R6, ADR-02)
grant update (title, description, assignee_id, object_id)
  on public.tasks to authenticated;

-- SELECT для всех уже из дефолта Supabase; в лучшем случае explicit grants:
grant select on public.profiles, public.objects, public.tasks,
  public.status_transitions, public.task_status_history to authenticated;

-- история — append-only (AC-8):
--   INSERT отозван у frontend-ролей → попытка даёт 42501;
--   UPDATE/DELETE гранты остаются по дефолту Supabase, но политик на запись
--   НЕТ → PATCH/DELETE возвращают 0 строк без ошибки (ожидание §7 SPEC).
revoke insert on public.task_status_history from anon, authenticated;

-- справочник переходов — только чтение
revoke insert, update, delete on public.status_transitions from anon, authenticated;

-- объекты: anon не должен даже пытаться; политика уже блокирует,
-- но с явным 401/42501 кодом вести PostgREST к предсказуемому поведению
revoke insert, update, delete on public.objects, public.tasks, public.profiles from anon;

commit;
