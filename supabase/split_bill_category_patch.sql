-- Patch: add category support to splits table and RPC

begin;

alter table public.splits
  add column if not exists category text;

update public.splits
set category = 'entertainment'
where category = 'sin';

update public.splits
set category = coalesce(nullif(category, ''), 'food')
where category is null
   or category not in ('food','entertainment');

alter table public.splits
  alter column category set default 'food';

alter table public.splits
  alter column category set not null;
create index if not exists idx_splits_user_category on public.splits (user_id, category, split_date desc, created_at desc);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.splits'::regclass
      and conname = 'splits_category_check'
  ) then
    alter table public.splits
      add constraint splits_category_check check (category in ('food','entertainment'));
  end if;
end $$;

drop function if exists public.create_split(numeric, jsonb, date);
drop function if exists public.create_split(numeric, jsonb);
drop function if exists public.create_split(numeric, jsonb, date, text);

create or replace function public.create_split(
  p_total numeric,
  p_distribution jsonb,
  p_date date default now()::date,
  p_category text default 'food'
)
returns uuid
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_sum numeric := 0;
  v_id uuid;
  v_cnt_all int := 0;
  v_cnt_valid int := 0;
  v_category text := lower(coalesce(p_category, 'food'));
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;
  if v_category not in ('food','entertainment') then
    raise exception 'category must be either food or entertainment';
  end if;
  if p_distribution is null or jsonb_typeof(p_distribution) <> 'array' then
    raise exception 'distribution must be a JSON array of {friend_id(uuid), share, friend_name?}';
  end if;

  select jsonb_array_length(p_distribution) into v_cnt_all;

  select coalesce(sum((e->>'share')::numeric), 0)
  into v_sum
  from jsonb_array_elements(p_distribution) e;

  if p_total is null or p_total <= 0 then
    raise exception 'total must be > 0';
  end if;
  if v_sum <= 0 then
    raise exception 'distribution total must be > 0';
  end if;
  if abs(v_sum - p_total) > 0.01 then
    raise exception 'distribution (%.2f) must equal total (%.2f)', v_sum, p_total;
  end if;

  select count(*) into v_cnt_valid
  from jsonb_array_elements(p_distribution) e
  join public.friends f on f.id = (e->>'friend_id')::uuid and f.user_id = v_user;
  if v_cnt_valid <> v_cnt_all then
    raise exception 'one or more friend_id values are invalid for the current user';
  end if;

  insert into public.splits (user_id, total_amount, split_date, category)
  values (v_user, round(p_total::numeric, 2), p_date, v_category)
  returning id into v_id;

  insert into public.split_participants (id, split_id, friend_id, friend_name, share)
  select
    gen_random_uuid(),
    v_id,
    f.id,
    coalesce((e->>'friend_name'), f.name),
    round(coalesce((e->>'share')::numeric, 0), 2)
  from jsonb_array_elements(p_distribution) e
  join public.friends f on f.id = (e->>'friend_id')::uuid and f.user_id = v_user;

  return v_id;
end;
$$;

grant execute on function public.create_split(numeric, jsonb, date, text) to authenticated;

commit;
