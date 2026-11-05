-- T-07 · RPC transition_task — единственный путь смены статуса
-- Спека: SPEC §8 M2, ADR-02. SECURITY DEFINER, search_path зафиксирован.
-- Комментарий — ОБЫЧНЫЙ ПАРАМЕТР (запрет 2 PROMPT.md): никаких
-- current_setting/set_config и колонки transition_comment.
--
-- Коды ошибок: PT401 (нет сессии), PT403 (роль не та), PT404 (задача не
-- найдена/не видна), PT409 (пары нет в матрице / статус уже другой),
-- PT422 (пустой комментарий при возврате в rework).
begin;

create or replace function public.transition_task(
  p_task_id    uuid,
  p_new_status public.task_status,
  p_comment    text default null
)
returns public.tasks
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role    text;
  v_actor   uuid;
  v_task    public.tasks;
  v_exists  int;
  v_allowed boolean;
begin
  ----------------------------------------------------------------
  -- 1. Сессия (PT401)
  ----------------------------------------------------------------
  v_actor := auth.uid();
  if v_actor is null then
    raise exception 'Нет сессии' using errcode = 'PT401';
  end if;

  v_role := auth.jwt() -> 'app_metadata' ->> 'role';
  if v_role not in ('manager', 'executor') then
    raise exception 'Нет прав на это действие' using errcode = 'PT403';
  end if;

  ----------------------------------------------------------------
  -- 2. Чтение задачи с учётом видимости (PT404)
  --    SECURITY DEFINER не проходит RLS, поэтому видимость проверяем
  --    здесь ровно по тем же правилам, что и политика SELECT на tasks:
  --    manager — все, executor — только assignee_id = auth.uid().
  ----------------------------------------------------------------
  select * into v_task
  from public.tasks
  where id = p_task_id
    and (
      v_role = 'manager'
      or (v_role = 'executor' and assignee_id = v_actor)
    );

  if not found then
    raise exception 'Задача не найдена или недоступна' using errcode = 'PT404';
  end if;

  ----------------------------------------------------------------
  -- 3. Переход по матрице (PT409 / PT403)
  --    no-op (from = to) — пропускаем молча, статус уже другой (R1)
  ----------------------------------------------------------------
  if v_task.status = p_new_status then
    raise exception 'Действие недоступно: статус изменился' using errcode = 'PT409';
  end if;

  select count(*) into v_exists
  from public.status_transitions st
  where st.from_status = v_task.status
    and st.to_status = p_new_status
    and st.role = v_role;

  if v_exists = 0 then
    raise exception 'Действие недоступно: статус изменился' using errcode = 'PT409';
  end if;

  ----------------------------------------------------------------
  -- 4. assignee для исполнителя (R2) — на всякий случай, хотя
  --    проверка видимости уже это покрыла
  ----------------------------------------------------------------
  if v_role = 'executor' and v_task.assignee_id is distinct from v_actor then
    raise exception 'Задача не найдена или недоступна' using errcode = 'PT404';
  end if;

  ----------------------------------------------------------------
  -- 5. Комментарий: обязателен только при возврате в rework (R4, PT422)
  ----------------------------------------------------------------
  if p_new_status = 'rework'
     and (p_comment is null or btrim(p_comment) = '') then
    raise exception 'Опишите, что нужно доработать' using errcode = 'PT422';
  end if;

  ----------------------------------------------------------------
  -- 6. UPDATE; история пишется триггером в той же транзакции (ADR-05)
  ----------------------------------------------------------------
  update public.tasks
  set status = p_new_status
  where id = p_task_id;

  insert into public.task_status_history (task_id, from_status, to_status, actor_id, comment)
  values (p_task_id, v_task.status, p_new_status, v_actor, nullif(btrim(p_comment), ''));

  ----------------------------------------------------------------
  -- 7. Возвращаем строку задачи ПОСЛЕ обновления
  ----------------------------------------------------------------
  select * into v_task from public.tasks where id = p_task_id;
  return v_task;
end;
$$;

commit;
