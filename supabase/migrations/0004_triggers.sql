-- T-05 · Триггеры
-- Спека: SPEC §8 M1, ADR-05/06 + архитектурное решение по комментарию:
-- комментарий хранится в истории (A-5), но триггер не может его получить
-- (GUC и колонка transition_comment запрещены). Поэтому:
--   * историю при СОЗДАНИИ задачи (from_status IS NULL) пишет триггер AFTER INSERT;
--   * историю при СМЕНЕ СТАТУСА пишет RPC transition_task (T-07) тем же
--     INSERT в той же транзакции — I4 и «забыть нельзя» сохранены: все
--     переходы идут только через RPC (у authenticated нет UPDATE на status);
--   * валидация перехода дублируется триггером BEFORE UPDATE как вторая линия
--     (матрица + роль + assignee), комментарий при rework проверяет RPC (PT422);
--   * BEFORE UPDATE на истории — RAISE EXCEPTION, история неизменяема;
--     триггера на DELETE истории нет — каскад при удалении задачи работает.
begin;

-- 1) updated_at
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- 2) История при создании задачи: ровно одна запись, from_status IS NULL (I4)
create or replace function public.log_task_creation()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  insert into public.task_status_history (task_id, from_status, to_status, actor_id)
  values (new.id, null, new.status, new.created_by);
  return new;
end;
$$;

create trigger trg_tasks_creation_history
  after insert on public.tasks
  for each row execute function public.log_task_creation();

-- 3) Вторая линия валидации: прямой UPDATE tasks.status невозможен для
--    authenticated (нет гранта на колонку), но триггер страхует любой путь:
--    пара обязана быть в матрице с ролью актора (R1), у исполнителя —
--    дополнительно assignee_id = auth.uid() (R2).
create or replace function public.validate_status_transition()
returns trigger language plpgsql as $$
declare
  v_role text;
  v_cnt  int;
  v_cnt_role int;
begin
  if new.status is distinct from old.status then
    v_role := auth.jwt() -> 'app_metadata' ->> 'role';

    -- пара существует в матрице?
    select count(*) into v_cnt
    from public.status_transitions st
    where st.from_status = old.status and st.to_status = new.status;

    if v_cnt = 0 then
      raise exception 'Недопустимый переход статуса' using errcode = 'PT409';
    end if;

    -- роль актора совпадает с ролью строки матрицы?
    select count(*) into v_cnt_role
    from public.status_transitions st
    where st.from_status = old.status and st.to_status = new.status
      and st.role = v_role;

    if v_cnt_role = 0 or v_role is null then
      raise exception 'Роль не имеет права на этот переход' using errcode = 'PT403';
    end if;

    -- исполнитель двигает только свои задачи (R2)
    if v_role = 'executor' and new.assignee_id is distinct from auth.uid() then
      raise exception 'Задача недоступна' using errcode = 'PT404';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_tasks_validate_transition
  before update on public.tasks
  for each row execute function public.validate_status_transition();

-- 4) Неизменяемость истории (ADR-06): только UPDATE; DELETE не перехватываем —
--    каскад при удалении задачи должен работать.
create or replace function public.freeze_task_history()
returns trigger language plpgsql as $$
begin
  raise exception 'История переходов неизменяема' using errcode = 'PT403';
end;
$$;

create trigger trg_task_history_immutable
  before update on public.task_status_history
  for each row execute function public.freeze_task_history();

commit;
