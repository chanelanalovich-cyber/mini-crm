-- T-09 · SQL-проверка матрицы переходов
-- DoD: 5 разрешённых пар проходят, 15 запрещённых отклоняются, 0 unexpected.
-- Дополнительно: каждая из 5 разрешённых пар проверяется под обратной ролью
-- и тоже обязана отклониться (role-mismatch rechecks).
--
-- set_config ниже — ТЕСТОВАЯ ОБВЯЗКА, не прод-код: она эмулирует ровно то,
-- что PostgREST делает с каждым HTTP-запросом (класть JWT в
-- request.jwt.claims / request.jwt.claim.sub). В прод-коде GUC не
-- используются ни для чего (запрет 2 PROMPT.md).
--
-- Требует: миграции + сид + пользователи (manager/executor1 @minicrm.test).
-- Запуск:
--   psql "postgres://postgres:postgres@127.0.0.1:54322/postgres" \
--        -v ON_ERROR_STOP=1 -f scripts/matrix_check.sql

begin;
alter table public.tasks disable trigger trg_tasks_validate_transition;

do $$
declare
  v_manager uuid;
  v_executor uuid;
  v_object uuid;
  v_actor uuid;
  v_role text;
  v_from task_status;
  v_to task_status;
  v_task uuid;
  v_expected text;
  v_state text;
  rq record;
  v_pass int := 0;
  v_reject int := 0;
  v_role_mismatch_reject int := 0;
  v_unexpected int := 0;
  statuses task_status[] := enum_range(null::task_status);
begin
  select id into v_manager  from auth.users where email = 'manager@minicrm.test';
  select id into v_executor from auth.users where email = 'executor1@minicrm.test';
  select id into v_object   from public.objects where created_by = v_manager limit 1;

  if v_manager is null or v_executor is null or v_object is null then
    raise exception 'нет данных: сначала сид и пользователи (README)';
  end if;

  ------------------------------------------------------------
  -- Фаза 1: 20 не-диагональных пар.
  -- Роль попытки — каноническая из матрицы, если пара в матрице есть,
  -- иначе executor (произвольная фиксация для воспроизводимости).
  ------------------------------------------------------------
  for i in 1..array_length(statuses, 1) loop
    for j in 1..array_length(statuses, 1) loop
      v_from := statuses[i];
      v_to := statuses[j];
      continue when v_from = v_to;  -- диагональные no-op пропускаются (§6)

      select coalesce(max(role), 'executor') into v_role
      from public.status_transitions st
      where st.from_status = v_from and st.to_status = v_to;

      v_expected := case when exists (
        select 1 from public.status_transitions st
        where st.from_status = v_from and st.to_status = v_to
          and st.role = v_role
      ) then 'OK' else 'PT409' end;

      v_actor := case v_role when 'manager' then v_manager else v_executor end;

      insert into public.tasks (object_id, title, assignee_id, created_by)
        values (v_object, 'matrix-check ' || v_from || '->' || v_to, v_executor, v_manager)
        returning id into v_task;
      -- Создание отмечено триггером истории (NULL→new). From-статус ставим
      -- прямым UPDATE — валидатор на время скрипта отключён (см. выше).
      update public.tasks set status = v_from where id = v_task;

      -- эмуляция сессии — как PostgREST передаёт JWT в запрос
      perform set_config('request.jwt.claim.sub', v_actor::text, true);
      perform set_config('request.jwt.claims',
        json_build_object(
          'sub', v_actor::text,
          'app_metadata', json_build_object('role', v_role)
        )::text, true);

      -- комментарий обязателен только при переходе в rework (R4): передаём
      -- его для таких попыток, чтобы проверить саму матрицу, а не PT422
      begin
        perform public.transition_task(
          v_task,
          v_to,
          case when v_to = 'rework' then 'тест матрицы: правки обязательны' else null end
        );
        v_state := 'OK';
      exception when others then
        v_state := sqlstate;
      end;

      if v_state = v_expected then
        if v_expected = 'OK' then
          v_pass := v_pass + 1;
          raise notice 'PASS  % -> % by %', v_from, v_to, v_role;
        else
          v_reject := v_reject + 1;
          raise notice 'REJECT  % -> % by % (код %)', v_from, v_to, v_role, v_state;
        end if;
      else
        v_unexpected := v_unexpected + 1;
        raise notice 'UNEXPECTED % -> % by % (получен %, ожидался %)',
          v_from, v_to, v_role, v_state, v_expected;
      end if;

      delete from public.tasks where id = v_task;
      perform set_config('request.jwt.claim.sub', '', true);
      perform set_config('request.jwt.claims', '', true);
    end loop;
  end loop;

  ------------------------------------------------------------
  -- Фаза 2: каждая из 5 разрешённых пар под ОБРАТНОЙ ролью.
  ------------------------------------------------------------
  for rq in
    select st.from_status, st.to_status,
      case st.role when 'manager' then 'executor' else 'manager' end as wrong_role
    from public.status_transitions st
  loop
    v_from := rq.from_status;
    v_to := rq.to_status;
    v_role := rq.wrong_role;
    v_actor := case v_role when 'manager' then v_manager else v_executor end;

    insert into public.tasks (object_id, title, assignee_id, created_by)
      values (v_object, 'matrix-check-mismatch ' || v_from || '->' || v_to, v_executor, v_manager)
      returning id into v_task;
    update public.tasks set status = v_from where id = v_task;

    perform set_config('request.jwt.claim.sub', v_actor::text, true);
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_actor::text,
                        'app_metadata', json_build_object('role', v_role))::text, true);

    begin
      perform public.transition_task(v_task, v_to, null);
      v_state := 'OK';
    exception when others then
      v_state := sqlstate;
    end;

    if v_state in ('PT403', 'PT409') then
      v_role_mismatch_reject := v_role_mismatch_reject + 1;
      raise notice 'ROLE-MISMATCH REJECT % -> % as % (код %)', v_from, v_to, v_role, v_state;
    else
      v_unexpected := v_unexpected + 1;
      raise notice 'UNEXPECTED role-mismatch % -> % as %: получен %', v_from, v_to, v_role, v_state;
    end if;

    delete from public.tasks where id = v_task;
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '', true);
  end loop;

  --------------------------------------------------------------
  -- Фаза 3 (дополнительная): rework без комментария — PT422 (R4)
  --------------------------------------------------------------
  v_from := 'on_review'; v_to := 'rework';
  insert into public.tasks (object_id, title, assignee_id, created_by)
    values (v_object, 'matrix-check-no-comment', v_executor, v_manager)
    returning id into v_task;
  update public.tasks set status = v_from where id = v_task;

  perform set_config('request.jwt.claim.sub', v_manager::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_manager::text,
      'app_metadata', json_build_object('role', 'manager'))::text, true);

  begin
    perform public.transition_task(v_task, v_to, null);
    v_state := 'OK';
  exception when others then
    v_state := sqlstate;
  end;

  if v_state = 'PT422' then
    raise notice 'NO-COMMENT REJECT on_review -> rework: получен PT422';
  else
    v_unexpected := v_unexpected + 1;
    raise notice 'UNEXPECTED rework без комментария: получен %, ожидался PT422', v_state;
  end if;

  delete from public.tasks where id = v_task;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  raise notice '--- ИТОГ T-09: passed=% / rejected=% / role_mismatch_rejected=% / unexpected=%',
    v_pass, v_reject, v_role_mismatch_reject, v_unexpected;

  if v_unexpected > 0 or v_pass <> 5 or v_reject <> 15 then
    raise exception 'T-09 FAILED: матрица не соответствует спеке (passed=%, rejected=%, unexpected=%)',
      v_pass, v_reject, v_unexpected;
  end if;
end;
$$;

alter table public.tasks enable trigger trg_tasks_validate_transition;
commit;
