-- T-08 · Сид: 1 manager, 2 executor, 3 объекта, 9 задач в разных статусах
-- Порядок обязателен: пользователи (T-06) должны существовать ДО сида:
-- INSERT INTO auth.users запрещён — лочится на GoTrue-триггерах.
-- Пользователей создаёт человек (Dashboard) или скрипт auth.admin.createUser()
-- с service_role (scripts/create-users.mjs).
-- Сид ищет пользователей по email; если нет — уходит с NOTICE, не с ошибкой:
-- сид безопасен и для db reset на пустом стеке.
--
-- Задачи создаются INSERT'ом со статусом 'new' — создание отмечает триггер
-- истории (from_status IS NULL). Цепочки переходов в историю досыпаются
-- вручную ровно теми же строками, которые записал бы RPC transition_task;
-- для этого на время сида выключается ТОЛЬКО триггер-валидатор (именованный,
-- он проверяет реальные HTTP-переходы) — всё в одной транзакции, включается
-- обратно. История при этом остаётся неизменяемой — комментарий при возврате
-- задан прямо в INSERT цепочки, UPDATE по записи истории не выполняется.
begin;

do $$
declare
  m_id uuid;
  e1_id uuid;
  e2_id uuid;
  o1 uuid;
  o2 uuid;
  o3 uuid;
  t_formwork uuid;
  t_materials uuid;
  t_report uuid;
  t_recon uuid;
  t_electrics uuid;
  t_finish uuid;
  t_docs uuid;
  t_safety uuid;
begin
  ------------------------------------------------------------
  -- Пользователи созданы заранее (Dashboard / create-users.mjs)
  ------------------------------------------------------------
  select id into m_id  from auth.users where email = 'manager@minicrm.test';
  select id into e1_id from auth.users where email = 'executor1@minicrm.test';
  select id into e2_id from auth.users where email = 'executor2@minicrm.test';

  if m_id is null or e1_id is null or e2_id is null then
    raise notice 'seed: пользователи не найдены (manager@minicrm.test, executor1@minicrm.test, executor2@minicrm.test)';
    raise notice 'seed: создайте их по README (scripts/create-users.mjs) и запустите сид повторно';
    return;
  end if;

  ------------------------------------------------------------
  -- Профили
  ------------------------------------------------------------
  insert into public.profiles (id, full_name) values
    (m_id,  'Анна Ковалёва'),
    (e1_id, 'Иван Петров'),
    (e2_id, 'Ольга Сидорова')
  on conflict (id) do update set full_name = excluded.full_name;

  ------------------------------------------------------------
  -- Объекты (3), создал manager
  ------------------------------------------------------------
  select id into o1 from public.objects where name = 'ЖК «Зелёный шум»' limit 1;
  if o1 is null then
    insert into public.objects (name, address, created_by)
      values ('ЖК «Зелёный шум»', 'ул. Лесная, 12, Минск', m_id) returning id into o1;
  end if;

  select id into o2 from public.objects where name = 'Магазин «Ткач»' limit 1;
  if o2 is null then
    insert into public.objects (name, address, created_by)
      values ('Магазин «Ткач»', 'пр. Победителей, 7, Минск', m_id) returning id into o2;
  end if;

  select id into o3 from public.objects where name = 'Реконструкция склада' limit 1;
  if o3 is null then
    insert into public.objects (name, address, created_by)
      values ('Реконструкция склада', 'ул. Промышленная, 45, Минск', m_id) returning id into o3;
  end if;

  ------------------------------------------------------------
  -- Отключаем ТОЛЬКО триггер-валидатор (его работа — проверять реальные
  -- переходы по JWT из HTTP-контекста; в сиде мы воспроизводим данные)
  ------------------------------------------------------------
  alter table public.tasks disable trigger trg_tasks_validate_transition;

  if not exists (select 1 from public.tasks) then
    --------------------------------------------------------
    -- 9 задач: создаются в 'new' (создание отмечает триггер истории),
    -- затем каждому переходу — своя строка в task_status_history,
    -- и одна UPDATE до финального статуса.
    --------------------------------------------------------

    -- 1 (e1): in_progress — заливка
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o1, 'Залить фундамент секции A1', 'Армирование проверить до заливки', e1_id, m_id)
      returning id into t_formwork;

    -- 2 (e1): in_progress — бетон
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o1, 'Заказать бетон М300', 'Объём 120 м³, поставка по графику заливки', e1_id, m_id)
      returning id into t_materials;

    -- 3 (e1): on_review — геодезия
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o1, 'Смонтировать геодезический отчёт секции A2', 'Фотоотчёт приложить в конце смены', e1_id, m_id)
      returning id into t_report;

    -- 4 (e1): rework (manager вернул с комментарием)
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o2, 'Демонтаж перегородок 2 этажа', 'Согласованная схема демонтажа в ведомости', e1_id, m_id)
      returning id into t_recon;

    -- 5 (e1): done
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o2, 'Монтаж электрощитовой', 'Щитовая, по проекту ЭС-07', e1_id, m_id)
      returning id into t_electrics;

    -- 6 (e2): new
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o3, 'Осмотреть кровлю склада', 'Перед зимним сезоном', e2_id, m_id);

    -- 7 (e2): in_progress
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o3, 'Замена входных групп', '2 двери, по спецификации ДГ-12', e2_id, m_id)
      returning id into t_finish;

    -- 8 (e2): on_review
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o3, 'Пройти пожарный аудит', 'Акты согласовать с пожарным инспектором', e2_id, m_id)
      returning id into t_docs;

    -- 9 (e2): done
    insert into public.tasks (object_id, title, description, assignee_id, created_by) values
      (o3, 'Установить контроль доступа', 'СКУД на 6 проходных', e2_id, m_id)
      returning id into t_safety;

    --------------------------------------------------------
    -- Цепочки переходов — досыпаем в историю
    -- (то же, что записал бы RPC: new→in_progress (executor),
    --  in_progress→on_review (executor), on_review→done/rework (manager),
    --  rework→in_progress (executor))
    --------------------------------------------------------
    insert into public.task_status_history (task_id, from_status, to_status, actor_id, comment) values
      (t_formwork,  'new',         'in_progress', e1_id, null),
      (t_materials, 'new',         'in_progress', e1_id, null),
      (t_report,    'new',         'in_progress', e1_id, null),
      (t_report,    'in_progress', 'on_review',   e1_id, null),
      (t_recon,     'new',         'in_progress', e1_id, null),
      (t_recon,     'in_progress', 'on_review',   e1_id, null),
      (t_recon,     'on_review',   'rework',      m_id,  'Схема демонтажа не согласована, перепутан этаж'),
      (t_recon,     'rework',      'in_progress', e1_id, null),
      (t_electrics, 'new',         'in_progress', e1_id, null),
      (t_electrics, 'in_progress', 'on_review',   e1_id, null),
      (t_electrics, 'on_review',   'done',        m_id,  null),
      (t_finish,    'new',         'in_progress', e2_id, null),
      (t_docs,      'new',         'in_progress', e2_id, null),
      (t_docs,      'in_progress', 'on_review',   e2_id, null),
      (t_safety,    'new',         'in_progress', e2_id, null),
      (t_safety,    'in_progress', 'on_review',   e2_id, null),
      (t_safety,    'on_review',   'done',        m_id,  null);

    -- финальные статусы
    update public.tasks set status = 'in_progress' where id = t_formwork;
    update public.tasks set status = 'in_progress' where id = t_materials;
    update public.tasks set status = 'on_review'   where id = t_report;
    update public.tasks set status = 'in_progress' where id = t_recon;
    update public.tasks set status = 'done'        where id = t_electrics;
    update public.tasks set status = 'in_progress' where id = t_finish;
    update public.tasks set status = 'on_review'   where id = t_docs;
    update public.tasks set status = 'done'        where id = t_safety;
  end if;

  alter table public.tasks enable trigger trg_tasks_validate_transition;
end;
$$;

commit;
