-- T-02 · Таблицы и enum
-- Спека: SPEC §5. `objects.name` не уникален. FK tasks.object_id → RESTRICT,
-- task_status_history.task_id → CASCADE. created_by — NOT NULL DEFAULT auth.uid().
begin;

create type public.task_status as enum ('new', 'in_progress', 'on_review', 'rework', 'done');

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null,
  created_at timestamptz not null default now()
);

create table public.objects (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  address    text,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);
create index objects_created_by_idx on public.objects (created_by);

create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  object_id    uuid not null references public.objects (id) on delete restrict,
  title        text not null,
  description  text,
  assignee_id  uuid not null references public.profiles (id),
  status       public.task_status not null default 'new',
  created_by   uuid not null default auth.uid() references public.profiles (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index tasks_assignee_status_idx on public.tasks (assignee_id, status);
create index tasks_object_idx on public.tasks (object_id);

create table public.status_transitions (
  from_status public.task_status not null,
  to_status   public.task_status not null,
  role        text   not null check (role in ('manager', 'executor')),
  primary key (from_status, to_status, role)
);

create table public.task_status_history (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks (id) on delete cascade,
  from_status public.task_status,
  to_status   public.task_status not null,
  actor_id    uuid not null references public.profiles (id),
  comment     text,
  created_at  timestamptz not null default now()
);
create index task_status_history_task_idx on public.task_status_history (task_id, created_at);

commit;
