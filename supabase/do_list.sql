-- Do List schema, RLS policies, indexes, and RPCs (idempotent)

begin;

create extension if not exists "pgcrypto";

-- Tasks owned by a user
create table if not exists public.do_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  due_date date not null default (now()::date),
  start_time time without time zone,
  estimate_minutes integer not null default 0 check (estimate_minutes >= 0),
  color text,
  notify_enabled boolean not null default false,
  notify_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_do_tasks_user_date on public.do_tasks (user_id, due_date desc, created_at desc);
create index if not exists idx_do_tasks_notify_due on public.do_tasks (notify_at)
  where notify_enabled = true and notified_at is null;

-- Enable RLS
alter table public.do_tasks enable row level security;

-- Drop existing policies (idempotent)
drop policy if exists do_tasks_select on public.do_tasks;
drop policy if exists do_tasks_insert on public.do_tasks;
drop policy if exists do_tasks_update on public.do_tasks;
drop policy if exists do_tasks_delete on public.do_tasks;

-- Owner-only access
create policy do_tasks_select on public.do_tasks for select using (auth.uid() = user_id);
create policy do_tasks_insert on public.do_tasks for insert with check (auth.uid() = user_id);
create policy do_tasks_update on public.do_tasks for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy do_tasks_delete on public.do_tasks for delete using (auth.uid() = user_id);

-- Clean old function signatures if present
drop function if exists public.create_do_task(text, text, date, time, integer, text);
drop function if exists public.create_do_task(text, text, date, time, integer, text, boolean, timestamptz);
drop function if exists public.delete_do_task(uuid);
drop function if exists public.update_do_task(uuid, text, text, date, time, integer, text);
drop function if exists public.update_do_task(uuid, text, text, date, time, integer, text, boolean, timestamptz);

-- RPC: create a task for the current user
create function public.create_do_task(
  p_title text,
  p_description text default null,
  p_date date default now()::date,
  p_start_time time default null,
  p_estimate_minutes integer default 0,
  p_color text default null,
  p_notify_enabled boolean default false,
  p_notify_at timestamptz default null
)
returns uuid
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;
  if p_title is null or length(trim(p_title)) = 0 then
    raise exception 'title required';
  end if;
  if p_estimate_minutes is null or p_estimate_minutes < 0 then
    raise exception 'estimate must be >= 0';
  end if;

  insert into public.do_tasks (user_id, title, description, due_date, start_time, estimate_minutes, color, notify_enabled, notify_at)
  values (v_user, trim(p_title), nullif(trim(p_description), ''), coalesce(p_date, now()::date), p_start_time, p_estimate_minutes, nullif(trim(p_color), ''), coalesce(p_notify_enabled, false), p_notify_at)
  returning id into v_id;

  return v_id;
end;
$$;

-- RPC: delete a task owned by the current user
create function public.delete_do_task(p_task_id uuid)
returns boolean
language plpgsql
as $$
declare
  v_count int;
begin
  delete from public.do_tasks where id = p_task_id and user_id = auth.uid();
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

grant execute on function public.create_do_task(text, text, date, time, integer, text, boolean, timestamptz) to authenticated;
grant execute on function public.delete_do_task(uuid) to authenticated;

-- RPC: update a task owned by the current user
create function public.update_do_task(
  p_task_id uuid,
  p_title text,
  p_description text default null,
  p_date date default now()::date,
  p_start_time time default null,
  p_estimate_minutes integer default 0,
  p_color text default null,
  p_notify_enabled boolean default null,
  p_notify_at timestamptz default null
)
returns boolean
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_count int;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;
  if p_title is null or length(trim(p_title)) = 0 then
    raise exception 'title required';
  end if;
  if p_estimate_minutes is null or p_estimate_minutes < 0 then
    raise exception 'estimate must be >= 0';
  end if;

  update public.do_tasks
  set title = trim(p_title),
      description = nullif(trim(p_description), ''),
      due_date = coalesce(p_date, now()::date),
      start_time = p_start_time,
      estimate_minutes = p_estimate_minutes,
      color = nullif(trim(p_color), ''),
      notify_enabled = coalesce(p_notify_enabled, notify_enabled),
      notify_at = coalesce(p_notify_at, notify_at)
  where id = p_task_id and user_id = v_user;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

grant execute on function public.update_do_task(uuid, text, text, date, time, integer, text, boolean, timestamptz) to authenticated;

commit;