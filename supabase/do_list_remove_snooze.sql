begin;

alter table public.do_tasks
  drop column if exists snoozed_until;

-- Remove legacy snooze helpers
drop function if exists public.snooze_do_task(uuid, integer, timestamptz);
drop function if exists public.resume_do_task(uuid);

-- Recreate create/update/complete functions without snooze handling
create or replace function public.create_do_task(
  p_title text,
  p_description text default null,
  p_date date default now()::date,
  p_start_time time default null,
  p_estimate_minutes integer default 0,
  p_color text default null,
  p_notify_enabled boolean default false,
  p_notify_at timestamptz default null,
  p_priority text default 'normal',
  p_repeat_interval integer default 0,
  p_repeat_unit text default 'none',
  p_repeat_weekdays smallint[] default null
)
returns uuid
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_priority text;
  v_repeat_interval integer;
  v_repeat_unit text;
  v_repeat_weekdays smallint[];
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

  select priority, repeat_interval, repeat_unit, repeat_weekdays
  into v_priority, v_repeat_interval, v_repeat_unit, v_repeat_weekdays
  from public._normalize_task_schedule(p_priority, p_repeat_interval, p_repeat_unit, p_repeat_weekdays);

  if v_repeat_unit = 'week' and (v_repeat_weekdays is null or array_length(v_repeat_weekdays, 1) = 0) then
    v_repeat_weekdays := ARRAY[extract(dow from coalesce(p_date, now()::date))::smallint];
  end if;

  insert into public.do_tasks (
    user_id,
    title,
    description,
    due_date,
    start_time,
    estimate_minutes,
    color,
    notify_enabled,
    notify_at,
    priority,
    repeat_interval,
    repeat_unit,
    repeat_weekdays,
    completed_at
  )
  values (
    v_user,
    trim(p_title),
    nullif(trim(p_description), ''),
    coalesce(p_date, now()::date),
    p_start_time,
    p_estimate_minutes,
    nullif(trim(p_color), ''),
    coalesce(p_notify_enabled, false),
    p_notify_at,
    v_priority,
    v_repeat_interval,
    v_repeat_unit,
    v_repeat_weekdays,
    null
  )
  returning id into v_id;

  insert into public.do_task_events (task_id, user_id, event_type, payload)
  values (v_id, v_user, 'created', jsonb_build_object('priority', v_priority, 'repeat_unit', v_repeat_unit, 'repeat_interval', v_repeat_interval));

  return v_id;
end;
$$;

create or replace function public.update_do_task(
  p_task_id uuid,
  p_title text,
  p_description text default null,
  p_date date default now()::date,
  p_start_time time default null,
  p_estimate_minutes integer default 0,
  p_color text default null,
  p_notify_enabled boolean default null,
  p_notify_at timestamptz default null,
  p_priority text default null,
  p_repeat_interval integer default null,
  p_repeat_unit text default null,
  p_repeat_weekdays smallint[] default null
)
returns boolean
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_task record;
  v_priority text;
  v_repeat_interval integer;
  v_repeat_unit text;
  v_repeat_weekdays smallint[];
  v_updated boolean := false;
  v_rows integer := 0;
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

  select * into v_task
  from public.do_tasks
  where id = p_task_id and user_id = v_user;

  if not found then
    return false;
  end if;

  select priority, repeat_interval, repeat_unit, repeat_weekdays
  into v_priority, v_repeat_interval, v_repeat_unit, v_repeat_weekdays
  from public._normalize_task_schedule(
    coalesce(p_priority, v_task.priority),
    coalesce(p_repeat_interval, v_task.repeat_interval),
    coalesce(p_repeat_unit, v_task.repeat_unit),
    coalesce(p_repeat_weekdays, v_task.repeat_weekdays)
  );

  if v_repeat_unit = 'week' and (v_repeat_weekdays is null or array_length(v_repeat_weekdays, 1) = 0) then
    v_repeat_weekdays := coalesce(v_task.repeat_weekdays, ARRAY[extract(dow from v_task.due_date)::smallint]);
  end if;

  update public.do_tasks
  set title = trim(p_title),
      description = nullif(trim(p_description), ''),
      due_date = coalesce(p_date, now()::date),
      start_time = p_start_time,
      estimate_minutes = p_estimate_minutes,
      color = nullif(trim(p_color), ''),
      notify_enabled = coalesce(p_notify_enabled, notify_enabled),
      notify_at = coalesce(p_notify_at, notify_at),
      priority = v_priority,
      repeat_interval = v_repeat_interval,
      repeat_unit = v_repeat_unit,
      repeat_weekdays = v_repeat_weekdays
  where id = p_task_id and user_id = v_user;

  get diagnostics v_rows = row_count;
  v_updated := v_rows > 0;

  if v_updated then
    insert into public.do_task_events (task_id, user_id, event_type, payload)
    values (p_task_id, v_user, 'updated', jsonb_build_object('priority', v_priority, 'repeat_unit', v_repeat_unit, 'repeat_interval', v_repeat_interval));
  end if;

  return v_updated;
end;
$$;

create or replace function public.complete_do_task(
  p_task_id uuid,
  p_completed_at timestamptz default now()
)
returns jsonb
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_task record;
  v_new_id uuid;
  v_next_due date;
  v_start time;
  v_notify timestamptz;
  v_completed_at timestamptz := coalesce(p_completed_at, now());
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;

  select * into v_task
  from public.do_tasks
  where id = p_task_id and user_id = v_user
  for update;

  if not found then
    return jsonb_build_object('completed', false);
  end if;

  if v_task.completed_at is not null then
    return jsonb_build_object('completed', true, 'alreadyCompleted', true);
  end if;

  update public.do_tasks
  set completed_at = v_completed_at,
      notify_enabled = false,
      notify_at = null
  where id = p_task_id;

  insert into public.do_task_events (task_id, user_id, event_type, payload)
  values (p_task_id, v_user, 'completed', jsonb_build_object('completed_at', v_completed_at));

  if v_task.repeat_interval > 0 and v_task.repeat_unit <> 'none' then
    v_next_due := public._next_due_date(
      greatest(coalesce(date(v_completed_at), v_task.due_date), v_task.due_date),
      v_task.repeat_interval,
      v_task.repeat_unit,
      v_task.repeat_weekdays
    );

    if v_next_due is not null then
      v_start := v_task.start_time;
      if v_start is not null then
        v_notify := make_timestamp(
          extract(year from v_next_due)::int,
          extract(month from v_next_due)::int,
          extract(day from v_next_due)::int,
          date_part('hour', v_start)::int,
          date_part('minute', v_start)::int,
          0
        );
      else
        v_notify := null;
      end if;

      insert into public.do_tasks (
        user_id,
        title,
        description,
        due_date,
        start_time,
        estimate_minutes,
        color,
        notify_enabled,
        notify_at,
        priority,
        repeat_interval,
        repeat_unit,
        repeat_weekdays,
        auto_created_from
      )
      values (
        v_user,
        v_task.title,
        v_task.description,
        v_next_due,
        v_task.start_time,
        v_task.estimate_minutes,
        v_task.color,
        v_task.notify_enabled,
        v_notify,
        v_task.priority,
        v_task.repeat_interval,
        v_task.repeat_unit,
        v_task.repeat_weekdays,
        v_task.id
      )
      returning id into v_new_id;

      insert into public.do_task_events (task_id, user_id, event_type, payload)
      values (v_new_id, v_user, 'created', jsonb_build_object('source', 'recurrence', 'from', v_task.id));
    end if;
  end if;

  return jsonb_build_object('completed', true, 'next_task_id', v_new_id);
end;
$$;

grant execute on function public.create_do_task(text, text, date, time, integer, text, boolean, timestamptz, text, integer, text, smallint[]) to authenticated;
grant execute on function public.update_do_task(uuid, text, text, date, time, integer, text, boolean, timestamptz, text, integer, text, smallint[]) to authenticated;
grant execute on function public.complete_do_task(uuid, timestamptz) to authenticated;

drop function if exists public.snooze_do_task(uuid, integer);

drop function if exists public.resume_do_task(uuid);

commit;