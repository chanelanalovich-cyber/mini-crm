-- T-03 · Справочник переходов
-- Спека: SPEC §6. Пять разрешённых переходов, строки «— → new» нет:
-- создание задачи обрабатывает INSERT-триггером, а не переходом.
insert into public.status_transitions (from_status, to_status, role) values
  ('new',        'in_progress', 'executor'),
  ('in_progress','on_review',   'executor'),
  ('on_review',  'done',        'manager'),
  ('on_review',  'rework',      'manager'),
  ('rework',     'in_progress', 'executor')
on conflict (from_status, to_status, role) do nothing;
