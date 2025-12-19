begin;

-- Expand tasks within a date window, including virtual recurrences
create or replace function public.get_do_tasks_window(
  p_from date,
  p_to date
)
returns table (
  id uuid,
  user_id uuid,
  title text,
  description text,
  due_date date,
  start_time time without time zone,
  estimate_minutes integer,
  color text,
  notify_enabled boolean,
  notify_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz,
  completed_at timestamptz,
  priority text,
  repeat_interval integer,
  repeat_unit text,
  repeat_weekdays smallint[],
  auto_created_from uuid,
  is_virtual boolean,
  source_task_id uuid
)
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;

  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'invalid window';
  end if;

  -- Concrete tasks already stored in the window
  return query
  select
    t.id,
    t.user_id,
    t.title,
    t.description,
    t.due_date,
    t.start_time,
    t.estimate_minutes,
    t.color,
    t.notify_enabled,
    t.notify_at,
    t.notified_at,
    t.created_at,
    t.completed_at,
    t.priority,
    t.repeat_interval,
    t.repeat_unit,
    t.repeat_weekdays,
    t.auto_created_from,
    false as is_virtual,
    null::uuid as source_task_id
  from public.do_tasks t
  where t.user_id = v_user
    and t.due_date between p_from and p_to;

  -- Virtual recurrences for active repeating tasks
  return query
  with base as (
    select *
    from public.do_tasks t
    where t.user_id = v_user
      and t.completed_at is null
      and t.repeat_interval > 0
      and t.repeat_unit <> 'none'
  ),
  expanded as (
    select b.*, g.n as hop
    from base b
    cross join generate_series(1, 60) as g(n)
  ),
  dates as (
    select
      e.id as src_id,
      public._next_due_date(
        e.due_date + ((e.hop - 1) * interval '1 day')::interval,
        e.repeat_interval,
        e.repeat_unit,
        e.repeat_weekdays
      ) as occ_date,
      e.*
    from expanded e
  )
  select
    gen_random_uuid() as id,
    d.user_id,
    d.title,
    d.description,
    d.occ_date::date as due_date,
    d.start_time,
    d.estimate_minutes,
    d.color,
    d.notify_enabled,
    case when d.start_time is not null then make_timestamp(
      extract(year from d.occ_date)::int,
      extract(month from d.occ_date)::int,
      extract(day from d.occ_date)::int,
      date_part('hour', d.start_time)::int,
      date_part('minute', d.start_time)::int,
      0
    ) else null end as notify_at,
    null::timestamptz as notified_at,
    now() as created_at,
    null::timestamptz as completed_at,
    d.priority,
    d.repeat_interval,
    d.repeat_unit,
    d.repeat_weekdays,
    null::uuid as auto_created_from,
    true as is_virtual,
    d.src_id as source_task_id
  from dates d
  where d.occ_date is not null
    and d.occ_date between p_from and p_to
    and not exists (
      select 1
      from public.do_tasks actual
      where actual.user_id = v_user
        and ((actual.id = d.src_id and actual.due_date = d.occ_date::date)
          or (actual.auto_created_from = d.src_id and actual.due_date = d.occ_date::date))
    );
end;
$$;

grant execute on function public.get_do_tasks_window(date, date) to authenticated;

-- Postpone a task to a new date/time
create or replace function public.postpone_do_task(
  p_task_id uuid,
  p_new_date date,
  p_new_time time default null
)
returns boolean
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_task record;
  v_rows int := 0;
  v_notify timestamptz;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;
  if p_new_date is null then
    raise exception 'new date required';
  end if;

  select * into v_task
  from public.do_tasks
  where id = p_task_id and user_id = v_user
  for update;

  if not found or v_task.completed_at is not null then
    return false;
  end if;

  if p_new_time is not null then
    v_notify := make_timestamp(
      extract(year from p_new_date)::int,
      extract(month from p_new_date)::int,
      extract(day from p_new_date)::int,
      date_part('hour', p_new_time)::int,
      date_part('minute', p_new_time)::int,
      0
    );
  else
    v_notify := null;
  end if;

  update public.do_tasks
  set due_date = p_new_date,
      start_time = coalesce(p_new_time, start_time),
      notify_at = case when notify_enabled and p_new_time is not null then v_notify else notify_at end
  where id = p_task_id and user_id = v_user;

  get diagnostics v_rows = row_count;

  if v_rows > 0 then
    insert into public.do_task_events (task_id, user_id, event_type, payload)
    values (p_task_id, v_user, 'updated', jsonb_build_object('action', 'postpone', 'to_date', p_new_date, 'to_time', p_new_time));
    return true;
  end if;

  return false;
end;
$$;

grant execute on function public.postpone_do_task(uuid, date, time) to authenticated;

-- Extend the estimate of an active task
create or replace function public.extend_do_task_estimate(
  p_task_id uuid,
  p_extra_minutes integer
)
returns boolean
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_task record;
  v_rows int := 0;
  v_extra int := greatest(coalesce(p_extra_minutes, 0), 0);
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;
  if v_extra <= 0 then
    raise exception 'extra minutes must be > 0';
  end if;

  select * into v_task
  from public.do_tasks
  where id = p_task_id and user_id = v_user
  for update;

  if not found or v_task.completed_at is not null then
    return false;
  end if;

  update public.do_tasks
  set estimate_minutes = greatest(coalesce(estimate_minutes, 0), 0) + v_extra
  where id = p_task_id and user_id = v_user;

  get diagnostics v_rows = row_count;

  if v_rows > 0 then
    insert into public.do_task_events (task_id, user_id, event_type, payload)
    values (p_task_id, v_user, 'updated', jsonb_build_object('action', 'extend_estimate', 'extra', v_extra));
    return true;
  end if;

  return false;
end;
$$;

grant execute on function public.extend_do_task_estimate(uuid, integer) to authenticated;

commit;