-- Notification fields and updated RPCs for Do List (Android push)

begin;

-- Add notification columns if missing
alter table public.do_tasks
  add column if not exists notify_enabled boolean not null default false,
  add column if not exists notify_at timestamptz,
  add column if not exists notified_at timestamptz;

-- Helpful index for scheduler queries
create index if not exists idx_do_tasks_notify_due
  on public.do_tasks (notify_at)
  where notify_enabled = true and notified_at is null;

-- Device tokens table for FCM (Android)
create table if not exists public.device_tokens (
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('android')), -- extend later if needed
  token text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, token)
);

alter table public.device_tokens enable row level security;

drop policy if exists device_tokens_select on public.device_tokens;
drop policy if exists device_tokens_upsert on public.device_tokens;
drop policy if exists device_tokens_delete on public.device_tokens;

create policy device_tokens_select on public.device_tokens for select
  using (auth.uid() = user_id);

-- Allow inserting own tokens and upserting same (primary key covers dedupe)
create policy device_tokens_upsert on public.device_tokens for insert
  with check (auth.uid() = user_id);

create policy device_tokens_delete on public.device_tokens for delete
  using (auth.uid() = user_id);

-- Replace RPCs with versions that accept notification fields
drop function if exists public.create_do_task(text, text, date, time, integer, text);
drop function if exists public.update_do_task(uuid, text, text, date, time, integer, text);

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

grant select, insert, delete on table public.device_tokens to authenticated;
grant execute on function public.create_do_task(text, text, date, time, integer, text, boolean, timestamptz) to authenticated;
grant execute on function public.update_do_task(uuid, text, text, date, time, integer, text, boolean, timestamptz) to authenticated;

commit;

