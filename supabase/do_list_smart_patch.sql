begin;

alter table public.do_tasks
  add column if not exists completed_at timestamptz,
  add column if not exists snoozed_until timestamptz,
  add column if not exists repeat_interval integer not null default 0,
  add column if not exists repeat_unit text not null default 'none',
  add column if not exists repeat_weekdays smallint[] default null,
  add column if not exists auto_created_from uuid references public.do_tasks (id) on delete set null,
  add column if not exists priority text not null default 'normal';

-- Normalize existing values
update public.do_tasks
set repeat_unit = 'none'
where repeat_unit is null;

update public.do_tasks
set priority = 'normal'
where priority is null;

-- Validation constraints
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'do_tasks_repeat_unit_check'
      AND conrelid = 'public.do_tasks'::regclass
  ) THEN
    ALTER TABLE public.do_tasks
      ADD CONSTRAINT do_tasks_repeat_unit_check
      CHECK (repeat_unit IN ('none','day','week','month'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'do_tasks_priority_check'
      AND conrelid = 'public.do_tasks'::regclass
  ) THEN
    ALTER TABLE public.do_tasks
      ADD CONSTRAINT do_tasks_priority_check
      CHECK (priority IN ('low','normal','high'));
  END IF;
END $$;

create index if not exists idx_do_tasks_user_completed on public.do_tasks (user_id, completed_at);
create index if not exists idx_do_tasks_user_priority on public.do_tasks (user_id, priority);
create index if not exists idx_do_tasks_user_repeat on public.do_tasks (user_id) where repeat_interval > 0;

create table if not exists public.do_task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.do_tasks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  event_type text not null check (event_type in ('created','updated','completed','snoozed','resumed')), 
  payload jsonb,
  created_at timestamptz not null default now()
);

alter table public.do_task_events enable row level security;

drop policy if exists do_task_events_select on public.do_task_events;
drop policy if exists do_task_events_insert on public.do_task_events;
create policy do_task_events_select on public.do_task_events
  for select using (auth.uid() = user_id);
create policy do_task_events_insert on public.do_task_events
  for insert with check (auth.uid() = user_id);

create index if not exists idx_do_task_events_task on public.do_task_events (task_id, created_at desc);

-- Helper function to normalize priority/repeat data
create or replace function public._normalize_task_schedule(
  p_priority text,
  p_repeat_interval integer,
  p_repeat_unit text,
  p_repeat_weekdays smallint[]
)
returns TABLE(priority text, repeat_interval integer, repeat_unit text, repeat_weekdays smallint[])
language plpgsql
as $$
declare
  v_priority text := lower(coalesce(p_priority, 'normal'));
  v_repeat_interval integer := greatest(coalesce(p_repeat_interval, 0), 0);
  v_repeat_unit text := lower(coalesce(p_repeat_unit, 'none'));
  v_repeat_weekdays smallint[] := p_repeat_weekdays;
BEGIN
  IF v_priority NOT IN ('low','normal','high') THEN
    RAISE EXCEPTION 'priority must be low, normal or high';
  END IF;

  IF v_repeat_interval = 0 THEN
    v_repeat_unit := 'none';
    v_repeat_weekdays := NULL;
  ELSE
    IF v_repeat_unit NOT IN ('day','week','month') THEN
      RAISE EXCEPTION 'repeat_unit must be day, week, or month';
    END IF;
    IF v_repeat_unit <> 'week' THEN
      v_repeat_weekdays := NULL;
    ELSE
      IF v_repeat_weekdays IS NULL OR array_length(v_repeat_weekdays, 1) = 0 THEN
        -- default to current weekday set later by caller if needed
        NULL;
      ELSE
        v_repeat_weekdays := (
          SELECT array_agg(DISTINCT w ORDER BY w)
          FROM unnest(v_repeat_weekdays) AS w
          WHERE w BETWEEN 0 AND 6
        );
        IF v_repeat_weekdays IS NULL OR array_length(v_repeat_weekdays, 1) = 0 THEN
          RAISE EXCEPTION 'repeat_weekdays must contain values between 0 and 6';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN QUERY SELECT v_priority, v_repeat_interval, v_repeat_unit, v_repeat_weekdays;
END;
$$;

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
    snoozed_until,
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
    null,
    null
  )
  returning id into v_id;

  insert into public.do_task_events (task_id, user_id, event_type, payload)
  values (v_id, v_user, 'created', jsonb_build_object('priority', v_priority, 'repeat_unit', v_repeat_unit, 'repeat_interval', v_repeat_interval));

  return v_id;
end;
$$;

drop function if exists public.update_do_task(uuid, text, text, date, time, integer, text);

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

  if v_repeat_unit = 'week' and (v_repeat_weekdays is null or array_length(v_repeat_weekdays,1) = 0) then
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
      repeat_weekdays = v_repeat_weekdays,
      snoozed_until = CASE WHEN v_task.completed_at IS NOT NULL THEN NULL ELSE snoozed_until END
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

create or replace function public._next_due_date(
  p_reference date,
  p_repeat_interval integer,
  p_repeat_unit text,
  p_repeat_weekdays smallint[]
)
returns date
language plpgsql
as $$
declare
  v_candidate date := p_reference;
  v_interval integer := greatest(p_repeat_interval, 0);
begin
  if v_interval <= 0 or p_repeat_unit = 'none' then
    return null;
  end if;

  if p_repeat_unit = 'day' then
    return (p_reference + (v_interval * interval '1 day'))::date;
  elsif p_repeat_unit = 'month' then
    return (p_reference + (v_interval * interval '1 month'))::date;
  elsif p_repeat_unit = 'week' then
    if p_repeat_weekdays is null or array_length(p_repeat_weekdays, 1) = 0 then
      return (p_reference + (v_interval * 7 * interval '1 day'))::date;
    end if;

    loop
      v_candidate := (v_candidate + interval '1 day')::date;
      if (extract(dow from v_candidate)::int = ANY(p_repeat_weekdays)) then
        exit when v_candidate > p_reference and
          ((date_part('day', v_candidate - p_reference)::int) / 7) >= (v_interval - 1);
      end if;
    end loop;
    return v_candidate;
  else
    return null;
  end if;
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
  v_next_due date;
  v_new_id uuid;
  v_start time;
  v_notify timestamptz;
  v_completed_at timestamptz := coalesce(p_completed_at, now());
  v_payload jsonb := '{}'::jsonb;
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
      notify_at = null,
      snoozed_until = null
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

drop function if exists public.snooze_do_task(uuid, integer);

create or replace function public.snooze_do_task(
  p_task_id uuid,
  p_delay_minutes integer default 15,
  p_until timestamptz default null
)
returns boolean
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_task record;
  v_target timestamptz;
  v_minutes integer := coalesce(p_delay_minutes, 15);
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;

  select * into v_task
  from public.do_tasks
  where id = p_task_id and user_id = v_user
  for update;

  if not found then
    return false;
  end if;
  if v_task.completed_at is not null then
    return false;
  end if;

  if p_until is not null then
    v_target := p_until;
  else
    v_target := now() + make_interval(mins => greatest(v_minutes, 1));
  end if;

  update public.do_tasks
  set snoozed_until = v_target,
      notify_at = CASE WHEN notify_enabled THEN v_target ELSE notify_at END
  where id = p_task_id;

  insert into public.do_task_events (task_id, user_id, event_type, payload)
  values (p_task_id, v_user, 'snoozed', jsonb_build_object('until', v_target));

  return true;
end;
$$;

create or replace function public.resume_do_task(
  p_task_id uuid
)
returns boolean
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_task record;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;

  select * into v_task
  from public.do_tasks
  where id = p_task_id and user_id = v_user
  for update;

  if not found then
    return false;
  end if;

  update public.do_tasks
  set snoozed_until = null
  where id = p_task_id;

  insert into public.do_task_events (task_id, user_id, event_type, payload)
  values (p_task_id, v_user, 'resumed', jsonb_build_object('at', now()));

  return true;
end;
$$;

create or replace function public.get_do_task_insights()
returns jsonb
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_now date := now()::date;
  v_result jsonb;
begin
  if v_user is null then
    raise exception ''unauthenticated'' using errcode = ''28P01'';
  end if;

  with user_tasks as (
    select *
    from public.do_tasks
    where user_id = v_user
  ),
  stats as (
    select
      count(*) as total,
      count(*) filter (where completed_at is null) as active,
      count(*) filter (where completed_at is not null) as completed,
      count(*) filter (where completed_at is null and due_date < v_now) as overdue,
      count(*) filter (where completed_at is null and due_date >= v_now) as upcoming,
      count(*) filter (where priority = ''high'' and completed_at is null) as high_priority
    from user_tasks
  ),
  focus_items as (
    select coalesce(jsonb_agg(jsonb_build_object(
      ''id'', id,
      ''title'', title,
      ''due_date'', due_date,
      ''start_time'', start_time,
      ''priority'', priority
    )), ''[]''::jsonb) as items
    from (
      select id, title, due_date, start_time, priority
      from user_tasks
      where completed_at is null
      order by due_date asc, start_time asc
      limit 5
    ) listing
  ),
  completion_days as (
    select distinct coalesce(date(completed_at), due_date) as day
    from user_tasks
    where completed_at is not null
  ),
  last_day as (
    select max(day) as day from completion_days
  ),
  streak_value as (
    select coalesce((
      select count(*)
      from (
        select row_number() over (order by cd.day desc) - 1 as rn,
               (ld.day - cd.day) as delta
        from completion_days cd
        where ld.day is not null
          and ld.day - cd.day between 0 and 29
        order by cd.day desc
      ) ranked
      where delta = rn
    ), 0) as streak
    from last_day ld
  )
  select jsonb_build_object(
    ''total'', stats.total,
    ''active'', stats.active,
    ''completed'', stats.completed,
    ''overdue'', stats.overdue,
    ''upcoming'', stats.upcoming,
    ''highPriority'', stats.high_priority,
    ''focus'', focus_items.items,
    ''streak'', coalesce(streak_value.streak, 0)
  )
  into v_result
  from stats
  cross join focus_items
  cross join streak_value;

  return coalesce(v_result,
    jsonb_build_object(''total'',0,''active'',0,''completed'',0,''overdue'',0,''upcoming'',0,''highPriority'',0,''focus'',''[]''::jsonb,''streak'',0));
end;
$$;

grant execute on function public.create_do_task(text, text, date, time, integer, text, boolean, timestamptz, text, integer, text, smallint[]) to authenticated;
grant execute on function public.update_do_task(uuid, text, text, date, time, integer, text, boolean, timestamptz, text, integer, text, smallint[]) to authenticated;
grant execute on function public.complete_do_task(uuid, timestamptz) to authenticated;
grant execute on function public.snooze_do_task(uuid, integer, timestamptz) to authenticated;
grant execute on function public.resume_do_task(uuid) to authenticated;
grant execute on function public.get_do_task_insights() to authenticated;

drop function if exists public._normalize_task_schedule(text, integer, text);

commit;




