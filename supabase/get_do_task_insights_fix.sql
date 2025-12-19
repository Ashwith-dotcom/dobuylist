-- Redefines the task insights RPC to avoid forward CTE references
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
    raise exception 'unauthenticated' using errcode = '28P01';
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
      count(*) filter (where priority = 'high' and completed_at is null) as high_priority
    from user_tasks
  ),
  focus_items as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', id,
      'title', title,
      'due_date', due_date,
      'start_time', start_time,
      'priority', priority
    )), '[]'::jsonb) as items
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
    'total', stats.total,
    'active', stats.active,
    'completed', stats.completed,
    'overdue', stats.overdue,
    'upcoming', stats.upcoming,
    'highPriority', stats.high_priority,
    'focus', focus_items.items,
    'streak', coalesce(streak_value.streak, 0)
  )
  into v_result
  from stats
  cross join focus_items
  cross join streak_value;

  return coalesce(v_result,
    jsonb_build_object('total',0,'active',0,'completed',0,'overdue',0,'upcoming',0,'highPriority',0,'focus','[]'::jsonb,'streak',0));
end;
$$;
